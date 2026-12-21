/**
 * «Bonificar la diferencia» del cambio en la Caja (Bruno 21-dic: «hacer 100% de descuento en la diferencia», PIN de la encargada y
 * motivo obligatorio). Lo que no se ve si falla: una bonificación que deja centavos sin repartir (el motor ve una diferencia y pide
 * pago ⇒ 409), un renglón que queda en negativo, o un cambio bonificado que llega sin PIN o sin motivo.
 */
import { describe, it, expect } from 'vitest'
import { bonificarNuevas, leerCambiar } from '../lib/erp/venta.core.js'

const id = '11111111-1111-4111-8111-111111111111'
const venta = '22222222-2222-4222-8222-222222222222'
const L1 = '33333333-3333-4333-8333-333333333333'
const base = { id, ventaId: venta, devueltas: [{ lineaId: L1, cantidad: 1 }], items: [{ product_id: 5, size_id: 6, cantidad: 1, precio: 50000 }] }

describe('bonificarNuevas', () => {
  it('baja la diferencia ENTERA de lo que se lleva, a centavos, y la suma a la rebaja', () => {
    const r = bonificarNuevas([{ importe: 30000, rebaja: 0 }, { importe: 20000.01, rebaja: 100 }], 12345.67)
    const total = r.reduce((s, n) => s + n.importe, 0)
    expect(Math.round(total * 100) / 100).toBe(Math.round((50000.01 - 12345.67) * 100) / 100)
    expect(r[1].rebaja).toBeGreaterThan(100)
    expect(r.every((n) => n.importe >= 0)).toBe(true)
  })
  it('toda la compra: cada renglón queda en $0', () => {
    expect(bonificarNuevas([{ importe: 1000 }, { importe: 333.33 }], 1333.33).map((n) => n.importe)).toEqual([0, 0])
  })
  it('⛔ sin diferencia ni más que lo que se lleva', () => {
    expect(() => bonificarNuevas([{ importe: 1000 }], 0)).toThrow(/No hay diferencia/)
    expect(() => bonificarNuevas([{ importe: 1000 }], 1000.5)).toThrow(/pasa/)
  })
  it('un renglón en $0 (la tote de regalo) ⛔ recibe parte', () => {
    expect(bonificarNuevas([{ importe: 0 }, { importe: 500 }], 200)).toEqual([{ importe: 0 }, { importe: 300, rebaja: 200 }])
  })
})

describe('leerCambiar con bonificar', () => {
  it('pide motivo y PIN de la encargada', () => {
    expect(leerCambiar({ ...base, bonificar: { motivo: '' } }).error).toMatch(/motivo/)
    expect(leerCambiar({ ...base, bonificar: { motivo: 'Clienta habitual' } }).error).toMatch(/PIN/)
    const ok = leerCambiar({ ...base, bonificar: { motivo: ' Clienta habitual ' }, pin: '1234', pinPersona: 'jose' })
    expect(ok.error).toBeUndefined()
    expect(ok).toMatchObject({ bonificar: { motivo: 'Clienta habitual' }, pin: { persona: 'jose', pin: '1234' } })
  })
  it('⛔ con forma de pago, saldo o desestimar', () => {
    const pin = { pin: '1234', pinPersona: 'jose' }
    expect(leerCambiar({ ...base, ...pin, bonificar: { motivo: 'xxx' }, pagos: [{ cuenta: 9 }] }).error).toMatch(/forma de pago/)
    expect(leerCambiar({ ...base, ...pin, bonificar: { motivo: 'xxx' }, desestimar: true }).error).toMatch(/desestimar/)
  })
  it('sin bonificar, igual que antes', () => {
    expect(leerCambiar(base)).toMatchObject({ bonificar: null, pin: null })
  })
})
