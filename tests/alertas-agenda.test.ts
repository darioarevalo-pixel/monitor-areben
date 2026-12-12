// «No encontrado» → tarea en la Agenda de Administración (Bruno 12-dic-2026, Tablero 2271 › CODIGO 997).
import { describe, expect, it } from 'vitest'
import { CAMPO_NO_ENCONTRADO, conciliarTareas, tareaDe } from '@/lib/alertas/agenda-no-encontrado.core.js'

const alerta = (cambios = {}) => ({
  clave: 'no-encontrado:zattia:v1', tipo: 'no-encontrado', store: 'zattia', linea: 'zattia', titulo: 'CORPIÑO MADDIE MOCHA · S',
  estado: 'abierta', abierta_en: '2026-12-10T15:00:00Z', historial: [{ cuando: '2026-12-10T15:00:00Z', que: 'abierta' }],
  datos: { sku: 'BKC-0022-S', ultima: '2026-12-10', persona: 'Lorena Reyes' }, ...cambios,
})
const item = (id: string, clave: string, desde: string, activo = true) => ({ id, activo, datos: { arrastra: true, [CAMPO_NO_ENCONTRADO]: { clave, desde } } })

describe('tarea de Agenda por cada No encontrado', () => {
  it('una alerta viva sin tarea crea una, para Administración, que arrastra', () => {
    const { crear, apagar } = conciliarTareas([alerta()], [], '2026-12-12')
    expect(apagar).toEqual([])
    expect(crear).toHaveLength(1)
    const t = crear[0]
    expect(t.titulo).toBe('Verificar stock: CORPIÑO MADDIE MOCHA · S · Zattia')
    expect(t.destino).toEqual({ tipo: 'roles', roles: ['administracion'] })
    expect(t.regla).toEqual({ tipo: 'unica', fecha: '2026-12-12' })
    expect(t.marcas).toEqual([])
    expect(t.datos.arrastra).toBe(true)
    expect(t.cuerpo).toContain('del 10/12 (Lorena Reyes)')
    expect(t.cuerpo).toContain('ajuste de stock en el Depósito')
  })

  it('correrlo de nuevo no duplica, aunque la tarea se haya tildado o apagado', () => {
    const desde = '2026-12-10T15:00:00Z'
    expect(conciliarTareas([alerta()], [item('a', 'no-encontrado:zattia:v1', desde)], '2026-12-12')).toEqual({ crear: [], apagar: [] })
    expect(conciliarTareas([alerta()], [item('a', 'no-encontrado:zattia:v1', desde, false)], '2026-12-12')).toEqual({ crear: [], apagar: [] })
  })

  it('la alerta cerrada (ajuste o encontrada) apaga su tarea', () => {
    const r = conciliarTareas([alerta({ estado: 'resuelta' })], [item('a', 'no-encontrado:zattia:v1', '2026-12-10T15:00:00Z')], '2026-12-12')
    expect(r).toEqual({ crear: [], apagar: ['a'] })
  })

  it('si se reabre, la tarea vieja se apaga y nace otra', () => {
    const re = alerta({ estado: 'reabierta', historial: [{ cuando: '2026-12-10T15:00:00Z', que: 'abierta' }, { cuando: '2026-12-12T13:00:00Z', que: 'reabierta' }] })
    const r = conciliarTareas([re], [item('a', 'no-encontrado:zattia:v1', '2026-12-10T15:00:00Z')], '2026-12-12')
    expect(r.apagar).toEqual(['a'])
    expect(r.crear).toHaveLength(1)
    expect(r.crear[0].datos[CAMPO_NO_ENCONTRADO].desde).toBe('2026-12-12T13:00:00Z')
  })

  it('Stunned dice su línea; sin persona ni fecha no inventa', () => {
    const t = tareaDe(alerta({ linea: 'stunned', datos: {} }), '2026-12-12')
    expect(t.titulo).toBe('Verificar stock: CORPIÑO MADDIE MOCHA · S · Stunned')
    expect(t.cuerpo.startsWith('No se encontró en la preparación de la reposición.')).toBe(true)
  })
})
