import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import pg from 'pg'

// `date` llega como texto (YYYY-MM-DD) para que no se corra por zona horaria;
// `bigint` como número (los tamaños de archivo caben de sobra).
pg.types.setTypeParser(1082, (v) => v)
pg.types.setTypeParser(20, Number)

const LOCAL_PORT = 54329

/**
 * Sin DATABASE_URL arranca un Postgres local (binario real, sin instalar nada)
 * con los datos en `<dataDir>/pg`. Con DATABASE_URL usa ese Postgres tal cual.
 */
async function resolveUrl(dataDir: string): Promise<{ url: string; stop: () => Promise<void> }> {
  if (process.env.DATABASE_URL) return { url: process.env.DATABASE_URL, stop: async () => {} }

  // Los binarios vienen del paquete `embedded-postgres` (uno por plataforma), pero
  // se lanzan aquí directamente: en Windows Postgres no arranca si su propia ruta
  // o la de los datos tiene caracteres no ASCII (p. ej. un usuario con tilde).
  // En ese caso binarios y datos se llevan a ProgramData.
  const pkgDir = path.resolve(
    import.meta.dirname,
    '../node_modules/@embedded-postgres',
    `${process.platform === 'win32' ? 'windows' : process.platform}-${process.arch}`,
  )
  if (!existsSync(pkgDir)) throw new Error('Faltan los binarios de Postgres: ejecuta npm install o define DATABASE_URL')
  let native = path.join(pkgDir, 'native')
  let dir = process.env.PANEL_PG_DIR ?? path.join(dataDir, 'pg')

  // eslint-disable-next-line no-control-regex
  const nonAscii = (p: string) => /[^\x00-\x7f]/.test(p)
  if (process.platform === 'win32' && (nonAscii(native) || nonAscii(dir))) {
    const base = path.join(process.env.ProgramData ?? 'C:\\ProgramData', 'panel-producciones')
    const version = JSON.parse(await readFile(path.join(pkgDir, 'package.json'), 'utf8')).version as string
    const copy = path.join(base, `pgbin-${version}`)
    if (!existsSync(path.join(copy, 'bin', 'postgres.exe'))) {
      console.log(`Copiando binarios de Postgres a ${copy}…`)
      await cp(native, copy, { recursive: true })
    }
    native = copy
    if (!process.env.PANEL_PG_DIR) dir = path.join(base, 'pg')
  }

  const exe = (name: string) => path.join(native, 'bin', process.platform === 'win32' ? `${name}.exe` : name)
  const admin = `postgres://postgres:panel-local@127.0.0.1:${LOCAL_PORT}/postgres`
  const fresh = !existsSync(path.join(dir, 'PG_VERSION'))

  if (fresh) {
    await mkdir(dir, { recursive: true })
    const pwfile = path.join(path.dirname(dir), '.pg-init-pw')
    await writeFile(pwfile, 'panel-local\n')
    try {
      await run(exe('initdb'), ['-D', dir, '-U', 'postgres', '-A', 'scram-sha-256', `--pwfile=${pwfile}`, '-E', 'UTF8', '--locale=C'])
    } finally {
      await rm(pwfile, { force: true })
    }
  }

  // Si quedó un Postgres vivo de una ejecución anterior, se reutiliza.
  if (!(await canConnect(admin))) {
    const child = spawn(exe('postgres'), ['-D', dir, '-p', String(LOCAL_PORT), '-c', 'listen_addresses=127.0.0.1'], {
      stdio: ['ignore', 'ignore', 'pipe'],
    })
    let log = ''
    child.stderr.on('data', (d) => (log = (log + d).slice(-4000)))
    let exited = false
    child.on('exit', () => (exited = true))
    for (let i = 0; !(await canConnect(admin)); i++) {
      if (exited || i > 60) throw new Error(`Postgres no arrancó:\n${log}`)
      await new Promise((r) => setTimeout(r, 500))
    }
  }

  if (fresh) {
    const c = new pg.Client({ connectionString: admin })
    await c.connect()
    await c.query('create database panel')
    await c.end()
  }
  console.log(`Postgres local en 127.0.0.1:${LOCAL_PORT} (datos en ${dir})`)
  return {
    url: `postgres://postgres:panel-local@127.0.0.1:${LOCAL_PORT}/panel`,
    stop: () => run(exe('pg_ctl'), ['stop', '-D', dir, '-m', 'fast', '-w']).catch(() => {}),
  }
}

function run(file: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const p = spawn(file, args, { stdio: ['ignore', 'ignore', 'pipe'] })
    let err = ''
    p.stderr.on('data', (d) => (err += d))
    p.on('error', reject)
    p.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${path.basename(file)} falló (${code}): ${err}`))))
  })
}

async function canConnect(connectionString: string): Promise<boolean> {
  const c = new pg.Client({ connectionString, connectionTimeoutMillis: 2000 })
  c.on('error', () => {})
  try {
    await c.connect()
    await c.end()
    return true
  } catch {
    await c.end().catch(() => {})
    return false
  }
}

export async function openDb(dataDir: string, schemaFile: string) {
  const { url, stop } = await resolveUrl(dataDir)
  const pool = new pg.Pool({ connectionString: url, max: 10 })
  pool.on('error', (e) => console.error('Conexión de Postgres caída:', e.message))

  // En un contenedor la base puede tardar unos segundos más que la app en estar lista.
  for (let i = 0; ; i++) {
    if (await canConnect(url)) break
    if (i >= 30) throw new Error('No se pudo conectar a Postgres. Revisa DATABASE_URL.')
    if (i === 0) console.log('Esperando a Postgres…')
    await new Promise((r) => setTimeout(r, 2000))
  }

  const { rows } = await pool.query(`select to_regclass('public.users') as t`)
  if (!rows[0].t) {
    await pool.query(await readFile(schemaFile, 'utf8'))
    console.log('Esquema aplicado')
  }
  // Bases creadas antes de Better Auth: columnas que la librería espera en `users`.
  await pool.query(`alter table users
    add column if not exists email_verified boolean not null default false,
    add column if not exists image text,
    add column if not exists updated_at timestamptz not null default now()`)
  // Tamaño en píxeles de las imágenes, para reservarles lugar antes de descargarlas.
  await pool.query(`alter table attachments
    add column if not exists width int check (width is null or width > 0),
    add column if not exists height int check (height is null or height > 0)`)
  // Claves de la API pública: solo se guarda el hash; cada clave actúa como su dueño.
  await pool.query(`create table if not exists api_keys (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references users(id) on delete cascade,
    name text not null check (char_length(name) between 1 and 80),
    prefix text not null,
    token_hash text not null unique,
    created_at timestamptz not null default now(),
    last_used_at timestamptz
  )`)

  // Participantes, oportunidades y entidades: se aplica una sola vez, en una transacción.
  const crm = await pool.query(`select to_regclass('public.opportunities') as t`)
  if (!crm.rows[0].t) {
    const db = await pool.connect()
    try {
      await db.query('begin')
      await db.query(await readFile(path.join(path.dirname(schemaFile), 'migrate-crm.sql'), 'utf8'))
      await db.query('commit')
      console.log('Base actualizada: participantes, oportunidades y entidades')
    } catch (e) {
      await db.query('rollback').catch(() => {})
      throw e
    } finally {
      db.release()
    }
  }

  // Validador (líneas, piezas, versiones, votos, links de revisión): una sola vez.
  const review = await pool.query(`select to_regclass('public.lines') as t`)
  if (!review.rows[0].t) {
    const db = await pool.connect()
    try {
      await db.query('begin')
      await db.query(await readFile(path.join(path.dirname(schemaFile), 'migrate-review.sql'), 'utf8'))
      await db.query('commit')
      console.log('Base actualizada: validador de líneas y piezas')
    } catch (e) {
      await db.query('rollback').catch(() => {})
      throw e
    } finally {
      db.release()
    }
  }

  // Piezas libres por línea (nombre y tipo a elección): una sola vez.
  const free = await pool.query(`select 1 as t from information_schema.columns where table_name = 'pieces' and column_name = 'name'`)
  if (!free.rows[0]) {
    const db = await pool.connect()
    try {
      await db.query('begin')
      await db.query(await readFile(path.join(path.dirname(schemaFile), 'migrate-pieces.sql'), 'utf8'))
      await db.query('commit')
      console.log('Base actualizada: piezas libres por línea')
    } catch (e) {
      await db.query('rollback').catch(() => {})
      throw e
    } finally {
      db.release()
    }
  }

  // Comentarios por versión y links de revisión con varias piezas: una sola vez.
  const notes = await pool.query(`select to_regclass('public.piece_comments') as t`)
  if (!notes.rows[0].t) {
    const db = await pool.connect()
    try {
      await db.query('begin')
      await db.query(await readFile(path.join(path.dirname(schemaFile), 'migrate-comments.sql'), 'utf8'))
      await db.query('commit')
      console.log('Base actualizada: comentarios y links con varias piezas')
    } catch (e) {
      await db.query('rollback').catch(() => {})
      throw e
    } finally {
      db.release()
    }
  }

  // Documentación del equipo: una sola vez.
  const docs = await pool.query(`select to_regclass('public.docs') as t`)
  if (!docs.rows[0].t) {
    const db = await pool.connect()
    try {
      await db.query('begin')
      await db.query(await readFile(path.join(path.dirname(schemaFile), 'migrate-docs.sql'), 'utf8'))
      await db.query('commit')
      console.log('Base actualizada: documentación del equipo')
    } catch (e) {
      await db.query('rollback').catch(() => {})
      throw e
    } finally {
      db.release()
    }
  }

  // Links para el cliente: se guarda el token para poder volver a copiarlos (los anteriores solo tienen el hash).
  await pool.query('alter table if exists review_links add column if not exists token text')

  return { pool, url, stop }
}

/**
 * Segunda mitad de la actualización de bases antiguas; corre cuando Better Auth
 * ya creó sus tablas. Pasa las claves (mismo formato de hash) a `auth_account`
 * y elimina la tabla de sesiones anterior. En bases nuevas no hace nada.
 */
export async function upgradeLegacyAuth(pool: pg.Pool) {
  const { rows } = await pool.query(
    `select 1 from information_schema.columns where table_name = 'users' and column_name = 'password_hash'`,
  )
  if (!rows.length) return
  const db = await pool.connect()
  try {
    await db.query('begin')
    await db.query(`
      insert into auth_account (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt")
      select gen_random_uuid(), id::text, 'credential', id, password_hash, now(), now() from users`)
    await db.query('alter table users drop column password_hash')
    await db.query('drop table if exists sessions')
    await db.query('commit')
    console.log('Cuentas migradas a Better Auth (las sesiones abiertas se cerraron)')
  } catch (e) {
    await db.query('rollback').catch(() => {})
    throw e
  } finally {
    db.release()
  }
}

/**
 * Mantiene una conexión dedicada con LISTEN. Si se cae, reconecta y avisa con
 * `onResync` para que los clientes relean todo (pudieron perderse avisos).
 */
export function listenChanges(url: string, onChange: (table: string) => void, onResync: () => void) {
  let stopped = false
  let client: pg.Client | null = null

  async function connect(first: boolean) {
    if (stopped) return
    const c = new pg.Client({ connectionString: url })
    client = c
    const retry = () => {
      if (client !== c) return
      client = null
      c.end().catch(() => {})
      setTimeout(() => void connect(false), 2000)
    }
    c.on('error', retry)
    c.on('end', retry)
    c.on('notification', (n) => n.payload && onChange(n.payload))
    try {
      await c.connect()
      await c.query('listen panel_changes')
      if (!first) onResync()
    } catch {
      retry()
    }
  }

  void connect(true)
  return () => {
    stopped = true
    const c = client
    client = null
    return c?.end().catch(() => {})
  }
}
