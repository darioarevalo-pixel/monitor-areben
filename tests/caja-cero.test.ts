/**
 * La venta en $0 de la Caja (Bruno 21-dic: «no me deja vender en cero pesos»; PIN de la encargada y motivo obligatorio). Lo que no
 * se ve si falla: `cobro()` corta con «Pago 1: queda en $0», una venta con algo a pagar que se registra sin cobrar, o un motivo vacío.
 */
import { describe, it, expect } from 'vitest'
import { cobro, REGLAS_INICIALES, renglones } from '../lib/caja/core.core.js'
import { cobroEnCero, leerCero, notaConCero } from '../lib/caja/cero.core.js'

const filas = renglones([{ product_id: 1, size_id: 2, cantidad: 1, precio: 30000 }, { product_id: 3, size_id: 4, cantidad: 2, precio: 10000 }])
const reglas = REGLAS_INICIALES

describe('cobroEnCero', () => {
  it('el descuento a mano al 100 % deja la venta en $0, sin pagos (antes: «Pago 1: queda en $0»)', () => {
    const cuenta = Object.keys(reglas.cuentas)[0]
    expect(() => cobro({ filas, pagos: [{ cuenta: Number(cuenta) }], reglas, descuentoVenta: { tipo: 'pct', valor: 100 } })).toThrow(/\$0/)
    expect(cobroEnCero({ filas, reglas, descuentoVenta: { tipo: 'pct', valor: 100 } })).toEqual({ subtotal: 50000, aVenta: 50000, pagos: [], total: 0, descuentoVenta: 50000 })
    expect(cobroEnCero({ filas, reglas, descuentoVenta: { tipo: 'pesos', valor: 50000 } })?.total).toBe(0)
  })
  it('cada producto con su descuento al 100 % también', () => {
    const f = renglones([{ product_id: 1, size_id: 2, cantidad: 1, precio: 30000, rebaja: { tipo: 'pct', valor: 100 } }])
    expect(cobroEnCero({ filas: f, reglas, descuentoVenta: null })).toMatchObject({ subtotal: 0, total: 0, pagos: [] })
  })
  it('⛔ si queda algo a pagar (va por el cobro de siempre)', () => {
    expect(cobroEnCero({ filas, reglas, descuentoVenta: { tipo: 'pct', valor: 99 } })).toBeNull()
    expect(cobroEnCero({ filas, reglas, descuentoVenta: null })).toBeNull()
    expect(cobroEnCero({ filas: [], reglas, descuentoVenta: null })).toBeNull()
  })
})

describe('leerCero y la nota', () => {
  it('el motivo es obligatorio', () => {
    expect(leerCero(undefined)).toBeNull()
    expect(leerCero({ motivo: ' ' })).toEqual({ error: 'Escribí el motivo.' })
    expect(leerCero({ motivo: ' Regalo de cumpleaños ' })).toEqual({ motivo: 'Regalo de cumpleaños' })
  })
  it('la nota de la ficha lleva el motivo y quién autorizó, después de la de la cajera', () => {
    expect(notaConCero({ motivo: 'Regalo', autoriza: 'jose' }, null)).toBe('Venta en $0 · Motivo: Regalo · Autorizó: jose')
    expect(notaConCero({ motivo: 'Regalo', autoriza: 'jose' }, 'Paga Darío')).toBe('Paga Darío\nVenta en $0 · Motivo: Regalo · Autorizó: jose')
  })
})
