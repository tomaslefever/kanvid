import { KindCombo } from './KindCombo'
import { Plus } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { backend } from '../lib/backend'
import { errMsg } from '../lib/util'
import { useStore } from '../store'
import { Picker } from './Picker'

/** Entidades asignadas a una producción o a una oportunidad. Un admin puede crear una nueva ahí mismo. */
export function EntityPicker({ selected, onChange }: { selected: string[]; onChange(ids: string[]): void }) {
  const s = useStore()
  const admin = s.me?.role === 'admin'
  const [name, setName] = useState('')
  const [kind, setKind] = useState('Cliente')
  const kinds = [...new Set(['Cliente', 'Marca', 'Agencia', 'Proveedor', ...s.entities.map((e) => e.kind)])]

  async function create(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    try {
      const ent = await backend.createEntity(name.trim(), kind.trim() || 'Cliente')
      await s.refresh('entities')
      onChange([...selected, ent.id])
      setName('')
    } catch (err) {
      s.setError(errMsg(err))
    }
  }

  return (
    <Picker
      label="Entidades"
      placeholder="Sin entidades"
      options={s.entities.map((e) => ({ id: e.id, label: e.name, hint: e.kind }))}
      selected={selected}
      onChange={onChange}
      footer={
        admin && (
          <form onSubmit={create} className="flex gap-1.5">
            <input className="field py-1.5!" placeholder="Nueva entidad" aria-label="Nombre de la nueva entidad" value={name} onChange={(e) => setName(e.target.value)} />
            <div className="w-28 shrink-0"><KindCombo label="Tipo" className="field py-1.5!" up value={kind} onChange={setKind} options={kinds} /></div>
            <button className="btn shrink-0 px-2!" aria-label="Crear entidad" disabled={!name.trim()}>
              <Plus size={14} />
            </button>
          </form>
        )
      }
    />
  )
}
