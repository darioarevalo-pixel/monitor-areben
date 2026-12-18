import { describe, expect, it } from 'vitest'
import { CUENTA_GIFT, REGLAS_INICIALES, cobro, exigirFeria, pagosDeMedio, renglones } from '@/lib/caja/core.core.js'
import { cobroConGift, filasConGift, promosSinGift, repartirUso } from '@/lib/caja/gift-cobro.core.js'
import { resumenTurno } from '@/lib/caja/cierre.core.js'
import { armarTicket, type DatosTicket } from '@/lib/caja/ticket'

/** Gift card en el cobro (Darío y Bruno, 13-dic). Los números están hechos a mano: efectivo 15 %, redondeo a $100. */
const EFECTIVO = 12921, EFECTIVO_OFERTA = 25867
const fila = (product_id: number, precio: number) => ({ product_id, size_id: 1, cantidad: 1, precio })
const A = 'GC1111111111H', B = 'GC22222222222'
// El producto 9 está en oferta.
const reglas = { ...REGLAS_INICIALES, feriaProductos: [{ id: 9, nombre: 'En oferta' }] } as unknown as Parameters<typeof cobro>[0]['reglas']
type Canje = { codigo: string; monto: number }
const pagar = (items: ReturnType<typeof fila>[], canjes: Canje[], descuentoVenta: { tipo: 'pesos'; valor: number; sinFeria?: boolean } | null = null) => {
  const filas = renglones(items)
  const resto = filasConGift({ filas, usado: canjes.reduce((s, x) => s + x.monto, 0), reglas, descuentoVenta })
  const pagos = resto.cubre ? [] : pagosDeMedio('efectivo', { filas: resto.filas, reglas, total: 0, promoCreditoHoy: false, esDelBanco: true, seisCuotas: false })
  if (!resto.cubre) exigirFeria({ filas: resto.filas, pagos, reglas })
  return cobroConGift({ filas, canjes, resto, pagos, reglas })
}
const cierra = (c: ReturnType<typeof pagar>) => {
  expect(Math.round(c.pagos.reduce((s, p) => s + p.base, 0) * 100) / 100).toBe(c.subtotal)
  expect(Math.round(c.pagos.reduce((s, p) => s + p.monto, 0) * 100) / 100).toBe(c.total)
  expect(c.pagos.reduce((s, p) => s + (p.rebaja || 0), 0)).toBe(c.aVenta)
}

describe('gift card · el cobro', () => {
  it('tapa primero la oferta: $10.000 en oferta + $20.000 a lista con $10.000 ⇒ el 15 % entero sobre los $20.000', () => {
    const c = pagar([fila(9, 10000), fila(7, 20000)], [{ codigo: A, monto: 10000 }])
    expect(c.pagos.map((p) => [p.cuenta, p.monto])).toEqual([[CUENTA_GIFT, 10000], [EFECTIVO, 17000]])
    cierra(c)
  })
  it('tapa media oferta: lo que queda de oferta sigue en su cuenta, sin %', () => {
    const c = pagar([fila(9, 10000), fila(7, 20000)], [{ codigo: A, monto: 4000 }])
    expect(c.pagos.map((p) => [p.cuenta, p.monto])).toEqual([[CUENTA_GIFT, 4000], [EFECTIVO_OFERTA, 6000], [EFECTIVO, 17000]])
    cierra(c)
  })
  it('dos tarjetas que cubren todo, con una promo de compra de $3.000 y un precio que no es redondo', () => {
    const uso = repartirUso([{ codigo: A, saldo: 5000 }, { codigo: B, saldo: 90000 }], 22490)
    expect(uso.map((x) => x.monto)).toEqual([5000, 17490])
    const c = pagar([fila(7, 25490)], uso, { tipo: 'pesos', valor: 3000, sinFeria: true })
    expect(c.total).toBe(22490) // ⛔ redondea
    cierra(c)
  })
  it('con promo de compra y diferencia en efectivo', () => {
    const c = pagar([fila(7, 30000)], [{ codigo: A, monto: 17000 }], { tipo: 'pesos', valor: 3000, sinFeria: true })
    expect(c.pagos.map((p) => p.monto)).toEqual([17000, 8500]) // 30.000 − 3.000 − 17.000 = 10.000 − 15 %
    cierra(c)
  })
  it('las promos ⛔ ven la gift card y los renglones vuelven en orden', () => {
    const items = [{ id: 1 }, { gift: A }, { id: 2 }]
    const r = promosSinGift(items, (p) => ({ items: p.map((x: object) => ({ ...x, promo: true })), venta: null }))
    expect(r.items).toEqual([{ id: 1, promo: true }, { gift: A }, { id: 2, promo: true }])
  })
})

describe('gift card · el cierre de caja', () => {
  it('lo cargado cuenta por su forma de pago; lo usado ⛔ suma al total', () => {
    const v = (id: string, total: number, pagos: object[], renglones: object[] = []) => ({ id, estado: 'en_erp', total, creada_en: '2026-12-18T15:00:00Z', pagos, renglones })
    const r = resumenTurno({
      turno: { fondo: 1000 }, movs: [], reglas, nombres: {}, cobrosGN: [], cobrosERP: [], anuladasGN: [],
      ventas: [
        v('1', 85000, [{ cuenta: EFECTIVO, monto: 85000 }], [{ gift: '····111H', precio: 100000 }]),
        v('2', 28500, [{ cuenta: CUENTA_GIFT, monto: 20000 }, { cuenta: EFECTIVO, monto: 8500 }]),
      ],
    })
    expect(r.total).toBe(93500)
    expect(r.efectivo.esperado).toBe(94500)
    expect(r.porForma.map((f) => f.nombre)).toEqual(['Efectivo'])
    expect(r.gift).toEqual({ usadas: 1, usado: 20000, vendidas: 1, cargado: 100000 })
  })
})

describe('gift card · el ticket', () => {
  it('dice el saldo, hasta cuándo vale y cuánto se pagó con ella', () => {
    const t: DatosTicket = {
      numero: 5, id: '3f1c2b9e-6a4d-4c1e-9b7a-2d5e8f0a1b3c', renglones: [{ nombre: 'Top', talle: 'M', cantidad: 1, precio: 30000, importe: 30000 }], subtotal: 30000,
      pagos: [{ cuenta: CUENTA_GIFT, porcentaje: 0, descuento: 0, redondeo: 0, monto: 20000 }, { cuenta: EFECTIVO, porcentaje: 15, descuento: 1500, redondeo: 0, monto: 8500 }],
      total: 28500, nombreCuenta: () => '', pagaCon: null, politica: null, giftCards: [{ fin: '····111H', que: 'usada', monto: 20000, saldo: 80000, vence: '2027-12-18' }],
    }
    const txt = armarTicket(t, Date.parse('2026-12-18T15:00:00Z'), (s) => [s]).ops.flatMap((o) => (o.k === 'txt' ? [o.txt] : [])).join('|')
    expect(txt).toContain('Pagado con gift card|$20.000|Pagado con otra forma|$8.500')
    expect(txt).toContain('GIFT CARD ····111H|Usado|$20.000|Saldo|$80.000|Válida hasta el 18/12/2027')
  })
})
