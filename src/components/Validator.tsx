import { Check, Copy, ExternalLink, Eye, Link2, Plus, RotateCcw, Trash2, Upload, X } from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react'
import { backend } from '../lib/backend'
import type { Attachment, Line, Piece, PieceKind, PieceStatus, PieceVersion, Production, VoteValue } from '../lib/types'
import { canManageProduction, errMsg, fmtDate, fmtDay, MAX_FILE_BYTES, PIECE_KINDS, PIECE_STATUSES, pieceStatus, tooBigHint, VOTE_OPTIONS } from '../lib/util'
import { isViewable, openViewer } from '../lib/viewer'
import { useStore } from '../store'

const tally = (v: PieceVersion | undefined) => VOTE_OPTIONS.map((o) => ({ ...o, n: v?.votes.filter((x) => x.value === o.id).length ?? 0 }))

function StatusBadge({ status }: { status: PieceStatus }) {
  const st = pieceStatus(status)
  return (
    <span className="badge" style={{ '--c': st.color } as CSSProperties}>
      {st.label}
    </span>
  )
}

function Tally({ version }: { version: PieceVersion | undefined }) {
  return (
    <span className="flex gap-2.5 text-xs tabular-nums">
      {tally(version).map((t) => (
        <span key={t.id} title={t.label} className="inline-flex items-center gap-1" style={{ color: t.n ? t.color : undefined, opacity: t.n ? 1 : 0.45 }}>
          <span className="size-1.5 rounded-full bg-current" /> {t.n}
          <span className="sr-only">{t.label}</span>
        </span>
      ))}
    </span>
  )
}

/** Validador de una producción: líneas creativas y, por cada una, guion, storyboard y montaje. */
export function Validator({ production: p }: { production: Production }) {
  const s = useStore()
  const lines = s.lines.filter((l) => l.production_id === p.id).sort((a, b) => Number(a.discarded) - Number(b.discarded) || a.position - b.position)
  const manager = canManageProduction(p, s.me)
  const [name, setName] = useState('')
  const [open, setOpen] = useState<{ line: string; kind: PieceKind } | null>(null)

  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn()
      await s.refresh('lines')
    } catch (e) {
      s.setError(errMsg(e))
    }
  }

  async function add(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    await run(() => backend.createLine(p.id, name.trim()))
    setName('')
  }

  const openLine = open && lines.find((l) => l.id === open.line)

  return (
    <div className="h-full overflow-y-auto p-3 sm:p-5">
      <div className="@container mx-auto max-w-5xl space-y-3">
        <p className="text-mute">
          Cada línea es una propuesta para esta producción. Sube versiones de su guion, storyboard y montaje, vótenlas en equipo y avancen con las que pasan al cliente.
        </p>

        {lines.map((l) => (
          <LineCard key={l.id} line={l} manager={manager} onOpen={(kind) => setOpen({ line: l.id, kind })} run={run} />
        ))}

        <form onSubmit={add} className="flex gap-2">
          <input className="field" placeholder="Nueva línea: «L1 · Nombre de la propuesta»" aria-label="Nombre de la nueva línea" value={name} onChange={(e) => setName(e.target.value)} />
          <button className="btn shrink-0" disabled={!name.trim()}>
            <Plus size={14} /> Agregar línea
          </button>
        </form>
      </div>

      {open && openLine && <PieceDialog production={p} line={openLine} kind={open.kind} manager={manager} onClose={() => setOpen(null)} run={run} />}
    </div>
  )
}

type Run = (fn: () => Promise<unknown>) => Promise<void>

function LineCard({ line, manager, onOpen, run }: { line: Line; manager: boolean; onOpen(kind: PieceKind): void; run: Run }) {
  const s = useStore()
  const [confirming, setConfirming] = useState(false)
  const canRename = manager || line.created_by === s.me?.id
  return (
    <section aria-label={`Línea ${line.name}`} className={`surface p-3 sm:p-4 ${line.discarded ? 'opacity-55' : ''}`}>
      <div className="mb-3 flex items-center gap-1">
        <input
          key={line.name}
          className="field-ghost min-w-0 flex-1 text-[15px] font-semibold"
          aria-label="Nombre de la línea"
          defaultValue={line.name}
          readOnly={!canRename}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          onBlur={(e) => {
            const v = e.target.value.trim()
            if (!v) e.target.value = line.name
            else if (v !== line.name) void run(() => backend.updateLine(line.id, { name: v }))
          }}
        />
        {line.discarded && <span className="badge" style={{ '--c': '#ff7b7b' } as CSSProperties}>Descartada</span>}
        {manager && !confirming && (
          <>
            <button className="btn h-8! px-2.5! text-xs" onClick={() => void run(() => backend.updateLine(line.id, { discarded: !line.discarded }))}>
              {line.discarded ? (
                <>
                  <RotateCcw size={12} /> Recuperar
                </>
              ) : (
                'Descartar'
              )}
            </button>
            <button className="icon-btn hover:text-danger!" aria-label={`Borrar la línea ${line.name}`} title="Borrar línea" onClick={() => setConfirming(true)}>
              <Trash2 size={14} />
            </button>
          </>
        )}
        {confirming && (
          <span role="alertdialog" aria-label="Confirmar borrado" className="flex items-center gap-1.5 rounded-lg bg-danger/10 py-1 pr-1 pl-2.5 text-xs">
            ¿Borrar con sus versiones y votos?
            <button autoFocus className="btn h-7! px-2! text-xs text-danger" onClick={() => void run(() => backend.deleteLine(line.id))}>
              Borrar
            </button>
            <button className="btn h-7! px-2! text-xs" onClick={() => setConfirming(false)}>
              Cancelar
            </button>
          </span>
        )}
      </div>

      <div className="grid gap-2 @xl:grid-cols-3">
        {PIECE_KINDS.map((k) => {
          const piece = line.pieces.find((x) => x.kind === k.id)
          const last = piece?.versions.at(-1)
          const att = last && s.attachments.find((a) => a.id === last.attachment_id)
          return (
            <button key={k.id} className="card flex min-h-24 flex-col gap-1.5 transition-colors hover:border-mute/60" onClick={() => onOpen(k.id)}>
              <span className="flex items-center gap-2">
                <span className="text-xs font-medium text-mute">{k.label}</span>
                {last && <span className="ml-auto text-xs text-mute tabular-nums">v{last.number}</span>}
              </span>
              {piece && last ? (
                <>
                  <span className="truncate">{att?.name ?? 'Archivo quitado'}</span>
                  <span className="mt-auto flex flex-wrap items-center justify-between gap-2">
                    <StatusBadge status={piece.status} />
                    <Tally version={last} />
                  </span>
                </>
              ) : (
                <span className="m-auto inline-flex items-center gap-1.5 text-mute">
                  <Plus size={14} /> Subir primera versión
                </span>
              )}
            </button>
          )
        })}
      </div>
    </section>
  )
}

function PieceDialog({ production, line, kind, manager, onClose, run }: { production: Production; line: Line; kind: PieceKind; manager: boolean; onClose(): void; run: Run }) {
  const s = useStore()
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => ref.current?.showModal(), [])
  const piece = line.pieces.find((x) => x.kind === kind)
  const label = PIECE_KINDS.find((k) => k.id === kind)!.label
  const versions = [...(piece?.versions ?? [])].reverse()

  return (
    <dialog ref={ref} className="dialog max-w-2xl" aria-label={`${label} de ${line.name}`} onClose={onClose}>
      <header className="sticky top-0 z-10 flex items-center gap-2 border-b border-line bg-panel px-4 py-3">
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold">
            {label} · {line.name}
          </div>
          <div className="text-xs text-mute">
            {versions.length ? `${versions.length} ${versions.length === 1 ? 'versión' : 'versiones'}` : 'Sin versiones todavía'}
          </div>
        </div>
        {piece &&
          (manager ? (
            <select
              className="field w-auto! py-1.5!"
              aria-label="Estado de la pieza"
              value={piece.status}
              onChange={(e) => void run(() => backend.updatePiece(piece.id, { status: e.target.value as PieceStatus }))}
            >
              {PIECE_STATUSES.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.label}
                </option>
              ))}
            </select>
          ) : (
            <StatusBadge status={piece.status} />
          ))}
        <button className="icon-btn" aria-label="Cerrar" onClick={() => ref.current?.close()}>
          <X size={17} />
        </button>
      </header>

      <div className="space-y-4 p-4">
        {piece && <ClientNote piece={piece} manager={manager} run={run} />}
        <NewVersion production={production} line={line} kind={kind} run={run} first={!versions.length} />
        {versions.map((v, i) => (
          <VersionCard key={v.id} version={v} current={i === 0} manager={manager} run={run} siblings={s.attachments.filter((a) => a.production_id === production.id)} />
        ))}
      </div>
    </dialog>
  )
}

function ClientNote({ piece, manager, run }: { piece: Piece; manager: boolean; run: Run }) {
  if (!piece.client_note && !manager) return null
  return (
    <label className="block">
      <span className="label">Lo que dijo el cliente</span>
      <textarea
        key={piece.client_note}
        className="field min-h-10 [field-sizing:content]"
        placeholder="Anota aquí su respuesta si llegó por otra vía."
        defaultValue={piece.client_note ?? ''}
        readOnly={!manager}
        onBlur={(e) => {
          const v = e.target.value.trim() || null
          if (v !== piece.client_note) void run(() => backend.updatePiece(piece.id, { client_note: v }))
        }}
      />
    </label>
  )
}

/** Sube un archivo como versión nueva, o toma uno que ya esté adjunto en la tarjeta. */
function NewVersion({ production, line, kind, run, first }: { production: Production; line: Line; kind: PieceKind; run: Run; first: boolean }) {
  const s = useStore()
  const fileRef = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(first)
  const [att, setAtt] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const options = s.attachments.filter((a) => a.production_id === production.id).sort((a, b) => b.created_at.localeCompare(a.created_at))

  async function upload(file: File) {
    if (file.size > MAX_FILE_BYTES) return setNotice(tooBigHint(file.name))
    setBusy(true)
    setNotice(null)
    try {
      const before = new Set(s.attachments.map((a) => a.id))
      await backend.uploadFile(file, { production_id: production.id, opportunity_id: null, message_id: null })
      const rows = (await backend.fetchTable('attachments')) as Attachment[]
      await s.refresh('attachments')
      const fresh = rows.filter((a) => !before.has(a.id) && a.production_id === production.id && a.name === file.name).sort((a, b) => b.created_at.localeCompare(a.created_at))[0]
      if (fresh) setAtt(fresh.id)
    } catch (e) {
      setNotice(errMsg(e))
    } finally {
      setBusy(false)
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!att) return
    setBusy(true)
    await run(() => backend.addVersion(line.id, { kind, attachment_id: att, note: note.trim() || null }))
    setBusy(false)
    setAtt('')
    setNote('')
    setOpen(false)
  }

  if (!open)
    return (
      <button className="btn w-full" onClick={() => setOpen(true)}>
        <Plus size={14} /> Nueva versión
      </button>
    )
  return (
    <form onSubmit={submit} className="space-y-2 rounded-xl border border-dashed border-line p-3">
      <div className="flex gap-2 max-sm:flex-col">
        <select className="field" aria-label="Adjunto de la tarjeta" value={att} onChange={(e) => setAtt(e.target.value)}>
          <option value="">Elige un adjunto de la tarjeta…</option>
          {options.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
              {a.kind === 'link' ? ' (link)' : ''}
            </option>
          ))}
        </select>
        <button type="button" className="btn shrink-0" disabled={busy} onClick={() => fileRef.current?.click()}>
          <Upload size={14} /> Subir archivo
        </button>
        <input
          ref={fileRef}
          type="file"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) void upload(f)
            e.target.value = ''
          }}
        />
      </div>
      <input className="field" placeholder="Qué cambia en esta versión (opcional)" aria-label="Nota de la versión" value={note} onChange={(e) => setNote(e.target.value)} />
      {notice && (
        <p role="alert" className="text-xs text-danger">
          {notice}
        </p>
      )}
      <div className="flex justify-end gap-2">
        {!first && (
          <button type="button" className="btn" onClick={() => setOpen(false)}>
            Cancelar
          </button>
        )}
        <button className="btn-primary" disabled={busy || !att}>
          {busy ? 'Guardando…' : 'Guardar versión'}
        </button>
      </div>
    </form>
  )
}

function VersionCard({ version: v, current, manager, run, siblings }: { version: PieceVersion; current: boolean; manager: boolean; run: Run; siblings: Attachment[] }) {
  const s = useStore()
  const att = s.attachments.find((a) => a.id === v.attachment_id)
  const mine = v.votes.find((x) => x.user_id === s.me?.id)
  const [comment, setComment] = useState(mine?.comment ?? '')
  const [confirming, setConfirming] = useState(false)
  const canDelete = manager || v.created_by === s.me?.id

  const cast = (value: VoteValue) => run(() => backend.vote(v.id, mine?.value === value && (comment.trim() || null) === mine.comment ? null : value, comment.trim() || null))

  return (
    <article className={`rounded-xl border border-line p-3 ${current ? 'bg-raise' : 'bg-bg/50'}`}>
      <div className="flex items-center gap-2">
        <span className="rounded-md bg-hover px-1.5 py-0.5 text-xs font-semibold tabular-nums">v{v.number}</span>
        <span className="min-w-0 flex-1 truncate">{att?.name ?? 'El archivo se quitó de la tarjeta'}</span>
        {att &&
          (isViewable(att) ? (
            <button className="btn h-8! px-2.5! text-xs" onClick={() => openViewer(att, siblings)}>
              <Eye size={13} /> Ver
            </button>
          ) : (
            <a className="btn h-8! px-2.5! text-xs" href={att.url ?? '#'} target="_blank" rel="noopener noreferrer">
              <ExternalLink size={13} /> Abrir
            </a>
          ))}
        {canDelete && !confirming && (
          <button className="icon-btn hover:text-danger!" aria-label={`Quitar la versión ${v.number}`} title="Quitar versión" onClick={() => setConfirming(true)}>
            <Trash2 size={14} />
          </button>
        )}
        {confirming && (
          <>
            <button autoFocus className="btn h-8! px-2! text-xs text-danger" onClick={() => void run(() => backend.deleteVersion(v.id))}>
              Quitar
            </button>
            <button className="btn h-8! px-2! text-xs" onClick={() => setConfirming(false)}>
              No
            </button>
          </>
        )}
      </div>
      <p className="mt-1 text-xs text-mute">
        {s.profileById(v.created_by)?.full_name ?? 'Alguien'} · {fmtDay(v.created_at)}
        {v.note && ` · ${v.note}`}
      </p>

      <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label={`Tu voto para la versión ${v.number}`}>
        {tally(v).map((t) => (
          <button
            key={t.id}
            className="btn h-8! px-2.5! text-xs"
            aria-pressed={mine?.value === t.id}
            style={mine?.value === t.id ? { borderColor: t.color, color: t.color } : undefined}
            onClick={() => void cast(t.id)}
          >
            {mine?.value === t.id && <Check size={12} />} {t.label} <span className="tabular-nums opacity-70">{t.n}</span>
          </button>
        ))}
      </div>
      <input
        className="field mt-2 py-1.5! text-xs"
        placeholder="Comentario para tu voto (opcional): se guarda al votar"
        aria-label="Comentario de tu voto"
        value={comment}
        onChange={(e) => setComment(e.target.value)}
      />
      {v.votes.length > 0 && (
        <ul className="mt-2 space-y-1 text-xs">
          {v.votes.map((x) => {
            const o = VOTE_OPTIONS.find((y) => y.id === x.value)!
            return (
              <li key={x.user_id} className="flex gap-1.5">
                <span className="mt-1.5 size-1.5 shrink-0 rounded-full" style={{ background: o.color }} />
                <span>
                  <strong className="font-medium">{s.profileById(x.user_id)?.full_name ?? 'Alguien'}</strong> <span className="text-mute">· {o.label.toLowerCase()}</span>
                  {x.comment && <span> — {x.comment}</span>}
                </span>
              </li>
            )
          })}
        </ul>
      )}

      {(manager || v.review) && <ReviewBox version={v} manager={manager} run={run} />}
    </article>
  )
}

/** Link público para que el cliente vea esta versión y responda, sin cuenta. */
function ReviewBox({ version: v, manager, run }: { version: PieceVersion; manager: boolean; run: Run }) {
  const s = useStore()
  const [url, setUrl] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const r = v.review

  async function create() {
    try {
      const made = await backend.createReviewLink(v.id)
      setUrl(made.url)
      setCopied(false)
      await s.refresh('lines')
    } catch (e) {
      s.setError(errMsg(e))
    }
  }

  return (
    <div className="mt-3 space-y-2 border-t border-line pt-3 text-xs">
      {r?.decision && (
        <p className="rounded-lg px-2.5 py-2" style={{ background: `color-mix(in srgb, ${r.decision === 'aprobada' ? '#4ade80' : '#ff9f6b'} 12%, transparent)` }}>
          <strong>{r.reviewer_name}</strong> {r.decision === 'aprobada' ? 'aprobó esta versión' : 'pidió cambios'}
          {r.responded_at && ` el ${fmtDate(r.responded_at)}`}
          {r.comment && <>: «{r.comment}»</>}
        </p>
      )}
      {url && (
        <div className="space-y-1.5">
          <div className="flex gap-2">
            <input className="field py-1.5! font-mono text-xs" readOnly aria-label="Link de revisión" value={url} onFocus={(e) => e.target.select()} />
            <button
              className="btn shrink-0"
              onClick={() => {
                void navigator.clipboard.writeText(url)
                setCopied(true)
              }}
            >
              {copied ? <Check size={13} /> : <Copy size={13} />} {copied ? 'Copiado' : 'Copiar'}
            </button>
          </div>
          <p className="text-mute">Cópialo ahora: por seguridad no se vuelve a mostrar. Quien lo tenga ve esta versión sin entrar al panel.</p>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2 text-mute">
        <Link2 size={13} />
        {r ? <span>Link para el cliente activo desde el {fmtDate(r.created_at)}{r.decision ? '' : ', sin respuesta todavía'}.</span> : <span>Sin link para el cliente.</span>}
        {manager && (
          <span className="ml-auto flex gap-1.5">
            <button className="btn h-7! px-2! text-xs" onClick={() => void create()}>
              {r ? 'Generar otro' : 'Crear link para el cliente'}
            </button>
            {r && (
              <button
                className="btn h-7! px-2! text-xs text-danger"
                onClick={() => {
                  setUrl(null)
                  void run(() => backend.revokeReviewLink(r.id))
                }}
              >
                Desactivar
              </button>
            )}
          </span>
        )}
      </div>
    </div>
  )
}
