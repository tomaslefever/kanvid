import { useEffect, useRef, useState } from 'react'
import { backend } from '../lib/backend'
import { errMsg } from '../lib/util'
import { onVersionOffer, type VersionOffer } from '../lib/versionPrompt'
import { useStore } from '../store'

/** Como en Drive: al subir un archivo cuyo nombre coincide con una pieza, pregunta si es una versión nueva. */
export function VersionPrompt() {
  const s = useStore()
  const ref = useRef<HTMLDialogElement>(null)
  const [offers, setOffers] = useState<VersionOffer[]>([])
  // Por adjunto: id de la pieza elegida, o '' para dejarlo como adjunto aparte.
  const [choice, setChoice] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)

  useEffect(
    () =>
      onVersionOffer((list) => {
        setOffers(list)
        setChoice(Object.fromEntries(list.map((o) => [o.attachment.id, o.matches[0].piece.id])))
        ref.current?.showModal()
      }),
    [],
  )

  const close = () => ref.current?.close()
  const picked = offers.filter((o) => choice[o.attachment.id])

  async function save() {
    setBusy(true)
    try {
      for (const o of picked) await backend.addVersion(choice[o.attachment.id], { attachment_id: o.attachment.id, note: null })
      await s.refresh('lines')
    } catch (e) {
      s.setError(errMsg(e))
    }
    setBusy(false)
    close()
  }

  return (
    <dialog ref={ref} className="dialog max-w-lg" aria-label="¿Es una nueva versión?" onClose={() => setOffers([])}>
      <div className="space-y-3 p-4">
        <div>
          <h2 className="text-[15px] font-semibold">{offers.length === 1 ? '¿Es una nueva versión?' : '¿Son nuevas versiones?'}</h2>
          <p className="mt-0.5 text-xs text-mute">El nombre coincide con piezas de esta producción. Una versión nueva toma el número siguiente y vuelve la pieza a revisión interna.</p>
        </div>
        <ul className="space-y-2">
          {offers.map((o) => (
            <li key={o.attachment.id} className="rounded-xl border border-line p-2.5">
              <div className="truncate font-medium">{o.attachment.name}</div>
              <select
                className="field mt-1.5 py-1.5!"
                aria-label={`Qué hacer con ${o.attachment.name}`}
                value={choice[o.attachment.id] ?? ''}
                onChange={(e) => setChoice({ ...choice, [o.attachment.id]: e.target.value })}
              >
                {o.matches.map((m) => (
                  <option key={m.piece.id} value={m.piece.id}>
                    Nueva versión (v{(m.piece.versions.at(-1)?.number ?? 0) + 1}) de «{m.piece.name}» · {m.line.name}
                    {m.type === 'total' ? '' : ' · nombre parecido'}
                  </option>
                ))}
                <option value="">Mantener como adjunto aparte</option>
              </select>
            </li>
          ))}
        </ul>
        <div className="flex justify-end gap-2">
          <button className="btn" onClick={close}>
            Mantener aparte
          </button>
          <button className="btn-primary" disabled={busy || !picked.length} onClick={() => void save()}>
            {busy ? 'Guardando…' : picked.length > 1 ? `Guardar ${picked.length} versiones` : 'Guardar como versión'}
          </button>
        </div>
      </div>
    </dialog>
  )
}
