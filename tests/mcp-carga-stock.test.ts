import { describe, expect, it } from 'vitest'
import { aRecontar, ajusteDeCarga, armarCarga, recontar, resumenDeCarga } from '@/lib/mcp/carga-stock.core.js'
import { armarAjuste, porQueNoSeElimina } from '@/motor/stock/ajuste.mjs'

const fila = (producto: string, talle: string, talleNombre: string, deposito: number, linea = 'zattia', nombre = 'BERMUDA SYDNEY') => ({ id: `${producto}/${talle}`, producto, talle, nombre, talleNombre, sku: `S-${producto}-${talle}`, barcode: null, linea, deps: { local: 0, deposito }, disponible: deposito, enPedidos: 0 })
const filas = [fila('10', '1', '36', 12), fila('10', '2', '38', 9), fila('10', '3', '40', 3), fila('30', '1', 'M', 5, 'stunned', 'BUZO')]
const niveles = new Map([['10:1', 12], ['10:2', 9], ['10:3', 3]])
type Carga = { renglones: { diferencia: number; talle: string }[] }
type R = { error?: string; coincide?: boolean; avisos: string[]; carga: Carga }
const armar = (p: object, x: object = {}) => armarCarga({ marca: 'zattia', ubicacion: 'deposito', ...p }, { filas, niveles, pendientes: [], recientes: [], ...x }) as unknown as R
const conteo = (productos: object[], x?: object) => armar({ tipo: 'conteo', productos }, x)

describe('el conteo', () => {
  const otra = (c: Carga, contado: number, nivel = 12, id = '10/1') => recontar(c, [{ id, contado }], new Map([['10:1', nivel]])) as unknown as R
  const falta = (c: Carga) => aRecontar(c).map((x: { talle: string }) => x.talle)
  it('🔑 diferencia grande (2 o más) se cuenta de nuevo; de 1, no', () => {
    const r = conteo([{ id: '10/1', contado: 8 }, { id: '10/2', contado: 8 }, { id: '10/3', contado: 3 }])
    expect(r.carga.renglones.map((x) => x.diferencia)).toEqual([-4, -1, 0])
    expect(falta(r.carga)).toEqual(['36'])
  })
  it('🔴 de lo que hay que recontar no sale cuánto dice el sistema, ni por el total', () => {
    const v = resumenDeCarga(conteo([{ id: '10/1', contado: 8 }, { id: '10/2', contado: 8 }]).carga) as Record<string, unknown>
    expect(v.volver_a_contar).toEqual([{ id: '10/1', producto: 'BERMUDA SYDNEY', talle: '36', veces_contado: 1 }])
    expect(v.unidades).toBeUndefined()
    expect(v.productos).toEqual([{ producto: 'BERMUDA SYDNEY', talle: '38', sistema: 9, contado: 8, diferencia: -1 }])
  })
  it('🔑 vale el número que se repite: el segundo, o el tercero contra cualquiera de los dos', () => {
    const { carga } = conteo([{ id: '10/1', contado: 8 }])
    expect(falta(otra(carga, 8).carga)).toEqual([])
    const dos = otra(carga, 10).carga
    expect(falta(dos)).toEqual(['36'])
    for (const [n, dif] of [[8, -4], [10, -2]]) {
      const tres = otra(dos, n).carga
      expect(falta(tres)).toEqual([])
      expect(tres.renglones[0].diferencia).toBe(dif)
    }
    expect(falta(otra(dos, 9).carga)).toEqual(['36'])
    // Ni acertarle al sistema lo cierra solo: tiene que repetirse.
    expect(falta(otra(carga, 12).carga)).toEqual(['36'])
  })
  it('si se vendió uno entre los dos conteos, uno menos es el mismo conteo', () => {
    const r = otra(conteo([{ id: '10/1', contado: 8 }]).carga, 7, 11)
    expect(falta(r.carga)).toEqual([])
    expect(r.carga.renglones[0].diferencia).toBe(-4)
  })
  it('sólo se recuenta lo que hay que recontar, con un número de verdad', () => {
    const { carga } = conteo([{ id: '10/1', contado: 8 }, { id: '10/2', contado: 9 }])
    expect(otra(carga, 9, 12, '10/2').error).toMatch(/no está entre/)
    expect(otra(carga, -1).error).toMatch(/no se entiende/)
  })
  it('lo que no se nombró no va, y se avisa', () => {
    const r = conteo([{ id: '10/1', contado: 11 }])
    expect(r.carga.renglones).toHaveLength(1)
    expect(r.avisos).toEqual(['Sin contar, quedan como están: BERMUDA SYDNEY 38, BERMUDA SYDNEY 40.'])
  })
  it('si coincide todo, no hay carga', () => expect(conteo([{ id: '10/1', contado: 12 }]).coincide).toBe(true))
  it('🔴 con otro ajuste pendiente del mismo producto, frena: al aprobar los dos se sumarían', () => {
    expect(conteo([{ id: '10/1', contado: 15 }], { pendientes: [{ numero: 118, product_id: '10', size_id: '1' }] }).error).toMatch(/A-118/)
  })
  it('🔑 una venta entre mostrarlo y confirmarlo no se cuenta dos veces', () => {
    const { carga } = conteo([{ id: '10/1', contado: 8 }, { id: '10/3', contado: 3 }])
    const a = ajusteDeCarga(carga, { codigo: 'x', niveles: new Map([['10:1', 11], ['10:3', 2]]), persona: 'P' })
    const m = armarAjuste(a, { empresa_id: 'areben', depositos: ['deposito'], niveles: new Map([['10:1', 11], ['10:3', 2]]) }) as unknown as { ok: boolean; ajuste: { estado: string }; renglones: { diferencia: number }[] }
    expect(m.renglones.map((r) => r.diferencia)).toEqual([-4])
    expect(m.ajuste.estado).toBe('para_aprobar')
  })
})

describe('el taller y los ajustes', () => {
  it('🔑 si hace poco entró lo mismo, avisa aunque cambie la cantidad o el lado, y queda escrito', () => {
    const viejo = (size_id: string, diferencia: number, product_id = '10') => ({ numero: 113, product_id, size_id, diferencia, deposito: 'local', creado_en: '2026-12-29T01:00:00Z' })
    const r = armar({ tipo: 'taller', productos: [{ id: '10/1', cantidad: 5 }, { id: '10/3', cantidad: 3 }] }, { recientes: [viejo('1', 5), viejo('3', 2), viejo('2', 9)] })
    expect(r.avisos).toEqual(['Hace poco ya entró del taller, en el A-113 (28/12, Local): BERMUDA SYDNEY 36 5, BERMUDA SYDNEY 40 2. Preguntale si esto es aparte o es lo mismo.'])
    const detalle = (x: R) => ajusteDeCarga(x.carga, { codigo: 'x', niveles, persona: 'P' }).detalle
    expect(detalle(r)).toBe('Ingreso del taller · dijo que es aparte de A-113 · cargado con Claude')
    const otro = armar({ tipo: 'taller', productos: [{ id: '10/1', cantidad: 5 }] }, { recientes: [viejo('2', 5)] })
    expect(otro.avisos).toEqual([])
    expect(detalle(otro)).toBe('Ingreso del taller · cargado con Claude')
    const pendiente = armar({ tipo: 'taller', productos: [{ id: '10/1', cantidad: 5 }] }, { pendientes: [{ numero: 118, product_id: '10', size_id: '1' }] })
    expect(detalle(pendiente)).toMatch(/A-118/)
  })
  it('el taller suma', () => {
    const r = armar({ tipo: 'taller', nota: 'Lote 2', productos: [{ id: '10/1', cantidad: 6 }] })
    expect(r.carga.renglones[0].diferencia).toBe(6)
    expect(ajusteDeCarga(r.carga, { codigo: 'x', niveles, persona: 'P' })).toMatchObject({ motivo: 'otro', detalle: 'Ingreso del taller · Lote 2 · cargado con Claude', renglones: [{ cantidad: 6 }] })
    for (const cantidad of [0, -1, 1.5, '3']) expect(armar({ tipo: 'taller', productos: [{ id: '10/1', cantidad }] }).error).toMatch(/no se entiende/)
  })
  it('falla y regalo sacan; otro va con signo; nada queda en negativo', () => {
    const aj = (motivo: string, cantidad: number, nota = 'costura rota') => armar({ tipo: 'ajuste', motivo, nota, productos: [{ id: '10/3', cantidad }] })
    expect(aj('falla', 2).carga.renglones[0].diferencia).toBe(-2)
    expect(aj('otro', 2).carga.renglones[0].diferencia).toBe(2)
    expect(aj('otro', -2).carga.renglones[0].diferencia).toBe(-2)
    expect(aj('falla', 4).error).toMatch(/hay 3/)
    expect(aj('falla', 1, '').error).toMatch(/qué pasó/)
    expect(aj('canje', 1).error).toMatch(/motivo/)
  })
})

it('sólo productos de la marca del ajuste, sin repetir', () => {
  expect(conteo([{ id: '30/1', contado: 5 }]).error).toMatch(/No encuentro/)
  expect(conteo([{ id: '10/1', contado: 5 }, { id: '10/1', contado: 6 }]).error).toMatch(/dos veces/)
})
it('🔑 lo aprobado se puede eliminar después desde Ajustes', () => {
  const { carga } = conteo([{ id: '10/1', contado: 11 }])
  expect(porQueNoSeElimina({ numero: 1, estado: 'aplicado', ref: ajusteDeCarga(carga, { codigo: 'x', niveles, persona: 'P' }).ref, creado_en: '2026-12-29', resuelto_en: '2026-12-29' }, '2026-11-22')).toBeNull()
})
