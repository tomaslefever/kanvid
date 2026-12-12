import { DndContext, DragOverlay, MouseSensor, TouchSensor, pointerWithin, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { Calendar, Lock, Paperclip, Plus, Search } from 'lucide-react'
import { useMemo, useState, type CSSProperties, type FormEvent } from 'react'
import { backend } from '../lib/backend'
import type { Opportunity, OppStatus } from '../lib/types'
import { errMsg, fmtDue, fmtMoney, isOverdue, OPP_STATUSES } from '../lib/util'
import { useStore } from '../store'

const CLOSED: OppStatus[] = ['ganada', 'perdida']

function CardBody({ o, files }: { o: Opportunity; files: number }) {
  const s = useStore()
  const entities = o.entity_ids.map((id) => s.entityById(id)?.name).filter(Boolean).join(' · ')
  const late = o.due_date && !CLOSED.includes(o.status) && isOverdue(o.due_date)
  return (
    <>
      <div className="leading-snug font-medium">{o.title}</div>
      {entities && <div className="mt-0.5 truncate text-mute">{entities}</div>}
      {o.amount != null && <div className="mt-2 font-semibold tabular-nums">{fmtMoney(o.amount, o.currency)}</div>}
      {(o.due_date || files > 0 || o.contact) && (
        <div className="mt-2 flex items-center gap-3 text-xs text-mute">
          {o.due_date && (
            <span className={`inline-flex items-center gap-1 ${late ? 'text-danger' : ''}`}>
              <Calendar size={12} /> {fmtDue(o.due_date)}
            </span>
          )}
          {files > 0 && (
            <span className="inline-flex items-center gap-1" title={`${files} adjuntos`}>
              <Paperclip size={12} /> {files}
            </span>
          )}
          {o.contact && <span className="ml-auto truncate">{o.contact}</span>}
        </div>
      )}
    </>
  )
}

function Card({ o, files }: { o: Opportunity; files: number }) {
  const s = useStore()
  const drag = useDraggable({ id: o.id })
  const drop = useDroppable({ id: `card:${o.id}` })
  const open = () => s.setView({ type: 'opportunity', id: o.id })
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
      className={`card cursor-grab touch-manipulation select-none [-webkit-touch-callout:none] transition-colors hover:border-mute/50 hover:bg-hover/60 ${drag.isDragging ? 'opacity-30' : ''} ${
        drop.isOver && !drag.isDragging ? 'border-t-2 border-t-link' : ''
      }`}
    >
      <CardBody o={o} files={files} />
    </div>
  )
}

function Column({ status, label, color, cards, files }: { status: OppStatus; label: string; color: string; cards: Opportunity[]; files: Map<string, number> }) {
  const s = useStore()
  const { setNodeRef, isOver } = useDroppable({ id: `col:${status}` })
  const [adding, setAdding] = useState(false)
  const [title, setTitle] = useState('')
  // Suma por moneda: no se mezclan pesos con dólares.
  const totals = new Map<string, number>()
  for (const c of cards) if (c.amount != null) totals.set(c.currency, (totals.get(c.currency) ?? 0) + c.amount)

  async function add(e: FormEvent) {
    e.preventDefault()
    const t = title.trim()
    if (!t) return
    try {
      await backend.createOpportunity({ title: t, status, position: (cards.at(-1)?.position ?? 0) + 1 })
      await s.refresh('opportunities')
      setTitle('')
    } catch (err) {
      s.setError(errMsg(err))
    }
  }

  return (
    <section className="flex w-[82vw] max-w-72 shrink-0 snap-center flex-col rounded-2xl bg-bg/70">
      <header className="px-3 pt-3 pb-2">
        <div className="flex items-center gap-2">
          <h2 className="badge text-[13px]!" style={{ '--c': color } as CSSProperties}>
            {label}
          </h2>
          <span className="text-xs text-mute tabular-nums">{cards.length}</span>
          <button className="icon-btn ml-auto" aria-label={`Nueva oportunidad en ${label}`} onClick={() => setAdding((v) => !v)}>
            <Plus size={16} />
          </button>
        </div>
        {totals.size > 0 && <div className="mt-1 text-xs text-mute tabular-nums">{[...totals].map(([cur, n]) => fmtMoney(n, cur)).join(' + ')}</div>}
      </header>
      <div ref={setNodeRef} className={`min-h-24 flex-1 space-y-2 overflow-y-auto rounded-b-2xl px-2 pb-2 ${isOver ? 'bg-hover/40' : ''}`}>
        {adding && (
          <form onSubmit={add}>
            <input
              autoFocus
              className="field"
              placeholder="Título y Enter"
              aria-label="Título de la oportunidad"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onKeyDown={(e) => e.key === 'Escape' && setAdding(false)}
              onBlur={() => !title.trim() && setAdding(false)}
            />
          </form>
        )}
        {cards.map((o) => (
          <Card key={o.id} o={o} files={files.get(o.id) ?? 0} />
        ))}
      </div>
    </section>
  )
}

export function OpportunityBoard() {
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
    for (const a of s.attachments) if (a.opportunity_id) m.set(a.opportunity_id, (m.get(a.opportunity_id) ?? 0) + 1)
    return m
  }, [s.attachments])

  const columns = useMemo(() => {
    const q = query.trim().toLowerCase()
    const match = (o: Opportunity) =>
      !q || [o.title, o.contact, o.source, ...o.entity_ids.map((id) => s.entityById(id)?.name)].some((v) => v?.toLowerCase().includes(q))
    return OPP_STATUSES.map((st) => ({
      ...st,
      cards: s.opportunities.filter((o) => o.status === st.id && match(o)).sort((a, b) => a.position - b.position),
    }))
  }, [s, query])

  function onDragEnd(e: DragEndEvent) {
    setDragId(null)
    const id = String(e.active.id)
    const over = e.over ? String(e.over.id) : null
    if (!over) return
    const all = [...s.opportunities].sort((a, b) => a.position - b.position)
    if (over.startsWith('col:')) {
      const status = over.slice(4) as OppStatus
      const siblings = all.filter((o) => o.status === status && o.id !== id)
      s.moveOpportunity(id, status, (siblings.at(-1)?.position ?? 0) + 1)
      return
    }
    const targetId = over.slice(5)
    if (targetId === id) return
    const target = all.find((o) => o.id === targetId)
    if (!target) return
    const siblings = all.filter((o) => o.status === target.status && o.id !== id)
    const i = siblings.findIndex((o) => o.id === targetId)
    s.moveOpportunity(id, target.status, i === 0 ? target.position - 1 : (siblings[i - 1].position + target.position) / 2)
  }

  const dragged = dragId ? s.opportunities.find((o) => o.id === dragId) : undefined

  return (
    <div className="flex h-full flex-col">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 pt-3 pb-1 sm:px-5 sm:pt-4">
        <h1 className="text-xl font-semibold">Oportunidades</h1>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-hover px-2.5 py-0.5 text-xs whitespace-nowrap text-mute">
          <Lock size={11} /> Solo administradores
        </span>
        <label className="relative w-full sm:ml-auto sm:w-64">
          <Search size={14} className="absolute top-1/2 left-2.5 -translate-y-1/2 text-mute" />
          <input className="field pl-8" placeholder="Buscar por título, entidad, contacto…" aria-label="Buscar oportunidades" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
      </header>
      <DndContext
        sensors={sensors}
        collisionDetection={(args) => {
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
            <div className="card w-68 rotate-2 cursor-grabbing bg-hover shadow-2xl">
              <CardBody o={dragged} files={files.get(dragged.id) ?? 0} />
            </div>
          )}
        </DragOverlay>
      </DndContext>
    </div>
  )
}
