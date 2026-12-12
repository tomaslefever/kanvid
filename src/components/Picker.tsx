import { Check, ChevronDown } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'

export interface Option {
  id: string
  label: string
  hint?: string
}

/** Selector múltiple compacto: muestra lo elegido y abre una lista con casillas. */
export function Picker({
  options,
  selected,
  onChange,
  placeholder,
  label,
  disabled = false,
  footer,
}: {
  options: Option[]
  selected: string[]
  onChange(ids: string[]): void
  placeholder: string
  label: string
  disabled?: boolean
  footer?: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const out = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false)
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', out)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', out)
      document.removeEventListener('keydown', esc)
    }
  }, [open])

  const chosen = options.filter((o) => selected.includes(o.id))
  const toggle = (id: string) => onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id])

  return (
    <div ref={box} className="relative min-w-0">
      <button
        type="button"
        className="field-ghost flex min-h-8 items-center gap-1 text-left disabled:opacity-100"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="flex min-w-0 flex-1 flex-wrap gap-1">
          {chosen.length === 0 && <span className="text-mute/60">{placeholder}</span>}
          {chosen.map((o) => (
            <span key={o.id} className="max-w-full truncate rounded-md bg-hover px-1.5 py-0.5 text-xs">
              {o.label}
            </span>
          ))}
        </span>
        {!disabled && <ChevronDown size={14} className="shrink-0 text-mute" />}
      </button>
      {open && (
        <div className="absolute top-full right-0 left-0 z-20 mt-1 rounded-xl border border-line bg-raise p-1 shadow-2xl">
          <ul role="listbox" aria-multiselectable className="max-h-56 overflow-y-auto">
            {options.length === 0 && <li className="px-2 py-2 text-mute">No hay opciones todavía.</li>}
            {options.map((o) => {
              const on = selected.includes(o.id)
              return (
                <li key={o.id} role="option" aria-selected={on}>
                  <button type="button" className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-hover" onClick={() => toggle(o.id)}>
                    <span className={`grid size-4 shrink-0 place-items-center rounded border ${on ? 'border-accent bg-accent text-accent-ink' : 'border-mute/50'}`}>
                      {on && <Check size={12} strokeWidth={3} />}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{o.label}</span>
                    {o.hint && <span className="shrink-0 text-xs text-mute">{o.hint}</span>}
                  </button>
                </li>
              )
            })}
          </ul>
          {footer && <div className="mt-1 border-t border-line p-1.5">{footer}</div>}
        </div>
      )}
    </div>
  )
}
