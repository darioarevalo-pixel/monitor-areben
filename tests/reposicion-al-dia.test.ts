// Lorena 30-dic-2026 (#c9009452, #762ebbb7): lo ya llevado ⛔ se vuelve a pedir, y la lista de ayer se prepara con lo de hoy.
import { describe, expect, it, vi } from 'vitest'
import { listaAlDia } from '../api/_repo-al-dia.js'
import { llevadoDePedidos, pedidoAlDia } from '@/lib/reposicion/al-dia.core.js'
import { descontarReservas, reservadasEnPedidos, separarNegativos, sumarDeudaVieja, unidadesEnPedidos, type LlevadoAntes, type PrendaPedido } from '@/lib/reposicion/paraPedido'
import type { RepoItem } from '@/lib/reposicion/tipos'

const v = (local: number) => [{ vid: '1_1', pid: '1', sid: '1', name: 'CORPIÑO TAYRA VIOLETA', size: 'M', sku: 'TAY', barcode: '', local, deposito: 3 }] as unknown as RepoItem[]
const prenda = (x: Partial<PrendaPedido> = {}) => ({ numero: 7939, sku: 'TAY', nombre: 'CORPIÑO TAYRA VIOLETA', cantidad: 1, reserva: true, ...x }) as PrendaPedido
/** Lo que pide la pantalla: el negativo que queda, con las mismas funciones y en el mismo orden. */
const pide = (local: number, prendas: PrendaPedido[], llevado: LlevadoAntes[] = []) => {
  const inv = sumarDeudaVieja(v(local), prendas, llevado)
  const r = separarNegativos(descontarReservas(inv, reservadasEnPedidos(inv, prendas)), unidadesEnPedidos(inv, prendas))
  return Math.max(0, -r.inv[0].local)
}

describe('🔴 lo ya llevado ⛔ paga la deuda vieja del Local (#7939)', () => {
  const llevado = [{ vid: '1_1', numero: 7939, n: 1, deuda: 2 }]
  it('en −2 pide 1; llevada, con el libro en −1, ⛔ la vuelve a pedir', () => {
    expect(pide(-2, [prenda()])).toBe(1)
    expect(pide(-1, [prenda()])).toBe(1) // así fallaba
    expect(pide(-1, [prenda()], llevado)).toBe(0)
  })
  it('otro pedido de lo mismo sí se pide', () => {
    expect(pide(-1, [prenda(), prenda({ numero: 7950 })], llevado)).toBe(1)
  })
  it('si la llevada se vendió en el local, se vuelve a pedir', () => {
    expect(pide(-2, [prenda()], llevado)).toBe(1)
  })
  it('sin deuda, o ya escaneada, ⛔ cambia nada', () => {
    const inv = v(1)
    expect(sumarDeudaVieja(inv, [prenda()], [])).toBe(inv)
    expect(sumarDeudaVieja(v(-2), [prenda({ fuera: { '1_1': 1 } } as Partial<PrendaPedido>)], llevado)[0].local).toBe(-2)
  })
})

describe('llevadoDePedidos', () => {
  const a = { pedido: [{ vid: '1_1', cant: 3, nros: [7939, 7940] }, { vid: '2_1', cant: 1 }], transfer: { tandas: [{ erp: 80, prendas: { '1_1': 1, '2_1': 1 } }, { erp: 81, prendas: { '1_1': 2 } }] } }
  it('las primeras son de los pedidos, en orden y por tanda', () => {
    expect(llevadoDePedidos([a], [7939, 7940])).toEqual([{ vid: '1_1', numero: 7939, n: 1, erp: 80 }, { vid: '1_1', numero: 7940, n: 1, erp: 81 }])
    expect(llevadoDePedidos([a], [1])).toEqual([])
  })
})

describe('🔴 la lista enviada ayer se prepara con lo de hoy (#7923)', () => {
  const l = (x: object) => ({ vid: '1_1', pid: '1', sid: '1', cant: 1, ...x })
  const nada = { salieron: {}, cerrados: [], deposito: {} }
  it('sale lo ya escaneado y lo del pedido cerrado', () => {
    const p = [l({ nros: [7923], paraPedido: 1 }), l({ vid: '2_1', nros: [7924], paraPedido: 1 }), l({ vid: '3_1' })]
    const r = pedidoAlDia(p, { salieron: { 7923: { '1_1': 1 } }, cerrados: [7924], deposito: {} })
    expect(r).toEqual({ pedido: [p[2]], menos: 2 })
  })
  it('de un renglón compartido sale sólo lo de ese pedido', () => {
    const r = pedidoAlDia([l({ cant: 3, paraPedido: 2, nros: [7923, 7930] })], { ...nada, salieron: { 7923: { '1_1': 1 } } })
    expect(r).toEqual({ pedido: [l({ cant: 2, paraPedido: 1, nros: [7930] })], menos: 1 })
  })
  it('lo que ya ⛔ hay en el Depósito sale; sin ese dato ⛔ se toca', () => {
    expect(pedidoAlDia([l({ cant: 3 })], { ...nada, deposito: { '1_1': 1 } })).toEqual({ pedido: [l({ cant: 1 })], menos: 2 })
    expect(pedidoAlDia([l({ cant: 3 })], nada).menos).toBe(0)
  })
  it('la funda para la pared (BDI) ⛔ se toca', () => {
    const f = l({ exhib: { ref: 'x' } })
    expect(pedidoAlDia([f], { ...nada, deposito: { '1_1': 0 } })).toEqual({ pedido: [f], menos: 0 })
  })
})

describe('listaAlDia: lo que lee el servidor', () => {
  const armado = { sentido: 'llevar', store: 'zattia', linea: 'zattia', enviado: { en: '2026-12-29T11:15:35Z' }, pedido: [{ vid: '1_1', pid: '1', sid: '1', cant: 1, paraPedido: 1, nros: [7923] }, { vid: '2_1', pid: '2', sid: '1', cant: 1, paraPedido: 1, nros: ['CB-1001'] }, { vid: '3_1', pid: '3', sid: '1', cant: 2 }] }
  const motor = (cb: object[]) => ({ conMotor: async (_m: string, _q: string, fn: (pg: unknown) => unknown) => fn({ query: async (s: string) => ({ rows: /cambio_envio/.test(s) ? cb : /tn_orden/.test(s) ? [] : /unnest/.test(s) ? [{ vid: '1_1', n: 5 }, { vid: '2_1', n: 5 }, { vid: '3_1', n: 5 }] : [{ numero: 7923, vid: '1_1', n: 1 }] }) }) })
  it('saca lo escaneado y el cambio cerrado; el resto queda', async () => {
    expect(await listaAlDia(motor([{ numero: 1001 }]), armado)).toMatchObject({ menos: 2, armado: { pedido: [{ vid: '3_1', cant: 2 }] } })
    expect((await listaAlDia(motor([]), armado)).menos).toBe(1)
  })
  it('🔴 sin poder leer la base queda como se envió, y la devolución ⛔ se toca', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await listaAlDia({ conMotor: async () => ({ status: 409, error: 'x' }) }, armado)).toEqual({ armado, menos: 0 })
    const dev = { ...armado, sentido: 'devolver' }
    expect(await listaAlDia(motor([]), dev)).toEqual({ armado: dev, menos: 0 })
  })
})
