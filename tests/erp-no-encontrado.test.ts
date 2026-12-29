// «Producto no encontrado» de un pedido (Bruno 29-dic-2026): la incidencia sale de las preparaciones cerradas y la venta, y se cierra sola.
// El caso es el del 29-dic: 4 productos, ninguno escaneado; dos eran del pedido 7923 y uno del 7914.
import { beforeEach, describe, expect, it, vi } from 'vitest'
const m = vi.hoisted(() => ({ ajuste: vi.fn() }))
vi.mock('../motor/stock/sin-stock.mjs', () => ({ descontarSinStock: (...a: unknown[]) => m.ajuste(...a) }))
vi.mock('../api/_recepciones-base.js', () => ({ cfgDeMarca: (m: string) => ({ url: m, key: 'k' }) }))
import { conMarca, incidenciaDe, pedidosConFaltantes, seAjustan, separarNoEncontrados } from '../lib/erp/no-encontrado.core.js'
import { accionNoEncontrado, ajustarNoEncontrado, incidenciaParaStock, noEncontradoDe, noEncontradosAbiertos } from '../api/_erp-no-encontrado.js'
import { filaDeNoEncontrado } from '../lib/erp/posventa.core.js'

const ren = (pid: string, sid: string, name: string, size: string, nros?: (number | string)[], cant = nros?.length || 1) => ({ vid: `${pid}_${sid}`, pid, sid, sku: `S${pid}`, name, size, cant, ...(nros ? { paraPedido: nros.length, nros } : {}) })
const PEDIDO = [ren('1', '1', 'SHORT KAOS', '36', [7914]), ren('2', '1', 'BLUSA MILA', 'BLANCO', [7923]), ren('3', '1', 'VESTIDO HEAVEN', 'M', [7923]), ren('4', '1', 'BOMBACHA JULIET', 'M')]
const todos = (p: { vid: string }[], m = 'no-estaba') => Object.fromEntries(p.map((l) => [l.vid, m]))
const armado = (o: Record<string, unknown> = {}) => ({ id: 'a1', linea: 'zattia', sentido: 'llevar', cerrado_en: '2026-12-29T12:00:00+00:00', pedido: PEDIDO, faltantes: todos(PEDIDO), escaneos: {}, ...o })
const venta = (o: Record<string, unknown> = {}) => ({ estado: 'confirmada', estado_tn: 'a_preparar', lineas: [{ product_id: '2', size_id: '1', quedan: 1 }, { product_id: '3', size_id: '1', quedan: 1 }], cambio: null, ...o })
const caso = (as = [armado()], k = 'zattia:7923') => pedidosConFaltantes(as).get(k)!

describe('la incidencia', () => {
  it('una por pedido, con todos sus productos; lo que era sólo para reponer ⛔ abre', () => {
    const m = pedidosConFaltantes([armado()])
    expect([...m.keys()].sort()).toEqual(['zattia:7914', 'zattia:7923'])
    const i = incidenciaDe(caso(), venta(), null)!
    expect(i).toMatchObject({ estado: 'abierta', pedido: 7923, avisada_en: null })
    expect(i.productos.map((p) => [p.nombre, p.estado])).toEqual([['BLUSA MILA · BLANCO', 'falta'], ['VESTIDO HEAVEN · M', 'falta']])
  })
  it('«Pendiente», «Rechazada», traer y lo de antes del 28-dic ⛔ abren', () => {
    for (const a of [armado({ faltantes: todos(PEDIDO, 'despues') }), armado({ faltantes: todos(PEDIDO, 'rechazada') }), armado({ sentido: 'traer' }), armado({ cerrado_en: '2026-12-20T12:00:00Z' })]) expect(pedidosConFaltantes([a]).size).toBe(0)
  })
  it('dos pedidos del mismo producto y 1 escaneada: falta la del segundo; un cambio con envío (CB) ⛔ abre', () => {
    const p = [ren('5', '1', 'TOP', 'S', [8001, 8002, 'CB-1001'])]
    expect([...pedidosConFaltantes([armado({ pedido: p, faltantes: todos(p), escaneos: { '5_1': 1 } })]).keys()]).toEqual(['zattia:8002'])
  })
  it('se cierra sola: escaneada en otra preparación, pedido armado, producto cambiado o eliminado, venta cancelada', () => {
    const p2 = PEDIDO.slice(1, 3)
    const otra = armado({ id: 'a2', cerrado_en: '2026-12-29T15:00:00Z', pedido: p2, faltantes: {}, escaneos: { '2_1': 1, '3_1': 1 } })
    expect(incidenciaDe(caso([otra, armado()]), venta(), null)).toMatchObject({ estado: 'cerrada', cierre: 'Encontrado', cerrada_en: '2026-12-29T15:00:00.000Z' })
    expect(incidenciaDe(caso(), venta({ estado_tn: 'listo' }), null)).toMatchObject({ estado: 'cerrada', cierre: 'Encontrado' })
    const fuera = { lineas: [{ product_id: '2', size_id: '1', quedan: 0 }, { product_id: '3', size_id: '1', quedan: 0 }, { product_id: '9', size_id: '1', quedan: 1 }] }
    expect(incidenciaDe(caso(), venta({ ...fuera, cambio: { en: '2026-12-29T16:00:00Z', usuario: 'Lorena', entra: true } }), null)).toMatchObject({ cierre: 'Producto cambiado', cerrada_por: 'Lorena' })
    expect(incidenciaDe(caso(), venta({ ...fuera, cambio: { en: '2026-12-29T16:00:00Z', usuario: 'Lorena', entra: false } }), null)).toMatchObject({ cierre: 'Producto eliminado' })
    expect(incidenciaDe(caso(), venta({ estado: 'anulada', anulada_en: '2026-12-29T17:00:00Z', anulada_por: 'Gise' }), null)).toMatchObject({ cierre: 'Venta cancelada', cerrada_por: 'Gise' })
  })
  it('se elimina uno y el otro sigue faltando: sigue abierta', () => {
    const i = incidenciaDe(caso(), venta({ lineas: [{ product_id: '2', size_id: '1', quedan: 0 }, { product_id: '3', size_id: '1', quedan: 1 }], cambio: { en: '2026-12-29T16:00:00Z', usuario: 'L', entra: false } }), null)!
    expect(i.estado).toBe('abierta')
    expect(i.productos.map((p) => p.estado)).toEqual(['fuera', 'falta'])
  })
  it('«Marcar encontrado» vale hasta que vuelve a faltar', () => {
    const marcas = { encontrados: { '2_1': { en: '2026-12-29T13:00:00Z', por: 'Lorena' }, '3_1': { en: '2026-12-29T13:05:00Z', por: 'Lorena' } } }
    expect(incidenciaDe(caso(), venta(), marcas)).toMatchObject({ estado: 'cerrada', cierre: 'Encontrado', cerrada_por: 'Lorena' })
    expect(incidenciaDe(caso([armado(), armado({ id: 'a2', cerrado_en: '2026-12-30T12:00:00Z' })]), venta(), marcas)).toMatchObject({ estado: 'abierta' })
  })
  it('un producto que ⛔ es de esa venta ⛔ abre nada', () => { expect(incidenciaDe(caso(), venta({ lineas: [{ product_id: '99', size_id: '1', quedan: 1 }] }), null)).toBe(null) })
  it('el stock: sólo lo que falta queda sin ajuste', () => {
    const i = incidenciaDe(caso(), venta(), null), items = [{ product_id: 2, size_id: 1 }, { product_id: 9, size_id: 1 }]
    expect(separarNoEncontrados(items, i)).toEqual({ sinAjuste: [items[0]], conAjuste: [items[1]] })
    expect(separarNoEncontrados(items, { ...i, estado: 'cerrada' }).conAjuste).toHaveLength(2)
    expect(separarNoEncontrados(items, null).conAjuste).toHaveLength(2)
  })
  it('se ajusta solo si el Depósito queda en 0; con más unidades, en 0 o ya contado, ⛔', () => {
    const con = (n: number | null) => { const i = incidenciaDe(caso(), venta(), null)!; return { ...i, productos: i.productos.map((p) => ({ ...p, en_deposito: p.product_id === 2 ? n : 1 })) } }
    const mila = [{ product_id: '2', size_id: '1', cantidad: 1 }]
    expect(seAjustan(con(1), mila)).toEqual([{ product_id: 2, size_id: 1, sku: 'S2', cantidad: 1 }])
    for (const n of [2, 0, -1, null]) expect(seAjustan(con(n), mila)).toEqual([])
    expect(seAjustan({ ...con(1), estado: 'cerrada' }, mila)).toEqual([])
    expect(seAjustan(con(1), [])).toEqual([])
  })
  it('las marcas nacen «sin aviso»: ⛔ cuentan en la bandeja de Administración', () => {
    expect(conMarca(null, { tienda: 'zattia', store: 'zattia', pedido: 7923, accion: 'no-encontrado-avisada', variante: null, usuario: 'L', ahora: 'x' })).toMatchObject({ clave: 'pedido-no-encontrado:zattia:7923', estado: 'sin_aviso', datos: { avisada_en: 'x' } })
  })
})

const ID = '11111111-1111-1111-1111-111111111111'
let alertas: Record<string, unknown>[] = [], armados: unknown[] = [], filas: unknown[] = [], roto = false, hay: unknown[] = [], ajustes: unknown[] = [], noEnc: unknown[] = []
const supabase = () => ({ from: (t: string) => {
  let claves: unknown[] | null = null, tipo: unknown = null
  const q: Record<string, unknown> = {}
  for (const m of ['select', 'gte', 'order', 'limit', 'contains']) q[m] = () => q
  q.eq = (c: string, v: unknown) => { if (c === 'tipo') tipo = v; return q }
  q.in = (_c: string, v: unknown[]) => { claves = v; return q }
  q.upsert = async (f: Record<string, unknown>) => { alertas = [...alertas.filter((a) => a.clave !== f.clave), f]; return { error: null } }
  q.then = (ok: (x: unknown) => unknown) => Promise.resolve(roto ? { data: null, error: { message: 'caída' } } : { data: t === 'repo_armado' ? armados : tipo === 'no-encontrado' ? noEnc : alertas.filter((a) => claves?.includes(a.clave)), error: null }).then(ok)
  return q
} })
const deps = { supabase, ahora: Date.parse('2026-12-29T13:00:00Z'), conMotor: async (_m: string, _q: string, fn: (pg: unknown) => unknown) => fn({ query: async (sql: string) => ({ rows: sql.includes('from stock_movimiento') ? hay : sql.includes('from stock_ajuste') ? ajustes : filas }) }) }
const V = { id: ID, numero: 33910, marca: 'zattia', tienda: 'zattia', pedido: 7923, cliente: 'Ana', ocurrida_en: '2026-12-28T21:00:00Z', ...venta() }
beforeEach(() => { alertas = []; armados = [armado()]; filas = [V]; roto = false; ajustes = []; noEnc = []
  hay = [{ product_id: '2', size_id: '1', n: 1 }, { product_id: '3', size_id: '1', n: 4 }]; m.ajuste.mockReset().mockResolvedValue({ ok: true, ajuste: { numero: 90 } }) })

describe('el servidor', () => {
  it('Marcar avisado y encontrado: se guarda, y con los dos encontrados se cierra', async () => {
    const pedir = (accion: string, x = {}) => accionNoEncontrado({ accion, body: { marca: 'zattia', ventaId: ID, ...x }, usuario: 'Lorena' }, deps) as Promise<{ incidencia: { estado: string; avisada_en: string | null }; status?: number }>
    expect((await pedir('no-encontrado-avisada')).incidencia).toMatchObject({ estado: 'abierta', avisada_en: '2026-12-29T13:00:00.000Z' })
    expect((await pedir('no-encontrado-encontrado', { variante: '2_1' })).incidencia.estado).toBe('abierta')
    expect(await pedir('no-encontrado-encontrado', { variante: '2_1' })).toMatchObject({ status: 409 })
    expect((await pedir('no-encontrado-encontrado', { variante: '3_1' })).incidencia).toMatchObject({ estado: 'cerrada', cierre: 'Encontrado', avisada_en: '2026-12-29T13:00:00.000Z' })
    expect(alertas).toHaveLength(1)
  })
  it('Posventa: la abierta, como fila del Local que abre la venta', async () => {
    const [x] = await noEncontradosAbiertos('zattia', deps) as { incidencia: Record<string, unknown> }[]
    expect(filaDeNoEncontrado({ ...x.incidencia, marca: 'zattia', cliente: 'Ana', venta_id: ID, venta_numero: 33910, venta_cuando: null })).toMatchObject({ envio: 'revisar', tipo: 'no_encontrado', responsable: 'local', etapa: 'Sin avisar', producto: 'BLUSA MILA · BLANCO · VESTIDO HEAVEN · M', abrir: { a: 'venta', id: ID } })
  })
  const enDep = async () => ((await incidenciaParaStock({ marca: 'zattia', id: ID }, deps)) as { deposito: string; productos: { en_deposito: number | null }[] })
  it('el Depósito: lo que dice el sistema; lo que ya se contó después de faltar va null', async () => {
    expect(await enDep()).toMatchObject({ deposito: 'deposito', productos: [{ en_deposito: 1 }, { en_deposito: 4 }] })
    const alerta = (o: object) => ({ estado: 'resuelta', resuelta_en: '2026-12-29T14:00:00Z', datos: { pid: '2', sid: '1' }, ...o })
    noEnc = [alerta({})]
    expect((await enDep()).productos[0].en_deposito).toBe(null)
    for (const a of [alerta({ estado: 'abierta', resuelta_en: null }), alerta({ resuelta_en: '2026-12-29T11:00:00Z' }), alerta({ datos: { pid: '2', sid: '1', lado: 'local' } })]) { noEnc = [a]; expect((await enDep()).productos[0].en_deposito).toBe(1) }
    noEnc = []; ajustes = [{ product_id: '2', size_id: '1', en: new Date('2026-12-29T14:00:00Z') }]
    expect((await enDep()).productos[0].en_deposito).toBe(null)
  })
  it('el ajuste: sólo el que queda en 0, en el Depósito; si falla lo dice y ⛔ tira', async () => {
    const x = { marca: 'zattia', linea: 'zattia', incidencia: await enDep(), salen: [{ product_id: 2, size_id: 1, cantidad: -1 }, { product_id: 3, size_id: 1, cantidad: -1 }], usuario: 'Lorena', ref: `cancelar:${ID}`, detalle: 'd' }
    expect(await ajustarNoEncontrado(x, deps)).toEqual({ numero: 90, deposito: 'deposito' })
    expect(m.ajuste).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ deposito: 'deposito', ref: `no-encontrado:cancelar:${ID}`, pedido: null, faltan: [{ product_id: 2, size_id: 1, sku: 'S2', cantidad: 1 }] }))
    m.ajuste.mockRejectedValue(new Error('caída'))
    expect(await ajustarNoEncontrado(x, deps)).toEqual({ error: 'No se pudo hacer el ajuste.' })
    m.ajuste.mockClear()
    expect(await ajustarNoEncontrado({ ...x, salen: x.salen.slice(1) }, deps)).toBe(null)
    expect(m.ajuste).not.toHaveBeenCalled()
  })
  it('si ⛔ se puede leer: la ficha sigue sin ella; el stock ⛔ adivina', async () => {
    roto = true
    expect(await noEncontradoDe({ marca: 'zattia', id: ID }, deps)).toBe(null)
    await expect(incidenciaParaStock({ marca: 'zattia', id: ID }, deps)).rejects.toThrow('caída')
  })
})
