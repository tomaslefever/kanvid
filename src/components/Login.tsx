import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { backend } from '../lib/backend'
import { errMsg } from '../lib/util'

export function AuthCard({ title, subtitle, children, onSubmit }: { title: string; subtitle: string; children: ReactNode; onSubmit(e: FormEvent): void }) {
  return (
    <div className="flex h-full items-center justify-center p-6">
      <form onSubmit={onSubmit} className="w-full max-w-sm space-y-4 rounded-xl border border-line bg-panel p-6">
        <div>
          <h1 className="text-lg font-semibold">{title}</h1>
          <p className="text-mute">{subtitle}</p>
        </div>
        {children}
      </form>
    </div>
  )
}

export function Field({ label, ...props }: { label: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      <input className="field" required {...props} />
    </label>
  )
}

type Mode = 'in' | 'forgot' | 'setup'

export function Login({ notice: initialNotice }: { notice?: string }) {
  const [mode, setMode] = useState<Mode>('in')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(initialNotice ?? null)

  // Panel recién instalado: no hay cuentas, toca crear la del administrador.
  useEffect(() => {
    backend
      .needsSetup()
      .then((needed) => needed && setMode('setup'))
      .catch((e) => setError(errMsg(e)))
  }, [])

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      if (mode === 'in') await backend.signIn(email.trim(), password)
      else if (mode === 'setup') await backend.setupAdmin(email.trim(), password, name.trim())
      else {
        await backend.requestPasswordReset(email.trim())
        setNotice('Si ese correo tiene una cuenta, te enviamos un link para crear una clave nueva. Revisa también el spam.')
        setMode('in')
      }
    } catch (err) {
      setError(errMsg(err))
    } finally {
      setBusy(false)
    }
  }

  const copy = {
    in: { subtitle: 'Ingresa con tu cuenta del equipo.', action: 'Ingresar' },
    forgot: { subtitle: 'Escribe tu correo y te enviamos un link para crear una clave nueva.', action: 'Enviar link' },
    setup: { subtitle: 'Primer uso: crea la cuenta de administrador.', action: 'Crear cuenta de administrador' },
  }[mode]

  return (
    <AuthCard title="Panel de producciones" subtitle={copy.subtitle} onSubmit={submit}>
      {mode === 'setup' && <Field label="Nombre" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />}
      <Field label="Correo" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
      {mode !== 'forgot' && (
        <Field
          label="Clave"
          type="password"
          minLength={mode === 'setup' ? 8 : undefined}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete={mode === 'in' ? 'current-password' : 'new-password'}
        />
      )}
      {error && <p role="alert" className="text-danger">{error}</p>}
      {notice && <p role="status" className="text-ink">{notice}</p>}
      <button className="btn-primary w-full" disabled={busy}>
        {busy ? 'Un momento…' : copy.action}
      </button>
      {mode !== 'setup' && (
        <button
          type="button"
          className="w-full text-center text-mute hover:text-ink"
          onClick={() => {
            setMode(mode === 'in' ? 'forgot' : 'in')
            setError(null)
          }}
        >
          {mode === 'in' ? '¿Olvidaste tu clave?' : 'Volver a ingresar'}
        </button>
      )}
      {mode === 'in' && <p className="text-center text-xs text-mute">¿No tienes cuenta? Pídele una invitación a un administrador.</p>}
    </AuthCard>
  )
}
