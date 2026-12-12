import { Check, Copy, Send, UserPlus } from 'lucide-react'
import { useState, type CSSProperties, type FormEvent } from 'react'
import { backend } from '../lib/backend'
import type { AccessLink, Profile } from '../lib/types'
import { errMsg } from '../lib/util'
import { useStore } from '../store'
import { Avatar } from './Avatar'

interface Result {
  who: string
  invite: boolean
  access: AccessLink
}

function AccessNotice({ result }: { result: Result }) {
  const [copied, setCopied] = useState(false)
  const { access, who, invite } = result

  if (access.emailed) {
    return (
      <p role="status" className="rounded-lg border border-line bg-raise px-4 py-3">
        Le enviamos a <b>{who}</b> un correo con el link para {invite ? 'definir su clave' : 'crear una clave nueva'}. Vence en 7 días.
      </p>
    )
  }
  return (
    <div role="status" className="space-y-2 rounded-lg border border-line bg-raise px-4 py-3">
      <p>
        {access.mailEnabled
          ? `No se pudo enviar el correo a ${who}.`
          : 'El servidor no tiene correo configurado, así que no se envió nada.'}{' '}
        Comparte tú este link con <b>{who}</b> (vence en 7 días y sirve una sola vez):
      </p>
      <div className="flex gap-2">
        <input className="field font-mono text-xs" readOnly value={access.link ?? ''} aria-label="Link de acceso" onFocus={(e) => e.target.select()} />
        <button
          className="btn shrink-0"
          onClick={() => {
            void navigator.clipboard.writeText(access.link ?? '').then(() => setCopied(true))
          }}
        >
          {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? 'Copiado' : 'Copiar'}
        </button>
      </div>
    </div>
  )
}

export function Team() {
  const s = useStore()
  const isAdmin = s.me?.role === 'admin'
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<Result | null>(null)

  async function run(fn: () => Promise<void>) {
    setBusy(true)
    s.setError(null)
    try {
      await fn()
      await s.refresh('profiles')
    } catch (e) {
      s.setError(errMsg(e))
    } finally {
      setBusy(false)
    }
  }

  function invite(e: FormEvent) {
    e.preventDefault()
    void run(async () => {
      const access = await backend.inviteMember(email.trim(), name.trim())
      setResult({ who: name.trim(), invite: true, access })
      setName('')
      setEmail('')
    })
  }

  const sendAccess = (p: Profile) =>
    run(async () => {
      if (p.joined && !confirm(`¿Enviar a ${p.full_name} un link para crear una clave nueva?`)) return
      setResult({ who: p.full_name, invite: !p.joined, access: await backend.sendMemberAccess(p.id) })
    })

  const people = [...s.profiles].sort((a, b) => Number(b.active) - Number(a.active) || a.full_name.localeCompare(b.full_name))

  return (
    <div className="h-full overflow-y-auto p-4 sm:p-6">
      <div className="mx-auto max-w-2xl space-y-4">
        <div>
          <h1 className="text-xl font-semibold">Equipo</h1>
          <p className="text-mute">Las cuentas se crean por invitación. Cada persona define su propia clave desde el link que recibe.</p>
        </div>

        {isAdmin && (
          <form onSubmit={invite} className="grid items-end gap-2 rounded-2xl sm:grid-cols-[1fr_1fr_auto] border border-line bg-raise/50 p-4">
            <label>
              <span className="label">Nombre</span>
              <input className="field" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <label>
              <span className="label">Correo</span>
              <input className="field" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <button className="btn-primary" disabled={busy}>
              <UserPlus size={15} /> Invitar
            </button>
          </form>
        )}

        {result && <AccessNotice key={result.access.link ?? result.who} result={result} />}

        <ul className="divide-y divide-line rounded-2xl border border-line bg-raise/50">
          {people.map((p) => (
            <li key={p.id} className={`flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 ${p.active ? '' : 'opacity-60'}`}>
              <Avatar profile={p} size={32} />
              <div className="min-w-40 flex-1">
                <div className="truncate font-medium">
                  {p.full_name} {p.role === 'admin' && <span className="text-xs font-normal text-mute">· admin</span>}
                </div>
                <div className="truncate text-mute">{p.email}</div>
              </div>
              {!p.active ? (
                <span className="badge">Desactivada</span>
              ) : (
                !p.joined && <span className="badge" style={{ '--c': '#fbbf24' } as CSSProperties}>Invitación pendiente</span>
              )}
              {isAdmin && p.id !== s.me?.id && (
                <>
                  {p.active && (
                    <button className="btn" disabled={busy} onClick={() => void sendAccess(p)} title={p.joined ? 'Enviar link para crear una clave nueva' : 'Reenviar la invitación'}>
                      <Send size={14} /> {p.joined ? 'Restablecer clave' : 'Reenviar'}
                    </button>
                  )}
                  <button className="btn" disabled={busy} onClick={() => void run(() => backend.setMemberActive(p.id, !p.active))}>
                    {p.active ? 'Desactivar' : 'Reactivar'}
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
