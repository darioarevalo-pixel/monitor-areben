// Los cambios con envío en Reposición (Bruno 18-dic, Tablero 2557): lo que falta en el Local se pide con su número.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { decidirTodo } from '@/lib/reposicion/porVentas'
import { repoCfgDefault, type RepoItem } from '@/lib/reposicion/tipos'
import { sanearPedido } from '@/lib/reposicion/armado.core.js'

const h = vi.hoisted(() => ({ query: vi.fn() }))
vi.mock('../api/_auth.js', async (o) => ({ ...(await o<object>()), soloMismoOrigen: () => false, exigirUsuario: async () => ({ name: 'Bruno', admin: true, acceso: {}, funcion: [] }) }))
vi.mock('../api/_caja.js', () => ({ leerPedidosWeb: async () => ({ pedidos: [{ numero: 7758, reserva: true, prendas: [{ sku: 'A', nombre: 'A', cantidad: 1 }] }], noLeidas: 0 }) }))
vi.mock('../api/_motor-pg.js', () => ({ conMotor: async (_m: string, _q: string, fn: (pg: unknown) => unknown) => fn({ query: h.query }) }))
vi.mock('../api/_recepciones-base.js', () => ({ cfgDeMarca: () => ({ url: 'https://x.supabase.co', key: 'k' }) }))
import handler from '../api/_repo-armado.js'

const pedidos = async (linea: string, store = 'zattia') => {
  let cuerpo: { prendas: { numero: number | string }[]; noLeidas: number } | null = null
  const res = { setHeader() {}, status() { return res }, json(x: never) { cuerpo = x; return res }, end() {} }
  await handler({ method: 'GET', query: { store, linea, action: 'pedidos-web' }, headers: {} } as never, res as never)
  return cuerpo!
}
/** La consulta de los productos (antes corre la que marca los que ya llegaron). */
const deLasPrendas = () => h.query.mock.calls.find((c) => /l\.cantidad::int from cambio_envio c join venta v/.test(String(c[0])))!
afterEach(() => { vi.unstubAllEnvs(); h.query.mockReset() })

describe('los pedidos que lee Reposición', () => {
  it('los que se retiran en el local, con su cartel; en Zattia, desde el 31-dic, también los enviados a preparar; en BDI ⛔ pregunta', async () => {
    h.query.mockImplementation(async (sql: string) => ({ rows: /tn_pedido_libro/.test(sql) ? [] : [{ numero: 1002, camino: 'retira', sku: 'C', nombre: 'C', cantidad: 1 }] }))
    expect((await pedidos('zattia')).prendas.map((x) => x.numero)).toEqual([7758, 'CB-1002 · Retira en el local'])
    expect(deLasPrendas()[1]).toEqual(['zattia', true])
    h.query.mockClear(); await pedidos('bdi', 'bdi'); expect(deLasPrendas()).toBeUndefined()
  })
  it('prendida, suma los de la marca con su número; en BDI ⛔', async () => {
    vi.stubEnv('CAMBIOS_A_LOGISTICA', 'si')
    h.query.mockImplementation(async (sql: string) => ({ rows: /tn_pedido_libro/.test(sql) ? [] : [{ numero: 1001, sku: 'B', nombre: 'B', cantidad: 2 }] }))
    expect((await pedidos('stunned')).prendas[1]).toEqual({ numero: 'CB-1001', sku: 'B', nombre: 'B', cantidad: 2, reserva: true })
    expect(deLasPrendas()[1]).toEqual(['stunned', true])
    expect((await pedidos('bdi', 'bdi')).prendas).toHaveLength(1)
  })
  it('si ⛔ se pudieron leer, lo dice', async () => {
    vi.stubEnv('CAMBIOS_A_LOGISTICA', 'si'); vi.spyOn(console, 'error').mockImplementation(() => {})
    h.query.mockImplementation(async (sql: string) => { if (/tn_pedido_libro/.test(sql)) return { rows: [] }; throw new Error('x') })
    expect((await pedidos('zattia')).noLeidas).toBe(1)
  })
  it('🔴 lo ya escaneado viaja con su pedido; sin poder leerlo ⛔ manda una lista que pida de más', async () => {
    h.query.mockImplementation(async (sql: string) => ({ rows: /tn_pedido_libro/.test(sql) ? [{ numero: 7758, vid: '1_2', fuera: 1 }] : [] }))
    expect((await pedidos('zattia')).prendas[0]).toMatchObject({ numero: 7758, fuera: { '1_2': 1 } })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    h.query.mockImplementation(async (sql: string) => { if (/tn_pedido_libro/.test(sql)) throw new Error('x'); return { rows: [] } })
    expect(await pedidos('zattia')).toEqual({ error: 'No se pudieron leer los pedidos de Tienda Nube.' })
  })
})

it('lo que falta en el Local se lleva siempre, aunque sea la última del depósito', () => {
  const v = (x: Partial<RepoItem>) => ({ vid: '1-1', pid: '1', sid: '1', name: 'REMERA', size: 'M', sku: 'R', local: 0, deposito: 1, cats: [], catFallback: '', cat: '', subcat: null, vv: 0, s7: 0, ...x }) as RepoItem
  const llevar = (x: Partial<RepoItem>) => decidirTodo([v(x)], repoCfgDefault(), '2026-12-18')[0].d.llevar
  expect(llevar({ local: -1, deCambios: 1 })).toBe(1)
})
it('la preparación guarda el número del cambio', () => {
  const l = { vid: '1-1', pid: '1', sid: '1', cant: 2, paraPedido: 2 }
  expect(sanearPedido([{ ...l, nros: [7758, 'CB-1001'] }])[0].nros).toEqual([7758, 'CB-1001'])
  expect(sanearPedido([{ ...l, nros: [7758, '<b>'] }])[0].nros).toBeUndefined()
})
