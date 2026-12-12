import { describe, expect, it } from 'vitest'
import { pedidoDesde } from '@/lib/reposicion/armado'
import { botonEscaneo, conEscaneo, escaneoDe, leerEscaneo } from '@/lib/reposicion/escaneo'
import { agregar, buscarParaAgregar, filasManual } from '@/lib/reposicion/manual'
import { decidirTodo, type FilaVentas } from '@/lib/reposicion/porVentas'
import { localPorProducto, quedanEnCero } from '@/lib/reposicion/sinReponer'
import { repoCfgDefault, type RepoCfg, type RepoItem } from '@/lib/reposicion/tipos'

const HOY = '2026-12-12'

function item(over: Partial<RepoItem> = {}): RepoItem {
  return { vid: '1_1', pid: '1', sid: '1', name: 'VESTIDO LUNA', size: 'S', sku: 'RVE-0001-NE-S', barcode: '7790001', local: 3, deposito: 10, cats: [], catFallback: 'VESTIDOS', cat: 'VESTIDOS', subcat: null, modelo: null, s7: 0, ubic: '', sinProducto: false, vv: 0, diasVivo: 300, ...over }
}
const inv = [
  item(),
  item({ vid: '1_2', sid: '2', size: 'M', sku: 'RVE-0001-NE-M', barcode: '7790002', local: 0, deposito: 4 }),
  item({ vid: '2_1', pid: '2', sid: '1', name: 'TOP AMOK', size: 'U', sku: 'RTO-0002-U', barcode: '7790003', local: 5, deposito: 0 }),
  item({ vid: '3_1', pid: '3', sid: '1', name: 'TEMPLADO 9D PREMIUM', size: 'iPhone 16 Pro Max', sku: 'TMP-16PM', barcode: '7790004', local: 1, deposito: 6 }),
  item({ vid: '3_2', pid: '3', sid: '2', name: 'TEMPLADO 9D PREMIUM', size: 'iPhone 16 Pro', sku: 'TMP-16P', barcode: '7790005', local: 1, deposito: 6 }),
]
const filas = (cfg: RepoCfg = repoCfgDefault(), linea: 'zattia' | 'bdi' = 'zattia') => decidirTodo(inv, cfg, HOY, linea)
const vids = (fs: FilaVentas[]) => fs.map((f) => f.it.vid)

describe('Agregar productos: el buscador del ERP sobre el inventario (Bruno 12-dic-2026)', () => {
  it('cada palabra en cualquier orden, como comienzo del nombre o del talle', () => {
    expect(vids(buscarParaAgregar(filas(), 'lun vest', 'zattia', 'llevar').filas)).toEqual(['1_1', '1_2'])
    expect(vids(buscarParaAgregar(filas(), 'luna m', 'zattia', 'llevar').filas)).toEqual(['1_2'])
  })
  it('el SKU o el código de barras, tal cual', () => {
    expect(vids(buscarParaAgregar(filas(), 'RVE-0001-NE-S', 'zattia', 'llevar').filas)).toEqual(['1_1'])
    expect(vids(buscarParaAgregar(filas(), '7790002', 'zattia', 'llevar').filas)).toEqual(['1_2'])
  })
  it('sólo lo que hay en el lugar de donde sale: Reposición el depósito, Devolución el local', () => {
    expect(vids(buscarParaAgregar(filas(), 'amok', 'zattia', 'llevar').filas)).toEqual([])
    expect(vids(buscarParaAgregar(filas(), 'amok', 'zattia', 'devolver').filas)).toEqual(['2_1'])
    expect(vids(buscarParaAgregar(filas(), 'luna', 'zattia', 'devolver').filas)).toEqual(['1_1'])
  })
  it('BDI entiende el modelo: «templado premium 16pm» deja sólo ese talle', () => {
    expect(vids(buscarParaAgregar(filas(repoCfgDefault(), 'bdi'), 'templado premium 16pm', 'bdi', 'llevar').filas)).toEqual(['3_1'])
  })
  it('menos de 3 letras no busca', () => {
    expect(buscarParaAgregar(filas(), 'lu', 'zattia', 'llevar').filas).toEqual([])
  })
  it('agregar no se pasa de lo que hay, y 0 lo saca', () => {
    const f = filas().find((x) => x.it.vid === '1_2')!
    expect(agregar({}, f, 9, 'llevar')).toEqual({ '1_2': 4 })
    expect(agregar({ '1_2': 2 }, f, 0, 'llevar')).toEqual({})
  })
})

describe('el grupo Manual: las marcas salen solas de Configurar', () => {
  it('a un local en 0 va para exhibir; con stock en el local, no', () => {
    const m = filasManual(filas(), { '1_2': 2, '1_1': 1 }, new Set(), repoCfgDefault(), 'zattia', HOY)
    expect(m.map((f) => [f.it.vid, f.d.llevar, f.d.exhibir])).toEqual([['1_1', 1, false], ['1_2', 2, true]])
    expect(m.every((f) => f.manual)).toBe(true)
  })
  it('«Sin etiqueta de precio» le pone la alarma', () => {
    const cfg = { ...repoCfgDefault(), ventas: { sinPrecio: { '1': {} } } }
    const [f] = filasManual(filas(cfg), { '1_1': 1 }, new Set(), cfg, 'zattia', HOY)
    expect(f.d.soloAlarma).toBe(true)
  })
  it('BDI: ni para exhibir ni alarma', () => {
    const [f] = filasManual(filas(repoCfgDefault(), 'bdi'), { '3_1': 2 }, new Set(), repoCfgDefault(), 'bdi', HOY)
    expect([f.d.exhibir, f.d.soloAlarma]).toEqual([false, false])
  })
  it('lo que ya está en la lista calculada ⛔ se agrega de nuevo', () => {
    expect(filasManual(filas(), { '1_1': 1 }, new Set(['1_1']), repoCfgDefault(), 'zattia', HOY)).toEqual([])
  })
  it('en la preparación entra con la Reposición, marcado sólo para el Historial', () => {
    const m = filasManual(filas(), { '1_2': 2 }, new Set(), repoCfgDefault(), 'zattia', HOY)
    const p = pedidoDesde([], (f) => f.d.llevar, false, {}, m)
    expect(p.map((l) => [l.vid, l.cant, l.exhibir, l.manual])).toEqual([['1_2', 2, true, true]])
  })
})

describe('Escaneo: Origen / Destino, por línea y por sentido (Bruno 12-dic-2026)', () => {
  it('por defecto todo Origen, salvo la Devolución de BDI', () => {
    const c = repoCfgDefault()
    expect(escaneoDe(c, 'zattia', 'llevar')).toBe('origen')
    expect(escaneoDe(c, 'zattia', 'devolver')).toBe('origen')
    expect(escaneoDe(c, 'bdi', 'llevar')).toBe('origen')
    expect(escaneoDe(c, 'bdi', 'devolver')).toBe('destino')
  })
  it('se cambia una línea y un sentido sin tocar lo demás', () => {
    const c = conEscaneo(conEscaneo(repoCfgDefault(), 'zattia', 'devolver', 'destino'), 'bdi', 'devolver', 'origen')
    expect(escaneoDe(c, 'zattia', 'devolver')).toBe('destino')
    expect(escaneoDe(c, 'zattia', 'llevar')).toBe('origen')
    expect(escaneoDe(c, 'bdi', 'devolver')).toBe('origen')
  })
  it('lo leído de la config se sanea', () => {
    expect(leerEscaneo({ zattia: { llevar: 'destino', devolver: 'x' }, otra: { llevar: 'origen' } })).toEqual({ zattia: { llevar: 'destino' } })
    expect(leerEscaneo(null)).toBeUndefined()
  })
  it('el botón: Preparar en Origen, Recibir en Destino, como Transferencias', () => {
    expect([botonEscaneo('origen', false), botonEscaneo('origen', true), botonEscaneo('destino', false), botonEscaneo('destino', true)]).toEqual(['Preparar', 'Seguir preparando', 'Recibir', 'Seguir recibiendo'])
  })
})

describe('«Sin reponer» se prende solo cuando la devolución deja el local en 0 (Bruno 12-dic-2026)', () => {
  const pedido = [{ vid: '1_1', pid: '1' }, { vid: '2_1', pid: '2' }]
  const local = localPorProducto(inv)
  it('vuelve todo lo del local: se apaga', () => {
    expect(quedanEnCero(pedido, { '2_1': 5 }, local)).toEqual(['2'])
  })
  it('queda algo en el local (otro talle o parte de éste): ⛔ se apaga', () => {
    expect(quedanEnCero(pedido, { '1_1': 3 }, { ...local, '1': 4 })).toEqual([])
    expect(quedanEnCero(pedido, { '2_1': 4 }, local)).toEqual([])
  })
  it('lo que no se transfirió ⛔ cuenta', () => {
    expect(quedanEnCero(pedido, {}, local)).toEqual([])
  })
  it('lo negativo del local cuenta 0', () => {
    expect(localPorProducto([{ pid: '9', local: -2 }, { pid: '9', local: 1 }])).toEqual({ '9': 1 })
  })
})
