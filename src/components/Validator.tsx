import { Check, Copy, ExternalLink, Eye, Link2, Plus, RotateCcw, Trash2, Upload, X } from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react'
import { backend } from '../lib/backend'
import type { Attachment, Line, Piece, PieceStatus, PieceVersion, Production, VoteValue } from '../lib/types'
import { canManageProduction, errMsg, fmtDate, fmtDay, MAX_FILE_BYTES, PIECE_KINDS, PIECE_STATUSES, pieceStatus, tooBigHint, VOTE_OPTIONS } from '../lib/util'
import { isViewable, openViewer } from '../lib/viewer'
import { useStore } from '../store'
import { KindCombo } from './KindCombo'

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

/** Piezas de una producción: líneas creativas (propuestas) y, en cada una, las piezas que haga falta con sus versiones. */
export function Validator({ production: p }: { production: Production }) {
  const s = useStore()
  const lines = s.lines.filter((l) => l.production_id === p.id).sort((a, b) => Number(a.discarded) - Number(b.discarded) || a.position - b.position)
  const manager = canManageProduction(p, s.me)
  const [name, setName] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const kinds = [...new Set([...PIECE_KINDS, ...s.lines.flatMap((l) => l.pieces.map((x) => x.kind))])]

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

  const openLine = open ? lines.find((l) => l.pieces.some((x) => x.id === open)) : undefined
  const openPiece = openLine?.pieces.find((x) => x.id === open)

  return (
    <div className="h-full overflow-y-auto p-3 sm:p-5">
      <div className="@container mx-auto max-w-5xl space-y-3">
        <p className="text-mute">
          Cada línea es una propuesta para esta producción. Agrégale las piezas que necesite (guion, storyboard, montajes…), suban versiones, vótenlas en equipo y avancen con las que pasan al cliente.
        </p>

        {lines.map((l) => (
          <LineCard key={l.id} production={p} line={l} kinds={kinds} manager={manager} onOpen={setOpen} run={run} />
        ))}

        <form onSubmit={add} className="flex gap-2">
          <input className="field" placeholder="Nueva línea: «L1 · Nombre de la propuesta»" aria-label="Nombre de la nueva línea" value={name} onChange={(e) => setName(e.target.value)} />
          <button className="btn shrink-0" disabled={!name.trim()}>
            <Plus size={14} /> Agregar línea
          </button>
        </form>
      </div>

      {openLine && openPiece && (
        <PieceDialog key={openPiece.id} production={p} line={openLine} piece={openPiece} lines={lines} kinds={kinds} manager={manager} onClose={() => setOpen(null)} run={run} />
      )}
    </div>
  )
}

type Run = (fn: () => Promise<unknown>) => Promise<void>

function LineCard({ production, line, kinds, manager, onOpen, run }: { production: Production; line: Line; kinds: string[]; manager: boolean; onOpen(piece: string): void; run: Run }) {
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

      <div className="grid gap-2 @md:grid-cols-2 @2xl:grid-cols-3">
        {line.pieces.map((piece) => {
          const last = piece.versions.at(-1)
          const att = last && s.attachments.find((a) => a.id === last.attachment_id)
          return (
            <button key={piece.id} className="card flex min-h-24 flex-col gap-1.5 transition-colors hover:border-mute/60" onClick={() => onOpen(piece.id)}>
              <span className="flex items-center gap-2">
                <span className="min-w-0 truncate font-medium">{piece.name}</span>
                {last && <span className="ml-auto shrink-0 text-xs text-mute tabular-nums">v{last.number}</span>}
              </span>
              <span className="truncate text-xs text-mute">
                {piece.kind}
                {last && ` · ${att?.name ?? 'archivo quitado'}`}
              </span>
              <span className="mt-auto flex flex-wrap items-center justify-between gap-2">
                <StatusBadge status={piece.status} />
                {last ? <Tally version={last} /> : <span className="text-xs text-mute">Sin versiones</span>}
              </span>
            </button>
          )
        })}
        <NewPiece production={production} line={line} kinds={kinds} run={run} />
      </div>
    </section>
  )
}

/** Casilla para agregar una pieza a la línea: nombre, tipo y, si se quiere, el primer archivo. */
function NewPiece({ production, line, kinds, run }: { production: Production; line: Line; kinds: string[]; run: Run }) {
  const s = useStore()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [kind, setKind] = useState(kinds[0])
  const [att, setAtt] = useState('')
  const options = s.attachments.filter((a) => a.production_id === production.id).sort((a, b) => b.created_at.localeCompare(a.created_at))

  if (!open)
    return (
      <button className="flex min-h-24 items-center justify-center gap-1.5 rounded-xl border border-dashed border-line text-mute transition-colors hover:border-mute/60 hover:text-ink" onClick={() => setOpen(true)}>
        <Plus size={14} /> Agregar pieza
      </button>
    )
  async function submit(e: FormEvent) {
    e.preventDefault()
    const k = kind.trim() || 'Pieza'
    await run(() => backend.createPiece(line.id, { name: name.trim() || k, kind: k, attachment_id: att || null }))
    setName('')
    setAtt('')
    setOpen(false)
  }
  return (
    <form onSubmit={submit} aria-label={`Nueva pieza en ${line.name}`} className="space-y-1.5 rounded-xl border border-dashed border-line p-2.5">
      <KindCombo label="Tipo de pieza" className="field py-1.5!" value={kind} onChange={setKind} options={kinds} />
      <input autoFocus className="field py-1.5!" maxLength={120} placeholder={`Nombre (p. ej. ${kind.trim() || 'Montaje'} 30")`} aria-label="Nombre de la pieza" value={name} onChange={(e) => setName(e.target.value)} />
      <select className="field py-1.5!" aria-label="Primer archivo" value={att} onChange={(e) => setAtt(e.target.value)}>
        <option value="">Sin archivo todavía</option>
        {options.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
      </select>
      <div className="flex justify-end gap-1.5">
        <button type="button" className="btn h-8! px-2.5! text-xs" onClick={() => setOpen(false)}>
          Cancelar
        </button>
        <button className="btn-primary h-8! px-2.5! text-xs">Agregar</button>
      </div>
    </form>
  )
}

function PieceDialog({ production, line, piece, lines, kinds, manager, onClose, run }: { production: Production; line: Line; piece: Piece; lines: Line[]; kinds: string[]; manager: boolean; onClose(): void; run: Run }) {
  const s = useStore()
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => ref.current?.showModal(), [])
  const versions = [...piece.versions].reverse()
  const [kind, setKind] = useState(piece.kind)
  const [confirming, setConfirming] = useState(false)

  return (
    <dialog ref={ref} className="dialog max-w-2xl" aria-label={`${piece.name} de ${line.name}`} onClose={onClose}>
      <header className="sticky top-0 z-10 space-y-2 border-b border-line bg-panel px-4 py-3">
        <div className="flex items-center gap-2">
          <input
            key={piece.name}
            className="field-ghost min-w-0 flex-1 text-[15px] font-semibold"
            aria-label="Nombre de la pieza"
            maxLength={120}
            defaultValue={piece.name}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            onBlur={(e) => {
              const v = e.target.value.trim()
              if (!v) e.target.value = piece.name
              else if (v !== piece.name) void run(() => backend.updatePiece(piece.id, { name: v }))
            }}
          />
          {manager && !confirming && (
            <button className="icon-btn hover:text-danger!" aria-label={`Borrar la pieza ${piece.name}`} title="Borrar pieza" onClick={() => setConfirming(true)}>
              <Trash2 size={15} />
            </button>
          )}
          <button className="icon-btn" aria-label="Cerrar" onClick={() => ref.current?.close()}>
            <X size={17} />
          </button>
        </div>
        {confirming ? (
          <div role="alertdialog" aria-label="Confirmar borrado" className="flex items-center gap-1.5 rounded-lg bg-danger/10 py-1 pr-1 pl-2.5 text-xs">
            <span className="flex-1">¿Borrar la pieza con sus versiones y votos? Los archivos quedan en la tarjeta.</span>
            <button autoFocus className="btn h-7! px-2! text-xs text-danger" onClick={() => void run(() => backend.deletePiece(piece.id))}>
              Borrar
            </button>
            <button className="btn h-7! px-2! text-xs" onClick={() => setConfirming(false)}>
              Cancelar
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-36">
              <KindCombo
                label="Tipo de pieza"
                className="field py-1.5!"
                value={kind}
                onChange={setKind}
                options={kinds}
                onCommit={(v) => {
                  const k = v.trim()
                  if (!k) setKind(piece.kind)
                  else if (k !== piece.kind) void run(() => backend.updatePiece(piece.id, { kind: k }))
                }}
              />
            </div>
            {manager && lines.length > 1 && (
              <select className="field w-auto! max-w-48 py-1.5!" aria-label="Línea de la pieza" value={line.id} onChange={(e) => void run(() => backend.updatePiece(piece.id, { line_id: e.target.value }))}>
                {lines.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            )}
            <span className="ml-auto">
              {manager ? (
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
              )}
            </span>
          </div>
        )}
      </header>

      <div className="space-y-4 p-4">
        <ClientNote piece={piece} manager={manager} run={run} />
        <NewVersion production={production} piece={piece} run={run} first={!versions.length} />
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
function NewVersion({ production, piece, run, first }: { production: Production; piece: Piece; run: Run; first: boolean }) {
  const s = useStore()
  const fileRef = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(first)
  const [att, setAtt] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const used = new Set(piece.versions.map((v) => v.attachment_id))
  const options = s.attachments.filter((a) => a.production_id === production.id && !used.has(a.id)).sort((a, b) => b.created_at.localeCompare(a.created_at))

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
    await run(() => backend.addVersion(piece.id, { attachment_id: att, note: note.trim() || null }))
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
