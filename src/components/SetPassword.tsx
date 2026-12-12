import { useState, type FormEvent } from 'react'
import { backend } from '../lib/backend'
import { errMsg } from '../lib/util'
import { AuthCard, Field } from './Login'

/** Link de invitación o de recuperación: /#/clave?token=…[&invitacion=1] */
export function readPasswordLink(): { token: string; invite: boolean } | null {
  const [route, query] = window.location.hash.split('?')
  if (route !== '#/clave') return null
  const params = new URLSearchParams(query)
  const token = params.get('token')
  return token ? { token, invite: params.get('invitacion') === '1' } : null
}

export function SetPassword({ token, invite, onDone }: { token: string; invite: boolean; onDone(notice: string): void }) {
  const [password, setPassword] = useState('')
  const [repeat, setRepeat] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (password !== repeat) {
      setError('Las dos claves no coinciden')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await backend.resetPassword(token, password)
      // Si en este navegador había otra sesión abierta, se cierra para entrar con la cuenta correcta.
      await backend.signOut().catch(() => {})
      onDone('Clave guardada. Ya puedes ingresar con tu correo y tu clave nueva.')
    } catch (err) {
      setError(errMsg(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthCard
      title={invite ? 'Bienvenido al panel' : 'Crea una clave nueva'}
      subtitle={invite ? 'Define tu clave para activar tu cuenta.' : 'Escribe la clave que vas a usar desde ahora.'}
      onSubmit={submit}
    >
      <Field label="Clave nueva (mínimo 8 caracteres)" type="password" minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" autoFocus />
      <Field label="Repite la clave" type="password" minLength={8} value={repeat} onChange={(e) => setRepeat(e.target.value)} autoComplete="new-password" />
      {error && <p role="alert" className="text-danger">{error}</p>}
      <button className="btn-primary w-full" disabled={busy}>
        {busy ? 'Guardando…' : 'Guardar clave'}
      </button>
      <button type="button" className="w-full text-center text-mute hover:text-ink" onClick={() => onDone('')}>
        Ir a ingresar
      </button>
    </AuthCard>
  )
}
