import { Check, Copy, Trash2, X } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { backend } from '../lib/backend'
import type { ApiKey } from '../lib/types'
import { errMsg } from '../lib/util'

const day = (iso: string) => new Date(iso).toLocaleDateString('es-CL', { day: 'numeric', month: 'short', year: 'numeric' })

export function ApiKeys({ onClose }: { onClose(): void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [keys, setKeys] = useState<ApiKey[] | null>(null)
  const [name, setName] = useState('')
  const [created, setCreated] = useState<ApiKey | null>(null)
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = () =>
    backend
      .listApiKeys()
      .then(setKeys)
      .catch((e) => setError(errMsg(e)))

  useEffect(() => {
    ref.current?.showModal()
    void load()
  }, [])

  async function create(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    setBusy(true)
    setError(null)
    try {
      setCreated(await backend.createApiKey(name.trim()))
      setCopied(false)
      setName('')
      await load()
    } catch (err) {
      setError(errMsg(err))
    } finally {
      setBusy(false)
    }
  }

  async function revoke(k: ApiKey) {
    if (!confirm(`¿Revocar la clave «${k.name}»? Lo que la esté usando dejará de funcionar.`)) return
    try {
      await backend.revokeApiKey(k.id)
      if (created?.id === k.id) setCreated(null)
      await load()
    } catch (err) {
      setError(errMsg(err))
    }
  }

  async function copy() {
    if (!created?.key) return
    await navigator.clipboard.writeText(created.key)
    setCopied(true)
  }

  return (
    <dialog ref={ref} onClose={onClose} className="m-auto w-full max-w-lg rounded-xl border border-line bg-panel p-0 text-ink backdrop:bg-black/60">
      <div className="space-y-4 p-6">
        <div className="flex items-center">
          <h2 className="text-lg font-semibold">Claves de API</h2>
          <button type="button" className="icon-btn ml-auto" aria-label="Cerrar" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <p className="text-mute">
          Para conectar el panel con Claude, un agente o un script. Cada clave actúa con tu cuenta. Servidor MCP:{' '}
          <code className="font-mono text-ink">{location.origin}/mcp</code>. Referencia de la API:{' '}
          <a className="text-accent underline" href="/api/v1/openapi.json" target="_blank" rel="noreferrer">
            /api/v1/openapi.json
          </a>
          .
        </p>

        <form onSubmit={create} className="flex items-end gap-2">
          <label className="min-w-0 flex-1">
            <span className="label">Nombre de la clave nueva</span>
            <input className="field" placeholder="MCP de Claude" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <button className="btn-primary" disabled={busy || !name.trim()}>
            Crear clave
          </button>
        </form>

        {created?.key && (
          <div role="status" className="space-y-2 rounded-lg border border-line bg-raise p-3">
            <p>
              Clave <strong>{created.name}</strong> creada. Cópiala ahora: no se vuelve a mostrar.
            </p>
            <div className="flex gap-2">
              <input className="field font-mono text-xs" readOnly aria-label="Clave de API" value={created.key} onFocus={(e) => e.target.select()} />
              <button type="button" className="btn shrink-0" onClick={() => void copy()}>
                {copied ? <Check size={15} /> : <Copy size={15} />} {copied ? 'Copiada' : 'Copiar'}
              </button>
            </div>
          </div>
        )}

        {error && <p role="alert" className="text-danger">{error}</p>}

        {keys && keys.length === 0 && <p className="text-mute">Aún no tienes claves.</p>}
        {keys && keys.length > 0 && (
          <ul className="divide-y divide-line rounded-lg border border-line">
            {keys.map((k) => (
              <li key={k.id} className="flex items-center gap-3 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{k.name}</div>
                  <div className="text-xs text-mute">
                    <span className="font-mono">{k.prefix}…</span> · creada el {day(k.created_at)} ·{' '}
                    {k.last_used_at ? `último uso el ${day(k.last_used_at)}` : 'sin usar'}
                  </div>
                </div>
                <button type="button" className="icon-btn" aria-label={`Revocar ${k.name}`} title="Revocar" onClick={() => void revoke(k)}>
                  <Trash2 size={15} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </dialog>
  )
}
