import { describe, expect, it } from 'vitest'
import { cobroDosMarcas, partesPorMarca, porQueSeparadas } from '../lib/caja/dos-marcas.core.js'
import { REGLAS_INICIALES, cobro, pagosDeMedio, renglones } from '../lib/caja/core.core.js'

const respuestas = { promoCreditoHoy: false, esDelBanco: true, seisCuotas: false }
const filasZ = renglones([{ product_id: 1, size_id: 1, cantidad: 1, precio: 41490 }])
const filasS = renglones([{ product_id: 2, size_id: 2, cantidad: 1, precio: 22090, linea: 'stunned', oferta: true }])
const partes = [{ linea: 'zattia', indices: [0], filas: filasZ }, { linea: 'stunned', indices: [1], filas: filasS }]

describe('Zattia y Stunned en un solo cobro', () => {
  it('separa por marca, primero Zattia, sin perder renglones', () => {
    expect(partesPorMarca(['stunned', 'zattia', 'stunned'])).toEqual([{ linea: 'zattia', indices: [1] }, { linea: 'stunned', indices: [0, 2] }])
    expect(partesPorMarca(['stunned'])).toHaveLength(1)
  })
  for (const medio of ['efectivo', 'transferencia', 'debito', 'credito'] as const) {
    it(`${medio}: cada marca paga lo mismo que cobrada sola, y el total es la suma`, () => {
      const solas = [filasZ, filasS].map((filas) => cobro({ filas, pagos: pagosDeMedio(medio, { filas, reglas: REGLAS_INICIALES, total: 63580, ...respuestas }), reglas: REGLAS_INICIALES, descuentoVenta: null }).total)
      const r = cobroDosMarcas({ partes, medio, reglas: REGLAS_INICIALES, respuestas })
      expect(r.partes.map((p) => p.c.total)).toEqual(solas)
      expect(r.c.total).toBe(solas[0] + solas[1])
    })
  }
  it('una marca en $0 no se cobra junta', () => {
    expect(() => cobroDosMarcas({ partes: [partes[0], { ...partes[1], descuentoVenta: { tipo: 'pesos', valor: 22090 } }], medio: 'efectivo', reglas: REGLAS_INICIALES, respuestas })).toThrow(/por|después/)
  })
  it('dice qué impide cobrarlas juntas', () => {
    expect(porQueSeparadas({})).toBeNull()
    expect(porQueSeparadas({ giftCard: true })).toContain('gift card')
  })
})
