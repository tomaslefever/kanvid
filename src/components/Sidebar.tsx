import { Handshake, Hash, KeyRound, LayoutGrid, LogOut, Plug, Plus, Tags, Users, X } from 'lucide-react'
import { useState, type FormEvent, type ReactNode } from 'react'
import { backend } from '../lib/backend'
import { errMsg, slugChannel, STATUSES, statusMeta } from '../lib/util'
import { useStore } from '../store'
import { Avatar } from './Avatar'
import { ApiKeys } from './ApiKeys'
import { ChangePassword } from './ChangePassword'

function Item({ active, onClick, children }: { active: boolean; onClick(): void; children: ReactNode }) {
  return (
    <button
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left max-md:py-2.5 transition-colors ${
        active ? 'bg-hover text-ink shadow-[inset_0_1px_0_rgb(255_255_255/0.05)]' : 'text-mute hover:bg-hover hover:text-ink'
      }`}
    >
      {children}
    </button>
  )
}

export function Sidebar({ open, onClose }: { open: boolean; onClose(): void }) {
  const s = useStore()
  const { view } = s
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [changingPassword, setChangingPassword] = useState(false)
  const [showKeys, setShowKeys] = useState(false)
  const openOpps = s.opportunities.filter((o) => o.status !== 'ganada' && o.status !== 'perdida').length

  async function addChannel(e: FormEvent) {
    e.preventDefault()
    const slug = slugChannel(name)
    if (!slug) return
    try {
      const c = await backend.createChannel(slug)
      await s.refresh('channels')
      s.setView({ type: 'channel', id: c.id })
      setName('')
      setAdding(false)
    } catch (err) {
      s.setError(errMsg(err))
    }
  }

  const order = new Map(STATUSES.map((st, i) => [st.id, i]))
  const productions = [...s.productions].sort(
    (a, b) => order.get(a.status)! - order.get(b.status)! || a.position - b.position,
  )
  const pending = s.me?.role === 'admin' ? s.profiles.filter((p) => p.active && !p.joined).length : 0

  return (
    <nav
      aria-label="Menú principal"
      className={`surface flex w-60 shrink-0 flex-col max-md:fixed max-md:inset-y-0 max-md:left-0 max-md:z-40 max-md:w-72 max-md:max-w-[85vw] max-md:rounded-l-none max-md:transition-[translate,visibility] max-md:duration-200 ${
        open ? '' : 'max-md:invisible max-md:-translate-x-full'
      }`}
    >
      <div className="flex items-center gap-2.5 px-4 pt-4 pb-3.5 text-[15px] font-semibold tracking-tight">
        <span className="grid size-6 place-items-center rounded-lg bg-accent text-[13px] font-bold text-accent-ink">K</span>
        <span className="flex-1">Producciones IA</span>
        <button className="icon-btn md:hidden" aria-label="Cerrar menú" onClick={onClose}>
          <X size={17} />
        </button>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-2 pb-3">
        <div>
          <Item active={view.type === 'board'} onClick={() => s.setView({ type: 'board' })}>
            <LayoutGrid size={16} /> Tablero
          </Item>
          <Item active={view.type === 'team'} onClick={() => s.setView({ type: 'team' })}>
            <Users size={16} /> Equipo
            {pending > 0 && (
              <span className="ml-auto rounded-full bg-accent px-1.5 text-xs font-semibold text-accent-ink">{pending}</span>
            )}
          </Item>
        </div>

        {s.me?.role === 'admin' && (
          <div>
            <div className="px-2 pb-1 text-xs font-medium text-mute">Comercial</div>
            <Item active={view.type === 'opportunities' || view.type === 'opportunity'} onClick={() => s.setView({ type: 'opportunities' })}>
              <Handshake size={16} /> Oportunidades
              {openOpps > 0 && <span className="ml-auto text-xs text-mute tabular-nums">{openOpps}</span>}
            </Item>
            <Item active={view.type === 'entities'} onClick={() => s.setView({ type: 'entities' })}>
              <Tags size={16} /> Entidades
            </Item>
          </div>
        )}

        <div>
          <div className="flex items-center justify-between px-2 pb-1">
            <span className="text-xs font-medium text-mute">Canales</span>
            <button className="icon-btn size-6!" aria-label="Crear canal" onClick={() => setAdding((v) => !v)}>
              <Plus size={14} />
            </button>
          </div>
          {s.channels.map((c) => (
            <Item key={c.id} active={view.type === 'channel' && view.id === c.id} onClick={() => s.setView({ type: 'channel', id: c.id })}>
              <Hash size={15} className="shrink-0" />
              <span className="truncate">{c.name}</span>
            </Item>
          ))}
          {adding && (
            <form onSubmit={addChannel} className="px-1 pt-1">
              <input
                autoFocus
                className="field"
                placeholder="nombre-del-canal"
                aria-label="Nombre del canal"
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => e.key === 'Escape' && setAdding(false)}
              />
            </form>
          )}
        </div>

        <div>
          <div className="px-2 pb-1 text-xs font-medium text-mute">Hilos por producción</div>
          {productions.length === 0 && <p className="px-2 text-mute">Aún no hay producciones.</p>}
          {productions.map((p) => (
            <Item
              key={p.id}
              active={view.type === 'production' && view.id === p.id}
              onClick={() => s.setView({ type: 'production', id: p.id })}
            >
              <span
                className="size-2 shrink-0 rounded-full"
                style={{ background: statusMeta(p.status).color }}
                title={statusMeta(p.status).label}
              />
              <span className="truncate">{p.title}</span>
            </Item>
          ))}
        </div>
      </div>

      <div className="m-2 flex items-center gap-2 rounded-xl bg-raise px-2.5 py-2">
        <Avatar profile={s.me ?? undefined} size={28} />
        <span className="min-w-0 flex-1 truncate">{s.me?.full_name}</span>
        {!backend.demo && (
          <>
            <button className="icon-btn" aria-label="Claves de API" title="Claves de API" onClick={() => setShowKeys(true)}>
              <Plug size={15} />
            </button>
            <button className="icon-btn" aria-label="Cambiar clave" title="Cambiar clave" onClick={() => setChangingPassword(true)}>
              <KeyRound size={15} />
            </button>
            <button className="icon-btn" aria-label="Cerrar sesión" title="Cerrar sesión" onClick={() => void backend.signOut()}>
              <LogOut size={15} />
            </button>
          </>
        )}
      </div>
      {changingPassword && <ChangePassword onClose={() => setChangingPassword(false)} />}
      {showKeys && <ApiKeys onClose={() => setShowKeys(false)} />}
    </nav>
  )
}
