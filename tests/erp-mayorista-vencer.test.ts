/** El vencimiento de la reserva mayorista de Stunned: las horas sin fin de semana, qué vence y qué ⛔, y el mail. */
import { describe, expect, it } from 'vitest'
import { cuando, fijarVencimiento, mailPorVencer, queToca, sumarHorasHabiles } from '@/lib/erp/reserva-mayorista.core.js'
import reloj from '../api/_erp-mayorista-vencer.js'

const ar = (s: string) => new Date(`${s}:00-03:00`)
// 28-dic-2026 es lunes; 1-ene-2027, viernes.
describe('48 horas sin sábado, domingo ni feriados', () => {
  it.each([
    ['lunes a la mañana', '2026-12-28T10:00', '2026-12-30T10:00'],
    ['miércoles antes de Año Nuevo ⇒ lunes', '2026-12-30T17:00', '2027-01-04T17:00'],
    ['jueves a última hora, viernes feriado ⇒ martes', '2026-12-31T23:59', '2027-01-05T23:59'],
    ['Navidad (viernes 2026)', '2026-12-24T10:00', '2026-12-29T10:00'],
    ['Semana Santa: jueves y viernes', '2027-03-24T12:00', '2027-03-31T00:00'],
    ['un feriado que se corre al lunes (Güemes)', '2027-06-18T10:00', '2027-06-23T10:00'],
    ['miércoles a última hora', '2027-01-13T23:59', '2027-01-15T23:59'],
    ['jueves ⇒ lunes', '2027-01-14T15:00', '2027-01-18T15:00'],
    ['viernes a última hora ⇒ martes', '2027-01-15T22:00', '2027-01-19T22:00'],
    ['sábado ⇒ arranca el lunes a las 0', '2027-01-02T11:00', '2027-01-06T00:00'],
    ['domingo a la noche, igual', '2027-01-03T23:30', '2027-01-06T00:00'],
  ])('%s', (_n, desde, hasta) => expect(sumarHorasHabiles(ar(desde), 48).toISOString()).toBe(ar(hasta).toISOString()))
  it('el día es el argentino, ⛔ el de Londres: viernes 22 h todavía es viernes', () => {
    expect(sumarHorasHabiles(ar('2027-01-15T22:00'), 2).toISOString()).toBe(ar('2027-01-16T00:00').toISOString())
  })
})

const p = (x: Record<string, unknown> = {}) => ({ origen: 'catalogo', etapa: 'pedido', venta_id: 'v', pago: 'sin_pagar', cuenta: false, vence: null, recibido_en: ar('2026-12-28T10:00'), ...x })
describe('qué toca', () => {
  it('avisa a las 24, y ⛔ anula nunca sin haber avisado', () => {
    expect(queToca(p(), ar('2026-12-29T09:59'))).toBe('nada')
    expect(queToca(p(), ar('2026-12-29T10:00'))).toBe('avisar')
    expect(queToca(p(), ar('2027-02-01T10:00'))).toBe('avisar')
  })
  it('anula recién en la hora fijada', () => {
    const v = { vence: ar('2026-12-30T10:00').toISOString() }
    expect(queToca(p(v), ar('2026-12-30T09:59'))).toBe('nada')
    expect(queToca(p(v), ar('2026-12-30T10:00'))).toBe('anular')
  })
  it('🔴 con un pago, seña, cuenta corriente, en preparación o cargado a mano ⛔ vence, y se olvida lo fijado', () => {
    const v = ar('2026-12-30T10:00').toISOString()
    for (const x of [{ pago: 'pagado' }, { pago: 'parcial' }, { cuenta: true }, { etapa: 'a_preparar' }, { etapa: 'anulado' }, { origen: 'admin' }, { venta_id: null }]) {
      expect(queToca(p(x), ar('2027-02-01T10:00')), JSON.stringify(x)).toBe('nada')
      expect(queToca(p({ ...x, vence: v }), ar('2027-02-01T10:00')), JSON.stringify(x)).toBe('olvidar')
    }
  })
  it('si el aviso salió tarde, vence más tarde', () => {
    expect(fijarVencimiento(ar('2026-12-28T10:00'), ar('2026-12-29T10:25')).toISOString()).toBe(ar('2026-12-30T10:00').toISOString())
    expect(fijarVencimiento(ar('2026-12-28T10:00'), ar('2027-01-15T12:00')).toISOString()).toBe(ar('2027-01-18T08:00').toISOString())
  })
})

describe('el mail y la puerta', () => {
  it('dice cuál, cuánto y cuándo; lo que escribió el cliente va escapado y ⛔ en el asunto', () => {
    const m = mailPorVencer([{ numero: 7, total: 311700, unidades: 13, quien: '<img src=x>', vence: ar('2026-12-30T10:05') }])
    expect(m.asunto).toBe('Mayorista Stunned: el pedido M-0007 está por vencer')
    expect(m.html).not.toContain('<img')
    expect(m.texto).toContain('M-0007: $311.700, 13 unidades')
    expect(m.texto).toContain('Vence el miércoles 30/12 a las 10:05')
    expect(cuando(ar('2027-01-01T23:00'))).toBe('viernes 1/1 a las 23:00')
  })
  it('sin la clave del cron ⛔ corre', async () => {
    const llamar = async (authorization: string, secreto: string) => {
      const antes = process.env.CRON_SECRET; process.env.CRON_SECRET = secreto
      let st = 0; const res = { status: (s: number) => { st = s; return { json: () => st } } }
      try { await reloj({ method: 'GET', query: { tarea: 'vencer' }, headers: { authorization } } as never, res as never) } finally { if (antes === undefined) delete process.env.CRON_SECRET; else process.env.CRON_SECRET = antes }
      return st
    }
    expect(await llamar('Bearer mal', 'bien')).toBe(401)
    expect(await llamar('Bearer ', '')).toBe(503)
  })
})
