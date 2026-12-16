import { rename, unlink } from 'node:fs/promises'
import type { Metadata } from 'sharp'

// Imágenes subidas: los PNG y JPG se guardan como WebP (mucho más livianos, misma
// resolución) y de toda imagen se anota su tamaño en píxeles, para que el panel
// reserve su lugar antes de descargarla.
// GIF, SVG, video y el resto de los archivos quedan tal cual.

// Sin caché: en Windows dejaría abierto el archivo de origen y no se podría reemplazar.
// Si sharp no carga (por ejemplo, falta el binario de esta plataforma), el panel arranca
// igual y guarda las imágenes tal como llegan.
const sharp = await import('sharp').then(
  (m) => m.default,
  (e: Error) => (console.error('No se pudo cargar sharp; las imágenes se guardan sin convertir:', e.message), null),
)
sharp?.cache(false)

const QUALITY = 80
const MAX_PIXELS = 100_000_000 // ~10.000 × 10.000; más que eso no es un still
const WEBP_MAX_SIDE = 16_383 // límite del formato
const CONVERTIBLE_NAME = /\.(png|jpe?g)$/i
const MEASURED = new Set(['png', 'jpeg', 'webp', 'gif', 'avif', 'heif'])

export interface StoredImage {
  name: string
  mime: string | null
  size: number
  width: number | null
  height: number | null
}

const SAME_IMAGE = /\.(png|jpe?g|webp)$/i

/**
 * Nombres con los que se puede referir una imagen: `foto.png` también es `foto.webp`, porque
 * al subirla se guardó así (y al revés). Los Markdown siguen nombrando los stills `.png`.
 */
export function imageAliases(name: string): string[] {
  if (!SAME_IMAGE.test(name)) return [name]
  const stem = name.replace(SAME_IMAGE, '')
  return [name, ...['png', 'jpg', 'jpeg', 'webp'].map((ext) => `${stem}.${ext}`)]
}

/** `foto.PNG` → `foto.webp`. */
export const webpName = (name: string) => name.replace(CONVERTIBLE_NAME, '') + '.webp'

/**
 * Procesa el archivo recién escrito en `file`. Si es un PNG o JPG (por contenido y por
 * nombre) lo reemplaza por su WebP y devuelve el nombre, tipo y tamaño nuevos; si el WebP
 * no sale más liviano, deja el original. Nunca falla: ante cualquier problema, el archivo
 * se guarda como llegó.
 */
export async function processImage(file: string, name: string, mime: string | null, size: number): Promise<StoredImage> {
  const same: StoredImage = { name, mime, size, width: null, height: null }
  if (!sharp) return same
  let meta: Metadata
  try {
    meta = await sharp(file, { limitInputPixels: MAX_PIXELS }).metadata()
  } catch {
    return same // no es una imagen que sharp lea (video, PDF, texto…)
  }
  if (!meta.format || !MEASURED.has(meta.format) || !meta.width || !meta.height) return same
  // Orientación EXIF 5–8: la foto se ve girada 90°.
  const turned = (meta.orientation ?? 1) >= 5
  const measured: StoredImage = { ...same, width: turned ? meta.height : meta.width, height: turned ? meta.width : meta.height }

  const convertible =
    (meta.format === 'png' || meta.format === 'jpeg') &&
    CONVERTIBLE_NAME.test(name) &&
    (meta.pages ?? 1) <= 1 && // un PNG animado perdería la animación
    meta.width <= WEBP_MAX_SIDE &&
    meta.height <= WEBP_MAX_SIDE
  if (!convertible) return measured

  const out = `${file}.webp`
  try {
    const info = await sharp(file, { limitInputPixels: MAX_PIXELS }).autoOrient().webp({ quality: QUALITY }).toFile(out)
    if (info.size >= size) {
      await unlink(out).catch(() => {})
      return measured
    }
    await rename(out, file)
    return { name: webpName(name), mime: 'image/webp', size: info.size, width: info.width, height: info.height }
  } catch (e) {
    console.error(`No se pudo pasar "${name}" a WebP; se guarda como llegó:`, (e as Error).message)
    await unlink(out).catch(() => {})
    return measured
  }
}
