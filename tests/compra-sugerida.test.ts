import { describe, expect, it } from 'vitest'
import { armarRitmos } from '@/lib/compra-sugerida/core.core.js'
import { enCaminoDe, errorDeReglas, ingresoDe, pasarACompra, reglasDe, repartir, respuestasDe, sugerir } from '@/lib/compra-sugerida/core'
import { armarLista, paraLaCompra, planVacio, productosDe, resumenDe } from '@/lib/compra-sugerida/lista'
import type { ProductoConRitmo, Reglas, ReglasGuardadas, RespuestaDeProveedor } from '@/lib/compra-sugerida/tipos'
import { masDias } from '@/lib/compras-flores/core'
import type { Compra } from '@/lib/compras-flores/tipos'

const HOY = '2026-11-28'
const dias = (n: number) => Array.from({ length: n }, (_, i) => masDias(HOY, i - n + 1))
const R = (p: string) => reglasDe(null, p)
type V = { n: string; stock?: number; ventas?: [string, number, number?][]; movs?: [string, number, number?][] }

/** Un producto con stock los últimos 40 días, salvo lo que se diga. */
function ritmo(proveedor: string, nombre: string, vs: V[], reglas: ReglasGuardadas = {}): ProductoConRitmo {
  const r = armarRitmos({
    hoy: HOY, reglas,
    productos: [{ id: 'p', nombre, proveedor, codigo: null, sku: null }],
    variantes: vs.map((v) => ({ producto: 'p', variante: v.n, nombre: v.n })),
    stock: new Map(vs.map((v) => [`p|${v.n}`, v.stock ?? 0])),
    ventas: vs.flatMap((v) => (v.ventas ?? []).map(([dia, cantidad, precio = 100]) => ({ dia, producto: 'p', variante: v.n, cantidad, precio }))),
    fotos: vs.flatMap((v) => (v.movs ? [] : dias(40).slice(0, -1).map((dia) => ({ dia, producto: 'p', variante: v.n, unidades: 5 })))),
    movimientos: vs.flatMap((v) => (v.movs ?? []).map(([dia, unidades, ingreso = 0]) => ({ dia, producto: 'p', variante: v.n, unidades, ingreso }))),
    precios: [{ producto: 'p', lista: 'online', precio: 100, dia: '2026-01-01' }],
  }) as unknown as Record<string, ProductoConRitmo[]>
  return r[proveedor]?.[0]
}
const cada = (n: number, u = 1): [string, number][] => dias(30).filter((_, i) => i % n === 0).map((d) => [d, u])
const pedido = (s: { variantes: { n: string; pedir: number }[] }) => Object.fromEntries(s.variantes.map((v) => [v.n, v.pedir]))
const compra = (x: Partial<Compra>) => ({ id: 'c', marca: 'zattia', fecha: HOY, productos: [], ...x }) as unknown as Compra

describe('compra sugerida: el ritmo', () => {
  it('la oferta (25 % o más) y el regalo ⛔ cuentan', () => {
    const g = ritmo('NATURAL IND', 'TOP', [{ n: 'NEGRO', stock: 3, ventas: [[HOY, 2], [HOY, 4, 75], [HOY, 9, 0]] }])
    expect([g.v30, g.oferta]).toEqual([2, 4])
  })
  it('🔑 cuenta los días CON stock: lo que se agotó vende más rápido que lo que dice el mes', () => {
    const entro = masDias(HOY, -29)
    const ventas: [string, number][] = Array.from({ length: 10 }, (_, i) => [masDias(entro, i), 1])
    const movs: [string, number, number?][] = [[entro, 9, 10], ...ventas.slice(1).map(([d]): [string, number] => [d, -1])]
    const agotado = ritmo('NATURAL IND', 'TOP', [{ n: 'NEGRO', ventas, movs }])
    const conStock = ritmo('NATURAL IND', 'TOP', [{ n: 'NEGRO', stock: 5, ventas }])
    expect(agotado.sem).toBeGreaterThan(conStock.sem * 2)
  })
  it('sólo los proveedores de la lista', () => expect(ritmo('OTRO', 'TOP', [{ n: 'NEGRO', stock: 1, ventas: cada(3) }])).toBeUndefined())
})

describe('compra sugerida: cuánto pedir', () => {
  const g = ritmo('NATURAL IND', 'TOP', [{ n: 'NEGRO', ventas: cada(2) }, { n: 'BLANCO', stock: 9, ventas: cada(10) }])
  it('más días piden más, y lo que está en camino se descuenta', () => {
    const u = (d: number, camino = {}) => sugerir(g, R('NATURAL IND'), d, { camino }).unidades
    expect(u(20)).toBeGreaterThan(u(7))
    expect(u(15, { NEGRO: 4 })).toBe(u(15) - 4)
  })
  it('por color, 3 o nada', () => {
    for (const d of [7, 15, 20]) for (const n of Object.values(pedido(sugerir(g, R('NATURAL IND'), d)))) expect(n === 0 || n >= 3).toBe(true)
  })
  it('el súper ganador ofrece la segunda cantidad', () => {
    const s = sugerir(g, R('NATURAL IND'), 15)
    expect([s.nivel, s.lista, s.opciones?.map((o) => o.dias)]).toEqual(['super', 'poco', [35, 45]])
    expect(sugerir(g, R('NATURAL IND'), 15, { largo: true }).unidades).toBe(s.opciones![1].unidades)
    expect(s.opciones![1].unidades).toBeGreaterThan(s.unidades)
  })
  it('🔴 vendió en 90 días y ⛔ en 30: ⛔ se sugiere, salvo el ganador agotado (Bruno, 25-dic)', () => {
    const viejas = (n: number): [string, number][] => Array.from({ length: n }, (_, i) => [masDias(HOY, -39 + (i % 8)), 1])
    const lento = sugerir(ritmo('NATURAL IND', 'TOP', [{ n: 'NEGRO', stock: 5, ventas: viejas(4) }]), R('NATURAL IND'), 15)
    expect([lento.lista, lento.motivo]).toEqual(['no', 'Sin ventas en 30 días'])
    const movs: [string, number, number?][] = [[masDias(HOY, -40), 12, 12], ...viejas(12).map(([d]): [string, number] => [d, -1])]
    const ganador = sugerir(ritmo('NATURAL IND', 'TOP', [{ n: 'NEGRO', ventas: viejas(12), movs }]), R('NATURAL IND'), 15)
    expect([ganador.lista, ganador.v30]).toEqual(['sin', 0])
    expect(ganador.unidades).toBeGreaterThan(0)
  })
  it('Contamina: hasta 15 días, y sin segunda cantidad', () => {
    const c = ritmo('CONTAMINA BY LATTE CHIC', 'TOP', [{ n: 'NEGRO', ventas: cada(2) }])
    expect(sugerir(c, R('CONTAMINA BY LATTE CHIC'), 20).unidades).toBe(sugerir(c, R('CONTAMINA BY LATTE CHIC'), 15).unidades)
    expect(sugerir(c, R('CONTAMINA BY LATTE CHIC'), 15).opciones).toBeNull()
  })
  it('lo que ⛔ se pide va a «No se sugieren» aunque venda', () => {
    expect(sugerir(ritmo('NATURAL IND', 'TOP MYA', [{ n: 'NEGRO', ventas: cada(2) }]), R('NATURAL IND'), 15)).toMatchObject({ lista: 'no', motivo: 'No se pide' })
  })
  it('PLAC: la curva reparte, mínimo 2, y el 44 completa 3 en las minis', () => {
    const mini = ritmo('PLAC', 'MINI ROMA', ['36', '38', '40', '42'].map((n) => ({ n, stock: 1, ventas: cada(6) })))
    const q = pedido(sugerir(mini, R('PLAC'), 15))
    expect(q['40']).toBeGreaterThan(q['36'])
    expect(Math.min(...Object.values(q).filter((n) => n > 0))).toBeGreaterThanOrEqual(2)
    expect(q['44']).toBe(3)
    expect(pedido(sugerir(mini, R('PLAC'), 15, { camino: { 44: 3 } }))['44']).toBe(0)
    const con44 = { ...mini, variantes: [...mini.variantes, { ...mini.variantes[0], n: '44', st: 1, r: 0, tot: 0, u: 0 }] }
    expect(pedido(sugerir(con44, R('PLAC'), 15))['44']).toBe(2)
    expect(sugerir({ ...mini, nombre: 'SHORT ROMA' }, R('PLAC'), 15).variantes.some((v) => v.n === '44')).toBe(false)
  })
})

describe('compra sugerida: lo que contestó el proveedor', () => {
  const g = ritmo('NATURAL IND', 'TOP', [{ n: 'NEGRO', ventas: cada(2) }, { n: 'BLANCO', ventas: cada(3) }])
  const r = (x: Partial<RespuestaDeProveedor>): RespuestaDeProveedor => ({ id: 'r', producto_id: 'p', variante: null, respuesta: 'sin_stock', fecha: '2026-11-20', creado_en: '1', ...x })
  const con = (rs: RespuestaDeProveedor[], de = g) => sugerir(de, R('NATURAL IND'), 15, { respuestas: respuestasDe(de, rs) })
  it('de una variante deja de sugerir ésa; de todo el producto, pasa de lista y se ve cuánto faltaba', () => {
    expect(pedido(con([r({ variante: 'NEGRO' })]))).toMatchObject({ NEGRO: 0, BLANCO: expect.any(Number) })
    const una = con([r({ variante: 'NEGRO' })])
    expect(una.opciones?.[0].unidades ?? una.unidades).toBe(una.unidades)
    const todo = con([r({})])
    expect([todo.lista, todo.unidades]).toEqual(['proveedor', 0])
    expect(todo.falta).toBe(con([]).unidades)
  })
  it('manda la última: volver a sugerir la levanta', () => expect(con([r({}), r({ respuesta: 'repone', creado_en: '2' })]).unidades).toBe(con([]).unidades))
  it('🔑 si vuelve a entrar, «sin stock» se cae solo; «discontinuado», ⛔', () => {
    const entro = { ...g, ingresos: [{ dia: '2026-11-22', variantes: { NEGRO: 4 } }] }
    expect(Object.keys(respuestasDe(entro, [r({})]))).toEqual(['BLANCO'])
    expect(Object.keys(respuestasDe(entro, [r({ respuesta: 'discontinuado' })]))).toEqual(['NEGRO', 'BLANCO'])
  })
})

describe('compra sugerida: la compra', () => {
  const g = ritmo('NATURAL IND', 'TOP', [{ n: 'NEGRO', ventas: cada(2) }, { n: 'BLANCO', ventas: cada(3) }])
  const c = compra({ fecha: '2026-11-20', productos: [{ id: 'p', nombre: 'TOP', foto: null, cantidades: { NEGRO: 6, BLANCO: 3 } }] })
  const entro = { ...g, ingresos: [{ dia: '2026-11-24', variantes: { NEGRO: 6, BLANCO: 1 } }] }
  it('lo comprado está en camino hasta que entra algo; lo que ⛔ vino es faltante', () => {
    expect(enCaminoDe(g, [c], HOY)).toEqual({ NEGRO: 6, BLANCO: 3 })
    expect(enCaminoDe(entro, [c], HOY)).toEqual({})
    expect(ingresoDe(c, () => g, HOY)).toEqual({ estado: 'camino', faltan: 0 })
    expect(ingresoDe(c, () => entro, HOY)).toEqual({ estado: 'faltan', faltan: 2 })
  })
  it('una compra olvidada ⛔ tapa la falta para siempre', () => expect(enCaminoDe(g, [{ ...c, fecha: '2026-10-01' }], HOY)).toEqual({}))
  it('sin cantidades (sólo marcado) o un modelo nuevo ⛔ dice nada', () => {
    expect(ingresoDe(compra({ productos: [{ id: 'p', nombre: 'TOP', foto: null }, { id: 'n1', nombre: 'X', foto: null, nuevo: true, cantidades: { 36: 2 } }] }), (id) => (id === 'p' ? g : undefined), HOY)).toBeNull()
  })
  it('volver a la compra cambia lo de la sugerencia y deja lo demás', () => {
    const p = (id: string) => ({ id, nombre: id, foto: null })
    expect(pasarACompra([p('a'), p('b'), p('nuevo')], [p('b'), p('d')], ['a', 'b']).map((x) => x.id)).toEqual(['b', 'd', 'nuevo'])
  })
  it('la cantidad cambiada a mano gana, y lo que ⛔ tiene el proveedor ⛔ se lleva', () => {
    const plan = { ...planVacio(), llevar: ['p'], cantidades: { p: { NEGRO: 8, BLANCO: 5 } } }
    const lista = (respuestas: RespuestaDeProveedor[]) => armarLista({ productos: [{ ...g, costo: 10 }], reglas: R('NATURAL IND'), plan, respuestas, compras: [], hoy: HOY })
    expect(paraLaCompra(lista([]))[0].cantidades).toEqual({ NEGRO: 8, BLANCO: 5 })
    expect(paraLaCompra(lista([{ id: 'r', producto_id: 'p', variante: 'NEGRO', respuesta: 'sin_stock', fecha: HOY }]))[0].cantidades).toEqual({ BLANCO: 5 })
    expect(resumenDe(lista([])).costo).toBe(resumenDe(lista([])).unidades * 10)
  })
  it('un proveedor sin Compra sugerida da null, ⛔ una lista vacía', () => {
    expect(productosDe({ 'NATURAL IND': [g] }, R(' natural  ind'), ' natural  ind')).toHaveLength(1)
    expect(productosDe({ 'NATURAL IND': [g] }, R('OTRO'), 'OTRO')).toBeNull()
  })
})

describe('repartir por variante', () => {
  const suma = (x: Record<string, number>) => Object.values(x).reduce((a, n) => a + n, 0)
  it('siempre suma el total, y sólo entre las que hay', () => {
    for (let n = 0; n < 60; n++) for (const [p, hay] of [['PLAC', ['38', '44']], ['OTRO', ['36', '38', '40']], ['PLAC', ['44']]] as const) {
      const r = repartir(n, R(p), [...hay])
      expect(suma(r)).toBe(n)
      expect(Object.keys(r).filter((k) => r[k] && !(hay as readonly string[]).includes(k))).toEqual([])
    }
  })
  it('sin ninguna, nada', () => expect(suma(repartir(20, R('OTRO'), []))).toBe(0))
})

describe('las reglas del proveedor', () => {
  const con = (x: Partial<Reglas>): Reglas => ({ ...R('NATURAL IND'), ...x })
  const vs = [{ n: 'NEGRO', ventas: cada(2) }]
  it('🔑 las guardadas pisan a las iniciales, y prenden Compra sugerida en un proveedor nuevo', () => {
    expect(reglasDe({ PLAC: con({ minimo: 4 }) }, ' plac').minimo).toBe(4)
    expect(ritmo('OTRO', 'TOP', vs)).toBeUndefined()
    expect(ritmo('OTRO', 'TOP', vs, { OTRO: con({}) }).v30).toBe(15)
    expect(ritmo('NATURAL IND', 'TOP', vs, { 'NATURAL IND': con({ cantidad: 'no' }) })).toBeUndefined()
  })
  it('lo que ⛔ se pide es por palabra entera, y sólo de ese proveedor', () => {
    const de = (nombre: string) => ritmo('NATURAL IND', nombre, vs, { 'NATURAL IND': con({ noSePide: ['ARIA'] }) }).fuera
    expect([de('TOP ARIA'), de('TOP ARIANA')]).toEqual(['No se pide', null])
  })
  it('repone siempre topa los días; una curva nueva cambia el reparto', () => {
    const g = ritmo('NATURAL IND', 'TOP', vs)
    expect(sugerir(g, con({ reponeSiempre: true }), 20).unidades).toBe(sugerir(g, con({ reponeSiempre: true }), 15).unidades)
    expect(repartir(10, con({ curva: { 36: 0.5, 38: 0.5 } }), ['36', '38'])).toEqual({ 36: 5, 38: 5 })
  })
  it('las iniciales son válidas, y lo mal cargado se dice', () => {
    for (const p of ['NATURAL IND', 'PLAC', 'PSYCHIC', 'CONTAMINA BY LATTE CHIC', 'OTRO']) expect(errorDeReglas(R(p))).toBe('')
    expect(errorDeReglas(con({ curva: { 36: 0.5, 38: 0.3 } }))).toBe('La curva suma 80 %, tiene que sumar 100 %.')
    expect(errorDeReglas(con({ nuevas: [{ nombre: '38', minimo: 3, modelo: '' }] }))).toBe('38 ya está en la curva.')
    expect(errorDeReglas(con({ minimo: 0 }))).toBe('El mínimo va de 1 a 20.')
  })
})
