/**
 * El CAMBIO con la ventana nueva de «Validar transferencia» (Bruno 10/13-dic, Tablero 2529: «El cambio, igual que la venta»).
 * El cambio ⛔ se guarda mientras espera: cada salida viaja en el pedido del cambio y el servidor la valida y registra igual que la
 * venta de la Caja. Lo que ⛔ se ve si falla: un «Comprobante verificado» que sale antes de los 10 s o sin PIN (la «salida fácil»),
 * un «Cambiar cuenta» que deja la plata en la cuenta de la ruta (el 131), uno a otra cuenta con el pago SÍ en Mercado Pago (#32342),
 * «Varios pagos» que ⛔ reclama los pagos, o que el mail a Darío y Bruno ⛔ sale.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { REGLAS_INICIALES } from '../lib/caja/core.core.js'

type Fila = Record<string, unknown>
const tablas: Record<string, Fila[]> = {}
let cuentasReales: Fila[] = []
let pagosMp: Array<{ id: string; monto: number; cuando: string; origen: string }> = []

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    from: (tabla: string) => {
      const filtros: Array<(f: Fila) => boolean> = []
      const q = {
        select: () => q,
        eq: (c: string, v: unknown) => { filtros.push((f) => String(f[c]) === String(v)); return q },
        in: (c: string, vs: unknown[]) => { filtros.push((f) => vs.map(String).includes(String(f[c]))); return q },
        not: () => q,
        gte: () => q,
        limit: () => q,
        order: () => q,
        range: () => q,
        maybeSingle: async () => ({ data: (tablas[tabla] || []).filter((f) => filtros.every((x) => x(f)))[0] ?? null, error: null }),
        then: (ok: (r: { data: Fila[]; error: null }) => unknown) => Promise.resolve({ data: (tablas[tabla] || []).filter((f) => filtros.every((x) => x(f))), error: null }).then(ok),
      }
      return q
    },
  }),
}))

vi.mock('pg', () => ({
  default: {
    Client: class {
      async connect() {}
      async end() {}
      async query(sql: string) {
        if (/from erp_corte/.test(sql)) return { rows: [{ linea: 'stunned', instante: '2026-10-28T23:00:00Z' }] }
        if (/from cuenta_real/.test(sql)) return { rows: cuentasReales }
        return { rows: [] }
      }
    },
  },
}))

const registrarCambio = vi.fn()
const verificarPin = vi.fn()
const mails: Array<{ asunto: string; texto: string }> = []
vi.mock('../motor/venta/registrar.mjs', () => ({ registrarCambio: (...a: unknown[]) => registrarCambio(...a) }))
vi.mock('../motor/stock/pin.mjs', () => ({ verificarPin: (...a: unknown[]) => verificarPin(...a) }))
vi.mock('../api/_caja-reglas.js', () => ({ reglasGuardadas: async () => REGLAS_INICIALES, reglasDeHoy: async () => REGLAS_INICIALES, feriaDeCampanias: async () => ({}) }))
vi.mock('../api/_pagos-recibidos.js', () => ({
  usosDe: async () => [{ cuenta_id: 1, desde: '2026-10-01T00:00:00Z' }],
  pagosDelDia: async () => ({ pagos: pagosMp }),
  cuentasDe: async () => ({ enUso: { nombre: 'Mercado Pago de Darío' } }),
}))
vi.mock('../lib/mailer/aviso.core.js', () => ({
  pedirAvisoInterno: async (_m: unknown, x: { asunto: string; texto: string }) => { mails.push(x); return { ok: true, enviados: ['a@b'] } },
}))

process.env.DATABASE_URL_ZATTIA = 'postgres://u:p@127.0.0.1:5432/z'
process.env.ZATTIA_SUPABASE_URL = 'https://z.example'
process.env.ZATTIA_SUPABASE_SERVICE_KEY = 'k'
process.env.SUPABASE_URL = 'https://b.example'
process.env.SUPABASE_SERVICE_ROLE_KEY = 'k'
process.env.SUPABASE_SERVICE_KEY = 'k'
process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://b.example'

const { cambiarVentaPropia } = await import('../api/_erp.js')

const AHORA = Date.parse('2026-12-13T15:00:00Z')
const ID = '0f8fad5b-d9cb-469f-a165-708677289501'
/** Devuelve la remera Stunned de la venta 30930 de GN ($ 10.000) y se lleva otra de $ 20.000: paga la diferencia por transferencia. */
const pedir = (extra: object = {}) => cambiarVentaPropia({
  marca: 'zattia', usuario: 'Cajera',
  body: {
    id: ID, gnVentaId: '30930', devueltas: [{ productId: 1, sizeId: 10, cantidad: 1, sku: 'STU-1-S' }],
    items: [{ product_id: 3, size_id: 10, cantidad: 1, precio: 20000, sku: 'STU-3-S' }], pagos: [{ cuenta: 13015 }], desde: new Date(AHORA).toISOString(), ...extra,
  },
}) as Promise<{ status?: number; error?: string; ok?: boolean; esperando?: boolean; espera?: number; mail?: unknown; recientes?: unknown[]; cuentaMp?: string }>
const encargada = { persona: 'Jose', pin: '1234' }
const mp = () => registrarCambio.mock.calls[0][1].detalle?.mp

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(AHORA + 11_000))
  registrarCambio.mockReset()
  registrarCambio.mockResolvedValue({ ok: true, venta: { id: 'c1', numero: 501 }, a_favor: 0, saldo: null, nc_pendiente: false, ya_existia: false })
  verificarPin.mockReset()
  verificarPin.mockResolvedValue({ ok: true, usuario: 'jose' })
  mails.length = 0
  pagosMp = []
  cuentasReales = [
    { id: 'r-dario', titular: 'dario', nombre: 'Caja de Ahorro', banco: 'Mercado Pago', activa: true },
    { id: 'r-areben', titular: 'areben', nombre: 'Cuenta Corriente', banco: 'Mercado Pago', activa: true },
  ]
  tablas.productos = [{ id: 1, sku: 'STU-1', proveedor: null }, { id: 3, sku: 'STU-3', proveedor: null }]
  tablas.inventario = [{ product_id: 1, size_id: 10, sku: 'STU-1-S' }, { product_id: 3, size_id: 10, sku: 'STU-3-S' }]
  tablas.ventas = [{ id: 30930, number: 30930, date_sale: '2026-12-10', total_price: 10000, client_name: 'Ana', sale_state: 'Confirmada' }]
  tablas.venta_detalles = [{ sale_id: 30930, product_id: 1, size_id: 10, size: 'S', product_name: 'Remera Stunned', quantity: 1, unit_price: 10000, total: 10000 }]
  tablas.caja_venta = []
  tablas.caja_venta_mp = []
})

afterEach(() => { vi.useRealTimers() })

describe('el cambio espera la transferencia con la ventana de la venta', () => {
  it('sin salida espera, con la cuenta que mira; la lista larga sólo si la pide', async () => {
    const r = await pedir()
    expect(r).toMatchObject({ ok: true, esperando: true, cuentaMp: 'Mercado Pago de Darío' })
    expect(registrarCambio).not.toHaveBeenCalled()
  })

  it('«Comprobante verificado»: ⛔ antes de los 10 s; después, con PIN, registra y manda el mail', async () => {
    vi.setSystemTime(new Date(AHORA + 3_000))
    expect(await pedir({ salida: { tipo: 'comprobante', encargada } })).toMatchObject({ status: 409, error: 'Esperá unos segundos.' })
    expect(verificarPin).not.toHaveBeenCalled()
    vi.setSystemTime(new Date(AHORA + 11_000))
    const r = await pedir({ salida: { tipo: 'comprobante', encargada, nota: 'lo vi', operacion: '9988' } })
    expect(r).toMatchObject({ ok: true, mail: { a: ['a@b'] } })
    expect(mp()).toMatchObject({ cruce: 'comprobante', autoriza: 'jose', nota: 'lo vi', operacion: '9988' })
    expect(mails[0].asunto).toMatch(/^Caja ZATTIA · Cambio #501 · Comprobante verificado/)
    expect(mails[0].texto).toMatch(/no sale el mail de la hora/)
  })

  it('«Comprobante verificado» con el pago elegido (aunque ⛔ sea del monto) lo ata', async () => {
    pagosMp = [{ id: '777', monto: 9500, cuando: new Date(AHORA + 5_000).toISOString(), origen: 'mp' }]
    const r = await pedir({ salida: { tipo: 'comprobante', encargada, pago: '777' } })
    expect(r).toMatchObject({ ok: true })
    expect(mp()).toMatchObject({ cruce: 'comprobante', pago_id: '777' })
  })

  it('PIN incorrecto ⛔ registra', async () => {
    verificarPin.mockResolvedValue({ ok: false, error: { codigo: 'PIN_INCORRECTO', mensaje: 'PIN incorrecto' } })
    expect(await pedir({ salida: { tipo: 'comprobante', encargada } })).toMatchObject({ status: 403, error: 'PIN incorrecto' })
    expect(registrarCambio).not.toHaveBeenCalled()
    expect(mails).toHaveLength(0)
  })

  it('«Cambiar cuenta» a Darío: el cobro de transferencia lleva su cuenta REAL fuera de ruta', async () => {
    const r = await pedir({ salida: { tipo: 'cuenta', encargada, titular: 'dario', banco: 'Brubank' } })
    expect(r).toMatchObject({ ok: true })
    const pagos = registrarCambio.mock.calls[0][1].pagos
    expect(pagos.find((p: { cuenta: number }) => p.cuenta === 13015)).toMatchObject({ cuenta_real: 'r-dario', fuera_de_ruta: true })
    expect(mp()).toMatchObject({ cruce: 'otra_cuenta', titular: 'Darío Arévalo', cuenta_real: 'r-dario', banco: 'Brubank', autoriza: 'jose' })
    expect(mails[0].asunto).toMatch(/Cambiar cuenta/)
  })

  // 🔴 Stunned #172 (23-dic): CG está apagada en Stunned ⇒ el motor contestaba CUENTA_DESCONOCIDA con la plata ya adentro.
  it('la transferencia a «Transferencia CG» (20595) entra al ERP como «Transferencia» (13015), igual que la venta', async () => {
    const espera = (await pedir({ pagos: [{ cuenta: 20595 }] })).espera as number
    expect(espera).toBeGreaterThan(0)
    pagosMp = [{ id: '999', monto: espera, cuando: new Date(AHORA + 5_000).toISOString(), origen: 'mp' }]
    expect(await pedir({ pagos: [{ cuenta: 20595 }] })).toMatchObject({ ok: true })
    const e = registrarCambio.mock.calls[0][1]
    expect(e.marca).toBe('stunned')
    expect(e.pagos).toMatchObject([{ cuenta: 13015, monto: espera }])
  })

  it('«Cambiar cuenta» con CG: la cuenta traducida y la cuenta REAL elegida', async () => {
    expect(await pedir({ pagos: [{ cuenta: 20595 }], salida: { tipo: 'cuenta', encargada, titular: 'dario' } })).toMatchObject({ ok: true })
    expect(registrarCambio.mock.calls[0][1].pagos).toMatchObject([{ cuenta: 13015, cuenta_real: 'r-dario', fuera_de_ruta: true }])
  })

  it('«Cambiar cuenta» a Terceros sin la cuenta real dada de alta ⛔ registra', async () => {
    expect(await pedir({ salida: { tipo: 'cuenta', encargada, titular: 'terceros' } })).toMatchObject({ status: 409, error: expect.stringMatching(/Todavía no disponible/) })
    expect(registrarCambio).not.toHaveBeenCalled()
  })

  it('«Cambiar cuenta» con un pago del monto SÍ en Mercado Pago ⛔: que lo elija (#32342)', async () => {
    pagosMp = [{ id: '888', monto: 20000 - 10000, cuando: new Date(AHORA + 5_000).toISOString(), origen: 'mp' }]
    const espera = (await pedir()).espera as number
    pagosMp = [{ id: '888', monto: espera, cuando: new Date(AHORA + 5_000).toISOString(), origen: 'mp' }]
    const r = await pedir({ salida: { tipo: 'cuenta', encargada, titular: 'dario' } })
    // Con el pago justo del monto, el cruce lo toma solo o pide elegir; nunca sale «a otra cuenta».
    expect(r.ok && registrarCambio.mock.calls.length ? mp().cruce : r.error).not.toBe('otra_cuenta')
  })

  it('«Varios pagos»: suma los de la clienta y quedan reclamados en el cambio', async () => {
    const espera = (await pedir()).espera as number
    pagosMp = [
      { id: 'a1', monto: espera - 100, cuando: new Date(AHORA + 2_000).toISOString(), origen: 'mp' },
      { id: 'a2', monto: 100, cuando: new Date(AHORA + 4_000).toISOString(), origen: 'banco' },
    ]
    const r = await pedir({ salida: { tipo: 'varios', pagos: ['a1', 'a2'] } })
    expect(r).toMatchObject({ ok: true })
    expect(mp()).toMatchObject({ cruce: 'varios', pagos: ['a1', 'a2'] })
    expect(mails).toHaveLength(0)
  })

  it('una salida en un cambio que ⛔ espera transferencia se rechaza', async () => {
    expect(await pedir({ pagos: [{ cuenta: REGLAS_INICIALES.medios.efectivo.normal }], salida: { tipo: 'comprobante', encargada } })).toMatchObject({ status: 409 })
    expect(registrarCambio).not.toHaveBeenCalled()
  })
})

describe('⏳ más de 30 días desde la venta (Bruno 24-dic: aparece bloqueada y se activa con PIN)', () => {
  const SALIDA = { salida: { tipo: 'comprobante', encargada } }
  const PIN = { fueraDePlazo: true, pin: '1234', pinPersona: 'Jose' }
  it('el día 30 entra sin PIN; el 31 ⛔', async () => {
    tablas.ventas[0].date_sale = '2026-11-13'
    expect(await pedir(SALIDA)).toMatchObject({ ok: true })
    expect(registrarCambio.mock.calls[0][1].detalle?.fuera_de_plazo).toBeUndefined()
    registrarCambio.mockClear()
    tablas.ventas[0].date_sale = '2026-11-12'
    expect(await pedir(SALIDA)).toMatchObject({ status: 409, error: 'Pasaron más de 30 días: necesita el PIN de la encargada.' })
    expect(registrarCambio).not.toHaveBeenCalled()
  })
  it('con el PIN de la encargada entra, queda quién autorizó y ⛔ autoriza otra cosa', async () => {
    tablas.ventas[0].date_sale = '2026-10-01'
    expect(await pedir({ ...SALIDA, ...PIN })).toMatchObject({ ok: true })
    expect(registrarCambio.mock.calls[0][1].detalle).toMatchObject({ fuera_de_plazo: { autoriza: 'jose' } })
    expect(registrarCambio.mock.calls[0][1].autoriza).toBeUndefined()
  })
  it('con el PIN mal, o sin PIN, ⛔ entra', async () => {
    tablas.ventas[0].date_sale = '2026-10-01'
    expect((await pedir({ ...SALIDA, fueraDePlazo: true })).status).toBe(400)
    verificarPin.mockResolvedValue({ ok: false, error: { codigo: 'PIN_INCORRECTO', mensaje: 'PIN incorrecto' } })
    expect(await pedir({ ...SALIDA, ...PIN })).toMatchObject({ status: 403 })
    expect(registrarCambio).not.toHaveBeenCalled()
  })
})
