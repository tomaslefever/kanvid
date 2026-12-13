import type { Attachment, Line, Piece } from './types'

const NOISE = new Set(['final', 'finales', 'definitivo', 'definitiva', 'corregido', 'corregida', 'nuevo', 'nueva', 'copia', 'copy', 'ok', 'rev', 'version'])

/** Nombre de archivo reducido a sus palabras: sin extensión, versión, fecha, «(1)» ni «final». */
export function nameTokens(name: string): string[] {
  return name
    .replace(/\.[a-z0-9]{1,5}$/i, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\(\d+\)/g, ' ')
    .replace(/\d{4}[-_.]?\d{2}[-_.]?\d{2}/g, ' ')
    .replace(/(^|[^a-z0-9])v(?:ersion)?[ ._-]?\d+(?=$|[^a-z0-9])/g, ' ')
    .split(/[^a-z0-9]+/)
    .filter((t) => t && !NOISE.has(t))
}

export interface PieceMatch {
  piece: Piece
  line: Line
  /** `total`: mismo nombre que la pieza o que uno de sus archivos; `parcial`: se parece. */
  type: 'total' | 'parcial'
  score: number
}

/** Piezas de la producción a las que este archivo podría pertenecer como versión nueva, la más probable primero. */
export function matchPieces(fileName: string, lines: Line[], attachments: Attachment[]): PieceMatch[] {
  const t = nameTokens(fileName)
  if (!t.length) return []
  const key = t.join(' ')
  const out: PieceMatch[] = []
  for (const line of lines) {
    if (line.discarded) continue
    for (const piece of line.pieces) {
      const names = [piece.name, ...piece.versions.map((v) => attachments.find((a) => a.id === v.attachment_id)?.name).filter((n): n is string => !!n)]
      let best = 0
      for (const n of names) {
        const o = nameTokens(n)
        if (!o.length) continue
        if (o.join(' ') === key) best = 1
        else {
          const shared = o.filter((x) => t.includes(x)).length
          // Parcial: uno contiene al otro, o comparten la mayoría de las palabras.
          const contained = shared === Math.min(o.length, t.length) && shared > 0 && (shared > 1 || key.length >= 5)
          const overlap = shared / new Set([...o, ...t]).size
          best = Math.max(best, contained ? 0.8 : overlap >= 0.6 ? overlap * 0.8 : 0)
        }
      }
      if (best) out.push({ piece, line, type: best === 1 ? 'total' : 'parcial', score: best })
    }
  }
  return out.sort((a, b) => b.score - a.score)
}
