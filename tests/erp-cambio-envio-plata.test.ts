// La plata del cambio con envío (Bruno 14/17-dic, Tablero 2557, parte 3): los pasos, la lista, lo que guarda el servidor (motor, Mercado Pago y
// PIN simulados) y por dónde entra a Facturación y Cobros. La cuenta es del motor y tiene sus pruebas allá.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ ponerEnvio: vi.fn(), ponerForma: vi.fn(), cobrarCambio: vi.fn(), conectarPagoCambio: vi.fn(), descartarPagoCambio: vi.fn(), pedirDevolucionCambio: vi.fn(), dejarSaldoCambio: vi.fn(), registrarDevolucionCambio: vi.fn() }))
const k = vi.hoisted(() => ({ cambios: vi.fn() }))
vi.mock('../motor/venta/cambio-envio-plata.mjs', () => m)
vi.mock('../motor/venta/cambio-envio.mjs', () => ({ cambiosEnvioDeVenta: k.cambios }))

import { ACCIONES_CAMBIO_PLATA, accionDelCambio, cambiosEsperandoPago, pagosDelCambio } from '../api/_erp-cambio-envio-plata.js'
import { cambiosEnvioEnCurso } from '../api/_erp-cambio-envio.js'
import { botonCambioEnvio, esperaPagoCambio, estadoCambioEnvio, hechosDeCambioEnvio, pasosCambioEnvio } from '@/lib/erp/cambio-envio.core.js'
import { conectarSolos } from '@/lib/erp/diferencia.core.js'
import { COBRO, ESTADO, armarFila, plata } from '@/lib/erp/ventas-lista.core.js'
import { cobrosDeVentasErp } from '@/lib/erp/facturacion-erp.core.js'
import { tareaDeCambioEnvio } from '@/lib/erp/tarea-devolucion.core.js'
import { entradaInvalida } from '@/lib/erp/entrada.core.js'
import { permisoErpDe } from '@/lib/permisos.core.js'
import { plataDelCambio } from '@/motor/venta/cambio-envio.core.mjs'

const V = '11111111-1111-1111-1111-111111111111', C = '22222222-2222-2222-2222-222222222222'
const T0 = '2026-12-17T12:00:00.000Z', T1 = '2026-12-17T12:05:00.000Z'
type Ev = Record<string, unknown>
const cobro = (x: Ev): Ev => ({ id: 'p1', que: 'cobro', en: T1, encargada: null, usuario: 'Lorena', detalle: { forma: 'Transferencia' }, ...x })
const cambio = (x: Ev = {}) => {
  const c = { id: C, venta_id: V, estado: 'en_curso', motivo: 'Variante', camino: 'novuelve', transporte: 'Andreani', envio: 6500 as number | null, forma: 'Transferencia' as string | null, diferencia: 2000, medio_pct: 0, deposito: 'deposito_minorista', usuario: 'Bruno', creado_en: T0, sale: [], entra: [], eventos: [] as Ev[], ...x }
  return { ...c, plata: plataDelCambio(c) }
}
type C1 = ReturnType<typeof cambio>
const pasos = (c: C1) => pasosCambioEnvio(c).map((p) => `${p.ok ? '✔' : '·'}${p.t}${p.abre ? `>${p.abre}` : ''}`)
const FALTA = ['·Etiqueta pendiente', '·A enviar a preparar']

describe('los pasos', () => {
  it('⛔ se cobra sin el envío ni la forma: el paso abre lo que falta primero', () => {
    expect(pasos(cambio({ envio: null, forma: null }))).toEqual(['·Envío pendiente>envio', '·Forma de pago pendiente>forma', '·A cobrar>envio', ...FALTA])
    expect(pasos(cambio({ forma: null }))).toEqual(['✔Envío>envio', '·Forma de pago pendiente>forma', '·A cobrar>forma', ...FALTA])
    expect(botonCambioEnvio(cambio({ envio: null, forma: null }))).toMatchObject({ t: 'Envío', pide: 'cambiar' })
    expect(botonCambioEnvio(cambio({ forma: null }))).toMatchObject({ t: 'Elegir forma de pago' })
  })
  it('por transferencia es UN cobro: envío + diferencia con el 10%', () => {
    expect(botonCambioEnvio(cambio())).toMatchObject({ abre: 'cobro', pide: 'cobrar', pill: 'A cobrar · $ 8.300' })
    const ya = cambio({ eventos: [cobro({ monto: 8300, monto_envio: 6500, monto_diferencia: 1800, mp_pago_id: '9' })] })
    expect(pasos(ya)).toEqual(['✔Envío>envio', '✔Transferencia', '✔Cobro', ...FALTA])
    expect(botonCambioEnvio(ya)).toBeNull(); expect(estadoCambioEnvio(ya)).toBe('cambio_etiqueta')
  })
  it('por Mercado Pago, aparte y a lista', () => {
    expect(pasos(cambio({ forma: 'Mercado Pago' }))).toEqual(['✔Envío>envio', '✔Mercado Pago>forma', '·A cobrar>cobro', '·A cobrar · Mercado Pago>cobromp', ...FALTA])
    const uno = cambio({ forma: 'Mercado Pago', eventos: [cobro({ monto: 6500, monto_envio: 6500, monto_diferencia: 0, mp_pago_id: '9' })] })
    expect(botonCambioEnvio(uno)).toMatchObject({ abre: 'cobromp', pill: 'A cobrar · Mercado Pago · $ 2.000' })
  })
  it('subió el envío ya pagado ⇒ el saldo', () => {
    expect(pasos(cambio({ envio: 7000, eventos: [cobro({ monto: 8300, monto_envio: 6500, monto_diferencia: 1800, mp_pago_id: '9' })] }))[2]).toBe('·A cobrar · saldo>cobro')
  })
  it('a favor: ⛔ frena el envío ni se descuenta', () => {
    expect(pasos(cambio({ diferencia: -2000, forma: null }))).toEqual(['✔Envío>envio', '·A cobrar>cobro', ...FALTA])
    expect(esperaPagoCambio(cambio({ diferencia: -2000, forma: null }))).toEqual({ que: 'cobrar', monto: 6500 })
  })
  it('cobrado con comprobante, todavía espera su pago', () => {
    expect(esperaPagoCambio(cambio({ eventos: [cobro({ monto: 8300, monto_envio: 6500, monto_diferencia: 1800, encargada: 'jime' })] }))).toEqual({ que: 'comprobante', monto: 8300, cobro_id: 'p1', cobro_en: T1 })
  })
  it('el historial cuenta cada paso', () => {
    const c = cambio({ eventos: [{ id: 'e', que: 'envio', en: T0, detalle: { antes: null, despues: 6500 }, usuario: 'Lorena' }, { id: 'f', que: 'forma', en: T0, detalle: { antes: null, despues: 'Transferencia', monto: 1800 }, usuario: 'Lorena' },
      cobro({ monto: 8300, monto_envio: 6500, monto_diferencia: 1800, encargada: 'jime' })] })
    const h = hechosDeCambioEnvio([c], { plata, deposito: (d: string) => d })
    expect(h[0].detalle).toBe('Andreani · envío — · Bruno')
    expect(h.slice(2).map((x: { titulo: string }) => x.titulo)).toEqual(['Envío · $ 6.500', 'Forma de pago · Transferencia', 'Cobro recibido · $ 8.300'])
    expect(h[4].detalle).toBe('Transferencia · envío $ 6.500 + diferencia $ 1.800 · Comprobante verificado · Encargada jime · Lorena')
  })
})

const pagoMp = (id: string, monto: number, cuando = '2026-12-17T12:10:00.000Z') => ({ id, monto, cuando, origen: 'mp' })
let vistos: C1[], pagos: ReturnType<typeof pagoMp>[], tomados: Map<string, string>
const db = { query: vi.fn(async (sql: string) => ({ rows: sql.includes('to_regclass') ? [{ hay: true }] : sql.includes('select distinct c.venta_id') ? [{ id: V, numero: '34390' }] : sql.includes('o.numero::text as pedido') ? [{ numero: '34390', marca: 'bdi', pedido: '22790' }] : [] })) }
const autorizar = vi.fn(async (..._a: unknown[]): Promise<Record<string, unknown>> => ({ autoriza: { usuario: 'jime' } })), mail = vi.fn(async (..._a: unknown[]) => {})
const deps = { conMotor: async (_m: string, _q: string, fn: (d: typeof db) => unknown) => fn(db), autorizar, mail, leerPagos: async () => pagos, leerTomados: async () => tomados }
const hacer = (accion: string, body: Ev = {}) => accionDelCambio({ accion: `cambio-envio-${accion}`, body: { marca: 'bdi', ventaId: V, id: C, ref: 'dif-12345678', ...body }, usuario: 'Lorena' }, deps)
beforeEach(() => {
  vi.clearAllMocks()
  vistos = [cambio()]; pagos = [pagoMp('9', 8300)]; tomados = new Map()
  k.cambios.mockImplementation(async () => vistos)
  for (const f of Object.values(m)) f.mockResolvedValue({ ok: true, cobrado: 8300, cambio: vistos[0] })
})

describe('el servidor', () => {
  it('cobra con el pago que lee él de Mercado Pago', async () => {
    expect(await hacer('cobrar', { por: 'Transferencia', monto: 8300, pago: '9' })).toMatchObject({ ok: true, cambio: { id: C } })
    expect(m.cobrarCambio.mock.calls[0][1]).toMatchObject({ id: C, marca: 'bdi', usuario: 'Lorena', ref: 'dif-12345678', por: 'Transferencia', monto: 8300, pago: { id: '9', monto: 8300 } })
  })
  it('🔴 el pago de otra venta ⛔ se toma', async () => {
    tomados = new Map([['9', 'Zattia #32790']])
    expect(await hacer('cobrar', { por: 'Transferencia', monto: 8300, pago: '9' })).toMatchObject({ status: 409, codigo: 'PAGO_TOMADO' })
    expect(m.cobrarCambio).not.toHaveBeenCalled()
  })
  it('Mercado Pago: sólo con comprobante, con el PIN al final y el mail', async () => {
    expect(await hacer('cobrar', { por: 'Mercado Pago', monto: 2000, pago: '9' })).toMatchObject({ status: 400 })
    expect(await hacer('cobrar', { por: 'Mercado Pago', monto: 2000 })).toMatchObject({ status: 400 })
    autorizar.mockResolvedValueOnce({ status: 403, error: 'PIN incorrecto' })
    expect(await hacer('cobrar', { por: 'Mercado Pago', monto: 2000, encargada: { persona: 'jime', pin: '0000' } })).toMatchObject({ status: 403 })
    expect(m.cobrarCambio).not.toHaveBeenCalled()
    await hacer('cobrar', { por: 'Mercado Pago', monto: 2000, encargada: { persona: 'jime', pin: '1234' }, nota: 'ok' })
    expect(m.cobrarCambio.mock.calls[0][1]).toMatchObject({ por: 'Mercado Pago', comprobante: { encargada: 'jime', nota: 'ok' } })
    expect(mail).toHaveBeenCalledOnce()
  })
  it('cobrado con comprobante, el pago que aparece se conecta, ⛔ se cobra de nuevo', async () => {
    vistos = [cambio({ eventos: [cobro({ monto: 8300, monto_envio: 6500, monto_diferencia: 1800, encargada: 'jime' })] })]
    await hacer('cobrar', { por: 'Transferencia', monto: 8300, pago: '9' })
    expect(m.conectarPagoCambio.mock.calls[0][1]).toMatchObject({ cobro_id: 'p1', pago: { id: '9' } })
    expect(m.cobrarCambio).not.toHaveBeenCalled()
  })
  it('el motivo del motor llega tal cual; sin ref o con otro cambio ⛔', async () => {
    m.ponerEnvio.mockResolvedValue({ ok: false, error: { codigo: 'ENVIO_PAGADO', mensaje: 'Ya pagado: el envío no baja de $ 6.500.' } })
    expect(await hacer('envio', { envio: 5000 })).toEqual({ status: 409, error: 'Ya pagado: el envío no baja de $ 6.500.', codigo: 'ENVIO_PAGADO' })
    expect(await hacer('envio', { envio: 5000, ref: 'x' })).toMatchObject({ status: 400 })
    expect(await hacer('envio', { envio: 5000, id: V })).toMatchObject({ status: 404 })
  })
  it('la devolución de una diferencia pide por dónde; la de un cancelado, no', async () => {
    vistos = [cambio({ diferencia: -2000, forma: null, eventos: [{ id: 'd', que: 'pide_plata', en: T1, monto: 2000 }] })]
    expect(await hacer('devuelta', { monto: 2000 })).toMatchObject({ status: 400, error: 'Elegí por dónde se devolvió.' })
    vistos = [cambio({ estado: 'cancelado', eventos: [cobro({ monto: 8300, monto_envio: 6500, monto_diferencia: 1800, mp_pago_id: '9' })] })]
    expect(await hacer('devuelta', { monto: 8300 })).toMatchObject({ ok: true })
  })
  it('🔒 mientras lo ve sólo Bruno, la devolución ⛔ le abre la tarea a Administración', async () => {
    const supabase = vi.fn()
    await accionDelCambio({ accion: 'cambio-envio-devolver', body: { marca: 'bdi', ventaId: V, id: C, ref: 'dif-12345678' }, usuario: 'Bruno' }, { ...deps, supabase })
    expect(m.pedirDevolucionCambio).toHaveBeenCalledOnce(); expect(supabase).not.toHaveBeenCalled()
  })
  it('«Pago posible»: los del monto, libres y sin descartar; con otro monto, sólo la lista', async () => {
    pagos = [pagoMp('9', 8300), pagoMp('10', 8300), pagoMp('11', 100)]; tomados = new Map([['10', 'BDI #1']])
    expect((await pagosDelCambio({ marca: 'bdi', ventaId: V, id: C, monto: undefined }, deps)).posibles.map((p: { id: string }) => p.id)).toEqual(['9'])
    vistos = [cambio({ eventos: [{ id: 'x', que: 'descarte', en: T1, mp_pago_id: '9' }] })]
    expect((await pagosDelCambio({ marca: 'bdi', ventaId: V, id: C, monto: undefined }, deps)).posibles).toEqual([])
  })
  it('🔴 la puerta de entrada las deja pasar (si ⛔ están nombradas, contesta 400 antes de llegar)', () => {
    for (const a of ACCIONES_CAMBIO_PLATA) expect(entradaInvalida({ method: 'POST', body: { accion: a, marca: 'bdi', ventaId: V, id: C, ref: 'dif-12345678' } }), a).toBeNull()
    expect(entradaInvalida({ method: 'GET', query: { recurso: 'erp', vista: 'cambio-envio-pagos', marca: 'bdi', ventaId: V, id: C, monto: '8300', nc: '1' } })).toBeNull()
  })
  it('cada acción tiene su permiso', () => {
    const de = (accion: string) => permisoErpDe({ method: 'POST', vista: undefined, accion })
    for (const a of ACCIONES_CAMBIO_PLATA) expect(de(a), a).not.toBe('configurar')
    expect(de('cambio-envio-cobrar')).toBe('cobrar'); expect(de('cambio-envio-devuelta')).toBe('registrar-devolucion')
  })
})

describe('el cron', () => {
  it('espera desde que se dijo cuánto, ⛔ desde que se cargó', async () => {
    vistos = [cambio({ eventos: [{ id: 'f', que: 'forma', en: '2026-12-17T15:00:00.000Z' }] }), cambio({ envio: null })]
    const p = await cambiosEsperandoPago({ marca: 'bdi' }, deps)
    expect(p).toMatchObject([{ cambio_id: C, venta_id: V, que: 'cobrar', monto: 8300, cambio_en: '2026-12-17T15:00:00.000Z' }])
  })
  it('🔴 un pago que también podría ser de la diferencia de un pedido ⛔ se conecta solo', () => {
    const uno = { venta_id: V, que: 'cobrar' as const, monto: 8300, cambio_en: T0 }
    const x = { pagos: [pagoMp('9', 8300)], tomados: new Map<string, string>() }
    expect(conectarSolos({ pendientes: [uno], ...x })).toHaveLength(1)
    expect(conectarSolos({ pendientes: [uno, { ...uno, venta_id: 'otra' }], ...x })).toHaveLength(0)
  })
})

describe('la lista', () => {
  const venta = { kind: 'venta', id: V, numero: 34390, linea: 'bdi', tipo: 'venta', estado: 'confirmada', origen: 'tn', tnEstado: 'entregado', total: 10000, usuario: 'tienda-nube', ocurridaEn: T0, pagos: [{ medio: 'mp', monto: 10000 }] }
  it('cada paso tiene su nombre en la lista', () => { for (const c of [cambio({ envio: null }), cambio({ forma: null }), cambio(), cambio({ forma: 'Mercado Pago', eventos: [cobro({ monto: 6500, monto_envio: 6500, monto_diferencia: 0 })] })]) expect(ESTADO).toHaveProperty(estadoCambioEnvio(c)) })
  it('cancelado con plata: «Pendiente de devolución», también con la venta anulada, y ⛔ queda en «Cambios»', () => {
    const f = armarFila({ ...venta, cambioEnvio: { estado: 'cancelado', aDevolver: 8300 } })
    expect(f.cobroKey).toBe('a_devolver'); expect(COBRO.a_devolver[1]).toBe('Pendiente de devolución'); expect(f.cambioEnvio).toBeUndefined(); expect(f.estadoVisto).toBe('entregado')
    expect(armarFila({ ...venta, estado: 'anulada', cambioEnvio: { estado: 'cancelado', aDevolver: 8300 } }).cobroKey).toBe('a_devolver')
  })
  const sb = (resp: (cols: string, estado: string) => unknown) => ({ from: () => { let cols = '', estado = ''; const q: Ev = { select: (c: string) => { cols = c; return q }, eq: (c: string, v: string) => { if (c === 'estado') estado = v; return q }, order: () => q, limit: async () => resp(cols, estado) }; return q } })
  it('sin la sql/107 la lista sigue andando, sin plata; con ella, suma lo cancelado sin devolver', async () => {
    const fila = { venta_id: V, estado: 'en_curso', envio: 6500, cambio_envio_linea: [{ lado: 'sale', cantidad: 1, precio: 10000 }, { lado: 'entra', cantidad: 1, precio: 12000 }] }
    const antes = await cambiosEnvioEnCurso(sb((cols) => (cols.includes('cambio_envio_pago') ? { data: null, error: { code: 'PGRST200', message: 'x' } } : { data: [fila], error: null })))
    expect(antes.get(V)).toMatchObject({ envio: 6500, diferencia: 2000 })
    const r = await cambiosEnvioEnCurso(sb((_c, e) => ({ error: null, data: e === 'en_curso' ? [{ ...fila, forma: 'Transferencia', cambio_envio_pago: [] }] : [{ venta_id: 'w', estado: 'cancelado', cambio_envio_pago: [{ que: 'cobro', monto: 8300, en: T1 }] }, { venta_id: 'z', estado: 'cancelado', cambio_envio_pago: [{ que: 'cobro', monto: 100, en: T1 }, { que: 'devolucion', monto: 100, en: T1 }] }] })))
    expect(r.get(V).plata.transferencia.monto).toBe(8300); expect(r.get('w')).toMatchObject({ estado: 'cancelado', aDevolver: 8300 }); expect(r.has('z')).toBe(false)
  })
})

it('Facturación: la plata del cambio entra con su clave propia y sólo como tope', () => {
  const r = cobrosDeVentasErp('bdi', { propios: [], fichas: [], pagos: [], sinPlata: [], cambios: [{ marca: 'bdi', cambio_id: C, venta_numero: 34390, fecha: '2026-12-17', cuenta: 'Transferencia AREBEN', monto: 8300 }] })
  expect(r.cobros).toEqual([{ marca: 'bdi', venta_id: `cambio:${C}`, fecha: '2026-12-17', cuenta: 'Transferencia AREBEN', monto: 8300 }])
  expect(r.soloTope.has(`cambio:${C}`)).toBe(true); expect(r.lineas.get(`cambio:${C}`)).toBe('bdi')
})
it('la tarea de Administración distingue la diferencia de un cambio cancelado', () => {
  const x = { marca: 'bdi', linea: 'bdi', ventaId: V, numero: 34390, pedido: 22790, monto: 8300, por: ['Transferencia'], usuario: 'Lorena', hoy: '2026-12-17' }
  expect(tareaDeCambioEnvio({ ...x, cancelado: true }).titulo).toContain('Devolver el cambio cancelado')
  expect(tareaDeCambioEnvio({ ...x, cancelado: true }).cuerpo).toContain('cancelado por Lorena')
  expect(tareaDeCambioEnvio({ ...x, cancelado: false }).titulo).toContain('Devolver la diferencia')
  expect(tareaDeCambioEnvio({ ...x, cancelado: false }).datos).toMatchObject({ devolucionCambioEnvio: { marca: 'bdi', ventaId: V } })
})
