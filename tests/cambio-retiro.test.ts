// «RETIRA EN EL LOCAL» en el servidor (Bruno 22-dic-2026): quién lo pide, qué viaja, qué ve Reposición, cómo lo abre la Caja y qué vuelve al depósito.
// Que la reserva y el stock cierren lo prueba el motor contra Postgres (`test/cambio-retiro-pg.mjs`).
import { tituloEtiquetaPedido } from '@/lib/reposicion/paraPedido'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { estadoCambioEnvio, ofreceRetiro, pasosCambioEnvio, retiroVencido, veRetiro } from '../lib/erp/cambio-envio.core.js'
import { ESTADO } from '../lib/erp/ventas-lista.core.js'
import { filasDeCambio } from '../lib/erp/posventa.core.js'
import { leerBusqueda, leerCambiar } from '../lib/erp/venta.core.js'
import { sanearPedido } from '../lib/reposicion/armado.core.js'

const h = vi.hoisted(() => ({ marcar: vi.fn() }))
vi.mock('../motor/venta/cambio-envio.mjs', () => ({ marcarEnLocal: (...a: unknown[]) => h.marcar(...a) }))
import { alDepositoDe, conRetiros, frenoDelRetiro, marcarLlegados, ventaDelCB } from '../api/_erp-retiro-local.js'

const V = '11111111-1111-4111-8111-111111111111', L = '22222222-2222-4222-8222-222222222222', C = '33333333-3333-4333-8333-333333333333'
const hace = (d: number) => new Date(Date.now() - d * 864e5).toISOString()
beforeEach(() => { h.marcar.mockReset().mockResolvedValue({ ok: true, marcados: [{ id: C, numero: 1001 }] }); vi.spyOn(console, 'error').mockImplementation(() => {}) })
afterEach(() => { vi.restoreAllMocks() })

describe('las reglas', () => {
  it('🔓 abierto al equipo, y en BDI ⛔', () => {
    expect([veRetiro({ name: 'Bruno Arevalo', admin: true }), veRetiro({ name: 'Bruno Arevalo' }), veRetiro({ name: 'Otra', admin: true }), veRetiro(null)]).toEqual([true, true, true, true])
    expect(['bdi', 'zattia', 'stunned'].map(ofreceRetiro)).toEqual([false, true, true])
  })
  it('cada estado tiene su nombre en la lista; a los 7 días avisa y sigue en curso', () => {
    const c = { camino: 'retira', estado: 'en_curso', diferencia: 2000, envio: null }
    const de = (x: object) => estadoCambioEnvio({ ...c, ...x })
    expect([de({}), de({ en_local_en: hace(6.9) }), de({ en_local_en: hace(7.1) })]).toEqual(['cambio_enlocal', 'cambio_retirado', 'cambio_vencido'])
    for (const k of ['cambio_enlocal', 'cambio_retirado', 'cambio_vencido']) expect(ESTADO[k]).toBeTruthy()
    expect(retiroVencido({ ...c, estado: 'cancelado', en_local_en: hace(9) })).toBe(false)
    expect(pasosCambioEnvio({ ...c, estado: 'cerrado' }).every((p) => p.ok)).toBe(true)
  })
  it('Posventa: ⛔ «Por volver» ni «Por salir»; aparece recién vencido, para cancelarlo', () => {
    const c = { id: C, numero: 1001, camino: 'retira', marca: 'zattia', venta_id: V, creado_en: hace(9), sale: [{ nombre: 'JEAN · 36' }], entra: [{ nombre: 'JEAN · 38' }] }
    expect(filasDeCambio({ ...c, en_local_en: null })).toEqual([]); expect(filasDeCambio({ ...c, en_local_en: hace(2) })).toEqual([])
    const [f, ...mas] = filasDeCambio({ ...c, en_local_en: hace(8) })
    expect(mas).toEqual([]); expect(f).toMatchObject({ ref: 'CB-1001', envio: 'revisar', producto: 'JEAN · 38' }); expect(f.etapa).toMatch(/^No lo retiró · venció \d\d\/\d\d$/)
  })
  it('la etiqueta: el CB grande y «Retira en el local» en su renglón; la de un pedido sigue igual', () => {
    expect(tituloEtiquetaPedido('CB-1001 · Retira en el local')).toEqual({ titulo: 'CB-1001', nota: 'Retira en el local' })
    expect(tituloEtiquetaPedido('CB-1001')).toEqual({ titulo: 'CB-1001', nota: '' })
    expect(tituloEtiquetaPedido(7761)).toEqual({ titulo: 'PEDIDO 7761', nota: '' })
  })
  it('la preparación de Reposición conserva el número con «Retira en el local»', () => {
    const l = { vid: '1-1', pid: '1', sid: '1', cant: 1, paraPedido: 1 }
    expect(sanearPedido([{ ...l, nros: ['CB-1001 · Retira en el local'] }])[0].nros).toEqual(['CB-1001 · Retira en el local'])
    expect(sanearPedido([{ ...l, nros: ['CB-1001 · otra cosa'] }])[0].nros).toBeUndefined()
  })
})

describe('lo que entra', () => {
  it('se busca por CB; el número solo sigue siendo el de la venta', () => {
    expect(['CB-1001', 'cb1001', 'cb 1001'].map((q) => leerBusqueda({ q }))).toEqual(Array(3).fill(expect.objectContaining({ cb: 1001, numero: null, cliente: null })))
    expect(leerBusqueda({ q: '1001' })).toMatchObject({ cb: null, numero: 1001 })
    expect(leerBusqueda({ q: 'cbarrios' })).toMatchObject({ cb: null, cliente: 'cbarrios' })
  })
  it('el cambio lleva su CB sólo con la venta, ⛔ suelto ni con una falla', () => {
    const b = { id: C, ventaId: V, cambioId: C, devueltas: [{ lineaId: L, cantidad: 1 }], items: [] }
    expect(leerCambiar(b).cambioId).toBe(C); expect(leerCambiar({ ...b, cambioId: undefined }).cambioId).toBeNull()
    for (const x of [{ cambioId: '1001' }, { fallaId: C }, { varias: true }]) expect(leerCambiar({ ...b, ...x }).error).toBe('El cambio que se retira va con su venta.')
  })
})

describe('trajo otra cosa: el cambio común cancela el CB', () => {
  const b = { id: C, ventaId: V, cancelaCambioId: C, devueltas: [{ lineaId: L, cantidad: 1 }], items: [] }
  it('viaja sólo con su venta, y ⛔ junto con retirarlo o con una falla', () => {
    expect(leerCambiar(b)).toMatchObject({ cancelaCambioId: C, cambioId: null })
    for (const x of [{ cancelaCambioId: '1001' }, { cambioId: C }, { fallaId: C }, { varias: true }]) expect(leerCambiar({ ...b, ...x }).error).toBe('El cambio que se cancela va con su venta.')
  })
  it('frena sólo el que ya se retiró o el de otra venta', async () => {
    const f = (c: object | null) => frenoDelRetiro({ query: async (sql: string) => ({ rows: /from venta /.test(sql) || !c ? [] : [c] }) }, { id: C, ventaId: V, cambioRef: 'x', cancela: true })
    expect([await f({ numero: 1001, estado: 'en_curso', llego: 'x' }), await f({ numero: 1001, estado: 'cancelado', llego: 'x' })]).toEqual([null, null])
    expect(await f({ numero: 1001, estado: 'cerrado', llego: 'x' })).toMatch(/ya se retiró/); expect(await f(null)).toMatch(/no es de esta venta/)
  })
})

describe('llegó al local', () => {
  const conMotor = async (_m: string, _q: string, fn: (pg: unknown) => unknown) => fn({})
  it('lo de la tanda viaja como producto:talle; BDI ⛔ pregunta', async () => {
    await marcarLlegados({ linea: 'zattia', llegaron: { '9_2': 1, '9_3': 0 }, usuario: 'Lorena' }, { conMotor })
    expect(h.marcar.mock.calls[0][1]).toEqual({ marca: 'zattia', usuario: 'Lorena', llegaron: new Map([['9:2', 1]]) })
    await marcarLlegados({ linea: 'stunned', llegaron: [{ product_id: '7', size_id: '1', cantidad: 3, recibida: 2 }], usuario: '' }, { conMotor })
    expect(h.marcar.mock.calls[1][1].llegaron).toEqual(new Map([['7:1', 2]]))
    expect(await marcarLlegados({ linea: 'bdi', llegaron: {} }, { conMotor })).toEqual([]); expect(h.marcar).toHaveBeenCalledTimes(2)
  })
  it('🔴 si falla ⛔ lanza: la transferencia ya se hizo', async () => {
    h.marcar.mockRejectedValue(new Error('se cortó'))
    expect(await marcarLlegados({ linea: 'zattia' }, { conMotor })).toEqual([])
    expect(await marcarLlegados({ linea: 'zattia' }, { conMotor: async () => ({ status: 409, error: 'Todavía no disponible.' }) })).toEqual([])
  })
})

/** Un supabase de mentira: guarda los filtros y contesta `r`. */
const sbDe = (r: { data?: unknown; error?: unknown }) => {
  const filtros: unknown[][] = []
  const x: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: null, error: null, ...r }).then(ok) }
  for (const k of ['select', 'eq', 'in', 'not', 'limit']) x[k] = (...a: unknown[]) => { filtros.push([k, ...a]); return x }
  return { from: () => x, filtros }
}
describe('la Caja lo abre cargado', () => {
  const ventas = [{ id: V, marca: 'zattia', numero: 32990 }], nombres = async () => new Map([['9/2', { nombre: 'JEAN DIMPLE', talle: '38', codigo: '779' }]])
  const conMotor = async (_m: string, _q: string, fn: (pg: unknown) => unknown) => fn({ query: async () => ({ rows: [{ deposito: 'local', n: 1 }, { deposito: 'deposito', n: 4 }] }) })
  const fila = { id: C, venta_id: V, marca: 'zattia', numero: 1001, camino: 'retira', estado: 'en_curso', en_local_en: '2026-12-20T15:00:00Z', cambio_envio_linea: [
    { n: 1, lado: 'entra', venta_linea_id: null, product_id: 9, size_id: 2, sku: 'Z-38', nombre: 'JEAN DIMPLE · 38', cantidad: 1 }, { n: 1, lado: 'sale', venta_linea_id: L, product_id: 9, size_id: 1, sku: 'Z-36', nombre: 'JEAN DIMPLE · 36', cantidad: 1 }] }
  it('con lo que devuelve y lo que se lleva', async () => {
    const [v] = await conRetiros(sbDe({ data: [fila] }), 'zattia', ventas, { conMotor, nombres })
    expect(v.retira).toEqual({ id: C, numero: 1001, hasta: '27/12', devuelve: [{ lineaId: L, cantidad: 1 }],
      lleva: [{ cantidad: 1, stock: { local: 1, deposito: 4, fuente: 'erp', atras: [] }, variante: { product_id: 9, size_id: 2, product_name: 'JEAN DIMPLE', size_name: '38', sku: 'Z-38', barcode: '779' } }] })
  })
  it('🔴 el que todavía ⛔ llegó va en `enCamino`, ⛔ en `retira`, y ⛔ lee el stock', async () => {
    const [v, otra] = await conRetiros(sbDe({ data: [{ ...fila, en_local_en: null }] }), 'zattia', [...ventas, { id: C, marca: 'zattia', numero: 1 }], { conMotor: async () => { throw new Error('⛔') }, nombres })
    expect(v.enCamino).toEqual({ numero: 1001, devuelve: [{ lineaId: L, cantidad: 1 }] }); expect(v.retira).toBeUndefined(); expect(otra.enCamino).toBeUndefined()
  })
  it('sin la migración o sin poder leer, las ventas salen igual', async () => {
    for (const error of [{ code: '42703', message: 'x' }, { code: 'XX', message: 'x' }]) expect(await conRetiros(sbDe({ error }), 'zattia', ventas, { conMotor, nombres })).toEqual(ventas)
    expect(await conRetiros(sbDe({ data: [fila] }), 'bdi', ventas, { conMotor, nombres })).toEqual(ventas)
    expect(await ventaDelCB(sbDe({ error: { code: '42P01' } }), 1001)).toBeNull(); expect(await ventaDelCB(sbDe({ data: [{ venta_id: V }] }), 1001)).toBe(V)
  })
  it('el freno se dice antes de esperar la transferencia, y ⛔ frena el reintento del que ya entró', async () => {
    const db = (c: object | null, ya = false) => ({ query: async (sql: string) => ({ rows: /from venta /.test(sql) ? (ya ? [{}] : []) : c ? [c] : [] }) })
    const f = (c: object | null, ya?: boolean) => frenoDelRetiro(db(c, ya), { id: C, ventaId: V, cambioRef: 'x' })
    expect(await f({ numero: 1001, estado: 'en_curso', llego: 'x' })).toBeNull(); expect(await f({ numero: 1001, estado: 'en_curso', llego: null })).toMatch(/todavía no está en el local/)
    expect(await f({ numero: 1001, estado: 'cancelado', llego: 'x' })).toMatch(/cancelado/); expect(await f(null)).toMatch(/no es de esta venta/); expect(await f(null, true)).toBeNull()
  })
})

describe('qué vuelve al depósito', () => {
  const volvio = [{ p: '9', nombre: 'JEAN', talle: '36', cantidad: 1 }]
  const de = (solicitado: number | null, online = ['9'], falla = false) => alDepositoDe({ query: async (sql: string) => ({ rows: /cambio_envio_linea/.test(sql) ? [{ p: '9', nombre: 'JEAN · 38', cantidad: solicitado }] : volvio }) },
    { ventaId: V, cambioId: solicitado == null ? null : C }, { leer: async () => { if (falla) throw new Error('x'); return new Set(online) } })
  it('lo que devolvió, en cualquier cambio; lo solicitado de un CB, sólo si ⛔ se lo llevó', async () => {
    expect([await de(null), await de(0), await de(1), await de(2)]).toEqual([['JEAN · 36'], ['JEAN · 36'], ['JEAN · 36', 'JEAN · 38'], ['JEAN · 36', 'JEAN · 38 × 2']])
  })
  it('lo que ⛔ es Exclusivo online se exhibe normal; sin poder leerlo, ⛔ se afirma nada', async () => {
    expect(await de(1, ['5'])).toEqual([]); expect(await de(1, ['9'], true)).toEqual([])
  })
})
