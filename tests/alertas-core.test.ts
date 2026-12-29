import { describe, it, expect } from 'vitest'
import { SQL_AJUSTE_QUE_DEJO_EN_CERO, accionSobre, alertasDeArmados, cierresPorAjuste, claveNoEncontrado, noEncontradosVivos } from '@/lib/alertas/core.core.js'

/** Bruno 30-nov: el «No encontrado» del armado abre una alerta de administración; mientras está abierta, etiqueta en Reposiciones. */
const AHORA = '2026-12-02T15:00:00.000Z'
const linea = { vid: '7_1', pid: '7', sid: '1', sku: 'BLU-CIA-NG', name: 'BLUSA CIARA', size: 'NEGRO', cant: 1 }
const armado = (id: string, fecha: string, faltantes: Record<string, string> = { '7_1': 'no-estaba' }, extra: Record<string, unknown> = {}) =>
  ({ id, store: 'zattia', linea: 'zattia', sentido: 'llevar', fecha, cerrado_en: `${fecha}T13:00:00.000Z`, pedido: [linea], faltantes, ...extra })

describe('alertas · No encontrado', () => {
  it('🔑 una preparación POSTERIOR que la escanea completa la cierra (Bruno 12-dic-2026)', () => {
    const [a] = alertasDeArmados([armado('a1', '2026-12-01')], [], AHORA)
    const [b] = alertasDeArmados([armado('a2', '2026-12-03', {}, { escaneos: { '7_1': 1 }, persona: 'Lorena' })], [a], AHORA)
    expect(b).toMatchObject({ estado: 'resuelta', como: 'se_corrigio', resuelta_por: 'Lorena', nota: 'Se encontró en la preparación del 2026-12-03' })
  })
  it('escaneada a medias, o en una preparación ANTERIOR, ⛔ la cierra; y releer no cierra una reabierta después', () => {
    const [a] = alertasDeArmados([armado('a1', '2026-12-02')], [], AHORA)
    const dos = { ...linea, cant: 2 }
    expect(alertasDeArmados([armado('a0', '2026-12-03', {}, { pedido: [dos], escaneos: { '7_1': 1 } })], [a], AHORA)).toEqual([])
    expect(alertasDeArmados([armado('a0', '2026-12-01', {}, { escaneos: { '7_1': 1 } })], [a], AHORA)).toEqual([])
    const todos = [armado('a1', '2026-12-02'), armado('a2', '2026-12-03', {}, { escaneos: { '7_1': 1 } }), armado('a3', '2026-12-04')]
    const [fin] = alertasDeArmados(todos, [], AHORA)
    expect(fin).toMatchObject({ estado: 'reabierta' })
    expect(alertasDeArmados(todos, [fin], AHORA)).toEqual([])
  })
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

describe('alertas · se cierra sola con el ajuste (Bruno 30-nov)', () => {
  const [viva] = alertasDeArmados([armado('a1', '2026-12-01')], [], AHORA).map((a) => ({ ...a, id: 'x1' }))
  const ajuste = (extra: Record<string, unknown> = {}) => ({ store: 'zattia', product_id: 7, size_id: 1, numero: 12, motivo: 'conteo', resuelto_en: '2026-12-03T10:00:00.000Z', resuelto_por: 'Bruno Arevalo', ...extra })
  it('🔑 un ajuste aplicado de esa prenda, después de no encontrarla, la resuelve «Se corrigió»', () => {
    const [c] = cierresPorAjuste([viva], [ajuste()], AHORA)
    expect(c).toMatchObject({ id: 'x1', estado: 'abierta', cambios: { estado: 'resuelta', como: 'se_corrigio', resuelta_por: 'Bruno Arevalo', nota: 'Ajuste de stock N° 12' } })
  })
  it('🔴 ⛔ cierran: un ajuste de ANTES, otra prenda, otra marca, un canje o un consumible', () => {
    expect(cierresPorAjuste([viva], [
      ajuste({ resuelto_en: '2026-11-30T10:00:00.000Z' }), ajuste({ size_id: 2 }), ajuste({ store: 'bdi' }), ajuste({ motivo: 'canje' }), ajuste({ motivo: 'consumible' }),
    ], AHORA)).toEqual([])
  })
  it('🔴 si no se encontró OTRA VEZ después del ajuste, sigue abierta', () => {
    const [otraVez] = alertasDeArmados([armado('a2', '2026-12-04')], [viva], AHORA)
    expect(cierresPorAjuste([otraVez], [ajuste()], AHORA)).toEqual([])
  })
  it('🔑 el ajuste que la dejó en 0 la cierra aunque sea de ANTES (se ajustó con la preparación abierta), con la fecha de la alerta', () => {
    const antes = { resuelto_en: '2026-12-01T12:45:00.000Z', deposito: 'deposito' }
    expect(cierresPorAjuste([viva], [ajuste(antes)], AHORA)).toEqual([])
    const [c] = cierresPorAjuste([viva], [ajuste({ ...antes, dejo_en_cero: true })], AHORA)
    expect(c.cambios).toMatchObject({ estado: 'resuelta', como: 'se_corrigio', nota: 'Ajuste de stock N° 12', resuelta_en: '2026-12-01T13:00:00.000Z' })
  })
  it('🔴 ⛔ la cierra un 0 en OTRA ubicación, ni el que dejó un canje', () => {
    const antes = { resuelto_en: '2026-12-01T12:45:00.000Z', dejo_en_cero: true }
    // 29-dic: el automático de «Producto no encontrado» ⛔ es un conteo: la tarea sigue, aunque haya quedado en 0.
    expect(cierresPorAjuste([viva], [ajuste({ ref: 'no-encontrado:cancelar:x' }), ajuste({ ...antes, ref: 'no-encontrado:cancelar:x' })], AHORA)).toEqual([])
    expect(cierresPorAjuste([viva], [ajuste({ ...antes, deposito: 'local' }), ajuste({ ...antes, deposito: 'deposito', motivo: 'canje' })], AHORA)).toEqual([])
  })
  it('🔴 un 0 SIN ajuste (pedido, venta, transferencia) ⛔ cierra: la consulta sólo trae el último movimiento si es un ajuste (Bruno 17-dic)', () => {
    expect(SQL_AJUSTE_QUE_DEJO_EN_CERO).toMatch(/u\.tipo = 'ajuste' and u\.saldo <= 0/)
  })
  it('la «Sin aviso» y la resuelta ⛔ se tocan', () => {
    expect(cierresPorAjuste([{ ...viva, estado: 'sin_aviso' }, { ...viva, estado: 'resuelta' }], [ajuste()], AHORA)).toEqual([])
  })
})
