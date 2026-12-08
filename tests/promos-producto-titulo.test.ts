import { describe, expect, it } from 'vitest'
import { sujeto, tituloCaja } from '../api/_promos-producto.js'

// Las promos de la Caja de Zattia el 8-dic (prod), recortadas: la bikini se cuenta por su corpiño.
const corpinos = Array.from({ length: 23 }, (_, i) => ({ id: 1000000000 + i, nombre: `CORPIÑO MADDIE C${i}` }))
const PIEZAS = new Set(corpinos.map((x) => String(x.id)))
const prods = (productos: Array<{ id: number; nombre: string }>) => ({ tipo: 'productos', productos })

describe('título de las promos del local (Bruno 8-dic: ⛔ «23 productos»)', () => {
  it('todas partes de bikini ⇒ «Bikinis»', () => {
    expect(tituloCaja({ tipo: 'cantidad', alcance: prods(corpinos), escalones: [{ pct: 10, desde: 2 }, { pct: 15, desde: 3 }] }, PIEZAS))
      .toBe('Bikinis: 10% llevando 2 · 15% llevando 3 o más')
  })
  it('el short con bikini y la tote: lo común del nombre', () => {
    const shorts = prods([{ id: 1, nombre: 'SHORT MADDIE VICHY' }, { id: 2, nombre: 'SHORT MADDIE BERRY' }, { id: 3, nombre: 'SHORT JULIET CANDY' }, { id: 4, nombre: 'SHORT MADDIE SAILOR' }])
    expect(tituloCaja({ tipo: 'llevando_precio', precio: 34990, alcance: shorts, requiere: prods(corpinos) }, PIEZAS)).toBe('Short: a $34.990 si también lleva Bikinis')
    const totes = prods(['STARLIGHT', 'SH*T', 'STRIPES', 'CAIPI', 'DEAR SUMMER', 'CONTROL'].map((n, i) => ({ id: 50 + i, nombre: `TOTE BAG ${n}` })))
    expect(tituloCaja({ tipo: 'regalo', minimo: 139990, alcance: totes }, PIEZAS)).toBe('Tote bag de regalo comprando desde $139.990')
  })
  it('sin nada en común ⇒ «N productos»; hasta 2, sus nombres; sin conjuntos leídos ⛔ dice «Bikinis»', () => {
    expect(sujeto(prods([{ id: 1, nombre: 'TOP A' }, { id: 2, nombre: 'FALDA B' }, { id: 3, nombre: 'SHORT C' }]))).toBe('3 productos')
    expect(sujeto(prods([{ id: 1, nombre: 'TOP A' }, { id: 2, nombre: 'FALDA B' }]))).toBe('TOP A y FALDA B')
    expect(sujeto(prods(corpinos))).toBe('Corpiño maddie')
  })
})
