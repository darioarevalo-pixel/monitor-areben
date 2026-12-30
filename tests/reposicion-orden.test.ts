import { describe, expect, it } from 'vitest'
import { cmpRecorrido, conjuntoDe, ordenarLista, tieneDosGrupos } from '../lib/reposicion/orden'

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
    expect([...lista].sort(cmpRecorrido).map((x) => x.sku)).toEqual(['BKB-0009-S', 'BKC-0009-M', 'BKB-0009-L', 'BKB-0008-S', 'BKC-0008-S', 'BKB-0008-M'])
  })

  it('un SKU mal cargado ⛔ separa el conjunto (CORPIÑO TAYRA NEGRO tiene SKU BKB-0002)', () => {
    const lista = [p('CORPIÑO TAYRA - NEGRO', 'BKB-0002-NG-S', 'S', '6-2'), p('BOMBACHA REBECCA VICHY', 'BKB-0020-S', 'S', '6-2'), p('BOMBACHA TAYRA - NEGRO', 'BKB-0002-NG-M', 'M', '6-2')]
    expect([...lista].sort(cmpRecorrido).map((x) => x.name)).toEqual(['BOMBACHA REBECCA VICHY', 'CORPIÑO TAYRA - NEGRO', 'BOMBACHA TAYRA - NEGRO'])
  })

  it('primero la posición; lo demás por SKU; lo sin posición, al final', () => {
    const lista = [p('TOP AMOK', 'TOP-0002-U', 'U', ''), p('CORPIÑO MADDIE SKY', 'BKC-0031-S', 'S', '5-4'), p('MINI ZENIT', 'PSY-0005-38', '38', '5-2'), p('BOMBACHA MADDIE SKY', 'BKB-0031-S', 'S', '5-4'), p('BERMUDA SEOUL', 'PSY-0001-40', '40', '5-2')]
    expect([...lista].sort(cmpRecorrido).map((x) => x.name)).toEqual(['BERMUDA SEOUL', 'MINI ZENIT', 'BOMBACHA MADDIE SKY', 'CORPIÑO MADDIE SKY', 'TOP AMOK'])
  })

  // Lorena, 30-dic-2026: «ordenar la repo de Stunned por talle». Salía L · M · S · XL.
  it('🔑 los talles de un producto van del S al XL, con y sin posición', () => {
    for (const ubic of ['7-2', '']) {
      const lista = ['L', 'M', 'S', 'XL'].flatMap((t) => [p('REMERA GRAPH', `STU-REM-0021-${t}`, t, ubic), p('REMERA CIRCLE BROWN', `STU-REM-0016-${t}`, t, ubic)])
      expect([...lista].sort(cmpRecorrido).map((x) => x.sku)).toEqual(['0016', '0021'].flatMap((n) => ['S', 'M', 'L', 'XL'].map((t) => `STU-REM-${n}-${t}`)))
    }
  })

  it('los talles en número, de menor a mayor', () => {
    const lista = ['40', '36', '38'].map((t) => p('MINI ZENIT', `PSY-0005-${t}`, t))
    expect([...lista].sort(cmpRecorrido).map((x) => x.size)).toEqual(['36', '38', '40'])
  })
})

// Lorena, 15-dic-2026: los títulos salían Reposición · Pedidos · Reposición. Los renglones son los de su captura.
describe('«Ordenar por»: grupo o posición', () => {
  const l = (name: string, sku: string, ubic: string, paraPedido = 0) => ({ name, sku, size: '', ubic, paraPedido })
  const lista = [
    l('CORPIÑO JULIET CANDY', 'BKC-0010-S', '5-2'),
    l('BODY NIZA', 'RBY-0029', '4-4', 1),
    l('REMERA BELL', 'RRE-0060-BL', '3-4'),
    l('TOP EMBER', 'RTO-0013-BL', '4-3', 1),
    l('TOP FUSION', 'RTO-0353', '3-1'),
    l('TOP HADES', 'RTO-0049-MA', '4-3', 2),
  ]
  const nombres = (o: 'grupo' | 'posicion') => ordenarLista(lista, o, (x) => x.ubic).map((x) => x.name)

  it('🔑 por grupo: todos los pedidos primero y después la reposición, cada uno por posición', () => {
    expect(nombres('grupo')).toEqual(['TOP EMBER', 'TOP HADES', 'BODY NIZA', 'TOP FUSION', 'REMERA BELL', 'CORPIÑO JULIET CANDY'])
  })

  it('por posición: una sola pasada, con los pedidos en su lugar', () => {
    expect(nombres('posicion')).toEqual(['TOP FUSION', 'REMERA BELL', 'TOP EMBER', 'TOP HADES', 'BODY NIZA', 'CORPIÑO JULIET CANDY'])
  })

  it('usa la posición de hoy, ⛔ la congelada, y ⛔ cambia la lista que recibe', () => {
    const antes = lista.map((x) => x.name)
    expect(ordenarLista(lista, 'posicion', (x) => (x.name === 'BODY NIZA' ? '1-1' : x.ubic))[0].name).toBe('BODY NIZA')
    expect(lista.map((x) => x.name)).toEqual(antes)
  })

  it('🔑 por variante: todos los S, después los M…; lo que tiene número y lo que ⛔ tiene talle, al final; adentro, por posición', () => {
    const v = (name: string, size: string, ubic: string, paraPedido = 0) => ({ name, sku: name, size, ubic, paraPedido })
    const r = ordenarLista([v('BUZO', 'XL', '7-3'), v('BUZO', 'S', '7-3'), v('BLUSA', 'NEGRO', '2-1'), v('MINI', '38', '1-1'), v('REMERA', 'M', '7-1', 1), v('BODY', 'Blanco - S', '9-3'), v('MINI', '36', '1-1'), v('REMERA', 'S', '7-1'), v('BLUSA', 'BLANCO', '4-5')], 'variante', (x) => x.ubic)
    expect(r.map((x) => `${x.name} ${x.size}`)).toEqual(['REMERA S', 'BUZO S', 'BODY Blanco - S', 'REMERA M', 'BUZO XL', 'MINI 36', 'MINI 38', 'BLUSA NEGRO', 'BLUSA BLANCO'])
  })

  it('sólo con los dos grupos se ofrece «Grupo»', () => {
    expect(tieneDosGrupos(lista)).toBe(true)
    expect(tieneDosGrupos(lista.filter((x) => x.paraPedido))).toBe(false)
    expect(tieneDosGrupos(lista.filter((x) => !x.paraPedido))).toBe(false)
  })
})
