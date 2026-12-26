import { describe, expect, it } from 'vitest'
import { armarListaExhibicion } from '@/lib/caja/listaExhibicion'
import { ALTO_MAX } from '@/lib/rollo80'

const partir = (t: string) => [t]
const P = (i: number) => ({ nombre: `PRENDA ${i}`, talle: 'M', sku: `RFA-${i}` })
const textos = (ps: ReturnType<typeof armarListaExhibicion>) => ps.flatMap((p) => p.ops.flatMap((o) => (o.k === 'txt' ? [o.txt.trim()] : [])))

describe('Pendiente de exhibición · la lista de 80 mm', () => {
  it('título, fecha y por producto la casilla, el nombre, el talle y el SKU: ⛔ stock ni posición', () => {
    const ps = armarListaExhibicion([P(1), P(2)], Date.parse('2026-12-26T18:05:00Z'), partir)
    expect(textos(ps)).toEqual(['PENDIENTE DE EXHIBICIÓN', '26/12/2026 15:05', 'PRENDA 1', 'M · RFA-1', 'PRENDA 2', 'M · RFA-2'])
    expect(ps[0].ops.filter((o) => o.k === 'casilla')).toHaveLength(2)
  })
  it('🔴 una lista larga va en varios papeles y ⛔ se pierde ninguno (la térmica corta a los 297 mm)', () => {
    const ps = armarListaExhibicion(Array.from({ length: 60 }, (_, i) => P(i)), 0, partir)
    expect(ps.length).toBeGreaterThan(1)
    expect(Math.max(...ps.map((p) => p.alto))).toBeLessThanOrEqual(ALTO_MAX)
    expect(textos(ps).filter((t) => /^PRENDA/.test(t))).toHaveLength(60)
  })
})
