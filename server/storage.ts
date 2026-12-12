import { AwsClient } from 'aws4fetch'
import { createReadStream } from 'node:fs'
import { readFile, stat, unlink } from 'node:fs/promises'
import path from 'node:path'
import { Readable } from 'node:stream'

// Dónde viven los archivos adjuntos.
// - Por defecto: en disco, en DATA_DIR/uploads (el volumen del contenedor).
// - Con S3_BUCKET: en un bucket S3 o compatible (MinIO, Cloudflare R2, Backblaze B2,
//   DigitalOcean Spaces…). El servidor sigue haciendo de intermediario: sube y
//   descarga él, así que el bucket puede y debe ser privado.
// Al activar el bucket, los archivos que ya estaban en disco se siguen sirviendo.

export interface StoredFile {
  body: ReadableStream
  size: number | null
}

export interface Storage {
  kind: 'disco' | 's3'
  /** Deja en su destino final un archivo recién escrito en `dir/key`. */
  save(key: string, mime: string | null): Promise<void>
  open(key: string): Promise<StoredFile | null>
  remove(keys: string[]): Promise<void>
}

export async function createStorage(dir: string): Promise<Storage> {
  const local = (key: string) => path.join(dir, path.basename(key))

  async function openLocal(key: string): Promise<StoredFile | null> {
    const info = await stat(local(key)).catch(() => null)
    if (!info) return null
    return { body: Readable.toWeb(createReadStream(local(key))) as unknown as ReadableStream, size: info.size }
  }
  const removeLocal = (keys: string[]) => Promise.all(keys.map((k) => unlink(local(k)).catch(() => {})))

  const bucket = process.env.S3_BUCKET
  if (!bucket) {
    return {
      kind: 'disco',
      async save() {},
      open: openLocal,
      async remove(keys) {
        await removeLocal(keys)
      },
    }
  }

  const accessKeyId = process.env.S3_ACCESS_KEY_ID
  const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY
  if (!accessKeyId || !secretAccessKey) throw new Error('Con S3_BUCKET faltan S3_ACCESS_KEY_ID y S3_SECRET_ACCESS_KEY')
  const region = process.env.S3_REGION || 'us-east-1'
  const endpoint = new URL(process.env.S3_ENDPOINT || `https://s3.${region}.amazonaws.com`)
  const prefix = (process.env.S3_PREFIX ?? '').replace(/^\/+|\/+$/g, '')
  // Estilo de ruta (endpoint/bucket/archivo) por defecto: es el que aceptan todos los
  // compatibles. S3_FORCE_PATH_STYLE=0 usa bucket.endpoint/archivo.
  const base =
    process.env.S3_FORCE_PATH_STYLE === '0'
      ? `${endpoint.protocol}//${bucket}.${endpoint.host}`
      : `${endpoint.origin}${endpoint.pathname.replace(/\/+$/, '')}/${bucket}`
  const objectUrl = (key: string) => `${base}/${prefix ? `${prefix}/` : ''}${encodeURIComponent(path.basename(key))}`
  const s3 = new AwsClient({ accessKeyId, secretAccessKey, region, service: 's3', retries: 2 })

  // Comprobación al arrancar: un bucket mal configurado se nota en el log, no en la primera subida.
  try {
    const res = await s3.fetch(`${base}/?list-type=2&max-keys=1`, { signal: AbortSignal.timeout(10_000) })
    if (res.ok) console.log(`Archivos en el bucket "${bucket}" (${endpoint.host})`)
    else console.error(`El bucket "${bucket}" respondió ${res.status} al comprobarlo. Revisa S3_ENDPOINT, S3_REGION y las credenciales.`)
    await res.body?.cancel()
  } catch (e) {
    console.error(`No se pudo contactar el bucket "${bucket}" en ${endpoint.host}: ${(e as Error).message}`)
  }

  return {
    kind: 's3',
    async save(key, mime) {
      const data = await readFile(local(key))
      const res = await s3.fetch(objectUrl(key), {
        method: 'PUT',
        body: data,
        headers: { 'Content-Type': mime ?? 'application/octet-stream', 'Content-Length': String(data.length) },
      })
      if (!res.ok) {
        const detail = (await res.text()).slice(0, 300)
        throw new Error(`El bucket rechazó la subida (${res.status}): ${detail}`)
      }
      await res.body?.cancel()
      await unlink(local(key)).catch(() => {})
    },
    async open(key) {
      const res = await s3.fetch(objectUrl(key))
      if (res.ok && res.body) {
        const len = Number(res.headers.get('content-length'))
        return { body: res.body, size: Number.isFinite(len) && len > 0 ? len : null }
      }
      await res.body?.cancel()
      // Archivos subidos antes de activar el bucket siguen en disco.
      if (res.status === 404 || res.status === 403) return openLocal(key)
      throw new Error(`El bucket respondió ${res.status} al leer un archivo`)
    },
    async remove(keys) {
      await Promise.all(
        keys.map(async (k) => {
          const res = await s3.fetch(objectUrl(k), { method: 'DELETE' }).catch(() => null)
          await res?.body?.cancel()
        }),
      )
      await removeLocal(keys)
    },
  }
}
