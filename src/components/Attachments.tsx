import { matchPieces } from '../lib/match'
import { offerVersions } from '../lib/versionPrompt'
import { Link2, MessageSquare, Plus, Upload, X } from 'lucide-react'
import { useEffect, useRef, useState, type DragEvent, type FormEvent } from 'react'
import { backend } from '../lib/backend'
import type { Attachment } from '../lib/types'
import { canManageProduction, driveId, errMsg, fmtSize, focusMessage, linkHost, MAX_FILE_BYTES, normalizeUrl, tooBigHint } from '../lib/util'
import { fileKind, isViewable, openViewer } from '../lib/viewer'
import { useStore } from '../store'
import { DriveThumb, fileIcon } from './AttachmentChip'
import { QueuedImg } from './QueuedImg'
import { ShareButton } from './ShareButton'

type Owner = { production_id: string } | { opportunity_id: string }
type Filter = 'all' | 'card' | 'thread'

/** Grupos de la lista, en el orden en que se muestran. */
type Group = 'image' | 'video' | 'audio' | 'doc' | 'link'
const GROUPS: { id: Group; label: string }[] = [
  { id: 'image', label: 'Imágenes' },
  { id: 'video', label: 'Videos' },
  { id: 'audio', label: 'Audios' },
  { id: 'doc', label: 'Documentos' },
  { id: 'link', label: 'Links' },
]
function groupOf(a: Attachment): Group {
  if (a.kind === 'link') return 'link'
  const k = fileKind(a)
  return k === 'image' || k === 'video' || k === 'audio' ? k : 'doc'
}

function Thumb({ att, onOpen, onDelete, share }: { att: Attachment; onOpen(): void; onDelete?: () => void; share: boolean }) {
  const [src, setSrc] = useState<string>()
  useEffect(() => {
    let alive = true
    backend.fileUrl(att).then((u) => alive && setSrc(u), () => {})
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [att.id])
  return (
    <li className="group relative aspect-square overflow-hidden rounded-xl border border-line bg-bg">
      <button className="block size-full" onClick={onOpen} aria-label={`Ver ${att.name}`} title={att.name}>
        <QueuedImg src={src} width={att.width} height={att.height} alt="" className="size-full object-cover transition-transform duration-200 group-hover:scale-105" />
      </button>
      {att.message_id && (
        <button
          className="icon-btn absolute bottom-1 left-1 size-6! bg-bg/85 text-link"
          aria-label={`${att.name} está en un mensaje: verlo en el hilo`}
          title="Está en un mensaje: verlo en el hilo"
          onClick={() => focusMessage(att.message_id!)}
        >
          <MessageSquare size={12} />
        </button>
      )}
      {share && <ShareButton icon name={att.name} share={() => backend.shareAttachment(att.id)} className="absolute right-1 bottom-1 [&>button]:size-6! [&>button]:bg-bg/85" />}
      {onDelete && (
        <button
          className="icon-btn absolute top-1 right-1 size-6! bg-bg/85 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
          aria-label={`Quitar ${att.name}`}
          onClick={onDelete}
        >
          <X size={12} />
        </button>
      )}
    </li>
  )
}

/**
 * Adjuntos de una producción o de una oportunidad, en una sola lista: los subidos
 * directo a la tarjeta y los que llegaron en un mensaje del hilo (marcados como tales).
 */
export function Attachments({ owner }: { owner: Owner }) {
  const s = useStore()
  const fileRef = useRef<HTMLInputElement>(null)
  const [linking, setLinking] = useState(false)
  const [url, setUrl] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [over, setOver] = useState(false)
  const [filter, setFilter] = useState<Filter>('all')
  const [type, setType] = useState<Group | 'all'>('all')
  const [notice, setNotice] = useState<string | null>(null)
  const [showOld, setShowOld] = useState(false)

  // Del más nuevo al más viejo.
  const all = s.attachments
    .filter((a) => ('production_id' in owner ? a.production_id === owner.production_id : a.opportunity_id === owner.opportunity_id))
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
  // «Compartir» con el cliente: solo en producciones, para quien la administra.
  const prod = 'production_id' in owner ? s.productions.find((p) => p.id === owner.production_id) : undefined
  const canShareFiles = !!prod && canManageProduction(prod, s.me)
  const inThread = all.filter((a) => a.message_id).length
  const mixed = inThread > 0 && inThread < all.length
  const view = mixed ? filter : 'all'
  // Adjuntos que son versión de una pieza: llevan su etiqueta y las versiones anteriores se pliegan.
  const versionOf = new Map<string, { piece: string; number: number; latest: boolean }>()
  if ('production_id' in owner)
    for (const l of s.lines) if (l.production_id === owner.production_id) for (const pc of l.pieces) for (const v of pc.versions) if (v.attachment_id && (!versionOf.has(v.attachment_id) || v === pc.versions.at(-1))) versionOf.set(v.attachment_id, { piece: pc.name, number: v.number, latest: v === pc.versions.at(-1) })
  const inView = all.filter((a) => view === 'all' || (view === 'thread') === !!a.message_id)
  const older = inView.filter((a) => versionOf.get(a.id)?.latest === false)
  const current = showOld ? inView : inView.filter((a) => !older.includes(a))
  // Filtro por tipo: solo los tipos que hay, y solo si hay más de uno.
  const count = new Map<Group, number>()
  for (const a of current) count.set(groupOf(a), (count.get(groupOf(a)) ?? 0) + 1)
  const present = GROUPS.filter((g) => count.has(g.id))
  const kind = type !== 'all' && count.has(type) ? type : 'all'
  const groups = present
    .filter((g) => kind === 'all' || g.id === kind)
    .map((g) => ({ ...g, items: current.filter((a) => groupOf(a) === g.id) }))
  // El visor recorre los archivos en el mismo orden en que se ven.
  const files = groups.flatMap((g) => g.items).filter(isViewable)
  const target = { production_id: null, opportunity_id: null, ...owner, message_id: null }
  const canDelete = (a: Attachment) => a.created_by === s.me?.id || s.me?.role === 'admin'

  async function addLink(e: FormEvent) {
    e.preventDefault()
    const clean = normalizeUrl(url)
    if (!clean) {
      setNotice('Ese link no es válido. Debe ser una dirección web, por ejemplo drive.google.com/…')
      return
    }
    setBusy(true)
    setNotice(null)
    try {
      await backend.addLink(clean, name.trim() || linkHost(clean), target)
      await s.refresh('attachments')
      setUrl('')
      setName('')
      setLinking(false)
    } catch (err) {
      setNotice(errMsg(err))
    } finally {
      setBusy(false)
    }
  }

  async function upload(list: Iterable<File>) {
    setBusy(true)
    const before = new Set(s.attachments.map((a) => a.id))
    const problems: string[] = []
    const tooBig: string[] = []
    for (const f of list) {
      if (f.size > MAX_FILE_BYTES) {
        tooBig.push(`${f.name} (${fmtSize(f.size)})`)
        continue
      }
      try {
        await backend.uploadFile(f, target)
      } catch (err) {
        problems.push(`${f.name}: ${errMsg(err)}`)
      }
    }
    await s.refresh('attachments')
    // Como en Drive: si el nombre coincide con una pieza de la producción, pregunta si es una versión nueva.
    if ('production_id' in owner) {
      try {
        const fresh = ((await backend.fetchTable('attachments')) as Attachment[]).filter((a) => !before.has(a.id) && a.production_id === owner.production_id && !a.message_id)
        const lines = s.lines.filter((l) => l.production_id === owner.production_id)
        offerVersions(fresh.map((attachment) => ({ attachment, matches: matchPieces(attachment.name, lines, s.attachments) })).filter((o) => o.matches.length))
      } catch {
        /* sin aviso: el archivo ya quedó adjunto */
      }
    }
    if (tooBig.length) {
      problems.push(tooBigHint(tooBig.join(', ')))
      setLinking(true)
    }
    setNotice(problems.length ? problems.join('. ') : null)
    setBusy(false)
  }

  async function remove(a: Attachment) {
    if (!confirm(a.message_id ? `¿Quitar "${a.name}"? También desaparece del mensaje donde se adjuntó.` : `¿Quitar "${a.name}"?`)) return
    try {
      await backend.deleteAttachment(a)
      await s.refresh('attachments')
    } catch (err) {
      setNotice(errMsg(err))
    }
  }

  const hasFiles = (e: DragEvent) => e.dataTransfer.types.includes('Files')
  const tab = (id: Filter, label: string, n: number) => (
    <button
      key={id}
      className={`rounded-md px-2 py-1 text-xs transition-colors ${view === id ? 'bg-hover text-ink' : 'text-mute hover:text-ink'}`}
      aria-pressed={view === id}
      onClick={() => setFilter(id)}
    >
      {label} <span className="tabular-nums opacity-70">{n}</span>
    </button>
  )

  return (
    <section
      className={`relative rounded-2xl p-1 transition-colors ${over ? 'bg-link/10 outline-2 outline-link/60' : ''}`}
      onDragOver={(e) => {
        if (!hasFiles(e)) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'copy'
        setOver(true)
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(false)}
      onDrop={(e) => {
        if (!hasFiles(e)) return
        e.preventDefault()
        setOver(false)
        void upload([...e.dataTransfer.files])
      }}
    >
      <div className="mb-2 flex items-center gap-1">
        <h2 className="font-semibold">Adjuntos</h2>
        {all.length > 0 && <span className="ml-1 text-xs text-mute tabular-nums">{all.length}</span>}
        <button className="icon-btn ml-auto" aria-label="Agregar link" title="Agregar link" aria-expanded={linking} onClick={() => setLinking((v) => !v)}>
          <Link2 size={15} />
        </button>
        <button className="icon-btn" aria-label="Subir archivos (máx. 20 MB c/u)" title="Subir archivos (máx. 20 MB c/u)" disabled={busy} onClick={() => fileRef.current?.click()}>
          <Upload size={15} />
        </button>
        <input ref={fileRef} type="file" multiple hidden onChange={(e) => {
          if (e.target.files?.length) void upload([...e.target.files])
          e.target.value = ''
        }} />
      </div>

      {mixed && (
        <div className="mb-2 flex gap-0.5 rounded-lg bg-bg/70 p-0.5">
          {tab('all', 'Todos', all.length)}
          {tab('card', 'De la tarjeta', all.length - inThread)}
          {tab('thread', 'En mensajes', inThread)}
        </div>
      )}

      {present.length > 1 && (
        <div className="mb-2 flex flex-wrap gap-0.5" role="group" aria-label="Filtrar por tipo">
          {[{ id: 'all' as const, label: 'Todo', n: current.length }, ...present.map((g) => ({ ...g, n: count.get(g.id)! }))].map((t) => (
            <button
              key={t.id}
              className={`rounded-md px-2 py-1 text-xs transition-colors ${kind === t.id ? 'bg-hover text-ink' : 'text-mute hover:text-ink'}`}
              aria-pressed={kind === t.id}
              onClick={() => setType(t.id)}
            >
              {t.label} <span className="tabular-nums opacity-70">{t.n}</span>
            </button>
          ))}
        </div>
      )}

      {linking && (
        <form onSubmit={addLink} className="mb-3 space-y-2">
          <input autoFocus className="field" placeholder="Link de Drive, Dropbox, Frame.io…" aria-label="Link" value={url} onChange={(e) => setUrl(e.target.value)} />
          <div className="flex gap-2">
            <input className="field" placeholder="Nombre (opcional)" aria-label="Nombre del link" value={name} onChange={(e) => setName(e.target.value)} />
            <button className="btn shrink-0" disabled={busy || !url.trim()}>
              <Plus size={14} /> Agregar
            </button>
          </div>
        </form>
      )}

      {busy && <p role="status" className="mb-2 text-mute">Subiendo…</p>}
      {notice && (
        <p role="alert" className="mb-2 text-danger">
          {notice}
        </p>
      )}

      {all.length === 0 && !busy && (
        <button
          className="w-full rounded-xl border border-dashed border-line px-4 py-6 text-center text-mute transition-colors hover:border-mute/60 hover:text-ink"
          onClick={() => fileRef.current?.click()}
        >
          <Upload size={18} className="mx-auto mb-2" />
          Arrastra archivos aquí o haz clic para subirlos.
          <span className="mt-1 block text-xs">Lo que se adjunte en el hilo también aparece aquí.</span>
        </button>
      )}

      {groups.map((g) => (
        <div key={g.id} className="mb-2 last:mb-0">
          {groups.length > 1 && <h3 className="mb-1 px-1.5 text-xs font-medium text-mute">{g.label}</h3>}
          {g.id === 'image' ? (
            <ul className="grid grid-cols-3 gap-2">
              {g.items.map((a) => (
                <Thumb key={a.id} att={a} share={canShareFiles} onOpen={() => openViewer(a, files)} onDelete={canDelete(a) ? () => void remove(a) : undefined} />
              ))}
            </ul>
          ) : (
            <ul className="space-y-0.5">
              {g.items.map((a) => {
                const Icon = fileIcon(a)
                const drive = a.kind === 'link' ? driveId(a.url) : null
                const body = (
                  <>
                    <span className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-lg bg-raise">
                      {drive ? <DriveThumb id={drive} /> : <Icon size={16} className={a.kind === 'link' ? 'text-link' : 'text-mute'} />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{a.name}</span>
                      <span className="block truncate text-xs text-mute">
                        {a.kind === 'link' ? linkHost(a.url ?? '') : fmtSize(a.size_bytes)}
                        {a.message_id && ' · en un mensaje'}
                        {versionOf.has(a.id) && ` · v${versionOf.get(a.id)!.number} de ${versionOf.get(a.id)!.piece}`}
                      </span>
                    </span>
                  </>
                )
                const cls = 'flex min-w-0 flex-1 items-center gap-2.5 rounded-xl p-1.5 text-left transition-colors hover:bg-raise'
                return (
                  <li key={a.id} className="group flex items-center gap-0.5">
                    {a.kind === 'link' && !drive ? (
                      <a className={cls} href={a.url ?? '#'} target="_blank" rel="noopener noreferrer">
                        {body}
                      </a>
                    ) : (
                      <button className={cls} onClick={() => openViewer(a, files)}>
                        {body}
                      </button>
                    )}
                    {a.message_id && (
                      <button className="icon-btn text-link" aria-label={`Ver en el hilo el mensaje de ${a.name}`} title="Ver el mensaje en el hilo" onClick={() => focusMessage(a.message_id!)}>
                        <MessageSquare size={14} />
                      </button>
                    )}
                    {canShareFiles && <ShareButton icon name={a.name} share={() => backend.shareAttachment(a.id)} />}
                    {canDelete(a) && (
                      <button className="icon-btn opacity-0 group-hover:opacity-100 focus-visible:opacity-100" aria-label={`Quitar ${a.name}`} onClick={() => void remove(a)}>
                        <X size={14} />
                      </button>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      ))}
      {older.length > 0 && (
        <button className="mt-1 w-full rounded-lg px-2 py-1.5 text-left text-xs text-mute transition-colors hover:bg-raise hover:text-ink" aria-expanded={showOld} onClick={() => setShowOld(!showOld)}>
          {showOld ? 'Ocultar' : 'Mostrar'} {older.length} {older.length === 1 ? 'versión anterior' : 'versiones anteriores'}
        </button>
      )}
    </section>
  )
}
