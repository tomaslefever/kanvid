import { Check, Copy, Share2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { errMsg } from '../lib/util'
import { useStore } from '../store'

/** Link para copiar, con su botón. Se usa donde ya hay un link para el cliente. */
export function CopyLink({ url, className = '' }: { url: string; className?: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className={`flex gap-2 ${className}`}>
      <input className="field py-1.5! font-mono text-xs" readOnly aria-label="Link para el cliente" value={url} onFocus={(e) => e.target.select()} />
      <button
        className="btn shrink-0"
        onClick={() => {
          void navigator.clipboard.writeText(url)
          setCopied(true)
        }}
      >
        {copied ? <Check size={13} /> : <Copy size={13} />} {copied ? 'Copiado' : 'Copiar'}
      </button>
    </div>
  )
}

/**
 * «Compartir»: pide el link para el cliente (el vigente o uno nuevo), lo copia y lo deja a la vista.
 * `icon` lo muestra solo como ícono, para listas.
 */
export function ShareButton({ share, icon = false, name, className = '' }: { share(): Promise<{ url: string }>; icon?: boolean; name?: string; className?: string }) {
  const s = useStore()
  const [url, setUrl] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const box = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    if (!url) return
    const away = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setUrl(null)
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      setUrl(null)
    }
    document.addEventListener('mousedown', away)
    document.addEventListener('keydown', esc, true)
    return () => {
      document.removeEventListener('mousedown', away)
      document.removeEventListener('keydown', esc, true)
    }
  }, [url])

  async function go() {
    setBusy(true)
    try {
      const made = await share()
      setUrl(made.url)
      void navigator.clipboard.writeText(made.url).catch(() => {})
      await s.refresh('lines')
    } catch (e) {
      s.setError(errMsg(e))
    } finally {
      setBusy(false)
    }
  }

  const label = name ? `Compartir ${name} con el cliente` : 'Compartir con el cliente'
  return (
    <span ref={box} className={`relative inline-flex ${className}`}>
      {icon ? (
        <button className="icon-btn" aria-label={label} title="Compartir" disabled={busy} onClick={() => void go()}>
          <Share2 size={14} />
        </button>
      ) : (
        <button className="btn" title={label} disabled={busy} onClick={() => void go()}>
          <Share2 size={14} /> <span className="max-sm:sr-only">{busy ? 'Compartiendo…' : 'Compartir'}</span>
        </button>
      )}
      {url && (
        <span role="dialog" aria-label="Link para el cliente" className="surface absolute top-full right-0 z-30 mt-1.5 block border border-line bg-panel w-[min(26rem,85vw)] space-y-1.5 p-3 text-left text-xs shadow-xl">
          <span className="block font-medium text-ink">Link copiado</span>
          <CopyLink url={url} />
          <span className="block text-mute">Quien lo tenga lo ve sin entrar al panel. Queda guardado en la pieza y en «Links para el cliente».</span>
        </span>
      )}
    </span>
  )
}
