import { Menu, Pencil, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Board } from './components/Board'
import { Chat } from './components/Chat'
import { Login } from './components/Login'
import { ProductionView } from './components/ProductionView'
import { readPasswordLink, SetPassword } from './components/SetPassword'
import { DocView } from './components/DocView'
import { Entities } from './components/Entities'
import { FileViewer } from './components/FileViewer'
import { Gallery } from './components/Gallery'
import { VersionPrompt } from './components/VersionPrompt'
import { OpportunityBoard } from './components/OpportunityBoard'
import { OpportunityView } from './components/OpportunityView'
import { NewDot, Sidebar } from './components/Sidebar'
import { Team } from './components/Team'
import { backend } from './lib/backend'
import type { Channel } from './lib/types'
import { canManageChannel, errMsg, slugChannel } from './lib/util'
import { useStore } from './store'

/** Nombre del canal en el encabezado: quien puede administrarlo lo cambia con un clic. */
function ChannelTitle({ channel }: { channel: Channel }) {
  const s = useStore()
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(channel.name)
  if (!canManageChannel(channel, s.me)) return <># {channel.name}</>
  if (!editing)
    return (
      <button
        className="group -mx-1.5 inline-flex max-w-full items-center gap-2 rounded-lg px-1.5 text-left hover:bg-hover"
        title="Cambiar el nombre del canal"
        onClick={() => {
          setName(channel.name)
          setEditing(true)
        }}
      >
        <span className="truncate"># {channel.name}</span>
        <Pencil size={13} className="shrink-0 text-mute opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 [@media(hover:none)]:opacity-100" />
      </button>
    )
  const save = async () => {
    const slug = slugChannel(name)
    setEditing(false)
    if (!slug || slug === channel.name) return
    try {
      await backend.renameChannel(channel.id, slug)
      await s.refresh('channels')
    } catch (err) {
      s.setError(errMsg(err))
    }
  }
  return (
    <form
      className="flex items-center gap-1"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <span className="text-mute">#</span>
      <input
        autoFocus
        className="field max-w-64 font-semibold"
        aria-label="Nombre del canal"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onFocus={(e) => e.target.select()}
        onBlur={() => void save()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            setName(channel.name)
            setEditing(false)
          }
        }}
      />
    </form>
  )
}

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="flex h-full items-center justify-center p-6 text-center text-mute">{children}</div>
}

export default function App() {
  const s = useStore()
  // Link de invitación o recuperación abierto en el navegador.
  const [passwordLink, setPasswordLink] = useState(readPasswordLink)
  const [loginNotice, setLoginNotice] = useState('')
  // Menú lateral como cajón en pantallas angostas.
  const [nav, setNav] = useState(false)
  const navKey = s.view.type + ('id' in s.view ? s.view.id : '')
  useEffect(() => setNav(false), [navKey])
  // En el celular el menú está cerrado: el botón avisa si algún hilo o canal tiene mensajes nuevos.
  const openKey = s.view.type === 'channel' ? `c:${s.view.id}` : s.view.type === 'production' ? `p:${s.view.id}` : null
  const anyNew = [...s.productions.map((p) => `p:${p.id}`), ...s.channels.map((c) => `c:${c.id}`)].some((k) => k !== openKey && s.unread(k))
  useEffect(() => {
    const onHash = () => setPasswordLink(readPasswordLink())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  if (passwordLink) {
    return (
      <SetPassword
        {...passwordLink}
        onDone={(notice) => {
          history.replaceState(null, '', window.location.pathname)
          setLoginNotice(notice)
          setPasswordLink(null)
        }}
      />
    )
  }

  if (s.userId === undefined) return <Centered>Cargando…</Centered>
  if (s.userId === null) return <Login key={loginNotice} notice={loginNotice || undefined} />
  if (!s.loaded) return <Centered>Cargando…</Centered>

  if (!s.me?.active) {
    return (
      <Centered>
        <div className="max-w-sm space-y-3">
          <h1 className="text-lg font-semibold text-ink">Cuenta desactivada</h1>
          <p>Un administrador desactivó tu cuenta. Pídele que la reactive para volver a entrar al panel.</p>
          <button className="btn" onClick={() => void backend.signOut()}>
            Cerrar sesión
          </button>
        </div>
      </Centered>
    )
  }

  const { view } = s
  const admin = s.me.role === 'admin'
  const opportunity = view.type === 'opportunity' ? s.opportunities.find((o) => o.id === view.id) : undefined
  const channel = view.type === 'channel' ? s.channels.find((c) => c.id === view.id) : undefined
  const production = view.type === 'production' ? s.productions.find((p) => p.id === view.id) : undefined
  const doc = view.type === 'doc' ? s.docs.find((d) => d.id === view.id) : undefined

  return (
    <div className="flex h-dvh md:gap-2 md:p-2">
      {nav && <div className="fixed inset-0 z-30 bg-black/60 backdrop-blur-sm md:hidden" onClick={() => setNav(false)} />}
      <Sidebar open={nav} onClose={() => setNav(false)} />
      <FileViewer />
      <VersionPrompt />
      <main className="surface flex min-w-0 flex-1 flex-col overflow-hidden max-md:rounded-none">
        <div className="flex items-center gap-2 border-b border-line px-2 py-1.5 md:hidden">
          <button className="icon-btn relative" aria-label={anyNew ? 'Abrir menú (hay mensajes nuevos)' : 'Abrir menú'} aria-expanded={nav} onClick={() => setNav(true)}>
            <Menu size={18} />
            {anyNew && <NewDot className="absolute top-1 right-1" />}
          </button>
          <span className="grid size-5 place-items-center rounded-md bg-accent text-[11px] font-bold text-accent-ink">K</span>
          <span className="font-semibold tracking-tight">Producciones IA</span>
        </div>
        {backend.demo && (
          <div className="border-b border-line bg-raise px-4 py-1.5 text-xs text-mute">
            Modo demo: los datos viven solo en este navegador y los archivos se pierden al recargar.
          </div>
        )}
        {s.error && (
          <div role="alert" className="flex items-center gap-2 border-b border-danger/40 bg-danger/10 px-4 py-1.5 text-danger">
            <span className="flex-1">{s.error}</span>
            <button className="icon-btn" aria-label="Cerrar aviso" onClick={() => s.setError(null)}>
              <X size={15} />
            </button>
          </div>
        )}
        <div className="min-h-0 flex-1">
          {view.type === 'board' && <Board />}
          {view.type === 'gallery' && <Gallery />}
          {view.type === 'team' && <Team />}
          {admin && view.type === 'opportunities' && <OpportunityBoard />}
          {admin && view.type === 'entities' && <Entities />}
          {admin &&
            view.type === 'opportunity' &&
            (opportunity ? (
              <OpportunityView key={opportunity.id} opportunity={opportunity} />
            ) : (
              <Centered>Esa oportunidad fue eliminada.</Centered>
            ))}
          {view.type === 'doc' &&
            (doc ? <DocView key={doc.id} doc={doc} startEditing={!doc.body.trim()} /> : <Centered>Ese documento ya no existe.</Centered>)}
          {view.type === 'channel' &&
            (channel ? (
              <Chat key={channel.id} conv={{ channel_id: channel.id }} title={<ChannelTitle channel={channel} />} />
            ) : (
              <Centered>Ese canal ya no existe.</Centered>
            ))}
          {view.type === 'production' &&
            (production ? (
              <ProductionView key={production.id} production={production} />
            ) : (
              <Centered>Esa producción fue eliminada o ya no participas en ella.</Centered>
            ))}
        </div>
      </main>
    </div>
  )
}
