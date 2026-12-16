import { useSyncExternalStore } from 'react'
import type { Attachment } from './types'
import { driveId } from './util'

// Estado del visor de archivos: qué lista se está viendo y en qué posición.
// Vive fuera de React para poder abrirlo desde cualquier componente.

export type FileKind = 'image' | 'video' | 'audio' | 'pdf' | 'markdown' | 'text' | 'other'

const EXT: Record<string, [FileKind, string]> = {
  png: ['image', 'image/png'], jpg: ['image', 'image/jpeg'], jpeg: ['image', 'image/jpeg'], gif: ['image', 'image/gif'],
  webp: ['image', 'image/webp'], avif: ['image', 'image/avif'], bmp: ['image', 'image/bmp'], svg: ['image', 'image/svg+xml'],
  mp4: ['video', 'video/mp4'], m4v: ['video', 'video/mp4'], webm: ['video', 'video/webm'], mov: ['video', 'video/quicktime'], ogv: ['video', 'video/ogg'],
  mp3: ['audio', 'audio/mpeg'], wav: ['audio', 'audio/wav'], m4a: ['audio', 'audio/mp4'], aac: ['audio', 'audio/aac'],
  ogg: ['audio', 'audio/ogg'], oga: ['audio', 'audio/ogg'], opus: ['audio', 'audio/ogg'], flac: ['audio', 'audio/flac'],
  pdf: ['pdf', 'application/pdf'],
  md: ['markdown', 'text/plain'], markdown: ['markdown', 'text/plain'],
  txt: ['text', 'text/plain'], json: ['text', 'text/plain'], csv: ['text', 'text/plain'], srt: ['text', 'text/plain'],
  vtt: ['text', 'text/plain'], log: ['text', 'text/plain'], yaml: ['text', 'text/plain'], yml: ['text', 'text/plain'], xml: ['text', 'text/plain'],
}

const SAME_IMAGE = /\.(png|jpe?g|webp)$/

/**
 * Clave para comparar nombres de adjuntos: sin mayúsculas y con `foto.png`, `foto.jpg` y
 * `foto.webp` como el mismo archivo, porque el servidor guarda los PNG y JPG como WebP
 * y los Markdown los siguen nombrando `.png`.
 */
export function nameKey(name: string) {
  const n = name.trim().toLowerCase()
  return SAME_IMAGE.test(n) ? `${n.replace(SAME_IMAGE, '')}\0image` : n
}

/** Tipo de vista previa y tipo de contenido seguro para mostrar el archivo. */
export function fileType(att: Pick<Attachment, 'name' | 'mime'>): [FileKind, string] {
  const ext = att.name.split('.').pop()?.toLowerCase() ?? ''
  if (EXT[ext]) return EXT[ext]
  const m = att.mime ?? ''
  if (m === 'application/pdf') return ['pdf', m]
  if (m === 'text/markdown') return ['markdown', 'text/plain']
  for (const k of ['image', 'video', 'audio'] as const) if (m.startsWith(`${k}/`)) return [k, m]
  if (m.startsWith('text/')) return ['text', 'text/plain']
  return ['other', 'application/octet-stream']
}

export const fileKind = (att: Pick<Attachment, 'name' | 'mime'>) => fileType(att)[0]

type State = { items: Attachment[]; index: number } | null
let state: State = null
const subs = new Set<() => void>()
function set(next: State) {
  state = next
  subs.forEach((f) => f())
}

/** Lo que el visor sabe mostrar: archivos subidos y links a archivos de Google Drive. */
export const isViewable = (a: Attachment) => a.kind === 'file' || !!driveId(a.url)

/** Abre el visor en `att`; `siblings` permite pasar al archivo anterior o siguiente. */
export function openViewer(att: Attachment, siblings: Attachment[] = [att]) {
  const items = siblings.filter(isViewable)
  const index = items.findIndex((a) => a.id === att.id)
  set(index < 0 ? { items: [att], index: 0 } : { items, index })
}
export const closeViewer = () => set(null)
export function stepViewer(delta: number) {
  if (!state || state.items.length < 2) return
  const n = state.items.length
  set({ items: state.items, index: (state.index + delta + n) % n })
}
export const useViewer = () =>
  useSyncExternalStore(
    (cb) => {
      subs.add(cb)
      return () => subs.delete(cb)
    },
    () => state,
  )
