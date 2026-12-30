// Reposición › Pedir (Bruno 30-dic-2026): motivo obligatorio, la misma orden ⛔ se repite, otra orden se manda, sin stock espera.
import { describe, expect, it } from 'vitest'
import { faltaMotivo, repartir, sumarLoDelLocal, type PideLocal } from '@/lib/reposicion/pideLocal'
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
