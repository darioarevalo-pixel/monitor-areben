/** Las reglas de la pared de fundas de BDI: qué se cambia, por cuál y qué hace cada escaneo (`lib/exhibicion-bdi/reglas.core.js`). */
import { describe, expect, it } from 'vitest'
import { LUGARES, armarPared, codigoDe, entra, esCentro, indiceDe, leerCodigo, mejorCelular, nombreCorto, paso, porQueNoSeElige, siguiente } from '@/lib/exhibicion-bdi/reglas.core.js'
import { catalogoDe } from '@/lib/exhibicion-bdi/datos.core.js'

type V = [t: number, celular: string, dep: number]
type D = { id: number; color?: string; estilo?: string; nueva?: boolean; importada?: boolean; n30?: number; venta30?: number; v: V[] }
const catalogo = (...l: D[]) => new Map(l.map((d) => {
  const v = d.v.map(([t, celular, dep]) => ({ t, celular, sku: `S-${d.id}-${t}`, barcode: `B${d.id}${t}`, dep, libre: dep, loc: 0, exh: 0, v30: 0 }))
  return [d.id, { id: d.id, nombre: `D${d.id}`, color: d.color ?? 'Rosas', estilo: d.estilo ?? `e${d.id}`, nueva: d.nueva ?? false, importada: d.importada ?? true, n30: d.n30 ?? 10, venta30: d.venta30 ?? 10, total: v.reduce((a, x) => a + x.dep, 0), celulares: v.length, v }]
}))
const sana = (id: number, x: Partial<D> = {}): D => ({ id, v: [[1, 'iPhone 18 Pro Max', 60], [2, 'iPhone 17 Pro Max', 60]], ...x })
const vacia = () => Array(152).fill(null)
const enLugar = (o: Record<string, [number, number]>) => LUGARES.map((lugar) => ({ lugar, funda: o[lugar] ? { p: o[lugar][0], t: o[lugar][1] } : null }))
const cambio = (lugar: string, estado: string, sale: [number, number] | null, e: [number, number] | null) => ({ id: lugar, lugar, estado, motivo: 'manual', sale: sale && { p: sale[0], t: sale[1] }, entra: e && { p: e[0], t: e[1] } })

describe('los lugares', () => {
  it('son 151, de A1 a H19, sin A19', () => {
    expect(LUGARES).toHaveLength(151)
    expect(LUGARES).not.toContain('A19')
    for (const l of LUGARES) expect(codigoDe(indiceDe(l))).toBe(l)
    for (const malo of ['A19', 'I1', 'A0', 'A20', 'a1', '', null]) expect(indiceDe(malo)).toBe(-1)
  })
  it('se recorren de abajo a arriba y de izquierda a derecha', () => {
    expect([...LUGARES].sort((a, b) => paso(indiceDe(a)) - paso(indiceDe(b))).filter((_, i) => [0, 1, 18, 19, 150].includes(i))).toEqual(['H1', 'H2', 'H19', 'G1', 'A18'])
  })
  it('el centro es C a F, columnas 6 a 14', () => {
    expect(LUGARES.filter((l) => esCentro(indiceDe(l)))).toHaveLength(36)
    expect(esCentro(indiceDe('C6'))).toBe(true)
    expect(esCentro(indiceDe('C5'))).toBe(false)
  })
})

describe('qué puede entrar', () => {
  const i = indiceDe('A1')
  const va = (d: D, pared = vacia(), donde = i) => entra(catalogo(d, sana(99)), pared, donde, d.id, 50)
  it('100 o más en Depósito y más de 14 días de venta', () => {
    expect(va(sana(1))).toBe(true)
    expect(va({ id: 1, v: [[1, 'iPhone 18 Pro Max', 99]] })).toBe(false)
    expect(va(sana(1, { venta30: 257 }))).toBe(true)   // 120 u a 257 por mes: 14,008 días
    expect(va(sana(1, { venta30: 258 }))).toBe(false)
  })
  it('al centro, sólo la colección nueva', () => {
    expect(va(sana(1), vacia(), indiceDe('D9'))).toBe(false)
    expect(va(sana(1, { nueva: true }), vacia(), indiceDe('D9'))).toBe(true)
  })
  it('una anterior va una vez; la nueva hasta 4, separadas', () => {
    const con = (...l: string[]) => { const p = vacia(); for (const x of l) p[indiceDe(x)] = { p: 1, t: 1 }; return p }
    expect(va(sana(1), con('H19'))).toBe(false)
    expect(va(sana(1, { nueva: true }), con('H19'))).toBe(true)
    expect(va(sana(1, { nueva: true }), con('A4'))).toBe(false)
    expect(va(sana(1, { nueva: true }), con('A5'))).toBe(true)
    expect(va(sana(1, { nueva: true }), con('A5', 'A9', 'A13', 'A17'))).toBe(false)
  })
  it('⛔ dos del mismo estilo una al lado de la otra', () => {
    const p = vacia(); p[indiceDe('B1')] = { p: 99, t: 1 }
    expect(entra(catalogo(sana(1, { estilo: 'Rayas' }), sana(99, { estilo: 'Rayas' })), p, i, 1, 50)).toBe(false)
    expect(entra(catalogo(sana(1, { estilo: 'Rayas' }), sana(99)), p, i, 1, 50)).toBe(true)
  })
  it('el celular: 18 Pro Max y, con menos de 5, 17 Pro Max; ⛔ otro', () => {
    const c = (v: V[]) => mejorCelular(catalogo({ id: 1, v }), 1)?.t ?? null
    expect(c([[1, 'iPhone 18 Pro Max', 5], [2, 'iPhone 17 Pro Max', 90]])).toBe(1)
    expect(c([[1, 'iPhone 18 Pro Max', 4], [2, 'iPhone 17 Pro Max', 90]])).toBe(2)
    expect(c([[1, 'iPhone 18 Pro', 90], [3, 'iPhone 16 Pro Max', 90]])).toBe(null)
  })
})

describe('lo que se propone', () => {
  const armar = (d: Map<number, unknown>, lugares: ReturnType<typeof enLugar>, cambios: unknown[] = []) => armarPared({ lugares, cambios, disenos: d as never, minimo: 50 })
  const terminado = (id: number, dep: number, x: Partial<D> = {}): D => ({ id, v: [[1, 'iPhone 18 Pro Max', dep]], ...x })

  it('con el diseño en el mínimo se cambia por otro del mismo color; un punto arriba, no', () => {
    const r = armar(catalogo(terminado(1, 50), sana(2, { color: 'Azules', n30: 90 }), sana(3), sana(4, { color: 'Rojos', n30: 90 })), enLugar({ A1: [1, 1] }))
    expect(r.propuestas).toEqual([{ lugar: 'A1', sale: { p: 1, t: 1 }, entra: { p: 3, t: 1 }, motivo: 'diseno' }])
    expect(armar(catalogo(terminado(1, 51, { venta30: 0 }), sana(3)), enLugar({ A1: [1, 1] })).propuestas).toEqual([])
  })
  it('sin uno del mismo color va uno de su franja; sin franja, se elige a mano', () => {
    expect(armar(catalogo(terminado(1, 3), sana(4, { color: 'Rojos' })), enLugar({ A1: [1, 1] })).propuestas[0].entra).toEqual({ p: 4, t: 1 })
    expect(armar(catalogo(terminado(1, 3), sana(2, { color: 'Azules' })), enLugar({ A1: [1, 1] })).propuestas[0].entra).toBeNull()
  })
  it('un celular que ya no va se cambia por el mismo diseño', () => {
    const r = armar(catalogo({ id: 1, v: [[9, 'iPhone 16 Pro Max', 80], [2, 'iPhone 17 Pro Max', 60]] }), enLugar({ A1: [1, 9] }))
    expect(r.propuestas).toEqual([{ lugar: 'A1', sale: { p: 1, t: 9 }, entra: { p: 1, t: 2 }, motivo: 'modelo' }])
  })
  it('dos lugares ⛔ se llevan el mismo reemplazo de una anterior', () => {
    const r = armar(catalogo(terminado(1, 3, { nueva: true }), sana(2), sana(3)), enLugar({ A1: [1, 1], H19: [1, 1] }))
    expect(new Set(r.propuestas.map((x) => x.entra?.p))).toEqual(new Set([2, 3]))
    expect(r.propuestas[0].lugar).toBe('H19')
  })
  it('lo ya pedido se descuenta, y un lugar con un cambio abierto ⛔ se propone de nuevo', () => {
    const d = catalogo(terminado(1, 3), sana(2))
    const r = armar(d, enLugar({ A1: [1, 1] }), [cambio('A1', 'en_reposicion', [1, 1], [2, 1])])
    expect(r.propuestas).toEqual([])
    expect(r.disenos.get(2)!.v[0].libre).toBe(59)
    expect((d.get(2) as { v: { libre: number }[] }).v[0].libre).toBe(60)
    // Preparada ⇒ el stock ya salió del Depósito: descontarla de nuevo la contaría dos veces.
    expect(armar(d, enLugar({}), [cambio('A1', 'preparada', null, [2, 1])]).disenos.get(2)!.v[0].libre).toBe(60)
  })
  it('próximas: las que llegan al mínimo en 14 días', () => {
    const r = (venta30: number) => armar(catalogo(terminado(1, 64, { venta30 })), enLugar({ A1: [1, 1] })).proximas
    expect(r(30)).toEqual(['A1'])
    expect(r(29)).toEqual([])
  })
  it('una funda que ya no está en el stock también se cambia', () => {
    expect(armar(catalogo(sana(2)), enLugar({ A1: [77, 1] })).propuestas).toMatchObject([{ lugar: 'A1', motivo: 'diseno' }])
  })
})

describe('elegir a mano', () => {
  const d = catalogo(sana(1), { id: 2, v: [[1, 'iPhone 18 Pro', 60], [2, 'iPhone 18 Pro Max', 0]] })
  it('dice por qué no', () => {
    expect(porQueNoSeElige(d, { p: 1, t: 1 })).toBeNull()
    expect(porQueNoSeElige(d, { p: 2, t: 1 })).toMatch('17 Pro Max y 18 Pro Max')
    expect(porQueNoSeElige(d, { p: 2, t: 2 })).toMatch('no tiene stock')
    expect(porQueNoSeElige(d, { p: 9, t: 1 })).toMatch('no tiene stock')
  })
})

describe('el escaneo', () => {
  const d = catalogo(sana(1), sana(2), sana(3))
  const lista = [cambio('A1', 'preparada', [1, 1], [2, 1]), cambio('H1', 'preparada', [3, 1], [2, 2])]
  it('se retira y, con esa afuera, sólo se exhibe la de ese lugar', () => {
    expect(leerCodigo(lista, d, 'b11')).toMatchObject({ accion: 'retirar', cambio: { lugar: 'A1' } })
    const abierta = [{ ...lista[0], estado: 'retirada' }, lista[1]]
    expect(leerCodigo(abierta, d, 'B31')).toEqual({ error: 'En A1 va D2 iPhone 18 Pro Max.' })
    expect(leerCodigo(abierta, d, 'S-2-1')).toMatchObject({ accion: 'exhibir', cambio: { lugar: 'A1' } })
    expect(siguiente(abierta)?.lugar).toBe('A1')
  })
  it('la que se exhibe ⛔ entra antes de retirar la que está', () => expect(leerCodigo(lista, d, 'B21')).toEqual({ error: 'No está en la lista.' }))
  it('en un lugar vacío se exhibe directo', () => expect(leerCodigo([cambio('A1', 'preparada', null, [2, 1])], d, 'B21')).toMatchObject({ accion: 'exhibir' }))
  it('lo que sigue en Reposición ⛔ se escanea', () => expect(leerCodigo([cambio('A1', 'en_reposicion', [1, 1], [2, 1])], d, 'B11')).toHaveProperty('error'))
  it('un código vacío ⛔ coincide con una variante sin código', () => {
    const sin = catalogo(sana(1)); Object.assign(sin.get(1)!.v[0], { sku: null, barcode: null })
    expect(leerCodigo([cambio('A1', 'preparada', [1, 1], [2, 1])], sin, '  ')).toHaveProperty('error')
  })
})

describe('el diseño armado desde el ERP', () => {
  const fila = (talle: string, variante: string, x = {}) => ({ producto: '7', nombre: 'BOTANIC CASE', variante, talle, sku: 'F', barcode: 'B', dep: 0, loc: 0, exh: 0, v30: 0, sin_sale: 0, ...x })
  it('suma todos los celulares, guarda sólo los de la pared y los que están en uso, y ⛔ resta un negativo', () => {
    const c = catalogoDe([fila('iPhone 18 Pro Max', '1', { dep: 10, v30: 4, sin_sale: 1 }), fila('iPhone 13', '2', { dep: 30, v30: 6, sin_sale: 2 }), fila('iPhone 12', '3', { dep: -5 }), fila('iPhone 16 Pro Max', '4')],
      [{ product_id: '7', color: 'Rosas', estilo: 'Flores y dibujos', nueva: true, importada: false }], [{ p: 7, t: 4 }])
    expect(c.get(7)).toMatchObject({ nombre: 'BOTANIC', total: 40, venta30: 10, n30: 3, celulares: 2, color: 'Rosas', nueva: true })
    expect(c.get(7).v.map((v: { t: number }) => v.t)).toEqual([1, 4])
  })
  it('el nombre va sin CASE', () => expect([nombreCorto('GUM CASE MIDNIGHT'), nombreCorto('SHOWCASE')]).toEqual(['GUM MIDNIGHT', 'SHOWCASE']))
})
