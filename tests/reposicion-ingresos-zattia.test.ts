/**
 * Zattia: lo que entra de una compra queda solo «En preparación» (Darío, 16-dic-2026). Lo que no se ve si falla: que la
 * lista vuelva a pedir 145 prendas sin etiquetar, o que algo ya liberado quede trabado sin que nadie lo note.
 */
import { describe, expect, it, vi } from 'vitest'
import { cfgVentas, decidir } from '@/lib/reposicion/porVentas'
import { conIngresos, listaPreparacion, listoParaLocal, porProveedor, type IngresoZattia } from '@/lib/reposicion/enPreparacion'
import { leerRepoConfig, leerRepoConfigOTirar } from '@/lib/reposicion/cfg'
import { SQL_INGRESOS_ZATTIA } from '@/lib/reposicion/erp.core.js'
import { repoCfgDefault, type RepoCfg, type RepoItem } from '@/lib/reposicion/tipos'

const HOY = '2026-12-16'
const ING: IngresoZattia[] = [{ pid: '1', ultimo: '2026-12-16T02:40:00.000Z', proveedor: 'NOX' }]
const it1 = (over: Partial<RepoItem> = {}): RepoItem => ({ vid: '1_1', pid: '1', sid: '1', name: 'SHORT MISH', size: '38', sku: 'RSH-0116-38', local: 0, deposito: 6, cats: [], catFallback: 'SHORTS', cat: 'SHORTS', subcat: null, modelo: null, s7: 0, ubic: '', sinProducto: false, vv: 0, diasVivo: 90, ...over })
const llevar = (c: RepoCfg, it = it1()) => decidir(it, c, cfgVentas(c, 'zattia'), HOY, { bdi: false }).llevar

describe('Zattia: lo que entra de una compra', () => {
  it('🔑 no se pide hasta «Listo para local», y ahí entra en el momento', () => {
    const cfg = repoCfgDefault()
    expect(llevar(cfg)).toBeGreaterThan(0)
    expect(llevar(conIngresos(cfg, ING))).toBe(0)
    const listo = listoParaLocal(cfg, ['1'], new Date('2026-12-16T12:00:00Z'))
    expect(llevar(conIngresos(listo, ING))).toBeGreaterThan(0)
  })

  it('lo vendido en un pedido (Local en negativo) se pide igual', () => {
    expect(llevar(conIngresos(repoCfgDefault(), ING), it1({ local: -1 }))).toBe(1)
  })

  it('un ingreso posterior lo vuelve a poner en preparación', () => {
    const listo = listoParaLocal(repoCfgDefault(), ['1'], new Date('2026-12-16T12:00:00Z'))
    expect(llevar(conIngresos(listo, [{ ...ING[0], ultimo: '2026-12-16T12:00:01.000Z' }]))).toBe(0)
  })

  it('libera también lo puesto a mano, y olvida lo liberado hace más de 61 días', () => {
    const cfg: RepoCfg = { ...repoCfgDefault(), enPreparacion: { '1': { desde: '2026-12-15' } }, listos: { '8': '2026-09-01T00:00:00.000Z', '9': '2026-12-01T00:00:00.000Z' } }
    const c = listoParaLocal(cfg, ['1'], new Date('2026-12-16T12:00:00Z'))
    expect(c.enPreparacion).toEqual({})
    expect(Object.keys(c.listos!).sort()).toEqual(['1', '9'])
  })

  it('⛔ toca la config que se guarda, ni pone lo de «Sin reponer» o Exclusivo online', () => {
    const cfg = { ...repoCfgDefault(), apagados: ['2'], ventas: { modosProd: { '3': { modo: 'online' as const } } } } as RepoCfg
    const c = conIngresos(cfg, [...ING, { ...ING[0], pid: '2' }, { ...ING[0], pid: '3' }])
    expect(Object.keys(c.enPreparacion!)).toEqual(['1'])
    expect(cfg.enPreparacion).toBeUndefined()
  })

  it('el cartel va por proveedor, con el día argentino del ingreso', () => {
    const c = conIngresos({ ...repoCfgDefault(), enPreparacion: { '7': { desde: '2026-12-12', nombre: 'TOP A' } } }, [...ING, { pid: '2', ultimo: '2026-12-16T04:40:00.000Z', proveedor: 'EFFIE' }])
    expect(porProveedor(listaPreparacion(c, HOY)).map((g) => [g.proveedor, g.desde, g.filas.length])).toEqual([['EFFIE', '2026-12-16', 1], ['NOX', '2026-12-15', 1], ['Sin proveedor', '2026-12-12', 1]])
  })

  it('lo liberado viaja en la config; si no se puede leer, la lectura para guardar TIRA (⛔ defaults encima de lo real)', async () => {
    const antes = globalThis.fetch
    try {
      globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({ ok: true, config: { listos: { '1': 'x' } } }))) as typeof fetch
      expect((await leerRepoConfig('zattia')).listos).toEqual({ '1': 'x' })
      globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({ error: 'no' }), { status: 500 })) as typeof fetch
      await expect(leerRepoConfigOTirar('zattia')).rejects.toThrow()
    } finally {
      globalThis.fetch = antes
    }
  })

  it('sólo las compras de Zattia que entraron al depósito', () => {
    for (const x of ["m.linea = 'zattia'", "m.tipo = 'ingreso'", "m.deposito = 'deposito'"]) expect(SQL_INGRESOS_ZATTIA).toContain(x)
  })
})
