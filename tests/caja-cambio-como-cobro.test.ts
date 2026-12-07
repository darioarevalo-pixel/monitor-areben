/**
 * El cambio es un COBRO (Bruno 7-dic): lo que se lleva se VENDE como una venta normal —con las promos del día— y lo que devuelve es
 * una forma de cobro a su lista. Oráculos a mano:
 * - 2ª unidad al 10 % sobre dos remeras de $10.000 ⇒ se lleva $19.000; devuelve una de $10.000 ⇒ diferencia $9.000.
 * - Promo de compra «$5.000 desde $50.000» sobre $60.000 ⇒ se lleva $55.000.
 * - Sin promos ⇒ lo mismo que `renglones()` (lo de antes).
 */
import { describe, it, expect } from 'vitest'
import { cobroDelCambio, diferenciaDeCambioSuelto, nuevasDelCambio } from '../lib/erp/venta.core.js'
import { REGLAS_INICIALES, renglones } from '../lib/caja/core.core.js'

const HOY = '2026-12-07'
const base = { desde: '2026-12-01', hasta: null, activa: true, alcance: { tipo: 'todo' as const } }
const segunda = { ...base, id: 's', nombre: '2ª al 10%', tipo: 'segunda_unidad' as const, pct: 10 }
const compra = { ...base, id: 'm', nombre: '$5.000 desde $50.000', tipo: 'monto_minimo' as const, minimo: 50000, pesos: 5000 }
const R = (promos: unknown[]) => ({ ...REGLAS_INICIALES, promos }) as typeof REGLAS_INICIALES
const remera = (product_id: number, precio = 10000, cantidad = 1) => ({ product_id, size_id: 1, cantidad, precio })

describe('lo que se lleva, vendido con las promos del día', () => {
  it('la 2ª unidad al 10 % cuenta en el cambio y achica la diferencia', () => {
    const { nuevas } = nuevasDelCambio({ items: [remera(1), remera(2)], reglas: R([segunda]), hoy: HOY })
    expect(nuevas.reduce((s, n) => s + n.importe, 0)).toBe(19000)
    expect(nuevas.some((n) => n.promos?.includes('2ª al 10%'))).toBe(true)
    // Devuelve una remera de $10.000 (su lista): la forma de cobro.
    expect(diferenciaDeCambioSuelto({ devueltas: [{ precio: 10000, cantidad: 1 }], nuevas })).toBe(9000)
  })
  it('la promo de compra se reparte entre lo que se lleva', () => {
    const { nuevas, venta } = nuevasDelCambio({ items: [remera(1, 40000), remera(2, 20000)], reglas: R([compra]), hoy: HOY })
    expect(venta).toEqual({ nombre: '$5.000 desde $50.000', pesos: 5000 })
    expect(nuevas.reduce((s, n) => s + n.importe, 0)).toBe(55000)
    for (const n of nuevas) expect(n.importe).toBe(Math.round((n.cantidad * n.precio - n.rebaja) * 100) / 100)
  })
  it('sin promos del día, lo mismo que antes', () => {
    const items = [remera(1, 12990), remera(2, 24990, 2)]
    expect(nuevasDelCambio({ items, reglas: R([]), hoy: HOY }).nuevas.map((n) => n.importe)).toEqual(renglones(items).map((n) => n.importe))
  })
  it('una promo que ya venció ⛔ cuenta', () => {
    const vieja = { ...segunda, desde: '2026-11-01', hasta: '2026-11-30' }
    expect(nuevasDelCambio({ items: [remera(1), remera(2)], reglas: R([vieja]), hoy: HOY }).nuevas.reduce((s, n) => s + n.importe, 0)).toBe(20000)
  })
})

describe('la diferencia se cobra como una venta', () => {
  it('varios pagos: una parte en efectivo y el resto con otra forma de pago, cada una con su descuento', () => {
    const r = cobroDelCambio({ diferencia: 9000, pagos: [{ cuenta: 12921, base: 4000 }, { cuenta: 20196 }], reglas: REGLAS_INICIALES, nuevas: [{ product_id: 1, importe: 19000 }] as never }) as { pagos: Array<{ cuenta: number; base: number; porcentaje: number }> }
    expect(r.pagos.map((p) => p.cuenta)).toEqual([12921, 20196])
    expect(r.pagos.reduce((s, p) => s + p.base, 0)).toBe(9000)
    expect(r.pagos[0].porcentaje).toBe(15)
  })
})
