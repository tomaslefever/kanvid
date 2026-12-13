import type { Attachment } from './types'
import type { PieceMatch } from './match'

export interface VersionOffer {
  attachment: Attachment
  matches: PieceMatch[]
}

let listener: ((offers: VersionOffer[]) => void) | null = null
export const onVersionOffer = (cb: typeof listener) => {
  listener = cb
  return () => {
    if (listener === cb) listener = null
  }
}
/** Pregunta, como Drive, si los archivos recién subidos son versiones nuevas de piezas existentes. */
export const offerVersions = (offers: VersionOffer[]) => offers.length && listener?.(offers)
