import { describe, expect, it } from 'vitest'
import { cmpRecorrido, conjuntoDe } from '../lib/reposicion/orden'

// Bruno 12-dic-2026: «en posicion, estan las bikinis y los corpinos en la misma bolsa, entonces tienen que estar al lado en
// la lista». Los nombres y SKU son los de Zattia, medidos ese día.
const p = (name: string, sku: string, size: string, ubic = '5-2') => ({ name, sku, size, ubic })

describe('el orden del recorrido: por posición y las bikinis juntas', () => {
  it('reconoce el conjunto por el nombre, ⛔ por el SKU', () => {
    expect(conjuntoDe('BOMBACHA JULIET RIVIERA')).toEqual({ clave: 'JULIET RIVIERA', pieza: 0 })
    expect(conjuntoDe('CORPIÑO JULIET RIVIERA')).toEqual({ clave: 'JULIET RIVIERA', pieza: 1 })
    expect(conjuntoDe('TOP AMOK')).toBeNull()
  })

  it('🔑 dentro de la posición, bombacha y corpiño del mismo conjunto seguidos (antes: todas las BKB y después las BKC)', () => {
    const lista = [
      p('CORPIÑO JULIET RIVIERA', 'BKC-0008-S', 'S'),
      p('CORPIÑO JULIET CANDY', 'BKC-0009-M', 'M'),
      p('BOMBACHA JULIET CANDY', 'BKB-0009-L', 'L'),
      p('BOMBACHA JULIET RIVIERA', 'BKB-0008-M', 'M'),
      p('BOMBACHA JULIET RIVIERA', 'BKB-0008-S', 'S'),
      p('BOMBACHA JULIET CANDY', 'BKB-0009-S', 'S'),
    ]
    expect([...lista].sort(cmpRecorrido).map((x) => x.sku)).toEqual(['BKB-0009-S', 'BKB-0009-L', 'BKC-0009-M', 'BKB-0008-S', 'BKB-0008-M', 'BKC-0008-S'])
  })

  it('un SKU mal cargado ⛔ separa el conjunto (CORPIÑO TAYRA NEGRO tiene SKU BKB-0002)', () => {
    const lista = [p('CORPIÑO TAYRA - NEGRO', 'BKB-0002-NG-S', 'S', '6-2'), p('BOMBACHA REBECCA VICHY', 'BKB-0020-S', 'S', '6-2'), p('BOMBACHA TAYRA - NEGRO', 'BKB-0002-NG-M', 'M', '6-2')]
    expect([...lista].sort(cmpRecorrido).map((x) => x.name)).toEqual(['BOMBACHA REBECCA VICHY', 'BOMBACHA TAYRA - NEGRO', 'CORPIÑO TAYRA - NEGRO'])
  })

  it('primero la posición; lo demás por SKU; lo sin posición, al final', () => {
    const lista = [p('TOP AMOK', 'TOP-0002-U', 'U', ''), p('CORPIÑO MADDIE SKY', 'BKC-0031-S', 'S', '5-4'), p('MINI ZENIT', 'PSY-0005-38', '38', '5-2'), p('BOMBACHA MADDIE SKY', 'BKB-0031-S', 'S', '5-4'), p('BERMUDA SEOUL', 'PSY-0001-40', '40', '5-2')]
    expect([...lista].sort(cmpRecorrido).map((x) => x.name)).toEqual(['BERMUDA SEOUL', 'MINI ZENIT', 'BOMBACHA MADDIE SKY', 'CORPIÑO MADDIE SKY', 'TOP AMOK'])
  })
})
