import { describe, expect, it } from 'vitest'
import { cuentaDeDescuentos, estadoDeDescuentos, paraElMotor, PROMO_COMPRA } from '@/lib/erp/descuento-venta.core.js'
import { CUENTA_GIFT } from '@/lib/caja/core.core.js'

// La venta de la Caja: SERENA $20.000 y 2 REMERA a $10.000 con la promo «2x» ($2.000) ⇒ $38.000; Efectivo −15 % ⇒ $32.300.
const venta = { tipo: 'venta', origen: 'caja', estado: 'confirmada' }
const lineas = [
  { n: 1, sku: 'SER-M', cantidad: 1, precio: 20000, importe: 20000, descuento: 0, rebaja: 0 },
  { n: 2, sku: 'REM-M', cantidad: 2, precio: 10000, importe: 18000, descuento: 0, rebaja: 2000 },
]
const caja = {
  renglones: [
    { product_id: 1, size_id: 10, cantidad: 1, precio: 20000, descuento: 0, rebaja: 0, importe: 20000 },
    { product_id: 2, size_id: 20, cantidad: 2, precio: 10000, descuento: 0, rebaja: 2000, importe: 18000, promos: ['2x'] },
  ],
  pagos: [{ cuenta: 11, base: 38000, rebaja: 0, porcentaje: 15, descuento: 5700, redondeo: 0, monto: 32300 }],
  a_mano: { venta: 0, prendas: 0 },
}
const estado = () => {
  const r = estadoDeDescuentos({ venta, lineas, caja, ultimo: null, paso: 100 })
  if (!('estado' in r) || !r.estado) throw new Error(r.motivo)
  return r.estado
}

describe('los descuentos de una venta de la Caja (Editar, etapa 3)', () => {
  it('sin cambios da exactamente lo cobrado', () => {
    const k = cuentaDeDescuentos(estado())
    expect([k.subtotal, k.total]).toEqual([38000, 32300])
    expect(k.pagos).toEqual([{ base: 38000, rebaja: 0, porcentaje: 15, descuento: 5700, redondeo: 0, monto: 32300, cuenta: 11 }])
    expect(paraElMotor(estado(), k).lineas).toEqual([])
  })

  it('apagar la promo y sacar la forma de pago: $40.000; al motor va sólo la REMERA', () => {
    const e = estado()
    expect(e.promos).toEqual([{ id: '2x', nombre: '2x', lineas: [2] }])
    const k = cuentaDeDescuentos(e, { promosApagadas: ['2x'], forma: false })
    expect([k.subtotal, k.total]).toEqual([40000, 40000])
    const m = paraElMotor(e, k)
    expect(m.lineas).toEqual([{ n: 2, descuento: 0, rebaja: 0, importe: 20000 }])
    expect(m.pagos).toEqual([{ base: 40000, rebaja: 0, porcentaje: 0, descuento: 0, redondeo: 0, monto: 40000 }])
    expect(m.estado).toMatchObject({ forma: false, venta: null, promosApagadas: ['2x'] })
  })

  it('el descuento a mano REEMPLAZA a la promo del producto', () => {
    const k = cuentaDeDescuentos(estado(), { manos: { 2: { tipo: 'pct', valor: 10 } } })
    expect(k.lineas[1]).toMatchObject({ descuento: 10, rebaja: 0, promo: 0, importe: 18000 })
    expect(paraElMotor(estado(), k).lineas).toEqual([{ n: 2, descuento: 10, rebaja: 0, importe: 18000 }])
  })

  it('descuento a la venta: antes del % de la forma de pago, y el redondeo de la Caja', () => {
    const k = cuentaDeDescuentos(estado(), { venta: { tipo: 'pct', valor: 10 } })
    // 38.000 − 3.800 = 34.200; −15 % = 29.070 ⇒ 29.100.
    expect(k.aVenta).toBe(3800)
    expect(k.pagos[0]).toMatchObject({ base: 38000, rebaja: 3800, descuento: 5130, redondeo: 30, monto: 29100 })
  })

  it('un precio nuevo deja la promo en pesos y rehace el % de la forma de pago', () => {
    const k = cuentaDeDescuentos(estado(), { precios: { 1: 30000 } })
    expect(k.subtotal).toBe(48000)
    expect(k.total).toBe(40800)
    expect(paraElMotor(estado(), k).lineas).toEqual([])
  })

  it('la promo de compra se apaga; el descuento a mano a la venta la reemplaza', () => {
    const conCompra = { ...caja, pagos: [{ cuenta: 11, base: 38000, rebaja: 1000, porcentaje: 15, descuento: 5550, redondeo: 50, monto: 31500 }] }
    const r = estadoDeDescuentos({ venta, lineas, caja: conCompra, ultimo: null, paso: 100 })
    const e = 'estado' in r ? r.estado! : null
    expect(e?.compra).toEqual({ id: PROMO_COMPRA, nombre: 'Promo de compra', valor: 1000 })
    expect(cuentaDeDescuentos(e).total).toBe(31500)
    expect(cuentaDeDescuentos(e, { promosApagadas: [PROMO_COMPRA] }).total).toBe(32300)
    expect(cuentaDeDescuentos(e, { venta: { tipo: 'pesos', valor: 2000 } }).aVenta).toBe(2000)
  })

  it('dos pagos: la base en la proporción de la venta, el último se lleva el resto', () => {
    const dos = { ...caja, pagos: [{ cuenta: 11, base: 19000, rebaja: 0, descuento: 2850, redondeo: 50, monto: 16200 }, { cuenta: 12, base: 19000, rebaja: 0, descuento: 0, redondeo: 0, monto: 19000 }] }
    const r = estadoDeDescuentos({ venta, lineas, caja: dos, ultimo: null, paso: 100 })
    const e = 'estado' in r ? r.estado! : null
    expect(cuentaDeDescuentos(e).total).toBe(35200)
    const k = cuentaDeDescuentos(e, { promosApagadas: ['2x'] })
    expect(k.pagos.map((p) => p.base)).toEqual([20000, 20000])
    expect(k.pagos.map((p) => p.monto)).toEqual([17000, 20000])
  })

  it('lo elegido en la última corrección es el punto de partida', () => {
    const r = estadoDeDescuentos({ venta, lineas: [lineas[0], { ...lineas[1], importe: 20000, rebaja: 0 }], caja, paso: 100,
      ultimo: { forma: false, venta: null, promosApagadas: ['2x'], manos: { 1: { tipo: 'pct', valor: 10 } } } })
    const e = 'estado' in r ? r.estado! : null
    expect(e).toMatchObject({ forma: false, promosApagadas: ['2x'] })
    expect(e?.lineas[0].mano).toEqual({ tipo: 'pct', valor: 10 })
  })

  it('dice por qué ⛔ se puede', () => {
    const motivo = (x: Partial<Parameters<typeof estadoDeDescuentos>[0]>) => {
      const r = estadoDeDescuentos({ venta, lineas, caja, ultimo: null, paso: 100, ...x })
      return 'motivo' in r ? r.motivo : null
    }
    expect(motivo({ venta: { ...venta, origen: 'tn' } })).toMatch(/Caja/)
    expect(motivo({ venta: { ...venta, tipo: 'cambio' } })).toMatch(/venta original/)
    expect(motivo({ caja: { ...caja, a_mano: { publicidad: { persona: 'x' } } } })).toMatch(/Publicidad/)
    expect(motivo({ caja: { ...caja, pagos: [{ ...caja.pagos[0], cuenta: CUENTA_GIFT }] } })).toMatch(/gift card/)
    expect(motivo({ caja: null })).toMatch(/cobro de la Caja/)
    expect(motivo({})).toBeNull()
  })
})
