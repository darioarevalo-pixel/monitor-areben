import { describe, expect, it } from 'vitest'
import { ajusteDeCarga, armarCarga } from '@/lib/mcp/carga-stock.core.js'
import { armarAjuste, porQueNoSeElimina } from '@/motor/stock/ajuste.mjs'

const fila = (producto: string, talle: string, talleNombre: string, deposito: number, linea = 'zattia', nombre = 'BERMUDA SYDNEY') => ({ id: `${producto}/${talle}`, producto, talle, nombre, talleNombre, sku: `S-${producto}-${talle}`, barcode: null, linea, deps: { local: 0, deposito }, disponible: deposito, enPedidos: 0 })
const filas = [fila('10', '1', '36', 12), fila('10', '2', '38', 9), fila('10', '3', '40', 3), fila('30', '1', 'M', 5, 'stunned', 'BUZO')]
const niveles = new Map([['10:1', 12], ['10:2', 9], ['10:3', 3]])
type R = { error?: string; coincide?: boolean; avisos: string[]; carga: { alertas: string[]; renglones: { diferencia: number }[] } }
const armar = (p: object, x: object = {}) => armarCarga({ marca: 'zattia', ubicacion: 'deposito', ...p }, { filas, niveles, pendientes: [], recientes: [], ...x }) as unknown as R
const conteo = (productos: object[], x?: object) => armar({ tipo: 'conteo', productos }, x)

describe('el conteo', () => {
  it('🔑 diferencia grande (2 o más) alerta; de 1, no', () => {
    const r = conteo([{ id: '10/1', contado: 8 }, { id: '10/2', contado: 8 }, { id: '10/3', contado: 3 }])
    expect(r.carga.renglones.map((x) => x.diferencia)).toEqual([-4, -1, 0])
    expect(r.carga.alertas).toEqual(['BERMUDA SYDNEY 36: el sistema dice 12 y se contaron 8 (-4).'])
  })
  it('lo que no se nombró no va, y se avisa', () => {
    const r = conteo([{ id: '10/1', contado: 11 }])
    expect(r.carga.renglones).toHaveLength(1)
    expect(r.avisos).toEqual(['Sin contar, quedan como están: BERMUDA SYDNEY 38 (9), BERMUDA SYDNEY 40 (3).'])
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
  it('🔑 si hace poco entró lo mismo, avisa aunque cambie la cantidad o el lado, y le queda escrito al que aprueba', () => {
    const viejo = (size_id: string, diferencia: number, product_id = '10') => ({ numero: 113, product_id, size_id, diferencia, deposito: 'local', creado_en: '2026-12-29T01:00:00Z' })
    const r = armar({ tipo: 'taller', productos: [{ id: '10/1', cantidad: 5 }, { id: '10/3', cantidad: 3 }] }, { recientes: [viejo('1', 5), viejo('3', 2), viejo('2', 9)] })
    expect(r.avisos).toEqual(['Hace poco ya entró del taller, en el A-113 (28/12, Local): BERMUDA SYDNEY 36 5, BERMUDA SYDNEY 40 2. Preguntale si esto es aparte o es lo mismo.'])
    const detalle = (x: R) => ajusteDeCarga(x.carga, { codigo: 'x', niveles, persona: 'P' }).detalle
    expect(detalle(r)).toBe('Ingreso del taller · OJO, hace poco entró algo parecido: A-113 · cargado con Claude')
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
