/**
 * «ACTUALIZAR INVENTARIO» DIRECTO DE AREBEN GESTIÓN (Tablero 1014, 17-dic-2026). Lo que no se ve si falla:
 * - reescribir el stock entero con lo leído segundos antes le devuelve al espejo una unidad recién vendida;
 * - un producto, un precio o un código cargado hoy que ⛔ llega a Etiquetas;
 * - medio catálogo escrito porque una línea vino vacía.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { planActualizar } from '../lib/erp/actualizar-inventario.core.js'

const erp = (o = {}) => ({ id: 1, linea: 'bdi', nombre: 'FUNDA', categoria: 'FUNDAS', proveedor: null, activo: true, actualizado_en: '2026-12-17T10:00:00Z', precio: '100.00', mayorista: null, costo: '40', ...o })
const copia = (o = {}) => ({ id: 1, name: 'FUNDA', category: 'FUNDAS', retailer_price: '100', wholesaler_price: '0', unit_cost: '40.00', active: true, proveedor: null, ...o })
const lib = (o = {}) => ({ linea: 'bdi', product_id: 1, product_name: 'FUNDA', size_id: 2, size_name: 'ROJO', store_name: 'Local', available_quantity: 5, sku: 'F-1', barcode: '77', ...o })
const inv = (o = {}) => { const { linea: _l, ...r } = lib(); return { ...r, ...o } }
const plan = (d = {}) => planActualizar({ base: 'bdi' as const, lineas: ['bdi'], productosErp: [erp()], productosEspejo: [copia()], libro: [lib()], inventarioEspejo: [inv()], ...d })

describe('planActualizar', () => {
  it('todo igual ⇒ ⛔ se escribe nada («100.00» y «100» son el mismo precio)', () => {
    expect(plan()).toEqual({ freno: null, productosCambiados: [], productosNuevos: [], stockDistinto: [], soloDatos: [] })
  })
  it('sólo `updated_at` distinto ⛔ es un cambio', () => {
    expect(plan({ productosErp: [erp({ actualizado_en: '2027-01-01T00:00:00Z' })] }).productosCambiados).toEqual([])
  })
  it.each([['precio', '120'], ['costo', '41'], ['mayorista', '80'], ['nombre', 'FUNDA 2'], ['categoria', 'OTRA'], ['activo', false]])('cambió %s ⇒ entra', (campo, valor) => {
    expect(plan({ productosErp: [erp({ [campo]: valor })] }).productosCambiados).toHaveLength(1)
  })
  it('el producto cargado hoy entra como nuevo, con su fecha', () => {
    const p = plan({ productosErp: [erp(), erp({ id: 9 })] })
    expect(p.productosNuevos).toEqual([expect.objectContaining({ id: 9, created_at: '2026-12-17T10:00:00.000Z' })])
  })
  it('la cantidad distinta o la fila que falta se corrige con la del libro', () => {
    expect(plan({ inventarioEspejo: [inv({ available_quantity: 7 })] }).stockDistinto).toEqual([inv()])
    expect(plan({ inventarioEspejo: [] }).stockDistinto).toEqual([inv()])
  })
  it('🔴 un código de barras cargado hoy entra, SIN la cantidad (⛔ puede pisar una venta)', () => {
    const p = plan({ inventarioEspejo: [inv({ barcode: null })] })
    expect(p.stockDistinto).toEqual([])
    expect(p.soloDatos).toHaveLength(1)
    expect(p.soloDatos[0]).toMatchObject({ product_id: 1, barcode: '77' })
    expect(p.soloDatos[0]).not.toHaveProperty('available_quantity')
  })
  it('🔴 sin productos de una línea ⇒ freno y ⛔ se escribe nada, tampoco el stock', () => {
    const p = plan({ productosErp: [], inventarioEspejo: [] })
    expect(p.freno).toContain('bdi')
    expect([p.productosCambiados, p.productosNuevos, p.stockDistinto, p.soloDatos].flat()).toEqual([])
  })
})

// ── La puerta ──
const m = vi.hoisted(() => ({ usuario: vi.fn(), cortes: vi.fn(), filas: {} as Record<string, unknown[]>, escrito: [] as { tabla: string; filas: unknown[] }[], falla: null as string | null }))
vi.mock('../api/_auth.js', () => ({ exigirUsuario: m.usuario, soloMismoOrigen: () => false }))
vi.mock('../api/_erp-corte.js', () => ({
  cortesDe: m.cortes,
  conBase: async (_b: string, fn: (db: unknown) => unknown) =>
    fn({ query: async (q: string) => ({ rows: q.includes('from stock_movimiento') ? m.filas.libro : q.includes('from producto p') ? m.filas.erp : q.includes('from productos p') ? m.filas.copia : q.includes('from inventario') ? m.filas.inv : [] }) }),
}))
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({ from: (tabla: string) => ({ upsert: async (filas: unknown[]) => { m.escrito.push({ tabla, filas }); return { error: m.falla ? { message: m.falla } : null } } }) }),
}))
vi.mock('../scripts/lib/stock-cambios.mjs', () => ({ registrarCambiosDeStock: async () => ({ cambios: 1 }) }))
const { default: handler } = await import('../api/_actualizar-inventario.js')

async function pedir(body: unknown, method = 'POST') {
  const r = { status: 0, cuerpo: {} as Record<string, unknown> }
  const res = { status(s: number) { r.status = s; return this }, json(c: Record<string, unknown>) { r.cuerpo = c; return this } }
  await handler({ method, body, query: {}, headers: {} }, res)
  return r
}

describe('POST actualizar-inventario', () => {
  beforeEach(() => {
    m.usuario.mockReset().mockResolvedValue({ name: 'x', admin: true })
    m.cortes.mockReset().mockResolvedValue({ bdi: '2026-11-14T16:12:00Z' })
    m.filas = { erp: [erp(), erp({ id: 9 })], copia: [copia()], libro: [lib()], inv: [inv({ available_quantity: 7 })] }
    m.escrito.length = 0
    m.falla = null
  })
  it('escribe sólo lo distinto y dice cuánto', async () => {
    const r = await pedir({ marca: 'bdi' })
    expect(r).toMatchObject({ status: 200, cuerpo: { ok: true, productos: 1, stock: 1 } })
    expect(m.escrito.map((e) => [e.tabla, e.filas.length])).toEqual([['productos', 1], ['inventario', 1]])
  })
  it('🔴 si la escritura falla contesta error, ⛔ un 200', async () => {
    m.falla = 'se cortó'
    const r = await pedir({ marca: 'bdi' })
    expect(r.status).toBe(503)
    expect(r.cuerpo.ok).toBeUndefined()
  })
  it('🔴 con la marca sin cortar ⇒ 409 y ⛔ escribe', async () => {
    m.cortes.mockResolvedValue({})
    expect((await pedir({ marca: 'bdi' })).status).toBe(409)
    expect(m.escrito).toEqual([])
  })
  it('marca inválida, GET y sin permiso ⛔ pasan', async () => {
    expect((await pedir({ marca: 'otra' })).status).toBe(400)
    expect((await pedir({ marca: 'bdi' }, 'GET')).status).toBe(405)
    m.usuario.mockResolvedValue({ name: 'x', permisos: {} })
    expect((await pedir({ marca: 'bdi' })).status).toBe(403)
    expect(m.escrito).toEqual([])
  })
})

describe('las pantallas de este arreglo ⛔ nombran más a Gestión Nube', () => {
  it.each(['components/productos/BotonActualizarInventario.tsx', 'components/productos/BotonRecargar.tsx', 'components/exhib/Exhib.tsx', 'components/exhib/ReporteChequeo.tsx', 'components/caducados/Caducados.tsx', 'components/etiquetas/Etiquetas.tsx', 'lib/sync-gn.ts'])('%s', async (archivo) => {
    const { readFileSync } = await import('node:fs')
    const texto = readFileSync(archivo, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
    expect(texto).not.toMatch(/Gestión Nube|\bGN\b/)
  })
})
