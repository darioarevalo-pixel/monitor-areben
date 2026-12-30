// Reposición › «Pedir» en `api/_repo-armado.js`: quién puede qué, y qué pasa con lo del Local al enviar y al transferir.
// Lo que escribe en la tabla se prueba contra Postgres: `scripts/pide-local-prueba-pg.mjs`.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Fila = Record<string, unknown>
const tabla: Fila[] = []
function consulta(nombre: string) {
  const filtros: ((f: Fila) => boolean)[] = []
  let cambios: Fila | null = null
  const filas = () => (nombre === 'insumo' ? INSUMOS : tabla).filter((f) => filtros.every((p) => p(f)))
  const q: Record<string, unknown> = {}
  for (const m of ['select', 'order', 'limit']) q[m] = () => q
  q.eq = (c: string, v: unknown) => (filtros.push((f) => f[c] === v), q)
  q.in = (c: string, vs: unknown[]) => (filtros.push((f) => vs.includes(f[c])), q)
  q.maybeSingle = async () => ({ data: filas()[0] ?? null, error: null })
  q.update = (c: Fila) => ((cambios = c), q)
  q.insert = async (f: Fila) => (tabla.push({ ...f }), { error: null })
  q.then = (ok: (v: unknown) => unknown) => {
    const ts = filas()
    if (cambios) for (const f of ts) Object.assign(f, cambios)
    return ok({ data: ts, error: null })
  }
  return q
}
const INSUMOS: Fila[] = [
  { id: 'i1', nombre: 'Bolsas', unidad: 'paquete', marcas: [], activo: true },
  { id: 'i2', nombre: 'Cajas BDI', unidad: 'caja', marcas: ['bdi'], activo: true },
  { id: 'i3', nombre: 'Perfumina', unidad: 'unidad', marcas: ['zattia'], activo: true },
  { id: 'i4', nombre: 'Vieja', unidad: 'unidad', marcas: [], activo: false },
]
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ from: (n: string) => consulta(n) }) }))
vi.mock('../api/_motor-pg.js', () => ({ conMotor: async (_m: string, _q: string, fn: (pg: unknown) => unknown) => fn({}) }))
vi.mock('../api/_caja-corte.js', () => ({ cortesDeCaja: async () => ({ zattia: '2026-10-01T03:00:00.000Z' }) }))
vi.mock('../api/_erp-retiro-local.js', () => ({ marcarLlegados: async () => {} }))
vi.mock('../api/_repo-documento.js', async (original) => ({ ...(await original<typeof import('../api/_repo-documento.js')>()), transferirEnErp: async () => ({ ok: true, numero: 7 }) }))
const verbos = vi.hoisted(() => ({ atar: null as unknown, llamadas: [] as unknown[][] }))
vi.mock('../api/_repo-pide-local.js', () => ({
  SIN_TABLA: 'falta la tabla',
  leerPedidos: async () => ({ pedidos: [] }),
  pedir: async (_pg: unknown, ...a: unknown[]) => (verbos.llamadas.push(['pedir', ...a]), { pedidos: [] }),
  sacar: async (_pg: unknown, ...a: unknown[]) => (verbos.llamadas.push(['sacar', ...a]), { pedidos: [] }),
  atar: async (_pg: unknown, ...a: unknown[]) => (verbos.llamadas.push(['atar', ...a]), verbos.atar),
}))

const quien = (name: string, funcion: string[], x = {}) => ({ name, admin: false, cuenta: null, acceso: {}, funcion, ...x })
const LOCAL = quien('camila', ['local']), DEPOSITO = quien('dep', ['deposito']), LORENA = quien('lorena', ['administracion'], { acceso: { zattia: { reposicion: true } } }), DARIO = quien('dario', [], { admin: true })
let perfil: Fila = LOCAL
beforeEach(() => {
  tabla.length = 0
  verbos.llamadas = []
  verbos.atar = { insumos: [{ id: 'p4', nombre: 'Bolsas', unidad: 'paquete', cant: 2 }] }
  for (const k of ['ZATTIA_SUPABASE_URL', 'SUPABASE_URL']) process.env[k] = 'https://x.supabase.co'
  for (const k of ['ZATTIA_SUPABASE_SERVICE_KEY', 'SUPABASE_SERVICE_KEY']) process.env[k] = 'k'
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ ok: true, perfil }) })))
})
afterEach(() => vi.unstubAllGlobals())

async function correr(p: Fila, method: 'GET' | 'POST', datos: Fila) {
  perfil = p
  vi.resetModules()
  const { default: handler } = await import('../api/_repo-armado.js')
  const res = { code: 0, body: {} as Fila, setHeader() {}, status(c: number) { res.code = c; return res }, json(b: unknown) { res.body = b as Fila; return res }, end() { return res } }
  const auth = Buffer.from(JSON.stringify({ user: String(p.name), pass: 'p' })).toString('base64')
  const d = { store: 'zattia', linea: 'zattia', ...datos }
  await (handler as (q: unknown, s: unknown) => Promise<void>)({ method, headers: { 'x-monitor-auth': auth }, query: method === 'GET' ? d : {}, body: method === 'POST' ? d : {} }, res)
  return res
}

describe('quién puede', () => {
  it('🔴 pide SÓLO el Local; el nombre sale de la sesión', async () => {
    const datos = { action: 'pide-local-pedir', renglones: [{}], quien: 'otra' }
    for (const p of [DEPOSITO, LORENA, DARIO]) expect((await correr(p, 'POST', datos)).code).toBe(403)
    expect(verbos.llamadas).toEqual([])
    expect((await correr(LOCAL, 'POST', datos)).code).toBe(200)
    expect(verbos.llamadas[0].slice(0, 4)).toEqual(['pedir', 'zattia', [{}], 'camila'])
  })
  it('sacan el Local y Administración, y queda cuál de los dos; el Depósito ⛔', async () => {
    const datos = { action: 'pide-local-sacar', id: 'p1' }
    expect((await correr(DEPOSITO, 'POST', datos)).code).toBe(403)
    await correr(LOCAL, 'POST', datos)
    await correr(LORENA, 'POST', datos)
    expect(verbos.llamadas.map((l) => [l[3], l[4]])).toEqual([['camila', true], ['lorena', false]])
  })
  it('el Local recibe los insumos activos de Zattia o de las dos marcas; el Depósito ⛔ lee', async () => {
    const r = await correr(LOCAL, 'GET', { action: 'pide-local' })
    expect(r.body.insumos).toEqual([{ id: 'i1', nombre: 'Bolsas', unidad: 'paquete' }, { id: 'i3', nombre: 'Perfumina', unidad: 'unidad' }])
    expect((await correr(DEPOSITO, 'GET', { action: 'pide-local' })).code).toBe(403)
  })
  it('sólo Zattia: ⛔ Stunned', async () => {
    expect((await correr(LOCAL, 'POST', { action: 'pide-local-pedir', linea: 'stunned', renglones: [{}] })).code).toBe(400)
  })
})

describe('al enviar y al transferir', () => {
  const pedido = [{ pid: '10', sid: '3', name: 'TOP', size: 'S', cant: 1 }]
  const enviar = (x: Fila = {}) => correr(LORENA, 'POST', { action: 'enviar', id: 'ra2', sentido: 'llevar', pedido, delLocal: ['p1', 'p4'], ...x })
  it('🔴 el Local ⛔ manda la lista, como antes', async () => {
    expect((await correr(LOCAL, 'POST', { action: 'enviar', id: 'ra2', sentido: 'llevar', pedido })).code).toBe(403)
  })
  it('ata lo del Local y los insumos viajan con la lista', async () => {
    expect((await enviar()).code).toBe(200)
    expect(verbos.llamadas[0].slice(0, 4)).toEqual(['atar', 'zattia', ['p1', 'p4'], 'ra2'])
    expect(tabla[0].insumos).toEqual([{ id: 'p4', nombre: 'Bolsas', unidad: 'paquete', cant: 2 }])
  })
  it('sin nada del Local ⛔ nombra la columna: puede faltar la migración', async () => {
    await enviar({ delLocal: undefined })
    expect(verbos.llamadas).toEqual([])
    expect('insumos' in tabla[0]).toBe(false)
  })
  it('🔴 si lo del Local falla, la lista anterior sigue en pie', async () => {
    tabla.push({ id: 'ra1', store: 'zattia', linea: 'zattia', sentido: 'llevar', estado: 'para_preparar', pedido })
    verbos.atar = { status: 500, error: 'falta la tabla' }
    expect((await enviar()).code).toBe(500)
    expect(tabla.map((f) => [f.id, f.estado])).toEqual([['ra1', 'para_preparar']])
  })
  it('lo marcado queda al guardar y al transferir; descartar lo desmarca', async () => {
    const poner = () => { tabla.length = 0; tabla.push({ id: 'ra1', store: 'zattia', linea: 'zattia', sentido: 'llevar', estado: 'en_curso', pedido: [{ vid: '10_3', ...pedido[0] }], escaneos: {}, faltantes: {}, transfer: null, enviado: { en: 'x', pedido }, insumos: [{ id: 'p4', nombre: 'Bolsas', unidad: 'paquete', cant: 2 }] }) }
    const listo = () => (tabla[0].insumos as Fila[])[0].listo
    poner()
    await correr(DEPOSITO, 'POST', { action: 'guardar', id: 'ra1', escaneos: {}, insumos: { p4: true } })
    expect(listo()).toBe(true)
    await correr(DEPOSITO, 'POST', { action: 'cancelar', id: 'ra1' })
    expect([tabla[0].estado, listo()]).toEqual(['para_preparar', undefined])
    poner()
    await correr(DEPOSITO, 'POST', { action: 'transferir', id: 'ra1', escaneos: { '10_3': 1 }, insumos: { p4: true } })
    expect([tabla[0].estado, listo()]).toEqual(['transferido', true])
  })
})
