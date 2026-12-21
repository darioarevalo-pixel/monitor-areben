import { describe, expect, it } from 'vitest'
import { descuentoDeLinea } from '@/lib/erp/ventas-lista.core.js'

// Reporte #45aa8d32 (Bruno, 19-dic): la venta 33219 de Zattia (Caja) mostraba «descuento $20» con un 20 % sobre $43.990.
describe('descuentoDeLinea', () => {
  it('una línea de la Caja (descuento guardado en %) da los pesos', () => {
    expect(descuentoDeLinea({ cantidad: 1, precio: 43990, importe: 35192, descuento: 20, rebaja: 0 } as never)).toBe(8798)
  })
  it('una línea del ERP a mano (descuento en pesos) da lo mismo', () => {
    expect(descuentoDeLinea({ cantidad: 2, precio: 10000, importe: 18000 })).toBe(2000)
  })
  it('la rebaja en pesos entra', () => {
    expect(descuentoDeLinea({ cantidad: 1, precio: 10000, importe: 9500 })).toBe(500)
  })
  it('sin descuento o con el precio redondeado para arriba, 0', () => {
    expect(descuentoDeLinea({ cantidad: 1, precio: 31490, importe: 31490 })).toBe(0)
    expect(descuentoDeLinea({ cantidad: 1, precio: 100, importe: 100.4 })).toBe(0)
  })
})
