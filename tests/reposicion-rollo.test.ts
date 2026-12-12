import { describe, expect, it } from 'vitest'
import { armarRollo, type FilaRollo } from '../lib/reposicion/rollo'
import { ALTO_MAX } from '../lib/rollo80'

const T0 = Date.UTC(2026, 9, 19, 13, 0)
const partir = (txt: string) => [txt]
const fila = (i: number, n = 1, marcas: string[] = []): FilaRollo => ({ cant: n, nombre: `MINI ${i} · M`, posicion: `02-${i}`, sku: `RMI-${String(i).padStart(4, '0')}-M`, marcas })
const textos = (p: ReturnType<typeof armarRollo>[number]) => p.ops.flatMap((o) => (o.k === 'txt' || o.k === 'en' ? [o.txt] : []))

describe('el papel de 80 mm de Reposición y Devolución', () => {
  it('una lista corta sale en un solo papel, sin «Parte», con el total y la firma', () => {
    const paginas = armarRollo({ titulo: 'DEVOLUCIÓN ZATTIA', filas: [fila(1, 2), fila(2)], pie: [{ k: 'Empaquetados', v: 1 }] }, T0, partir)
    expect(paginas).toHaveLength(1)
    const t = textos(paginas[0])
    expect(t).toContain('DEVOLUCIÓN ZATTIA')
    expect(t).toContain('3 productos · 2 renglones')
    expect(t).toContain('Empaquetados')
    expect(t.some((x) => x.startsWith('Parte'))).toBe(false)
    expect(t.some((x) => x.startsWith('Preparó'))).toBe(true)
  })

  // Bruno 12-dic (con la foto del papel): «a la izquierda el nombre y el sku con fuerza y a la derecha la cantidad» y «el
  // listo no tiene sentido pq no salen con birome, asi que ese casillero borralo».
  it('cada renglón: el producto y «SKU · posición» en negrita a la izquierda, la cantidad a la derecha, sin casilla', () => {
    const [p] = armarRollo({ titulo: 'REPOSICIÓN ZATTIA', filas: [fila(1, 3, ['No encontrado 2 veces'])], pie: [] }, T0, partir)
    const t = textos(p)
    const i = t.indexOf('MINI 1 · M')
    expect(t[i - 1]).toBe('3')
    expect(t[i + 1]).toBe('RMI-0001-M · 02-1')
    expect(t[i + 2]).toBe('» No encontrado 2 veces')
    const cant = p.ops.find((o) => o.k === 'txt' && o.txt === '3')
    expect(cant && cant.k === 'txt' && cant.align).toBe('der')
    const sku = p.ops.find((o) => o.k === 'en' && o.txt === 'RMI-0001-M · 02-1')
    expect(sku && sku.k === 'en' && sku.bold).toBe(true)
    expect(p.ops.some((o) => (o.k as string) === 'casilla')).toBe(false)
    expect(t).not.toContain('Listo')
    expect(t).toContain('Cantidad')
  })

  // 19-oct-2026: la Epson imprimía sólo una parte de la devolución (lo mismo que el chequeo el 14-oct).
  it('una lista larga sale en partes que entran en la impresora, sin perder renglones', () => {
    const filas = Array.from({ length: 50 }, (_, i) => fila(i))
    const paginas = armarRollo({ titulo: 'DEVOLUCIÓN ZATTIA', filas, pie: [] }, T0, partir)
    expect(paginas.length).toBeGreaterThan(1)
    for (const p of paginas) expect(p.alto).toBeLessThanOrEqual(ALTO_MAX)
    paginas.forEach((p, i) => expect(textos(p)).toContain(`Parte ${i + 1} de ${paginas.length}`))
    for (const p of paginas.slice(0, -1)) expect(textos(p)).toContain('Sigue en el próximo papel.')
    for (const p of paginas.slice(1)) expect(textos(p)).toContain('Producto')
    const skus = paginas.flatMap(textos).filter((x) => /^RMI-/.test(x)).map((x) => x.split(' · ')[0])
    expect(skus).toEqual(filas.map((f) => f.sku))
    expect(textos(paginas[paginas.length - 1]).some((x) => x.startsWith('Preparó'))).toBe(true)
  })
})
