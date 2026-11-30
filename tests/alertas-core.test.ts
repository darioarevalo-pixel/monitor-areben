import { describe, it, expect } from 'vitest'
import { accionSobre, alertasDeArmados, claveNoEncontrado, noEncontradosVivos } from '@/lib/alertas/core.core.js'

/** Bruno 30-nov: el «No encontrado» del armado abre una alerta de administración; mientras está abierta, etiqueta en Reposiciones. */
const AHORA = '2026-12-02T15:00:00.000Z'
const linea = { vid: '7_1', pid: '7', sid: '1', sku: 'BLU-CIA-NG', name: 'BLUSA CIARA', size: 'NEGRO', cant: 1 }
const armado = (id: string, fecha: string, faltantes: Record<string, string> = { '7_1': 'no-estaba' }, extra: Record<string, unknown> = {}) =>
  ({ id, store: 'zattia', linea: 'zattia', sentido: 'llevar', fecha, cerrado_en: `${fecha}T13:00:00.000Z`, pedido: [linea], faltantes, ...extra })

describe('alertas · No encontrado', () => {
  it('🔑 la prenda «No encontrada» en un armado transferido abre una alerta, una por producto y talle', () => {
    const [a] = alertasDeArmados([armado('a1', '2026-12-01')], [], AHORA)
    expect(a).toMatchObject({ clave: claveNoEncontrado('zattia', '7_1'), tipo: 'no-encontrado', estado: 'abierta', titulo: 'BLUSA CIARA · NEGRO', datos: { veces: 1, primera: '2026-12-01', ultima: '2026-12-01', armados: ['a1'] } })
  })
  it('lo que se dejó «para después», lo rechazado por el sistema y la devolución ⛔ abren', () => {
    expect(alertasDeArmados([armado('a1', '2026-12-01', { '7_1': 'despues' }), armado('a2', '2026-12-01', { '7_1': 'rechazada' }), armado('a3', '2026-12-01', undefined, { sentido: 'devolver' })], [], AHORA)).toEqual([])
  })
  it('🔴 idempotente: el mismo armado leído dos veces ⛔ suma otra vez', () => {
    const [a] = alertasDeArmados([armado('a1', '2026-12-01')], [], AHORA)
    expect(alertasDeArmados([armado('a1', '2026-12-01')], [a], AHORA)).toEqual([])
  })
  it('otra vez no encontrada: suma la vez y la última fecha, sin cambiar el estado', () => {
    const [a] = alertasDeArmados([armado('a1', '2026-12-01')], [], AHORA)
    const [b] = alertasDeArmados([armado('a2', '2026-12-02')], [a], AHORA)
    expect(b).toMatchObject({ estado: 'abierta', datos: { veces: 2, primera: '2026-12-01', ultima: '2026-12-02', armados: ['a1', 'a2'] } })
  })
  it('🔑 resuelta y vuelve a pasar: se REABRE la misma', () => {
    const [a] = alertasDeArmados([armado('a1', '2026-12-01')], [], AHORA)
    const resuelta = { ...a, ...('cambios' in accionSobre(a, 'resolver', { quien: 'bruno', nota: null, ahora: AHORA }) ? (accionSobre(a, 'resolver', { quien: 'bruno', nota: null, ahora: AHORA }) as { cambios: object }).cambios : {}) }
    expect(resuelta).toMatchObject({ estado: 'resuelta', como: 'a_mano', resuelta_por: 'bruno' })
    const [b] = alertasDeArmados([armado('a2', '2026-12-03')], [resuelta], AHORA)
    expect(b).toMatchObject({ clave: a.clave, estado: 'reabierta', resuelta_por: null, como: null, datos: { veces: 2 } })
  })
  it('«Sin aviso» suma la vez pero ⛔ vuelve a avisar', () => {
    const [a] = alertasDeArmados([armado('a1', '2026-12-01')], [], AHORA)
    const sin = { ...a, estado: 'sin_aviso' }
    expect(alertasDeArmados([armado('a2', '2026-12-03')], [sin], AHORA)[0]).toMatchObject({ estado: 'sin_aviso', datos: { veces: 2 } })
  })
  it('la etiqueta: sólo las abiertas o reabiertas, de la línea pedida', () => {
    const [a] = alertasDeArmados([armado('a1', '2026-12-01')], [], AHORA)
    expect(noEncontradosVivos([a], 'zattia')).toEqual({ '7_1': { veces: 1, desde: '2026-12-01' } })
    expect(noEncontradosVivos([a], 'stunned')).toEqual({})
    expect(noEncontradosVivos([{ ...a, estado: 'resuelta' }], 'zattia')).toEqual({})
    expect(noEncontradosVivos([{ ...a, estado: 'reabierta' }], 'zattia')).toHaveProperty('7_1')
  })
  it('las acciones: resolver sólo una viva; no avisar y volver a avisar', () => {
    const [a] = alertasDeArmados([armado('a1', '2026-12-01')], [], AHORA)
    expect(accionSobre({ ...a, estado: 'resuelta' }, 'resolver', { quien: 'x', nota: null, ahora: AHORA })).toHaveProperty('error')
    expect(accionSobre(a, 'no-avisar', { quien: 'x', nota: null, ahora: AHORA })).toMatchObject({ cambios: { estado: 'sin_aviso' } })
    expect(accionSobre({ ...a, estado: 'sin_aviso' }, 'volver-a-avisar', { quien: 'x', nota: null, ahora: AHORA })).toMatchObject({ cambios: { estado: 'abierta' } })
    expect(accionSobre(a, 'borrar', { quien: 'x', nota: null, ahora: AHORA })).toHaveProperty('error')
  })
})
