// Reposición › Pedir (Bruno 30-dic-2026): motivo obligatorio, la misma orden ⛔ se repite, otra orden se manda, sin stock espera.
import { describe, expect, it } from 'vitest'
import { faltaMotivo, losQueVan, repartir, sumarLoDelLocal, yaPedido, type PideLocal } from '@/lib/reposicion/pideLocal'
import { comoQuedo, conInsumos, sanearRenglon } from '@/lib/reposicion/pide-local.core.js'
import { pideDelLocal } from '@/lib/permisos.core.js'
import type { LineaPedido } from '@/lib/reposicion/armado'

const linea = (vid: string, cant: number, x: Partial<LineaPedido> = {}) => ({ vid, pid: vid, sid: '1', sku: vid, name: vid, size: 'S', cant, exhibir: false, ...x }) as LineaPedido
const pide = (id: string, vid: string, x: Partial<PideLocal> = {}): PideLocal => ({ id, tipo: 'producto', vid, name: vid, size: 'S', sku: vid, cant: 1, nro: null, texto: 'motivo', estado: 'pendiente', creado_en: `2026-12-30T10:0${id}:00Z`, ...x })
const hay = (n: number) => () => n
const nueva = (vid: string, n: number) => linea(vid, n, { manual: true })

describe('el motivo', () => {
  it('es obligatorio, y Tienda Nube pide el N° de orden', () => {
    expect(faltaMotivo({ motivo: null })).toBe('Falta el motivo')
    expect(faltaMotivo({ motivo: 'tienda-nube', nro: '' })).toBe('Falta el N° de orden')
    expect(faltaMotivo({ motivo: 'tienda-nube', nro: '8002' })).toBeNull()
    expect(faltaMotivo({ motivo: 'otro', texto: '  ' })).toBe('Falta el motivo')
    expect(faltaMotivo({ motivo: 'otro', texto: 'para la vidriera' })).toBeNull()
  })
  it('🔑 en los insumos es opcional', () => {
    expect(faltaMotivo({ tipo: 'insumo', motivo: null, texto: '' })).toBeNull()
    expect(faltaMotivo({ tipo: 'producto', motivo: null })).toBe('Falta el motivo')
  })
})

describe('qué sale', () => {
  const calc = [linea('A', 1, { paraPedido: 1, nros: [8001] })]
  it('🔑 la misma orden ⛔ se repite; otra orden: salen los dos, en un renglón', () => {
    expect(repartir([pide('1', 'A', { nro: 8001 })], calc, hay(5))).toEqual({ 1: { va: 0, espera: 0 } })
    const ps = [pide('1', 'A', { nro: 8002 })], r = repartir(ps, calc, hay(5))
    expect(r).toEqual({ 1: { va: 1, espera: 0 } })
    expect(sumarLoDelLocal(calc, ps, r, nueva)).toEqual([linea('A', 2, { paraPedido: 2, nros: [8001, 8002] })])
    expect(calc[0].cant).toBe(1)
  })
  it('🔑 la misma orden ⛔ se repite aunque el renglón ⛔ guarde el número (lo que ⛔ es Exclusivo online)', () => {
    const r = (nro: number) => repartir([pide('1', 'A', { nro })], [linea('A', 2)], hay(5), { A: [8001] })[1].va
    expect([r(8001), r(8002)]).toEqual([0, 1])
  })
  it('sin orden, lo que ya sale cuenta', () => {
    expect(repartir([pide('1', 'A', { cant: 3 })], [linea('A', 2)], hay(9))[1]).toEqual({ va: 1, espera: 0 })
  })
  it('🔑 el Depósito alcanza para el primero que pidió; el resto espera, ⛔ se pide de más', () => {
    const ps = [pide('2', 'A', { nro: 9 }), pide('1', 'A', { nro: 8 })]
    expect(repartir(ps, calc, hay(2))).toEqual({ 1: { va: 1, espera: 0 }, 2: { va: 0, espera: 1 } })
    expect(repartir([pide('1', 'B')], [], hay(0))[1]).toEqual({ va: 0, espera: 1 })
    expect(sumarLoDelLocal([], [pide('1', 'B')], { 1: { va: 0, espera: 1 } }, nueva)).toEqual([])
  })
  it('lo preparado y los insumos ⛔ entran en la cuenta', () => {
    expect(repartir([pide('1', 'A', { estado: 'preparado' }), pide('2', 'i1', { tipo: 'insumo' })], [], hay(5))).toEqual({})
  })
  it('un producto que la lista ⛔ llevaba entra con su orden', () => {
    const ps = [pide('1', 'C', { nro: 8005 })]
    expect(sumarLoDelLocal([], ps, repartir(ps, [], hay(1)), nueva)).toEqual([linea('C', 1, { paraPedido: 1, nros: [8005] })])
  })
})

describe('qué va con la reposición', () => {
  it('🔑 lo que ya salía para esa orden también va: si no, quedaba pendiente y se mandaba de nuevo al otro día', () => {
    const ps = [pide('1', 'A', { nro: 8001 }), pide('2', 'B'), pide('3', 'i1', { tipo: 'insumo' }), pide('4', 'A', { nro: 8002, estado: 'preparado' })]
    const calc = [linea('A', 1, { paraPedido: 1, nros: [8001] })]
    expect(losQueVan(ps, repartir(ps, calc, (v) => (v === 'A' ? 5 : 0)), calc)).toEqual(['1', '3'])
  })
})

describe('lo que valida el servidor', () => {
  const x = { tipo: 'producto', vid: '10_3', name: 'TOP', size: 'S', sku: 'R', cant: 1, nro: 8002, texto: '' }
  it('acepta lo que manda la pantalla', () => {
    expect(sanearRenglon(x)).toEqual({ renglon: x })
    expect(sanearRenglon({ tipo: 'insumo', vid: '', name: 'Cinta', size: 'Insumo nuevo', sku: '', cant: 2, nro: null, texto: '' }).error).toBeUndefined()
  })
  it('🔴 sin motivo, sin producto o con una cantidad rara, ⛔', () => {
    expect(sanearRenglon({ ...x, nro: null }).error).toBe('Falta el motivo')
    expect(sanearRenglon({ ...x, nro: 0 }).error).toBe('Falta el N° de orden')
    expect(sanearRenglon({ ...x, vid: '' }).error).toBe('Falta el producto')
    for (const cant of [0, -1, 1.5, 100, 'x']) expect(sanearRenglon({ ...x, cant }).error).toMatch(/cantidad/)
  })
  it('repetido: la misma orden o el mismo insumo; otro motivo u otra orden, ⛔', () => {
    const ps = [pide('1', 'A', { nro: 8 }), pide('2', 'i1', { tipo: 'insumo' }), pide('3', '', { tipo: 'insumo', name: 'Cinta' }), pide('4', 'C', { nro: 9, estado: 'preparado' })]
    const t = (tipo: 'producto' | 'insumo', vid: string, nro: number | null, name = 'x') => yaPedido(ps, { tipo, vid, nro, name })
    expect([t('producto', 'A', 8), t('insumo', 'i1', null), t('insumo', '', null, 'cinta ')]).toEqual(['Ya está pedido para la #8', 'Ya está pedido', 'Ya está pedido'])
    expect([t('producto', 'A', 9), t('producto', 'A', null), t('producto', 'C', 9), t('insumo', '', null, 'Lapicera')]).toEqual([null, null, null, null])
  })
  it('🔴 pide SÓLO el Local', () => {
    const p = (funcion: string[], x = {}) => pideDelLocal({ admin: false, funcion, acceso: {}, ...x }, 'zattia')
    expect(p(['local'])).toBe(true)
    expect([p(['deposito']), p(['local', 'administracion']), p(['local'], { admin: true }), p(['local'], { acceso: { zattia: { reposicion: true } } }), pideDelLocal(null, 'zattia')]).toEqual([false, false, false, false, false])
  })
})

describe('cómo quedó al transferir', () => {
  const de = (id: string, vid: string, x = {}) => ({ ...pide(id, vid, x), entregada: 0 })
  const arm = (pedido: LineaPedido[], transferido: Record<string, number>, x = {}) => ({ pedido, transfer: { transferido }, faltantes: {}, ...x })
  it('todo escaneado: preparado. «No encontrada»: no encontrado. «Pendiente»: sigue esperando', () => {
    const ps = [de('1', 'A'), de('2', 'B'), de('3', 'C')], l = [linea('A', 1), linea('B', 1), linea('C', 1)]
    const r = comoQuedo(ps, arm(l, { A: 1 }, { faltantes: { B: 'no-estaba', C: 'despues' } }))
    expect(Object.values(r).map((x) => (x as { estado: string }).estado)).toEqual(['preparado', 'no_encontrado', 'pendiente'])
  })
  it('🔑 salió 1 de 2: es de la orden que va primero en la bolsa, la otra espera', () => {
    const ps = [de('1', 'A', { nro: '8002' })], l = [linea('A', 2, { paraPedido: 2, nros: [8001, 8002] })]
    expect(comoQuedo(ps, arm(l, { A: 1 }))[1]).toEqual({ entregada: 0, estado: 'pendiente' })
    expect(comoQuedo(ps, arm(l, { A: 2 }))[1]).toEqual({ entregada: 1, estado: 'preparado' })
  })
  it('sin orden, primero lo que pidió el Local; una unidad ⛔ cubre dos pedidos', () => {
    const ps = [de('1', 'A'), de('2', 'A')], l = [linea('A', 3)]
    const e = (n: number) => { const r = comoQuedo(ps, arm(l, { A: n })); return [r[1].entregada, r[2].entregada] }
    expect([e(0), e(1), e(3)]).toEqual([[0, 0], [1, 0], [1, 1]])
  })
  it('una parte: lo que falta sigue pendiente', () => {
    expect(comoQuedo([de('1', 'A', { cant: 3 })], arm([linea('A', 1)], { A: 1 }))[1]).toEqual({ entregada: 1, estado: 'pendiente' })
  })
  it('el insumo, según lo que marcó el Depósito', () => {
    const insumos = conInsumos([{ id: '1', nombre: 'Bolsas' }, { id: '2', nombre: 'Rollo', listo: true }], { 1: true, 9: true })
    expect(insumos).toEqual([{ id: '1', nombre: 'Bolsas', listo: true }, { id: '2', nombre: 'Rollo' }])
    const r = comoQuedo([de('1', 'i1', { tipo: 'insumo', cant: 2 }), de('2', 'i2', { tipo: 'insumo' })], arm([], {}, { insumos }))
    expect(r).toEqual({ 1: { entregada: 2, estado: 'preparado' }, 2: { entregada: 0, estado: 'pendiente' } })
  })
})
