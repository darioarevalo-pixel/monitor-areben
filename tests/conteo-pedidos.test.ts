import { describe, it, expect, vi, beforeEach } from 'vitest'
import { completo, cubiertos, limpiarProductos, pidsEnviados, productosDeAlertas, sinEnviar, tituloPorDefecto } from '../lib/conteo-pedidos/core.core.js'

/**
 * Conteos enviados (Darío 1-dic): un admin elige qué contar; queda hecho cuando todos sus productos tienen un conteo de
 * DEPÓSITO guardado después de enviarlo.
 */
describe('conteo-pedidos core', () => {
  const pedido = { creado_en: '2026-12-01T12:00:00Z', productos: [{ pid: '1', name: 'A' }, { pid: '2', name: 'B' }] }

  it('limpia: sin repetidos ni vacíos, pid como texto', () => {
    expect(limpiarProductos([{ pid: 1, name: ' A ' }, { pid: '1', name: 'A' }, { pid: '', name: 'x' }, null])).toEqual([{ pid: '1', name: 'A' }])
  })

  it('título por defecto', () => {
    expect(tituloPorDefecto([{ name: 'A' }, { name: 'B' }])).toBe('A y B')
    expect(tituloPorDefecto([{ name: 'A' }, { name: 'B' }, { name: 'C' }, { name: 'D' }])).toBe('A, B y 2 más')
  })

  it('cuenta sólo conteos de depósito guardados después de enviarlo', () => {
    const conteos = [
      { fecha_aplicado: '2026-12-01T11:00:00Z', resumen: { productos: [{ pid: '2' }] } }, // antes
      { fecha_aplicado: '2026-12-01T13:00:00Z', resumen: { modo: 'local-bdi', productos: [{ pid: '2' }] } }, // otro conteo
      { fecha_aplicado: '2026-12-01T13:00:00Z', resumen: { productos: [{ pid: 1 }] } },
    ]
    expect(cubiertos(pedido, conteos)).toEqual(['1'])
    expect(completo(pedido, conteos)).toBe(false)
    expect(completo(pedido, [...conteos, { fecha_aplicado: '2026-12-01T14:00:00Z', resumen: { modo: 'deposito', productos: [{ pid: '2' }] } }])).toBe(true)
  })

  it('de las alertas: una por producto, sólo las vivas de esa marca', () => {
    const a = (store: string, estado: string, pid: string) => ({ tipo: 'no-encontrado', store, estado, titulo: 't', datos: { pid, name: `P${pid}` } })
    expect(productosDeAlertas([a('bdi', 'abierta', '9'), a('bdi', 'reabierta', '9'), a('bdi', 'resuelta', '8'), a('zattia', 'abierta', '7')], 'bdi')).toEqual([{ pid: '9', name: 'P9' }])
  })
})

type Fila = Record<string, unknown>
const db = vi.hoisted(() => ({ pedidos: [] as Record<string, unknown>[], conteos: [] as Record<string, unknown>[] }))
function consulta(tabla: string) {
  const filtros: ((f: Fila) => boolean)[] = []
  let cambios: Fila | null = null
  let nueva: Fila | null = null
  const base = () => (tabla === 'conteo_pedidos' ? db.pedidos : db.conteos)
  const filas = () => base().filter((f) => filtros.every((p) => p(f)))
  const q: Record<string, unknown> = {}
  q.select = () => q
  q.order = () => q
  q.limit = () => q
  q.eq = (c: string, v: unknown) => (filtros.push((f) => f[c] === v), q)
  q.gte = (c: string, v: string) => (filtros.push((f) => String(f[c]) >= v), q)
  q.update = (c: Fila) => ((cambios = c), q)
  q.insert = (r: Fila) => ((nueva = { id: db.pedidos.length + 1, estado: 'pendiente', creado_en: '2026-12-01T12:00:00Z', ...r }), q)
  q.single = async () => { db.pedidos.push(nueva!); return { data: nueva, error: null } }
  q.then = (ok: (v: unknown) => unknown) => {
    if (cambios) { const t = filas(); for (const f of t) Object.assign(f, cambios); return ok({ data: t, error: null }) }
    return ok({ data: filas(), error: null })
  }
  return q
}
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ from: (t: string) => consulta(t) }) }))

const LORENA = { name: 'lorena', admin: false, cuenta: null, acceso: { bdi: { 'conteo-deposito': true } }, funcion: [] }
const OTRA = { name: 'otra', admin: false, cuenta: null, acceso: {}, funcion: [] }
const DARIO = { name: 'Darío', admin: true, cuenta: null, acceso: {}, funcion: [] }
let perfil: Record<string, unknown> = DARIO
vi.mock('../api/_auth.js', () => ({ exigirUsuario: async () => perfil, soloMismoOrigen: () => false }))

function llamar(req: { method: string; query?: Fila; body?: Fila }) {
  const out: { status: number; body: Fila } = { status: 0, body: {} }
  const res = { status: (s: number) => ((out.status = s), res), json: (b: Fila) => ((out.body = b), res), setHeader: () => res }
  return import('../api/_conteo-pedidos.js').then((m) => m.default({ query: {}, ...req }, res)).then(() => out)
}

describe('api/_conteo-pedidos', () => {
  beforeEach(() => {
    db.pedidos.length = 0
    db.conteos.length = 0
    perfil = DARIO
    process.env.SUPABASE_URL = 'https://b.supabase.co'
    process.env.SUPABASE_SERVICE_KEY = 'k'
    process.env.ZATTIA_SUPABASE_URL = 'https://z.supabase.co'
    process.env.ZATTIA_SUPABASE_SERVICE_KEY = 'k'
  })

  it('sólo un admin envía', async () => {
    perfil = LORENA
    expect((await llamar({ method: 'POST', body: { action: 'crear', store: 'bdi', productos: [{ pid: '1', name: 'A' }] } })).status).toBe(403)
    perfil = DARIO
    const r = await llamar({ method: 'POST', body: { action: 'crear', store: 'bdi', productos: [{ pid: '1', name: 'A' }] } })
    expect(r.status).toBe(200)
    expect(db.pedidos[0]).toMatchObject({ store: 'bdi', titulo: 'A', creado_por: 'Darío' })
  })

  it('quien cuenta lo ve; quien no, no', async () => {
    db.pedidos.push({ id: 1, store: 'bdi', estado: 'pendiente', creado_en: '2026-12-01T12:00:00Z', productos: [{ pid: '1', name: 'A' }] })
    perfil = LORENA
    const r = await llamar({ method: 'GET', query: { store: 'bdi' } })
    expect(r.status).toBe(200)
    expect((r.body.pedidos as unknown[]).length).toBe(1)
    perfil = OTRA
    expect((await llamar({ method: 'GET', query: { store: 'bdi' } })).status).toBe(403)
  })

  it('se da por hecho cuando se contó todo', async () => {
    db.pedidos.push({ id: 1, store: 'bdi', estado: 'pendiente', creado_en: '2026-12-01T12:00:00Z', productos: [{ pid: '1', name: 'A' }] })
    db.conteos.push({ store: 'bdi', fecha_aplicado: '2026-12-01T13:00:00Z', resumen: { productos: [{ pid: '1' }] } })
    const r = await llamar({ method: 'GET', query: { store: 'bdi' } })
    expect(r.body.pedidos).toEqual([])
    expect(db.pedidos[0].estado).toBe('hecho')
  })
})

describe('posición en el Conteo de depósito', async () => {
  const { posicionesPorProducto, ordenarPosicion } = await import('../lib/conteo-deposito/posicion')
  it('por producto, sólo de ese depósito, sin repetir y en orden', () => {
    const f = (deposito: string, pid: number, texto: string) => ({ deposito, product_id: pid, size_id: 1, texto })
    expect(posicionesPorProducto([f('deposito_minorista', 1, '12-10'), f('deposito_minorista', 1, '12-3'), f('deposito_minorista', 1, '12-3'), f('local', 1, 'A1'), f('deposito_minorista', 2, ' ')], 'deposito_minorista')).toEqual({ '1': ['12-3', '12-10'] })
  })
  it('ordena por número y deja sin posición al final', () => {
    expect(['13-1', null, '12-10', '12-3'].sort(ordenarPosicion)).toEqual(['12-3', '12-10', '13-1', null])
  })
})

describe('ya enviados (Darío 1-dic)', () => {
  const ped = (estado: string, pids: string[]) => ({ estado, productos: pids.map((pid) => ({ pid, name: pid })) })
  it('sólo cuentan los pendientes', () => {
    expect([...pidsEnviados([ped('pendiente', ['1', '2']), ped('hecho', ['3']), ped('cancelado', ['4'])])]).toEqual(['1', '2'])
  })
  it('sinEnviar saca lo que ya está en un conteo pendiente', () => {
    const prods = [{ pid: '1', name: 'A' }, { pid: '5', name: 'B' }]
    expect(sinEnviar(prods, [ped('pendiente', ['1'])])).toEqual([{ pid: '5', name: 'B' }])
    expect(sinEnviar(prods, [])).toEqual(prods)
  })
})
