import { describe, it, expect } from 'vitest'
import { cfgVentas, decidir } from '@/lib/reposicion/porVentas'
import { diasEntre, listaPreparacion, listoParaLocal, ponerEnPreparacion } from '@/lib/reposicion/enPreparacion'
import { leerRepoConfig } from '@/lib/reposicion/cfg'
import { repoCfgDefault, type RepoCfg, type RepoItem } from '@/lib/reposicion/tipos'

const HOY = '2026-12-06'
function item(over: Partial<RepoItem> = {}): RepoItem {
  return { vid: '1_1', pid: '1', sid: '1', name: 'FUNDA NUEVA', size: 'iPhone 17', sku: 'F-1', local: 0, deposito: 10, cats: [], catFallback: 'FUNDAS', cat: 'FUNDAS', subcat: null, modelo: null, s7: 0, ubic: '', sinProducto: false, vv: 0, diasVivo: 5, ...over }
}
const d = (it: RepoItem, c: RepoCfg) => decidir(it, c, cfgVentas(c, 'bdi'), HOY, { bdi: true })

describe('En preparación (BDI, 6-dic-2026)', () => {
  it('en preparación no va al local; con «Listo para local» entra en el momento', () => {
    expect(d(item(), repoCfgDefault()).llevar).toBeGreaterThan(0)
    const c = ponerEnPreparacion(repoCfgDefault(), [{ pid: '1', nombre: 'FUNDA NUEVA' }], HOY)
    expect(d(item(), c).llevar).toBe(0)
    expect(d(item(), listoParaLocal(c, ['1'])).llevar).toBeGreaterThan(0)
  })

  it('sale de «Sin reponer» al ponerlo en preparación, y conserva la fecha si ya estaba', () => {
    const c = ponerEnPreparacion({ ...repoCfgDefault(), apagados: ['1', '2'] }, [{ pid: '1' }], '2026-12-01')
    expect(c.apagados).toEqual(['2'])
    expect(ponerEnPreparacion(c, [{ pid: '1' }], HOY).enPreparacion!['1'].desde).toBe('2026-12-01')
  })

  it('la lista va de lo más viejo a lo más nuevo, con los días', () => {
    const c = { ...repoCfgDefault(), enPreparacion: { a: { desde: '2026-12-05', nombre: 'B' }, b: { desde: '2026-12-02', nombre: 'A' } } }
    expect(listaPreparacion(c, HOY).map((f) => [f.pid, f.dias])).toEqual([['b', 4], ['a', 1]])
    expect(diasEntre('2026-11-30', '2026-12-03')).toBe(3)
  })

  it('leerRepoConfig trae el campo (si no, el próximo guardado lo borra)', async () => {
    const orig = globalThis.fetch
    globalThis.fetch = (async () => new Response(JSON.stringify({ ok: true, config: { mins: {}, apagados: [], enPreparacion: { '9': { desde: HOY } } } }))) as typeof fetch
    try {
      expect((await leerRepoConfig('bdi')).enPreparacion).toEqual({ '9': { desde: HOY } })
    } finally {
      globalThis.fetch = orig
    }
  })
})
