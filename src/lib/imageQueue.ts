// Cola de descarga de imágenes: un storyboard trae decenas de stills pesados y, pedidos
// todos juntos, tardan todos. Aquí bajan de a pocos: primero los que están en pantalla
// (o a punto de entrar) y luego el resto, en el orden en que aparecen en la página.

const LIMIT = 3
/** Si una imagen no termina en este tiempo, deja pasar a la siguiente (sigue bajando igual). */
const STALL_MS = 30_000

export interface Ticket {
  /** Termina el turno: al cargar, al fallar o al desmontar. Se puede llamar más de una vez. */
  release(): void
}

interface Job {
  el: Element
  start: () => void
  near: boolean
  state: 'waiting' | 'active' | 'done'
  timer?: ReturnType<typeof setTimeout>
}

const waiting = new Set<Job>()
const byEl = new Map<Element, Job>()
let active = 0
let scheduled = false

const observer =
  typeof IntersectionObserver === 'undefined'
    ? null
    : new IntersectionObserver(
        (entries) => {
          for (const e of entries) {
            const job = byEl.get(e.target)
            if (job) job.near = e.isIntersecting
          }
        },
        // «En pantalla» incluye lo que está a media pantalla de entrar.
        { rootMargin: '50% 0px' },
      )

/** Primera estimación, antes de que el observador responda: ¿cae en la ventana (con margen)? */
function nearViewport(el: Element) {
  const r = el.getBoundingClientRect()
  const h = window.innerHeight
  return r.bottom >= -h / 2 && r.top <= h * 1.5 && r.right >= 0 && r.left <= window.innerWidth
}

/** `a` va antes que `b` en la página. */
const before = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)

/** El diálogo modal de más arriba (visor, pantalla completa): lo que queda detrás no se ve. */
function topModal(): Element | null {
  try {
    const all = document.querySelectorAll('dialog:modal')
    return all[all.length - 1] ?? null
  } catch {
    return null // navegador sin :modal
  }
}

function next(): Job | undefined {
  const modal = topModal()
  const seen = (job: Job) => job.near && (!modal || modal.contains(job.el))
  let best: Job | undefined
  let bestSeen = false
  for (const job of waiting) {
    const s = seen(job)
    if (!best || (s && !bestSeen) || (s === bestSeen && before(job.el, best.el))) {
      best = job
      bestSeen = s
    }
  }
  return best
}

function pump() {
  scheduled = false
  while (active < LIMIT) {
    const job = next()
    if (!job) return
    waiting.delete(job)
    job.state = 'active'
    active++
    job.timer = setTimeout(() => finish(job), STALL_MS)
    job.start()
  }
}

/** Se elige en un microtask: así compiten todas las imágenes que se montaron juntas. */
function schedule() {
  if (scheduled) return
  scheduled = true
  queueMicrotask(pump)
}

function finish(job: Job) {
  if (job.state === 'done') return
  if (job.state === 'active') active--
  clearTimeout(job.timer)
  job.state = 'done'
  waiting.delete(job)
  if (byEl.get(job.el) === job) {
    byEl.delete(job.el)
    observer?.unobserve(job.el)
  }
  schedule()
}

/**
 * Pide turno para descargar la imagen de `el`. `start` se llama cuando le toca: ahí se le
 * pone el `src`. Hay que soltar el turno con `release()` al cargar, al fallar o al desmontar.
 */
export function enqueueImage(el: Element, start: () => void): Ticket {
  const prev = byEl.get(el)
  if (prev) finish(prev)
  const job: Job = { el, start, near: nearViewport(el), state: 'waiting' }
  byEl.set(el, job)
  waiting.add(job)
  observer?.observe(el)
  schedule()
  return { release: () => finish(job) }
}
