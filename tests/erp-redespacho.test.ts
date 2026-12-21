// El REDESPACHO (Bruno 21-dic): el servidor arma el cambio con envío motivo «Redespacho» y ⛔ confía en el navegador.
import { beforeEach, describe, expect, it, vi } from 'vitest'


const V = '11111111-1111-4111-8111-111111111111', L = '22222222-2222-4222-8222-222222222222'
const h = vi.hoisted(() => ({ reclamo: vi.fn(), crear: vi.fn(), cancelar: vi.fn(), avisar: vi.fn(), disponible: vi.fn(), enCurso: new Map<string, number>(), hay: new Map<string, number>() }))
vi.mock('../motor/venta/cambio-envio.mjs', () => ({
  crearCambioEnvio: (...a: unknown[]) => h.crear(...a), cancelarCambioEnvio: (...a: unknown[]) => h.cancelar(...a), cambiosEnvioDeVenta: async () => [], disponibleParaEnviar: (...a: unknown[]) => h.disponible(...a),
}))
vi.mock('../motor/pedido/apartado.mjs', () => ({ enCambioConEnvio: async () => h.enCurso }))
vi.mock('../motor/evento.mjs', () => ({ avisar: (...a: unknown[]) => h.avisar(...a) }))
vi.mock('../motor/depositos.mjs', () => ({ indiceDeVariantes: () => ({ porVarianteTN: (v: string) => ({ '501': { product_id: 1, size_id: 13 }, '502': { product_id: 1, size_id: 15 } } as Record<string, unknown>)[v] ?? null }) }))
vi.mock('../motor/venta/reclamo-tercero.mjs', () => ({ editarReclamo: (...a: unknown[]) => h.reclamo(...a), reclamosDeVentas: async () => [] }))
import { crearRedespachoErp, datosRedespacho, reclamoRedespachoErp } from '../api/_erp-redespacho.js'

const AHORA = Date.parse('2026-12-17T15:00:00Z')
let venta: Record<string, unknown>
let orden: Record<string, unknown> | null
const pg = { query: vi.fn(async (sql: string) => {
  if (sql.includes('to_regclass')) return { rows: [{ hay: false }] }
  if (sql.includes('from venta v left join tn_orden')) return { rows: [venta] }
  if (sql.includes('select marca from venta where id')) return { rows: [{ marca: 'bdi' }] }
  if (sql.includes('from venta_linea l')) return { rows: [{ id: L, n: 1, product_id: '1', size_id: '13', sku: 'F-13', precio: 10000, quedan: 2 }] }
  if (sql.includes('from tn_variante')) return { rows: [{ variant_id: '501', tn_product_id: '50', sku: 'F-13', valores: ['iPhone 13', 'Gris'], precio: 12000, precio_promocional: 11000, nombre: 'STAR CASE' }, { variant_id: '502', tn_product_id: '50', sku: 'F-15', valores: ['iPhone 15', 'Gris'], precio: 12000, precio_promocional: null, nombre: 'STAR CASE' }] }
  return { rows: [] }
}) }
const fetchFn = vi.fn(async (url: string) => (String(url).includes('tn-pedido-editar') ? new Response(JSON.stringify(orden ? { ok: true, envio: orden } : { error: 'x' }), { status: orden ? 200 : 503 }) : new Response('')))
const deps = { conMotor: async (_m: string, _q: string, fn: (p: typeof pg) => unknown) => fn(pg), fetchFn, env: { ERP_LLAVE_MONITOR: 'k' }, ahora: () => AHORA }
const body = { marca: 'bdi', ventaId: V, motivo: 'no_retiro', retorno: 'vuelve', transporte: 'Correo Argentino', envio: 9864, precarga: 'EM2374', transporte_vuelta: 'Correo Argentino', seguimiento_vuelta: 'CA123456789AR', ref: 'redespacho-abc-123', lineas: [{ lineaId: L, cantidad: 1 }] }
const crear = (x = {}) => crearRedespachoErp({ body: { ...body, ...x }, usuario: 'Bruno Arevalo' }, deps) as Promise<Record<string, never>>

beforeEach(() => {
  venta = { id: V, marca: 'bdi', numero: 34390, estado: 'confirmada', tipo: 'venta', origen: 'tn', prueba: false, tienda: 'bdi', tn_id: '777', numero_tn: '22790', estado_tn: 'entregado', envio_tipo: 'ship', empaquetada_en: '2026-12-01T12:00:00Z' }
  orden = { estado: 'delivered', despachado_en: '2026-12-06T18:00:00Z', opcion: 'Correo Argentino' }
  h.enCurso = new Map(); h.hay = new Map([['1:15', 3]])
  h.disponible.mockReset().mockImplementation(async () => h.hay); fetchFn.mockClear()
  h.crear.mockReset().mockResolvedValue({ ok: true, cambio: { id: 'c1' } }); h.cancelar.mockReset().mockResolvedValue({ ok: true, cambio: { id: 'c1', estado: 'cancelado' } }); h.avisar.mockReset()
})
const hecho = () => h.crear.mock.calls[0][1]

describe('el redespacho en el servidor', () => {
  beforeEach(() => {
    venta = { ...venta, estado_tn: 'despachado', total: 30000 }
    orden = { estado: 'shipped', despachado_en: null, opcion: 'Correo Argentino', tracking: null }
    h.reclamo.mockReset().mockResolvedValue({ ok: true, reclamo: { id: 'r1', venta_id: V, cambio_id: 'c1' } })
  })
  it('abre con lo que salió, el disponible por línea y lo pagado', async () => {
    const r = await datosRedespacho({ marca: 'bdi', id: V }, deps) as Record<string, never>
    expect(r).toMatchObject({ freno: null, pagado: 30000, deposito: 'deposito_minorista', envio: { transporte: 'Correo Argentino' } })
    expect(r.productos).toEqual([expect.objectContaining({ linea_id: L, cantidad: 2, disponible: 0 })])
  })
  it('guarda el MISMO producto con la vuelta y el monto del reclamo que pone él', async () => {
    const r = await crear()
    expect(r).toMatchObject({ cambio: { id: 'c1' } })
    expect(hecho()).toMatchObject({ motivo: 'Redespacho', redespacho: { motivo: 'no_retiro' }, camino: 'inversa', transporte: 'Correo Argentino', envio: 9864, precarga: 'EM2374',
      seguimiento_vuelta: 'CA123456789AR', reclamo_monto: 30000, detalle: { transporte_vuelta: 'Correo Argentino' }, sale: [{ linea_id: L, cantidad: 1 }] })
    expect(hecho().entra).toBeUndefined()
    expect(h.avisar).toHaveBeenCalled()
  })
  it('sin retorno ⛔ manda el número de la vuelta', async () => {
    await crear({ retorno: 'no_vuelve' })
    expect(hecho()).toMatchObject({ camino: 'novuelve', seguimiento_vuelta: null, detalle: {} })
  })
  it('🔴 sólo si salió y ⛔ se entregó: lo vuelve a mirar al guardar', async () => {
    orden = { estado: 'delivered', despachado_en: '2026-12-06T18:00:00Z', opcion: 'Correo Argentino' }
    expect(await crear()).toMatchObject({ status: 409, error: 'El pedido ya se entregó.' })
    venta = { ...venta, estado_tn: 'pagado' }; orden = null
    expect(await crear()).toMatchObject({ status: 409, error: 'El pedido todavía no salió.' })
    expect(h.crear).not.toHaveBeenCalled()
  })
  it('lo que le falta: sin productos, sin si vuelve, sin referencia', async () => {
    expect(await crear({ lineas: [] })).toMatchObject({ status: 400 })
    expect(await crear({ retorno: 'x' })).toMatchObject({ status: 400, error: 'Falta si vuelve.' })
    expect(await crear({ ref: 'x' })).toMatchObject({ status: 400 })
  })
  it('el reclamo: Administración lo completa y vuelve el cambio de esa venta', async () => {
    const r = await reclamoRedespachoErp({ body: { marca: 'bdi', ventaId: V, id: '33333333-3333-4333-8333-333333333333', ref: 'reclamo-abc-123', a: 'Correo Argentino', monto: 30000, estado: 'presentado' }, usuario: 'Admin' }, deps)
    expect(r).not.toHaveProperty('status')
    expect(h.reclamo.mock.calls[0][1]).toMatchObject({ a: 'Correo Argentino', estado: 'presentado', marca: 'bdi', usuario: 'Admin' })
  })
})
