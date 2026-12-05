import { describe, expect, it } from 'vitest'
import { noExhibido } from '../lib/conteo-estandar/no-exhibido'
import type { CeProducto, CeState } from '../lib/conteo-estandar/tipos'

const v = (pid: string, s: string, esperado: number) => ({ vid: `${pid}_${s}`, sid: s, size: s, inventory_id: null, esperado })
const prods: CeProducto[] = [
  { pid: '1', name: 'Remera Racing', linea: 'stunned', variants: [v('1', 'S', 2), v('1', 'M', 2), v('1', 'L', 0)] },
  { pid: '2', name: 'Buzo Lion', linea: 'stunned', variants: [v('2', 'M', 1), v('2', 'S', 1)] },
  { pid: '3', name: 'Top Zattia', linea: 'zattia', variants: [v('3', 'S', 1)] },
]
const st = (ex: Record<string, Record<string, number>>): CeState =>
  Object.fromEntries(Object.entries(ex).map(([pid, exhibido]) => [pid, { estado: 'en_progreso', exhibido, deposito: {}, snap: {}, dif: {} }])) as CeState

describe('noExhibido (Conteo Stunned)', () => {
  it('lista los talles con stock sin escanear, solo de la línea', () => {
    const r = noExhibido(prods, st({ '1': { '1_S': 1 } }), 'stunned')
    expect(r.conStock).toBe(4)
    expect(r.talles).toBe(3)
    expect(r.faltan).toEqual([
      { pid: '2', producto: 'Buzo Lion', talles: ['S', 'M'], todos: true },
      { pid: '1', producto: 'Remera Racing', talles: ['M'], todos: false },
    ])
  })
  it('con todo escaneado no falta nada; el talle sin stock no cuenta', () => {
    const r = noExhibido(prods, st({ '1': { '1_S': 1, '1_M': 3 }, '2': { '2_S': 1, '2_M': 1 } }), 'stunned')
    expect(r.talles).toBe(0)
    expect(r.faltan).toEqual([])
  })
})
