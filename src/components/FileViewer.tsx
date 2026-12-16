import { ChevronLeft, ChevronRight, Download, ExternalLink, FileQuestion, MessageSquare, X } from 'lucide-react'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { backend } from '../lib/backend'
import { canManageProduction, driveId, drivePreview, errMsg, fmtSize, focusMessage } from '../lib/util'
import { closeViewer, fileType, stepViewer, useViewer } from '../lib/viewer'
import { useStore } from '../store'
import { ShareButton } from './ShareButton'

const MarkdownView = lazy(() => import('./MarkdownView'))
const MAX_TEXT = 400_000

type Loaded = { id: string; url?: string; text?: string; error?: string }

/** Visor de archivos a pantalla completa: imagen, video, audio, PDF, Markdown y texto. */
export function FileViewer() {
  const v = useViewer()
  const att = v?.items[v.index]
  const ref = useRef<HTMLDialogElement>(null)
  const [data, setData] = useState<Loaded | null>(null)

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (att && !d.open) d.showModal()
    if (!att && d.open) d.close()
  }, [att])

  // El archivo se descarga con la sesión y se muestra desde una copia local: así el
  // video permite saltar, el PDF se abre en el visor del navegador y nada se ejecuta.
  useEffect(() => {
    if (!att) {
      setData(null)
      return
    }
    let alive = true
    let made: string | undefined
    setData(null)
    if (att.kind === 'link') return // un link de Drive se muestra en su propio reproductor
    void (async () => {
      try {
        const [kind, type] = fileType(att)
        const res = await fetch(await backend.fileUrl(att), { credentials: 'same-origin' })
        if (!res.ok) throw new Error(res.status === 404 ? 'Ese archivo ya no existe' : 'No se pudo abrir el archivo')
        const blob = await res.blob()
        const text = kind === 'markdown' || kind === 'text' ? await blob.text() : undefined
        if (!alive) return
        made = URL.createObjectURL(new Blob([blob], { type }))
        setData({ id: att.id, url: made, text })
      } catch (e) {
        if (alive) setData({ id: att.id, error: errMsg(e) })
      }
    })()
    return () => {
      alive = false
      if (made) URL.revokeObjectURL(made)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [att?.id])

  const many = (v?.items.length ?? 0) > 1
  const drive = att?.kind === 'link' ? driveId(att.url) : null
  const kind = att && !drive ? fileType(att)[0] : 'other'
  const ready = att && data?.id === att.id ? data : null
  // Un Markdown puede insertar los demás adjuntos de su misma tarjeta (o mensaje).
  const store = useStore()
  const all = store.attachments
  // «Compartir» con el cliente: adjuntos de una producción, para quien la administra.
  const prod = att?.production_id ? store.productions.find((p) => p.id === att.production_id) : undefined
  const shareable = !!prod && canManageProduction(prod, store.me)
  const siblings = !att
    ? []
    : all.filter((a) =>
        att.production_id ? a.production_id === att.production_id : att.opportunity_id ? a.opportunity_id === att.opportunity_id : !!att.message_id && a.message_id === att.message_id,
      )
  const wide = kind === 'markdown' && /!\[|^\s*\|/m.test(ready?.text ?? '')

  return (
    <dialog
      ref={ref}
      aria-label={att ? `Vista de ${att.name}` : 'Visor de archivos'}
      onClose={closeViewer}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft') stepViewer(-1)
        if (e.key === 'ArrowRight') stepViewer(1)
      }}
      className="m-0 h-dvh max-h-none w-screen max-w-none flex-col bg-bg/95 p-0 text-ink backdrop-blur-md open:flex"
    >
      {att && (
        <>
          <header className="flex items-center gap-2 px-3 py-2.5 sm:gap-3 sm:px-4 sm:py-3">
            <div className="min-w-0 flex-1">
              <div className="truncate font-semibold">{att.name}</div>
              <div className="text-xs text-mute">
                {drive ? 'Google Drive' : fmtSize(att.size_bytes)}
                {att.message_id ? ' · adjunto en un mensaje' : ' · adjunto de la tarjeta'}
                {many && ` · ${v!.index + 1} de ${v!.items.length}`}
              </div>
            </div>
            {att.message_id && (
              <button
                className="btn"
                title="Este archivo se adjuntó en un mensaje del hilo"
                onClick={() => {
                  const id = att.message_id!
                  closeViewer()
                  setTimeout(() => focusMessage(id), 80)
                }}
              >
                <MessageSquare size={14} /> <span className="max-sm:sr-only">Ver mensaje</span>
              </button>
            )}
            {drive && (
              <a className="btn" href={att.url ?? '#'} target="_blank" rel="noopener noreferrer">
                <ExternalLink size={14} /> <span className="max-sm:sr-only">Abrir en Drive</span>
              </a>
            )}
            {shareable && <ShareButton key={att.id} name={att.name} share={() => backend.shareAttachment(att.id)} />}
            {ready?.url && (
              <a className="btn" href={ready.url} download={att.name}>
                <Download size={14} /> <span className="max-sm:sr-only">Descargar</span>
              </a>
            )}
            <button className="icon-btn" aria-label="Cerrar" onClick={closeViewer} autoFocus>
              <X size={18} />
            </button>
          </header>

          <div className="relative flex min-h-0 flex-1 items-center justify-center px-2 pb-3 sm:px-14 sm:pb-6" onClick={(e) => e.target === e.currentTarget && closeViewer()}>
            {many && (
              <>
                <button className="icon-btn absolute left-2 z-10 size-10! bg-raise/90 sm:left-3" aria-label="Archivo anterior" onClick={() => stepViewer(-1)}>
                  <ChevronLeft size={20} />
                </button>
                <button className="icon-btn absolute right-2 z-10 size-10! bg-raise/90 sm:right-3" aria-label="Archivo siguiente" onClick={() => stepViewer(1)}>
                  <ChevronRight size={20} />
                </button>
              </>
            )}

            {drive && (
              <div className="flex size-full max-w-5xl flex-col gap-2">
                <iframe src={drivePreview(drive)} title={att.name} allow="autoplay; fullscreen" allowFullScreen className="min-h-0 w-full flex-1 rounded-xl border border-line bg-black" />
                <p className="text-center text-xs text-mute">Si no se ve, en Drive falta compartirlo como «Cualquier persona con el enlace».</p>
              </div>
            )}
            {!ready && !drive && <p className="text-mute">Cargando…</p>}
            {ready?.error && (
              <p role="alert" className="text-danger">
                {ready.error}
              </p>
            )}
            {ready?.url && kind === 'image' && <img src={ready.url} alt={att.name} className="max-h-full max-w-full rounded-xl object-contain" />}
            {ready?.url && kind === 'video' && <video src={ready.url} controls autoPlay className="max-h-full max-w-full rounded-xl bg-black" />}
            {ready?.url && kind === 'audio' && (
              <div className="surface w-full max-w-lg space-y-4 p-6">
                <div className="truncate font-medium">{att.name}</div>
                <audio src={ready.url} controls autoPlay className="w-full" />
              </div>
            )}
            {ready?.url && kind === 'pdf' && <iframe src={ready.url} title={att.name} className="size-full max-w-5xl rounded-xl border border-line bg-white" />}
            {ready && ready.text !== undefined && (
              <div className={`surface h-full w-full overflow-y-auto ${wide ? 'max-w-6xl' : 'max-w-4xl'} px-4 py-5 sm:px-8 sm:py-7`}>
                {kind === 'markdown' ? (
                  <Suspense fallback={<p className="text-mute">Cargando…</p>}>
                    <MarkdownView text={ready.text.slice(0, MAX_TEXT)} siblings={siblings} />
                  </Suspense>
                ) : (
                  <pre className="m-0 font-mono text-[13px] leading-relaxed break-words whitespace-pre-wrap">{ready.text.slice(0, MAX_TEXT)}</pre>
                )}
                {ready.text.length > MAX_TEXT && <p className="mt-4 text-mute">El archivo es largo: se muestra solo el comienzo. Descárgalo para verlo completo.</p>}
              </div>
            )}
            {ready?.url && kind === 'other' && (
              <div className="space-y-3 text-center">
                <FileQuestion size={40} className="mx-auto text-mute" />
                <p className="text-mute">Este tipo de archivo no tiene vista previa.</p>
                <a className="btn-primary" href={ready.url} download={att.name}>
                  <Download size={14} /> Descargar
                </a>
              </div>
            )}
          </div>
        </>
      )}
    </dialog>
  )
}
