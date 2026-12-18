import { describe, expect, it } from 'vitest'
import { CUENTA_GIFT, CUENTA_SALDO, REGLAS_INICIALES, cobro, nombreParaTicket, pagosDeMedio, renglones } from '@/lib/caja/core.core.js'
import { cobroConGift, filasConGift, leerSaldo } from '@/lib/caja/gift-cobro.core.js'
import { resumenTurno } from '@/lib/caja/cierre.core.js'
import { entradaDelMotorErp } from '@/lib/caja/motor.core.js'

/** 💳 Saldo a favor por DNI en el cobro, junto con la gift card (Bruno 18-dic, «Gift card o DNI»). Efectivo 15 %, redondeo a $100. */
const EFECTIVO = 12921
const fila = (product_id: number, precio: number) => ({ product_id, size_id: 1, cantidad: 1, precio })
const A = 'GC1111111111H'
const reglas = { ...REGLAS_INICIALES, feriaProductos: [{ id: 9, nombre: 'En oferta' }] } as unknown as Parameters<typeof cobro>[0]['reglas']
const pagar = (items: ReturnType<typeof fila>[], canjes: { codigo: string; monto: number }[], saldo: number) => {
  const filas = renglones(items)
  const resto = filasConGift({ filas, usado: canjes.reduce((s, x) => s + x.monto, 0) + saldo, reglas, descuentoVenta: null })
  const pagos = resto.cubre ? [] : pagosDeMedio('efectivo', { filas: resto.filas, reglas, total: 0, promoCreditoHoy: false, esDelBanco: true, seisCuotas: false })
  return cobroConGift({ filas, canjes, saldo, resto, pagos, reglas })
}

describe('saldo a favor · el cobro', () => {
  it('paga a lista como la gift card y el resto lleva el % de la forma de pago', () => {
    const c = pagar([fila(7, 30000)], [], 10000)
    expect(c.pagos.map((p) => [p.cuenta, p.monto])).toEqual([[CUENTA_SALDO, 10000], [EFECTIVO, 17000]])
    expect(c.total).toBe(27000)
  })
  it('con gift card: primero la tarjeta, después el saldo, y cubren todo', () => {
    const c = pagar([fila(7, 30000)], [{ codigo: A, monto: 20000 }], 10000)
    expect(c.pagos.map((p) => [p.cuenta, p.monto])).toEqual([[CUENTA_GIFT, 20000], [CUENTA_SALDO, 10000]])
    expect(c.total).toBe(30000)
  })
  it('⛔ compra una gift card y pide el DNI', () => {
    expect(() => leerSaldo({ items: [{ gift: A }], saldo: { doc: '30111222', monto: 1000 } })).toThrow('Una gift card no se paga con saldo a favor.')
    expect(() => leerSaldo({ items: [], saldo: { doc: '12', monto: 1000 } })).toThrow('Falta el DNI')
    expect(leerSaldo({ items: [], saldo: { doc: '30.111.222', monto: 1000 } })).toEqual({ doc: '30111222', monto: 1000 })
    expect(nombreParaTicket(CUENTA_SALDO, null)).toBe('Saldo a favor')
  })
})

describe('saldo a favor · el cierre y el motor', () => {
  it('lo pagado con saldo ⛔ suma al total ni al efectivo', () => {
    const r = resumenTurno({
      turno: { fondo: 1000 }, movs: [], reglas, nombres: {}, cobrosGN: [], cobrosERP: [], anuladasGN: [],
      ventas: [{ id: '1', estado: 'en_erp', total: 27000, creada_en: '2026-12-18T15:00:00Z', renglones: [], pagos: [{ cuenta: CUENTA_SALDO, monto: 10000 }, { cuenta: EFECTIVO, monto: 17000 }] }],
    } as never)
    expect(r.total).toBe(17000)
    expect(r.saldoFavor).toEqual({ usos: 1, usado: 10000 })
  })
  it('la venta lleva la clienta por DNI al motor', () => {
    const v = { id: 'x', store: 'zattia', renglones: [], pagos: [{ cuenta: CUENTA_SALDO, monto: 10000 }], subtotal: 10000, total: 10000, creada_en: '2026-12-18T15:00:00Z', payload: { saldo: { doc: '30111222', monto: 10000, nombre: 'Ana' } } }
    const e = entradaDelMotorErp(v, { marca: 'zattia', reglas: null }) as { cliente?: object; pagos: { cuenta: number }[] }
    expect(e.cliente).toEqual({ doc: '30111222', nombre: 'Ana' })
    expect(e.pagos[0].cuenta).toBe(CUENTA_SALDO)
  })
})
