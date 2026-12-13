import { Check, Download, ExternalLink, FileQuestion, MessageSquareWarning } from 'lucide-react'
import { lazy, Suspense, useEffect, useState, type FormEvent } from 'react'
import type { Attachment } from '../lib/types'
import { driveId, drivePreview, fmtDate, PIECE_KINDS } from '../lib/util'
import { fileType } from '../lib/viewer'

const MarkdownView = lazy(() => import('./MarkdownView'))

type File = Pick<Attachment, 'id' | 'kind' | 'name' | 'url' | 'size_bytes' | 'mime' | 'created_at'>
interface ReviewData {
  production: string
  line: string
  kind: string
  version: number
  note: string | null
  attachment: File | null
  siblings: File[]
  decision: 'aprobada' | 'cambios' | null
  reviewer_name: string | null
  comment: string | null
  responded_at: string | null
}

const asAttachment = (f: File): Attachment => ({ ...f, storage_path: null, production_id: null, opportunity_id: null, message_id: null, created_by: '' }) as Attachment

/** Página pública de revisión: el cliente ve una versión de una pieza y aprueba o pide cambios. */
export function Review({ token }: { token: string }) {
  const base = `/api/review/${token}`
  const [data, setData] = useState<ReviewData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [media, setMedia] = useState<{ url?: string; text?: string } | null>(null)
  const [name, setName] = useState('')
  const [comment, setComment] = useState('')
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)

  const load = () =>
    fetch(base)
      .then(async (r) => {
        const j = await r.json().catch(() => null)
        if (!r.ok) throw new Error(j?.error ?? 'No se pudo abrir la revisión')
        setData(j as ReviewData)
      })
      .catch((e: Error) => setError(e.message))

  useEffect(() => {
    document.title = 'Revisión'
    // El token va en la dirección: que no salga como referente hacia otros sitios (Drive).
    const meta = Object.assign(document.createElement('meta'), { name: 'referrer', content: 'no-referrer' })
    document.head.append(meta)
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const att = data?.attachment ?? null
  const kind = att?.kind === 'file' ? fileType(att)[0] : 'other'
  const fileUrl = (id: string) => `${base}/file/${id}`

  useEffect(() => {
    if (!att || att.kind !== 'file') return
    let alive = true
    let made: string | undefined
    void (async () => {
      try {
        const res = await fetch(fileUrl(att.id))
        if (!res.ok) throw new Error()
        const blob = await res.blob()
        const text = kind === 'markdown' || kind === 'text' ? await blob.text() : undefined
        if (!alive) return
        made = URL.createObjectURL(new Blob([blob], { type: fileType(att)[1] }))
        setMedia({ url: made, text })
      } catch {
        if (alive) setError('No se pudo cargar el archivo de esta revisión.')
      }
    })()
    return () => {
      alive = false
      if (made) URL.revokeObjectURL(made)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [att?.id])

  async function respond(decision: 'aprobada' | 'cambios', e?: FormEvent) {
    e?.preventDefault()
    if (!name.trim()) return setFormError('Escribe tu nombre para dejar constancia.')
    if (decision === 'cambios' && !comment.trim()) return setFormError('Cuéntanos qué cambiarías.')
    setBusy(true)
    setFormError(null)
    try {
      const r = await fetch(base, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'panel' },
        body: JSON.stringify({ decision, name: name.trim(), comment: comment.trim() || null }),
      })
      const j = await r.json().catch(() => null)
      if (!r.ok) throw new Error(j?.error ?? 'No se pudo enviar la respuesta')
      setEditing(false)
      await load()
    } catch (err) {
      setFormError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (error)
    return (
      <main className="grid min-h-dvh place-items-center p-6 text-center">
        <div className="space-y-2">
          <FileQuestion size={36} className="mx-auto text-mute" />
          <p role="alert">{error}</p>
        </div>
      </main>
    )
  if (!data) return <main className="grid min-h-dvh place-items-center text-mute">Cargando…</main>

  const label = PIECE_KINDS.find((k) => k.id === data.kind)?.label ?? data.kind
  const drive = att?.kind === 'link' ? driveId(att.url) : null
  const answered = data.decision && !editing

  return (
    <main className="mx-auto flex min-h-dvh max-w-6xl flex-col gap-4 p-3 sm:p-6">
      <header>
        <p className="text-xs font-medium text-mute">Revisión · {data.production}</p>
        <h1 className="text-xl font-semibold tracking-tight">
          {label} · {data.line} <span className="text-mute">v{data.version}</span>
        </h1>
        {data.note && <p className="mt-1 text-mute">{data.note}</p>}
      </header>

      <section aria-label="Pieza a revisar" className="surface flex min-h-[50dvh] flex-1 items-center justify-center overflow-hidden p-2 sm:p-4">
        {!att && <p className="text-mute">El archivo de esta versión ya no está disponible.</p>}
        {drive && <iframe src={drivePreview(drive)} title={att!.name} allow="autoplay; fullscreen" allowFullScreen className="aspect-video w-full rounded-xl border border-line bg-black" />}
        {att?.kind === 'link' && !drive && (
          <a className="btn-primary" href={att.url ?? '#'} target="_blank" rel="noopener noreferrer">
            <ExternalLink size={14} /> Abrir {att.name}
          </a>
        )}
        {att?.kind === 'file' && !media && <p className="text-mute">Cargando…</p>}
        {media?.url && kind === 'image' && <img src={media.url} alt={att!.name} className="max-h-[75dvh] max-w-full rounded-xl object-contain" />}
        {media?.url && kind === 'video' && <video src={media.url} controls playsInline className="max-h-[75dvh] max-w-full rounded-xl bg-black" />}
        {media?.url && kind === 'audio' && <audio src={media.url} controls className="w-full max-w-lg" />}
        {media?.url && kind === 'pdf' && <iframe src={media.url} title={att!.name} className="h-[75dvh] w-full rounded-xl border border-line bg-white" />}
        {media?.text !== undefined && (
          <div className="w-full self-start px-2 py-3 sm:px-5">
            {kind === 'markdown' ? (
              <Suspense fallback={<p className="text-mute">Cargando…</p>}>
                <MarkdownView text={media.text} siblings={data.siblings.map(asAttachment)} fileUrl={async (a) => fileUrl(a.id)} />
              </Suspense>
            ) : (
              <pre className="m-0 font-mono text-[13px] leading-relaxed break-words whitespace-pre-wrap">{media.text}</pre>
            )}
          </div>
        )}
        {media?.url && kind === 'other' && (
          <a className="btn-primary" href={media.url} download={att!.name}>
            <Download size={14} /> Descargar {att!.name}
          </a>
        )}
      </section>

      <section aria-label="Tu respuesta" className="surface p-4">
        {answered ? (
          <div className="flex flex-wrap items-center gap-3">
            <p className="min-w-0 flex-1">
              <strong>{data.reviewer_name}</strong> {data.decision === 'aprobada' ? 'aprobó esta versión' : 'pidió cambios'}
              {data.responded_at && ` el ${fmtDate(data.responded_at)}`}.{data.comment && <span className="mt-1 block text-mute">«{data.comment}»</span>}
            </p>
            <button
              className="btn"
              onClick={() => {
                setName(data.reviewer_name ?? '')
                setComment(data.comment ?? '')
                setEditing(true)
              }}
            >
              Cambiar respuesta
            </button>
          </div>
        ) : (
          <form className="space-y-3" onSubmit={(e) => void respond('aprobada', e)}>
            <div className="grid gap-3 sm:grid-cols-[14rem_1fr]">
              <label className="block">
                <span className="label">Tu nombre</span>
                <input className="field" autoComplete="name" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
              </label>
              <label className="block">
                <span className="label">Comentarios</span>
                <textarea className="field min-h-10 [field-sizing:content]" maxLength={4000} placeholder="Qué te parece, qué cambiarías…" value={comment} onChange={(e) => setComment(e.target.value)} />
              </label>
            </div>
            {formError && (
              <p role="alert" className="text-danger">
                {formError}
              </p>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className="btn" disabled={busy} onClick={() => void respond('cambios')}>
                <MessageSquareWarning size={14} /> Pedir cambios
              </button>
              <button className="btn-primary" disabled={busy}>
                <Check size={14} /> Aprobar
              </button>
            </div>
          </form>
        )}
      </section>
    </main>
  )
}
