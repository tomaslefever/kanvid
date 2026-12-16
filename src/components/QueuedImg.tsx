import { useEffect, useRef, useState, type ImgHTMLAttributes } from 'react'
import { enqueueImage, type Ticket } from '../lib/imageQueue'

/** Imagen vacía con el tamaño de la real: ocupa su lugar mientras espera turno. */
function placeholder(width?: number | null, height?: number | null) {
  // Sin tamaño conocido (adjuntos antiguos): un 16:9 ancho, lo más común en un storyboard.
  const known = !!width && width > 0 && !!height && height > 0
  const w = known ? Math.round(width) : 1600
  const h = known ? Math.round(height) : 900
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"/>`)}`
}

type Props = Omit<ImgHTMLAttributes<HTMLImageElement>, 'src' | 'width' | 'height' | 'loading'> & {
  /** Dirección de la imagen; sin ella solo se muestra el hueco. */
  src?: string
  /** Tamaño en píxeles, si se conoce: el hueco toma su proporción y la página no salta al cargar. */
  width?: number | null
  height?: number | null
}

/**
 * `<img>` que se descarga por turnos (ver `imageQueue`): a lo más tres a la vez, primero
 * las que están a la vista. Mientras espera muestra un hueco del mismo tamaño.
 */
export function QueuedImg({ src, width, height, onLoad, onError, ...img }: Props) {
  const ref = useRef<HTMLImageElement>(null)
  const ticket = useRef<Ticket>(null)
  const [granted, setGranted] = useState<string>()
  const [loaded, setLoaded] = useState<string>()
  const ready = !!src && granted === src
  // El hueco también dispara «load»; solo cuenta el de la imagen real.
  const real = (e: { currentTarget: HTMLImageElement }) => ready && !e.currentTarget.currentSrc.startsWith('data:')

  useEffect(() => {
    const el = ref.current
    if (!src || !el) return
    const t = enqueueImage(el, () => setGranted(src))
    ticket.current = t
    return () => {
      t.release()
      if (ticket.current === t) ticket.current = null
    }
  }, [src])

  return (
    <img
      ref={ref}
      {...img}
      src={ready ? src : placeholder(width, height)}
      decoding="async"
      data-loading={src && loaded === src ? undefined : ''}
      onLoad={(e) => {
        if (!real(e)) return
        ticket.current?.release()
        setLoaded(src)
        onLoad?.(e)
      }}
      onError={(e) => {
        if (!real(e)) return
        ticket.current?.release()
        onError?.(e)
      }}
    />
  )
}
