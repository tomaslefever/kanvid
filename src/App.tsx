import { Menu, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Board } from './components/Board'
import { Chat } from './components/Chat'
import { Login } from './components/Login'
import { ProductionView } from './components/ProductionView'
import { readPasswordLink, SetPassword } from './components/SetPassword'
import { Entities } from './components/Entities'
import { FileViewer } from './components/FileViewer'
import { OpportunityBoard } from './components/OpportunityBoard'
import { OpportunityView } from './components/OpportunityView'
import { Sidebar } from './components/Sidebar'
import { Team } from './components/Team'
import { backend } from './lib/backend'
import { useStore } from './store'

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

  return (
    <div className="flex h-dvh md:gap-2 md:p-2">
      {nav && <div className="fixed inset-0 z-30 bg-black/60 backdrop-blur-sm md:hidden" onClick={() => setNav(false)} />}
      <Sidebar open={nav} onClose={() => setNav(false)} />
      <FileViewer />
      <main className="surface flex min-w-0 flex-1 flex-col overflow-hidden max-md:rounded-none">
        <div className="flex items-center gap-2 border-b border-line px-2 py-1.5 md:hidden">
          <button className="icon-btn" aria-label="Abrir menú" aria-expanded={nav} onClick={() => setNav(true)}>
            <Menu size={18} />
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
          {view.type === 'channel' &&
            (channel ? (
              <Chat key={channel.id} conv={{ channel_id: channel.id }} title={`# ${channel.name}`} />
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
