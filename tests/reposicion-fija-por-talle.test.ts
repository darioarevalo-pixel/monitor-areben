import { describe, it, expect } from 'vitest'
import { cfgVentas, claveTalle, decidir, tallesDe, type FilaVentas } from '@/lib/reposicion/porVentas'
import { repoCfgDefault, type RepoCfg, type RepoItem } from '@/lib/reposicion/tipos'

/** «Cantidad fija» por talle (Darío, 7-dic-2026): las bikinis van S 4 · M 4 · L 2 en el local. */
const HOY = '2026-12-07'
function item(over: Partial<RepoItem> = {}): RepoItem {
  return { vid: '1_1', pid: '1', sid: '1', name: 'CORPIÑO MADDIE CHOCO', size: 'S', sku: 'BKC-0027-S', local: 0, deposito: 10, cats: [], catFallback: 'BIKINI - CORPIÑO', cat: 'BIKINI - CORPIÑO', subcat: null, modelo: null, s7: 0, ubic: '', sinProducto: false, vv: 0, diasVivo: 300, ...over }
}
const conCat = (m: object): RepoCfg => ({ ...repoCfgDefault(), ventas: { modosCat: { 'BIKINI - CORPIÑO': m } } } as unknown as RepoCfg)
const d = (it: RepoItem, c: RepoCfg) => decidir(it, c, cfgVentas(c), HOY)

describe('cantidad fija por talle', () => {
  const c = conCat({ modo: 'fija', n: 3, porTalle: { S: 4, M: 4, L: 2 } })
  it('cada talle lleva su cantidad', () => {
    expect(d(item({ size: 'S' }), c).objetivo).toBe(4)
    expect(d(item({ size: 'M' }), c).objetivo).toBe(4)
    expect(d(item({ size: 'L' }), c).objetivo).toBe(2)
  })
  it('repone hasta la cantidad del talle, no más de lo que hay en el depósito', () => {
    expect(d(item({ size: 'S', local: 1, deposito: 10 }), c).llevar).toBe(3)
    expect(d(item({ size: 'S', local: 1, deposito: 1 }), c).llevar).toBeLessThanOrEqual(1)
    expect(d(item({ size: 'L', local: 2 }), c).llevar).toBe(0)
  })
  it('el talle sin cantidad usa la cantidad fija general', () => {
    expect(d(item({ size: 'XL' }), c).objetivo).toBe(3)
  })
  it('sin cantidades por talle sigue igual que antes', () => {
    expect(d(item({ size: 'L' }), conCat({ modo: 'fija', n: 4 })).objetivo).toBe(4)
  })
  it('otra categoría no cambia', () => {
    expect(d(item({ cat: 'SHORTS', size: 'L' }), c).porque).not.toBe('Cantidad fija')
  })
})

describe('talles de una regla', () => {
  const filas = ['M', 'L', 'S', 'S'].map((size, i) => ({ it: item({ size, vid: `1_${i}` }), d: {} }) as unknown as FilaVentas)
  it('de chico a grande, sin repetir', () => expect(tallesDe(filas, 'modosCat', 'BIKINI - CORPIÑO')).toEqual(['S', 'M', 'L']))
  it('talles que no son de letra: ninguno (queda un solo número)', () => {
    const jeans = ['36', '38'].map((size) => ({ it: item({ size, cat: 'DENIM' }), d: {} }) as unknown as FilaVentas)
    expect(tallesDe(jeans, 'modosCat', 'DENIM')).toEqual([])
  })
  it('claveTalle saca la letra del talle', () => {
    expect(claveTalle('Negro - M')).toBe('M')
    expect(claveTalle('xs')).toBe('XS')
  })
})
