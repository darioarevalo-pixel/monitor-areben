import { beforeEach, describe, expect, it, vi } from 'vitest'
import { generarClave } from '@/lib/mcp/claves.core.js'

/** La puerta con un motor de mentira que respeta los estados del real: crear → preparar → enviar → recibir, y rebota el paso fuera de orden. */
type Fila = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
let T: Record<string, Fila[]> = {}
let docs: Fila[] = [], local = 5, corta = '', pasos: string[] = []
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ from: (t: string) => {
  const f: [string, unknown][] = []
  let verbo = '', dato: Fila = {}
  const correr = () => {
    const tabla = (T[t] ??= [])
    if (verbo === 'insert') { const x = { id: `00000000-0000-4000-8000-${String(tabla.length + 1).padStart(12, '0')}`, ...dato }; tabla.push(x); return { data: [x], error: null } }
    const hay = tabla.filter((x) => f.every(([c, v]) => x[c] === v))
    if (verbo === 'update') hay.forEach((x) => Object.assign(x, dato))
    return { data: hay, error: null }
  }
  const q: Fila = { select: () => q, limit: () => q, order: () => q, eq: (c: string, v: unknown) => (f.push([c, v]), q), insert: (d: Fila) => ((verbo = 'insert'), (dato = structuredClone(d)), q), update: (d: Fila) => ((verbo = 'update'), (dato = d), q), then: (ok: (r: unknown) => unknown) => Promise.resolve(correr()).then(ok) }
  return q
} }) }))
const filas = [{ id: '10/1', producto: '10', talle: '1', nombre: 'REMERA', talleNombre: 'S', sku: 'R-S', linea: 'zattia', deps: { local: 5 }, disponible: 5 }]
const db = { query: async (_: string, [linea, ref]: string[]) => ({ rows: docs.filter((d) => d.linea === linea && d.origen_ref === ref).map((d) => ({ ...d })) }) }
vi.mock('@/api/_erp.js', () => ({ conMotor: async (_m: string, _q: string, fn: (d: unknown) => unknown) => fn(db), historialDePrenda: async () => ({}) }))
vi.mock('@/api/_erp-stock.js', () => ({ listaDeStock: async () => ({ filas }), pedidosParaStock: async () => ({}), leerArmados: async () => [] }))
vi.mock('@/motor/stock/ajuste.mjs', () => ({ nivelesDe: async () => new Map([['10:1', local]]) }))
vi.mock('@/motor/stock/transferencia.mjs', () => {
  const mover = (nombre: string, de: string[], a: string) => async (_: unknown, e: Fila) => {
    if (corta === nombre) { corta = ''; throw new Error('se cortó') }
    const d = docs.find((x) => x.id === e.transferencia_id)!
    if (!de.includes(d.estado)) return { ok: false, error: { codigo: 'ESTADO_INVALIDO', mensaje: d.estado } }
    pasos.push(nombre); d.estado = a
    if (nombre === 'enviar') local -= 2
    return { ok: true }
  }
  return {
    crearTransferencia: async (_: unknown, e: Fila) => { pasos.push('crear'); docs.push({ ...e, id: `d${docs.length}`, numero: 90 + docs.length, estado: 'borrador' }); return { ok: true } },
    armarTransferencia: mover('armar', ['borrador', 'armada'], 'armada'), enviarTransferencia: mover('enviar', ['armada'], 'en_transito'), recibirTransferencia: mover('recibir', ['en_transito'], 'recibida'),
  }
})

let clave = ''
const usar = async (name: string, args: object) => {
  const { default: h } = await import('@/api/_mcp.js')
  const r = { body: null as any, setHeader() {}, status() { return r }, json(b: unknown) { r.body = b; return r }, end() { return r } } // eslint-disable-line @typescript-eslint/no-explicit-any
  await (h as (a: unknown, b: unknown) => Promise<unknown>)({ method: 'POST', headers: { authorization: `Bearer ${clave}` }, body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } } }, r)
  const { result } = r.body
  return { error: result.isError ? (result.content[0].text as string) : null, r: result.isError ? null : JSON.parse(result.content[0].text) }
}
const alta = (permisos: object, persona = 'Lorena') => {
  const g = generarClave()
  T.mcp_clave = [{ id: 1, persona, prefijo: g.prefijo, hash: g.hash, permisos, vence_en: '2099-01-01T00:00:00Z', revocada_en: null }]
  clave = g.clave
}
const pedido = { marca: 'zattia', productos: [{ id: '10/1', cantidad: 2 }] }
beforeEach(() => { T = {}; docs = []; local = 5; corta = ''; pasos = []; alta({ 'transferencia:cargar': ['zattia'] }) })

describe('transferir de Local a Depósito', () => {
  it('preparar no mueve; confirmar la deja recibida en el Depósito, a su nombre', async () => {
    const { r } = await usar('preparar_transferencia', pedido)
    expect(r).toMatchObject({ cargado: false, unidades: 2, productos: [{ producto: 'REMERA', cantidad: 2, quedan_en_local: 3 }] })
    expect(docs).toHaveLength(0)
    expect((await usar('confirmar_transferencia', { codigo: r.codigo })).r).toMatchObject({ cargado: true, identificador: 'T-90' })
    expect(docs[0]).toMatchObject({ desde: 'local', hacia: 'deposito', usuario: 'Lorena', estado: 'recibida', origen: 'libre' })
  })
  it('🔴 confirmar dos veces no mueve dos veces', async () => {
    const { r } = await usar('preparar_transferencia', pedido)
    await usar('confirmar_transferencia', { codigo: r.codigo })
    local = 0
    expect((await usar('confirmar_transferencia', { codigo: r.codigo })).r).toMatchObject({ identificador: 'T-90', ya_estaba: true })
    expect(pasos).toEqual(['crear', 'armar', 'enviar', 'recibir'])
  })
  it('🔴 si se corta en el medio, confirmar de nuevo sigue desde ahí', async () => {
    const { r } = await usar('preparar_transferencia', pedido)
    corta = 'recibir'
    expect((await usar('confirmar_transferencia', { codigo: r.codigo })).error).toMatch(/no pudo contestar/)
    expect(docs[0].estado).toBe('en_transito')
    expect((await usar('confirmar_transferencia', { codigo: r.codigo })).r.identificador).toBe('T-90')
    expect(pasos).toEqual(['crear', 'armar', 'enviar', 'recibir'])
  })
  it('🔴 si en el medio se vendió y ya no alcanza, no se hace', async () => {
    const { r } = await usar('preparar_transferencia', pedido)
    local = 1
    expect((await usar('confirmar_transferencia', { codigo: r.codigo })).error).toMatch(/no alcanza/)
    expect(docs).toHaveLength(0)
  })
  it('el código de un conteo o de fotos no sirve acá, ni éste allá; vencido, tampoco', async () => {
    alta({ 'transferencia:cargar': ['zattia'], 'conteo:cargar': ['zattia'], 'fotos:crear': ['zattia'] })
    const { r } = await usar('preparar_transferencia', pedido)
    expect((await usar('confirmar_carga_stock', { codigo: r.codigo })).error).toMatch(/no sirve/)
    expect((await usar('confirmar_solicitud_fotos', { codigo: r.codigo })).error).toMatch(/no sirve/)
    T.mcp_borrador[0].vence_en = '2020-01-01T00:00:00Z'
    expect((await usar('confirmar_transferencia', { codigo: r.codigo })).error).toMatch(/una hora/)
    T.mcp_borrador[0].solicitud.clase = 'stock'
    expect((await usar('confirmar_transferencia', { codigo: r.codigo })).error).toMatch(/no sirve/)
  })
  it('sin el permiso, o en otra marca, no', async () => {
    expect((await usar('preparar_transferencia', { ...pedido, marca: 'bdi' })).error).toMatch(/en BDI/)
    alta({ 'transferencias:ver': ['zattia'] })
    expect((await usar('preparar_transferencia', pedido)).error).toMatch(/no tiene permiso/)
  })
})

it('🔴 las tareas son sólo de la persona: sin usuario anotado no se ve ninguna', async () => {
  const regla = { tipo: 'unica', fecha: '2020-01-01' }, comun = { clase: 'pendiente', cuerpo: '', marcas: [], activo: true, created_at: '2020-01-01T00:00:00Z' }
  const siempre = { tipo: 'diaria' }
  T.agenda_items = [
    { id: 'a', titulo: 'suya', regla: siempre, destino: { tipo: 'personas', personas: ['Lorena Reyes'] }, datos: {}, ...comun },
    { id: 'b', titulo: 'de Bruno', regla: siempre, destino: { tipo: 'personas', personas: ['Bruno Arevalo'] }, datos: {}, ...comun },
    { id: 'c', titulo: 'de Dirección', regla: siempre, destino: { tipo: 'roles', roles: ['direccion'] }, datos: {}, ...comun },
    { id: 'd', titulo: 'vieja', regla, destino: { tipo: 'personas', personas: ['Lorena Reyes'] }, datos: {}, ...comun },
  ]
  alta({ 'agenda:ver': ['zattia'] }, 'Cande')
  expect((await usar('ver_mis_tareas', {})).error).toMatch(/tu usuario/)
})
