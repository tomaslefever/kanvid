import { Check, Clock, Download, ExternalLink, Trash2 } from 'lucide-react'
import { lazy, Suspense, useEffect, useImperativeHandle, useRef, useState, type FormEvent, type ReactNode, type Ref } from 'react'
import type { Attachment } from '../lib/types'
import { driveId, drivePreview, fmtDay } from '../lib/util'
import { fileType } from '../lib/viewer'

const MarkdownView = lazy(() => import('./MarkdownView'))

export type StageFile = Pick<Attachment, 'id' | 'kind' | 'name' | 'url' | 'size_bytes' | 'mime' | 'created_at'>
export const asAttachment = (f: StageFile): Attachment => ({ ...f, storage_path: null, production_id: null, opportunity_id: null, message_id: null, created_by: '' }) as Attachment

/** Solo el video y el audio subidos al panel tienen línea de tiempo propia (Drive se reproduce en su marco). */
export const isTimed = (f: StageFile | null | undefined) => !!f && f.kind === 'file' && ['video', 'audio'].includes(fileType(asAttachment(f))[0])

export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

export interface StageHandle {
  /** Segundo actual del video o audio; null si la pieza no tiene línea de tiempo. */
  time(): number | null
  seek(t: number): void
  pause(): void
}

/** La pieza en grande: imagen, video, audio, PDF, Markdown, texto o link de Drive. Video y audio llevan marcas de comentarios. */
export function Stage({
  file,
  fileUrl,
  siblings = [],
  markers = [],
  handle,
}: {
  file: StageFile | null
  fileUrl: (f: StageFile) => Promise<string>
  siblings?: StageFile[]
  markers?: { id: string; time: number; label: string }[]
  handle?: Ref<StageHandle>
}) {
  const media = useRef<HTMLMediaElement | null>(null)
  const [data, setData] = useState<{ url?: string; text?: string; error?: boolean } | null>(null)
  const [duration, setDuration] = useState(0)
  const att = file ? asAttachment(file) : null
  const kind = att?.kind === 'file' ? fileType(att)[0] : 'other'
  const drive = att?.kind === 'link' ? driveId(att.url) : null

  useImperativeHandle(handle, () => ({
    time: () => (media.current ? media.current.currentTime : null),
    seek: (t) => {
      if (!media.current) return
      media.current.currentTime = t
      media.current.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    },
    pause: () => media.current?.pause(),
  }))

  useEffect(() => {
    setData(null)
    setDuration(0)
    if (!file || file.kind !== 'file') return
    let alive = true
    let made: string | undefined
    void (async () => {
      try {
        const res = await fetch(await fileUrl(file), { credentials: 'same-origin' })
        if (!res.ok) throw new Error()
        const blob = await res.blob()
        const text = kind === 'markdown' || kind === 'text' ? await blob.text() : undefined
        if (!alive) return
        made = URL.createObjectURL(new Blob([blob], { type: fileType(asAttachment(file))[1] }))
        setData({ url: made, text })
      } catch {
        if (alive) setData({ error: true })
      }
    })()
    return () => {
      alive = false
      if (made) URL.revokeObjectURL(made)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file?.id])

  if (!att) return <p className="text-mute">El archivo de esta versión ya no está disponible.</p>
  if (drive) return <iframe src={drivePreview(drive)} title={att.name} allow="autoplay; fullscreen" allowFullScreen className="aspect-video w-full rounded-xl border border-line bg-black" />
  if (att.kind === 'link')
    return (
      <a className="btn-primary" href={att.url ?? '#'} target="_blank" rel="noopener noreferrer">
        <ExternalLink size={14} /> Abrir {att.name}
      </a>
    )
  if (!data) return <p className="text-mute">Cargando…</p>
  if (data.error || !data.url) return <p role="alert">No se pudo cargar el archivo.</p>

  const timeline = duration > 0 && markers.length > 0 && (
    <div className="relative mt-2 h-4 w-full" aria-label="Comentarios en la línea de tiempo">
      <span className="absolute inset-x-0 top-1/2 h-0.5 -translate-y-1/2 rounded-full bg-line" />
      {markers.map((m) => (
        <button
          key={m.id}
          type="button"
          title={`${clock(m.time)} · ${m.label}`}
          aria-label={`Ir al comentario en ${clock(m.time)}`}
          className="absolute top-1/2 size-3 -translate-1/2 rounded-full border-2 border-panel bg-link transition-transform hover:scale-150"
          style={{ left: `${Math.min(100, (m.time / duration) * 100)}%` }}
          onClick={() => {
            if (media.current) media.current.currentTime = m.time
          }}
        />
      ))}
    </div>
  )
  const onMeta = (e: { currentTarget: HTMLMediaElement }) => setDuration(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0)

  if (kind === 'image') return <img src={data.url} alt={att.name} className="max-h-[75dvh] max-w-full rounded-xl object-contain" />
  if (kind === 'video')
    return (
      <div className="w-fit max-w-full">
        <video ref={(el) => void (media.current = el)} src={data.url} controls playsInline onLoadedMetadata={onMeta} onDurationChange={onMeta} className="max-h-[70dvh] max-w-full rounded-xl bg-black" />
        {timeline}
      </div>
    )
  if (kind === 'audio')
    return (
      <div className="w-full max-w-xl">
        <audio ref={(el) => void (media.current = el)} src={data.url} controls onLoadedMetadata={onMeta} onDurationChange={onMeta} className="w-full" />
        {timeline}
      </div>
    )
  if (kind === 'pdf') return <iframe src={data.url} title={att.name} className="h-[75dvh] w-full rounded-xl border border-line bg-white" />
  if (data.text !== undefined)
    return (
      <div className="w-full self-start px-2 py-3 sm:px-5">
        {kind === 'markdown' ? (
          <Suspense fallback={<p className="text-mute">Cargando…</p>}>
            <MarkdownView text={data.text} siblings={siblings.map(asAttachment)} fileUrl={(a) => fileUrl(a)} />
          </Suspense>
        ) : (
          <pre className="m-0 font-mono text-[13px] leading-relaxed break-words whitespace-pre-wrap">{data.text}</pre>
        )}
      </div>
    )
  return (
    <a className="btn-primary" href={data.url} download={att.name}>
      <Download size={14} /> Descargar {att.name}
    </a>
  )
}

export interface RoomComment {
  id: string
  who: string
  /** Lo escribió el cliente desde un link. */
  client?: boolean
  time: number | null
  body: string
  created_at: string
  resolved?: boolean
  canDelete?: boolean
}

/** Comentarios de una versión. En video y audio cada uno puede quedar anclado al segundo en que se escribe. */
export function CommentThread({
  comments,
  timed,
  stage,
  onAdd,
  onDelete,
  onResolve,
  disabled,
  placeholder = 'Escribe un comentario…',
  before,
}: {
  comments: RoomComment[]
  timed: boolean
  stage: { current: StageHandle | null }
  onAdd: (body: string, time: number | null) => Promise<void>
  onDelete?: (id: string) => void
  onResolve?: (id: string, resolved: boolean) => void
  /** Texto que explica por qué no se puede comentar todavía (p. ej. falta el nombre). */
  disabled?: string | null
  placeholder?: string
  /** Lo que va sobre el cuadro de texto (en la revisión pública, quién comenta). */
  before?: ReactNode
}) {
  const [body, setBody] = useState('')
  const [pin, setPin] = useState(true)
  const [now, setNow] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Mientras no se escribe, la etiqueta sigue al reproductor; al escribir queda fija en ese punto.
  useEffect(() => {
    if (!timed || body) return
    const t = setInterval(() => setNow(stage.current?.time() ?? 0), 400)
    return () => clearInterval(t)
  }, [timed, body, stage])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!body.trim()) return
    if (disabled) return setError(disabled)
    setBusy(true)
    setError(null)
    try {
      await onAdd(body.trim(), timed && pin ? now : null)
      setBody('')
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const sorted = [...comments].sort((a, b) => (a.time ?? Infinity) - (b.time ?? Infinity) || a.created_at.localeCompare(b.created_at))
  return (
    <div className="space-y-3">
      {sorted.length === 0 && <p className="text-xs text-mute">Sin comentarios todavía.</p>}
      <ul className="space-y-2">
        {sorted.map((c) => (
          <li key={c.id} className={`group rounded-xl border border-line p-2.5 text-[13px] ${c.resolved ? 'opacity-50' : 'bg-raise/60'}`}>
            <div className="mb-1 flex items-center gap-1.5 text-xs">
              {c.time != null && (
                <button type="button" className="rounded-md bg-link/15 px-1.5 py-0.5 font-medium text-link tabular-nums hover:bg-link/25" title="Ir a este punto" onClick={() => stage.current?.seek(c.time!)}>
                  {clock(c.time)}
                </button>
              )}
              <strong className="min-w-0 truncate font-medium">{c.who}</strong>
              {c.client && <span className="rounded-md bg-hover px-1.5 py-0.5 text-[11px] text-mute">Cliente</span>}
              <span className="ml-auto shrink-0 text-mute">{fmtDay(c.created_at)}</span>
              {onResolve && (
                <button type="button" className={`icon-btn size-6! ${c.resolved ? 'text-link' : ''}`} aria-pressed={!!c.resolved} aria-label={c.resolved ? 'Marcar como pendiente' : 'Marcar como resuelto'} title={c.resolved ? 'Resuelto' : 'Marcar como resuelto'} onClick={() => onResolve(c.id, !c.resolved)}>
                  <Check size={13} />
                </button>
              )}
              {onDelete && c.canDelete && (
                <button type="button" className="icon-btn size-6! hover:text-danger!" aria-label="Borrar comentario" onClick={() => onDelete(c.id)}>
                  <Trash2 size={13} />
                </button>
              )}
            </div>
            <p className="break-words whitespace-pre-wrap">{c.body}</p>
          </li>
        ))}
      </ul>
      <form onSubmit={submit} className="space-y-1.5">
        {before}
        <textarea
          className="field min-h-16 [field-sizing:content]"
          maxLength={4000}
          aria-label="Nuevo comentario"
          placeholder={placeholder}
          value={body}
          onFocus={() => timed && stage.current?.pause()}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => (e.ctrlKey || e.metaKey) && e.key === 'Enter' && e.currentTarget.form?.requestSubmit()}
        />
        {error && (
          <p role="alert" className="text-xs text-danger">
            {error}
          </p>
        )}
        <div className="flex items-center gap-2">
          {timed && (
            <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-xs text-mute">
              <input type="checkbox" checked={pin} onChange={(e) => setPin(e.target.checked)} />
              <Clock size={12} /> En el minuto <span className="font-medium text-ink tabular-nums">{clock(now)}</span>
            </label>
          )}
          <button className="btn-primary ml-auto h-8! px-3! text-xs" disabled={busy || !body.trim()}>
            Comentar
          </button>
        </div>
      </form>
    </div>
  )
}
