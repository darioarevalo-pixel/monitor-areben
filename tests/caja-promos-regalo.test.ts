import { describe, expect, it } from 'vitest'
import { aplicarPromos, normalizarPromos } from '@/lib/caja/promos.core.js'
import { REGLAS_INICIALES, cobro, renglones } from '@/lib/caja/core.core.js'

/**
 * Caja · la tote bag de regalo desde $139.990 (Bruno, 8-dic-2026). Oráculos a mano, antes del código:
 * - BIKINI $64.990 + TOP $42.990 + JEAN $49.990 = $157.970 ⇒ llega ⇒ la tote ($19.990) va a $0, el resto igual.
 * - El monto se mide a PRECIO DE LISTA (Bruno: «antes de las promos»): 2 × $75.000 con 20 % = $120.000 pagados,
 *   pero $150.000 de lista ⇒ gana igual.
 * - La tote ⛔ suma para el monto: $125.000 + tote $19.990 = $144.990 ⇒ ⛔ gana (faltan $14.990).
 * - Justo $139.990 ⇒ gana; $139.989 ⇒ ⛔.
 * - Dos totes en el ticket ⇒ UNA sola de regalo.
 */
const HOY = '2026-12-08'
const SIN_FERIA = new Set<number>()
const TOTES = [770, 780, 778, 776, 774, 772].map((id) => ({ id: 1000000000 + id, nombre: `TOTE ${id}` }))
const REGALO = { id: 'tote', nombre: 'Tote de regalo desde $139.990', tipo: 'regalo' as const, minimo: 139990, alcance: { tipo: 'productos' as const, productos: TOTES }, desde: '2026-12-08', hasta: '2026-12-31', activa: true }
const P20 = { id: 'p20', nombre: '20% todo', tipo: 'pct' as const, pct: 20, alcance: { tipo: 'todo' as const }, desde: '2026-12-01', hasta: null, activa: true }

let n = 0
const prenda = (precio: number, extra: Record<string, unknown> = {}) => ({ product_id: 500 + ++n, size_id: 1, cantidad: 1, precio, ...extra })
const tote = (i = 0, extra: Record<string, unknown> = {}) => ({ product_id: TOTES[i].id, size_id: TOTES[i].id + 1, cantidad: 1, precio: 19990, ...extra })
const correr = (items: object[], promos: object[] = [REGALO], feria = SIN_FERIA, hoy = HOY) =>
  aplicarPromos({ items: items as never, promos: normalizarPromos(promos), feriaIds: feria, hoy })
const rebajas = (r: ReturnType<typeof aplicarPromos>) => r.items.map((it) => (it.rebaja && it.rebaja.tipo === 'pesos' ? it.rebaja.valor : 0))

describe('regalo por compra mayor a — la tote bag (Bruno 8-dic)', () => {
  it('la compra del diseño ($157.970) se gana la tote, y la tote va a $0', () => {
    const r = correr([prenda(64990), prenda(42990), prenda(49990), tote(2)])
    expect(rebajas(r)).toEqual([0, 0, 0, 19990])
    expect(r.items[3]).toMatchObject({ regalo: true, promos: ['Tote de regalo desde $139.990'] })
    expect(r.regalos).toEqual([{ id: 'tote', nombre: 'Tote de regalo desde $139.990', minimo: 139990, productos: TOTES, gana: true, falta: 0, enTicket: true }])
    // Y el cobro: la tote no suma nada; con efectivo (−15 %) el total es el de las prendas.
    const filas = renglones(r.items)
    expect(filas[3].importe).toBe(0)
    const c = cobro({ filas, pagos: [{ cuenta: 13015 }], reglas: REGLAS_INICIALES, descuentoVenta: null })
    expect(c.total).toBe(cobro({ filas: renglones([prenda(64990), prenda(42990), prenda(49990)]), pagos: [{ cuenta: 13015 }], reglas: REGLAS_INICIALES, descuentoVenta: null }).total)
  })

  it('se gana aunque todavía no haya tote en el ticket: es la señal para abrir el aviso', () => {
    const r = correr([prenda(100000), prenda(40000)])
    expect(r.regalos[0]).toMatchObject({ gana: true, enTicket: false })
    expect(rebajas(r)).toEqual([0, 0])
  })

  it('el monto se mide ANTES de las promos (a precio de lista)', () => {
    const r = correr([prenda(75000), prenda(75000), tote()], [REGALO, P20])
    expect(r.regalos[0].gana).toBe(true)
    // La tote es el regalo, y el 20 % ⛔ la toca: va sólo a las prendas.
    expect(rebajas(r)).toEqual([15000, 15000, 19990])
  })

  it('la tote ⛔ suma para el monto', () => {
    const r = correr([prenda(125000), tote()])
    expect(r.regalos[0]).toMatchObject({ gana: false, falta: 14990, enTicket: false })
    expect(rebajas(r)).toEqual([0, 0])
    expect(r.items[1]).not.toHaveProperty('regalo')
  })

  it('el borde: justo $139.990 gana, un peso menos no', () => {
    expect(correr([prenda(139990), tote()]).regalos[0].gana).toBe(true)
    expect(correr([prenda(139989), tote()]).regalos[0]).toMatchObject({ gana: false, falta: 1 })
  })

  it('dos totes: UNA sola de regalo', () => {
    const r = correr([prenda(150000), tote(0), tote(1)])
    expect(rebajas(r)).toEqual([0, 19990, 0])
    const dosIguales = correr([prenda(150000), tote(0, { cantidad: 2 })])
    expect(rebajas(dosIguales)).toEqual([0, 19990])
  })

  it('una prenda de oferta cuenta para el monto a su precio; una tote con descuento a mano ⛔ es regalo', () => {
    const f = prenda(150000)
    expect(correr([f, tote()], [REGALO], new Set([f.product_id])).regalos[0].gana).toBe(true)
    const r = correr([prenda(150000), tote(0, { rebaja: { tipo: 'pct', valor: 10 } })])
    expect(r.regalos[0]).toMatchObject({ gana: true, enTicket: false })
  })

  it('fuera de fecha ⛔ existe', () => {
    expect(correr([prenda(150000), tote()], [REGALO], SIN_FERIA, '2027-01-01').regalos).toEqual([])
  })

  it('normalizar: pide el monto y los productos', () => {
    expect(() => normalizarPromos([{ ...REGALO, minimo: 0 }])).toThrow(/monto/)
    expect(() => normalizarPromos([{ ...REGALO, alcance: { tipo: 'todo' } }])).toThrow(/productos que puede elegir/)
    expect(normalizarPromos([REGALO])[0]).toMatchObject({ tipo: 'regalo', minimo: 139990 })
  })
})
