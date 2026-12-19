// @vitest-environment jsdom
/**
 * 🩱 El cambio de una bikini EN PANTALLA (`useCambio`, lo usan el POS y ERP › Caja; Bruno 21/22-nov y 19-dic): devolver una parte pide
 * escanear la otra (vuelve la bikini completa, en el talle que sea) o cambia el talle de esa parte; la parte sola sale a lo que vale en la bikini; lo que se lleva de una bikini
 * sale entero; y la regla del motor (`conjuntoIncompleto`) frena el cobro antes del 409. Lo que no se ve si falla: la cajera arma un
 * cambio que el servidor rechaza recién al confirmar, o la parte sale «sin precio» (en TN ⛔ existe sola).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { useCambio, ventaDeFicha, type Cambio } from '@/components/caja/useCambio'
import type { Config } from '@/lib/caja/cliente'
import type { FichaDeVenta } from '@/lib/erp/cliente'

const cambiarVenta = vi.hoisted(() => vi.fn())
vi.mock('@/lib/erp/cliente', async (original) => ({ ...(await original<object>()), cambiarVenta }))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const kit = (vid: number, cs: number, bs: number) => ({
  variant_id: vid, nombre: 'Bikini MADDIE · Camo', precio: 49990,
  piezas: [
    { n: 1, product_id: 100, size_id: cs, cantidad: 1, precio: 30000, nombre: `CORPIÑO MADDIE CAMO · ${cs}`, producto: 'CORPIÑO MADDIE CAMO', talle: String(cs) },
    { n: 2, product_id: 200, size_id: bs, cantidad: 1, precio: 19990, nombre: `BOMBACHA MADDIE CAMO · ${bs}`, producto: 'BOMBACHA MADDIE CAMO', talle: String(bs) },
  ],
})
const config = { conjuntos: [kit(901, 1, 1), kit(902, 1, 2), kit(903, 2, 1), kit(904, 2, 2)], reglas: { redondeo: 100, cuentas: {} }, politica_cambio: null } as unknown as Config
const linea = (id: string, pid: number, sid: number, importe: number) => ({ id, n: 1, producto: String(pid), talle: String(sid), nombre: pid === 100 ? 'CORPIÑO MADDIE CAMO' : 'BOMBACHA MADDIE CAMO', talleNombre: String(sid), sku: null, cantidad: 1, precio: importe, descuento: 0, rebaja: 0, importe, devuelta: false, lineaOrigenId: null, cambiado: 0, codigo: null })
/** La venta: la bikini 902 (corpiño S=1 + bombacha M=2). */
const ficha = {
  venta: { id: 'v1', numero: 15, prueba: false, gnSaleId: null, marca: 'zattia', total: 49990 },
  cliente: null,
  lineas: [linea('c', 100, 1, 30000), linea('b', 200, 2, 19990)],
  conjuntos: [{ variant_id: 902, nombre: 'Bikini MADDIE · Camo', cantidad: 1, piezas: [{ product_id: 100, size_id: 1, cantidad: 1 }, { product_id: 200, size_id: 2, cantidad: 1 }] }],
} as unknown as FichaDeVenta
const v = (pid: number, sid: number) => ({ product_id: pid, size_id: sid, product_name: pid === 100 ? 'CORPIÑO MADDIE CAMO' : 'BOMBACHA MADDIE CAMO', size_name: String(sid), sku: null, barcode: null })

function montar(f = ficha) {
  const ref: { c: Cambio | null } = { c: null }
  function Prueba() {
    ref.c = useCambio({ store: 'zattia', config, precioDe: () => null, esStunned: () => false })
    return null
  }
  const raiz = createRoot(document.createElement('div'))
  act(() => raiz.render(<Prueba />))
  const hacer = (fn: (c: Cambio) => void) => act(() => fn(ref.c as Cambio))
  hacer((c) => c.elegirVenta(ventaDeFicha(f)))
  return { get c() { return ref.c as Cambio }, hacer }
}

describe('🩱 el cambio de una bikini en pantalla', () => {
  it('la ficha marca las partes de la bikini', () => {
    const t = montar()
    expect(t.c.vendidas.map((l) => l.bikini?.nombre)).toEqual(['Bikini MADDIE · Camo', 'Bikini MADDIE · Camo'])
  })

  it('devolver una parte PREGUNTA; escanear la otra la suma', () => {
    const t = montar()
    t.hacer((c) => c.cambiarCantidadDevuelta('c', 1))
    expect(t.c.preguntaBikini).toMatchObject({ tipo: 'devuelve', nombre: 'Bikini MADDIE · Camo' })
    expect(t.c.otraDeLaVenta?.clave).toBe('b')
    t.hacer((c) => { c.llegoOtraParte(v(200, 2)) })
    expect(t.c.devueltas.map((d) => [d.clave, d.cantidad])).toEqual([['c', 1], ['b', 1]])
    expect(t.c.preguntaBikini).toBeNull()
    expect(t.c.problemaBikini).toBeNull()
  })

  it('«cambia el talle de esta parte»: sin llevarse nada, frena con la regla del motor; con el corpiño M sale solo, a lo que vale la parte', () => {
    const t = montar()
    t.hacer((c) => c.cambiarCantidadDevuelta('c', 1))
    t.hacer((c) => c.devolverSoloLaParte())
    expect(t.c.devueltas).toHaveLength(1)
    expect(t.c.problemaBikini).toMatch(/una parte sola se cambia sólo por otro talle/)
    t.hacer((c) => c.sumarNueva(v(100, 2)))
    expect(t.c.nuevas.map((n) => [n.variante.size_id, n.precio, n.parte])).toEqual([[2, 30000, true]])
    expect(t.c.problemaBikini).toBeNull()
    // Una segunda parte suelta ⛔: vuelve UNA ⇒ la próxima pide la bikini entera.
    t.hacer((c) => c.sumarNueva(v(100, 2)))
    expect(t.c.preguntaBikini).toMatchObject({ tipo: 'lleva' })
  })

  it('lo que se lleva de una bikini sale entero: se elige la otra parte y van atadas (cantidad y sacar, juntas)', () => {
    const t = montar()
    t.hacer((c) => c.cambiarCantidadDevuelta('c', 1))
    t.hacer((c) => { c.llegoOtraParte(v(200, 2)) })
    t.hacer((c) => { c.sumarNueva(v(200, 2)) })
    const p = t.c.preguntaBikini
    expect(p?.tipo === 'lleva' && p.opciones.map((k) => k.variant_id)).toEqual([902, 904])
    t.hacer((c) => c.llevarBikini(config.conjuntos![1 + 2]))
    expect(t.c.nuevas.map((n) => [n.variante.product_id, n.variante.size_id, n.precio, n.conjunto?.variant_id])).toEqual([[100, 2, 30000, 904], [200, 2, 19990, 904]])
    expect(t.c.seLleva).toBe(49990)
    t.hacer((c) => c.cambiarNueva(0, { precio: 1 }))
    expect(t.c.nuevas[0].precio).toBe(30000)
    t.hacer((c) => c.cambiarCantidadNueva(1, 0))
    expect(t.c.nuevas).toEqual([])
  })
})

/** Lo que vuelve: [línea, talle que volvió, cantidad, talle del ticket si ⛔ coincide]. */
const vuelven = (c: Cambio) => c.devueltas.map((d) => [d.vendida, d.sizeId, d.cantidad, d.ticket ?? null])

describe('🩱 vuelve otro talle que el del ticket (Bruno 19-dic: «entra lo que dice el escaneado»)', () => {
  beforeEach(() => { cambiarVenta.mockReset(); cambiarVenta.mockResolvedValue({ ok: true, venta: { numero: 1 }, total: 0, aFavor: 0, saldo: null, ncPendiente: false }) })
  /** Dos bikinis iguales (corpiño 1 + bombacha 2). */
  const fichaDos = { ...ficha, lineas: [{ ...linea('c', 100, 1, 60000), cantidad: 2 }, { ...linea('b', 200, 2, 39980), cantidad: 2 }], conjuntos: [{ ...ficha.conjuntos![0], cantidad: 2 }] } as unknown as FichaDeVenta

  it('el ticket dice corpiño 1 y vuelve el 2: entra, se ve el del ticket y al servidor viaja el que volvió', async () => {
    const t = montar()
    t.hacer((c) => c.devolverPrenda(v(200, 2)))
    expect(t.c.otraDeLaVenta?.clave).toBe('c')
    t.hacer((c) => { c.llegoOtraParte(v(100, 2)) })
    expect(vuelven(t.c)).toEqual([['b', 2, 1, null], ['c', 2, 1, '1']])
    expect([t.c.preguntaBikini, t.c.problemaBikini, t.c.vuelve]).toEqual([null, null, 49990])
    t.hacer((c) => { c.sumarNueva(v(200, 1)) })
    t.hacer((c) => { c.llegoOtraParte(v(100, 1)) })
    expect(t.c.nuevas.map((n) => n.conjunto?.variant_id)).toEqual([901, 901])
    await act(async () => { await t.c.mandar() })
    expect(cambiarVenta.mock.calls[0][1].devueltas).toEqual([{ lineaId: 'b', cantidad: 1 }, { lineaId: 'c', cantidad: 1, volvio: 2 }])
  })

  it('la primera parte también puede venir en otro talle; la de otra bikini y la misma parte ⛔', () => {
    const t = montar()
    t.hacer((c) => c.devolverPrenda(v(200, 1)))
    expect(vuelven(t.c)).toEqual([['b', 1, 1, '2']])
    expect(() => t.c.llegoOtraParte(v(300, 1))).toThrow(/No es la otra parte de esta venta/)
    expect(() => t.c.llegoOtraParte(v(200, 2))).toThrow(/No es la otra parte de esta venta/)
    t.hacer((c) => c.setPreguntaBikini(null))
    expect(() => t.c.devolverPrenda(v(200, 2))).toThrow(/¿Se escaneó dos veces\?/)
    expect(() => t.c.devolverPrenda(v(300, 1))).toThrow(/no está en esa venta/)
  })

  it('una parte sola: «otro talle» es contra el que volvió (ticket 1, vuelve 2 ⇒ sale 1, ⛔ 2)', () => {
    const t = montar()
    t.hacer((c) => c.devolverPrenda(v(100, 2)))
    t.hacer((c) => c.devolverSoloLaParte())
    t.hacer((c) => { c.sumarNueva(v(100, 2)) })
    expect(t.c.preguntaBikini).toMatchObject({ tipo: 'lleva' })
    t.hacer((c) => c.setPreguntaBikini(null))
    t.hacer((c) => { c.sumarNueva(v(100, 1)) })
    expect([t.c.nuevas.map((n) => [n.variante.size_id, n.parte]), t.c.problemaBikini]).toEqual([[[1, true]], null])
  })

  it('dos de la misma línea, cada una en su talle: escaneadas o corregidas de a una', () => {
    const t = montar(fichaDos)
    t.hacer((c) => c.cambiarCantidadDevuelta('c', 2))
    t.hacer((c) => { c.llegoOtraParte(v(200, 2)) })
    expect(t.c.preguntaBikini).toMatchObject({ tipo: 'devuelve' })
    t.hacer((c) => { c.llegoOtraParte(v(200, 1)) })
    expect([vuelven(t.c), t.c.preguntaBikini]).toEqual([[['c', 1, 2, null], ['b', 2, 1, null], ['b', 1, 1, '2']], null])
    t.hacer((c) => c.corregirTalle('c', 2))
    expect(vuelven(t.c).slice(0, 2)).toEqual([['c', 1, 1, null], ['c', 2, 1, '1']])
    t.hacer((c) => c.corregirTalle(c.devueltas[1].clave, 1))
    expect(vuelven(t.c)[0]).toEqual(['c', 1, 2, null])
    expect(t.c.problemaBikini).toBeNull()
    expect(t.c.vuelve).toBe(99980)
    // La tabla de ERP › Caja cuenta por línea: saca lo último que entró de esa línea.
    t.hacer((c) => c.cambiarCantidadDeLinea('b', 1))
    expect(vuelven(t.c)).toEqual([['c', 1, 2, null], ['b', 2, 1, null]])
  })
})
