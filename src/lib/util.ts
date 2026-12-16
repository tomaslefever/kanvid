import type { OppStatus, PieceStatus, Status, VoteValue } from './types'

export const MAX_FILE_BYTES = 20 * 1024 * 1024

export const STATUSES: { id: Status; label: string; color: string }[] = [
  { id: 'brief', label: 'Brief', color: '#8b93a3' },
  { id: 'generacion', label: 'Generación IA', color: '#a78bfa' },
  { id: 'edicion', label: 'Edición / post', color: '#38bdf8' },
  { id: 'revision', label: 'Revisión', color: '#fbbf24' },
  { id: 'entregado', label: 'Entregado', color: '#34d399' },
]

export const OPP_STATUSES: { id: OppStatus; label: string; color: string }[] = [
  { id: 'solicitud', label: 'Solicitud', color: '#8b93a3' },
  { id: 'cotizacion', label: 'Cotización enviada', color: '#38bdf8' },
  { id: 'negociacion', label: 'Negociación', color: '#fbbf24' },
  { id: 'ganada', label: 'Ganada', color: '#34d399' },
  { id: 'perdida', label: 'Perdida', color: '#f87171' },
]

/** Monto con su moneda: "$2.400.000" para CLP, "USD 1.200" para el resto. */
export function fmtMoney(amount: number | null, currency: string): string {
  if (amount == null) return ''
  const n = amount.toLocaleString('es-CL', { maximumFractionDigits: currency === 'CLP' ? 0 : 2 })
  return currency === 'CLP' ? `$${n}` : `${currency} ${n}`
}

export const SHOW_THREAD = 'panel:show-thread'
/** true cuando hay ancho para mostrar el hilo y el panel de detalle lado a lado. */
export const isWide = () => window.matchMedia('(min-width: 1024px)').matches
/** true en teléfonos y tablets: el teclado en pantalla no tiene Shift+Enter cómodo. */
export const isTouch = () => window.matchMedia('(pointer: coarse)').matches

/** Lleva el hilo hasta un mensaje y lo resalta un momento. false si no está en pantalla. */
export function focusMessage(id: string): boolean {
  const el = document.getElementById(`msg-${id}`)
  if (!el) return false
  // En pantallas angostas el panel de detalle tapa el hilo: la vista lo cierra al oír esto.
  window.dispatchEvent(new Event(SHOW_THREAD))
  el.scrollIntoView({ block: 'center', behavior: 'smooth' })
  el.classList.add('flash')
  setTimeout(() => el.classList.remove('flash'), 1800)
  return true
}

export const statusMeta = (s: Status) => STATUSES.find((x) => x.id === s) ?? STATUSES[0]

/** Acepta "drive.google.com/..." o una URL completa; solo http(s). */
export function normalizeUrl(raw: string): string | null {
  let s = raw.trim()
  if (!s) return null
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = 'https://' + s
  try {
    const u = new URL(s)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
    if (!u.hostname.includes('.')) return null
    return u.href
  } catch {
    return null
  }
}

const HOSTS: [RegExp, string][] = [
  [/^drive\.google\.com$/, 'Google Drive'],
  [/^docs\.google\.com$/, 'Google Docs'],
  [/(^|\.)dropbox\.com$/, 'Dropbox'],
  [/(^|\.)(youtube\.com|youtu\.be)$/, 'YouTube'],
  [/(^|\.)vimeo\.com$/, 'Vimeo'],
  [/(^|\.)frame\.io$/, 'Frame.io'],
  [/(^|\.)figma\.com$/, 'Figma'],
  [/(^|\.)(wetransfer\.com|we\.tl)$/, 'WeTransfer'],
  [/(^|\.)(1drv\.ms|onedrive\.live\.com|sharepoint\.com)$/, 'OneDrive'],
]

/** Id de un archivo de Google Drive a partir de su link para compartir, o null. */
export function driveId(url: string | null | undefined): string | null {
  try {
    const u = new URL(url ?? '')
    if (u.hostname !== 'drive.google.com' && u.hostname !== 'docs.google.com') return null
    const id = u.pathname.match(/\/file\/d\/([\w-]{10,})/)?.[1] ?? (/^\/(open|uc|thumbnail)$/.test(u.pathname) ? u.searchParams.get('id') : null)
    return id && /^[\w-]{10,}$/.test(id) ? id : null
  } catch {
    return null
  }
}
/** Reproductor de Drive. Solo muestra algo si el archivo está compartido con «cualquier persona con el enlace». */
export const drivePreview = (id: string) => `https://drive.google.com/file/d/${id}/preview`
export const driveThumb = (id: string, width = 640) => `https://drive.google.com/thumbnail?id=${id}&sz=w${width}`

/** Aviso para lo que no cabe en el panel: va a Drive y se pega el link. */
export const tooBigHint = (names: string) =>
  `${names} supera los 20 MB. Súbelo a Google Drive, compártelo como «Cualquier persona con el enlace» y pega aquí el link: el panel muestra su miniatura y lo reproduce.`

export function linkHost(url: string): string {
  try {
    const h = new URL(url).hostname.replace(/^www\./, '')
    return HOSTS.find(([re]) => re.test(h))?.[1] ?? h
  } catch {
    return 'Link'
  }
}

export function fmtSize(bytes: number | null): string {
  if (bytes == null) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

export const fmtTime = (iso: string) =>
  new Date(iso).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' })

export function fmtDay(iso: string): string {
  const d = new Date(iso)
  const today = new Date()
  const yesterday = new Date(Date.now() - 86400000)
  if (d.toDateString() === today.toDateString()) return 'Hoy'
  if (d.toDateString() === yesterday.toDateString()) return 'Ayer'
  return d.toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long' })
}

/** Fecha de entrega (YYYY-MM-DD) sin corrimiento de zona horaria. */
export function fmtDue(date: string): string {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('es-CL', { day: 'numeric', month: 'short' })
}

export function isOverdue(date: string): boolean {
  const [y, m, d] = date.split('-').map(Number)
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  return new Date(y, m - 1, d) < today
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/)
  return ((parts[0]?.[0] ?? '?') + (parts[1]?.[0] ?? '')).toUpperCase()
}

const AVATAR_COLORS = ['#7c8cff', '#f472b6', '#34d399', '#fbbf24', '#38bdf8', '#fb923c', '#a78bfa']
export function colorFor(id: string): string {
  let h = 0
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return AVATAR_COLORS[h % AVATAR_COLORS.length]
}

/** "Canal Nuevo!" → "canal-nuevo" */
/** Renombrar o borrar un canal: un administrador o quien lo creó. */
export const canManageChannel = (c: { created_by?: string | null }, me: { id: string; role: string } | null) =>
  !!me && (me.role === 'admin' || (!!c.created_by && c.created_by === me.id))

export const slugChannel = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)

export const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e))

// Validador: piezas de una línea, sus estados y los votos internos.
/** Tipos de pieza sugeridos; el equipo puede escribir cualquier otro. */
export const PIECE_KINDS = ['Guion', 'Storyboard', 'Montaje']
export const PIECE_STATUSES: { id: PieceStatus; label: string; color: string }[] = [
  { id: 'borrador', label: 'Borrador', color: '#8a8f99' },
  { id: 'revision', label: 'En revisión interna', color: '#e0b34a' },
  { id: 'aprobada', label: 'Aprobada interna', color: '#7cc4a0' },
  { id: 'enviada', label: 'Enviada al cliente', color: '#8fb8ff' },
  { id: 'aprobada_cliente', label: 'Aprobada por cliente', color: '#4ade80' },
  { id: 'cambios', label: 'Con cambios', color: '#ff9f6b' },
  { id: 'descartada', label: 'Descartada', color: '#ff7b7b' },
]
export const pieceStatus = (id: PieceStatus) => PIECE_STATUSES.find((x) => x.id === id) ?? PIECE_STATUSES[0]
export const VOTE_OPTIONS: { id: VoteValue; label: string; color: string }[] = [
  { id: 'favor', label: 'A favor', color: '#4ade80' },
  { id: 'cambios', label: 'Con cambios', color: '#e0b34a' },
  { id: 'contra', label: 'En contra', color: '#ff7b7b' },
]
/** Cambian estados, descartan y manejan links: un admin, o quien creó o tiene a cargo la producción. */
export const canManageProduction = (p: { created_by: string; assignee_id: string | null }, me: { id: string; role: string } | null) =>
  !!me && (me.role === 'admin' || p.created_by === me.id || p.assignee_id === me.id)

/** Dirección completa de un link para el cliente guardado como `/r/<token>`. */
export const linkUrl = (path: string) => `${window.location.origin}${path}`

/** Fecha corta para frases: «12 dic». */
export const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('es-CL', { day: 'numeric', month: 'short' })
