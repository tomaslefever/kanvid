import { ArrowLeft, Check, FileAudio, FileQuestion, FileText, FileVideo, Image as ImageIcon, Link2, MessageSquareWarning, Paperclip } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { fmtDate } from '../lib/util'
import { fileType } from '../lib/viewer'
import { asAttachment, CommentThread, isTimed, Stage, type StageFile, type StageHandle } from './ReviewRoom'

interface Item {
  id: string
  line: string
  piece: string
  kind: string
  version: number
  note: string | null
  attachment: StageFile | null
  siblings: StageFile[]
  decision: 'aprobada' | 'cambios' | null
  comment: string | null
  responded_at: string | null
  comments: { id: string; name: string; time_seconds: number | null; body: string; created_at: string }[]
}
interface ReviewData {
  production: string
  reviewer_name: string | null
  items: Item[]
  assets: StageFile[]
  asset_siblings: StageFile[]
}

const NAME_KEY = 'kanvid-reviewer'
function AssetIcon({ file }: { file: StageFile }) {
  if (file.kind === 'link') return <Link2 size={15} />
  const k = fileType(asAttachment(file))[0]
  const I = k === 'video' ? FileVideo : k === 'audio' ? FileAudio : k === 'image' ? ImageIcon : k === 'other' ? Paperclip : FileText
  return <I size={15} />
}
const DECISION = { aprobada: { label: 'Aprobada', color: '#4ade80' }, cambios: { label: 'Con cambios', color: '#ff9f6b' } }

/** Página pública de revisión: la pieza al centro y, al costado, la información, el material de apoyo y los comentarios. */
export function Review({ token }: { token: string }) {
  const base = `/api/review/${token}`
  const stage = useRef<StageHandle | null>(null)
  const [data, setData] = useState<ReviewData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [current, setCurrent] = useState(0)
  const [asset, setAsset] = useState<StageFile | null>(null)
  const [name, setName] = useState(() => localStorage.getItem(NAME_KEY) ?? '')
  const [final, setFinal] = useState('')
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)

  const call = async (path: string, body?: unknown) => {
    const r = await fetch(base + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'panel' }, body: JSON.stringify(body) } : undefined)
    const j = await r.json().catch(() => null)
    if (!r.ok) throw new Error(j?.error ?? 'No se pudo completar')
    return j
  }
  const load = () =>
    call('')
      .then((j: ReviewData) => {
        setData(j)
        setName((n) => n || j.reviewer_name || '')
      })
      .catch((e: Error) => setError(e.message))

  useEffect(() => {
    document.title = 'Revisión'
    // El token va en la dirección: que no salga como referente hacia otros sitios (Drive).
    document.head.append(Object.assign(document.createElement('meta'), { name: 'referrer', content: 'no-referrer' }))
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    if (name.trim()) localStorage.setItem(NAME_KEY, name.trim())
  }, [name])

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

  // Un link puede llevar solo archivos (lo que se comparte desde un adjunto): entonces no hay pieza que responder.
  const item = data.items[Math.min(current, data.items.length - 1)] as Item | undefined
  const viewing = asset ?? (item ? null : (data.assets[0] ?? null))
  const shown = viewing ?? item?.attachment ?? null
  const timed = !viewing && !!item && isTimed(item.attachment)
  const answered = item?.decision && !editing
  const fileUrl = async (f: StageFile) => `${base}/file/${f.id}`
  const pick = (i: number) => {
    setCurrent(i)
    setAsset(null)
    setEditing(false)
    setFormError(null)
    setFinal('')
  }

  async function respond(decision: 'aprobada' | 'cambios') {
    if (!item) return
    if (!name.trim()) return setFormError('Escribe tu nombre para dejar constancia.')
    if (decision === 'cambios' && !final.trim() && !item.comments.length) return setFormError('Cuéntanos qué cambiarías: deja un comentario.')
    setBusy(true)
    setFormError(null)
    try {
      await call('', { item: item.id, decision, name: name.trim(), comment: final.trim() || null })
      setEditing(false)
      setFinal('')
      await load()
    } catch (err) {
      setFormError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-[100rem] flex-col gap-3 p-3 sm:p-5 lg:h-dvh lg:flex-row">
      <section aria-label="Pieza a revisar" className="surface flex min-h-[50dvh] min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex items-center gap-2 border-b border-line px-4 py-2.5">
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-medium text-mute">{item ? 'Revisión' : 'Compartido'} · {data.production}</p>
            <h1 className="truncate text-[15px] font-semibold">
              {viewing ? viewing.name : item && (<>{item.piece} · {item.line} <span className="text-mute">v{item.version}</span></>)}
            </h1>
          </div>
          {asset && item && (
            <button className="btn h-8! px-2.5! text-xs" onClick={() => setAsset(null)}>
              <ArrowLeft size={13} /> Volver a la pieza
            </button>
          )}
        </header>
        <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto p-2 sm:p-4">
          <Stage
            key={shown?.id ?? 'none'}
            file={shown}
            fileUrl={fileUrl}
            siblings={viewing || !item ? data.asset_siblings : item.siblings}
            markers={timed && item ? item.comments.filter((c) => c.time_seconds != null).map((c) => ({ id: c.id, time: c.time_seconds!, label: c.name })) : []}
            handle={stage}
          />
        </div>
      </section>

      {(item || data.assets.length > 1) && (
      <aside aria-label="Información y comentarios" className="flex w-full shrink-0 flex-col gap-3 lg:w-88 lg:overflow-y-auto">
        {data.items.length > 1 && (
          <nav aria-label="Piezas de esta revisión" className="surface p-2">
            <h2 className="label px-2 pt-1">Piezas para revisar</h2>
            <ul>
              {data.items.map((it, i) => (
                <li key={it.id}>
                  <button className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors ${i === current && !asset ? 'bg-hover' : 'hover:bg-raise'}`} aria-current={i === current && !asset} onClick={() => pick(i)}>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{it.piece}</span>
                      <span className="block truncate text-xs text-mute">
                        {it.line} · v{it.version}
                      </span>
                    </span>
                    {it.decision ? (
                      <span className="badge" style={{ '--c': DECISION[it.decision].color } as React.CSSProperties}>
                        {DECISION[it.decision].label}
                      </span>
                    ) : (
                      <span className="text-xs text-mute">Pendiente</span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          </nav>
        )}

        {item?.note && (
          <section aria-label="Nota del equipo" className="surface p-3.5">
            <h2 className="label">Nota del equipo</h2>
            <p className="whitespace-pre-wrap">{item.note}</p>
          </section>
        )}

        {(data.assets.length > 1 || (item && data.assets.length > 0)) && (
          <section aria-label={item ? 'Material de apoyo' : 'Archivos'} className="surface p-2">
            <h2 className="label px-2 pt-1">{item ? 'Material de apoyo' : 'Archivos'}</h2>
            <ul>
              {data.assets.map((a) => (
                <li key={a.id}>
                  <button className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors ${viewing?.id === a.id ? 'bg-hover' : 'hover:bg-raise'}`} aria-current={viewing?.id === a.id} onClick={() => setAsset(a)}>
                    <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-raise text-mute">
                      <AssetIcon file={a} />
                    </span>
                    <span className="min-w-0 flex-1 truncate">{a.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {item && (
          <>
        <section aria-label="Comentarios" className="surface space-y-3 p-3.5">
          <label className="block">
            <span className="label">Tu nombre</span>
            <input className="field" autoComplete="name" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <div>
            <h2 className="label">Comentarios sobre {item.piece}</h2>
            <CommentThread
              comments={item.comments.map((c) => ({ id: c.id, who: c.name, time: c.time_seconds, body: c.body, created_at: c.created_at }))}
              timed={timed}
              stage={stage}
              disabled={name.trim() ? null : 'Escribe tu nombre arriba para comentar.'}
              placeholder={timed ? 'Pausa donde quieras y comenta ese momento…' : 'Qué te parece, qué cambiarías…'}
              onAdd={async (body, time) => {
                await call('/comments', { item: item.id, name: name.trim(), body, time_seconds: time })
                await load()
              }}
            />
          </div>
        </section>

        <section aria-label="Tu respuesta" className="surface space-y-2.5 p-3.5">
          {answered ? (
            <>
              <p>
                <strong>{data.reviewer_name}</strong> {item.decision === 'aprobada' ? 'aprobó esta versión' : 'pidió cambios'}
                {item.responded_at && ` el ${fmtDate(item.responded_at)}`}.{item.comment && <span className="mt-1 block text-mute">«{item.comment}»</span>}
              </p>
              <button className="btn w-full" onClick={() => setEditing(true)}>
                Cambiar respuesta
              </button>
            </>
          ) : (
            <>
              <h2 className="label">Tu respuesta a esta pieza</h2>
              <textarea className="field min-h-10 [field-sizing:content]" maxLength={4000} aria-label="Comentario final" placeholder="Comentario final (opcional)" value={final} onChange={(e) => setFinal(e.target.value)} />
              {formError && (
                <p role="alert" className="text-xs text-danger">
                  {formError}
                </p>
              )}
              <div className="grid grid-cols-2 gap-2">
                <button className="btn" disabled={busy} onClick={() => void respond('cambios')}>
                  <MessageSquareWarning size={14} /> Pedir cambios
                </button>
                <button className="btn-primary" disabled={busy} onClick={() => void respond('aprobada')}>
                  <Check size={14} /> Aprobar
                </button>
              </div>
            </>
          )}
        </section>
          </>
        )}
      </aside>
      )}
    </main>
  )
}
