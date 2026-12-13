import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import { Calendar, Lock, Paperclip, Plus, Search, Upload } from 'lucide-react'
import { useMemo, useState, type CSSProperties, type DragEvent, type FormEvent } from 'react'
import { backend } from '../lib/backend'
import type { Production, Status } from '../lib/types'
import { errMsg, fmtDue, isOverdue, MAX_FILE_BYTES, STATUSES, tooBigHint } from '../lib/util'
import { useStore } from '../store'
import { Avatar } from './Avatar'

function CardBody({ p, files }: { p: Production; files: number }) {
  const s = useStore()
  const late = p.due_date && p.status !== 'entregado' && isOverdue(p.due_date)
  const entities = p.entity_ids.map((id) => s.entityById(id)?.name).filter(Boolean).join(' · ')
  return (
    <>
      <div className="flex items-start gap-1.5">
        <div className="min-w-0 flex-1 leading-snug font-medium">{p.title}</div>
        {!p.open && (
          <span title="Solo la ven sus participantes" className="mt-0.5 shrink-0 text-mute">
            <Lock size={12} aria-label="Solo la ven sus participantes" />
          </span>
        )}
      </div>
      {(entities || p.client) && <div className="mt-0.5 truncate text-mute">{entities || p.client}</div>}
      {p.tools && (
        <div className="mt-2.5 inline-block max-w-full truncate rounded-md bg-hover px-1.5 py-0.5 text-xs text-mute">{p.tools}</div>
      )}
      {(p.due_date || files > 0 || p.assignee_id) && (
        <div className="mt-3 flex items-center gap-3 text-xs text-mute">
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
        </div>
      )}
    </>
  )
}

const CARD = 'card'

function Card({ p, files }: { p: Production; files: number }) {
  const s = useStore()
  const drag = useDraggable({ id: p.id })
  const drop = useDroppable({ id: `card:${p.id}` })
  const open = () => s.setView({ type: 'production', id: p.id })
  // Archivos arrastrados desde el computador: se adjuntan a esta producción.
  const [fileOver, setFileOver] = useState(false)
  const [uploading, setUploading] = useState(0)
  const hasFiles = (e: DragEvent) => e.dataTransfer.types.includes('Files')

  async function onFileDrop(e: DragEvent) {
    if (!hasFiles(e)) return
    e.preventDefault()
    setFileOver(false)
    const list = [...e.dataTransfer.files]
    const problems: string[] = []
    setUploading(list.length)
    for (const f of list) {
      if (f.size > MAX_FILE_BYTES) problems.push(tooBigHint(f.name))
      else await backend.uploadFile(f, { production_id: p.id, message_id: null }).catch((err) => problems.push(`${f.name}: ${errMsg(err)}`))
      setUploading((n) => n - 1)
    }
    setUploading(0)
    await s.refresh('attachments')
    if (problems.length) s.setError(problems.join(' · '))
  }

  return (
    <div
      ref={(el) => {
        drag.setNodeRef(el)
        drop.setNodeRef(el)
      }}
      {...drag.listeners}
      {...drag.attributes}
      onClick={open}
      onKeyDown={(e) => e.key === 'Enter' && open()}
      onDragOver={(e) => {
        if (!hasFiles(e)) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'copy'
        setFileOver(true)
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setFileOver(false)}
      onDrop={(e) => void onFileDrop(e)}
      className={`${CARD} relative cursor-grab touch-manipulation select-none [-webkit-touch-callout:none] transition-colors hover:border-mute/50 hover:bg-hover/60 ${drag.isDragging ? 'opacity-30' : ''} ${
        drop.isOver && !drag.isDragging ? 'border-t-2 border-t-link' : ''
      } ${fileOver ? 'border-link ring-2 ring-link/40' : ''}`}
    >
      <CardBody p={p} files={files} />
      {(fileOver || uploading > 0) && (
        <div role="status" className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 rounded-xl bg-raise/95 text-sm font-medium text-link">
          <Upload size={15} />
          {uploading > 0 ? `Subiendo ${uploading} archivo${uploading === 1 ? '' : 's'}…` : 'Suelta para adjuntar'}
        </div>
      )}
    </div>
  )
}

function Column({ status, label, color, cards, files }: { status: Status; label: string; color: string; cards: Production[]; files: Map<string, number> }) {
  const s = useStore()
  const { setNodeRef, isOver } = useDroppable({ id: `col:${status}` })
  const [adding, setAdding] = useState(false)
  const [title, setTitle] = useState('')

  async function add(e: FormEvent) {
    e.preventDefault()
    const t = title.trim()
    if (!t) return
    try {
      await backend.createProduction({ title: t, status, position: (cards.at(-1)?.position ?? 0) + 1 })
      await s.refresh('productions')
      setTitle('')
    } catch (err) {
      s.setError(errMsg(err))
    }
  }

  return (
    <section className="flex w-[82vw] max-w-72 shrink-0 snap-center flex-col rounded-2xl bg-bg/70">
      <header className="flex items-center gap-2 px-3 pt-3 pb-2">
        <h2 className="badge text-[13px]!" style={{ '--c': color } as CSSProperties}>
          {label}
        </h2>
        <span className="text-xs text-mute tabular-nums">{cards.length}</span>
        <button className="icon-btn ml-auto" aria-label={`Nueva producción en ${label}`} onClick={() => setAdding((v) => !v)}>
          <Plus size={16} />
        </button>
      </header>
      <div ref={setNodeRef} className={`min-h-24 flex-1 space-y-2 overflow-y-auto rounded-b-2xl px-2 pb-2 ${isOver ? 'bg-hover/40' : ''}`}>
        {adding && (
          <form onSubmit={add}>
            <input
              autoFocus
              className="field"
              placeholder="Título y Enter"
              aria-label="Título de la producción"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onKeyDown={(e) => e.key === 'Escape' && setAdding(false)}
              onBlur={() => !title.trim() && setAdding(false)}
            />
          </form>
        )}
        {cards.map((p) => (
          <Card key={p.id} p={p} files={files.get(p.id) ?? 0} />
        ))}
      </div>
    </section>
  )
}

export function Board() {
  const s = useStore()
  const [query, setQuery] = useState('')
  const [dragId, setDragId] = useState<string | null>(null)
  // Ratón: arrastra al mover. Dedo: mantener presionado, para que deslizar siga moviendo la página.
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
  )

  const files = useMemo(() => {
    const m = new Map<string, number>()
    for (const a of s.attachments) if (a.production_id) m.set(a.production_id, (m.get(a.production_id) ?? 0) + 1)
    return m
  }, [s.attachments])

  const columns = useMemo(() => {
    const q = query.trim().toLowerCase()
    const match = (p: Production) =>
      !q || [p.title, p.client, p.tools, s.profileById(p.assignee_id)?.full_name, ...p.entity_ids.map((id) => s.entityById(id)?.name)].some((v) => v?.toLowerCase().includes(q))
    return STATUSES.map((st) => ({
      ...st,
      cards: s.productions.filter((p) => p.status === st.id && match(p)).sort((a, b) => a.position - b.position),
    }))
  }, [s, query])

  function onDragEnd(e: DragEndEvent) {
    setDragId(null)
    const id = String(e.active.id)
    const over = e.over ? String(e.over.id) : null
    if (!over) return
    const all = [...s.productions].sort((a, b) => a.position - b.position)

    if (over.startsWith('col:')) {
      const status = over.slice(4) as Status
      const siblings = all.filter((p) => p.status === status && p.id !== id)
      s.moveProduction(id, status, (siblings.at(-1)?.position ?? 0) + 1)
      return
    }
    // Soltar sobre una tarjeta la inserta justo antes de ella.
    const targetId = over.slice(5)
    if (targetId === id) return
    const target = all.find((p) => p.id === targetId)
    if (!target) return
    const siblings = all.filter((p) => p.status === target.status && p.id !== id)
    const i = siblings.findIndex((p) => p.id === targetId)
    const position = i === 0 ? target.position - 1 : (siblings[i - 1].position + target.position) / 2
    s.moveProduction(id, target.status, position)
  }

  const dragged = dragId ? s.productions.find((p) => p.id === dragId) : undefined

  return (
    <div className="flex h-full flex-col">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 pt-3 pb-1 sm:px-5 sm:pt-4">
        <h1 className="text-xl font-semibold">Tablero</h1>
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
      <DndContext
        sensors={sensors}
        collisionDetection={(args) => {
          // El puntero está a la vez sobre la columna y la tarjeta: gana la tarjeta.
          const hits = pointerWithin(args)
          const card = hits.find((h) => String(h.id).startsWith('card:'))
          return card ? [card] : hits
        }}
        onDragStart={(e) => setDragId(String(e.active.id))}
        onDragCancel={() => setDragId(null)}
        onDragEnd={onDragEnd}
      >
        <div className="flex min-h-0 flex-1 snap-x snap-mandatory gap-3 overflow-x-auto p-3 sm:snap-none sm:p-4">
          {columns.map((c) => (
            <Column key={c.id} status={c.id} label={c.label} color={c.color} cards={c.cards} files={files} />
          ))}
        </div>
        <DragOverlay>
          {dragged && (
            <div className={`${CARD} w-68 rotate-2 cursor-grabbing bg-hover shadow-2xl`}>
              <CardBody p={dragged} files={files.get(dragged.id) ?? 0} />
            </div>
          )}
        </DragOverlay>
      </DndContext>
    </div>
  )
}
