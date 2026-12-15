import { ArrowLeft, Calendar, CircleDot, Globe, Lock, PanelRight, Sparkles, Tags, Trash2, User, Users, type LucideIcon } from 'lucide-react'
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { backend } from '../lib/backend'
import type { Production, ProductionPatch, Status } from '../lib/types'
import { errMsg, isWide, SHOW_THREAD, STATUSES } from '../lib/util'
import { useStore } from '../store'
import { Attachments } from './Attachments'
import { Chat } from './Chat'
import { EntityPicker } from './EntityPicker'
import { Picker } from './Picker'
import { Validator } from './Validator'

export function Row({ icon: Icon, label, children }: { icon: LucideIcon; label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[7.5rem_1fr] items-center gap-1">
      <span className="flex items-center gap-2 text-mute">
        <Icon size={14} /> {label}
      </span>
      {children}
    </div>
  )
}

export function ProductionView({ production: p }: { production: Production }) {
  const s = useStore()
  // Con poco ancho el panel cubre el hilo: parte cerrado y se cierra al saltar a un mensaje.
  const [panel, setPanel] = useState(isWide)
  const [tab, setTab] = useState<'thread' | 'lines'>('thread')
  const lineCount = s.lines.filter((l) => l.production_id === p.id && !l.discarded).length
  useEffect(() => {
    const show = () => {
      setTab('thread')
      if (!isWide()) setPanel(false)
    }
    window.addEventListener(SHOW_THREAD, show)
    return () => window.removeEventListener(SHOW_THREAD, show)
  }, [])

  async function save(patch: ProductionPatch) {
    try {
      await backend.updateProduction(p.id, patch)
      await s.refresh('productions')
    } catch (e) {
      s.setError(errMsg(e))
    }
  }

  /** Guarda un campo de texto al salir de él, solo si cambió. */
  const textField = (key: 'title' | 'client' | 'tools' | 'description') => ({
    defaultValue: p[key] ?? '',
    onBlur: (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const v = e.target.value.trim()
      if (key === 'title' && !v) {
        e.target.value = p.title
        return
      }
      if (v !== (p[key] ?? '')) void save({ [key]: v || null })
    },
  })

  async function remove() {
    if (!confirm(`¿Eliminar "${p.title}" con su hilo y sus archivos? No se puede deshacer.`)) return
    try {
      await backend.deleteProduction(p.id)
      s.setView({ type: s.origin })
      await Promise.all([s.refresh('productions'), s.refresh('attachments')])
    } catch (e) {
      s.setError(errMsg(e))
    }
  }

  const active = s.profiles.filter((x) => x.active)
  const admin = s.me?.role === 'admin'
  // Quién ve la producción lo decide un admin: el resto ve los participantes sin poder cambiarlos.
  const canShare = admin
  const status = STATUSES.find((st) => st.id === p.status)
  const back = s.origin === 'gallery' ? 'Volver a la galería' : 'Volver al tablero'

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex items-center gap-1 border-b border-line px-2 py-2 sm:gap-2 sm:px-3 sm:py-2.5">
        <button className="icon-btn" aria-label={back} title={back} onClick={() => s.setView({ type: s.origin })}>
          <ArrowLeft size={17} />
        </button>
        <input
          key={`t-${p.title}`}
          className="field-ghost min-w-0 flex-1 text-lg! font-semibold tracking-tight"
          aria-label="Título"
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          {...textField('title')}
        />
        <span className="badge max-sm:hidden" style={{ '--c': status?.color } as CSSProperties}>
          {status?.label}
        </span>
        <button
          className={`icon-btn ${panel ? 'bg-hover text-ink' : ''}`}
          aria-label="Detalle y adjuntos"
          title="Detalle y adjuntos"
          aria-pressed={panel}
          onClick={() => setPanel((v) => !v)}
        >
          <PanelRight size={17} />
        </button>
        <button className="icon-btn hover:text-danger!" aria-label="Eliminar producción" title="Eliminar producción" onClick={() => void remove()}>
          <Trash2 size={16} />
        </button>
      </header>

      <div className="relative flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          <div role="tablist" aria-label="Secciones de la producción" className="flex gap-1 border-b border-line px-2 py-1.5 sm:px-3">
            {(
              [
                ['thread', 'Hilo'],
                ['lines', 'Piezas'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                role="tab"
                aria-selected={tab === id}
                className={`rounded-lg px-3 py-1.5 font-medium transition-colors ${tab === id ? 'bg-hover text-ink' : 'text-mute hover:text-ink'}`}
                onClick={() => setTab(id)}
              >
                {label}
                {id === 'lines' && lineCount > 0 && <span className="ml-1.5 text-xs tabular-nums opacity-70">{lineCount}</span>}
              </button>
            ))}
          </div>
          <div className="min-h-0 flex-1">
            {tab === 'thread' ? <Chat conv={{ production_id: p.id }} compact /> : <Validator production={p} />}
          </div>
        </div>

        {panel && (
          <aside aria-label="Detalle de la producción" className="w-[23rem] shrink-0 space-y-6 overflow-y-auto border-l border-line bg-panel p-4 max-lg:absolute max-lg:inset-0 max-lg:z-10 max-lg:w-full max-lg:border-l-0">
            <section>
              <h2 className="mb-2 px-1 font-semibold">Detalle</h2>
              <div className="space-y-0.5 px-1">
                <Row icon={CircleDot} label="Estado">
                  <select className="field-ghost" aria-label="Estado" value={p.status} onChange={(e) => void save({ status: e.target.value as Status })}>
                    {STATUSES.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.label}
                      </option>
                    ))}
                  </select>
                </Row>
                <Row icon={User} label="Responsable">
                  <select className="field-ghost" aria-label="Responsable" value={p.assignee_id ?? ''} onChange={(e) => void save({ assignee_id: e.target.value || null })}>
                    <option value="">Sin asignar</option>
                    {active.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.full_name}
                      </option>
                    ))}
                  </select>
                </Row>
                <Row icon={Tags} label="Entidades">
                  <EntityPicker selected={p.entity_ids} onChange={(ids) => void save({ entity_ids: ids })} />
                </Row>
                <Row icon={Calendar} label="Entrega">
                  <input className="field-ghost" aria-label="Entrega" type="date" value={p.due_date ?? ''} onChange={(e) => void save({ due_date: e.target.value || null })} />
                </Row>
                <Row icon={Sparkles} label="Herramientas">
                  <input key={`m-${p.tools}`} className="field-ghost" aria-label="Herramientas" placeholder="Seedance, Topaz…" {...textField('tools')} />
                </Row>
              </div>
              <div className="mt-3 rounded-xl bg-bg/60 p-2">
                <Row icon={Users} label="Participantes">
                  <Picker
                    label="Participantes"
                    placeholder={p.open ? 'Todo el equipo' : 'Nadie más'}
                    options={active.map((u) => ({ id: u.id, label: u.full_name }))}
                    selected={p.member_ids}
                    disabled={!canShare}
                    onChange={(ids) => void save({ member_ids: ids })}
                  />
                </Row>
                <p className="mt-1 flex items-start gap-1.5 px-1 text-xs text-mute">
                  {p.open ? <Globe size={12} className="mt-0.5 shrink-0" /> : <Lock size={12} className="mt-0.5 shrink-0" />}
                  {p.open
                    ? 'La ve todo el equipo.'
                    : 'La ven quien la creó, su responsable, los participantes y los administradores.'}
                </p>
                {admin && (
                  <label className="mt-1.5 flex items-center gap-2 px-1 text-xs">
                    <input type="checkbox" checked={p.open} onChange={(e) => void save({ open: e.target.checked })} />
                    Visible para todo el equipo
                  </label>
                )}
              </div>
              <label className="mt-3 block px-1">
                <span className="label">Descripción</span>
                <textarea key={`d-${p.description}`} className="field min-h-24 [field-sizing:content]" placeholder="Brief, formato, duración, notas…" {...textField('description')} />
              </label>
            </section>

            <Attachments owner={{ production_id: p.id }} />
          </aside>
        )}
      </div>
    </div>
  )
}
