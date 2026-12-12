import { ArrowLeft, Link2, Trash2, Upload } from 'lucide-react'
import { useRef, useState, type FormEvent, type CSSProperties } from 'react'
import { backend } from '../lib/backend'
import type { Attachment, Production, ProductionPatch, Status } from '../lib/types'
import { errMsg, fmtSize, linkHost, MAX_FILE_BYTES, normalizeUrl, STATUSES } from '../lib/util'
import { useStore } from '../store'
import { AttachmentChip } from './AttachmentChip'
import { Chat } from './Chat'

function Resources({ production }: { production: Production }) {
  const s = useStore()
  const fileRef = useRef<HTMLInputElement>(null)
  const [url, setUrl] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  const items = s.attachments.filter((a) => a.production_id === production.id)
  const target = { production_id: production.id, message_id: null }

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
    } catch (err) {
      setNotice(errMsg(err))
    } finally {
      setBusy(false)
    }
  }

  async function upload(files: FileList) {
    setBusy(true)
    const problems: string[] = []
    for (const f of files) {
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

  return (
    <section>
      <h2 className="label">Links y archivos</h2>
      {items.length === 0 && <p className="mb-2 text-mute">Sin recursos todavía. Lo que se adjunte en el hilo también aparece aquí.</p>}
      <ul className="mb-3 space-y-1.5">
        {items.map((a) => (
          <li key={a.id}>
            <AttachmentChip
              att={a}
              onDelete={a.created_by === s.me?.id || s.me?.role === 'admin' ? () => void remove(a) : undefined}
            />
          </li>
        ))}
      </ul>
      <form onSubmit={addLink} className="grid grid-cols-[1fr_auto] gap-2">
        <input className="field col-span-2" placeholder="Link de Drive, Dropbox, Frame.io…" aria-label="Link" value={url} onChange={(e) => setUrl(e.target.value)} />
        <input className="field" placeholder="Nombre (opcional)" aria-label="Nombre del link" value={name} onChange={(e) => setName(e.target.value)} />
        <button className="btn" disabled={busy || !url.trim()}>
          <Link2 size={14} /> Agregar link
        </button>
      </form>
      <input ref={fileRef} type="file" multiple hidden onChange={(e) => {
        if (e.target.files?.length) void upload(e.target.files)
        e.target.value = ''
      }} />
      <button className="btn mt-2 w-full" disabled={busy} onClick={() => fileRef.current?.click()}>
        <Upload size={14} /> {busy ? 'Subiendo…' : 'Subir archivos (máx. 20 MB c/u)'}
      </button>
      {notice && (
        <p role="alert" className="mt-2 text-danger">
          {notice}
        </p>
      )}
    </section>
  )
}

export function ProductionView({ production: p }: { production: Production }) {
  const s = useStore()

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

  return (
    <div className="flex h-full min-h-0">
      <div className="w-[26rem] shrink-0 space-y-5 overflow-y-auto border-r border-line p-5">
        <div className="flex items-center gap-1">
          <button className="btn" onClick={() => s.setView({ type: 'board' })}>
            <ArrowLeft size={14} /> Tablero
          </button>
          <span className="badge ml-2" style={{ '--c': STATUSES.find((st) => st.id === p.status)?.color } as CSSProperties}>
            {STATUSES.find((st) => st.id === p.status)?.label}
          </span>
          <button className="icon-btn ml-auto hover:text-danger!" aria-label="Eliminar producción" title="Eliminar producción" onClick={() => void remove()}>
            <Trash2 size={15} />
          </button>
        </div>

        <input
          key={`t-${p.title}`}
          className="field border-transparent bg-transparent px-1 text-xl font-semibold tracking-tight hover:border-line"
          aria-label="Título"
          {...textField('title')}
        />

        <div className="grid grid-cols-2 gap-3">
          <label>
            <span className="label">Estado</span>
            <select className="field" value={p.status} onChange={(e) => void save({ status: e.target.value as Status })}>
              {STATUSES.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="label">Responsable</span>
            <select className="field" value={p.assignee_id ?? ''} onChange={(e) => void save({ assignee_id: e.target.value || null })}>
              <option value="">Sin asignar</option>
              {active.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.full_name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="label">Cliente</span>
            <input key={`c-${p.client}`} className="field" {...textField('client')} />
          </label>
          <label>
            <span className="label">Entrega</span>
            <input className="field" type="date" value={p.due_date ?? ''} onChange={(e) => void save({ due_date: e.target.value || null })} />
          </label>
        </div>

        <label className="block">
          <span className="label">Modelos / herramientas IA</span>
          <input key={`m-${p.tools}`} className="field" placeholder="Seedance, Nano-Banana, Topaz…" {...textField('tools')} />
        </label>

        <label className="block">
          <span className="label">Descripción</span>
          <textarea key={`d-${p.description}`} className="field min-h-24 [field-sizing:content]" placeholder="Brief, formato, duración, notas…" {...textField('description')} />
        </label>

        <Resources production={p} />
      </div>

      <div className="min-w-0 flex-1">
        <Chat conv={{ production_id: p.id }} title="Hilo de la producción" compact />
      </div>
    </div>
  )
}
