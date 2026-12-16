import { BookOpen, Check, Handshake, Hash, Images, KeyRound, LayoutGrid, LogOut, Pencil, Plug, Plus, Tags, Trash2, Users, X } from 'lucide-react'
import { useState, type FormEvent, type ReactNode } from 'react'
import { backend } from '../lib/backend'
import type { Channel } from '../lib/types'
import { canManageChannel, errMsg, slugChannel, statusMeta } from '../lib/util'
import { useStore } from '../store'
import { Avatar } from './Avatar'
import { ApiKeys } from './ApiKeys'
import { ChangePassword } from './ChangePassword'

function Item({ active, onClick, children, fresh = false }: { active: boolean; onClick(): void; children: ReactNode; fresh?: boolean }) {
  return (
    <button
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left max-md:py-2.5 transition-colors ${
        active ? 'bg-hover text-ink shadow-[inset_0_1px_0_rgb(255_255_255/0.05)]' : fresh ? 'font-semibold text-ink hover:bg-hover' : 'text-mute hover:bg-hover hover:text-ink'
      }`}
    >
      {children}
      {fresh && <NewDot />}
    </button>
  )
}

/** Punto que late al final de la fila: hay mensajes nuevos en ese hilo o canal. */
export function NewDot({ className = 'ml-auto' }: { className?: string }) {
  return (
    <span className={`relative grid size-2 shrink-0 place-items-center ${className}`} title="Mensajes nuevos">
      <span className="absolute inline-flex size-full rounded-full bg-link opacity-75 motion-safe:animate-ping" />
      <span className="relative size-2 rounded-full bg-link" />
      <span className="sr-only">Mensajes nuevos</span>
    </span>
  )
}

/** Canal del menú: al pasar el cursor ofrece renombrarlo o borrarlo, con confirmación en la misma fila. */
function ChannelItem({ channel, active, onOpen }: { channel: Channel; active: boolean; onOpen(): void }) {
  const s = useStore()
  const [mode, setMode] = useState<'idle' | 'rename' | 'delete'>('idle')
  const [name, setName] = useState(channel.name)
  const [busy, setBusy] = useState(false)
  const can = canManageChannel(channel, s.me)

  async function act(fn: () => Promise<void>) {
    setBusy(true)
    try {
      await fn()
      await s.refresh('channels')
      setMode('idle')
    } catch (err) {
      s.setError(errMsg(err))
    } finally {
      setBusy(false)
    }
  }

  if (mode === 'rename')
    return (
      <form
        className="flex items-center gap-1 px-1 py-0.5"
        onSubmit={(e) => {
          e.preventDefault()
          const slug = slugChannel(name)
          if (!slug || slug === channel.name) return setMode('idle')
          void act(() => backend.renameChannel(channel.id, slug))
        }}
      >
        <input
          autoFocus
          className="field"
          aria-label={`Nuevo nombre para #${channel.name}`}
          value={name}
          disabled={busy}
          onChange={(e) => setName(e.target.value)}
          onFocus={(e) => e.target.select()}
          onKeyDown={(e) => e.key === 'Escape' && setMode('idle')}
        />
        <button className="icon-btn shrink-0" aria-label="Guardar nombre" disabled={busy}>
          <Check size={14} />
        </button>
        <button type="button" className="icon-btn shrink-0" aria-label="Cancelar" onClick={() => setMode('idle')}>
          <X size={14} />
        </button>
      </form>
    )

  if (mode === 'delete')
    return (
      <div role="alertdialog" aria-label={`Borrar #${channel.name}`} className="my-0.5 space-y-1.5 rounded-lg bg-danger/10 px-2.5 py-2">
        <p className="text-xs leading-snug">
          ¿Borrar <strong>#{channel.name}</strong>? Se van sus mensajes y archivos. No se puede deshacer.
        </p>
        <div className="flex gap-1.5">
          <button autoFocus className="btn h-7! px-2! text-xs text-danger" disabled={busy} onClick={() => void act(() => backend.deleteChannel(channel.id))}>
            <Trash2 size={12} /> Borrar
          </button>
          <button className="btn h-7! px-2! text-xs" onClick={() => setMode('idle')}>
            Cancelar
          </button>
        </div>
      </div>
    )

  return (
    <div className="group relative">
      <Item active={active} onClick={onOpen} fresh={!active && s.unread(`c:${channel.id}`)}>
        <Hash size={15} className="shrink-0" />
        <span className={`truncate ${can ? 'group-hover:pr-12 group-focus-within:pr-12' : ''}`}>{channel.name}</span>
      </Item>
      {can && (
        <span className="absolute inset-y-0 right-1 flex items-center opacity-0 group-hover:opacity-100 group-focus-within:opacity-100">
          <button
            className="icon-btn size-6!"
            aria-label={`Renombrar #${channel.name}`}
            title="Renombrar"
            onClick={() => {
              setName(channel.name)
              setMode('rename')
            }}
          >
            <Pencil size={12} />
          </button>
          <button className="icon-btn size-6!" aria-label={`Borrar #${channel.name}`} title="Borrar canal" onClick={() => setMode('delete')}>
            <Trash2 size={12} />
          </button>
        </span>
      )}
    </div>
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

  const admin = s.me?.role === 'admin'
  const [addingDoc, setAddingDoc] = useState(false)
  const [docTitle, setDocTitle] = useState('')

  async function addDoc(e: FormEvent) {
    e.preventDefault()
    const title = docTitle.trim()
    const base = slugChannel(title) || 'documento'
    if (!title) return
    // Identificador único a partir del título: «metodo», «metodo-2»…
    const taken = new Set(s.docs.map((d) => d.slug))
    let slug = base
    for (let i = 2; taken.has(slug); i++) slug = `${base}-${i}`
    try {
      const d = await backend.createDoc({ slug, title })
      await s.refresh('docs')
      s.setView({ type: 'doc', id: d.id })
      setDocTitle('')
      setAddingDoc(false)
    } catch (err) {
      s.setError(errMsg(err))
    }
  }

  // Hilos por actividad: el del último mensaje arriba; los que no tienen mensajes, por fecha de creación.
  const touched = (p: { id: string; created_at: string }) => s.lastMessageAt(`p:${p.id}`) ?? p.created_at
  const productions = [...s.productions].sort((a, b) => touched(b).localeCompare(touched(a)))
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
          <Item active={view.type === 'gallery'} onClick={() => s.setView({ type: 'gallery' })}>
            <Images size={16} /> Galería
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
            <span className="text-xs font-medium text-mute">Documentación</span>
            {admin && (
              <button className="icon-btn size-6!" aria-label="Nuevo documento" title="Nuevo documento" onClick={() => setAddingDoc((v) => !v)}>
                <Plus size={14} />
              </button>
            )}
          </div>
          {s.docs.length === 0 && !addingDoc && (
            <p className="px-2 text-mute">{admin ? 'Aún no hay documentos: crea el primero con +.' : 'Aún no hay documentos.'}</p>
          )}
          {s.docs.map((d) => (
            <Item key={d.id} active={view.type === 'doc' && view.id === d.id} onClick={() => s.setView({ type: 'doc', id: d.id })}>
              <BookOpen size={15} className="shrink-0" />
              <span className="truncate">{d.title}</span>
            </Item>
          ))}
          {addingDoc && (
            <form onSubmit={addDoc} className="px-1 pt-1">
              <input
                autoFocus
                className="field"
                placeholder="Título del documento"
                aria-label="Título del documento"
                value={docTitle}
                onChange={(e) => setDocTitle(e.target.value)}
                onKeyDown={(e) => e.key === 'Escape' && setAddingDoc(false)}
              />
            </form>
          )}
        </div>

        <div>
          <div className="flex items-center justify-between px-2 pb-1">
            <span className="text-xs font-medium text-mute">Canales</span>
            <button className="icon-btn size-6!" aria-label="Crear canal" onClick={() => setAdding((v) => !v)}>
              <Plus size={14} />
            </button>
          </div>
          {s.channels.map((c) => (
            <ChannelItem key={c.id} channel={c} active={view.type === 'channel' && view.id === c.id} onOpen={() => s.setView({ type: 'channel', id: c.id })} />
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
              fresh={!(view.type === 'production' && view.id === p.id) && s.unread(`p:${p.id}`)}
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
