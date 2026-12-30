import { beforeEach, describe, expect, it, vi } from 'vitest'
import { generarClave, permisosDeTexto, validarAlta } from '@/lib/mcp/claves.core.js'
import { TOPE, queSeAgota, stockPara, ventasPara } from '@/lib/mcp/lecturas.core.js'

/** Una base de mentira: tablas en memoria, con la clave única de `solicitudes` (store, id). */
type Fila = Record<string, unknown>
let T: Record<string, Fila[]> = {}
let rota = ''
let n = 0
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    from: (t: string) => {
      const filtros: [string, unknown][] = []
      let verbo = 'select', dato: Fila = {}
      const correr = () => {
        if (rota === `${t}:${verbo}`) return { data: null, error: { message: 'rota' } }
        const tabla = (T[t] ??= [])
        if (verbo === 'insert') {
          if (t === 'solicitudes' && tabla.some((f) => f.id === dato.id && f.store === dato.store)) return { data: null, error: { code: '23505', message: 'duplicada' } }
          const f = { id: `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`, ...dato }
          tabla.push(f)
          return { data: [f], error: null }
        }
        const hay = tabla.filter((f) => filtros.every(([c, v]) => f[c] === v))
        if (verbo === 'update') hay.forEach((f) => Object.assign(f, dato))
        return { data: hay, error: null }
      }
      const q: Record<string, unknown> = {
        select: () => q, limit: () => q, order: () => q, eq: (c: string, v: unknown) => (filtros.push([c, v]), q),
        insert: (d: Fila) => ((verbo = 'insert'), (dato = structuredClone(d)), q), update: (d: Fila) => ((verbo = 'update'), (dato = d), q),
        then: (ok: (r: unknown) => unknown) => Promise.resolve(correr()).then(ok),
      }
      return q
    },
  }),
}))
const filas = [
  { id: '10/1', producto: '10', talle: '1', nombre: 'BOMBACHA JULIET', talleNombre: 'S', sku: 'J-S', linea: 'zattia', deps: { local: 1, deposito: 1 }, disponible: 2, enPedidos: 0 },
  { id: '30/1', producto: '30', talle: '1', nombre: 'BUZO', talleNombre: 'M', sku: 'STU-1', linea: 'stunned', deps: { local: 1, deposito: 0 }, disponible: 1, enPedidos: 0 },
]
vi.mock('@/api/_erp.js', () => ({ conMotor: async () => ({}) }))
vi.mock('@/api/_erp-stock.js', () => ({ listaDeStock: async () => ({ filas }), pedidosParaStock: async () => ({}) }))
vi.mock('@/api/_erp-por-producto.js', () => ({ ventasPorProducto: async () => ({ renglones: [] }) }))

const alta = (id: number, mas: Fila = {}) => {
  const g = generarClave()
  ;(T.mcp_clave ??= []).push({ id, persona: `Persona ${id}`, prefijo: g.prefijo, hash: g.hash, permisos: { 'stock:ver': ['zattia'], 'fotos:crear': ['zattia'] }, vence_en: '2099-01-01T00:00:00Z', revocada_en: null, ...mas })
  return g.clave
}
async function pedir(clave: string | null, method: string, params?: unknown, metodo = 'POST') {
  const { default: h } = await import('@/api/_mcp.js')
  const r = { code: 0, body: null as any, setHeader() {}, status(c: number) { r.code = c; return r }, json(b: unknown) { r.body = b; return r }, end() { return r } } // eslint-disable-line @typescript-eslint/no-explicit-any
  await (h as (a: unknown, b: unknown) => Promise<unknown>)({ method: metodo, headers: clave ? { authorization: `Bearer ${clave}` } : {}, body: { jsonrpc: '2.0', id: 1, method, params } }, r)
  return r
}
const usar = async (clave: string, name: string, args: object) => {
  const { result } = (await pedir(clave, 'tools/call', { name, arguments: args })).body
  return { error: result.isError ? (result.content[0].text as string) : null, r: result.isError ? null : JSON.parse(result.content[0].text) }
}
const pedido = { marca: 'zattia', motivo: 'Drop', productos: [{ id: '10/1' }] }

beforeEach(() => { T = {}; rota = '' })

describe('la clave es la puerta', () => {
  it('sin clave, con una inventada, vencida o dada de baja: 401', async () => {
    expect((await pedir(null, 'tools/list')).code).toBe(401)
    expect((await pedir(generarClave().clave, 'tools/list')).code).toBe(401)
    expect((await pedir(alta(1, { vence_en: '2020-01-01T00:00:00Z' }), 'tools/list')).code).toBe(401)
    expect((await pedir(alta(2, { revocada_en: '2026-12-29T00:00:00Z' }), 'tools/list')).code).toBe(401)
    expect((await pedir(alta(3), 'tools/list', {}, 'GET')).code).toBe(405)
  })
  it('cada uno ve sólo lo suyo, y usar lo ajeno rebota y queda anotado', async () => {
    const c = alta(1, { permisos: { 'stock:ver': ['zattia'] } })
    expect((await pedir(c, 'tools/list')).body.result.tools.map((t: { name: string }) => t.name)).toEqual(['buscar_producto'])
    expect((await usar(c, 'preparar_solicitud_fotos', pedido)).error).toMatch(/no tiene permiso/)
    expect((await usar(c, 'ver_ventas', { marca: 'zattia' })).error).toMatch(/no tiene permiso/)
    expect((await usar(c, 'buscar_producto', { marca: 'bdi', buscar: 'funda' })).error).toMatch(/en BDI/)
    expect((await usar(c, 'constructor', {})).error).toMatch(/no tiene permiso/)
    expect(T.mcp_registro.map((f) => [f.persona, f.ok])).toEqual(Array(4).fill(['Persona 1', false]))
    expect(T.mcp_borrador).toBeUndefined()
  })
  it('🔑 cada función con sus marcas: ve las tres, carga fotos sólo en Zattia, y qué se agota pide los dos permisos', async () => {
    const c = alta(1, { permisos: { 'stock:ver': ['bdi', 'zattia', 'stunned'], 'ventas:ver': ['stunned'], 'fotos:crear': ['zattia'] } })
    const tools = (await pedir(c, 'tools/list')).body.result.tools as { name: string; inputSchema: { properties: { marca?: { enum: string[] } } } }[]
    expect(Object.fromEntries(tools.map((t) => [t.name, t.inputSchema.properties.marca?.enum]))).toEqual({
      buscar_producto: ['bdi', 'zattia', 'stunned'], ver_ventas: ['stunned'], que_se_agota: ['stunned'], preparar_solicitud_fotos: ['zattia'], confirmar_solicitud_fotos: undefined,
    })
    expect((await usar(c, 'preparar_solicitud_fotos', { ...pedido, marca: 'stunned' })).error).toMatch(/en Stunned/)
    // Ver Stunned ⛔ alcanza para pedir un producto de Stunned dentro de una solicitud de Zattia.
    expect((await usar(c, 'preparar_solicitud_fotos', { ...pedido, productos: [{ id: '30/1' }] })).error).toMatch(/No encuentro/)
    const { r } = await usar(c, 'preparar_solicitud_fotos', pedido)
    T.mcp_clave[0].permisos = { 'stock:ver': ['zattia'], 'fotos:crear': ['bdi'] }
    expect((await usar(c, 'confirmar_solicitud_fotos', { codigo: r.codigo })).error).toMatch(/ya no tiene acceso/)
    expect(T.solicitudes).toBeUndefined()
  })
  it('sumarle una función a una clave no la cambia', async () => {
    const c = alta(1, { permisos: { 'stock:ver': ['zattia'] } })
    T.mcp_clave[0].permisos = { 'stock:ver': ['zattia'], 'fotos:crear': ['zattia'] }
    expect((await usar(c, 'preparar_solicitud_fotos', pedido)).error).toBeNull()
  })
  it('ver las solicitudes de fotos es un permiso aparte de cargarlas, y trae sólo las de esa marca', async () => {
    const fila = (store: string, kind = 'sesionfotos') => ({ id: `${store}-${kind}`, store, kind, datos: { id: `${store}-${kind}`, estado: 'pendiente', items: [] } })
    T.solicitudes = [fila('zattia'), fila('stunned'), fila('zattia', 'solicitudesinternas')]
    const antes = structuredClone(T.solicitudes)
    expect((await usar(alta(1), 'ver_solicitudes_fotos', { marca: 'zattia' })).error).toMatch(/no tiene permiso/)
    const c = alta(2, { permisos: { 'fotos:ver': ['zattia'] } })
    expect((await usar(c, 'ver_solicitudes_fotos', { marca: 'zattia' })).r.solicitudes.map((s: { solicitud: string }) => s.solicitud)).toEqual(['zattia-sesionfotos'])
    expect((await usar(c, 'ver_solicitudes_fotos', { marca: 'stunned' })).error).toMatch(/en Stunned/)
    expect((await usar(c, 'preparar_solicitud_fotos', pedido)).error).toMatch(/no tiene permiso/)
    expect(T.solicitudes).toEqual(antes)
  })
  it('un producto de Stunned no se ve con una clave de Zattia', async () => {
    expect((await usar(alta(1), 'buscar_producto', { marca: 'zattia', buscar: 'buzo' })).r.variantes).toEqual([])
  })
})

describe('cargar una solicitud de fotos', () => {
  it('preparar no carga; confirmar carga lo mostrado, a nombre de la persona', async () => {
    const c = alta(1)
    const { r } = await usar(c, 'preparar_solicitud_fotos', pedido)
    expect(r.cargada).toBe(false)
    expect(T.solicitudes).toBeUndefined()
    expect((await usar(c, 'confirmar_solicitud_fotos', { codigo: r.codigo })).r.cargada).toBe(true)
    expect(T.solicitudes).toHaveLength(1)
    expect(T.solicitudes[0]).toMatchObject({ store: 'zattia', kind: 'sesionfotos', estado: 'pendiente', creado_por: 'Persona 1' })
  })
  it('🔴 confirmar de nuevo no duplica ni pisa lo que ya se preparó en el monitor', async () => {
    const c = alta(1)
    const { r } = await usar(c, 'preparar_solicitud_fotos', pedido)
    await usar(c, 'confirmar_solicitud_fotos', { codigo: r.codigo })
    T.solicitudes[0].datos = { tocada: 'en el monitor' }
    expect((await usar(c, 'confirmar_solicitud_fotos', { codigo: r.codigo })).r.ya_estaba).toBe(true)
    expect(T.solicitudes).toHaveLength(1)
    expect(T.solicitudes[0].datos).toEqual({ tocada: 'en el monitor' })
  })
  it('el código de otra persona no sirve, y el vencido tampoco', async () => {
    const { r } = await usar(alta(1), 'preparar_solicitud_fotos', pedido)
    expect((await usar(alta(2), 'confirmar_solicitud_fotos', { codigo: r.codigo })).error).toMatch(/no sirve/)
    T.mcp_borrador[0].vence_en = '2020-01-01T00:00:00Z'
    const c3 = alta(3)
    T.mcp_borrador[0].clave_id = 3
    expect((await usar(c3, 'confirmar_solicitud_fotos', { codigo: r.codigo })).error).toMatch(/más de una hora/)
    expect(T.solicitudes ?? []).toHaveLength(0)
  })
  it('🔴 si no se puede anotar, no se hace', async () => {
    const c = alta(1)
    const { r } = await usar(c, 'preparar_solicitud_fotos', pedido)
    rota = 'mcp_registro:insert'
    expect((await pedir(c, 'tools/call', { name: 'confirmar_solicitud_fotos', arguments: { codigo: r.codigo } })).code).toBe(503)
    expect(T.solicitudes).toBeUndefined()
  })
})

describe('las cuentas', () => {
  const r = (cantidad: number, total: number, talle = 'S', linea = 'zattia') => ({ producto: '10', nombre: 'BOMBACHA JULIET', talle, sku: 'J', cantidad, total, linea, cliente: 'Ana', precio: 100 })
  it('sin canjes, con lo devuelto restado, sin plata ni clientes', () => {
    const v = ventasPara([r(3, 300), r(-1, -100), r(1, 0), r(5, 500, 'M', 'stunned')], { marca: 'zattia' })
    expect(v).toEqual({ total_unidades: 2, variantes: [{ producto: 'BOMBACHA JULIET', talle: 'S', sku: 'J', unidades: 2 }], total_variantes: 1, pagina: 1, quedaron_afuera: 0 })
  })
  it('🔑 por tandas: entre todas las páginas está todo, una sola vez', () => {
    const muchas = Array.from({ length: TOPE * 2 + 5 }, (_, i) => ({ id: `${i}/1`, producto: String(i), talle: '1', nombre: 'CASE', talleNombre: 'X', sku: null, linea: 'bdi', deps: {}, disponible: i % 2 }))
    const paginas = [1, 2, 3, 4].map((pagina) => stockPara(pagina % 2 ? muchas : [...muchas].reverse(), { marca: 'bdi', pagina }))
    expect(paginas.map((p) => [p.variantes.length, p.quedaron_afuera])).toEqual([[TOPE, TOPE + 5], [TOPE, 5], [5, 0], [0, 0]])
    expect(new Set(paginas.flatMap((p) => p.variantes.map((v) => v.id))).size).toBe(muchas.length)
    expect(paginas[0].sigue).toMatch(/pagina 2/)
    expect(paginas[2].sigue).toBeUndefined()
  })
  it('para cuántos días alcanza', () => {
    expect(queSeAgota(filas, [r(7, 700)], { marca: 'zattia', buscar: 'bikini', dias: 14 }).variantes[0]).toMatchObject({ vendidas: 7, disponible: 2, alcanza_dias: 4 })
  })
  it('el alta frena un permiso o una marca que no existen, y sin vencimiento', () => {
    const ok = { persona: 'X', permisos: permisosDeTexto('stock:ver=zattia+bdi, fotos:crear=zattia'), vence: '2099-01-01' }
    expect(validarAlta(ok).permisos).toEqual({ 'stock:ver': ['zattia', 'bdi'], 'fotos:crear': ['zattia'] })
    for (const t of ['stock:ver', 'stock:ver=a=b', 'stock:ver=bdi,stock:ver=zattia']) expect(() => permisosDeTexto(t)).toThrow()
    for (const mal of [{ permisos: {} }, { permisos: { todo: ['bdi'] } }, { permisos: { toString: ['bdi'] } }, { permisos: { 'stock:ver': ['otra'] } }, { permisos: { 'stock:ver': [] } }, { vence: '' }, { vence: '2020-01-01' }, { persona: ' ' }]) expect(() => validarAlta({ ...ok, ...mal })).toThrow()
  })
})
