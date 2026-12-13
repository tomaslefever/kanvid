import { FileText, Film, Image as ImageIcon, Link2, Music, Play, X, type LucideIcon } from 'lucide-react'
import { useState } from 'react'
import type { Attachment } from '../lib/types'
import { driveId, driveThumb, fmtSize, linkHost } from '../lib/util'
import { fileKind, openViewer, type FileKind } from '../lib/viewer'

const BOX = 'flex min-w-0 items-center gap-2 rounded-[10px] border border-line bg-bg px-3 py-2 text-left transition-colors hover:border-mute/60 hover:bg-raise'

const ICONS: Partial<Record<FileKind, LucideIcon>> = { image: ImageIcon, video: Film, audio: Music }
export const fileIcon = (att: Attachment): LucideIcon => (att.kind === 'link' ? Link2 : (ICONS[fileKind(att)] ?? FileText))

/** Miniatura de un archivo de Drive; si no es público o no tiene, queda el ícono de link. */
export function DriveThumb({ id, className = '' }: { id: string; className?: string }) {
  const [failed, setFailed] = useState(false)
  if (failed) return <Link2 size={16} className="text-link" />
  return (
    <span className={`relative block size-full overflow-hidden ${className}`}>
      <img src={driveThumb(id, 320)} alt="" loading="lazy" referrerPolicy="no-referrer" className="size-full object-cover" onError={() => setFailed(true)} />
      <Play size={12} className="absolute inset-0 m-auto fill-white text-white drop-shadow" />
    </span>
  )
}

/** Adjunto compacto. Un archivo se abre en el visor; `siblings` permite recorrer los demás. */
export function AttachmentChip({ att, siblings, onDelete }: { att: Attachment; siblings?: Attachment[]; onDelete?: () => void }) {
  const Icon = fileIcon(att)
  const drive = att.kind === 'link' ? driveId(att.url) : null
  const inner = (
    <>
      {drive ? (
        <span className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-md bg-raise">
          <DriveThumb id={drive} />
        </span>
      ) : (
        <Icon size={15} className={`shrink-0 ${att.kind === 'link' ? 'text-link' : 'text-mute'}`} />
      )}
      <span className="min-w-0">
        <span className="block truncate">{att.name}</span>
        <span className="block truncate text-xs text-mute">{att.kind === 'link' ? linkHost(att.url ?? '') : fmtSize(att.size_bytes)}</span>
      </span>
    </>
  )

  return (
    <span className="inline-flex max-w-full items-center gap-1">
      {att.kind === 'link' && !drive ? (
        <a className={BOX} href={att.url ?? '#'} target="_blank" rel="noopener noreferrer">
          {inner}
        </a>
      ) : (
        <button className={BOX} onClick={() => openViewer(att, siblings)}>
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
