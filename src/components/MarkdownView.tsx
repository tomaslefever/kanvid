import { FileQuestion, Maximize2, Pause, Play, X } from 'lucide-react'
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { backend } from '../lib/backend'
import type { Attachment } from '../lib/types'
import { driveId, drivePreview, driveThumb } from '../lib/util'
import { fileType, nameKey } from '../lib/viewer'
import { QueuedImg } from './QueuedImg'

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i

type MdNode = { type: string; value?: string; children?: MdNode[] }
const BR = /^<br\s*\/?>$/i

/**
 * `<br>` como salto de línea, el único HTML que se acepta: en una celda de tabla no hay
 * otra forma de partir el texto (el storyboard apila número, tiempo y tipo). El resto del
 * HTML sigue sin interpretarse.
 */
function remarkBr() {
  const walk = (node: MdNode) => {
    node.children?.forEach((child, i, list) => {
      if (child.type === 'html' && BR.test(child.value?.trim() ?? '')) list[i] = { type: 'break' }
      else walk(child)
    })
  }
  return walk
}

/**
 * Busca entre los adjuntos de la misma tarjeta el que nombra `![](…)`: por nombre de
 * archivo (sin importar mayúsculas ni carpetas) o por id. Si hay varios con el mismo
 * nombre gana el más reciente, para que subir una versión nueva la reemplace.
 * `foto.png` también encuentra `foto.webp`: así se guardan los PNG y JPG al subirlos.
 */
function resolve(src: string, siblings: Attachment[]): Attachment | undefined {
  let ref = src
  try {
    ref = decodeURIComponent(src)
  } catch {
    /* se usa tal cual */
  }
  ref = ref.trim().toLowerCase()
  const full = nameKey(ref)
  const base = nameKey(ref.split(/[\\/]/).pop() ?? ref)
  const id = ref.match(UUID)?.[0]
  return siblings
    .filter((a) => a.kind === 'file' && (a.id === id || nameKey(a.name) === full || nameKey(a.name) === base))
    .sort((a, b) => b.created_at.localeCompare(a.created_at))[0]
}

/** Copia local del archivo, descargada con la sesión: permite saltar en audio y video. */
/** De dónde sale cada archivo: del panel con sesión o, en la revisión pública, de su link. */
type FileUrl = (att: Attachment) => Promise<string>
const FileUrlCtx = createContext<FileUrl>((att) => backend.fileUrl(att))

function useBlob(att: Attachment, enabled: boolean) {
  const fileUrl = useContext(FileUrlCtx)
  const [state, setState] = useState<{ url?: string; error?: boolean }>({})
  useEffect(() => {
    if (!enabled) return
    let alive = true
    let made: string | undefined
    void (async () => {
      try {
        const res = await fetch(await fileUrl(att), { credentials: 'same-origin' })
        if (!res.ok) throw new Error()
        const blob = await res.blob()
        if (!alive) return
        made = URL.createObjectURL(new Blob([blob], { type: fileType(att)[1] }))
        setState({ url: made })
      } catch {
        if (alive) setState({ error: true })
      }
    })()
    return () => {
      alive = false
      if (made) URL.revokeObjectURL(made)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [att.id, enabled])
  return state
}

const clock = (s: number) => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '–:––')

function AudioPlayer({ att, label }: { att: Attachment; label: string }) {
  const { url, error } = useBlob(att, true)
  const ref = useRef<HTMLAudioElement>(null)
  const [playing, setPlaying] = useState(false)
  const [time, setTime] = useState(0)
  const [duration, setDuration] = useState(NaN)

  if (error) return <Missing name={att.name} reason="no se pudo cargar" />
  const total = Number.isFinite(duration) ? duration : 0
  return (
    <span className="md-audio">
      <button
        type="button"
        className="md-audio-btn"
        disabled={!url}
        aria-label={playing ? `Pausar ${label}` : `Reproducir ${label}`}
        onClick={() => {
          const a = ref.current
          if (!a) return
          if (a.paused) void a.play()
          else a.pause()
        }}
      >
        {playing ? <Pause size={14} /> : <Play size={14} className="translate-x-px" />}
      </button>
      <span className="md-audio-body">
        <span className="md-audio-name" title={att.name}>
          {label}
        </span>
        <span className="md-audio-row">
          <input
            type="range"
            min={0}
            max={total || 1}
            step={0.01}
            value={Math.min(time, total || 1)}
            disabled={!url || !total}
            aria-label={`Posición de ${label}`}
            aria-valuetext={`${clock(time)} de ${clock(duration)}`}
            style={{ '--p': `${total ? (time / total) * 100 : 0}%` } as React.CSSProperties}
            onChange={(e) => {
              const t = Number(e.target.value)
              setTime(t)
              if (ref.current) ref.current.currentTime = t
            }}
          />
          <span className="md-audio-time">
            {clock(time)} / {clock(duration)}
          </span>
        </span>
      </span>
      {url && (
        <audio
          ref={ref}
          src={url}
          preload="metadata"
          onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
          onDurationChange={(e) => setDuration(e.currentTarget.duration)}
          onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
        />
      )}
    </span>
  )
}

type Shown = { kind: 'image' | 'video'; src: string; label: string; start?: number }

/**
 * Imagen o video del Markdown a pantalla completa, con un solo botón: cerrar.
 * Va en un portal y no deja pasar sus eventos: el Markdown suele estar dentro del visor
 * de archivos, que cierra con «close» y cambia de archivo con las flechas.
 */
function Lightbox({ media, onClose }: { media: Shown; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (d && !d.open) d.showModal()
  }, [])
  return createPortal(
    <dialog
      ref={ref}
      className="md-lightbox"
      aria-label={media.label}
      onClose={(e) => {
        e.stopPropagation()
        onClose()
      }}
      onCancel={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation()
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <button type="button" className="md-lightbox-close" aria-label="Cerrar" onClick={onClose} autoFocus>
        <X size={20} />
      </button>
      {media.kind === 'image' ? (
        <img src={media.src} alt={media.label} onClick={onClose} />
      ) : (
        <video
          src={media.src}
          controls
          autoPlay
          playsInline
          title={media.label}
          onLoadedMetadata={(e) => {
            if (media.start) e.currentTarget.currentTime = media.start
          }}
        />
      )}
    </dialog>,
    document.body,
  )
}

/** El video se descarga recién al pedirlo: un storyboard puede traer muchos. */
function VideoPlayer({ att, label }: { att: Attachment; label: string }) {
  const [wanted, setWanted] = useState(false)
  const [big, setBig] = useState<Shown | null>(null)
  const inline = useRef<HTMLVideoElement>(null)
  const { url, error } = useBlob(att, wanted)
  if (error) return <Missing name={att.name} reason="no se pudo cargar" />
  if (url)
    return (
      <span className="md-video">
        <video ref={inline} className="md-media" src={url} controls autoPlay playsInline title={label} />
        <button
          type="button"
          className="md-expand"
          aria-label={`Ver ${label} en pantalla completa`}
          title="Pantalla completa"
          onClick={() => {
            const v = inline.current
            v?.pause()
            setBig({ kind: 'video', src: url, label, start: v?.currentTime })
          }}
        >
          <Maximize2 size={15} />
        </button>
        {big && <Lightbox media={big} onClose={() => setBig(null)} />}
      </span>
    )
  return (
    <button type="button" className="md-media md-video-ph" onClick={() => setWanted(true)} disabled={wanted} aria-label={`Reproducir ${label}`}>
      <span className="md-audio-btn">
        <Play size={14} className="translate-x-px" />
      </span>
      <span className="md-audio-name">{wanted ? 'Cargando…' : label}</span>
    </button>
  )
}

function Image({ att, label }: { att: Attachment; label: string }) {
  const fileUrl = useContext(FileUrlCtx)
  const [src, setSrc] = useState<string>()
  const [error, setError] = useState(false)
  useEffect(() => {
    let alive = true
    fileUrl(att).then((u) => alive && setSrc(u), () => alive && setError(true))
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [att.id])
  const [big, setBig] = useState(false)
  if (error) return <Missing name={att.name} reason="no se pudo cargar" />
  return (
    <>
      <button type="button" className="md-zoom" aria-label={`Ver ${label} en pantalla completa`} disabled={!src} onClick={() => setBig(true)}>
        <QueuedImg className="md-media" src={src} width={att.width} height={att.height} alt={label} onError={() => setError(true)} />
      </button>
      {big && src && <Lightbox media={{ kind: 'image', src, label }} onClose={() => setBig(false)} />}
    </>
  )
}

/** Video (u otro archivo) de Google Drive: miniatura y, al pedirlo, su reproductor. */
function DriveEmbed({ id, label }: { id: string; label: string }) {
  const [open, setOpen] = useState(false)
  const [thumb, setThumb] = useState(true)
  if (open) return <iframe className="md-media md-drive" src={drivePreview(id)} title={label} allow="autoplay; fullscreen" allowFullScreen />
  return (
    <button type="button" className="md-media md-video-ph md-drive" onClick={() => setOpen(true)} aria-label={`Reproducir ${label} (Google Drive)`}>
      {thumb && <img src={driveThumb(id)} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setThumb(false)} />}
      <span className="md-audio-btn">
        <Play size={14} className="translate-x-px" />
      </span>
      {!thumb && <span className="md-audio-name">{label} · Google Drive</span>}
    </button>
  )
}

function Missing({ name, reason }: { name: string; reason: string }) {
  return (
    <span className="md-missing">
      <FileQuestion size={14} /> {name}: {reason}
    </span>
  )
}

/** Adjuntos de la misma tarjeta, para resolver `![](…)`. */
const SiblingsCtx = createContext<Attachment[]>([])

function MdImage({ src, alt }: { src?: unknown; alt?: string }) {
  const siblings = useContext(SiblingsCtx)
  const ref = typeof src === 'string' ? src : ''
  const drive = driveId(ref)
  if (drive) return <DriveEmbed id={drive} label={alt || 'Video'} />
  // El resto de lo externo no se carga solo (delataría a quien abre el archivo): queda como link.
  if (/^[a-z][a-z0-9+.-]*:/i.test(ref) || ref.startsWith('//'))
    return (
      <a href={ref} target="_blank" rel="noopener noreferrer">
        {alt || 'archivo externo'}
      </a>
    )
  const att = resolve(ref, siblings)
  if (!att) return <Missing name={ref || 'archivo'} reason="no está entre los adjuntos de esta tarjeta" />
  const kind = fileType(att)[0]
  const label = alt || att.name
  if (kind === 'image') return <Image att={att} label={label} />
  if (kind === 'video') return <VideoPlayer att={att} label={label} />
  if (kind === 'audio') return <AudioPlayer att={att} label={label} />
  return <Missing name={att.name} reason="no es imagen, video ni audio" />
}

// Fijos fuera del componente: si cambiaran en cada render, react-markdown desmontaría y
// volvería a montar cada imagen y video cada vez que el panel se actualiza (parpadeo y
// descargas repetidas mientras cargan).
const PLUGINS = [remarkGfm, remarkBr]
const COMPONENTS = {
  a: ({ href, children }: { href?: string; children?: ReactNode }) => (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  ),
  img: MdImage,
}

/**
 * Markdown del visor. Se carga aparte para no engordar el arranque del panel.
 * `![texto](archivo)` inserta un adjunto de la misma tarjeta: imagen, video o audio.
 */
export default function MarkdownView({ text, siblings = NONE, fileUrl }: { text: string; siblings?: Attachment[]; fileUrl?: FileUrl }) {
  const inherited = useContext(FileUrlCtx)
  return (
    <FileUrlCtx.Provider value={fileUrl ?? inherited}>
      <SiblingsCtx.Provider value={siblings}>
        <article className="md">
          <Markdown remarkPlugins={PLUGINS} components={COMPONENTS}>
            {text}
          </Markdown>
        </article>
      </SiblingsCtx.Provider>
    </FileUrlCtx.Provider>
  )
}

const NONE: Attachment[] = []
