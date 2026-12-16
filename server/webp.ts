// Pasa a WebP los PNG y JPG que ya estaban adjuntos y anota el tamaño en píxeles de todas
// las imágenes (lo mismo que hace hoy la subida). Cada adjunto conserva su id, así que
// versiones, links de revisión y storyboards siguen apuntando a él; los Markdown que lo
// nombran `.png` lo siguen encontrando.
//
// Uso (con el panel corriendo o no, con las mismas variables de entorno que el servidor):
//   npm run webp           muestra cuántos adjuntos cambiaría, sin tocar nada
//   npm run webp -- --si   los convierte
import { randomUUID } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, unlink } from 'node:fs/promises'
import path from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import pg from 'pg'
import { processImage } from './images.ts'
import { createStorage } from './storage.ts'

pg.types.setTypeParser(20, Number)
const apply = process.argv.includes('--si')

const ROOT = path.resolve(import.meta.dirname, '..')
const uploads = path.join(path.resolve(process.env.DATA_DIR ?? path.join(ROOT, 'data')), 'uploads')
const url = process.env.DATABASE_URL ?? 'postgres://postgres:panel-local@127.0.0.1:54329/panel'
await mkdir(uploads, { recursive: true })
const storage = await createStorage(uploads)
const db = new pg.Client({ connectionString: url })
await db.connect()
await db.query(`alter table attachments
  add column if not exists width int check (width is null or width > 0),
  add column if not exists height int check (height is null or height > 0)`)

const { rows } = await db.query(
  `select id, name, storage_path, size_bytes, mime from attachments
   where kind = 'file' and width is null
     and (mime like 'image/%' or name ~* '\\.(png|jpe?g|webp|gif|avif)$')
   order by created_at`,
)
if (!apply) {
  const convertible = rows.filter((r) => /\.(png|jpe?g)$/i.test(r.name))
  const mb = convertible.reduce((n, r) => n + (r.size_bytes ?? 0), 0) / 1e6
  console.log(`${rows.length} imágenes sin medir; ${convertible.length} PNG/JPG (${mb.toFixed(1)} MB) pasarían a WebP.`)
  console.log('Para aplicarlo: npm run webp -- --si')
  await db.end()
  process.exit(0)
}

let converted = 0
let measured = 0
let before = 0
let after = 0
for (const r of rows) {
  const file = await storage.open(r.storage_path)
  if (!file) {
    console.log(`  falta el archivo de "${r.name}"`)
    continue
  }
  const key = randomUUID()
  const tmp = path.join(uploads, key)
  try {
    await pipeline(Readable.fromWeb(file.body as never), createWriteStream(tmp))
    const size = r.size_bytes ?? file.size ?? 0
    const img = await processImage(tmp, r.name, r.mime, size)
    if (img.width == null) {
      await unlink(tmp).catch(() => {})
      continue
    }
    if (img.name === r.name) {
      // Solo se mide: el archivo guardado no cambia.
      await unlink(tmp).catch(() => {})
      await db.query('update attachments set width = $2, height = $3 where id = $1', [r.id, img.width, img.height])
      measured++
      continue
    }
    // Archivo nuevo con otra clave; el anterior se borra recién cuando la fila apunta al nuevo.
    await storage.save(key, img.mime)
    try {
      await db.query(
        'update attachments set name = $2, storage_path = $3, size_bytes = $4, mime = $5, width = $6, height = $7 where id = $1',
        [r.id, img.name, key, img.size, img.mime, img.width, img.height],
      )
    } catch (e) {
      await storage.remove([key])
      throw e
    }
    await storage.remove([r.storage_path])
    converted++
    before += size
    after += img.size
    console.log(`  ${r.name} → ${img.name}  ${(size / 1e6).toFixed(2)} → ${(img.size / 1e6).toFixed(2)} MB`)
  } catch (e) {
    await unlink(tmp).catch(() => {})
    console.error(`  no se pudo con "${r.name}": ${(e as Error).message}`)
  }
}
await db.end()
console.log(`${converted} pasadas a WebP (${(before / 1e6).toFixed(1)} → ${(after / 1e6).toFixed(1)} MB), ${measured} solo medidas.`)
