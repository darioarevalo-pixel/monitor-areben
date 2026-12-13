import { describe, expect, it, vi } from 'vitest'
import { cuentaRealDeLaCaja } from '../api/_caja-motor.js'

/**
 * «Cambiar cuenta» (Bruno 13-dic): la venta entra al ERP con la ruta del local y DESPUÉS se corrige la cuenta REAL del cobro
 * de transferencia (`corregirMedioCobro`, la excepción `FUERA_DE_RUTA`), como se corrigió a mano el 131.
 */
describe('cuentaRealDeLaCaja', () => {
  const vigentes = [
    { id: 'p-efectivo', monto: 1000, medio: 'efectivo', cuenta_cobro_id: 'cc-efectivo' },
    { id: 'p-transf', monto: 22900, medio: 'transferencia', cuenta_cobro_id: 'cc-transf' },
  ]
  const correccion = () => ({
    pagosVigentes: vi.fn(async () => vigentes),
    corregirMedioCobro: vi.fn(async (_db: unknown, _e: Record<string, unknown>) => ({ ok: true })),
  })
  const venta = {
    usuario: 'cami',
    pagos: [{ cuenta: 12921, monto: 1000 }, { cuenta: 13015, monto: 22900, cuenta_real: 'real-dario' }],
    confirmacion: { titular: 'Darío Arévalo', banco: 'Galicia', autoriza: 'josefina' },
  }

  it('🔑 corrige SÓLO el cobro de transferencia, a la cuenta elegida, con quién y por qué', async () => {
    const c = correccion()
    await cuentaRealDeLaCaja({}, 'venta-1', venta, { correccion: c })
    expect(c.corregirMedioCobro).toHaveBeenCalledTimes(1)
    expect(c.corregirMedioCobro.mock.calls[0][1]).toEqual({
      venta_id: 'venta-1', pago_id: 'p-transf', medio: 'transferencia', cuenta: 'cc-transf', cuenta_real: 'real-dario',
      motivo: 'Cambiar cuenta (Caja): Darío Arévalo · Galicia · autorizó josefina', usuario: 'cami',
    })
  })

  it('sin «Cambiar cuenta» ⛔ toca nada', async () => {
    const c = correccion()
    expect(await cuentaRealDeLaCaja({}, 'venta-1', { pagos: [{ cuenta: 13015, monto: 22900 }] }, { correccion: c })).toEqual([])
    expect(c.pagosVigentes).not.toHaveBeenCalled()
  })

  it('🔴 si la corrección falla ⛔ lanza: la venta ya entró', async () => {
    const c = { ...correccion(), corregirMedioCobro: vi.fn(async () => { throw new Error('se cayó') }) }
    await expect(cuentaRealDeLaCaja({}, 'venta-1', venta, { correccion: c })).resolves.toEqual([])
  })
})
