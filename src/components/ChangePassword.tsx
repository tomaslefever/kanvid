import { X } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { backend } from '../lib/backend'
import { errMsg } from '../lib/util'
import { Field } from './Login'

export function ChangePassword({ onClose }: { onClose(): void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [repeat, setRepeat] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  useEffect(() => ref.current?.showModal(), [])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (next !== repeat) {
      setError('Las dos claves nuevas no coinciden')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await backend.changePassword(current, next)
      setDone(true)
    } catch (err) {
      setError(errMsg(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <dialog ref={ref} onClose={onClose} className="m-auto w-full max-w-sm rounded-xl border border-line bg-panel p-0 text-ink backdrop:bg-black/60">
      <form onSubmit={submit} className="space-y-4 p-6">
        <div className="flex items-center">
          <h2 className="text-lg font-semibold">Cambiar clave</h2>
          <button type="button" className="icon-btn ml-auto" aria-label="Cerrar" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        {done ? (
          <>
            <p role="status">Clave cambiada. Las sesiones abiertas en otros dispositivos se cerraron.</p>
            <button type="button" className="btn-primary w-full" onClick={onClose}>
              Listo
            </button>
          </>
        ) : (
          <>
            <Field label="Clave actual" type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" autoFocus />
            <Field label="Clave nueva (mínimo 8 caracteres)" type="password" minLength={8} value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" />
            <Field label="Repite la clave nueva" type="password" minLength={8} value={repeat} onChange={(e) => setRepeat(e.target.value)} autoComplete="new-password" />
            {error && <p role="alert" className="text-danger">{error}</p>}
            <button className="btn-primary w-full" disabled={busy}>
              {busy ? 'Guardando…' : 'Cambiar clave'}
            </button>
          </>
        )}
      </form>
    </dialog>
  )
}
