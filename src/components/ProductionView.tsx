import { ArrowLeft, Building2, Calendar, CircleDot, Link2, PanelRight, Plus, Sparkles, Trash2, Upload, User, X, type LucideIcon } from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties, type DragEvent, type FormEvent, type ReactNode } from 'react'
import { backend } from '../lib/backend'
import type { Attachment, Production, ProductionPatch, Status } from '../lib/types'
import { errMsg, fmtSize, linkHost, MAX_FILE_BYTES, normalizeUrl, STATUSES } from '../lib/util'
import { fileKind, openViewer } from '../lib/viewer'
import { useStore } from '../store'
import { fileIcon } from './AttachmentChip'
import { Chat } from './Chat'

function Thumb({ att, onOpen, onDelete }: { att: Attachment; onOpen(): void; onDelete?: () => void }) {
  const [src, setSrc] = useState<string>()
  useEffect(() => {
    let alive = true
    backend.fileUrl(att).then((u) => alive && setSrc(u), () => {})
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [att.id])
  return (
    <li className="group relative aspect-square overflow-hidden rounded-xl border border-line bg-bg">
      <button className="block size-full" onClick={onOpen} aria-label={`Ver ${att.name}`} title={att.name}>
        {src && <img src={src} alt="" loading="lazy" className="size-full object-cover transition-transform duration-200 group-hover:scale-105" />}
      </button>
      {onDelete && (
        <button
          className="icon-btn absolute top-1 right-1 size-6! bg-bg/80 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
          aria-label={`Quitar ${att.name}`}
          onClick={onDelete}
        >
          <X size={12} />
        </button>
      )}
    </li>
  )
}

function Attachments({ production }: { production: Production }) {
  const s = useStore()
  const fileRef = useRef<HTMLInputElement>(null)
  const [linking, setLinking] = useState(false)
  const [url, setUrl] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [over, setOver] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  const items = s.attachments.filter((a) => a.production_id === production.id)
  const files = items.filter((a) => a.kind === 'file')
  const images = files.filter((a) => fileKind(a) === 'image')
  const rest = items.filter((a) => !images.includes(a))
  const target = { production_id: production.id, message_id: null }
  const canDelete = (a: Attachment) => a.created_by === s.me?.id || s.me?.role === 'admin'

  async function addLink(e: FormEvent) {
    e.preventDefault()
    const clean = normalizeUrl(url)
    if (!clean) {
      setNotice('Ese link no es válido. Debe ser una dirección web, por ejemplo drive.google.com/…')
      return
    }
    setBusy(true)
    setNotice(null)
    try {
      await backend.addLink(clean, name.trim() || linkHost(clean), target)
      await s.refresh('attachments')
      setUrl('')
      setName('')
      setLinking(false)
    } catch (err) {
      setNotice(errMsg(err))
    } finally {
      setBusy(false)
    }
  }

  async function upload(list: Iterable<File>) {
    setBusy(true)
    const problems: string[] = []
    for (const f of list) {
      if (f.size > MAX_FILE_BYTES) {
        problems.push(`${f.name} pesa ${fmtSize(f.size)} (máximo 20 MB): súbelo a Drive y agrega el link`)
        continue
      }
      try {
        await backend.uploadFile(f, target)
      } catch (err) {
        problems.push(`${f.name}: ${errMsg(err)}`)
      }
    }
    await s.refresh('attachments')
    setNotice(problems.length ? problems.join('. ') : null)
    setBusy(false)
  }

  async function remove(a: Attachment) {
    if (!confirm(`¿Quitar "${a.name}"?`)) return
    try {
      await backend.deleteAttachment(a)
      await s.refresh('attachments')
    } catch (err) {
      setNotice(errMsg(err))
    }
  }

  const hasFiles = (e: DragEvent) => e.dataTransfer.types.includes('Files')

  return (
    <section
      className={`relative rounded-2xl p-1 transition-colors ${over ? 'bg-link/10 outline-2 outline-link/60' : ''}`}
      onDragOver={(e) => {
        if (!hasFiles(e)) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'copy'
        setOver(true)
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(false)}
      onDrop={(e) => {
        if (!hasFiles(e)) return
        e.preventDefault()
        setOver(false)
        void upload([...e.dataTransfer.files])
      }}
    >
      <div className="mb-2 flex items-center gap-1">
        <h2 className="font-semibold">Adjuntos</h2>
        {items.length > 0 && <span className="ml-1 text-xs text-mute tabular-nums">{items.length}</span>}
        <button className="icon-btn ml-auto" aria-label="Agregar link" title="Agregar link" aria-expanded={linking} onClick={() => setLinking((v) => !v)}>
          <Link2 size={15} />
        </button>
        <button className="icon-btn" aria-label="Subir archivos (máx. 20 MB c/u)" title="Subir archivos (máx. 20 MB c/u)" disabled={busy} onClick={() => fileRef.current?.click()}>
          <Upload size={15} />
        </button>
        <input ref={fileRef} type="file" multiple hidden onChange={(e) => {
          if (e.target.files?.length) void upload([...e.target.files])
          e.target.value = ''
        }} />
      </div>

      {linking && (
        <form onSubmit={addLink} className="mb-3 space-y-2">
          <input autoFocus className="field" placeholder="Link de Drive, Dropbox, Frame.io…" aria-label="Link" value={url} onChange={(e) => setUrl(e.target.value)} />
          <div className="flex gap-2">
            <input className="field" placeholder="Nombre (opcional)" aria-label="Nombre del link" value={name} onChange={(e) => setName(e.target.value)} />
            <button className="btn shrink-0" disabled={busy || !url.trim()}>
              <Plus size={14} /> Agregar
            </button>
          </div>
        </form>
      )}

      {busy && <p role="status" className="mb-2 text-mute">Subiendo…</p>}
      {notice && (
        <p role="alert" className="mb-2 text-danger">
          {notice}
        </p>
      )}

      {items.length === 0 && !busy && (
        <button
          className="w-full rounded-xl border border-dashed border-line px-4 py-6 text-center text-mute transition-colors hover:border-mute/60 hover:text-ink"
          onClick={() => fileRef.current?.click()}
        >
          <Upload size={18} className="mx-auto mb-2" />
          Arrastra archivos aquí o haz clic para subirlos.
          <span className="mt-1 block text-xs">Lo que se adjunte en el hilo también aparece aquí.</span>
        </button>
      )}

      {images.length > 0 && (
        <ul className="mb-2 grid grid-cols-3 gap-2">
          {images.map((a) => (
            <Thumb key={a.id} att={a} onOpen={() => openViewer(a, files)} onDelete={canDelete(a) ? () => void remove(a) : undefined} />
          ))}
        </ul>
      )}

      <ul className="space-y-0.5">
        {rest.map((a) => {
          const Icon = fileIcon(a)
          const body = (
            <>
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-raise">
                <Icon size={16} className={a.kind === 'link' ? 'text-link' : 'text-mute'} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate">{a.name}</span>
                <span className="block truncate text-xs text-mute">{a.kind === 'link' ? linkHost(a.url ?? '') : fmtSize(a.size_bytes)}</span>
              </span>
            </>
          )
          const cls = 'flex min-w-0 flex-1 items-center gap-2.5 rounded-xl p-1.5 text-left transition-colors hover:bg-raise'
          return (
            <li key={a.id} className="group flex items-center gap-1">
              {a.kind === 'link' ? (
                <a className={cls} href={a.url ?? '#'} target="_blank" rel="noopener noreferrer">
                  {body}
                </a>
              ) : (
                <button className={cls} onClick={() => openViewer(a, files)}>
                  {body}
                </button>
              )}
              {canDelete(a) && (
                <button className="icon-btn opacity-0 group-hover:opacity-100 focus-visible:opacity-100" aria-label={`Quitar ${a.name}`} onClick={() => void remove(a)}>
                  <X size={14} />
                </button>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function Row({ icon: Icon, label, children }: { icon: LucideIcon; label: string; children: ReactNode }) {
  return (
    <label className="grid grid-cols-[7.5rem_1fr] items-center gap-1">
      <span className="flex items-center gap-2 text-mute">
        <Icon size={14} /> {label}
      </span>
      {children}
    </label>
  )
}

export function ProductionView({ production: p }: { production: Production }) {
  const s = useStore()
  const [panel, setPanel] = useState(true)

  async function save(patch: ProductionPatch) {
    try {
      await backend.updateProduction(p.id, patch)
      await s.refresh('productions')
    } catch (e) {
      s.setError(errMsg(e))
    }
  }

  /** Guarda un campo de texto al salir de él, solo si cambió. */
  const textField = (key: 'title' | 'client' | 'tools' | 'description') => ({
    defaultValue: p[key] ?? '',
    onBlur: (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const v = e.target.value.trim()
      if (key === 'title' && !v) {
        e.target.value = p.title
        return
      }
      if (v !== (p[key] ?? '')) void save({ [key]: v || null })
    },
  })

  async function remove() {
    if (!confirm(`¿Eliminar "${p.title}" con su hilo y sus archivos? No se puede deshacer.`)) return
    try {
      await backend.deleteProduction(p.id)
      s.setView({ type: 'board' })
      await Promise.all([s.refresh('productions'), s.refresh('attachments')])
    } catch (e) {
      s.setError(errMsg(e))
    }
  }

  const active = s.profiles.filter((x) => x.active)
  const status = STATUSES.find((st) => st.id === p.status)

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex items-center gap-2 border-b border-line px-3 py-2.5">
        <button className="icon-btn" aria-label="Volver al tablero" title="Volver al tablero" onClick={() => s.setView({ type: 'board' })}>
          <ArrowLeft size={17} />
        </button>
        <input
          key={`t-${p.title}`}
          className="field-ghost min-w-0 flex-1 text-lg font-semibold tracking-tight"
          aria-label="Título"
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          {...textField('title')}
        />
        <span className="badge" style={{ '--c': status?.color } as CSSProperties}>
          {status?.label}
        </span>
        <button
          className={`icon-btn ${panel ? 'bg-hover text-ink' : ''}`}
          aria-label="Detalle y adjuntos"
          title="Detalle y adjuntos"
          aria-pressed={panel}
          onClick={() => setPanel((v) => !v)}
        >
          <PanelRight size={17} />
        </button>
        <button className="icon-btn hover:text-danger!" aria-label="Eliminar producción" title="Eliminar producción" onClick={() => void remove()}>
          <Trash2 size={16} />
        </button>
      </header>

      <div className="flex min-h-0 flex-1">
        <div className="min-w-0 flex-1">
          <Chat conv={{ production_id: p.id }} title="Hilo de la producción" compact />
        </div>

        {panel && (
          <aside aria-label="Detalle de la producción" className="w-[23rem] shrink-0 space-y-6 overflow-y-auto border-l border-line p-4">
            <section>
              <h2 className="mb-2 px-1 font-semibold">Detalle</h2>
              <div className="space-y-0.5 px-1">
                <Row icon={CircleDot} label="Estado">
                  <select className="field-ghost" value={p.status} onChange={(e) => void save({ status: e.target.value as Status })}>
                    {STATUSES.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.label}
                      </option>
                    ))}
                  </select>
                </Row>
                <Row icon={User} label="Responsable">
                  <select className="field-ghost" value={p.assignee_id ?? ''} onChange={(e) => void save({ assignee_id: e.target.value || null })}>
                    <option value="">Sin asignar</option>
                    {active.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.full_name}
                      </option>
                    ))}
                  </select>
                </Row>
                <Row icon={Building2} label="Cliente">
                  <input key={`c-${p.client}`} className="field-ghost" placeholder="Sin cliente" {...textField('client')} />
                </Row>
                <Row icon={Calendar} label="Entrega">
                  <input className="field-ghost" type="date" value={p.due_date ?? ''} onChange={(e) => void save({ due_date: e.target.value || null })} />
                </Row>
                <Row icon={Sparkles} label="Herramientas">
                  <input key={`m-${p.tools}`} className="field-ghost" placeholder="Seedance, Topaz…" {...textField('tools')} />
                </Row>
              </div>
              <label className="mt-3 block px-1">
                <span className="label">Descripción</span>
                <textarea key={`d-${p.description}`} className="field min-h-24 [field-sizing:content]" placeholder="Brief, formato, duración, notas…" {...textField('description')} />
              </label>
            </section>

            <Attachments production={p} />
          </aside>
        )}
      </div>
    </div>
  )
}
