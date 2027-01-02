import { describe, expect, it } from 'vitest'
import { avisoQueToca, contestacion, enlaceA, esPregunta, horasHabiles, leerDato, leerPedido, pedirTexto, queEs, recortar, tarjeta, teclado } from '../lib/julia-telegram/core.core.js'

const P = { numero: 127, tema: 'local-zattia', autor: 1, texto: 'Falta <uno>', responsable: 2, estado: 'sin_respuesta', urgente: false, motivo: null, respuesta: null, avisos: 0, espera_desde: '2026-12-31T12:00:00Z' }
const nombre = (id: number) => ({ 1: 'Local', 2: 'Lorena', 3: 'Bruno' })[id] ?? '—'
/** Hora de Argentina. */
const ar = (t: string) => `${t}:00-03:00`

describe('qué es una pregunta', () => {
  it.each(['¿Qué hago?', 'como valido una transferencia', 'Se puede cambiar sin ticket', 'JulIA, cancelar un pedido', 'llegó fallado?'])('sí: %s', (t) => expect(esPregunta(t)).toBe(true))
  it.each(['Buen día', 'ok gracias', 'Ya lo despaché', '???', '', 'Mañana viene Juliana', 'quedo listo'])('no: %s', (t) => expect(esPregunta(t)).toBe(false))
})

describe('en el grupo de un lugar, lo que ⛔ es un saludo ⛔ se pierde', () => {
  const es = (t: string) => queEs(t, ['Bruno', 'Local Zattia'])
  it.each(['no me da la caja', 'No anda el lector', 'falta un vestido', 'Se trabó la impresora', 'hola, no me deja cobrar', 'una clienta quiere cambiar', 'no encuentro el negro', 'no sé', 'no está', 'me equivoqué en una venta',
    'buenas! me sobran 2000 pesos', '¿Qué hago?', 'como valido una transferencia', 'llegó fallado', 'no pasa la tarjeta', 'JulIA', 'hola necesito cambio', 'no le llegó el pedido'])('pregunta: %s', (t) => expect(es(t)).toBe('pregunta'))
  it.each(['Buen día', 'holaaa', 'ok gracias', 'Gracias Bruno!', 'dale, listo', '👍', '???', 'Hola, todo bien?', 'qué bueno', 'jajaja', 'gracias JulIA', 'buenas tardes chicas', 'sí', ''])('charla: %s', (t) => expect(es(t)).toBe('charla'))
  it.each(['Ya lo despaché', 'se borró la venta', 'Mañana viene Juliana', 'quedo listo', '8031', 'sin problema lo hago', 'no falta nada', 'Bruno', 'ok lo veo'])('pregunta si es una: %s', (t) => expect(es(t)).toBe('duda'))
})

describe('las horas hábiles (lunes a sábado de 9 a 19)', () => {
  it.each([
    ['el mismo día', '2027-01-05T10:00', '2027-01-05T14:00', 4],
    ['de la noche a la mañana', '2027-01-05T18:00', '2027-01-06T10:00', 2],
    ['el domingo ⛔ cuenta', '2027-01-09T18:00', '2027-01-11T10:00', 2],
    ['entera de noche', '2027-01-05T21:00', '2027-01-06T08:00', 0],
    ['antes de abrir', '2027-01-05T07:00', '2027-01-05T09:30', 0.5],
  ])('%s', (_, a, b, h) => expect(horasHabiles(ar(a), ar(b))).toBe(h))
  it('avisa a las 4 y a las 8, una vez cada uno, y ⛔ si ya se respondió', () => {
    const desde = ar('2027-01-05T09:00'), a = (h: string, avisos = 0, estado = 'sin_respuesta') => avisoQueToca({ estado, avisos, espera_desde: desde }, new Date(ar(`2027-01-05T${h}`)))
    expect([a('12:59'), a('13:00'), a('13:30', 1), a('17:00', 1), a('18:00', 2), a('18:00', 0, 'respondida')]).toEqual([0, 1, 0, 2, 0, 0])
  })
})

describe('los mensajes', () => {
  it('🔴 lo que escribe una persona ⛔ arma etiquetas', () => {
    expect(tarjeta(P, nombre, 3).text).toContain('Falta &lt;uno&gt;')
    expect(contestacion({ id: 'x', respuesta: '**Tocá** <b>', guias: [], revisada: true }).text).toContain('Tocá &lt;b&gt;')
  })
  it('los botones según el estado; «Asignar a» ⛔ sale si ya es suya', () => {
    const b = (p: object, r: number | null = 3) => tarjeta({ ...P, ...p }, nombre, r).reply_markup.inline_keyboard.flat().map((x) => x.text)
    expect(b({})).toEqual(['Responder', 'Asignar a Bruno', 'Marcar urgente'])
    expect(b({ responsable: 3, urgente: true })).toEqual(['Responder'])
    expect(b({ estado: 'respondida' })).toEqual(['Marcar resuelta', 'Reabrir'])
    expect(b({ estado: 'resuelta' })).toEqual(['Reabrir'])
  })
  it('ningún dato de botón pasa los 64 bytes de Telegram', () => {
    const id = '00000000-0000-4000-8000-000000000001'
    for (const d of [`t:local-zattia:${id}`, 'y:produccion:9007199254740991', `u:0:${id}`, 'c:novedades:9007199254740991']) { expect(Buffer.byteLength(d)).toBeLessThanOrEqual(64); expect(leerDato(d)).not.toBeNull() }
    expect(teclado([['a', '1'], ['b', '2'], ['c', '3']]).inline_keyboard.map((f) => f.length)).toEqual([2, 1])
  })
  it('lo que pide escribir se reconoce al volver, y un texto parecido de la pregunta ⛔ lo confunde', () => {
    expect(leerPedido(pedirTexto('Responder', P).text)).toEqual({ que: 'responder', numero: 127 })
    expect(leerPedido(pedirTexto('Editar respuesta', { ...P, texto: 'Responder · Pregunta 1' }).text)).toEqual({ que: 'editar', numero: 127 })
    expect(leerPedido('hola\nResponder · Pregunta 1')).toBeNull()
  })
  it('una respuesta larga entra en un mensaje aunque se escape', () => {
    expect(recortar('a'.repeat(50), 10)).toHaveLength(10)
    expect(contestacion({ id: 'x'.repeat(36), respuesta: 'a'.repeat(9000), guias: [], revisada: false }).text.length).toBeLessThan(4096)
  })
  it('el enlace al tema', () => {
    expect(enlaceA(-1001234, 5, 77)).toBe('https://t.me/c/1234/5/77')
    expect(enlaceA(-1001234, 0, 77)).toBe('https://t.me/c/1234/77')
    expect(enlaceA(-55, 5, 77)).toBeNull()
  })
})
