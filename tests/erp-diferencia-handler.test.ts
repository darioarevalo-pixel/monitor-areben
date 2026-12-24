// `api/_erp-diferencia.js` (Bruno 14/16-dic): el pago se vuelve a leer y a chequear contra lo que ya tomó cualquier venta, el PIN va al
// final, la devolución deja la tarea de Administración y el cron conecta solo. Motor, Mercado Pago y base simulados.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  diferenciaDe: vi.fn(), cobrarDiferencia: vi.fn(), conectarPago: vi.fn(), descartarPago: vi.fn(), editarDiferencia: vi.fn(), editarMotivo: vi.fn(),
  pedirDevolucion: vi.fn(), registrarDevolucion: vi.fn(), dejarSaldo: vi.fn(), hayDiferencias: vi.fn(async () => true), cuentaDeForma: vi.fn(() => ({ id: 'c-tr' })),
}))
const h = vi.hoisted(() => ({ alertas: vi.fn(async (..._a: unknown[]) => [{ titulo: 'x' }]), abrir: vi.fn(async (..._a: unknown[]) => ({ ok: true })), cerrar: vi.fn(async (..._a: unknown[]) => ({ ok: true })) }))
vi.mock('../motor/venta/diferencia.mjs', () => m)
vi.mock('../api/_erp-alerta-sin-stock.js', () => ({ alertasSinStock: h.alertas }))
vi.mock('../api/_erp-tarea-devolucion.js', () => ({ abrirTareaDiferencia: h.abrir, cerrarTareaDiferencia: h.cerrar }))

import { accionDeDiferencia, conectarDiferencias, pagoDeCorreccion, pagosDeCorreccion, pagosDeLaDiferencia, ventasConPagoPosible } from '../api/_erp-diferencia.js'

const V = '11111111-1111-1111-1111-111111111111'
const CAMBIO = '2026-12-16T15:00:00.000Z'
const pagoMp = (id: string, monto: number, cuando = '2026-12-16T15:05:00.000Z') => ({ id, monto, cuando, origen: 'mp' })
const base = { estado: 'a_cobrar', pendiente: 1800, bruto: 2000, bonificacion: 0, forma: 'Transferencia', editable: true, cambio: { id: 'k', en: CAMBIO }, cobros: [], descartados: [], eventos: [], favor: null }
let filas: Record<string, unknown>[]
let pagos: ReturnType<typeof pagoMp>[]
let tomados: Map<string, string | null>
const db = { query: vi.fn(async (sql: string) => {
  if (sql.includes('from venta_diferencia_vigente')) return { rows: filas }
  if (sql.includes('select numero::text')) return { rows: [{ numero: '34999', marca: 'bdi', deposito: 'deposito_minorista' }] }
  if (sql.includes('having sum')) return { rows: [{ id: 'c-pn', nombre: 'Pago Nube', medio: 'transferencia', marca: 'bdi' }] }
  return { rows: [] }
}) }
const autorizar = vi.fn(async (..._a: unknown[]): Promise<Record<string, unknown>> => ({ autoriza: { usuario: 'jime' } }))
const mail = vi.fn(async (..._a: unknown[]) => {})
const deps = {
  conMotor: async (_m: string, _q: string, fn: (d: typeof db) => unknown) => fn(db), autorizar, mail,
  leerPagos: async () => pagos, leerTomados: async () => tomados, esperandoEnCaja: async () => [] as number[],
}
const hacer = (accion: string, body: Record<string, unknown>) => accionDeDiferencia({ accion, body: { marca: 'bdi', ventaId: V, ref: 'dif-12345678', ...body }, usuario: 'Lorena' }, deps)

beforeEach(() => {
  vi.clearAllMocks()
  filas = []; pagos = [pagoMp('194', 1800)]; tomados = new Map()
  m.diferenciaDe.mockResolvedValue(base)
  for (const f of [m.cobrarDiferencia, m.conectarPago, m.descartarPago, m.editarDiferencia, m.registrarDevolucion, m.dejarSaldo]) f.mockResolvedValue({ ok: true, cobrado: 1800 })
  autorizar.mockResolvedValue({ autoriza: { usuario: 'jime' } })
})

describe('el pago de una corrección a Transferencia (Bruno 23-dic)', () => {
  const venta = (v: object | null) => ({ ...deps, conMotor: async (_m: string, _q: string, fn: (d: unknown) => unknown) => fn(dbDe(v)) })
  const dbDe = (v: object | null) => ({ query: async () => ({ rows: v ? [v] : [] }) })
  const v = { numero: '33395', marca: 'zattia', ocurrida_en: CAMBIO }
  const id = { marca: 'zattia', id: V }
  it('la lista: el suyo ⛔ figura tomado, el de otra sí', async () => {
    pagos = [pagoMp('194195', 1800), pagoMp('194196', 1800)]; tomados = new Map([['194195', '#33395'], ['194196', '#33400']])
    const r = await pagosDeCorreccion({ ...id, monto: '1800' }, venta(v)) as { pagos: { id: string; tomado: boolean }[] }
    expect(Object.fromEntries(r.pagos.map((p) => [p.id, !!p.tomado]))).toEqual({ 194195: false, 194196: true })
    expect(await pagosDeCorreccion({ ...id, monto: '1800' }, venta(null))).toMatchObject({ status: 404 })
    expect(await pagosDeCorreccion({ ...id, monto: undefined }, venta(v))).toMatchObject({ status: 400 })
  })
  it('elegirlo: libre o propio pasa; el de otra ⛔', async () => {
    pagos = [pagoMp('194195', 1800)]
    const pedir = () => pagoDeCorreccion(dbDe(v), { ...id, pagoId: '194195', monto: 1800 }, deps)
    expect(await pedir()).toMatchObject({ pago: { id: '194195', monto: 1800 } })
    tomados = new Map([['194195', '#33395']])
    expect(await pedir()).toMatchObject({ pago: { id: '194195' } })
    tomados = new Map([['194195', 'BDI #35000']])
    expect(await pedir()).toMatchObject({ status: 409, codigo: 'PAGO_TOMADO' })
  })
})

describe('cobrar', () => {
  it('con el pago elegido: va el de Mercado Pago, ⛔ lo que mandó el navegador', async () => {
    const r = await hacer('diferencia-cobrar', { forma: 'Transferencia', monto: 1800, pago: '194' })
    expect(r).toMatchObject({ ok: true })
    expect(m.cobrarDiferencia.mock.calls[0][1]).toMatchObject({ venta_id: V, usuario: 'Lorena', ref: 'dif-12345678', forma: 'Transferencia', monto: 1800, pago: { id: '194', monto: 1800, origen: 'Mercado Pago' } })
    expect(autorizar).not.toHaveBeenCalled()
  })
  it('el pago que ya es de otra venta, de cualquier marca, ⛔ se cobra', async () => {
    tomados = new Map([['194', 'Zattia #32790']])
    expect(await hacer('diferencia-cobrar', { forma: 'Transferencia', monto: 1800, pago: '194' })).toEqual({ status: 409, error: 'Ese pago ya está en la venta Zattia #32790.', codigo: 'PAGO_TOMADO' })
    expect(m.cobrarDiferencia).not.toHaveBeenCalled()
  })
  it('⛔ sin pago ni encargada; con el PIN mal ⛔ se cobra; con el PIN bien, va el mail', async () => {
    expect(await hacer('diferencia-cobrar', { forma: 'Transferencia', monto: 1800 })).toMatchObject({ status: 400 })
    autorizar.mockResolvedValueOnce({ status: 403, error: 'PIN incorrecto' })
    expect(await hacer('diferencia-cobrar', { forma: 'Transferencia', monto: 1800, encargada: { persona: 'jime', pin: '0000' } })).toMatchObject({ status: 403 })
    expect(m.cobrarDiferencia).not.toHaveBeenCalled()
    await hacer('diferencia-cobrar', { forma: 'Transferencia', monto: 1800, encargada: { persona: 'jime', pin: '1234' }, nota: 'ok' })
    expect(m.cobrarDiferencia.mock.calls[0][1]).toMatchObject({ comprobante: { encargada: 'jime', nota: 'ok' } })
    expect(mail).toHaveBeenCalledOnce()
  })
  it('un cobro con comprobante que encuentra su pago lo conecta, ⛔ cobra de nuevo', async () => {
    m.diferenciaDe.mockResolvedValue({ ...base, estado: 'cobrada', pendiente: 0, editable: false, cobros: [{ que: 'cobro', forma: 'Transferencia', monto: 1800, mp_pago_id: null, venta_pago_id: 'pd', en: CAMBIO }] })
    await hacer('diferencia-cobrar', { forma: 'Transferencia', monto: 0, pago: '194' })
    expect(m.conectarPago.mock.calls[0][1]).toMatchObject({ venta_pago_id: 'pd', pago: { id: '194' } })
    expect(m.cobrarDiferencia).not.toHaveBeenCalled()
  })
  it('un error del motor llega con su mensaje', async () => {
    m.cobrarDiferencia.mockResolvedValue({ ok: false, error: { codigo: 'CAMBIO_EL_MONTO', mensaje: 'Ahora son $ 900: volvé a abrir la ventana' } })
    expect(await hacer('diferencia-cobrar', { forma: 'Efectivo', monto: 1800 })).toEqual({ status: 409, error: 'Ahora son $ 900: volvé a abrir la ventana.', codigo: 'CAMBIO_EL_MONTO' })
  })
})

describe('editar, devolver y saldo', () => {
  it('la bonificación pide el PIN; la forma de pago sola, no', async () => {
    expect(await hacer('diferencia-editar', { bonificacion: 500 })).toMatchObject({ status: 400 })
    await hacer('diferencia-editar', { bonificacion: 500, encargada: { persona: 'jime', pin: '1234' } })
    expect(m.editarDiferencia.mock.calls[0][1]).toMatchObject({ bonificacion: 500, encargada: 'jime' })
    await hacer('diferencia-editar', { forma: 'Efectivo' })
    expect(m.editarDiferencia.mock.calls[1][1]).toMatchObject({ forma: 'Efectivo' })
    expect(autorizar).toHaveBeenCalledOnce()
  })
  it('«Devolver la plata» abre la tarea de Administración con por dónde; registrarla la cierra', async () => {
    m.pedirDevolucion.mockResolvedValue({ ok: true, monto: 900, numero: '34999', pedido: 22999, marca: 'bdi' })
    m.diferenciaDe.mockResolvedValue({ ...base, estado: 'pendiente_devolucion', pendiente: -900, favor: { plata: 900, lista: 1000, medio_pct: 10 } })
    await hacer('diferencia-devolver', {})
    expect(h.abrir.mock.calls[0][0]).toMatchObject({ ventaId: V, monto: 900, pedido: 22999, por: ['Transferencia', 'Pago Nube'] })
    expect(await hacer('diferencia-devuelta', { cuenta: 'otra', monto: 900 })).toMatchObject({ status: 400 })
    expect(await hacer('diferencia-devuelta', { cuenta: 'c-pn', monto: 900 })).toMatchObject({ ok: true })
    expect(h.cerrar).toHaveBeenCalledOnce()
  })
  it('el motivo a «Sin stock» abre la Alerta de stock; a otro, no', async () => {
    m.editarMotivo.mockResolvedValue({ ok: true, ajuste: { numero: 7 }, salieron: [{ product_id: 1, size_id: 2 }], deposito: 'deposito_minorista', numero: '34999', pedido: 22999 })
    await hacer('diferencia-motivo', { motivo: 'Sin stock' })
    expect(h.alertas).toHaveBeenCalledOnce()
    await hacer('diferencia-motivo', { motivo: 'Otro' })
    expect(h.alertas).toHaveBeenCalledOnce()
    expect(await hacer('diferencia-motivo', { motivo: 'cualquiera' })).toMatchObject({ status: 400 })
  })
})

describe('leer y conectar solo', () => {
  it('los pagos y el posible; si ⛔ se sabe qué está tomado, ⛔ se ofrece ninguno', async () => {
    expect(await pagosDeLaDiferencia({ marca: 'bdi', id: V, monto: undefined }, deps)).toMatchObject({ posibles: [{ id: '194' }] })
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await pagosDeLaDiferencia({ marca: 'bdi', id: V, monto: undefined }, { ...deps, leerTomados: async () => { throw new Error('zattia caída') } })).toMatchObject({ status: 503 })
    err.mockRestore()
  })
  it('la lista: cuáles tienen un pago posible', async () => {
    filas = [{ venta_id: V, numero: '34999', que: 'cobrar', monto: 1800, cambio_en: CAMBIO, descartados: [] }, { venta_id: 'otra', numero: '1', que: 'cobrar', monto: 999, cambio_en: CAMBIO, descartados: [] }]
    expect(await ventasConPagoPosible({ marca: 'bdi' }, deps)).toEqual({ ventas: [V] })
  })
  it('el cron cobra la que le toca, firmado por él; sin la tabla ⛔ hace nada', async () => {
    filas = [{ venta_id: V, numero: '34999', que: 'cobrar', monto: 1800, cambio_en: new Date(CAMBIO), cobro_en: null, venta_pago_id: null, descartados: [] }]
    expect(await conectarDiferencias({ marca: 'bdi', ahora: Date.parse(CAMBIO) + 600_000 }, deps)).toEqual({ pendientes: 1, conectadas: 1 })
    expect(m.cobrarDiferencia.mock.calls[0][1]).toMatchObject({ venta_id: V, forma: 'Transferencia', monto: 1800, usuario: 'caja-atar', ref: 'solo:194', pago: { id: '194' } })
    m.hayDiferencias.mockResolvedValueOnce(false)
    expect(await conectarDiferencias({ marca: 'bdi' }, deps)).toEqual({ pendientes: 0, conectadas: 0 })
  })
})
