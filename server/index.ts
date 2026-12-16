import { serve } from '@hono/node-server'
import { getConnInfo } from '@hono/node-server/conninfo'
import { serveStatic } from '@hono/node-server/serve-static'
import { Hono, type Context } from 'hono'
import { streamSSE } from 'hono/streaming'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { createWriteStream, existsSync } from 'node:fs'
import { mkdir, unlink } from 'node:fs/promises'
import { spawn, type ChildProcess } from 'node:child_process'
import path from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { CLIENT_IP_HEADER, createAuth, INVITE_DAYS, passwordLink, publicOrigin } from './auth.ts'
import { listenChanges, openDb, upgradeLegacyAuth } from './db.ts'
import { mailEnabled, sendLinkMail } from './mail.ts'
import { handleMcp } from './mcp.ts'
import { openapi } from './openapi.ts'
import { imageAliases, processImage } from './images.ts'
import { createStorage } from './storage.ts'

const MAX_FILE_BYTES = 20 * 1024 * 1024
const TABLES = ['profiles', 'productions', 'channels', 'messages', 'attachments', 'opportunities', 'entities', 'lines', 'docs']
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

const isAdmin = (u: User) => u.role === 'admin'

/**
 * Condición SQL: la producción `p` es visible para el usuario del parámetro $n.
 * La ven todos si está abierta; si no, su creador, su responsable y sus participantes.
 * Los admin ven todo y no pasan por aquí.
 */
const sees = (n: number) =>
  `(p.open or p.created_by = $${n} or p.assignee_id = $${n}
    or exists (select 1 from production_members pm where pm.production_id = p.id and pm.user_id = $${n}))`

const PROD = `select p.*,
  coalesce((select array_agg(pm.user_id) from production_members pm where pm.production_id = p.id), '{}') as member_ids,
  coalesce((select array_agg(pe.entity_id) from production_entities pe where pe.production_id = p.id), '{}') as entity_ids
  from productions p`
const OPP = `select o.*,
  coalesce((select array_agg(oe.entity_id) from opportunity_entities oe where oe.opportunity_id = o.id), '{}') as entity_ids
  from opportunities o`
/** Postgres entrega los montos como texto: se pasan a número. */
const opp = (r: Record<string, unknown>) => ({ ...r, amount: r.amount == null ? null : Number(r.amount) })

/** La producción, o 404 si no existe o al usuario no le corresponde verla. */
async function production(u: User, id: string) {
  const adm = isAdmin(u)
  const { rows } = await pool.query(`${PROD} where p.id = $1 ${adm ? '' : `and ${sees(2)}`}`, adm ? [id] : [id, u.id])
  if (!rows[0]) throw new HttpError(404, 'Esa producción no existe')
  return rows[0]
}

/** Comprueba que el usuario puede ver aquello de lo que cuelga un mensaje o un adjunto. */
async function assertScope(u: User, s: { production_id?: string | null; opportunity_id?: string | null; message_id?: string | null }) {
  if (isAdmin(u)) return
  if (s.opportunity_id) throw new HttpError(404, 'No existe')
  if (s.production_id) {
    await production(u, s.production_id)
    return
  }
  if (s.message_id) {
    const { rows } = await pool.query('select production_id, opportunity_id from messages where id = $1', [s.message_id])
    if (!rows[0]) throw new HttpError(404, 'Ese mensaje no existe')
    if (rows[0].production_id || rows[0].opportunity_id) await assertScope(u, { production_id: rows[0].production_id, opportunity_id: rows[0].opportunity_id })
  }
}

/** Lista de ids sin repetidos, para participantes y entidades. */
function idList(v: unknown, field: string): string[] {
  if (!Array.isArray(v) || v.length > 200) throw new HttpError(400, `${field} debe ser una lista de ids`)
  return [...new Set(v.map((x) => uuid(x, field)!))]
}

/** Entidades que el usuario puede ver: todas para un admin; el resto, las de sus producciones. */
function entitiesFor(u: User) {
  const adm = isAdmin(u)
  return pool.query(
    `select e.* from entities e ${
      adm ? '' : `where exists (select 1 from production_entities pe join productions p on p.id = pe.production_id where pe.entity_id = e.id and ${sees(1)})`
    } order by lower(e.kind), lower(e.name)`,
    adm ? [] : [u.id],
  )
}

/** Reemplaza las filas de una tabla de enlace (participantes o entidades) por `ids`. */
async function replaceLinks(table: string, ownerCol: string, linkCol: string, owner: string, ids: string[]) {
  await pool.query(`delete from ${table} where ${ownerCol} = $1 and not (${linkCol} = any($2::uuid[]))`, [owner, ids])
  await pool.query(`insert into ${table} (${ownerCol}, ${linkCol}) select $1, unnest($2::uuid[]) on conflict do nothing`, [owner, ids])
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
  if (!['productions', 'channels', 'attachments', 'opportunities', 'entities', 'lines', 'docs'].includes(table)) throw new HttpError(404, 'No existe')
  if (!u.active) return c.json([])
  if (table === 'lines') return c.json(await linesFor(u))
  if (table === 'docs') return c.json((await pool.query(`${DOC} order by d.position, d.title`)).rows)
  const adm = isAdmin(u)
  if (table === 'productions') {
    return c.json((await pool.query(`${PROD} ${adm ? '' : `where ${sees(1)}`} order by p.created_at`, adm ? [] : [u.id])).rows)
  }
  if (table === 'opportunities') return c.json(adm ? (await pool.query(`${OPP} order by o.created_at`)).rows.map(opp) : [])
  if (table === 'entities') return c.json((await entitiesFor(u)).rows)
  if (table === 'attachments' && !adm) {
    // Solo adjuntos de canales y de producciones visibles; nunca los de una oportunidad.
    const { rows } = await pool.query(
      `select a.* from attachments a left join messages msg on msg.id = a.message_id
       where a.opportunity_id is null and msg.opportunity_id is null
         and (coalesce(a.production_id, msg.production_id) is null
           or exists (select 1 from productions p where p.id = coalesce(a.production_id, msg.production_id) and ${sees(1)}))
       order by a.created_at`,
      [u.id],
    )
    return c.json(rows)
  }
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
  const u = member(c)
  const q = c.req.query()
  const where: string[] = []
  const args: unknown[] = []
  if (!isAdmin(u)) where.push(sees(args.push(u.id)))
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
    `${PROD} ${where.length ? `where ${where.join(' and ')}` : ''}
     order by array_position($${args.push(STATUSES)}::text[], status), position`,
    args,
  )
  return c.json(rows)
})

app.get(`${V1}/productions/:id`, async (c) => {
  const id = uuid(c.req.param('id'), 'la producción')!
  const rows = [await production(member(c), id)]
  const atts = await pool.query('select * from attachments where production_id = $1 and message_id is null order by created_at', [id])
  return c.json({ ...rows[0], attachments: atts.rows.map(publicAttachment) })
})

app.get(`${V1}/channels`, async (c) => {
  member(c)
  return c.json((await pool.query('select id, name, created_by, created_at from channels order by created_at')).rows)
})

app.get(`${V1}/attachments`, async (c) => {
  const t = target(c.req.query())
  await assertScope(member(c), t)
  const col = t.message_id ? 'message_id' : t.opportunity_id ? 'opportunity_id' : 'production_id'
  const { rows } = await pool.query(`select * from attachments where ${col} = $1 order by created_at`, [t[col]])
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

/**
 * Los participantes deciden quién ve la producción: solo un admin los cambia.
 * Se revisa antes de guardar nada; reenviar la misma lista no es un cambio.
 */
async function checkMembers(u: User, id: string | null, b: Record<string, unknown>) {
  if (!('member_ids' in b) || isAdmin(u)) return
  const ids = idList(b.member_ids, 'los participantes')
  const had = new Set(id ? (await pool.query('select user_id from production_members where production_id = $1', [id])).rows.map((r) => r.user_id as string) : [])
  if (ids.length !== had.size || ids.some((x) => !had.has(x))) throw new HttpError(403, 'Solo un admin puede cambiar los participantes')
}

/** Aplica `member_ids` y `entity_ids` si vienen en la petición. */
async function productionLinks(u: User, cur: { id: string; created_by: string }, b: Record<string, unknown>) {
  if ('member_ids' in b && isAdmin(u)) await replaceLinks('production_members', 'production_id', 'user_id', cur.id, idList(b.member_ids, 'los participantes'))
  if ('entity_ids' in b) {
    const ids = idList(b.entity_ids, 'las entidades')
    if (!isAdmin(u) && ids.length) {
      // Quien no es admin solo puede usar entidades que ya ve en sus producciones.
      const visible = new Set((await entitiesFor(u)).rows.map((e) => e.id as string))
      if (ids.some((id) => !visible.has(id))) throw new HttpError(403, 'Solo puedes asignar entidades que ya ves en tus producciones')
    }
    await replaceLinks('production_entities', 'production_id', 'entity_id', cur.id, ids)
  }
}

app.on('POST', both('/productions'), async (c) => {
  const u = member(c)
  const b = await body(c)
  const f: Record<string, unknown> = { ...productionFields(b, true), created_by: u.id }
  if ('open' in b) {
    if (!isAdmin(u)) throw new HttpError(403, 'Solo un admin puede abrir una producción a todo el equipo')
    f.open = b.open === true
  }
  await checkMembers(u, null, b)
  const cols = Object.keys(f)
  const { rows } = await pool.query(
    `insert into productions (${cols.join(', ')}) values (${cols.map((_, i) => `$${i + 1}`).join(', ')}) returning id, created_by`,
    Object.values(f),
  )
  await productionLinks(u, rows[0], b)
  return c.json((await pool.query(`${PROD} where p.id = $1`, [rows[0].id])).rows[0])
})

app.on('PATCH', both('/productions/:id'), async (c) => {
  const u = member(c)
  const id = uuid(c.req.param('id'), 'la producción')!
  const cur = await production(u, id)
  const b = await body(c)
  const f = productionFields(b, false)
  if ('open' in b) {
    if (!isAdmin(u)) throw new HttpError(403, 'Solo un admin puede cambiar quién ve una producción')
    f.open = b.open === true
  }
  await checkMembers(u, id, b)
  const cols = Object.keys(f)
  if (cols.length) {
    await pool.query(`update productions set ${cols.map((k, i) => `${k} = $${i + 2}`).join(', ')} where id = $1`, [id, ...Object.values(f)])
  }
  await productionLinks(u, cur, b)
  const { rows } = await pool.query(`${PROD} where p.id = $1`, [id])
  if (!rows[0]) throw new HttpError(404, 'Esa producción ya no existe')
  return c.json(rows[0])
})

app.on('DELETE', both('/productions/:id'), async (c) => {
  const u = member(c)
  const id = uuid(c.req.param('id'), 'la producción')!
  await production(u, id)
  const files = await pool.query(
    `select storage_path from attachments where kind = 'file'
     and (production_id = $1 or message_id in (select id from messages where production_id = $1))`,
    [id],
  )
  await pool.query('delete from productions where id = $1', [id])
  await removeFiles(files.rows.map((r) => r.storage_path))
  return c.json({ ok: true })
})

// ── Oportunidades: solo administradores ──

const OPP_STATUSES = ['solicitud', 'cotizacion', 'negociacion', 'ganada', 'perdida']

function commercial(c: Ctx): User {
  const u = member(c)
  if (!isAdmin(u)) throw new HttpError(403, 'Las oportunidades son solo para administradores')
  return u
}

function opportunityFields(b: Record<string, unknown>, creating: boolean) {
  const out: Record<string, unknown> = {}
  if (creating || 'title' in b) out.title = text(b.title, 'el título', 200)
  if ('status' in b) {
    if (!OPP_STATUSES.includes(b.status as string)) throw new HttpError(400, 'Estado inválido')
    out.status = b.status
  }
  if ('position' in b) {
    if (typeof b.position !== 'number' || !Number.isFinite(b.position)) throw new HttpError(400, 'Posición inválida')
    out.position = b.position
  }
  if ('amount' in b) {
    if (b.amount != null && (typeof b.amount !== 'number' || !Number.isFinite(b.amount) || b.amount < 0 || b.amount > 1e11)) {
      throw new HttpError(400, 'Monto inválido')
    }
    out.amount = b.amount ?? null
  }
  if ('currency' in b) {
    const cur = String(b.currency ?? '').toUpperCase()
    if (!/^[A-Z]{3}$/.test(cur)) throw new HttpError(400, 'Moneda inválida: usa un código de 3 letras, como CLP o USD')
    out.currency = cur
  }
  if ('contact' in b) out.contact = text(b.contact, 'el contacto', 200, false)
  if ('source' in b) out.source = text(b.source, 'el origen', 200, false)
  if ('description' in b) out.description = text(b.description, 'la descripción', 8000, false)
  if ('due_date' in b) {
    if (b.due_date != null && b.due_date !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(String(b.due_date))) throw new HttpError(400, 'Fecha inválida')
    out.due_date = b.due_date || null
  }
  return out
}

const readOpp = async (id: string) => {
  const { rows } = await pool.query(`${OPP} where o.id = $1`, [id])
  if (!rows[0]) throw new HttpError(404, 'Esa oportunidad no existe')
  return opp(rows[0])
}

app.get(`${V1}/opportunities`, async (c) => {
  commercial(c)
  const status = c.req.query('status')
  if (status && !OPP_STATUSES.includes(status)) throw new HttpError(400, 'Estado inválido')
  const { rows } = await pool.query(
    `${OPP} ${status ? 'where o.status = $2' : ''} order by array_position($1::text[], o.status), o.position`,
    status ? [OPP_STATUSES, status] : [OPP_STATUSES],
  )
  return c.json(rows.map(opp))
})

app.get(`${V1}/opportunities/:id`, async (c) => {
  commercial(c)
  const id = uuid(c.req.param('id'), 'la oportunidad')!
  const o = await readOpp(id)
  const atts = await pool.query('select * from attachments where opportunity_id = $1 and message_id is null order by created_at', [id])
  return c.json({ ...o, attachments: atts.rows.map(publicAttachment) })
})

app.on('POST', both('/opportunities'), async (c) => {
  const u = commercial(c)
  const b = await body(c)
  const f = { ...opportunityFields(b, true), created_by: u.id }
  const cols = Object.keys(f)
  const { rows } = await pool.query(
    `insert into opportunities (${cols.join(', ')}) values (${cols.map((_, i) => `$${i + 1}`).join(', ')}) returning id`,
    Object.values(f),
  )
  if ('entity_ids' in b) await replaceLinks('opportunity_entities', 'opportunity_id', 'entity_id', rows[0].id, idList(b.entity_ids, 'las entidades'))
  return c.json(await readOpp(rows[0].id))
})

app.on('PATCH', both('/opportunities/:id'), async (c) => {
  commercial(c)
  const id = uuid(c.req.param('id'), 'la oportunidad')!
  const b = await body(c)
  const f = opportunityFields(b, false)
  const cols = Object.keys(f)
  if (cols.length) {
    await pool.query(`update opportunities set ${cols.map((k, i) => `${k} = $${i + 2}`).join(', ')} where id = $1`, [id, ...Object.values(f)])
  }
  await readOpp(id)
  if ('entity_ids' in b) await replaceLinks('opportunity_entities', 'opportunity_id', 'entity_id', id, idList(b.entity_ids, 'las entidades'))
  return c.json(await readOpp(id))
})

app.on('DELETE', both('/opportunities/:id'), async (c) => {
  commercial(c)
  const id = uuid(c.req.param('id'), 'la oportunidad')!
  const files = await pool.query(
    `select storage_path from attachments where kind = 'file'
     and (opportunity_id = $1 or message_id in (select id from messages where opportunity_id = $1))`,
    [id],
  )
  await pool.query('delete from opportunities where id = $1', [id])
  await removeFiles(files.rows.map((r) => r.storage_path))
  return c.json({ ok: true })
})

// Oportunidad ganada: crea la producción en Brief. Pasan el título, la descripción y
// las entidades; el monto, el hilo y los adjuntos comerciales se quedan en la oportunidad.
app.on('POST', both('/opportunities/:id/convert'), async (c) => {
  const u = commercial(c)
  const id = uuid(c.req.param('id'), 'la oportunidad')!
  const b = await body(c)
  const o = (await readOpp(id)) as Record<string, unknown>
  if (o.production_id) throw new HttpError(409, 'Esta oportunidad ya tiene una producción')
  const members = 'member_ids' in b ? idList(b.member_ids, 'los participantes') : []
  const assignee = uuid(b.assignee_id, 'el responsable', false)
  const client = await pool.query(
    `select e.name from opportunity_entities oe join entities e on e.id = oe.entity_id
     where oe.opportunity_id = $1 order by (lower(e.kind) = 'cliente') desc, e.name limit 1`,
    [id],
  )
  const db = await pool.connect()
  try {
    await db.query('begin')
    const { rows } = await db.query(
      `insert into productions (title, description, client, assignee_id, created_by, position)
       values ($1, $2, $3, $4, $5, (select coalesce(max(position), 0) + 1 from productions where status = 'brief')) returning id`,
      [o.title, b.include_description === false ? null : o.description, client.rows[0]?.name ?? null, assignee, u.id],
    )
    const pid = rows[0].id as string
    await db.query('insert into production_entities (production_id, entity_id) select $1, entity_id from opportunity_entities where opportunity_id = $2', [pid, id])
    await db.query('insert into production_members (production_id, user_id) select $1, unnest($2::uuid[])', [pid, members])
    await db.query(`update opportunities set production_id = $2, status = 'ganada' where id = $1`, [id, pid])
    await db.query('commit')
    return c.json((await pool.query(`${PROD} where p.id = $1`, [pid])).rows[0])
  } catch (e) {
    await db.query('rollback').catch(() => {})
    throw e
  } finally {
    db.release()
  }
})

// ── Entidades (clientes, marcas, agencias…): las administra un admin ──

app.get(`${V1}/entities`, async (c) => c.json((await entitiesFor(member(c))).rows))

function entityFields(b: Record<string, unknown>, creating: boolean) {
  const out: Record<string, unknown> = {}
  if (creating || 'name' in b) out.name = text(b.name, 'el nombre', 120)
  if ('kind' in b) out.kind = text(b.kind, 'el tipo', 40)
  return out
}

app.on('POST', both('/entities'), async (c) => {
  commercial(c)
  const f = entityFields(await body(c), true)
  const cols = Object.keys(f)
  const { rows } = await pool.query(
    `insert into entities (${cols.join(', ')}) values (${cols.map((_, i) => `$${i + 1}`).join(', ')}) returning *`,
    Object.values(f),
  )
  return c.json(rows[0])
})

app.on('PATCH', both('/entities/:id'), async (c) => {
  commercial(c)
  const id = uuid(c.req.param('id'), 'la entidad')!
  const f = entityFields(await body(c), false)
  const cols = Object.keys(f)
  const r = cols.length
    ? await pool.query(`update entities set ${cols.map((k, i) => `${k} = $${i + 2}`).join(', ')} where id = $1 returning *`, [id, ...Object.values(f)])
    : await pool.query('select * from entities where id = $1', [id])
  if (!r.rows[0]) throw new HttpError(404, 'Esa entidad ya no existe')
  return c.json(r.rows[0])
})

app.on('DELETE', both('/entities/:id'), async (c) => {
  commercial(c)
  await pool.query('delete from entities where id = $1', [uuid(c.req.param('id'), 'la entidad')!])
  return c.json({ ok: true })
})

// ── Documentación del equipo: la lee todo el equipo; solo un admin la escribe ──

const DOC = `select d.*, u.full_name as updated_by_name from docs d left join users u on u.id = d.updated_by`
const DOC_SLUG = /^[a-z0-9][a-z0-9-]{0,59}$/

function docWriter(c: Ctx): User {
  const u = member(c)
  if (!isAdmin(u)) throw new HttpError(403, 'Solo un admin puede escribir la documentación')
  return u
}

function docFields(b: Record<string, unknown>, creating: boolean) {
  const out: Record<string, unknown> = {}
  if (creating || 'slug' in b) {
    const slug = text(b.slug, 'el identificador', 60)!
    if (!DOC_SLUG.test(slug)) throw new HttpError(400, 'Identificador inválido: minúsculas, números y guiones')
    out.slug = slug
  }
  if (creating || 'title' in b) out.title = text(b.title, 'el título', 120)
  if ('summary' in b) out.summary = text(b.summary, 'el resumen', 400, false)
  if ('body' in b) {
    if (typeof b.body !== 'string') throw new HttpError(400, 'El texto es inválido')
    if (b.body.length > 200_000) throw new HttpError(400, 'El texto es demasiado largo')
    out.body = b.body.replace(/\r\n/g, '\n')
  }
  if ('position' in b) {
    if (typeof b.position !== 'number' || !Number.isFinite(b.position)) throw new HttpError(400, 'Posición inválida')
    out.position = b.position
  }
  return out
}

/** Un identificador repetido da un error claro en vez de un 500. */
async function docQuery(sql: string, args: unknown[]) {
  try {
    return await pool.query(sql, args)
  } catch (e) {
    if ((e as { code?: string }).code === '23505') throw new HttpError(409, 'Ya hay un documento con ese identificador')
    throw e
  }
}

async function insertDoc(u: User, f: Record<string, unknown>) {
  if (!('position' in f)) f.position = (await pool.query('select coalesce(max(position), 0) + 1 as p from docs')).rows[0].p
  f.updated_by = u.id
  const cols = Object.keys(f)
  const { rows } = await docQuery(
    `insert into docs (${cols.join(', ')}) values (${cols.map((_, i) => `$${i + 1}`).join(', ')}) returning id`,
    Object.values(f),
  )
  return rows[0].id as string
}

async function updateDoc(u: User, id: string, f: Record<string, unknown>) {
  const cols = Object.keys(f)
  if (!cols.length) return
  const r = await docQuery(
    `update docs set ${cols.map((k, i) => `${k} = $${i + 2}`).join(', ')}, updated_by = $${cols.length + 2}, updated_at = now() where id = $1 returning id`,
    [id, ...Object.values(f), u.id],
  )
  if (!r.rows[0]) throw new HttpError(404, 'Ese documento ya no existe')
}

const docById = async (id: string) => (await pool.query(`${DOC} where d.id = $1`, [id])).rows[0]

app.get(`${V1}/docs`, async (c) => {
  member(c)
  const { rows } = await pool.query(`select d.slug, d.title, d.summary, d.updated_at, u.full_name as updated_by_name
    from docs d left join users u on u.id = d.updated_by order by d.position, d.title`)
  return c.json(rows)
})

app.get(`${V1}/docs/:slug`, async (c) => {
  member(c)
  const { rows } = await pool.query(`${DOC} where d.slug = $1`, [c.req.param('slug')])
  if (!rows[0]) throw new HttpError(404, 'No hay un documento con ese identificador')
  return c.json(rows[0])
})

app.on('POST', both('/docs'), async (c) => {
  const u = docWriter(c)
  return c.json(await docById(await insertDoc(u, docFields(await body(c), true))))
})

// Crea o reemplaza por identificador: lo usa el MCP para guardar un documento entero.
app.put(`${V1}/docs/:slug`, async (c) => {
  const u = docWriter(c)
  const { slug, ...rest } = docFields({ ...(await body(c)), slug: c.req.param('slug') }, true)
  const cur = await pool.query('select id from docs where slug = $1', [slug])
  if (cur.rows[0]) {
    await updateDoc(u, cur.rows[0].id, rest)
    return c.json({ ...(await docById(cur.rows[0].id)), created: false })
  }
  return c.json({ ...(await docById(await insertDoc(u, { slug, ...rest }))), created: true })
})

app.on('PATCH', both('/docs/:id'), async (c) => {
  const u = docWriter(c)
  const id = uuid(c.req.param('id'), 'el documento')!
  await updateDoc(u, id, docFields(await body(c), false))
  const doc = await docById(id)
  if (!doc) throw new HttpError(404, 'Ese documento ya no existe')
  return c.json(doc)
})

app.on('DELETE', both('/docs/:id'), async (c) => {
  docWriter(c)
  await pool.query('delete from docs where id = $1', [uuid(c.req.param('id'), 'el documento')!])
  return c.json({ ok: true })
})

// ── Canales y mensajes ──

app.on('POST', both('/channels'), async (c) => {
  const u = member(c)
  const name = text((await body(c)).name, 'el nombre del canal', 40)!
  if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(name)) throw new HttpError(400, 'Nombre de canal inválido')
  const { rows } = await pool.query('insert into channels (name, created_by) values ($1, $2) returning id, name, created_by, created_at', [name, u.id])
  return c.json(rows[0])
})

/** El canal, si existe y la cuenta puede administrarlo: un admin o quien lo creó. */
async function ownChannel(c: Ctx) {
  const u = member(c)
  const id = uuid(c.req.param('id'), 'el canal')!
  const { rows } = await pool.query('select id, created_by from channels where id = $1', [id])
  if (!rows[0]) throw new HttpError(404, 'Ese canal no existe')
  if (!isAdmin(u) && rows[0].created_by !== u.id) throw new HttpError(403, 'Solo un administrador o quien creó el canal puede cambiarlo')
  return id
}

app.on('PATCH', both('/channels/:id'), async (c) => {
  const id = await ownChannel(c)
  const name = text((await body(c)).name, 'el nombre del canal', 40)!
  if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(name)) throw new HttpError(400, 'Nombre de canal inválido')
  const { rows } = await pool.query('update channels set name = $1 where id = $2 returning id, name, created_by, created_at', [name, id])
  return c.json(rows[0])
})

// Borra el canal con sus mensajes y los archivos adjuntos en ellos.
app.on('DELETE', both('/channels/:id'), async (c) => {
  const id = await ownChannel(c)
  const files = await pool.query(
    `select storage_path from attachments where kind = 'file' and message_id in (select id from messages where channel_id = $1)`,
    [id],
  )
  await pool.query('delete from channels where id = $1', [id])
  await removeFiles(files.rows.map((r) => r.storage_path))
  return c.json({ ok: true })
})

/** Devuelve [columna, id] de la conversación: un canal, una producción o una oportunidad. */
async function conv(u: User, src: Record<string, unknown>): Promise<[string, string]> {
  const ch = uuid(src.channel_id, 'el canal', false)
  const pr = uuid(src.production_id, 'la producción', false)
  const op = uuid(src.opportunity_id, 'la oportunidad', false)
  if ([ch, pr, op].filter(Boolean).length !== 1) throw new HttpError(400, 'Indica un canal, una producción o una oportunidad')
  await assertScope(u, { production_id: pr, opportunity_id: op })
  return ch ? ['channel_id', ch] : pr ? ['production_id', pr] : ['opportunity_id', op!]
}

/** Suma a cada mensaje sus adjuntos (solo en la API pública; el frontend los lee aparte). */
async function withAttachments(rows: Record<string, unknown>[]) {
  if (!rows.length) return rows
  const atts = await pool.query('select * from attachments where message_id = any($1::uuid[]) order by created_at', [rows.map((r) => r.id)])
  return rows.map((r) => ({ ...r, attachments: atts.rows.filter((a) => a.message_id === r.id).map(publicAttachment) }))
}

// Para el aviso sonoro: el último mensaje ajeno en un canal o en una producción visible.
app.get('/api/messages/latest', async (c) => {
  const u = member(c)
  const adm = isAdmin(u)
  const { rows } = await pool.query(
    `select m.id, m.created_at from messages m
     where m.author_id <> $1 and m.opportunity_id is null
       and (m.production_id is null ${adm ? 'or true' : `or exists (select 1 from productions p where p.id = m.production_id and ${sees(1)})`})
     order by m.created_at desc limit 1`,
    [u.id],
  )
  return c.json(rows[0] ?? null)
})

// Por canal o producción visible: la fecha del último mensaje ajeno (`at`, para marcar los nuevos;
// null si solo escribió la cuenta) y la del último mensaje de cualquiera (`last`, para ordenar los hilos).
app.get('/api/messages/activity', async (c) => {
  const u = member(c)
  const adm = isAdmin(u)
  const { rows } = await pool.query(
    `select coalesce('p:' || m.production_id, 'c:' || m.channel_id) as key,
       max(m.created_at) filter (where m.author_id <> $1) as at, max(m.created_at) as last
     from messages m
     where m.opportunity_id is null
       and (m.production_id is null ${adm ? 'or true' : `or exists (select 1 from productions p where p.id = m.production_id and ${sees(1)})`})
     group by 1`,
    [u.id],
  )
  return c.json(rows)
})

app.on('GET', both('/messages'), async (c) => {
  const q = c.req.query()
  const [col, id] = await conv(member(c), q)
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
  const [col, id] = await conv(u, b)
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
  const { rows } = await pool.query('select author_id, production_id, opportunity_id from messages where id = $1', [id])
  if (!rows[0]) return c.json({ ok: true })
  await assertScope(u, rows[0])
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
  const opportunity_id = uuid(src.opportunity_id, 'la oportunidad', false)
  if (!production_id && !message_id && !opportunity_id) throw new HttpError(400, 'El adjunto debe ir en una producción, una oportunidad o un mensaje')
  if (production_id && opportunity_id) throw new HttpError(400, 'El adjunto va en una producción o en una oportunidad, no en ambas')
  return { production_id, message_id, opportunity_id }
}

app.on('POST', both('/attachments/link'), async (c) => {
  const u = member(c)
  const b = await body(c)
  const t = target(b)
  await assertScope(u, t)
  const url = httpUrl(b.url)
  const { rows } = await pool.query(
    `insert into attachments (kind, name, url, production_id, message_id, opportunity_id, created_by) values ('link', $1, $2, $3, $4, $5, $6) returning *`,
    [text(b.name, 'el nombre', 200, false) ?? new URL(url).hostname, url, t.production_id, t.message_id, t.opportunity_id, u.id],
  )
  return c.json(publicAttachment(rows[0]))
})

// El archivo viaja como cuerpo crudo de la petición; nombre y destino van en la query.
app.on('PUT', both('/attachments/file'), async (c) => {
  const u = member(c)
  const q = c.req.query()
  const t = target(q)
  await assertScope(u, t)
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
    const declaredMime = (c.req.header('content-type') ?? '').split(';')[0].trim().slice(0, 100) || null
    // PNG y JPG se guardan como WebP (mismo nombre base); toda imagen queda con su tamaño en píxeles.
    const img = await processImage(dest, name, declaredMime, size)
    await storage.save(stored, img.mime)
    const { rows } = await pool.query(
      `insert into attachments (kind, name, storage_path, size_bytes, mime, width, height, production_id, message_id, opportunity_id, created_by)
       values ('file', $1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning *`,
      [img.name, stored, img.size, img.mime, img.width, img.height, t.production_id, t.message_id, t.opportunity_id, u.id],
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

/** Respuesta con el archivo: inline solo lo que el navegador muestra sin riesgo, y siempre aislado. */
async function sendFile(a: { name: string; storage_path: string; mime: string | null }) {
  const file = await storage.open(a.storage_path)
  if (!file) throw new HttpError(404, 'Ese archivo ya no existe')
  const inline = !!a.mime && INLINE.has(a.mime)
  return new Response(file.body, {
    headers: {
      'Content-Type': inline ? a.mime! : 'application/octet-stream',
      ...(file.size == null ? {} : { 'Content-Length': String(file.size) }),
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(a.name)}`,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "sandbox; default-src 'none'; media-src 'self'; img-src 'self'; style-src 'unsafe-inline'",
      'Cache-Control': 'private, no-store',
    },
  })
}

app.on('GET', both('/attachments/:id/file'), async (c) => {
  const u = member(c)
  const id = uuid(c.req.param('id'), 'el adjunto')!
  const { rows } = await pool.query(
    `select name, storage_path, mime, production_id, message_id, opportunity_id from attachments where id = $1 and kind = 'file'`,
    [id],
  )
  const a = rows[0]
  if (!a) throw new HttpError(404, 'Ese archivo ya no existe')
  await assertScope(u, a)
  return sendFile(a)
})

app.on('DELETE', both('/attachments/:id'), async (c) => {
  const u = member(c)
  const id = uuid(c.req.param('id'), 'el adjunto')!
  const { rows } = await pool.query('select created_by, storage_path, production_id, message_id, opportunity_id from attachments where id = $1', [id])
  if (!rows[0]) return c.json({ ok: true })
  await assertScope(u, rows[0])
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
  const viewer = member(c)
  // Evita que un proxy intermedio (nginx) retenga los eventos.
  c.header('X-Accel-Buffering', 'no')
  return streamSSE(c, async (stream) => {
    const send = (table: string) => {
      // Lo comercial no se anuncia a quien no es admin.
      if (table === 'opportunities' && !isAdmin(viewer)) return
      void stream.writeSSE({ data: table }).catch(() => {})
    }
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

// ── Validador: líneas → piezas → versiones, con votos y link de revisión ──

const PIECE_STATUSES = ['borrador', 'revision', 'aprobada', 'enviada', 'aprobada_cliente', 'cambios', 'descartada']
const VOTES = ['favor', 'cambios', 'contra']

function oneOf(v: unknown, list: string[], field: string): string {
  if (typeof v !== 'string' || !list.includes(v)) throw new HttpError(400, `${field} inválido: usa ${list.join(', ')}`)
  return v
}

/** Líneas con sus piezas, versiones, votos y links vigentes, de lo que la cuenta ve. */
async function linesFor(u: User, productionId?: string) {
  const args: unknown[] = []
  const where: string[] = []
  if (productionId) where.push(`l.production_id = $${args.push(productionId)}`)
  if (!isAdmin(u)) where.push(`exists (select 1 from productions p where p.id = l.production_id and ${sees(args.push(u.id))})`)
  const lines = (await pool.query(`select l.* from lines l ${where.length ? `where ${where.join(' and ')}` : ''} order by l.position, l.created_at`, args)).rows
  if (!lines.length) return []
  const pieces = (await pool.query('select * from pieces where line_id = any($1::uuid[]) order by position, created_at', [lines.map((l) => l.id)])).rows
  const versions = (await pool.query('select * from piece_versions where piece_id = any($1::uuid[]) order by number', [pieces.map((p) => p.id)])).rows
  const vids = versions.map((v) => v.id)
  const votes = (await pool.query('select version_id, user_id, value, comment, created_at from piece_votes where version_id = any($1::uuid[]) order by created_at', [vids])).rows
  // El link vigente más reciente de cada versión, con la respuesta del cliente a esa pieza.
  const links = (
    await pool.query(
      `select r.id, i.version_id, r.created_by, r.created_at, i.decision, r.reviewer_name, i.comment, i.responded_at, r.token, r.production_id,
              (select count(*)::int from review_link_items x where x.link_id = r.id) as pieces
       from review_link_items i join review_links r on r.id = i.link_id
       where i.version_id = any($1::uuid[]) and r.revoked_at is null order by r.created_at desc`,
      [vids],
    )
  ).rows
  // El link se puede volver a copiar solo si la cuenta administra la producción.
  const prods = (await pool.query('select id, created_by, assignee_id from productions where id = any($1::uuid[])', [[...new Set(lines.map((l) => l.production_id))]])).rows
  for (const r of links) {
    const prod = prods.find((p) => p.id === r.production_id)
    r.path = prod && manages(u, prod) && r.token ? `/r/${r.token}` : null
    delete r.token
    delete r.production_id
  }
  const comments = (
    await pool.query(
      `select id, version_id, author_id, client_name, time_seconds, body, resolved, created_at
       from piece_comments where version_id = any($1::uuid[]) order by created_at`,
      [vids],
    )
  ).rows
  return lines.map((l) => ({
    ...l,
    pieces: pieces
      .filter((p) => p.line_id === l.id)
      .map((p) => ({
        ...p,
        versions: versions
          .filter((v) => v.piece_id === p.id)
          .map((v) => ({
            ...v,
            votes: votes.filter((x) => x.version_id === v.id),
            comments: comments.filter((x) => x.version_id === v.id),
            review: links.find((x) => x.version_id === v.id) ?? null,
          })),
      })),
  }))
}

/** Cambian estados, descartan y manejan los links: un admin, o quien creó o tiene a cargo la producción. */
const manages = (u: User, prod: Record<string, unknown>) => isAdmin(u) || prod.created_by === u.id || prod.assignee_id === u.id
function needManager(u: User, prod: Record<string, unknown>) {
  if (!manages(u, prod)) throw new HttpError(403, 'Solo un administrador o el responsable de la producción puede hacerlo')
}

async function lineOf(u: User, id: string) {
  const { rows } = await pool.query('select * from lines where id = $1', [id])
  if (!rows[0]) throw new HttpError(404, 'Esa línea no existe')
  return { line: rows[0], prod: await production(u, rows[0].production_id) }
}
async function pieceOf(u: User, id: string) {
  const { rows } = await pool.query('select * from pieces where id = $1', [id])
  if (!rows[0]) throw new HttpError(404, 'Esa pieza no existe')
  return { piece: rows[0], ...(await lineOf(u, rows[0].line_id)) }
}
async function versionOf(u: User, id: string) {
  const { rows } = await pool.query('select * from piece_versions where id = $1', [id])
  if (!rows[0]) throw new HttpError(404, 'Esa versión no existe')
  return { version: rows[0], ...(await pieceOf(u, rows[0].piece_id)) }
}

app.on('GET', both('/productions/:id/lines'), async (c) => {
  const u = member(c)
  const id = uuid(c.req.param('id'), 'la producción')!
  await production(u, id)
  return c.json(await linesFor(u, id))
})

app.on('POST', both('/lines'), async (c) => {
  const u = member(c)
  const b = await body(c)
  const pid = uuid(b.production_id, 'la producción')!
  await production(u, pid)
  const name = text(b.name, 'el nombre de la línea', 120)!
  const { rows } = await pool.query(
    `insert into lines (production_id, name, position, created_by)
     values ($1, $2, (select coalesce(max(position), 0) + 1 from lines where production_id = $1), $3) returning *`,
    [pid, name, u.id],
  )
  return c.json({ ...rows[0], pieces: [] })
})

app.on('PATCH', both('/lines/:id'), async (c) => {
  const u = member(c)
  const { line, prod } = await lineOf(u, uuid(c.req.param('id'), 'la línea')!)
  const b = await body(c)
  const sets: string[] = []
  const args: unknown[] = [line.id]
  if ('name' in b) {
    if (line.created_by !== u.id) needManager(u, prod)
    sets.push(`name = $${args.push(text(b.name, 'el nombre de la línea', 120))}`)
  }
  if ('discarded' in b) {
    needManager(u, prod)
    if (typeof b.discarded !== 'boolean') throw new HttpError(400, '"discarded" debe ser true o false')
    sets.push(`discarded = $${args.push(b.discarded)}`)
  }
  if ('position' in b) {
    needManager(u, prod)
    if (typeof b.position !== 'number' || !Number.isFinite(b.position)) throw new HttpError(400, 'Posición inválida')
    sets.push(`position = $${args.push(b.position)}`)
  }
  if (!sets.length) throw new HttpError(400, 'No hay nada que cambiar')
  await pool.query(`update lines set ${sets.join(', ')} where id = $1`, args)
  return c.json((await linesFor(u, line.production_id)).find((l) => l.id === line.id))
})

// Borra la línea con sus piezas, versiones y votos. Los adjuntos de la producción se conservan.
app.on('DELETE', both('/lines/:id'), async (c) => {
  const u = member(c)
  const { line, prod } = await lineOf(u, uuid(c.req.param('id'), 'la línea')!)
  needManager(u, prod)
  await pool.query('delete from lines where id = $1', [line.id])
  return c.json({ ok: true })
})

/** El adjunto debe ser de la misma producción (de la tarjeta o de un mensaje de su hilo). */
async function ownAttachment(att: string, productionId: string) {
  const ok = await pool.query(
    `select 1 from attachments a left join messages m on m.id = a.message_id
     where a.id = $1 and coalesce(a.production_id, m.production_id) = $2`,
    [att, productionId],
  )
  if (!ok.rows[0]) throw new HttpError(400, 'Ese adjunto no pertenece a esta producción')
}

const fullPiece = async (u: User, productionId: string, id: string) =>
  (await linesFor(u, productionId)).flatMap((l) => l.pieces).find((p) => p.id === id)

// Pieza nueva en una línea: nombre y tipo libres. Con un adjunto nace con su v1 en revisión; sin él, en borrador.
app.on('POST', both('/lines/:id/pieces'), async (c) => {
  const u = member(c)
  const { line } = await lineOf(u, uuid(c.req.param('id'), 'la línea')!)
  const b = await body(c)
  const name = text(b.name, 'el nombre de la pieza', 120)!
  const kind = text(b.kind, 'el tipo de pieza', 40)!
  const att = uuid(b.attachment_id, 'el adjunto', false)
  const note = text(b.note, 'la nota', 2000, false)
  if (att) await ownAttachment(att, line.production_id)
  const dup = await pool.query('select 1 from pieces where line_id = $1 and lower(name) = lower($2)', [line.id, name])
  if (dup.rows[0]) throw new HttpError(409, 'Esa línea ya tiene una pieza con ese nombre')
  const db = await pool.connect()
  try {
    await db.query('begin')
    const piece = (
      await db.query(
        `insert into pieces (line_id, name, kind, status, position)
         values ($1, $2, $3, $4, (select coalesce(max(position), 0) + 1 from pieces where line_id = $1)) returning id`,
        [line.id, name, kind, att ? 'revision' : 'borrador'],
      )
    ).rows[0]
    if (att) await db.query('insert into piece_versions (piece_id, number, attachment_id, note, created_by) values ($1, 1, $2, $3, $4)', [piece.id, att, note, u.id])
    await db.query('commit')
    return c.json(await fullPiece(u, line.production_id, piece.id))
  } catch (e) {
    await db.query('rollback').catch(() => {})
    throw e
  } finally {
    db.release()
  }
})

// Nueva versión de una pieza: apunta a un adjunto de la misma producción y toma el número siguiente.
app.on('POST', both('/pieces/:id/versions'), async (c) => {
  const u = member(c)
  const { piece, line } = await pieceOf(u, uuid(c.req.param('id'), 'la pieza')!)
  const b = await body(c)
  const att = uuid(b.attachment_id, 'el adjunto')!
  const note = text(b.note, 'la nota', 2000, false)
  await ownAttachment(att, line.production_id)
  const used = await pool.query('select number from piece_versions where piece_id = $1 and attachment_id = $2', [piece.id, att])
  if (used.rows[0]) throw new HttpError(409, `Ese adjunto ya es la v${used.rows[0].number} de esta pieza`)
  const db = await pool.connect()
  try {
    await db.query('begin')
    // Una versión nueva vuelve la pieza a revisión interna (salvo que esté descartada).
    await db.query(`update pieces set status = case when status = 'descartada' then status else 'revision' end, updated_at = now() where id = $1`, [piece.id])
    const { rows } = await db.query(
      `insert into piece_versions (piece_id, number, attachment_id, note, created_by)
       values ($1, (select coalesce(max(number), 0) + 1 from piece_versions where piece_id = $1), $2, $3, $4) returning *`,
      [piece.id, att, note, u.id],
    )
    await db.query('commit')
    return c.json({ ...rows[0], votes: [], comments: [], review: null })
  } catch (e) {
    await db.query('rollback').catch(() => {})
    throw e
  } finally {
    db.release()
  }
})

// Borra la pieza con sus versiones y votos. Los adjuntos de la producción se conservan.
app.on('DELETE', both('/pieces/:id'), async (c) => {
  const u = member(c)
  const { piece, prod } = await pieceOf(u, uuid(c.req.param('id'), 'la pieza')!)
  needManager(u, prod)
  await pool.query('delete from pieces where id = $1', [piece.id])
  return c.json({ ok: true })
})

app.on('DELETE', both('/versions/:id'), async (c) => {
  const u = member(c)
  const { version, prod } = await versionOf(u, uuid(c.req.param('id'), 'la versión')!)
  if (version.created_by !== u.id) needManager(u, prod)
  await pool.query('delete from piece_versions where id = $1', [version.id])
  return c.json({ ok: true })
})

app.on('PUT', both('/versions/:id/vote'), async (c) => {
  const u = member(c)
  const { version } = await versionOf(u, uuid(c.req.param('id'), 'la versión')!)
  const b = await body(c)
  const value = oneOf(b.value, VOTES, 'El voto')
  const comment = text(b.comment, 'el comentario', 2000, false)
  await pool.query(
    `insert into piece_votes (version_id, user_id, value, comment) values ($1, $2, $3, $4)
     on conflict (version_id, user_id) do update set value = excluded.value, comment = excluded.comment, created_at = now()`,
    [version.id, u.id, value, comment],
  )
  return c.json({ version_id: version.id, user_id: u.id, value, comment })
})

app.on('DELETE', both('/versions/:id/vote'), async (c) => {
  const u = member(c)
  const { version } = await versionOf(u, uuid(c.req.param('id'), 'la versión')!)
  await pool.query('delete from piece_votes where version_id = $1 and user_id = $2', [version.id, u.id])
  return c.json({ ok: true })
})

// Nombre y tipo los cambia cualquiera que vea la producción; estado, nota del cliente, orden y línea, quien la maneja.
app.on('PATCH', both('/pieces/:id'), async (c) => {
  const u = member(c)
  const { piece, line, prod } = await pieceOf(u, uuid(c.req.param('id'), 'la pieza')!)
  const b = await body(c)
  const sets: string[] = ['updated_at = now()']
  const args: unknown[] = [piece.id]
  let lineId = piece.line_id as string
  if (['status', 'client_note', 'line_id', 'position'].some((k) => k in b)) needManager(u, prod)
  if ('line_id' in b) {
    lineId = uuid(b.line_id, 'la línea')!
    const dest = await pool.query('select production_id from lines where id = $1', [lineId])
    if (dest.rows[0]?.production_id !== line.production_id) throw new HttpError(400, 'Esa línea no es de esta producción')
    sets.push(`line_id = $${args.push(lineId)}`)
  }
  if ('name' in b) sets.push(`name = $${args.push(text(b.name, 'el nombre de la pieza', 120))}`)
  if ('name' in b || 'line_id' in b) {
    const name = 'name' in b ? (args.at(-1) as string) : piece.name
    const dup = await pool.query('select 1 from pieces where line_id = $1 and lower(name) = lower($2) and id <> $3', [lineId, name, piece.id])
    if (dup.rows[0]) throw new HttpError(409, 'Esa línea ya tiene una pieza con ese nombre')
  }
  if ('kind' in b) sets.push(`kind = $${args.push(text(b.kind, 'el tipo de pieza', 40))}`)
  if ('status' in b) sets.push(`status = $${args.push(oneOf(b.status, PIECE_STATUSES, 'El estado'))}`)
  if ('client_note' in b) sets.push(`client_note = $${args.push(text(b.client_note, 'la nota del cliente', 4000, false))}`)
  if ('position' in b) {
    if (typeof b.position !== 'number' || !Number.isFinite(b.position)) throw new HttpError(400, 'Posición inválida')
    sets.push(`position = $${args.push(b.position)}`)
  }
  if (sets.length === 1) throw new HttpError(400, 'No hay nada que cambiar')
  const { rows } = await pool.query(`update pieces set ${sets.join(', ')} where id = $1 returning *`, args)
  return c.json(rows[0])
})

/**
 * Crea un link público con una o varias versiones y, si se quiere, adjuntos de apoyo (o solo adjuntos).
 * El token se guarda junto a su hash para que quien administra la producción pueda volver a copiar el link.
 */
async function makeReviewLink(c: Ctx, u: User, productionId: string, versionIds: string[], assetIds: string[]) {
  const token = `rv_${randomBytes(24).toString('base64url')}`
  const db = await pool.connect()
  try {
    await db.query('begin')
    const { rows } = await db.query('insert into review_links (production_id, token_hash, token, created_by) values ($1, $2, $3, $4) returning id, created_at', [productionId, sha256(token), token, u.id])
    for (const [i, v] of versionIds.entries()) await db.query('insert into review_link_items (link_id, version_id, position) values ($1, $2, $3)', [rows[0].id, v, i])
    for (const a of assetIds) await db.query('insert into review_link_assets (link_id, attachment_id) values ($1, $2)', [rows[0].id, a])
    await db.query(
      `update pieces set status = 'enviada', updated_at = now()
       where status <> 'descartada' and id in (select piece_id from piece_versions where id = any($1::uuid[]))`,
      [versionIds],
    )
    await db.query('commit')
    return { ...rows[0], url: `${publicOrigin(c.req.raw)}/r/${token}`, path: `/r/${token}` }
  } catch (e) {
    await db.query('rollback').catch(() => {})
    throw e
  } finally {
    db.release()
  }
}

// Link de una sola versión. Generar otro desactiva los anteriores que solo llevaban esa versión.
app.on('POST', both('/versions/:id/review-link'), async (c) => {
  const u = member(c)
  const { version, line, prod } = await versionOf(u, uuid(c.req.param('id'), 'la versión')!)
  needManager(u, prod)
  if (!version.attachment_id) throw new HttpError(400, 'Esa versión ya no tiene archivo')
  await pool.query(
    `update review_links r set revoked_at = now()
     where r.revoked_at is null and exists (select 1 from review_link_items i where i.link_id = r.id and i.version_id = $1)
       and (select count(*) from review_link_items i where i.link_id = r.id) = 1`,
    [version.id],
  )
  const made = await makeReviewLink(c, u, line.production_id, [version.id], [])
  return c.json({ ...made, version_id: version.id })
})

const cappedIds = (v: unknown, field: string, max: number): string[] => {
  if (v == null) return []
  if (!Array.isArray(v) || v.length > max) throw new HttpError(400, `${field}: debe ser una lista de hasta ${max} ids`)
  return [...new Set(v.map((x) => uuid(x, field)!))]
}

/**
 * «Compartir»: el link vigente que lleva solo esa versión o solo ese archivo; si no hay uno que se
 * pueda volver a copiar, lo crea. Así compartir dos veces entrega el mismo link.
 */
async function shareLink(c: Ctx, u: User, productionId: string, versionId: string | null, attachmentId: string | null) {
  const { rows } = await pool.query(
    `select r.id, r.created_at, r.token from review_links r
     where r.production_id = $1 and r.revoked_at is null and r.token is not null
       and (select count(*) from review_link_items i where i.link_id = r.id) = $2
       and (select count(*) from review_link_assets s where s.link_id = r.id) = $3
       and ($4::uuid is null or exists (select 1 from review_link_items i where i.link_id = r.id and i.version_id = $4))
       and ($5::uuid is null or exists (select 1 from review_link_assets s where s.link_id = r.id and s.attachment_id = $5))
     order by r.created_at desc limit 1`,
    [productionId, versionId ? 1 : 0, attachmentId ? 1 : 0, versionId, attachmentId],
  )
  const r = rows[0]
  if (r) return { id: r.id, created_at: r.created_at, url: `${publicOrigin(c.req.raw)}/r/${r.token}`, path: `/r/${r.token}`, reused: true }
  return { ...(await makeReviewLink(c, u, productionId, versionId ? [versionId] : [], attachmentId ? [attachmentId] : [])), reused: false }
}

app.on('POST', both('/versions/:id/share'), async (c) => {
  const u = member(c)
  const { version, line, prod } = await versionOf(u, uuid(c.req.param('id'), 'la versión')!)
  needManager(u, prod)
  if (!version.attachment_id) throw new HttpError(400, 'Esa versión ya no tiene archivo')
  return c.json({ ...(await shareLink(c, u, line.production_id, version.id, null)), version_id: version.id })
})

// Compartir un adjunto: si es la última versión de una pieza se comparte esa versión (el cliente puede
// responder); si no, solo el archivo, para verlo.
app.on('POST', both('/attachments/:id/share'), async (c) => {
  const u = member(c)
  const id = uuid(c.req.param('id'), 'el adjunto')!
  const { rows } = await pool.query(
    `select a.id, coalesce(a.production_id, m.production_id) as production_id from attachments a left join messages m on m.id = a.message_id where a.id = $1`,
    [id],
  )
  if (!rows[0]?.production_id) throw new HttpError(404, 'Ese adjunto no es de una producción')
  const pid = rows[0].production_id as string
  needManager(u, await production(u, pid))
  const v = (
    await pool.query(
      `select v.id from piece_versions v join pieces pc on pc.id = v.piece_id join lines l on l.id = pc.line_id
       where v.attachment_id = $1 and l.production_id = $2 and pc.status <> 'descartada'
         and v.number = (select max(x.number) from piece_versions x where x.piece_id = v.piece_id)
       order by v.created_at desc limit 1`,
      [id, pid],
    )
  ).rows[0]
  return c.json(await shareLink(c, u, pid, v?.id ?? null, v ? null : id))
})

// Link con varias piezas (una versión de cada una) y material de apoyo: adjuntos de la misma producción.
app.on('POST', both('/review-links'), async (c) => {
  const u = member(c)
  const b = await body(c)
  const pid = uuid(b.production_id, 'la producción')!
  needManager(u, await production(u, pid))
  const versions = cappedIds(b.version_ids, 'las versiones', 20)
  const assets = cappedIds(b.attachment_ids, 'el material de apoyo', 30)
  if (!versions.length && !assets.length) throw new HttpError(400, 'Elige al menos una pieza o un archivo para el link')
  const ok = await pool.query(
    `select v.id, v.attachment_id from piece_versions v join pieces pc on pc.id = v.piece_id join lines l on l.id = pc.line_id
     where v.id = any($1::uuid[]) and l.production_id = $2`,
    [versions, pid],
  )
  if (ok.rows.length !== versions.length) throw new HttpError(400, 'Alguna versión no es de esta producción')
  if (ok.rows.some((v) => !v.attachment_id)) throw new HttpError(400, 'Alguna versión ya no tiene archivo')
  for (const a of assets) await ownAttachment(a, pid)
  return c.json(await makeReviewLink(c, u, pid, versions, assets))
})

// Links vigentes de una producción, con lo que llevan y lo que respondió el cliente.
app.on('GET', both('/productions/:id/review-links'), async (c) => {
  const u = member(c)
  const pid = uuid(c.req.param('id'), 'la producción')!
  const prod = await production(u, pid)
  const links = (await pool.query('select id, created_by, created_at, reviewer_name, token from review_links where production_id = $1 and revoked_at is null order by created_at desc', [pid])).rows
  const mine = manages(u, prod)
  for (const l of links) {
    l.path = mine && l.token ? `/r/${l.token}` : null
    delete l.token
  }
  const ids = links.map((l) => l.id)
  const items = (
    await pool.query(
      `select i.link_id, i.version_id, v.number, pc.name as piece, l.name as line, i.decision, i.comment, i.responded_at
       from review_link_items i join piece_versions v on v.id = i.version_id join pieces pc on pc.id = v.piece_id join lines l on l.id = pc.line_id
       where i.link_id = any($1::uuid[]) order by i.position`,
      [ids],
    )
  ).rows
  const assets = (await pool.query('select s.link_id, a.id, a.name from review_link_assets s join attachments a on a.id = s.attachment_id where s.link_id = any($1::uuid[]) order by a.name', [ids])).rows
  return c.json(links.map((l) => ({ ...l, items: items.filter((i) => i.link_id === l.id), assets: assets.filter((a) => a.link_id === l.id).map((a) => ({ id: a.id, name: a.name })) })))
})

app.on('DELETE', both('/review-links/:id'), async (c) => {
  const u = member(c)
  const id = uuid(c.req.param('id'), 'el link')!
  const { rows } = await pool.query('select production_id from review_links where id = $1', [id])
  if (!rows[0]) return c.json({ ok: true })
  needManager(u, await production(u, rows[0].production_id))
  await pool.query('update review_links set revoked_at = now() where id = $1 and revoked_at is null', [id])
  return c.json({ ok: true })
})

// ── Comentarios de una versión, con marca de tiempo opcional ──

const seconds = (v: unknown): number | null => {
  if (v == null || v === '') return null
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v >= 86400) throw new HttpError(400, 'El tiempo del comentario no es válido')
  return Math.round(v * 10) / 10
}

app.on('POST', both('/versions/:id/comments'), async (c) => {
  const u = member(c)
  const { version } = await versionOf(u, uuid(c.req.param('id'), 'la versión')!)
  const b = await body(c)
  const { rows } = await pool.query(
    `insert into piece_comments (version_id, author_id, time_seconds, body) values ($1, $2, $3, $4)
     returning id, version_id, author_id, client_name, time_seconds, body, resolved, created_at`,
    [version.id, u.id, seconds(b.time_seconds), text(b.body, 'el comentario', 4000)],
  )
  return c.json(rows[0])
})

async function commentOf(u: User, id: string) {
  const { rows } = await pool.query('select * from piece_comments where id = $1', [id])
  if (!rows[0]) throw new HttpError(404, 'Ese comentario no existe')
  return { comment: rows[0], ...(await versionOf(u, rows[0].version_id)) }
}

// Marcar como resuelto lo hace cualquiera que vea la producción.
app.on('PATCH', both('/comments/:id'), async (c) => {
  const u = member(c)
  const { comment } = await commentOf(u, uuid(c.req.param('id'), 'el comentario')!)
  const b = await body(c)
  if (typeof b.resolved !== 'boolean') throw new HttpError(400, '"resolved" debe ser true o false')
  await pool.query('update piece_comments set resolved = $2 where id = $1', [comment.id, b.resolved])
  return c.json({ ok: true })
})

app.on('DELETE', both('/comments/:id'), async (c) => {
  const u = member(c)
  const { comment, prod } = await commentOf(u, uuid(c.req.param('id'), 'el comentario')!)
  if (comment.author_id !== u.id) needManager(u, prod)
  await pool.query('delete from piece_comments where id = $1', [comment.id])
  return c.json({ ok: true })
})

// ── Revisión pública: el cliente entra con el link, sin cuenta ──

const hits = new Map<string, { n: number; reset: number }>()
/** Tope de peticiones por IP y por minuto para las rutas sin cuenta. */
function throttle(c: Ctx, bucket: string, max: number) {
  const now = Date.now()
  if (hits.size > 5000) for (const [k, v] of hits) if (v.reset < now) hits.delete(k)
  const key = `${bucket}:${clientIp(c)}`
  const h = hits.get(key)
  if (!h || h.reset < now) hits.set(key, { n: 1, reset: now + 60_000 })
  else if (++h.n > max) throw new HttpError(429, 'Demasiadas peticiones. Espera un minuto.')
}

type Att = Record<string, unknown> & { id: string; kind: string; name: string; storage_path: string; mime: string | null }
const ATT_COLS = 'a.id, a.kind, a.name, a.url, a.storage_path, a.size_bytes, a.mime, a.width, a.height, a.created_at'

/** Adjuntos de la producción que un Markdown inserta con ![](nombre): se sirven junto con él. */
async function embedded(main: Att | null | undefined, productionId: string): Promise<Att[]> {
  if (!main || main.kind !== 'file' || !/\.(md|markdown)$/i.test(main.name)) return []
  const file = await storage.open(main.storage_path)
  const md = file ? (await new Response(file.body).text()).slice(0, 400_000) : ''
  const names = new Set<string>()
  for (const m of md.matchAll(/!\[[^\]]*\]\(\s*<?([^)>\s][^)>]*?)>?\s*\)/g)) {
    let ref = m[1]
    try {
      ref = decodeURIComponent(ref)
    } catch {
      /* se usa tal cual */
    }
    ref = ref.trim().toLowerCase()
    for (const n of [ref, ref.split(/[\\/]/).pop()!]) for (const alias of imageAliases(n)) names.add(alias)
  }
  if (!names.size) return []
  return (
    await pool.query(
      `select ${ATT_COLS} from attachments a left join messages m on m.id = a.message_id
       where a.kind = 'file' and a.id <> $1 and coalesce(a.production_id, m.production_id) = $2 and lower(a.name) = any($3::text[])`,
      [main.id, productionId, [...names]],
    )
  ).rows
}

/**
 * Lo que un link vigente deja ver: las versiones que lleva, el material de apoyo elegido y,
 * de los Markdown, los adjuntos que insertan. Nada más de la tarjeta.
 */
async function reviewOf(c: Ctx) {
  throttle(c, 'rv', 240)
  const token = c.req.param('token') ?? ''
  const { rows } = /^rv_[A-Za-z0-9_-]{32}$/.test(token)
    ? await pool.query(
        `select r.id, r.created_by as link_by, r.reviewer_name, r.production_id, p.title as production
         from review_links r join productions p on p.id = r.production_id
         where r.token_hash = $1 and r.revoked_at is null`,
        [sha256(token)],
      )
    : { rows: [] }
  const link = rows[0]
  if (!link) throw new HttpError(404, 'Este link de revisión no existe o fue desactivado')
  const items = (
    await pool.query(
      `select i.id, i.decision, i.comment, i.responded_at, v.id as version_id, v.number, v.note, v.attachment_id,
              pc.id as piece_id, pc.kind, pc.name as piece, l.name as line
       from review_link_items i join piece_versions v on v.id = i.version_id join pieces pc on pc.id = v.piece_id join lines l on l.id = pc.line_id
       where i.link_id = $1 order by i.position`,
      [link.id],
    )
  ).rows
  const allowed = new Map<string, Att>()
  const attOf = async (id: string | null) => (id ? ((await pool.query(`select ${ATT_COLS} from attachments a where a.id = $1`, [id])).rows[0] as Att | undefined) : undefined) ?? null
  for (const it of items) {
    it.main = await attOf(it.attachment_id)
    it.siblings = await embedded(it.main, link.production_id)
    for (const a of [it.main, ...it.siblings]) if (a) allowed.set(a.id, a)
  }
  const assets = (await pool.query(`select ${ATT_COLS} from review_link_assets s join attachments a on a.id = s.attachment_id where s.link_id = $1 order by a.name`, [link.id])).rows as Att[]
  const assetSiblings: Att[] = []
  for (const a of assets) {
    allowed.set(a.id, a)
    for (const sib of await embedded(a, link.production_id)) {
      allowed.set(sib.id, sib)
      assetSiblings.push(sib)
    }
  }
  if (!items.length && !assets.length) throw new HttpError(404, 'Este link de revisión ya no tiene piezas')
  return { link, items, assets, assetSiblings, allowed }
}

const reviewFile = (a: Record<string, unknown>) => ({ id: a.id, kind: a.kind, name: a.name, url: a.url, size_bytes: a.size_bytes, mime: a.mime, width: a.width, height: a.height, created_at: a.created_at })

app.get('/api/review/:token', async (c) => {
  const { link, items, assets, assetSiblings } = await reviewOf(c)
  // El cliente ve solo lo que se comentó desde este mismo link, nunca lo del equipo ni lo de otro link.
  const comments = (
    await pool.query(
      `select id, version_id, client_name, time_seconds, body, created_at from piece_comments
       where link_id = $1 and client_name is not null and version_id = any($2::uuid[]) order by created_at`,
      [link.id, items.map((i) => i.version_id)],
    )
  ).rows
  return c.json({
    production: link.production,
    reviewer_name: link.reviewer_name,
    items: items.map((i) => ({
      id: i.id,
      line: i.line,
      piece: i.piece,
      kind: i.kind,
      version: i.number,
      note: i.note,
      attachment: i.main ? reviewFile(i.main) : null,
      siblings: i.siblings.map(reviewFile),
      decision: i.decision,
      comment: i.comment,
      responded_at: i.responded_at,
      comments: comments.filter((x) => x.version_id === i.version_id).map((x) => ({ id: x.id, name: x.client_name, time_seconds: x.time_seconds, body: x.body, created_at: x.created_at })),
    })),
    assets: assets.map(reviewFile),
    asset_siblings: assetSiblings.map(reviewFile),
  })
})

app.get('/api/review/:token/file/:id', async (c) => {
  const { allowed } = await reviewOf(c)
  const a = allowed.get(c.req.param('id') ?? '')
  if (!a || a.kind !== 'file') throw new HttpError(404, 'Ese archivo no es parte de esta revisión')
  return sendFile(a)
})

/** La pieza del link a la que apunta la petición; si el link lleva una sola, no hace falta nombrarla. */
function itemOf(items: Record<string, unknown>[], id: unknown) {
  const it = id == null && items.length === 1 ? items[0] : items.find((x) => x.id === id)
  if (!it) throw new HttpError(400, 'Indica a qué pieza del link corresponde')
  return it
}

app.post('/api/review/:token', async (c) => {
  throttle(c, 'rv-post', 20)
  const { link, items } = await reviewOf(c)
  const b = await body(c)
  const it = itemOf(items, b.item)
  const decision = oneOf(b.decision, ['aprobada', 'cambios'], 'La respuesta')
  const name = text(b.name, 'tu nombre', 120)!
  const comment = text(b.comment, 'el comentario', 4000, false)
  if (decision === 'cambios' && !comment) {
    const said = await pool.query('select 1 from piece_comments where link_id = $1 and version_id = $2 limit 1', [link.id, it.version_id])
    if (!said.rows[0]) throw new HttpError(400, 'Cuéntanos qué cambiarías: escribe un comentario')
  }
  await pool.query('update review_links set reviewer_name = $2 where id = $1', [link.id, name])
  await pool.query('update review_link_items set decision = $2, comment = $3, responded_at = now() where id = $1', [it.id, decision, comment])
  await pool.query(`update pieces set status = $2, client_note = $3, updated_at = now() where id = $1 and status <> 'descartada'`, [
    it.piece_id,
    decision === 'aprobada' ? 'aprobada_cliente' : 'cambios',
    comment ? `${name}: ${comment}` : decision === 'aprobada' ? `${name} aprobó sin comentarios.` : `${name} pidió cambios: revisa sus comentarios en la versión.`,
  ])
  // Queda constancia en el hilo, a nombre de quien creó el link.
  await pool.query('insert into messages (production_id, author_id, body) values ($1, $2, $3)', [
    link.production_id,
    link.link_by,
    `Respuesta del cliente por el link de revisión · ${it.line} · ${it.piece} v${it.number}\n${name} ${decision === 'aprobada' ? 'APROBÓ' : 'PIDE CAMBIOS'}${comment ? `: «${comment}»` : '.'}`.slice(0, 8000),
  ])
  return c.json({ ok: true, decision })
})

// Comentario del cliente sobre una pieza del link, con el segundo del video o audio si lo marcó.
app.post('/api/review/:token/comments', async (c) => {
  throttle(c, 'rv-comment', 30)
  const { link, items } = await reviewOf(c)
  const b = await body(c)
  const it = itemOf(items, b.item)
  const name = text(b.name, 'tu nombre', 120)!
  const count = await pool.query('select count(*)::int as n from piece_comments where link_id = $1', [link.id])
  if (count.rows[0].n >= 500) throw new HttpError(429, 'Este link ya tiene demasiados comentarios')
  const { rows } = await pool.query(
    `insert into piece_comments (version_id, client_name, link_id, time_seconds, body) values ($1, $2, $3, $4, $5)
     returning id, client_name as name, time_seconds, body, created_at`,
    [it.version_id, name, link.id, seconds(b.time_seconds), text(b.body, 'el comentario', 4000)],
  )
  await pool.query('update review_links set reviewer_name = coalesce(reviewer_name, $2) where id = $1', [link.id, name])
  return c.json(rows[0])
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
  const who = (await me.json()) as { role?: string }
  return handleMcp(
    c.req.raw,
    (method, path, payload) =>
      app.request(`${V1}${path}`, {
        method,
        headers: { Authorization: authz, ...(payload === undefined ? {} : { 'Content-Type': 'application/json' }) },
        body: payload === undefined ? undefined : JSON.stringify(payload),
      }) as Promise<Response>,
    (method, path, body, contentType) => app.request(`${V1}${path}`, { method, headers: { Authorization: authz, 'Content-Type': contentType }, body }) as Promise<Response>,
    who.role === 'admin',
    publicOrigin(c.req.raw),
  )
})

// La página de revisión lleva el token en la dirección: no debe viajar como referente ni indexarse.
app.use('/r/*', async (c, next) => {
  await next()
  c.header('Referrer-Policy', 'no-referrer')
  c.header('X-Robots-Tag', 'noindex, nofollow')
  c.header('Cache-Control', 'no-store')
})

// En producción el mismo proceso sirve el frontend compilado (npm run build).
if (existsSync(DIST)) {
  app.use('*', serveStatic({ root: path.relative(process.cwd(), DIST) || '.' }))
  app.get('*', serveStatic({ path: path.join(path.relative(process.cwd(), DIST) || '.', 'index.html') }))
}

const server = serve({ fetch: app.fetch, port: PORT, hostname: HOST }, () =>
  console.log(`API del panel en http://${HOST}:${PORT}`),
)

// Las imágenes subidas antes de que existiera la conversión pasan a WebP solas, en un
// proceso aparte y una vez arrancado el panel. Si no queda ninguna, termina al instante.
// WEBP_AUTO=0 lo apaga (se puede correr a mano con npm run webp -- --si).
let webpJob: ChildProcess | null = null
if (process.env.WEBP_AUTO !== '0') {
  setTimeout(() => {
    if (closing) return
    webpJob = spawn(process.execPath, [path.join(ROOT, 'server', 'webp.ts'), '--si'], { env: { ...process.env, DATABASE_URL: url }, stdio: 'inherit' })
    webpJob.on('exit', () => void (webpJob = null))
  }, 15_000).unref()
}

let closing = false
async function shutdown() {
  if (closing) return
  closing = true
  server.close()
  webpJob?.kill()
  await stopListen()
  await pool.end().catch(() => {})
  await stopDb().catch(() => {})
  process.exit(0)
}
process.on('SIGINT', () => void shutdown())
process.on('SIGTERM', () => void shutdown())
