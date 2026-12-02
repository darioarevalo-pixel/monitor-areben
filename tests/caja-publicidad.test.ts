import { describe, expect, it } from 'vitest'
import { REGLAS_INICIALES, cobro, renglones } from '@/lib/caja/core.core.js'
import { cobroConPublicidad, conSaldo, cubreTodo, descuentoDePublicidad, limpiarPublicidad, resumenDePublicidad } from '@/lib/caja/publicidad.core.js'
import { entradaDelMotor, entradaDelMotorErp } from '@/lib/caja/motor.core.js'

/**
 * «Publicidad» en el POS (Bruno, 25-nov): la persona y lo que tiene a favor, descontado del total. Si se lleva más, se cobra la
 * diferencia como en una venta; si se lleva menos, lo que sobra le queda a favor.
 */

const filas = renglones([{ product_id: 7, size_id: 8, cantidad: 1, precio: 24000 }, { product_id: 9, size_id: 1, cantidad: 1, precio: 18000 }])
const EFECTIVO = 12921

describe('lo que manda la pantalla', () => {
  it('limpia la persona y exige persona y monto', () => {
    expect(limpiarPublicidad({ persona: '  @mica   fotos ', aFavor: '30000' })).toEqual({ persona: '@mica fotos', aFavor: 30000 })
    expect(limpiarPublicidad(null)).toBeNull()
    expect(() => limpiarPublicidad({ persona: 'a', aFavor: 100 })).toThrow(/persona/)
    expect(() => limpiarPublicidad({ persona: 'Mica', aFavor: 0 })).toThrow(/a favor/)
    expect(() => limpiarPublicidad({ persona: 'x'.repeat(81), aFavor: 100 })).toThrow(/80/)
  })
})

describe('el cobro', () => {
  it('🔑 se lleva MÁS: lo a favor es el descuento a la venta y la diferencia paga como venta (con el % de la forma de pago)', () => {
    const p = { persona: 'Mica', aFavor: 30000 }
    const c = cobroConPublicidad({ filas, pagos: [{ cuenta: EFECTIVO }], reglas: REGLAS_INICIALES, publicidad: p })
    const igual = cobro({ filas, pagos: [{ cuenta: EFECTIVO }], reglas: REGLAS_INICIALES, descuentoVenta: { tipo: 'pesos', valor: 30000 } })
    expect(c).toEqual(igual)
    expect(c.aVenta).toBe(30000)
    expect(c.total).toBeLessThanOrEqual(12000)
    expect(resumenDePublicidad(p, c.aVenta)).toEqual({ persona: 'Mica', a_favor: 30000, usado: 30000, sobra: 0 })
  })

  it('🔑 se lleva MENOS: total $0, SIN forma de pago, y lo que sobra le queda a favor', () => {
    const p = { persona: 'Mica', aFavor: 50000 }
    expect(cubreTodo(p, filas)).toBe(true)
    const c = cobroConPublicidad({ filas, pagos: [], reglas: REGLAS_INICIALES, publicidad: p })
    expect(c).toMatchObject({ subtotal: 42000, aVenta: 42000, pagos: [], total: 0 })
    expect(resumenDePublicidad(p, c.aVenta)).toEqual({ persona: 'Mica', a_favor: 50000, usado: 42000, sobra: 8000 })
  })

  it('🔴 con todo a favor ⛔ se cobra con una forma de pago', () => {
    expect(() => cobroConPublicidad({ filas, pagos: [{ cuenta: EFECTIVO }], reglas: REGLAS_INICIALES, publicidad: { persona: 'Mica', aFavor: 42000 } })).toThrow(/no se cobra/)
  })

  it('el descuento se corta en el subtotal', () => {
    expect(descuentoDePublicidad({ aFavor: 90000 }, 42000)).toEqual({ tipo: 'pesos', valor: 42000 })
  })
})

describe('lo que queda', () => {
  const pub = { persona: 'Mica', a_favor: 50000, usado: 42000, sobra: 8000 }
  it('🔑 al ERP va en `detalle.publicidad` (el descuento con nombre)', () => {
    const fila = { id: 'v1', store: 'zattia', usuario: 'Sofi', creada_en: '2026-11-25T15:00:00Z', renglones: [], pagos: [], subtotal: 42000, total: 0, a_mano: { venta: 0, prendas: 0, precios: 0, publicidad: pub } }
    expect(entradaDelMotor(fila).detalle).toMatchObject({ publicidad: pub })
    expect(entradaDelMotorErp(fila, { marca: 'zattia', reglas: null }).detalle).toMatchObject({ publicidad: pub })
    expect(entradaDelMotor({ ...fila, a_mano: { venta: 0, prendas: 0, precios: 0 } }).detalle).not.toHaveProperty('publicidad')
  })

  it('«Publicidad con saldo»: sólo a las que les sobró, ⛔ anuladas ni descartadas, la más nueva primero', () => {
    const v = (id: string, sobra: number, extra = {}) => ({ id, estado: 'en_erp', creada_en: `2026-11-${id}T12:00:00Z`, a_mano: { publicidad: { ...pub, sobra } }, ...extra })
    const r = conSaldo([v('10', 500), v('12', 0), v('14', 300), v('15', 900, { anulada: true }), v('16', 100, { estado: 'descartada' }), { id: 'x', a_mano: null }])
    expect(r.map((x) => x.id)).toEqual(['14', '10'])
  })
})

// ── El canje de bikinis en el POS (Bruno, 1/2-dic, para el evento del 4/12) ──
import { aFavorDeCanje, bikinisDelCanje, bikinisDelTicket, canjeNoVaAlPos, personaDeCanje } from '@/lib/caja/publicidad.core.js'

describe('canje de bikinis en el POS', () => {
  // Dos bikinis (corpiño + bombacha cada una) y una remera: la bikini A vale 30.000 y la B 40.000.
  const items = [
    { conjunto: { variant_id: 10, n: 1 } }, { conjunto: { variant_id: 10, n: 2 } },
    { conjunto: { variant_id: 20, n: 1 } }, { conjunto: { variant_id: 20, n: 2 } },
    {},
  ]
  const filas = [
    { cantidad: 1, importe: 18000 }, { cantidad: 1, importe: 12000 },
    { cantidad: 1, importe: 25000 }, { cantidad: 1, importe: 15000 },
    { cantidad: 1, importe: 20000 },
  ]
  it('cada bikini vale la suma de sus partes, de la más cara a la más barata; la remera ⛔ cuenta', () => {
    expect(bikinisDelTicket(items, filas)).toEqual([40000, 30000])
  })
  it('🔑 lo a favor = las N bikinis más caras; lo demás se cobra', () => {
    expect(aFavorDeCanje(1, items, filas)).toEqual({ aFavor: 40000, lleva: 1 })
    expect(aFavorDeCanje(2, items, filas)).toEqual({ aFavor: 70000, lleva: 2 })
    // Acordó 3 y lleva 2: ⛔ queda plata a favor (es una cantidad de bikinis).
    expect(aFavorDeCanje(3, items, filas)).toEqual({ aFavor: 70000, lleva: 2 })
    expect(aFavorDeCanje(1, [{}], [{ cantidad: 1, importe: 20000 }])).toEqual({ aFavor: 0, lleva: 0 })
  })
  it('dos unidades de la misma bikini cuentan como dos', () => {
    const it2 = [{ conjunto: { variant_id: 10, n: 1 } }, { conjunto: { variant_id: 10, n: 2 } }]
    expect(bikinisDelTicket(it2, [{ cantidad: 2, importe: 36000 }, { cantidad: 2, importe: 24000 }])).toEqual([30000, 30000])
  })
  it('la parte sin su par ⛔ es una bikini', () => {
    expect(bikinisDelTicket([{ conjunto: { variant_id: 10, n: 1 } }, { conjunto: { variant_id: 10, n: 2 } }], [{ cantidad: 2, importe: 36000 }, { cantidad: 1, importe: 12000 }])).toEqual([30000])
  })
  it('qué canje se puede retirar en el POS', () => {
    const c = { store: 'zattia', estado: 'acuerdo', entregado_at: null, tope_tipo: 'unidades', tope_unidades: [{ cantidad: 2, descripcion: 'bikinis' }] }
    expect(bikinisDelCanje(c)).toBe(2)
    expect(canjeNoVaAlPos(c, 'zattia')).toBeNull()
    expect(canjeNoVaAlPos({ ...c, estado: 'enviada' }, 'zattia')).toBeNull()
    expect(canjeNoVaAlPos(c, 'bdi')).toMatch(/sólo de Zattia/)
    expect(canjeNoVaAlPos({ ...c, store: 'bdi' }, 'zattia')).toMatch(/otra marca/)
    expect(canjeNoVaAlPos({ ...c, entregado_at: '2026-12-04' }, 'zattia')).toMatch(/entregado/)
    expect(canjeNoVaAlPos({ ...c, estado: 'propuesta' }, 'zattia')).toMatch(/acordado/)
    expect(canjeNoVaAlPos({ ...c, tope_tipo: 'monto', tope_pvp: 50000 }, 'zattia')).toMatch(/bikinis/)
  })
  it('la persona del canje se lee con su @ y el número', () => {
    expect(personaDeCanje({ nombre: 'Mica', apellido: 'Pérez', instagram: 'micap' }, 'CJ-0120')).toBe('Mica Pérez (@micap) · CJ-0120')
    expect(personaDeCanje({ instagram: 'micap' }, 'CJ-0120')).toBe('@micap · CJ-0120')
  })
  it('con canje, la pantalla manda sólo el id', () => {
    expect(limpiarPublicidad({ canjeId: 120, persona: 'x', aFavor: 999999 })).toEqual({ persona: '', aFavor: 0, canjeId: 120 })
    expect(() => limpiarPublicidad({ canjeId: 'x' })).toThrow(/acordado/)
  })
})
