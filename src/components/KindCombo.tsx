import { ChevronDown } from 'lucide-react'
import { useId, useState } from 'react'

/** Campo de texto con lista desplegable: se escribe un valor nuevo o se elige uno ya usado. */
export function KindCombo({
  value,
  onChange,
  onCommit,
  options,
  label,
  className = 'field',
  up = false,
  required = false,
}: {
  value: string
  onChange: (v: string) => void
  /** Se llama al elegir de la lista y al salir del campo. */
  onCommit?: (v: string) => void
  options: string[]
  label: string
  className?: string
  up?: boolean
  required?: boolean
}) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  // Al abrir se ven todos; al escribir se filtran, salvo que lo escrito ya sea una opción exacta.
  const [typed, setTyped] = useState(false)
  const q = value.trim().toLowerCase()
  const shown = typed && q && !options.some((o) => o.toLowerCase() === q) ? options.filter((o) => o.toLowerCase().includes(q)) : options

  const pick = (o: string) => {
    onChange(o)
    onCommit?.(o)
    setOpen(false)
    setActive(-1)
  }

  return (
    <div className="relative">
      <input
        className={`${className} pr-7!`}
        role="combobox"
        aria-label={label}
        aria-expanded={open}
        aria-controls={id}
        aria-autocomplete="list"
        autoComplete="off"
        required={required}
        maxLength={40}
        value={value}
        onChange={(e) => {
          onChange(e.target.value)
          setTyped(true)
          setOpen(true)
          setActive(-1)
        }}
        onBlur={() => {
          setOpen(false)
          setTyped(false)
          onCommit?.(value)
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            if (!open) return setOpen(true)
            if (shown.length) setActive((a) => (a + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length)
          } else if (e.key === 'Enter' && open && shown[active]) {
            e.preventDefault()
            pick(shown[active])
          } else if (e.key === 'Escape' && open) {
            e.stopPropagation()
            setOpen(false)
          }
        }}
      />
      <button
        type="button"
        tabIndex={-1}
        aria-label={`Ver tipos existentes`}
        className="absolute inset-y-0 right-0 flex w-7 items-center justify-center text-mute hover:text-ink"
        onMouseDown={(e) => {
          // Sin perder el foco del campo: abre o cierra la lista completa.
          e.preventDefault()
          ;(e.currentTarget.previousElementSibling as HTMLInputElement).focus()
          setTyped(false)
          setOpen((o) => !o)
        }}
      >
        <ChevronDown size={14} />
      </button>
      {open && shown.length > 0 && (
        <ul id={id} role="listbox" aria-label={label} className={`absolute right-0 z-30 max-h-56 min-w-full overflow-y-auto rounded-xl border border-line bg-raise p-1 shadow-2xl ${up ? 'bottom-full mb-1' : 'top-full mt-1'}`}>
          {shown.map((o, i) => (
            <li
              key={o}
              role="option"
              aria-selected={o === value}
              className={`cursor-pointer rounded-lg px-2.5 py-1.5 text-sm whitespace-nowrap ${i === active ? 'bg-hover/40 text-ink' : o === value ? 'text-ink' : 'text-mute hover:bg-hover/30 hover:text-ink'}`}
              onMouseDown={(e) => {
                e.preventDefault()
                pick(o)
              }}
            >
              {o}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
