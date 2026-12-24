import { describe, expect, it } from 'vitest'
import { preguntaCajaDeHoy, vistaDelAjuste } from '@/lib/erp/ajuste-cierre.core.js'
import { cuentasParaElegir, seOfreceLaForma } from '@/lib/erp/venta.core.js'

/** El cierre que se ajusta al corregir (Bruno 24-dic), con la caja 129 de Zattia y la venta #33423 ($10.200 en efectivo). */
const Z129 = { codigo: 'Z-0129', abierta: false, esperado: 836800, contado: 825100, efectivo: 10200, hoy: 'Z-0134' }

describe('vistaDelAjuste', () => {
  it('Efectivo → Transferencia: baja el esperado y el faltante', () => {
    expect(vistaDelAjuste(Z129, 0)).toEqual({ codigo: 'Z-0129', mueve: -10200, esperado: { antes: 836800, despues: 826600 }, diferencia: { antes: -11700, despues: -1500 } })
  })
  it('a Efectivo: sube el esperado', () => {
    expect(vistaDelAjuste({ ...Z129, efectivo: 0 }, 10200)?.diferencia.despues).toBe(-21900)
  })
  it('⛔ nada con la caja abierta, sin cambio de efectivo, sin caja o sin elegir', () => {
    expect(vistaDelAjuste({ ...Z129, abierta: true, contado: null }, 0)).toBeNull()
    expect(vistaDelAjuste(Z129, 10200)).toBeNull()
    expect(vistaDelAjuste(null, 0)).toBeNull()
    expect(vistaDelAjuste(Z129, null)).toBeNull()
  })
})

describe('preguntaCajaDeHoy', () => {
  it('sólo si vuelve la plata de una venta en efectivo de una caja cerrada', () => {
    expect(preguntaCajaDeHoy(Z129, 'plata')).toBe(true)
    expect(preguntaCajaDeHoy(Z129, 'saldo')).toBe(false)
    expect(preguntaCajaDeHoy({ ...Z129, abierta: true }, 'plata')).toBe(false)
    expect(preguntaCajaDeHoy({ ...Z129, efectivo: 0 }, 'plata')).toBe(false)
    expect(preguntaCajaDeHoy(null, 'plata')).toBe(false)
  })
})

describe('cuentasParaElegir', () => {
  const cuentas = [{ banco: 'Mercado Pago', nombre: 'Caja de Ahorro' }, { banco: 'Areben', nombre: 'Efectivo' }]
  it('a Transferencia ⛔ ofrece «Areben · Efectivo»; a Efectivo sí', () => {
    expect(cuentasParaElegir(cuentas, 'transferencia')).toEqual([cuentas[0]])
    expect(cuentasParaElegir(cuentas, 'efectivo')).toEqual(cuentas)
  })
})

describe('seOfreceLaForma', () => {
  it('⛔ la que ya tiene; Transferencia sí (para corregir la cuenta); con varios cobros, todas', () => {
    expect(seOfreceLaForma('efectivo', [{ medio: 'efectivo' }])).toBe(false)
    expect(seOfreceLaForma('debito', [{ medio: 'efectivo' }])).toBe(true)
    expect(seOfreceLaForma('transferencia', [{ medio: 'transferencia' }])).toBe(true)
    expect(seOfreceLaForma('efectivo', [{ medio: 'efectivo' }, { medio: 'debito' }])).toBe(true)
  })
})
