import { FileText, Link2, X } from 'lucide-react'
import { backend } from '../lib/backend'
import type { Attachment } from '../lib/types'
import { errMsg, fmtSize, linkHost } from '../lib/util'
import { useStore } from '../store'

const BOX = 'flex min-w-0 items-center gap-2 rounded-md border border-line bg-bg px-2.5 py-1.5 text-left hover:border-mute/60'

export function AttachmentChip({ att, onDelete }: { att: Attachment; onDelete?: () => void }) {
  const s = useStore()

  async function openFile() {
    // La pestaña se abre en el clic (si no, el navegador la bloquea) y luego se redirige.
    const w = window.open('about:blank', '_blank')
    try {
      const url = await backend.fileUrl(att)
      if (w) {
        w.opener = null
        w.location.href = url
      }
    } catch (e) {
      w?.close()
      s.setError(errMsg(e))
    }
  }

  const inner =
    att.kind === 'link' ? (
      <>
        <Link2 size={15} className="shrink-0 text-accent" />
        <span className="min-w-0">
          <span className="block truncate">{att.name}</span>
          <span className="block truncate text-xs text-mute">{linkHost(att.url ?? '')}</span>
        </span>
      </>
    ) : (
      <>
        <FileText size={15} className="shrink-0 text-mute" />
        <span className="min-w-0">
          <span className="block truncate">{att.name}</span>
          <span className="block text-xs text-mute">{fmtSize(att.size_bytes)}</span>
        </span>
      </>
    )

  return (
    <span className="inline-flex max-w-full items-center gap-1">
      {att.kind === 'link' ? (
        <a className={BOX} href={att.url ?? '#'} target="_blank" rel="noopener noreferrer">
          {inner}
        </a>
      ) : (
        <button className={BOX} onClick={() => void openFile()}>
          {inner}
        </button>
      )}
      {onDelete && (
        <button className="icon-btn" aria-label={`Quitar ${att.name}`} onClick={onDelete}>
          <X size={14} />
        </button>
      )}
    </span>
  )
}
