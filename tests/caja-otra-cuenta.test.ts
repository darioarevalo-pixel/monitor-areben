import { describe, expect, it } from 'vitest'
import { REGLAS_INICIALES } from '@/lib/caja/core.core.js'
import { ESPERA_SALIDA_MS, aOtraCuenta, cuentaRealDe, mailAlerta, pasoLaEspera, titularDe, titularesDe } from '@/lib/caja/otra-cuenta.core.js'

/** Las cuentas reales tal como están en las dos bases (medido 13-dic, sólo lectura), más la «Terceros» que falta dar de alta. */
const REALES = [
  { id: 'areben-mp', titular: 'areben', nombre: 'Cuenta Corriente', banco: 'Mercado Pago', activa: true },
  { id: 'areben-pn', titular: 'areben', nombre: 'Cuenta Corriente', banco: 'Pago Nube Zattia', activa: true },
  { id: 'areben-brubank', titular: 'areben', nombre: 'Caja de Ahorro', banco: 'Brubank', activa: true },
  { id: 'dario-mp', titular: 'dario', nombre: 'Caja de Ahorro', banco: 'Mercado Pago', activa: true },
  { id: 'dario-galicia', titular: 'dario', nombre: 'Caja de Ahorro', banco: 'Galicia', activa: true },
  { id: 'bruno-galicia', titular: 'bruno', nombre: 'Caja de Ahorro', banco: 'Galicia', activa: true },
  { id: 'abogado', titular: 'tercero', nombre: 'Santiago Gómez (abogado)', banco: 'Mercado Pago', activa: true },
]

/** «Cambiar cuenta» (Bruno 12-oct; ventana nueva 10/13-dic): adónde fue la plata lo dice la cuenta REAL. */
describe('cuentaRealDe', () => {
  it('🔑 Areben Comercial ⇒ su Cuenta Corriente de MP · Darío ⇒ su Caja de Ahorro de MP', () => {
    expect(cuentaRealDe('areben', REALES)).toBe('areben-mp')
    expect(cuentaRealDe('dario', REALES)).toBe('dario-mp')
  })
  it('🔴 Terceros ⇒ la cuenta «Terceros»; sin darla de alta ⇒ null (⛔ la de un acreedor)', () => {
    expect(cuentaRealDe('terceros', REALES)).toBeNull()
    expect(cuentaRealDe('terceros', [...REALES, { id: 'terc', titular: 'tercero', nombre: 'Terceros', banco: null, activa: true }])).toBe('terc')
  })
  it('una cuenta inactiva ⛔ se usa', () => {
    expect(cuentaRealDe('dario', REALES.map((c) => ({ ...c, activa: c.id !== 'dario-mp' })))).toBeNull()
  })
})

describe('aOtraCuenta', () => {
  const pagos = [{ cuenta: 25868, monto: 5000 }, { cuenta: 13015, monto: 9000 }, { cuenta: 12921, monto: 1000 }]
  const payload = { items: [], payments: [{ account_id: 25868, amount: 5000 }, { account_id: 13015, amount: 9000 }, { account_id: 12921, amount: 1000 }] }
  it('🔑 cada pago de TRANSFERENCIA lleva la cuenta real elegida; el de efectivo ⛔', () => {
    const r = aOtraCuenta({ pagos, payload, titular: titularDe('areben', REGLAS_INICIALES)!, cuentaReal: 'areben-mp', reglas: REGLAS_INICIALES })
    expect(r.pagos.map((p: { cuenta_real?: string }) => p.cuenta_real ?? null)).toEqual(['areben-mp', 'areben-mp', null])
  })
  it('Darío con cuenta de GN en la tienda ⇒ la transferencia normal pasa a CG; la de oferta (25868) ⛔ cambia', () => {
    const r = aOtraCuenta({ pagos, payload, titular: titularDe('dario', REGLAS_INICIALES)!, cuentaReal: 'dario-mp', reglas: REGLAS_INICIALES })
    expect(r.pagos.map((p: { cuenta: number }) => p.cuenta)).toEqual([25868, 20595, 12921])
    expect(r.payload.payments.map((p: { account_id: number }) => p.account_id)).toEqual([25868, 20595, 12921])
  })
  it('Terceros ⛔ tiene cuenta de GN ⇒ la cuenta de cobro queda igual', () => {
    const r = aOtraCuenta({ pagos, payload, titular: titularDe('terceros', REGLAS_INICIALES)!, cuentaReal: 'terc', reglas: REGLAS_INICIALES })
    expect(r.pagos.map((p: { cuenta: number }) => p.cuenta)).toEqual([25868, 13015, 12921])
  })
  it('🔴 si las dos cuentas de GN tienen descuentos distintos ⇒ tira (el monto cambiaría)', () => {
    const reglas = { ...REGLAS_INICIALES, cuentas: { ...REGLAS_INICIALES.cuentas, 20595: { nombre: 'CG', descuento: 5 } } }
    expect(() => aOtraCuenta({ pagos, payload, titular: titularDe('dario', REGLAS_INICIALES)!, cuentaReal: 'dario-mp', reglas })).toThrow(/descuentos distintos/)
  })
  it('sin cuenta real, o sin pago por transferencia ⇒ tira', () => {
    expect(() => aOtraCuenta({ pagos, payload, titular: titularDe('areben', REGLAS_INICIALES)!, cuentaReal: '', reglas: REGLAS_INICIALES })).toThrow(/Falta la cuenta/)
    expect(() => aOtraCuenta({ pagos: [{ cuenta: 12921, monto: 1000 }], payload: null, titular: titularDe('areben', REGLAS_INICIALES)!, cuentaReal: 'x', reglas: REGLAS_INICIALES })).toThrow(/transferencia/)
  })
})

describe('titularDe', () => {
  it('🔑 las opciones son Areben Comercial, Darío y Terceros (Bruno 13-dic: Bruno sale)', () => {
    expect(titularesDe(REGLAS_INICIALES).map((t) => t.nombre)).toEqual(['Areben Comercial', 'Darío Arévalo', 'Terceros'])
    expect(titularDe('bruno', REGLAS_INICIALES)).toBeNull()
    expect(titularDe('pepe', null)).toBeNull()
  })
  it('la cuenta de GN es de la tienda: BDI es otra; sin cargar ⇒ null', () => {
    expect(titularDe('dario', { titulares: { dario: 20597 } })!.cuenta).toBe(20597)
    expect(titularDe('terceros', REGLAS_INICIALES)!.cuenta).toBeNull()
    expect(titularDe('areben', null)!.cuenta).toBeNull()
  })
})

describe('pasoLaEspera (los 10 s, Bruno 10/13-dic)', () => {
  it('bloqueado antes de los 10 s, libre después', () => {
    const creada = '2026-12-13T15:00:00.000Z'
    expect(ESPERA_SALIDA_MS).toBe(10_000)
    expect(pasoLaEspera(creada, Date.parse(creada) + 3_000)).toBe(false)
    expect(pasoLaEspera(creada, Date.parse(creada) + 10_000)).toBe(true)
  })
})

describe('mailAlerta', () => {
  const venta = { id: 'abcd1234-0000', total: 14000, erp_numero: 32700, creada_en: '2026-12-13T19:00:00.000Z', renglones: [{ nombre: 'TOP <b>', talle: 'M', cantidad: 1 }] }
  it('«Cambiar cuenta»: la cuenta elegida, la configurada, la encargada y la nota; escapa el html', () => {
    const m = mailAlerta({ que: 'cuenta', marca: 'ZATTIA', venta, configurada: 'Darío Arévalo', titular: titularDe('terceros', null), banco: 'Galicia', autoriza: 'josefina', por: 'cami', nota: 'pagó al novio' })
    expect(m.asunto).toBe('Caja ZATTIA · #32700 · Cambiar cuenta · $14.000')
    expect(m.texto).toMatch(/Cuenta: Terceros · Galicia \(configurada: Darío Arévalo\)/)
    expect(m.texto).toMatch(/Encargada: josefina/)
    expect(m.texto).toMatch(/Nota: pagó al novio/)
    expect(m.html).toContain('TOP &lt;b&gt;')
  })
  it('«Comprobante verificado»: sin pago avisa que sale otro mail a la hora; con pago lo dice', () => {
    const sin = mailAlerta({ que: 'comprobante', marca: 'BDI', venta, configurada: 'Areben Comercial', autoriza: 'mica', por: 'karen' })
    expect(sin.asunto).toMatch(/Comprobante verificado/)
    expect(sin.texto).toMatch(/en una hora/)
    const con = mailAlerta({ que: 'comprobante', marca: 'BDI', venta, configurada: 'Areben Comercial', autoriza: 'mica', por: 'karen', pago: { id: '194457763126', monto: 13900, cuando: '2026-12-13T19:00:30.000Z' } })
    expect(con.texto).toMatch(/Pago: \$13\.900 .* ····3126/)
    expect(con.texto).toMatch(/atado/)
  })
})
