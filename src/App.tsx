import { X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Board } from './components/Board'
import { Chat } from './components/Chat'
import { Login } from './components/Login'
import { ProductionView } from './components/ProductionView'
import { readPasswordLink, SetPassword } from './components/SetPassword'
import { FileViewer } from './components/FileViewer'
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
  const channel = view.type === 'channel' ? s.channels.find((c) => c.id === view.id) : undefined
  const production = view.type === 'production' ? s.productions.find((p) => p.id === view.id) : undefined

  return (
    <div className="flex h-full gap-2 p-2">
      <Sidebar />
      <FileViewer />
      <main className="surface flex min-w-0 flex-1 flex-col overflow-hidden">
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
              <Centered>Esa producción fue eliminada.</Centered>
            ))}
        </div>
      </main>
    </div>
  )
}
