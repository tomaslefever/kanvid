import { KindCombo } from './KindCombo'
import { Plus, Trash2 } from 'lucide-react'
import { useMemo, useState, type FormEvent } from 'react'
import { backend } from '../lib/backend'
import type { Entity } from '../lib/types'
import { errMsg } from '../lib/util'
import { useStore } from '../store'

/** Catálogo de entidades (clientes, marcas, agencias…): lo administra un admin. */
function RowKind({ name, kind, options, onCommit }: { name: string; kind: string; options: string[]; onCommit: (v: string) => void }) {
  const [v, setV] = useState(kind)
  return <KindCombo label={`Tipo de ${name}`} className="field-ghost text-mute" value={v} onChange={setV} onCommit={(x) => (x.trim() ? onCommit(x) : setV(kind))} options={options} />
}

export function Entities() {
  const s = useStore()
  const [name, setName] = useState('')
  const [kind, setKind] = useState('Cliente')
  const [busy, setBusy] = useState(false)

  const uses = useMemo(() => {
    const m = new Map<string, number>()
    for (const x of [...s.productions, ...s.opportunities]) for (const id of x.entity_ids) m.set(id, (m.get(id) ?? 0) + 1)
    return m
  }, [s.productions, s.opportunities])
  const kinds = [...new Set(['Cliente', 'Marca', 'Agencia', 'Proveedor', ...s.entities.map((e) => e.kind)])]
  const groups = [...new Set(s.entities.map((e) => e.kind))].sort((a, b) => a.localeCompare(b, 'es'))

  async function run(fn: () => Promise<unknown>) {
    setBusy(true)
    try {
      await fn()
      await Promise.all([s.refresh('entities'), s.refresh('productions'), s.refresh('opportunities')])
    } catch (e) {
      s.setError(errMsg(e))
    } finally {
      setBusy(false)
    }
  }

  async function add(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    await run(() => backend.createEntity(name.trim(), kind.trim() || 'Cliente'))
    setName('')
  }

  const rename = (ent: Entity, key: 'name' | 'kind', value: string) => {
    const v = value.trim()
    if (v && v !== ent[key]) void run(() => backend.updateEntity(ent.id, { [key]: v }))
  }

  return (
    <div className="h-full overflow-y-auto p-4 sm:p-6">
      <div className="mx-auto max-w-2xl space-y-4">
        <div>
          <h1 className="text-xl font-semibold">Entidades</h1>
          <p className="text-mute">
            Clientes, marcas, agencias o proveedores que puedes asignar a oportunidades y producciones. El equipo solo ve las que están en sus
            producciones.
          </p>
        </div>

        <form onSubmit={add} className="grid items-end gap-2 rounded-2xl sm:grid-cols-[1fr_10rem_auto] border border-line bg-raise/50 p-4">
          <label>
            <span className="label">Nombre</span>
            <input className="field" required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label>
            <span className="label">Tipo</span>
            <KindCombo label="Tipo" required value={kind} onChange={setKind} options={kinds} />
          </label>
          <button className="btn-primary" disabled={busy}>
            <Plus size={14} /> Agregar
          </button>
        </form>

        {s.entities.length === 0 && <p className="text-mute">Todavía no hay entidades. Crea la primera arriba.</p>}

        {groups.map((g) => (
          <section key={g}>
            <h2 className="mb-1.5 px-1 text-xs font-medium text-mute">{g}</h2>
            <ul className="divide-y divide-line rounded-2xl border border-line bg-raise/50">
              {s.entities
                .filter((e) => e.kind === g)
                .map((e) => (
                  <li key={e.id} className="flex items-center gap-1 px-2 py-1.5 sm:gap-2 sm:px-3">
                    <input key={`n-${e.name}`} className="field-ghost min-w-0 flex-1 font-medium" aria-label={`Nombre de ${e.name}`} defaultValue={e.name} onBlur={(ev) => rename(e, 'name', ev.target.value)} />
                    <div className="w-28 shrink-0 sm:w-36"><RowKind key={`k-${e.kind}`} name={e.name} kind={e.kind} options={kinds} onCommit={(v) => rename(e, 'kind', v)} /></div>
                    <span className="w-20 shrink-0 text-right text-xs text-mute tabular-nums max-sm:hidden">{uses.get(e.id) ? `${uses.get(e.id)} en uso` : 'sin uso'}</span>
                    <button
                      className="icon-btn hover:text-danger!"
                      aria-label={`Eliminar ${e.name}`}
                      disabled={busy}
                      onClick={() => confirm(`¿Eliminar "${e.name}"? Se quita de las tarjetas donde esté asignada.`) && void run(() => backend.deleteEntity(e.id))}
                    >
                      <Trash2 size={15} />
                    </button>
                  </li>
                ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  )
}
