// Corregir el COBRO de un cambio de la Caja (Bruno 21-dic, la 33381): el servidor calcula el cobro con el MISMO núcleo de la Caja
// (⛔ lo manda el navegador), pide el PIN al Local y ⛔ a Administración, y la pantalla hace la misma cuenta.
import { describe, expect, it, vi } from 'vitest'
import { cobroNuevo, corregirCobroCambioErp } from '../api/_erp-cobro-cambio.js'
import { montoDelCambio } from '../components/erp/ventas/CorregirCobroCambio'
import { marcaDeCaja } from '../lib/caja/marcas.core.js'
import type { CobroDeCambio } from '../lib/erp/cliente'

const reglas = marcaDeCaja('zattia')!.reglasIniciales
const EFECTIVO = reglas.medios!.efectivo.normal
const ID = '5acca434-98b2-44aa-96aa-ed5448b31a5e'
const nuevas = [{ product_id: 2, importe: 25000 }]

/** El motor de mentira: la 33381 (diferencia $5.000, cobrada $4.300 en Efectivo) y lo que le piden escribir. */
function armar() {
  const escrito: Array<Record<string, unknown>> = []
  const motor = {
    cobroDeCambio: async () => ({ diferencia: 5000, bonificacion: 0, cobrado: 4300, cobros: [{ id: 'p1', medio: 'efectivo', cuenta: 'Efectivo', cuenta_cobro_id: 'c1', monto: 4300, base: 5000, porcentaje: 15 }] }),
    corregirCobroCambio: async (_db: unknown, e: Record<string, unknown>) => { escrito.push(e); return { ok: true, correccion: { ...e } } },
  }
  const db = {
    query: async (sql: string) => ({
      rows: sql.includes('cuenta_cobro') ? [{ id: 'c1', gn_cuenta_id: EFECTIVO }] : sql.includes('venta_linea') ? nuevas.map((n) => ({ ...n })) : [{ ocurrida_en: '2026-12-21T18:37:00Z' }],
    }),
  }
  const autorizar = vi.fn(async ({ pin }: { pin: string }) => (pin === '1234' ? { autoriza: { usuario: 'josefinabatter' } } : { status: 403, error: 'PIN incorrecto' }))
  const deps = { conMotor: (_m: string, _q: string, fn: (db: unknown) => unknown) => fn(db), reglas, motor, autorizar }
  return { escrito, deps, autorizar }
}
const pedido = (body: Record<string, unknown>, sinPin = true) => ({ marca: 'zattia', usuario: 'bruno', sinPin, body: { ventaId: ID, ref: 'r1', motivo: 'La diferencia no se cobró', ...body } })

describe('corregir el cobro de un cambio de la Caja', () => {
  it('la cuenta de la Caja: $5.000 en Efectivo son $4.300; la mitad bonificada, $2.100; toda, $0', () => {
    expect(cobroNuevo({ diferencia: 5000, bonificacion: 0, cuentaGn: EFECTIVO, reglas, nuevas })).toBe(4300)
    expect(cobroNuevo({ diferencia: 5000, bonificacion: 2500, cuentaGn: EFECTIVO, reglas, nuevas })).toBe(2100)
    expect(cobroNuevo({ diferencia: 5000, bonificacion: 5000, cuentaGn: EFECTIVO, reglas, nuevas })).toBe(0)
  })

  it('la pantalla hace la MISMA cuenta que el servidor', () => {
    const c: CobroDeCambio = { diferencia: 5000, bonificacion: 0, cobrado: 4300, pagos: [{ id: 'p1', medio: 'efectivo', cuenta: 'Efectivo', monto: 4300, cuentaGn: EFECTIVO }], nuevas, reglas, caja: null }
    for (const b of [0, 1000, 2500, 5000]) expect(montoDelCambio(c, 'efectivo', b)).toBe(cobroNuevo({ diferencia: 5000, bonificacion: b, cuentaGn: EFECTIVO, reglas, nuevas }))
    expect(montoDelCambio(c, 'transferencia', 0)).toBeNull() // cambiar la forma de pago, todavía ⛔
  })

  it('Administración: sin PIN; el cobro lo calcula el servidor', async () => {
    const { escrito, deps, autorizar } = armar()
    const r = await corregirCobroCambioErp(pedido({ bonificacion: 5000, monto: 999 }), deps)
    expect(r).toMatchObject({ ok: true, monto: 0 })
    expect(autorizar).not.toHaveBeenCalled()
    expect(escrito[0]).toMatchObject({ venta_id: ID, bonificacion: 5000, monto: 0, pago_id: 'p1', encargada: null })
  })

  it('el Local: con el PIN de la encargada, que queda en la corrección', async () => {
    const { escrito, deps } = armar()
    expect(await corregirCobroCambioErp(pedido({ bonificacion: 5000 }, false), deps)).toMatchObject({ status: 400, error: 'Falta el PIN de la encargada.' })
    expect(await corregirCobroCambioErp(pedido({ bonificacion: 5000, encargada: { persona: 'josefinabatter', pin: '0000' } }, false), deps)).toMatchObject({ status: 403 })
    expect(escrito).toHaveLength(0)
    const r = await corregirCobroCambioErp(pedido({ bonificacion: 2500, encargada: { persona: 'josefinabatter', pin: '1234' } }, false), deps)
    expect(r).toMatchObject({ ok: true, monto: 2100 })
    expect(escrito[0]).toMatchObject({ monto: 2100, encargada: 'josefinabatter' })
  })

  it('lo que ⛔ va, ⛔ escribe', async () => {
    const { escrito, deps } = armar()
    expect(await corregirCobroCambioErp(pedido({ bonificacion: 5001 }), deps)).toMatchObject({ status: 400 })
    expect(await corregirCobroCambioErp(pedido({ bonificacion: 100, motivo: ' ' }), deps)).toMatchObject({ status: 400, error: 'Falta el motivo.' })
    expect(await corregirCobroCambioErp(pedido({ bonificacion: 100, medio: 'transferencia' }), deps)).toMatchObject({ status: 409 })
    expect(await corregirCobroCambioErp(pedido({ bonificacion: 100 }), { ...deps, motor: {} })).toMatchObject({ status: 409, error: 'Todavía no disponible.' })
    expect(escrito).toHaveLength(0)
  })
})
