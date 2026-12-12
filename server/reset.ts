// Borra TODOS los datos del panel (cuentas, producciones, mensajes, archivos)
// y deja la base como recién creada. Uso: npm run reset -- --si
import { readdir, unlink } from 'node:fs/promises'
import path from 'node:path'
import pg from 'pg'

if (!process.argv.includes('--si')) {
  console.error('Esto borra todos los datos del panel. Para confirmar: npm run reset -- --si')
  process.exit(1)
}

const ROOT = path.resolve(import.meta.dirname, '..')
const uploads = path.join(path.resolve(process.env.DATA_DIR ?? path.join(ROOT, 'data')), 'uploads')
const url = process.env.DATABASE_URL ?? 'postgres://postgres:panel-local@127.0.0.1:54329/panel'

const db = new pg.Client({ connectionString: url })
await db.connect()
await db.query('truncate auth_verification, attachments, messages, channels, opportunities, entities, productions, users cascade')
await db.query(`insert into channels (name) values ('general')`)
await db.end()

const files = await readdir(uploads).catch(() => [])
await Promise.all(files.map((f) => unlink(path.join(uploads, f))))
console.log(`Base vacía; ${files.length} archivos borrados. La próxima cuenta que se registre será admin.`)
if (process.env.S3_BUCKET) console.log(`Los archivos del bucket "${process.env.S3_BUCKET}" no se borran con este comando.`)
