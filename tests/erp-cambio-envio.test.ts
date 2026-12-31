// El cambio con envío (Bruno 14/17-dic, Tablero 2557): el plazo, quién lo ve, lo que falta, y el servidor, que ⛔ confía en el navegador.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { cuentaCambioEnvio, caminoInicial, estadoCambioEnvio, frenoCancelarCambio, hechosDeCambioEnvio, montoEscrito, plazoDeCambio, retiroEnElLocal, veCambioEnvio } from '../lib/erp/cambio-envio.core.js'
import { cambiosEnLogistica, frenoRetorno } from '../motor/venta/cambio-envio.core.mjs'
import { armarFila, contarVistas, ESTADO, VISTAS } from '../lib/erp/ventas-lista.core.js'
import { permisoErpDe } from '../lib/permisos.core.js'

const V = '11111111-1111-4111-8111-111111111111', L = '22222222-2222-4222-8222-222222222222'
const h = vi.hoisted(() => ({ crear: vi.fn(), cancelar: vi.fn(), avisar: vi.fn(), disponible: vi.fn(), enCurso: new Map<string, number>(), hay: new Map<string, number>() }))
vi.mock('../motor/venta/cambio-envio.mjs', () => ({
  crearCambioEnvio: (...a: unknown[]) => h.crear(...a), cancelarCambioEnvio: (...a: unknown[]) => h.cancelar(...a), cambiosEnvioDeVenta: async () => [], disponibleParaEnviar: (...a: unknown[]) => h.disponible(...a),
}))
vi.mock('../motor/pedido/apartado.mjs', () => ({ enCambioConEnvio: async () => h.enCurso }))
vi.mock('../motor/evento.mjs', () => ({ avisar: (...a: unknown[]) => h.avisar(...a) }))
vi.mock('../motor/depositos.mjs', () => ({ indiceDeVariantes: () => ({ porVarianteTN: (v: string) => ({ '501': { product_id: 1, size_id: 13 }, '502': { product_id: 1, size_id: 15 } } as Record<string, unknown>)[v] ?? null }) }))
import { cancelarCambioEnvioErp, crearCambioEnvioErp, datosCambioEnvio } from '../api/_erp-cambio-envio.js'

const AHORA = Date.parse('2026-12-17T15:00:00Z')
let venta: Record<string, unknown>
let orden: Record<string, unknown> | null
const pg = { query: vi.fn(async (sql: string) => {
  if (sql.includes('to_regclass')) return { rows: [{ hay: false }] }
  if (sql.includes('from venta v left join tn_orden')) return { rows: [venta] }
  if (sql.includes('from venta_linea l')) return { rows: [{ id: L, n: 1, product_id: '1', size_id: '13', sku: 'F-13', precio: 10000, quedan: 2 }] }
  if (sql.includes('from tn_variante')) return { rows: [{ variant_id: '501', tn_product_id: '50', sku: 'F-13', valores: ['iPhone 13', 'Gris'], precio: 12000, precio_promocional: 11000, nombre: 'STAR CASE' }, { variant_id: '502', tn_product_id: '50', sku: 'F-15', valores: ['iPhone 15', 'Gris'], precio: 12000, precio_promocional: null, nombre: 'STAR CASE' }] }
  return { rows: [] }
}) }
const fetchFn = vi.fn(async (url: string) => (String(url).includes('tn-pedido-editar') ? new Response(JSON.stringify(orden ? { ok: true, envio: orden } : { error: 'x' }), { status: orden ? 200 : 503 }) : new Response('')))
const deps = { conMotor: async (_m: string, _q: string, fn: (p: typeof pg) => unknown) => fn(pg), fetchFn, env: { ERP_LLAVE_MONITOR: 'k' }, ahora: () => AHORA }
const body = { marca: 'bdi', ventaId: V, motivo: 'Variante', camino: 'novuelve', transporte: 'Andreani', envio: 6500, ref: 'envio-abc-123', cambios: [{ lineaId: L, variantId: 502 }] }
const crear = (x = {}) => crearCambioEnvioErp({ body: { ...body, ...x }, usuario: 'Bruno Arevalo' }, deps) as Promise<Record<string, never>>

beforeEach(() => {
  venta = { id: V, marca: 'bdi', numero: 34390, estado: 'confirmada', tipo: 'venta', origen: 'tn', prueba: false, tienda: 'bdi', tn_id: '777', numero_tn: '22790', estado_tn: 'entregado', envio_tipo: 'ship', empaquetada_en: '2026-12-01T12:00:00Z' }
  orden = { estado: 'delivered', despachado_en: '2026-12-06T18:00:00Z', opcion: 'Correo Argentino' }
  h.enCurso = new Map(); h.hay = new Map([['1:15', 3]])
  h.disponible.mockReset().mockImplementation(async () => h.hay); fetchFn.mockClear()
  h.crear.mockReset().mockResolvedValue({ ok: true, cambio: { id: 'c1' } }); h.cancelar.mockReset().mockResolvedValue({ ok: true, cambio: { id: 'c1', estado: 'cancelado' } }); h.avisar.mockReset()
})

describe('el plazo (Bruno 17-dic)', () => {
  it('30 días desde la entrega, con el día 30 entero', () => {
    expect(plazoDeCambio({ entregada: '2026-11-17T18:00:00Z' }, Date.parse('2026-12-18T02:00:00Z')).freno).toBeNull() // 17/12 23:00 en la Argentina
    expect(plazoDeCambio({ entregada: '2026-11-17T18:00:00Z' }, Date.parse('2026-12-18T04:00:00Z')).freno).toBe('Pasaron más de 30 días.')
  })
  it('sin fecha de entrega: 30 desde que salió + 10 de viaje; sin ninguna, ⛔ se inventa', () => {
    expect(plazoDeCambio({ salio: '2026-11-08T12:00:00Z' }, AHORA).pasado).toBe(false)
    expect(plazoDeCambio({ salio: '2026-11-06T12:00:00Z' }, AHORA).pasado).toBe(true)
    expect(plazoDeCambio({}, AHORA).freno).toBe('Sin fecha de entrega.')
  })
})

describe('las reglas', () => {
  it('🔓 abierto al equipo (Bruno 18-dic), con la salida a Logística prendida en las tres marcas (31-dic)', () => {
    for (const p of [{ name: 'Bruno Arevalo', admin: true }, { name: 'Camila Budek' }]) expect(veCambioEnvio(p)).toBe(true)
    expect(['stunned', 'bdi', 'zattia', undefined].map((m) => cambiosEnLogistica(m))).toEqual([true, true, true, false])
  })
  it('el permiso es el de cambiar, ⛔ uno más abierto', () => {
    expect(permisoErpDe({ method: 'GET', vista: 'cambio-envio' })).toBe('cambiar')
    for (const accion of ['cambio-envio-crear', 'cambio-envio-cancelar']) expect(permisoErpDe({ method: 'POST', accion })).toBe('cambiar')
  })
  it('la sucursal del correo también es «pickup»: ⛔ pide la dirección', () => {
    expect(retiroEnElLocal({ envioTipo: 'pickup', envio: 'BDI Store' })).toBe(true)
    expect(retiroEnElLocal({ envioTipo: 'pickup', envio: 'Punto de retiro - Correo Argentino' })).toBe(false)
    expect(retiroEnElLocal({ envioTipo: 'ship', envio: 'Andreani' })).toBe(false)
    expect(retiroEnElLocal({ envioTipo: 'pickup', envio: null })).toBe(true)
  })
  it('el retorno: en BDI las tres con «No vuelve» marcada; en Zattia, «No vuelve» sólo si el envío sale más caro', () => {
    expect(caminoInicial('bdi')).toBe('novuelve'); expect(caminoInicial('zattia')).toBeNull()
    const sale = [{ precio: 10000, cantidad: 1 }], f = (marca: string, camino: string, envio: number | null = 6500, transporte: string | null = 'Andreani') => frenoRetorno({ marca, camino, transporte, envio, sale })
    expect([f('bdi', 'novuelve'), f('bdi', 'primero'), f('bdi', 'inversa'), f('zattia', 'primero')]).toEqual([null, null, null, null])
    expect(f('zattia', 'novuelve')).toMatch(/más caro/); expect(f('stunned', 'novuelve', null)).toMatch(/más caro/); expect(f('zattia', 'novuelve', 12000)).toBeNull()
    expect(f('zattia', 'inversa', 6500, 'Correo Argentino')).toMatch(/Andreani/)
    expect(frenoCancelarCambio({ recibido_en: 'x' })).toBe('El producto ya volvió.'); expect(frenoCancelarCambio({})).toBeNull()
  })
  it('la diferencia y el monto escrito', () => {
    expect(cuentaCambioEnvio([{ sale: 7990, entra: 5990 }])).toEqual({ sale: 7990, entra: 5990, diferencia: -2000 })
    expect(montoEscrito('6.500')).toBe(6500); expect(montoEscrito('')).toBeNull(); expect(montoEscrito('0')).toBeNull()
  })
  it('la lista dice lo que falta y la suma a «Cambios»', () => {
    const fila = (cambioEnvio: unknown) => armarFila({ kind: 'venta', id: V, numero: 1, linea: 'bdi', tipo: 'venta', estado: 'confirmada', origen: 'tn', tnEstado: 'entregado', total: 1, pagos: [], ocurridaEn: '2026-12-01T00:00:00Z', cambioEnvio })
    expect(contarVistas([fila({ envio: null, diferencia: 0 }), fila(null)]).cambios).toBe(1)
    const texto = (c: { envio: number | null; diferencia: number }) => (ESTADO as Record<string, string[]>)[fila(c).estadoVisto][1]
    expect(texto({ envio: null, diferencia: 2000 })).toBe('Cambio · Envío pendiente')
    expect(texto({ envio: 6500, diferencia: 2000 })).toBe('Cambio · Forma de pago pendiente')
    expect(texto({ envio: 6500, diferencia: -2000 })).toBe('Cambio · A cobrar')
    const conCodigos = fila({ envio: 1, diferencia: 0, precarga: 'AB12', numero: 1001 })
    expect(conCodigos.busca).toContain('ab12'); expect(conCodigos.busca).toContain('cb-1001')
    expect(fila({ envio: null, diferencia: 0 }).estadoKey).toBe('entregado')
    expect(estadoCambioEnvio({ envio: null, diferencia: 0 })).toBe('cambio_envio')
    expect(VISTAS.map((v) => v[0]).indexOf('cambios')).toBe(VISTAS.map((v) => v[0]).indexOf('listas') + 1)
  })
  it('el historial: cambiado, reservado y quién lo canceló', () => {
    const l = (nombre: string) => [{ nombre, cantidad: 1 }]
    const c = { estado: 'cancelado', motivo: 'Variante', camino: 'novuelve', transporte: 'Andreani', envio: null, deposito: 'd', usuario: 'Bruno', creado_en: '2026-12-17T12:00:00Z', cancelado_en: '2026-12-17T13:00:00Z', cancelado_por: 'Bruno', sale: l('A'), entra: l('B') }
    expect(hechosDeCambioEnvio([c], { plata: String, deposito: () => 'Depósito minorista' }).map((x: { titulo: string }) => x.titulo)).toEqual(['Producto cambiado · Variante · No vuelve', 'Reservado · Depósito minorista', 'Cambio cancelado'])
    expect(hechosDeCambioEnvio(undefined, { plata: String, deposito: String })).toEqual([])
  })
})

describe('el servidor', () => {
  it('abre con un renglón por unidad, el nombre de Tienda Nube y el stock del depósito que prepara', async () => {
    h.enCurso = new Map([[L, 1]])
    const d = await datosCambioEnvio({ marca: 'bdi', id: V }, deps) as Record<string, never>
    expect(d).toMatchObject({ freno: null, entregada: '2026-12-06T18:00:00Z', pideDireccion: false, productos: [{ linea_id: L, nombre: 'STAR CASE', valores: ['iPhone 13', 'Gris'], precio: 10000 }] })
    expect((d.catalogo as Array<{ variant_id: number; disponible: number }>).find((x) => x.variant_id === 502)?.disponible).toBe(3)
  })
  it('guarda con el nombre y el precio que lee él, y avisa el stock a Tienda Nube', async () => {
    expect(await crear()).toEqual({ cambio: { id: 'c1' } })
    expect(h.crear.mock.calls[0][1]).toMatchObject({ venta_id: V, usuario: 'Bruno Arevalo', destino: null, sale: [{ linea_id: L, cantidad: 1, nombre: 'STAR CASE · iPhone 13 · Gris' }], entra: [{ product_id: 1, size_id: 15, cantidad: 1, precio: 12000, nombre: 'STAR CASE · iPhone 15 · Gris' }] })
    expect(h.avisar.mock.calls[0][1]).toMatchObject({ tipo: 'stock-tn-puntual', clave: 'bdi' })
  })
  it('lo que se agrega va aparte, con la precarga; una de Stunned se guarda y avisa con SU marca', async () => {
    venta = { ...venta, marca: 'stunned', tienda: 'stunned' }
    await crear({ marca: 'zattia', agregados: [502, 502], precarga: 'AB12' })
    expect(h.crear.mock.calls[0][1]).toMatchObject({ marca: 'stunned', precarga: 'AB12', entra: [{ cantidad: 1 }, { cantidad: 2, precio: 12000, agregado: true }] })
    expect(h.avisar.mock.calls[0][1]).toMatchObject({ clave: 'stunned' })
  })
  it('🔴 vuelve a controlar el plazo, la entrega y la dirección', async () => {
    orden = { ...orden, despachado_en: '2026-11-01T12:00:00Z' }
    expect(await crear()).toMatchObject({ status: 409, error: 'Pasaron más de 30 días.' })
    orden = { estado: 'delivered', despachado_en: '2026-12-06T18:00:00Z', opcion: 'BDI Store' }
    venta = { ...venta, envio_tipo: 'pickup', estado_tn: 'retirado' }
    const destino = { calle: 'San Luis', numero: '1500', cp: '2000', localidad: 'Rosario', provincia: 'Santa Fe' }
    expect(await crear()).toMatchObject({ error: 'Falta la calle.' })
    expect(await crear({ destino: { ...destino, cp: '' } })).toMatchObject({ error: 'Falta el código postal.' })
    venta = { ...venta, estado_tn: 'despachado' }
    expect(await crear({ destino })).toMatchObject({ status: 409 })
    expect(h.crear).not.toHaveBeenCalled()
    venta = { ...venta, estado_tn: 'retirado' }
    await crear({ destino })
    expect(h.crear.mock.calls[0][1]).toMatchObject({ destino })
  })
  it('⏱️ el pedido se lee por su id (⛔ se busca por número) y guardar ⛔ recalcula el stock de todo el catálogo', async () => {
    await crear()
    expect(h.disponible).not.toHaveBeenCalled()
    const [url, o] = fetchFn.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toContain('tn-pedido-editar'); expect(JSON.parse(String(o.body))).toEqual({ accion: 'envio', tienda: 'bdi', tn_id: 777 })
  })
  it('una venta que no existe: 404, sin leer Tienda Nube', async () => {
    venta = undefined as never
    for (const marca of ['bdi', 'zattia']) expect(await datosCambioEnvio({ marca, id: V }, deps)).toMatchObject({ status: 404 })
    expect(fetchFn).not.toHaveBeenCalled()
  })
  it('sin Tienda Nube ni Correo, cuenta desde que se empaquetó', async () => {
    orden = null
    expect(await datosCambioEnvio({ marca: 'bdi', id: V }, deps)).toMatchObject({ entregada: null, salio: '2026-12-01T12:00:00Z', freno: null })
  })
  it('lo que rechaza el motor llega con su motivo y ⛔ avisa stock; si el aviso falla, el cambio igual queda', async () => {
    h.crear.mockResolvedValueOnce({ ok: false, error: { codigo: 'SIN_STOCK', mensaje: 'STAR CASE se quedó sin stock' } })
    expect(await crear()).toEqual({ status: 409, error: 'STAR CASE se quedó sin stock.', codigo: 'SIN_STOCK' })
    expect(h.avisar).not.toHaveBeenCalled()
    h.avisar.mockRejectedValueOnce(new Error('x'))
    vi.spyOn(console, 'error').mockImplementationOnce(() => {})
    expect(await cancelarCambioEnvioErp({ body: { marca: 'bdi', id: V }, usuario: 'Bruno Arevalo' }, deps)).toMatchObject({ cambio: { estado: 'cancelado' } })
  })
})
