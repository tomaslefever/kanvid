import { Calendar, Lock, Paperclip, Search } from 'lucide-react'
import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { backend } from '../lib/backend'
import type { Attachment, Production } from '../lib/types'
import { driveId, driveThumb, fmtDue, isOverdue, STATUSES, statusMeta } from '../lib/util'
import { fileKind } from '../lib/viewer'
import { useStore } from '../store'
import { Avatar } from './Avatar'
import { QueuedImg } from './QueuedImg'

/** Portada de una producción: su imagen más reciente o la miniatura de un link de Drive. */
function Cover({ att, title, color }: { att: Attachment | undefined; title: string; color: string }) {
  const drive = att?.kind === 'link' ? driveId(att.url) : null
  const [src, setSrc] = useState<string>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    setFailed(false)
    if (!att) return setSrc(undefined)
    if (drive) return setSrc(driveThumb(drive))
    let alive = true
    backend.fileUrl(att).then((u) => alive && setSrc(u), () => alive && setFailed(true))
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [att?.id])

  const cls = 'size-full object-cover transition-transform duration-300 group-hover:scale-105'
  if (src && !failed)
    return drive ? (
      <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" className={cls} onError={() => setFailed(true)} />
    ) : (
      <QueuedImg src={src} width={att?.width} height={att?.height} alt="" className={cls} onError={() => setFailed(true)} />
    )
  // Sin imagen: la inicial del título sobre el color de su estado.
  return (
    <span
      aria-hidden
      className="grid size-full place-items-center text-5xl font-semibold"
      style={{ color, background: `color-mix(in srgb, ${color} 12%, transparent)` }}
    >
      {title.trim()[0]?.toUpperCase() ?? '?'}
    </span>
  )
}

function Tile({ p, cover, files }: { p: Production; cover: Attachment | undefined; files: number }) {
  const s = useStore()
  const status = statusMeta(p.status)
  const late = p.due_date && p.status !== 'entregado' && isOverdue(p.due_date)
  const entities = p.entity_ids.map((id) => s.entityById(id)?.name).filter(Boolean).join(' · ')
  return (
    <li>
      <button
        className="group card flex size-full flex-col overflow-hidden p-0! transition-colors hover:border-mute/50 hover:bg-hover/60"
        onClick={() => s.setView({ type: 'production', id: p.id })}
      >
        <span className="relative block aspect-video w-full overflow-hidden bg-bg">
          <Cover att={cover} title={p.title} color={status.color} />
          <span className="badge absolute top-2 left-2 bg-bg/85! backdrop-blur-sm" style={{ '--c': status.color } as CSSProperties}>
            {status.label}
          </span>
        </span>
        <span className="flex w-full flex-1 flex-col p-3.5">
          <span className="flex items-start gap-1.5">
            <span className="min-w-0 flex-1 leading-snug font-medium">{p.title}</span>
            {!p.open && (
              <span title="Solo la ven sus participantes" className="mt-0.5 shrink-0 text-mute">
                <Lock size={12} aria-label="Solo la ven sus participantes" />
              </span>
            )}
          </span>
          {(entities || p.client) && <span className="mt-0.5 block truncate text-mute">{entities || p.client}</span>}
          {(p.due_date || files > 0 || p.assignee_id) && (
            <span className="mt-auto flex items-center gap-3 pt-3 text-xs text-mute">
              {p.due_date && (
                <span className={`inline-flex items-center gap-1 ${late ? 'text-danger' : ''}`}>
                  <Calendar size={12} /> {fmtDue(p.due_date)}
                  {late && ' · atrasada'}
                </span>
              )}
              {files > 0 && (
                <span className="inline-flex items-center gap-1" title={`${files} recursos`}>
                  <Paperclip size={12} /> {files}
                </span>
              )}
              {p.assignee_id && (
                <span className="ml-auto">
                  <Avatar profile={s.profileById(p.assignee_id)} size={20} />
                </span>
              )}
            </span>
          )}
        </span>
      </button>
    </li>
  )
}

/** Todas las producciones como galería de portadas; al abrir una se ve su ficha de siempre. */
export function Gallery() {
  const s = useStore()
  const [query, setQuery] = useState('')

  // Por producción: cuántos recursos tiene y cuál sirve de portada (el más reciente con imagen).
  const byProduction = useMemo(() => {
    const m = new Map<string, { files: number; cover?: Attachment }>()
    const recent = [...s.attachments].sort((a, b) => b.created_at.localeCompare(a.created_at))
    for (const a of recent) {
      if (!a.production_id) continue
      const e = m.get(a.production_id) ?? { files: 0 }
      e.files++
      const image = a.kind === 'file' ? fileKind(a) === 'image' : !!driveId(a.url)
      // Una imagen subida gana a una miniatura de Drive, que puede no ser pública.
      if (image && (!e.cover || (e.cover.kind === 'link' && a.kind === 'file'))) e.cover = a
      m.set(a.production_id, e)
    }
    return m
  }, [s.attachments])

  const productions = useMemo(() => {
    const q = query.trim().toLowerCase()
    const order = new Map(STATUSES.map((st, i) => [st.id, i]))
    return s.productions
      .filter(
        (p) =>
          !q ||
          [p.title, p.client, p.tools, s.profileById(p.assignee_id)?.full_name, ...p.entity_ids.map((id) => s.entityById(id)?.name)].some((v) =>
            v?.toLowerCase().includes(q),
          ),
      )
      .sort((a, b) => order.get(a.status)! - order.get(b.status)! || a.position - b.position)
  }, [s, query])

  return (
    <div className="flex h-full flex-col">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 pt-3 pb-1 sm:px-5 sm:pt-4">
        <h1 className="text-xl font-semibold">Galería</h1>
        <span className="text-xs text-mute tabular-nums">{productions.length}</span>
        <label className="relative w-full sm:ml-auto sm:w-64">
          <Search size={14} className="absolute top-1/2 left-2.5 -translate-y-1/2 text-mute" />
          <input
            className="field pl-8"
            placeholder="Buscar por título, cliente, modelo…"
            aria-label="Buscar producciones"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-4">
        {productions.length === 0 ? (
          <p className="px-1 text-mute">{s.productions.length === 0 ? 'Aún no hay producciones.' : 'Ninguna producción coincide con la búsqueda.'}</p>
        ) : (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-3">
            {productions.map((p) => (
              <Tile key={p.id} p={p} cover={byProduction.get(p.id)?.cover} files={byProduction.get(p.id)?.files ?? 0} />
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
