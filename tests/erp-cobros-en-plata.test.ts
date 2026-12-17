import { describe, expect, it } from 'vitest'
import { cobrosEnPlata } from '../api/_erp-ventas.js'

/** Lo que «Corregir cuenta del cobro» manda de vuelta: los pagos vigentes que son plata, con el medio que acepta el motor REAL. */
describe('cobrosEnPlata', () => {
  it('deja sólo la plata que entró, con su medio aunque el pago viejo no lo diga', async () => {
    const pago = (o: object) => ({ id: 'p', monto: 100, medio: null, cuenta_real_id: 'r', cuenta_cobro_id: 'c', cuenta: 'X', cuenta_medio: 'otro', ...o })
    const rows = [
      pago({ id: 'transf', medio: 'transferencia', cuenta_medio: 'transferencia' }),
      pago({ id: 'viejo', cuenta: 'Mercado Pago', cuenta_real_id: null }),
      pago({ id: 'saldo', cuenta_medio: 'saldo' }), pago({ id: 'cuenta', cuenta_medio: 'cuenta' }), pago({ id: 'entrega', cuenta_medio: 'entrega' }),
      pago({ id: 'vuelto', medio: 'efectivo', cuenta_medio: 'efectivo', monto: -50 }),
    ]
    const r = await cobrosEnPlata({ query: async () => ({ rows }) }, 'v1')
    expect(r).toEqual([
      { id: 'transf', monto: 100, medio: 'transferencia', cuenta: 'c', cuentaReal: 'r' },
      { id: 'viejo', monto: 100, medio: 'mp', cuenta: 'c', cuentaReal: null },
    ])
  })
})
