import { beforeEach, describe, expect, it, vi } from 'vitest'
import { filaDeVenta, repartirCopia } from '@/lib/erp/venta.core.js'

const api = vi.hoisted(() => ({ buscarVentas: vi.fn(), leerVentaGnCambio: vi.fn() }))
vi.mock('@/lib/erp/cliente', async (o) => ({ ...(await o<Record<string, unknown>>()), ...api }))
import { buscarVentasDelCambio } from '@/components/caja/useCambio'

const propia = (x: object) => ({ id: 'v1', numero: 33564, marca: 'zattia', tipo: 'venta', estado: 'confirmada', origen: 'caja', canal: 'local', deposito: 'local', total: 46300, prueba: false, ocurridaEn: '2026-12-23T12:00:00Z', cliente: null, copia: '900', ...x })
const linea = (x: object) => ({ product_id: 1, size_id: 1, sku: null, nombre: 'Remera', talle: 'M', cantidad: 1, precio: 51480, cambiado: 0, linea: 'zattia', ...x })
const vieja = (lineas: object[], numero: string | number = 33564) => ({ venta: { id: '900', numero, fecha: null, cliente: null, prueba: false }, lineas })
const buscar = (t = '33564') => buscarVentasDelCambio('zattia', t, { gn: true, lineas: ['zattia', 'stunned'] }).then((r) => r.filas.map((f) => `${f.rotulo} ${f.numero} ${f.total}`))

describe('Cambio · cada venta sale UNA vez (Bruno 24-dic)', () => {
  beforeEach(() => { vi.clearAllMocks() })
  it('la misma venta en las dos fuentes: queda la de Areben Gestión, con lo que se pagó', async () => {
    api.leerVentaGnCambio.mockResolvedValue(vieja([linea({})]))
    api.buscarVentas.mockResolvedValue({ ventas: [propia({})], cortado: false })
    expect(await buscar()).toEqual(['Areben Gestión 33564 46300'])
  })
  it('anulada en Areben Gestión: ⛔ se cambia desde la copia', async () => {
    api.leerVentaGnCambio.mockResolvedValue(vieja([linea({})]))
    api.buscarVentas.mockResolvedValue({ ventas: [propia({ estado: 'anulada' })], cortado: false })
    expect(await buscar()).toEqual([])
  })
  it('mismo número pero OTRA venta: salen las dos', async () => {
    api.leerVentaGnCambio.mockResolvedValue(vieja([linea({ linea: 'stunned' })]))
    api.buscarVentas.mockResolvedValue({ ventas: [propia({ copia: '901' })], cortado: false })
    expect(await buscar()).toHaveLength(2)
  })
  it('lo de Stunned de antes de su corte ⛔ está en Areben Gestión: sigue saliendo, sólo con eso', async () => {
    api.leerVentaGnCambio.mockResolvedValue(vieja([linea({}), linea({ product_id: 2, linea: 'stunned', precio: 9000 })]))
    api.buscarVentas.mockResolvedValue({ ventas: [propia({})], cortado: false })
    expect(await buscar()).toEqual(['Gestión Nube 33564 9000', 'Areben Gestión 33564 46300'])
  })
  it('buscada por el id viejo: se trae la de Areben Gestión por su número', async () => {
    api.leerVentaGnCambio.mockResolvedValue(vieja([linea({})]))
    api.buscarVentas.mockImplementation(async (_m: string, f: { q: string }) => ({ ventas: f.q === '33564' ? [propia({}), propia({ id: 'v2', copia: '7' })] : [], cortado: false }))
    expect(await buscar('900')).toEqual(['Areben Gestión 33564 46300'])
  })
  it('la fila lleva su copia: la de la historia por `gn_sale_id`, la nueva por `id_espejo`', () => {
    expect(filaDeVenta({ id_espejo: 5, gn_sale_id: null }).copia).toBe('5')
    expect(filaDeVenta({ gn_sale_id: 6 }).copia).toBe('6')
    // Medido el 24-dic: la historia trae los DOS y sólo `gn_sale_id` existe en la copia.
    expect(filaDeVenta({ gn_sale_id: 6, id_espejo: 1000030408 }).copia).toBe('6')
    expect('copia' in filaDeVenta({})).toBe(false)
  })
})

describe('Cambio · buscar por la orden de Tienda Nube (Bruno 24-dic)', () => {
  beforeEach(() => { vi.clearAllMocks(); api.leerVentaGnCambio.mockRejectedValue(new Error('no está')) })
  it('la pide, y con dos ventas del mismo número salen las dos y cada una dice su orden', async () => {
    api.buscarVentas.mockResolvedValue({ ventas: [propia({ id: 'a', numero: 182, marca: 'stunned' }), propia({ id: 'b', numero: 151, marca: 'stunned', ordenTn: '182' })], cortado: false })
    const { filas } = await buscarVentasDelCambio('zattia', '182', { gn: true, lineas: ['zattia', 'stunned'] })
    expect(api.buscarVentas).toHaveBeenCalledWith('zattia', expect.objectContaining({ q: '182', orden: true }))
    expect(filas.map((f) => [f.numero, f.orden])).toEqual([[182, null], [151, 'Tienda Nube Stunned · 182']])
  })
})

describe('Cambio · lo ya cambiado desde la copia cuenta', () => {
  const l = (id: string, cantidad: number, cambiado = 0, size_id = 1) => ({ id, product_id: '1', size_id, cantidad, cambiado })
  it('se reparte entre las líneas del mismo producto y talle, sin pasarse', () => {
    expect([...repartirCopia([l('a', 1), l('b', 2), l('c', 1, 0, 2)], new Map([['1:1', 2]]))]).toEqual([['a', 1], ['b', 1]])
    expect([...repartirCopia([l('a', 1, 1), l('b', 1)], new Map([['1:1', 1]]))]).toEqual([['b', 1]])
    expect(repartirCopia([l('a', 1)], new Map()).size).toBe(0)
  })
})

describe('Ficha · lo cambiado desde la copia', () => {
  const sb = (enlace: object, cambios: object[]) => { const vistos: string[] = []; const c: Record<string, unknown> = {}
    Object.assign(c, { select: () => c, limit: async () => ({ data: cambios, error: null }), maybeSingle: async () => ({ data: enlace, error: null }), eq: (k: string, v: string) => { vistos.push(`${k}=${v}`); return c } })
    return { vistos, from: () => c } }
  const f = { id: 'v', tipo: 'venta', prueba: false, marca: 'zattia', lineas: [] }
  it('busca por `gn_sale_id` en la historia y ⛔ abre el motor si nadie cambió desde la copia', async () => {
    const { cambiadoPorCopia } = await import('@/api/_erp.js')
    const b = sb({ gn_sale_id: 6, id_espejo: 1000030408 }, [])
    expect((await cambiadoPorCopia(b as never, f, new Map())).size).toBe(0)
    expect(b.vistos).toContain('detalle->cambio_de->>gn_venta=6')
  })
  it('un cambio o una de prueba ⛔ se miran', async () => {
    const { cambiadoPorCopia } = await import('@/api/_erp.js')
    const b = sb({}, [])
    expect((await cambiadoPorCopia(b as never, { ...f, prueba: true }, new Map())).size + b.vistos.length).toBe(0)
  })
})
