import { serve } from '@hono/node-server'
import { getConnInfo } from '@hono/node-server/conninfo'
import { serveStatic } from '@hono/node-server/serve-static'
import { Hono, type Context } from 'hono'
import { streamSSE } from 'hono/streaming'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { createWriteStream, existsSync } from 'node:fs'
import { mkdir, unlink } from 'node:fs/promises'
import path from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { CLIENT_IP_HEADER, createAuth, INVITE_DAYS, passwordLink, publicOrigin } from './auth.ts'
import { listenChanges, openDb, upgradeLegacyAuth } from './db.ts'
import { mailEnabled, sendLinkMail } from './mail.ts'
import { handleMcp } from './mcp.ts'
import { openapi } from './openapi.ts'
import { createStorage } from './storage.ts'

const MAX_FILE_BYTES = 20 * 1024 * 1024
const TABLES = ['profiles', 'productions', 'channels', 'messages', 'attachments']
// `joined`: ya definió su clave (aceptó la invitación).
const PROFILE_COLS = `id, full_name, email, role, active, created_at,
  exists (select 1 from auth_account a where a."userId" = users.id and a.password is not null) as joined`

const ROOT = path.resolve(import.meta.dirname, '..')
const DATA = path.resolve(process.env.DATA_DIR ?? path.join(ROOT, 'data'))
const UPLOADS = path.join(DATA, 'uploads')
const DIST = path.join(ROOT, 'dist')
const PORT = Number(process.env.PORT ?? 8787)
const HOST = process.env.HOST ?? '127.0.0.1'

await mkdir(UPLOADS, { recursive: true })
const storage = await createStorage(UPLOADS)
const { pool, url, stop: stopDb } = await openDb(DATA, path.join(ROOT, 'server', 'schema.sql'))
const auth = await createAuth(pool, DATA)
await upgradeLegacyAuth(pool)
const authCtx = await auth.$context

// ───────────────────────── Utilidades ─────────────────────────

interface User {
  id: string
  role: 'admin' | 'member'
  active: boolean
}
type Vars = { Variables: { user: User | null; viaKey: boolean } }
type Ctx = Context<Vars>

class HttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function body(c: Ctx): Promise<Record<string, unknown>> {
  const b = await c.req.json().catch(() => null)
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw new HttpError(400, 'Cuerpo JSON inválido')
  return b as Record<string, unknown>
}

function text(v: unknown, field: string, max: number, required = true): string | null {
  if (v == null || v === '') {
    if (required) throw new HttpError(400, `Falta ${field}`)
    return null
  }
  if (typeof v !== 'string') throw new HttpError(400, `${field} inválido`)
  const s = v.trim()
  if (!s && required) throw new HttpError(400, `Falta ${field}`)
  if (s.length > max) throw new HttpError(400, `${field} es demasiado largo`)
  return s || null
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
function uuid(v: unknown, field: string, required = true): string | null {
  if (v == null || v === '') {
    if (required) throw new HttpError(400, `Falta ${field}`)
    return null
  }
  if (typeof v !== 'string' || !UUID.test(v)) throw new HttpError(400, `${field} inválido`)
  return v
}

function httpUrl(v: unknown): string {
  const s = text(v, 'el link', 2000)!
  try {
    const u = new URL(s)
    if (u.protocol === 'http:' || u.protocol === 'https:') return u.href
  } catch {
    /* cae al error de abajo */
  }
  throw new HttpError(400, 'El link debe ser una dirección http(s)')
}

function member(c: Ctx): User {
  const u = c.get('user')
  if (!u) throw new HttpError(401, 'Inicia sesión')
  if (!u.active) throw new HttpError(403, 'Tu cuenta aún no está aprobada')
  return u
}

const V1 = '/api/v1'
/** La misma ruta para el frontend (/api) y para la API pública (/api/v1). */
const both = (p: string) => [`/api${p}`, `${V1}${p}`]
const isV1 = (c: Ctx) => c.req.path.startsWith(`${V1}/`)
const sha256 = (v: string) => createHash('sha256').update(v).digest('hex')

/** Adjunto como lo ve la API pública: sin la ruta interna y con su URL de descarga. */
function publicAttachment(a: Record<string, unknown>) {
  const { storage_path: _omit, ...rest } = a
  return { ...rest, download_url: a.kind === 'file' ? `${V1}/attachments/${a.id}/file` : null }
}

async function removeFiles(names: string[]) {
  await storage.remove(names)
}

// ───────────────────────── App ─────────────────────────

const app = new Hono<Vars>()

app.onError((err, c) => {
  if (err instanceof HttpError) return c.json({ error: err.message }, err.status as 400)
  const code = (err as { code?: string }).code
  if (code === '23505') return c.json({ error: 'Ya existe un registro con ese nombre' }, 409)
  if (code === '23503') return c.json({ error: 'Hace referencia a algo que ya no existe' }, 400)
  if (code === '23514' || code === '22P02' || code === '22007') return c.json({ error: 'Datos inválidos' }, 400)
  console.error(err)
  return c.json({ error: 'Error interno del servidor' }, 500)
})

app.use('/api/*', async (c, next) => {
  // Las escrituras exigen un header propio: un formulario de otro sitio no puede
  // enviarlo, así que la cookie de sesión no sirve para falsificar peticiones.
  // Una clave de API viaja en Authorization, no en una cookie: no necesita ese header.
  const authz = c.req.header('authorization')
  if (!authz && c.req.method !== 'GET' && c.req.header('x-requested-with') !== 'panel') {
    throw new HttpError(403, 'Petición no permitida')
  }
  // Las rutas de Better Auth resuelven su propia sesión.
  if (c.req.path.startsWith('/api/auth/')) return next()
  let user: User | null = null
  if (authz) {
    const key = /^Bearer (pp_[A-Za-z0-9_-]{20,80})$/.exec(authz)?.[1]
    if (!key || !isV1(c)) throw new HttpError(401, 'Clave de API inválida')
    const { rows } = await pool.query(
      `select k.id as key_id, k.last_used_at, u.id, u.role, u.active
       from api_keys k join users u on u.id = k.user_id where k.token_hash = $1`,
      [sha256(key)],
    )
    if (!rows[0]) throw new HttpError(401, 'Clave de API inválida')
    if (!rows[0].active) throw new HttpError(403, 'La cuenta dueña de esta clave está desactivada')
    user = { id: rows[0].id, role: rows[0].role === 'admin' ? 'admin' : 'member', active: true }
    // El último uso se anota como mucho una vez por minuto.
    if (!rows[0].last_used_at || Date.now() - new Date(rows[0].last_used_at).getTime() > 60_000) {
      void pool.query('update api_keys set last_used_at = now() where id = $1', [rows[0].key_id]).catch(() => {})
    }
  } else {
    const session = await auth.api.getSession({ headers: c.req.raw.headers })
    const u = session?.user as { id: string; role?: string; active?: boolean } | undefined
    if (u) user = { id: u.id, role: u.role === 'admin' ? 'admin' : 'member', active: u.active === true }
  }
  c.set('user', user)
  c.set('viaKey', !!authz)
  c.header('Cache-Control', 'no-store')
  await next()
})

// Para el healthcheck del contenedor: responde solo si la base contesta.
app.get('/api/health', async (c) => {
  await pool.query('select 1')
  return c.json({ ok: true })
})

// ── Sesión: Better Auth (ingreso, salida, cambio y recuperación de clave) ──

// Redes privadas y loopback: quien conecta desde ahí es un proxy propio (Easypanel, Docker).
const PRIVATE_IP = /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::1$|f[cd][0-9a-f]{2}:|fe80:)/i

/**
 * IP del visitante, para que el límite de intentos sea por persona.
 * Si la conexión viene de un proxy propio se usa la última dirección de
 * X-Forwarded-For (la que anotó ese proxy; las anteriores las pudo inventar el
 * cliente). CLIENT_IP_HEADER_NAME permite indicar otro header, p. ej. cf-connecting-ip.
 */
function clientIp(c: Ctx): string {
  const socket = (getConnInfo(c).remote.address ?? '').replace(/^::ffff:/i, '')
  if (!PRIVATE_IP.test(socket)) return socket
  const custom = process.env.CLIENT_IP_HEADER_NAME
  const named = custom ? c.req.header(custom)?.trim() : ''
  const forwarded = c.req.header('x-forwarded-for')?.split(',').pop()?.trim().replace(/^::ffff:/i, '')
  return named || forwarded || socket || '127.0.0.1'
}

app.on(['GET', 'POST'], '/api/auth/*', (c) => {
  const headers = new Headers(c.req.raw.headers)
  headers.set(CLIENT_IP_HEADER, clientIp(c))
  return auth.handler(new Request(c.req.raw, { headers }))
})

function credentials(b: Record<string, unknown>, withPassword: boolean) {
  const email = text(b.email, 'el correo', 200)!.toLowerCase()
  const name = text(b.name, 'el nombre', 80)!
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Correo inválido')
  const password = typeof b.password === 'string' ? b.password : ''
  if (withPassword && (password.length < 8 || password.length > 200)) {
    throw new HttpError(400, 'La clave debe tener al menos 8 caracteres')
  }
  return { email, name, password }
}

// Primer arranque: mientras no exista ninguna cuenta, se puede crear la del admin.
app.get('/api/setup', async (c) => {
  const { rows } = await pool.query('select not exists (select 1 from users) as needed')
  return c.json({ needsSetup: rows[0].needed as boolean })
})

app.post('/api/setup', async (c) => {
  const { email, name, password } = credentials(await body(c), true)
  const hash = await authCtx.password.hash(password)
  const db = await pool.connect()
  try {
    // Serializa intentos simultáneos: solo uno puede crear la primera cuenta.
    await db.query('select pg_advisory_lock(727001)')
    const { rows } = await db.query('select exists (select 1 from users) as taken')
    if (rows[0].taken) throw new HttpError(409, 'El panel ya tiene un administrador')
    const user = await authCtx.internalAdapter.createUser({ email, name, emailVerified: false, role: 'admin', active: true })
    await authCtx.internalAdapter.createAccount({ userId: user.id, providerId: 'credential', accountId: user.id, password: hash })
  } finally {
    await db.query('select pg_advisory_unlock(727001)').catch(() => {})
    db.release()
  }
  return c.json({ ok: true })
})

// ── Lecturas ──

app.get('/api/tables/:table', async (c) => {
  const u = c.get('user')
  if (!u) throw new HttpError(401, 'Inicia sesión')
  const table = c.req.param('table')
  if (table === 'profiles') {
    // Quien aún no está aprobado solo ve su propia fila (para saber su estado).
    const q = u.active
      ? pool.query(`select ${PROFILE_COLS} from users order by created_at`)
      : pool.query(`select ${PROFILE_COLS} from users where id = $1`, [u.id])
    return c.json((await q).rows)
  }
  if (!['productions', 'channels', 'attachments'].includes(table)) throw new HttpError(404, 'No existe')
  if (!u.active) return c.json([])
  return c.json((await pool.query(`select * from ${table} order by created_at`)).rows)
})

// ── Equipo ──

/**
 * Crea un token para que el miembro defina su clave y se lo envía por correo.
 * Sin correo configurado devuelve el link para que el admin lo comparta a mano.
 */
async function sendAccess(c: Ctx, user: { id: string; email: string; full_name: string }, invite: boolean) {
  const token = randomBytes(24).toString('base64url')
  await authCtx.internalAdapter.createVerificationValue({
    value: user.id,
    identifier: `reset-password:${token}`,
    expiresAt: new Date(Date.now() + INVITE_DAYS * 86400_000),
  })
  const link = passwordLink(publicOrigin(c.req.raw), token, invite)
  const emailed = await sendLinkMail({
    to: user.email,
    name: user.full_name,
    subject: invite ? 'Te invitaron al panel de producciones' : 'Define una clave nueva para el panel',
    intro: invite
      ? 'Te invitaron al panel de producciones del equipo. Para entrar, define tu clave.'
      : 'Un administrador te envió este link para definir una clave nueva en el panel de producciones.',
    button: invite ? 'Definir mi clave' : 'Crear una clave nueva',
    link,
    expires: `${INVITE_DAYS} días`,
  })
  return { emailed, link: emailed ? null : link, mailEnabled }
}

function admin(c: Ctx): User {
  const u = member(c)
  if (u.role !== 'admin') throw new HttpError(403, 'Solo un admin puede administrar el equipo')
  return u
}

app.post('/api/members/invite', async (c) => {
  admin(c)
  const { email, name } = credentials(await body(c), false)
  if (await authCtx.internalAdapter.findUserByEmail(email)) throw new HttpError(409, 'Ya hay una cuenta con ese correo')
  const user = await authCtx.internalAdapter.createUser({ email, name, emailVerified: false, role: 'member', active: true })
  return c.json(await sendAccess(c, { id: user.id, email, full_name: name }, true))
})

// Reenvía la invitación o, si ya tenía clave, manda un link para definir una nueva.
app.post('/api/members/:id/access', async (c) => {
  admin(c)
  const id = uuid(c.req.param('id'), 'el miembro')!
  const { rows } = await pool.query(`select ${PROFILE_COLS} from users where id = $1`, [id])
  if (!rows[0]) throw new HttpError(404, 'Ese miembro ya no existe')
  if (!rows[0].active) throw new HttpError(400, 'Esa cuenta está desactivada')
  return c.json(await sendAccess(c, rows[0], !rows[0].joined))
})

app.post('/api/members/:id/active', async (c) => {
  const u = admin(c)
  const id = uuid(c.req.param('id'), 'el miembro')!
  if (id === u.id) throw new HttpError(400, 'No puedes desactivar tu propia cuenta')
  const active = (await body(c)).active === true
  await pool.query('update users set active = $2 where id = $1', [id, active])
  // Al desactivar, se cierran sus sesiones abiertas.
  if (!active) await authCtx.internalAdapter.deleteUserSessions(id)
  return c.json({ ok: true })
})

// ── Claves de API (cada miembro administra las suyas) ──

app.get('/api/keys', async (c) => {
  const u = member(c)
  const { rows } = await pool.query(
    'select id, name, prefix, created_at, last_used_at from api_keys where user_id = $1 order by created_at',
    [u.id],
  )
  return c.json(rows)
})

app.post('/api/keys', async (c) => {
  const u = member(c)
  const name = text((await body(c)).name, 'el nombre de la clave', 80)!
  const count = await pool.query('select count(*)::int as n from api_keys where user_id = $1', [u.id])
  if (count.rows[0].n >= 20) throw new HttpError(400, 'Llegaste al máximo de 20 claves; revoca alguna')
  const key = `pp_${randomBytes(32).toString('base64url')}`
  const prefix = key.slice(0, 9)
  const { rows } = await pool.query(
    'insert into api_keys (user_id, name, prefix, token_hash) values ($1, $2, $3, $4) returning id, name, prefix, created_at, last_used_at',
    [u.id, name, prefix, sha256(key)],
  )
  // La clave completa se entrega una sola vez; en la base queda solo su hash.
  return c.json({ ...rows[0], key })
})

app.delete('/api/keys/:id', async (c) => {
  const u = member(c)
  await pool.query('delete from api_keys where id = $1 and user_id = $2', [uuid(c.req.param('id'), 'la clave')!, u.id])
  return c.json({ ok: true })
})

// ── API pública v1: lecturas (las escrituras comparten ruta con el frontend) ──

app.get(`${V1}/openapi.json`, (c) => c.json(openapi(publicOrigin(c.req.raw))))

app.get(`${V1}/me`, async (c) => {
  const u = member(c)
  return c.json((await pool.query(`select ${PROFILE_COLS} from users where id = $1`, [u.id])).rows[0])
})

app.get(`${V1}/members`, async (c) => {
  member(c)
  return c.json((await pool.query(`select ${PROFILE_COLS} from users order by created_at`)).rows)
})

app.get(`${V1}/productions`, async (c) => {
  member(c)
  const q = c.req.query()
  const where: string[] = []
  const args: unknown[] = []
  if (q.status) {
    if (!STATUSES.includes(q.status)) throw new HttpError(400, 'Estado inválido')
    where.push(`status = $${args.push(q.status)}`)
  }
  if (q.assignee_id) where.push(`assignee_id = $${args.push(uuid(q.assignee_id, 'el responsable'))}`)
  if (q.q) {
    const like = `%${q.q.slice(0, 200).replace(/[\\%_]/g, '\\$&')}%`
    where.push(`(title ilike $${args.push(like)} or client ilike $${args.length} or description ilike $${args.length})`)
  }
  const { rows } = await pool.query(
    `select * from productions ${where.length ? `where ${where.join(' and ')}` : ''}
     order by array_position($${args.push(STATUSES)}::text[], status), position`,
    args,
  )
  return c.json(rows)
})

app.get(`${V1}/productions/:id`, async (c) => {
  member(c)
  const id = uuid(c.req.param('id'), 'la producción')!
  const { rows } = await pool.query('select * from productions where id = $1', [id])
  if (!rows[0]) throw new HttpError(404, 'Esa producción no existe')
  const atts = await pool.query('select * from attachments where production_id = $1 and message_id is null order by created_at', [id])
  return c.json({ ...rows[0], attachments: atts.rows.map(publicAttachment) })
})

app.get(`${V1}/channels`, async (c) => {
  member(c)
  return c.json((await pool.query('select id, name, created_at from channels order by created_at')).rows)
})

app.get(`${V1}/attachments`, async (c) => {
  member(c)
  const t = target(c.req.query())
  const { rows } = await pool.query(
    `select * from attachments where ${t.message_id ? 'message_id' : 'production_id'} = $1 order by created_at`,
    [t.message_id ?? t.production_id],
  )
  return c.json(rows.map(publicAttachment))
})

// ── Producciones ──

const STATUSES = ['brief', 'generacion', 'edicion', 'revision', 'entregado']

function productionFields(b: Record<string, unknown>, creating: boolean) {
  const out: Record<string, unknown> = {}
  if (creating || 'title' in b) out.title = text(b.title, 'el título', 200)
  if ('client' in b) out.client = text(b.client, 'el cliente', 200, false)
  if ('description' in b) out.description = text(b.description, 'la descripción', 8000, false)
  if ('tools' in b) out.tools = text(b.tools, 'las herramientas', 300, false)
  if ('status' in b) {
    if (!STATUSES.includes(b.status as string)) throw new HttpError(400, 'Estado inválido')
    out.status = b.status
  }
  if ('position' in b) {
    if (typeof b.position !== 'number' || !Number.isFinite(b.position)) throw new HttpError(400, 'Posición inválida')
    out.position = b.position
  }
  if ('assignee_id' in b) out.assignee_id = uuid(b.assignee_id, 'el responsable', false)
  if ('due_date' in b) {
    if (b.due_date != null && b.due_date !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(String(b.due_date))) {
      throw new HttpError(400, 'Fecha inválida')
    }
    out.due_date = b.due_date || null
  }
  return out
}

app.on('POST', both('/productions'), async (c) => {
  const u = member(c)
  const f = { ...productionFields(await body(c), true), created_by: u.id }
  const cols = Object.keys(f)
  const { rows } = await pool.query(
    `insert into productions (${cols.join(', ')}) values (${cols.map((_, i) => `$${i + 1}`).join(', ')}) returning *`,
    Object.values(f),
  )
  return c.json(rows[0])
})

app.on('PATCH', both('/productions/:id'), async (c) => {
  member(c)
  const id = uuid(c.req.param('id'), 'la producción')!
  const f = productionFields(await body(c), false)
  const cols = Object.keys(f)
  const r = cols.length
    ? await pool.query(
        `update productions set ${cols.map((k, i) => `${k} = $${i + 2}`).join(', ')} where id = $1 returning *`,
        [id, ...Object.values(f)],
      )
    : await pool.query('select * from productions where id = $1', [id])
  if (!r.rows[0]) throw new HttpError(404, 'Esa producción ya no existe')
  return c.json(r.rows[0])
})

app.on('DELETE', both('/productions/:id'), async (c) => {
  member(c)
  const id = uuid(c.req.param('id'), 'la producción')!
  const files = await pool.query(
    `select storage_path from attachments where kind = 'file'
     and (production_id = $1 or message_id in (select id from messages where production_id = $1))`,
    [id],
  )
  await pool.query('delete from productions where id = $1', [id])
  await removeFiles(files.rows.map((r) => r.storage_path))
  return c.json({ ok: true })
})

// ── Canales y mensajes ──

app.on('POST', both('/channels'), async (c) => {
  const u = member(c)
  const name = text((await body(c)).name, 'el nombre del canal', 40)!
  if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(name)) throw new HttpError(400, 'Nombre de canal inválido')
  const { rows } = await pool.query('insert into channels (name, created_by) values ($1, $2) returning id, name, created_at', [name, u.id])
  return c.json(rows[0])
})

/** Devuelve [columna, id] de la conversación: un canal o una producción, no ambos. */
function conv(src: Record<string, unknown>): [string, string] {
  const ch = uuid(src.channel_id, 'el canal', false)
  const pr = uuid(src.production_id, 'la producción', false)
  if (!!ch === !!pr) throw new HttpError(400, 'Indica un canal o una producción')
  return ch ? ['channel_id', ch] : ['production_id', pr!]
}

/** Suma a cada mensaje sus adjuntos (solo en la API pública; el frontend los lee aparte). */
async function withAttachments(rows: Record<string, unknown>[]) {
  if (!rows.length) return rows
  const atts = await pool.query('select * from attachments where message_id = any($1::uuid[]) order by created_at', [rows.map((r) => r.id)])
  return rows.map((r) => ({ ...r, attachments: atts.rows.filter((a) => a.message_id === r.id).map(publicAttachment) }))
}

app.on('GET', both('/messages'), async (c) => {
  member(c)
  const q = c.req.query()
  const [col, id] = conv(q)
  const limit = Math.min(500, Math.max(1, Math.trunc(Number(q.limit)) || (isV1(c) ? 100 : 500)))
  const args: unknown[] = [id, limit]
  let before = ''
  if (q.before) {
    if (Number.isNaN(Date.parse(q.before))) throw new HttpError(400, 'Fecha "before" inválida')
    before = `and created_at < $${args.push(q.before)}`
  }
  const { rows } = await pool.query(`select * from messages where ${col} = $1 ${before} order by created_at desc limit $2`, args)
  rows.reverse()
  return c.json(isV1(c) ? await withAttachments(rows) : rows)
})

app.on('POST', both('/messages'), async (c) => {
  const u = member(c)
  const b = await body(c)
  const [col, id] = conv(b)
  const msg = typeof b.body === 'string' ? b.body.trim() : ''
  if (msg.length > 8000) throw new HttpError(400, 'El mensaje es demasiado largo')
  // `links`: adjunta links al mensaje en la misma llamada.
  const raw = b.links ?? []
  if (!Array.isArray(raw) || raw.length > 10) throw new HttpError(400, '"links" debe ser una lista de hasta 10 links')
  const links = raw.map((l: Record<string, unknown> | null) => {
    const url = httpUrl(l?.url)
    return { url, name: text(l?.name, 'el nombre del link', 200, false) ?? new URL(url).hostname }
  })
  if (isV1(c) && !msg && !links.length) throw new HttpError(400, 'El mensaje está vacío')
  const { rows } = await pool.query(`insert into messages (${col}, author_id, body) values ($1, $2, $3) returning *`, [id, u.id, msg])
  for (const l of links) {
    await pool.query(`insert into attachments (kind, name, url, message_id, created_by) values ('link', $1, $2, $3, $4)`, [l.name, l.url, rows[0].id, u.id])
  }
  return c.json(isV1(c) ? (await withAttachments(rows))[0] : rows[0])
})

app.on('DELETE', both('/messages/:id'), async (c) => {
  const u = member(c)
  const id = uuid(c.req.param('id'), 'el mensaje')!
  const { rows } = await pool.query('select author_id from messages where id = $1', [id])
  if (!rows[0]) return c.json({ ok: true })
  if (rows[0].author_id !== u.id && u.role !== 'admin') throw new HttpError(403, 'Solo puedes eliminar tus propios mensajes')
  const files = await pool.query(`select storage_path from attachments where kind = 'file' and message_id = $1`, [id])
  await pool.query('delete from messages where id = $1', [id])
  await removeFiles(files.rows.map((r) => r.storage_path))
  return c.json({ ok: true })
})

// ── Links y archivos ──

function target(src: Record<string, unknown>) {
  const production_id = uuid(src.production_id, 'la producción', false)
  const message_id = uuid(src.message_id, 'el mensaje', false)
  if (!production_id && !message_id) throw new HttpError(400, 'El adjunto debe ir en una producción o en un mensaje')
  return { production_id, message_id }
}

app.on('POST', both('/attachments/link'), async (c) => {
  const u = member(c)
  const b = await body(c)
  const t = target(b)
  const url = httpUrl(b.url)
  const { rows } = await pool.query(
    `insert into attachments (kind, name, url, production_id, message_id, created_by) values ('link', $1, $2, $3, $4, $5) returning *`,
    [text(b.name, 'el nombre', 200, false) ?? new URL(url).hostname, url, t.production_id, t.message_id, u.id],
  )
  return c.json(publicAttachment(rows[0]))
})

// El archivo viaja como cuerpo crudo de la petición; nombre y destino van en la query.
app.on('PUT', both('/attachments/file'), async (c) => {
  const u = member(c)
  const q = c.req.query()
  const t = target(q)
  const name = text(q.name, 'el nombre del archivo', 255)!
  const declared = Number(c.req.header('content-length'))
  if (declared > MAX_FILE_BYTES) throw new HttpError(413, `"${name}" supera los 20 MB`)
  if (!c.req.raw.body) throw new HttpError(400, 'Archivo vacío')

  const stored = randomUUID()
  const dest = path.join(UPLOADS, stored)
  let size = 0
  // Corta la subida apenas pasa el límite, aunque el cliente mienta en Content-Length.
  const limiter = new Transform({
    transform(chunk: Buffer, _enc, done) {
      size += chunk.length
      done(size > MAX_FILE_BYTES ? new HttpError(413, `"${name}" supera los 20 MB`) : null, chunk)
    },
  })
  try {
    await pipeline(Readable.fromWeb(c.req.raw.body as never), limiter, createWriteStream(dest))
    if (size === 0) throw new HttpError(400, 'Archivo vacío')
    const mime = (c.req.header('content-type') ?? '').split(';')[0].trim().slice(0, 100) || null
    await storage.save(stored, mime)
    const { rows } = await pool.query(
      `insert into attachments (kind, name, storage_path, size_bytes, mime, production_id, message_id, created_by)
       values ('file', $1, $2, $3, $4, $5, $6, $7) returning *`,
      [name, stored, size, mime, t.production_id, t.message_id, u.id],
    )
    return c.json(publicAttachment(rows[0]))
  } catch (e) {
    await unlink(dest).catch(() => {})
    if (storage.kind === 's3') await storage.remove([stored]).catch(() => {})
    throw e
  }
})

// Tipos que el navegador puede mostrar sin riesgo; el resto se descarga.
const INLINE = new Set([
  'image/png', 'image/jpeg', 'image/gif', 'image/webp',
  'video/mp4', 'video/webm', 'video/quicktime',
  'audio/mpeg', 'audio/wav', 'audio/mp4', 'audio/ogg',
  'application/pdf',
])

app.on('GET', both('/attachments/:id/file'), async (c) => {
  member(c)
  const id = uuid(c.req.param('id'), 'el adjunto')!
  const { rows } = await pool.query(`select name, storage_path, mime from attachments where id = $1 and kind = 'file'`, [id])
  const a = rows[0]
  if (!a) throw new HttpError(404, 'Ese archivo ya no existe')
  const file = await storage.open(a.storage_path)
  if (!file) throw new HttpError(404, 'Ese archivo ya no existe')
  const inline = INLINE.has(a.mime)
  return new Response(file.body, {
    headers: {
      'Content-Type': inline ? a.mime : 'application/octet-stream',
      ...(file.size == null ? {} : { 'Content-Length': String(file.size) }),
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(a.name)}`,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "sandbox; default-src 'none'; media-src 'self'; img-src 'self'; style-src 'unsafe-inline'",
      'Cache-Control': 'private, no-store',
    },
  })
})

app.on('DELETE', both('/attachments/:id'), async (c) => {
  const u = member(c)
  const id = uuid(c.req.param('id'), 'el adjunto')!
  const { rows } = await pool.query('select created_by, storage_path from attachments where id = $1', [id])
  if (!rows[0]) return c.json({ ok: true })
  if (rows[0].created_by !== u.id && u.role !== 'admin') throw new HttpError(403, 'Solo puedes quitar tus propios adjuntos')
  await pool.query('delete from attachments where id = $1', [id])
  if (rows[0].storage_path) await removeFiles([rows[0].storage_path])
  return c.json({ ok: true })
})

// ── Tiempo real: Postgres NOTIFY → SSE ──

const listeners = new Set<(table: string) => void>()
const stopListen = listenChanges(
  url,
  (table) => listeners.forEach((fn) => fn(table)),
  () => TABLES.forEach((t) => listeners.forEach((fn) => fn(t))),
)

app.get('/api/events', (c) => {
  member(c)
  // Evita que un proxy intermedio (nginx) retenga los eventos.
  c.header('X-Accel-Buffering', 'no')
  return streamSSE(c, async (stream) => {
    const send = (table: string) => void stream.writeSSE({ data: table }).catch(() => {})
    listeners.add(send)
    stream.onAbort(() => void listeners.delete(send))
    try {
      await stream.writeSSE({ event: 'ready', data: '' })
      while (!stream.aborted && !stream.closed) {
        await stream.sleep(25_000)
        await stream.writeSSE({ event: 'ping', data: '' })
      }
    } finally {
      listeners.delete(send)
    }
  })
})

app.all('/api/*', () => {
  throw new HttpError(404, 'No existe')
})

// ── Servidor MCP: mismas claves que la API; cada herramienta llama a /api/v1 ──

app.all('/mcp', async (c) => {
  const authz = c.req.header('authorization')
  if (!authz) {
    c.header('WWW-Authenticate', 'Bearer')
    throw new HttpError(401, 'Falta la clave de API: Authorization: Bearer pp_…')
  }
  if (c.req.method !== 'POST') return c.json({ error: 'Este servidor MCP solo acepta POST' }, 405, { Allow: 'POST' })
  // Valida la clave antes de abrir el protocolo.
  const me = await app.request(`${V1}/me`, { headers: { Authorization: authz } })
  if (!me.ok) return me
  return handleMcp(c.req.raw, (method, path, payload) =>
    app.request(`${V1}${path}`, {
      method,
      headers: { Authorization: authz, ...(payload === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: payload === undefined ? undefined : JSON.stringify(payload),
    }) as Promise<Response>,
  )
})

// En producción el mismo proceso sirve el frontend compilado (npm run build).
if (existsSync(DIST)) {
  app.use('*', serveStatic({ root: path.relative(process.cwd(), DIST) || '.' }))
  app.get('*', serveStatic({ path: path.join(path.relative(process.cwd(), DIST) || '.', 'index.html') }))
}

const server = serve({ fetch: app.fetch, port: PORT, hostname: HOST }, () =>
  console.log(`API del panel en http://${HOST}:${PORT}`),
)

let closing = false
async function shutdown() {
  if (closing) return
  closing = true
  server.close()
  await stopListen()
  await pool.end().catch(() => {})
  await stopDb().catch(() => {})
  process.exit(0)
}
process.on('SIGINT', () => void shutdown())
process.on('SIGTERM', () => void shutdown())
