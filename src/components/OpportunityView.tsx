import { ArrowLeft, ArrowRight, Calendar, CircleDot, Coins, Compass, Lock, PanelRight, Tags, Trash2, UserRound } from 'lucide-react'
import { useEffect, useState, type CSSProperties } from 'react'
import { backend } from '../lib/backend'
import type { Opportunity, OpportunityPatch, OppStatus } from '../lib/types'
import { errMsg, isWide, OPP_STATUSES, SHOW_THREAD } from '../lib/util'
import { useStore } from '../store'
import { Attachments } from './Attachments'
import { Chat } from './Chat'
import { EntityPicker } from './EntityPicker'
import { Picker } from './Picker'
import { Row } from './ProductionView'

const CURRENCIES = ['CLP', 'USD', 'EUR', 'CLF']

/** Paso de una oportunidad ganada a producción: elige quién la verá. */
function Convert({ o }: { o: Opportunity }) {
  const s = useStore()
  const [open, setOpen] = useState(false)
  const [members, setMembers] = useState<string[]>([])
  const [assignee, setAssignee] = useState('')
  const [busy, setBusy] = useState(false)
  const active = s.profiles.filter((x) => x.active)
  const linked = o.production_id ? s.productions.find((p) => p.id === o.production_id) : undefined

  if (linked) {
    return (
      <button className="btn w-full justify-between" onClick={() => s.setView({ type: 'production', id: linked.id })}>
        <span className="truncate">Producción: {linked.title}</span>
        <ArrowRight size={14} className="shrink-0" />
      </button>
    )
  }

  async function run() {
    setBusy(true)
    try {
      const p = await backend.convertOpportunity(o.id, { member_ids: members, assignee_id: assignee || null })
      await Promise.all([s.refresh('productions'), s.refresh('opportunities'), s.refresh('entities')])
      s.setView({ type: 'production', id: p.id })
    } catch (e) {
      s.setError(errMsg(e))
      setBusy(false)
    }
  }

  if (!open) {
    return (
      <button className="btn-primary w-full" onClick={() => setOpen(true)}>
        Convertir en producción <ArrowRight size={14} />
      </button>
    )
  }
  return (
    <div className="space-y-2 rounded-xl bg-bg/60 p-3">
      <p className="text-xs text-mute">
        Crea la tarjeta en Brief con el título, la descripción y las entidades. El monto, este hilo y sus adjuntos se quedan aquí: el equipo no
        los ve.
      </p>
      <div>
        <span className="label">Responsable</span>
        <select className="field" aria-label="Responsable de la producción" value={assignee} onChange={(e) => setAssignee(e.target.value)}>
          <option value="">Sin asignar</option>
          {active.map((u) => (
            <option key={u.id} value={u.id}>
              {u.full_name}
            </option>
          ))}
        </select>
      </div>
      <div>
        <span className="label">Participantes</span>
        <div className="rounded-[10px] border border-line bg-bg">
          <Picker label="Participantes de la producción" placeholder="Nadie más por ahora" options={active.map((u) => ({ id: u.id, label: u.full_name }))} selected={members} onChange={setMembers} />
        </div>
      </div>
      <div className="flex gap-2 pt-1">
        <button className="btn flex-1" onClick={() => setOpen(false)} disabled={busy}>
          Cancelar
        </button>
        <button className="btn-primary flex-1" onClick={() => void run()} disabled={busy}>
          {busy ? 'Creando…' : 'Crear producción'}
        </button>
      </div>
    </div>
  )
}

export function OpportunityView({ opportunity: o }: { opportunity: Opportunity }) {
  const s = useStore()
  // Con poco ancho el panel cubre el hilo: parte cerrado y se cierra al saltar a un mensaje.
  const [panel, setPanel] = useState(isWide)
  useEffect(() => {
    const show = () => !isWide() && setPanel(false)
    window.addEventListener(SHOW_THREAD, show)
    return () => window.removeEventListener(SHOW_THREAD, show)
  }, [])

  async function save(patch: OpportunityPatch) {
    try {
      await backend.updateOpportunity(o.id, patch)
      await s.refresh('opportunities')
    } catch (e) {
      s.setError(errMsg(e))
    }
  }

  const textField = (key: 'title' | 'contact' | 'source' | 'description') => ({
    defaultValue: o[key] ?? '',
    onBlur: (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const v = e.target.value.trim()
      if (key === 'title' && !v) {
        e.target.value = o.title
        return
      }
      if (v !== (o[key] ?? '')) void save({ [key]: v || null })
    },
  })

  async function remove() {
    if (!confirm(`¿Eliminar la oportunidad "${o.title}" con su hilo y sus adjuntos? No se puede deshacer.`)) return
    try {
      await backend.deleteOpportunity(o.id)
      s.setView({ type: 'opportunities' })
      await Promise.all([s.refresh('opportunities'), s.refresh('attachments')])
    } catch (e) {
      s.setError(errMsg(e))
    }
  }

  const status = OPP_STATUSES.find((st) => st.id === o.status)

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex items-center gap-1 border-b border-line px-2 py-2 sm:gap-2 sm:px-3 sm:py-2.5">
        <button className="icon-btn" aria-label="Volver a oportunidades" title="Volver a oportunidades" onClick={() => s.setView({ type: 'opportunities' })}>
          <ArrowLeft size={17} />
        </button>
        <input
          key={`t-${o.title}`}
          className="field-ghost min-w-0 flex-1 text-lg! font-semibold tracking-tight"
          aria-label="Título"
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          {...textField('title')}
        />
        <span className="inline-flex items-center gap-1.5 rounded-full bg-hover px-2.5 py-0.5 text-xs whitespace-nowrap text-mute max-md:hidden" title="Solo la ven los administradores">
          <Lock size={11} /> Comercial
        </span>
        <span className="badge max-sm:hidden" style={{ '--c': status?.color } as CSSProperties}>
          {status?.label}
        </span>
        <button className={`icon-btn ${panel ? 'bg-hover text-ink' : ''}`} aria-label="Detalle y adjuntos" title="Detalle y adjuntos" aria-pressed={panel} onClick={() => setPanel((v) => !v)}>
          <PanelRight size={17} />
        </button>
        <button className="icon-btn hover:text-danger!" aria-label="Eliminar oportunidad" title="Eliminar oportunidad" onClick={() => void remove()}>
          <Trash2 size={16} />
        </button>
      </header>

      <div className="relative flex min-h-0 flex-1">
        <div className="min-w-0 flex-1">
          <Chat conv={{ opportunity_id: o.id }} title="Hilo comercial" compact />
        </div>

        {panel && (
          <aside aria-label="Detalle de la oportunidad" className="w-[23rem] shrink-0 space-y-6 overflow-y-auto border-l border-line bg-panel p-4 max-lg:absolute max-lg:inset-0 max-lg:z-10 max-lg:w-full max-lg:border-l-0">
            <section>
              <h2 className="mb-2 px-1 font-semibold">Detalle</h2>
              <div className="space-y-0.5 px-1">
                <Row icon={CircleDot} label="Estado">
                  <select className="field-ghost" aria-label="Estado" value={o.status} onChange={(e) => void save({ status: e.target.value as OppStatus })}>
                    {OPP_STATUSES.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.label}
                      </option>
                    ))}
                  </select>
                </Row>
                <Row icon={Coins} label="Monto">
                  <div className="flex gap-1">
                    <input
                      key={`a-${o.amount}`}
                      className="field-ghost min-w-0 flex-1 tabular-nums"
                      aria-label="Monto"
                      inputMode="decimal"
                      placeholder="Sin monto"
                      defaultValue={o.amount ?? ''}
                      onBlur={(e) => {
                        const raw = e.target.value.replace(/[^\d.,]/g, '').replace(/\./g, '').replace(',', '.')
                        const n = raw === '' ? null : Number(raw)
                        if (n != null && !Number.isFinite(n)) {
                          e.target.value = String(o.amount ?? '')
                          return
                        }
                        if (n !== o.amount) void save({ amount: n })
                      }}
                    />
                    <select className="field-ghost w-20 shrink-0" aria-label="Moneda" value={o.currency} onChange={(e) => void save({ currency: e.target.value })}>
                      {[...new Set([...CURRENCIES, o.currency])].map((cur) => (
                        <option key={cur} value={cur}>
                          {cur === 'CLF' ? 'UF' : cur}
                        </option>
                      ))}
                    </select>
                  </div>
                </Row>
                <Row icon={Tags} label="Entidades">
                  <EntityPicker selected={o.entity_ids} onChange={(ids) => void save({ entity_ids: ids })} />
                </Row>
                <Row icon={UserRound} label="Contacto">
                  <input key={`c-${o.contact}`} className="field-ghost" aria-label="Contacto" placeholder="Quién lo pide" {...textField('contact')} />
                </Row>
                <Row icon={Compass} label="Origen">
                  <input key={`s-${o.source}`} className="field-ghost" aria-label="Origen" placeholder="Referido, web, licitación…" {...textField('source')} />
                </Row>
                <Row icon={Calendar} label="Cierre">
                  <input className="field-ghost" aria-label="Fecha estimada de cierre" type="date" value={o.due_date ?? ''} onChange={(e) => void save({ due_date: e.target.value || null })} />
                </Row>
              </div>
              <label className="mt-3 block px-1">
                <span className="label">Descripción</span>
                <textarea key={`d-${o.description}`} className="field min-h-24 [field-sizing:content]" placeholder="Qué piden, alcance, condiciones…" {...textField('description')} />
              </label>
              <div className="mt-3 px-1">
                <Convert o={o} />
              </div>
            </section>

            <Attachments owner={{ opportunity_id: o.id }} />
          </aside>
        )}
      </div>
    </div>
  )
}
