import { Pencil, Trash2 } from 'lucide-react'
import { lazy, Suspense, useState } from 'react'
import { backend } from '../lib/backend'
import type { Doc } from '../lib/types'
import { errMsg } from '../lib/util'
import { useStore } from '../store'

const MarkdownView = lazy(() => import('./MarkdownView'))

const when = (iso: string) => new Date(iso).toLocaleDateString('es-CL', { day: 'numeric', month: 'long', year: 'numeric' })

/** Documento de la documentación del equipo: lo lee todo el equipo y solo un admin lo edita. */
export function DocView({ doc, startEditing = false }: { doc: Doc; startEditing?: boolean }) {
  const s = useStore()
  const admin = s.me?.role === 'admin'
  const [editing, setEditing] = useState(startEditing && admin)
  const [confirmDelete, setConfirmDelete] = useState(false)

  if (editing) return <DocEditor doc={doc} onDone={() => setEditing(false)} />

  return (
    <div className="h-full overflow-y-auto p-4 sm:p-6">
      <article className="mx-auto max-w-3xl space-y-5">
        <header className="space-y-1.5 border-b border-line pb-4">
          <div className="flex items-start gap-3">
            <h1 className="min-w-0 flex-1 text-xl font-semibold text-balance">{doc.title}</h1>
            {admin && (
              <div className="flex shrink-0 gap-1.5">
                <button className="btn" onClick={() => setEditing(true)}>
                  <Pencil size={14} /> Editar
                </button>
                <button className="icon-btn" aria-label={`Borrar «${doc.title}»`} title="Borrar documento" onClick={() => setConfirmDelete(true)}>
                  <Trash2 size={15} />
                </button>
              </div>
            )}
          </div>
          {doc.summary && <p className="text-mute">{doc.summary}</p>}
          <p className="text-xs text-mute">
            Actualizado el {when(doc.updated_at)}
            {doc.updated_by_name ? ` por ${doc.updated_by_name}` : ''}
          </p>
          {confirmDelete && (
            <div role="alertdialog" aria-label="Borrar documento" className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-danger/10 px-3 py-2">
              <span className="flex-1 text-sm">¿Borrar «{doc.title}» de la documentación? No se puede deshacer.</span>
              <button
                autoFocus
                className="btn text-danger"
                onClick={async () => {
                  try {
                    await backend.deleteDoc(doc.id)
                    await s.refresh('docs')
                    s.setView({ type: 'board' })
                  } catch (e) {
                    s.setError(errMsg(e))
                  }
                }}
              >
                <Trash2 size={13} /> Borrar
              </button>
              <button className="btn" onClick={() => setConfirmDelete(false)}>
                Cancelar
              </button>
            </div>
          )}
        </header>
        {doc.body.trim() ? (
          <Suspense fallback={<p className="text-mute">Cargando…</p>}>
            <MarkdownView text={doc.body} />
          </Suspense>
        ) : (
          <p className="text-mute">Este documento aún no tiene texto.{admin ? ' Usa «Editar» para escribirlo.' : ''}</p>
        )}
      </article>
    </div>
  )
}

function DocEditor({ doc, onDone }: { doc: Doc; onDone(): void }) {
  const s = useStore()
  const [title, setTitle] = useState(doc.title)
  const [summary, setSummary] = useState(doc.summary ?? '')
  const [body, setBody] = useState(doc.body)
  const [tab, setTab] = useState<'write' | 'preview'>('write')
  const [busy, setBusy] = useState(false)
  const dirty = title !== doc.title || summary !== (doc.summary ?? '') || body !== doc.body

  async function save() {
    if (!title.trim()) return s.setError('El documento necesita un título')
    setBusy(true)
    try {
      await backend.updateDoc(doc.id, { title: title.trim(), summary: summary.trim() || null, body })
      await s.refresh('docs')
      onDone()
    } catch (e) {
      s.setError(errMsg(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      className="flex h-full flex-col"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === 's') {
          e.preventDefault()
          void save()
        }
      }}
    >
      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        <div className="mx-auto max-w-3xl space-y-3">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-mute">Título</span>
            <input className="field text-base font-semibold" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-mute">Cuándo leerlo</span>
            <input
              className="field"
              value={summary}
              maxLength={400}
              placeholder="Ej.: antes de generar imágenes o video"
              onChange={(e) => setSummary(e.target.value)}
            />
          </label>
          <div className="space-y-1">
            <div className="flex items-center gap-1" role="tablist" aria-label="Texto del documento">
              {(['write', 'preview'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  role="tab"
                  aria-selected={tab === t}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium ${tab === t ? 'bg-hover text-ink' : 'text-mute hover:text-ink'}`}
                  onClick={() => setTab(t)}
                >
                  {t === 'write' ? 'Escribir' : 'Vista previa'}
                </button>
              ))}
              <span className="ml-auto text-xs text-mute">Markdown</span>
            </div>
            {tab === 'write' ? (
              <textarea
                className="field min-h-[60vh] resize-y font-mono text-[13px] leading-relaxed"
                aria-label="Texto del documento en Markdown"
                value={body}
                onChange={(e) => setBody(e.target.value)}
              />
            ) : (
              <div className="min-h-[60vh] rounded-lg border border-line p-4">
                <Suspense fallback={<p className="text-mute">Cargando…</p>}>
                  {body.trim() ? <MarkdownView text={body} /> : <p className="text-mute">Sin texto.</p>}
                </Suspense>
              </div>
            )}
          </div>
        </div>
      </div>
      <div className="flex items-center justify-end gap-2 border-t border-line px-4 py-2.5">
        <span className="mr-auto text-xs text-mute">Lo ven todo el equipo y los agentes en cuanto guardas.</span>
        <button
          type="button"
          className="btn"
          onClick={() => {
            if (!dirty || confirm('¿Descartar los cambios?')) onDone()
          }}
        >
          Cancelar
        </button>
        <button className="btn btn-primary" disabled={busy || !dirty}>
          {busy ? 'Guardando…' : 'Guardar'}
        </button>
      </div>
    </form>
  )
}
