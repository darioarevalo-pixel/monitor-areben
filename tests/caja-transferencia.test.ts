import { describe, expect, it } from 'vitest'
import { TOLERANCIA_TRANSFERENCIA, VENTANA_ANTES_MS, VENTANA_SOLA_ANTES_MS, VENTANA_SOLA_MS, cruzarTransferencia, limpiarPagos, pagoParaAtar, pagosRecientes, sumarCobros } from '@/lib/pagos-recibidos/core.core.js'
import { AVISO_SIN_PAGO_MS, INTENTOS_TOPE, INTENTO_REPETIDO_MS, atarPendientes, intentoDeCruce, sumarIntento } from '@/lib/caja/cruce.core.js'

/**
 * Caja F5: la transferencia que se confirma sola. Los pagos pasan por `limpiarPagos` con la forma
 * real de MP (horas en UTC-4, medido el 2-oct en la cuenta de Zattia): el cruce compara contra la
 * hora de la venta en UTC-3, y una hora mal convertida lo rompe callado.
 */

const CUENTA = 136578181
const mp = (id: number, monto: number, aprobado: string, extra: Record<string, unknown> = {}) => ({
  id, status: 'approved', collector_id: CUENTA, transaction_amount: monto,
  operation_type: 'money_transfer', payment_method_id: 'account_money', payment_type_id: 'account_money',
  date_created: aprobado, date_approved: aprobado, ...extra,
})
const limpios = (...crudos: unknown[]) => limpiarPagos(crudos, CUENTA).pagos

// La venta se confirmó a las 16:00 hora argentina.
const DESDE = '2026-10-04T19:00:00.000Z'

describe('cruzarTransferencia', () => {
  it('🔑 un pago del monto exacto, después de la venta y sin otra venta igual ⇒ llegó solo', () => {
    // 15:01 en UTC-4 = 16:01 en Argentina: es POSTERIOR.
    const r = cruzarTransferencia({ monto: 21700, desde: DESDE, pagos: limpios(mp(1, 21700, '2026-10-04T15:01:00.000-04:00')), reclamados: [], competidoras: 0, antesManual: VENTANA_ANTES_MS })
    expect(r).toMatchObject({ estado: 'llego', por: 'solo', pago: { id: '1', monto: 21700 } })
  })

  it('🔑 tolerancia de $100 (Bruno, 12-oct: el redondeo): $21.600 y $21.800 entran, $21.599 ⛔', () => {
    const t = (monto: number) => cruzarTransferencia({ monto: 21700, desde: DESDE, pagos: limpios(mp(1, monto, '2026-10-04T15:01:00.000-04:00')), reclamados: [], competidoras: 0, antesManual: VENTANA_ANTES_MS })
    expect(t(21600)).toMatchObject({ estado: 'llego', por: 'solo', pago: { id: '1', diferencia: -100 } })
    expect(t(21800)).toMatchObject({ estado: 'llego', pago: { diferencia: 100 } })
    expect(t(21599)).toEqual({ estado: 'esperando' })
    expect(t(21800.01)).toEqual({ estado: 'esperando' })
    expect(TOLERANCIA_TRANSFERENCIA).toBe(100)
  })

  it('🔴 si llegó uno EXACTO, el que sólo cae en la tolerancia ⛔ es duda: el exacto confirma solo', () => {
    const pagos = limpios(mp(1, 21650, '2026-10-04T15:01:00.000-04:00'), mp(2, 21700, '2026-10-04T15:02:00.000-04:00'))
    expect(cruzarTransferencia({ monto: 21700, desde: DESDE, pagos, reclamados: [], competidoras: 0, antesManual: VENTANA_ANTES_MS })).toMatchObject({ estado: 'llego', por: 'solo', pago: { id: '2', diferencia: 0 } })
  })

  it('dos dentro de la tolerancia y ninguno exacto ⇒ elige la cajera', () => {
    const pagos = limpios(mp(1, 21650, '2026-10-04T15:01:00.000-04:00'), mp(2, 21750, '2026-10-04T15:02:00.000-04:00'))
    expect(cruzarTransferencia({ monto: 21700, desde: DESDE, pagos, reclamados: [], competidoras: 0, antesManual: VENTANA_ANTES_MS })).toMatchObject({ estado: 'elegir' })
  })

  it('🔴 sólo lo que ENTRÓ y está APROBADO: un pendiente o uno que sale ⛔ confirma', () => {
    const pagos = limpios(
      mp(1, 21700, '2026-10-04T15:01:00.000-04:00', { status: 'pending' }),
      mp(2, 21700, '2026-10-04T15:02:00.000-04:00', { collector_id: undefined, collector: { id: 555 } }),
    )
    expect(cruzarTransferencia({ monto: 21700, desde: DESDE, pagos, reclamados: [], competidoras: 0, antesManual: VENTANA_ANTES_MS })).toEqual({ estado: 'esperando' })
  })

  it('🔴 un pago que ya confirmó otra venta ⛔ confirma ésta', () => {
    const pagos = limpios(mp(1, 21700, '2026-10-04T15:01:00.000-04:00'))
    expect(cruzarTransferencia({ monto: 21700, desde: DESDE, pagos, reclamados: ['1'], competidoras: 0, antesManual: VENTANA_ANTES_MS })).toEqual({ estado: 'esperando' })
  })

  it('dos pagos del mismo monto después de la venta ⇒ elige la cajera, ⛔ el primero', () => {
    const pagos = limpios(mp(1, 21700, '2026-10-04T15:01:00.000-04:00'), mp(2, 21700, '2026-10-04T15:02:00.000-04:00'))
    const r = cruzarTransferencia({ monto: 21700, desde: DESDE, pagos, reclamados: [], competidoras: 0, antesManual: VENTANA_ANTES_MS })
    expect(r.estado).toBe('elegir')
    expect(r.estado === 'elegir' && r.candidatos.map((p) => p.id)).toEqual(['1', '2'])
  })

  it('🔑 otra venta esperando el mismo monto ⇒ elige la cajera aunque haya UN solo pago', () => {
    const pagos = limpios(mp(1, 21700, '2026-10-04T15:01:00.000-04:00'))
    const r = cruzarTransferencia({ monto: 21700, desde: DESDE, pagos, reclamados: [], competidoras: 1, antesManual: VENTANA_ANTES_MS })
    expect(r).toMatchObject({ estado: 'elegir', candidatos: [{ id: '1' }] })
  })

  it('🔑 Bruno 3-dic: un pago ÚNICO de hasta 5 min ANTES de la venta entra SOLO (la #32343: 10 s antes)', () => {
    const t = (seg: number) => new Date(Date.parse(DESDE) - seg * 1000).toISOString()
    expect(cruzarTransferencia({ monto: 21700, desde: DESDE, pagos: [{ id: '1', monto: 21700, cuando: t(10), origen: 'mp' }], reclamados: [], competidoras: 0, antesManual: VENTANA_ANTES_MS }))
      .toMatchObject({ estado: 'llego', por: 'solo', pago: { id: '1' } })
    // Justo 5 min antes, todavía sola; la tolerancia también.
    expect(cruzarTransferencia({ monto: 21700, desde: DESDE, pagos: [{ id: '1', monto: 21650, cuando: t(VENTANA_SOLA_ANTES_MS / 1000), origen: 'mp' }], reclamados: [], competidoras: 0, antesManual: VENTANA_ANTES_MS }))
      .toMatchObject({ estado: 'llego', por: 'solo', pago: { diferencia: -50 } })
    expect(VENTANA_SOLA_ANTES_MS).toBe(5 * 60 * 1000)
  })

  it('un pago de 5 a 10 min ANTES ⛔ entra solo: se ofrece y la cajera lo puede tomar', () => {
    // 15:54 AR = 14:54 en UTC-4: 6 minutos antes.
    const pagos = limpios(mp(1, 21700, '2026-10-04T14:54:00.000-04:00'))
    const r = cruzarTransferencia({ monto: 21700, desde: DESDE, pagos, reclamados: [], competidoras: 0, antesManual: VENTANA_ANTES_MS })
    expect(r).toMatchObject({ estado: 'elegir', candidatos: [{ id: '1' }] })
    expect(r.estado === 'elegir' && r.motivo).toMatch(/unos minutos ANTES/)
    expect(cruzarTransferencia({ monto: 21700, desde: DESDE, pagos, reclamados: [], competidoras: 0, elegido: '1', antesManual: VENTANA_ANTES_MS })).toMatchObject({ estado: 'llego', por: 'cajera' })
  })

  it('🔴 Bruno 3-dic, «que no cubra duplicados»: uno ANTES y uno DESPUÉS del mismo monto cuentan JUNTOS ⇒ elige la cajera', () => {
    const pagos = [
      { id: '1', monto: 21700, cuando: new Date(Date.parse(DESDE) - 20_000).toISOString(), origen: 'mp' },
      { id: '2', monto: 21700, cuando: new Date(Date.parse(DESDE) + 11_000).toISOString(), origen: 'mp' },
    ]
    const r = cruzarTransferencia({ monto: 21700, desde: DESDE, pagos, reclamados: [], competidoras: 0, antesManual: VENTANA_ANTES_MS })
    expect(r).toMatchObject({ estado: 'elegir' })
    expect(r.estado === 'elegir' && r.motivo).toMatch(/más de una/)
    // Aunque el de antes sea de 8 min (fuera de los 5 de «sola», dentro de los 10 que cuentan).
    const conViejo = [{ ...pagos[0], cuando: new Date(Date.parse(DESDE) - 8 * 60_000).toISOString() }, pagos[1]]
    expect(cruzarTransferencia({ monto: 21700, desde: DESDE, pagos: conViejo, reclamados: [], competidoras: 0, antesManual: VENTANA_ANTES_MS }).estado).toBe('elegir')
  })

  it('🔴 un pago de antes ya tomado por otra venta ⛔ cuenta (ni para tomarlo ni para dudar)', () => {
    const pagos = [
      { id: '1', monto: 21700, cuando: new Date(Date.parse(DESDE) - 20_000).toISOString(), origen: 'mp' },
      { id: '2', monto: 21700, cuando: new Date(Date.parse(DESDE) + 11_000).toISOString(), origen: 'mp' },
    ]
    expect(cruzarTransferencia({ monto: 21700, desde: DESDE, pagos: pagos.slice(0, 1), reclamados: ['1'], competidoras: 0, antesManual: VENTANA_ANTES_MS })).toEqual({ estado: 'esperando' })
    expect(cruzarTransferencia({ monto: 21700, desde: DESDE, pagos, reclamados: ['1'], competidoras: 0, antesManual: VENTANA_ANTES_MS })).toMatchObject({ estado: 'llego', por: 'solo', pago: { id: '2' } })
  })

  it('🔑 el de antes con otra venta esperando el mismo monto ⇒ elige la cajera', () => {
    const pagos = [{ id: '1', monto: 21700, cuando: new Date(Date.parse(DESDE) - 20_000).toISOString(), origen: 'mp' }]
    expect(cruzarTransferencia({ monto: 21700, desde: DESDE, pagos, reclamados: [], competidoras: 1, antesManual: VENTANA_ANTES_MS }).estado).toBe('elegir')
  })

  it('el exacto gana también contra uno de tolerancia de ANTES', () => {
    const pagos = [
      { id: '1', monto: 21650, cuando: new Date(Date.parse(DESDE) - 20_000).toISOString(), origen: 'mp' },
      { id: '2', monto: 21700, cuando: new Date(Date.parse(DESDE) + 11_000).toISOString(), origen: 'mp' },
    ]
    expect(cruzarTransferencia({ monto: 21700, desde: DESDE, pagos, reclamados: [], competidoras: 0, antesManual: VENTANA_ANTES_MS })).toMatchObject({ estado: 'llego', por: 'solo', pago: { id: '2' } })
  })

  it('más viejo que la ventana ⛔ se ofrece ni se puede elegir', () => {
    const viejo = new Date(Date.parse(DESDE) - VENTANA_ANTES_MS - 1000).toISOString()
    const pagos = [{ id: '1', monto: 21700, cuando: viejo, origen: 'mp' }]
    expect(cruzarTransferencia({ monto: 21700, desde: DESDE, pagos, reclamados: [], competidoras: 0, antesManual: VENTANA_ANTES_MS })).toEqual({ estado: 'esperando' })
    expect(cruzarTransferencia({ monto: 21700, desde: DESDE, pagos, reclamados: [], competidoras: 0, elegido: '1', antesManual: VENTANA_ANTES_MS }).estado).toBe('invalido')
  })

  it('🔴 la cajera ⛔ puede elegir un pago de otro monto ni uno ya tomado', () => {
    const pagos = limpios(mp(1, 21700, '2026-10-04T15:01:00.000-04:00'), mp(2, 9000, '2026-10-04T15:01:00.000-04:00'))
    expect(cruzarTransferencia({ monto: 21700, desde: DESDE, pagos, reclamados: [], competidoras: 0, elegido: '2', antesManual: VENTANA_ANTES_MS }).estado).toBe('invalido')
    expect(cruzarTransferencia({ monto: 21700, desde: DESDE, pagos, reclamados: ['1'], competidoras: 0, elegido: '1', antesManual: VENTANA_ANTES_MS }).estado).toBe('invalido')
  })

  it('🔑 A4: la venta re-escaneada nace DESPUÉS del pago ⇒ el pago de 2 h antes se OFRECE, ⛔ entra solo', () => {
    const antes = new Date(Date.parse(DESDE) - 2 * 3600_000).toISOString()
    const pagos = [{ id: '1', monto: 21700, cuando: antes, origen: 'mp' }]
    const r = cruzarTransferencia({ monto: 21700, desde: DESDE, pagos, reclamados: [], competidoras: 0, antesManual: 24 * 3600_000 })
    expect(r).toMatchObject({ estado: 'elegir', candidatos: [{ id: '1' }] })
    expect(r.estado === 'elegir' && r.motivo).toMatch(/mirá la hora/)
    expect(cruzarTransferencia({ monto: 21700, desde: DESDE, pagos, reclamados: [], competidoras: 0, elegido: '1', antesManual: 24 * 3600_000 })).toMatchObject({ estado: 'llego', por: 'cajera' })
    // Uno posterior sigue entrando solo aunque haya uno viejo del mismo monto.
    const conNuevo = [...pagos, { id: '2', monto: 21700, cuando: new Date(Date.parse(DESDE) + 60_000).toISOString(), origen: 'mp' }]
    expect(cruzarTransferencia({ monto: 21700, desde: DESDE, pagos: conNuevo, reclamados: [], competidoras: 0, antesManual: 24 * 3600_000 })).toMatchObject({ estado: 'llego', por: 'solo', pago: { id: '2' } })
  })

  it('🔴 A5: un pago del monto exacto que llega TARDE ⛔ entra solo: puede ser una transferencia ajena', () => {
    const tarde = new Date(Date.parse(DESDE) + VENTANA_SOLA_MS + 60_000).toISOString()
    const pagos = [{ id: '1', monto: 21700, cuando: tarde, origen: 'banco' }]
    const r = cruzarTransferencia({ monto: 21700, desde: DESDE, pagos, reclamados: [], competidoras: 0, antesManual: VENTANA_ANTES_MS })
    expect(r).toMatchObject({ estado: 'elegir', candidatos: [{ id: '1' }] })
    expect(r.estado === 'elegir' && r.motivo).toMatch(/número de operación/)
    // Dentro de la ventana, solo.
    const aTiempo = [{ id: '1', monto: 21700, cuando: new Date(Date.parse(DESDE) + VENTANA_SOLA_MS - 1000).toISOString(), origen: 'banco' }]
    expect(cruzarTransferencia({ monto: 21700, desde: DESDE, pagos: aTiempo, reclamados: [], competidoras: 0, antesManual: VENTANA_ANTES_MS })).toMatchObject({ estado: 'llego', por: 'solo' })
  })

  it('antesManual es obligatorio', () => {
    expect(() => cruzarTransferencia({ monto: 100, desde: DESDE, pagos: [], reclamados: [], competidoras: 0 } as never)).toThrow(/antesManual/)
  })

  it('sin monto o sin hora ⇒ error, ⛔ un cruce contra $0', () => {
    expect(() => cruzarTransferencia({ monto: 0, desde: DESDE, pagos: [], reclamados: [], competidoras: 0, antesManual: VENTANA_ANTES_MS })).toThrow()
    expect(() => cruzarTransferencia({ monto: 100, desde: 'x', pagos: [], reclamados: [], competidoras: 0, antesManual: VENTANA_ANTES_MS })).toThrow()
  })
})

describe('pagosRecientes (paso «Confirmar transferencia», Bruno 12-oct)', () => {
  const p = (id: string, monto: number, min: number) => ({ id, monto, cuando: new Date(Date.parse(DESDE) + min * 60000).toISOString(), origen: 'mp' })
  it('🔑 el más nuevo primero, marca el del monto exacto y saca lo de antes de 30 min y lo ya tomado', () => {
    const r = pagosRecientes({ monto: 4500, desde: DESDE, cuantos: 5, reclamados: ['tomado'], pagos: [p('viejo', 4500, -31), p('a', 12300, -5), p('b', 4500, 2), p('tomado', 4500, 3)] })
    expect(r.map((x) => [x.id, x.coincide])).toEqual([['b', true], ['a', false]])
  })
  it('«coincide» es dentro de la tolerancia, y cada pago dice su diferencia', () => {
    const r = pagosRecientes({ monto: 4500, desde: DESDE, cuantos: 5, reclamados: [], pagos: [p('c', 4400, 1), p('d', 4399, 2)] })
    expect(r.map((x) => [x.id, x.coincide, x.diferencia])).toEqual([['d', false, -101], ['c', true, -100]])
  })
  it('🔴 el tope corta a los OTROS: un pago del monto exacto entra siempre', () => {
    const r = pagosRecientes({ monto: 4500, desde: DESDE, cuantos: 2, reclamados: [], pagos: [p('x', 4500, -20), p('o1', 100, 1), p('o2', 200, 2), p('o3', 300, 3)] })
    expect(r.map((x) => x.id)).toEqual(['o3', 'x'])
  })
  it('sin cuántos mostrar ⇒ error (⛔ un default callado)', () => {
    expect(() => pagosRecientes({ monto: 4500, desde: DESDE, cuantos: 0, reclamados: [], pagos: [] })).toThrow(/cuántos/)
  })
})

describe('sumarCobros (Bruno, 12-oct: «13.300 + 100»)', () => {
  const p = (id: string, monto: number, min: number) => ({ id, monto, cuando: new Date(Date.parse(DESDE) + min * 60000).toISOString(), origen: 'mp' })
  const base = { monto: 13400, desde: DESDE, antesManual: VENTANA_ANTES_MS, reclamados: [] as string[] }
  it('🔑 dos pagos que suman el total ⇒ llegó, en orden de hora', () => {
    const r = sumarCobros({ ...base, pagos: [p('a', 13300, 1), p('b', 100, 4)], elegidos: ['b', 'a'] })
    expect(r).toMatchObject({ estado: 'llego', suma: 13400, diferencia: 0 })
    expect(r.estado === 'llego' && r.pagos.map((x) => x.id)).toEqual(['a', 'b'])
  })
  it('la suma también va con la tolerancia: 13.300 + 50 entra (−$50)', () => {
    expect(sumarCobros({ ...base, pagos: [p('a', 13300, 1), p('b', 50, 4)], elegidos: ['a', 'b'] })).toMatchObject({ estado: 'llego', diferencia: -50 })
  })
  it('🔴 corta o pasada ⇒ inválido, diciendo cuánto falta o sobra', () => {
    expect(sumarCobros({ ...base, pagos: [p('a', 13200, 1)], elegidos: ['a'] })).toEqual({ estado: 'invalido', motivo: expect.stringMatching(/Faltan \$200/) })
    expect(sumarCobros({ ...base, pagos: [p('a', 13300, 1), p('b', 300, 2)], elegidos: ['a', 'b'] })).toEqual({ estado: 'invalido', motivo: expect.stringMatching(/pasan el total por \$200/) })
  })
  it('🔴 un pago que ya tomó otra venta, uno de antes de la venta o uno que no existe ⇒ inválido', () => {
    const pagos = [p('a', 13300, 1), p('b', 100, 2), p('viejo', 100, -11)]
    expect(sumarCobros({ ...base, pagos, reclamados: ['b'], elegidos: ['a', 'b'] }).estado).toBe('invalido')
    expect(sumarCobros({ ...base, pagos, elegidos: ['a', 'viejo'] }).estado).toBe('invalido')
    expect(sumarCobros({ ...base, pagos, elegidos: ['a', 'zzz'] }).estado).toBe('invalido')
    expect(sumarCobros({ ...base, pagos, elegidos: [] }).estado).toBe('invalido')
  })
  it('el mismo id dos veces cuenta UNA', () => {
    expect(sumarCobros({ ...base, pagos: [p('a', 6700, 1)], elegidos: ['a', 'a'] }).estado).toBe('invalido')
  })
})

describe('pagoParaAtar (tanda del 769, Bruno 3-dic): la salida a mano ⛔ deja suelto un pago que ya entró', () => {
  const p = (id: string, monto: number, seg: number) => ({ id, monto, cuando: new Date(Date.parse(DESDE) + seg * 1000).toISOString(), origen: 'mp' })
  const base = { monto: 42700, desde: DESDE, reclamados: [] as string[], antesManual: 24 * 3600_000 }
  it('🔑 uno solo del monto (la #32343: 10 s antes) ⇒ se ATA', () => {
    expect(pagoParaAtar({ ...base, pagos: [p('193174990322', 42700, -10), p('9', 5000, 30)] })).toMatchObject({ estado: 'atar', pago: { id: '193174990322', diferencia: 0 } })
  })
  it('ninguno del monto ⇒ libre (la transferencia de más que se devolvió ⛔ está en los aprobados)', () => {
    expect(pagoParaAtar({ ...base, pagos: [p('9', 5000, 30)] })).toEqual({ estado: 'libre' })
  })
  it('🔴 dos del monto ⇒ que elija; uno ya tomado ⛔ cuenta', () => {
    expect(pagoParaAtar({ ...base, pagos: [p('1', 42700, -10), p('2', 42700, 30)] }).estado).toBe('hay')
    expect(pagoParaAtar({ ...base, pagos: [p('1', 42700, -10), p('2', 42700, 30)], reclamados: ['1'] })).toMatchObject({ estado: 'atar', pago: { id: '2' } })
  })
  it('🔑 elegido por la cajera: aunque ⛔ sea del monto (monto erróneo), con su diferencia; ⛔ uno tomado', () => {
    expect(pagoParaAtar({ ...base, pagos: [p('9', 40000, 30)], elegido: '9' })).toMatchObject({ estado: 'atar', pago: { id: '9', diferencia: -2700 } })
    expect(pagoParaAtar({ ...base, pagos: [p('9', 40000, 30)], reclamados: ['9'], elegido: '9' }).estado).toBe('invalido')
  })
  it('un pago del monto de más de 10 min antes ⛔ se ata solo', () => {
    expect(pagoParaAtar({ ...base, pagos: [p('1', 42700, -(VENTANA_ANTES_MS / 1000) - 1)] })).toEqual({ estado: 'libre' })
  })
})

describe('intentos de cruce (tanda del 769): qué vio cada vuelta, para explicar una como la #32342', () => {
  const en = (seg: number) => new Date(Date.parse(DESDE) + seg * 1000).toISOString()
  const pagos = [{ id: '1', monto: 28300, cuando: en(11), origen: 'mp' }, { id: '2', monto: 9000, cuando: en(5), origen: 'banco' }]
  it('guarda sólo los del monto (id, monto, hora y si estaba tomado), cuántos leyó y el resultado', () => {
    const i = intentoDeCruce({ en: en(20), monto: 28300, tolerancia: 100, pagos, reclamados: ['1'], competidoras: 0, resultado: { estado: 'esperando' } })
    expect(i).toEqual({ en: en(20), leidos: 2, delMonto: [{ id: '1', monto: 28300, cuando: en(11), tomado: true }], competidoras: 0, estado: 'esperando' })
  })
  it('🔑 lo MISMO cada 5 s ⛔ escribe; pasado el minuto corre `hasta`; algo distinto se suma', () => {
    const a = intentoDeCruce({ en: en(0), monto: 28300, tolerancia: 100, pagos: [], reclamados: [], competidoras: 0, resultado: { estado: 'esperando' } })
    const l1 = sumarIntento(null, a)!
    expect(sumarIntento(l1, { ...a, en: en(5) })).toBeNull()
    expect(sumarIntento(l1, { ...a, en: en(INTENTO_REPETIDO_MS / 1000) })).toEqual([{ ...a, hasta: en(INTENTO_REPETIDO_MS / 1000), veces: 2 }])
    const b = intentoDeCruce({ en: en(15), monto: 28300, tolerancia: 100, pagos, reclamados: [], competidoras: 0, resultado: { estado: 'llego', por: 'solo', pago: { id: '1' } } })
    expect(sumarIntento(l1, b)).toEqual([a, b])
  })
  it('con el tope, el PRIMERO se queda (lo que había al guardar la venta)', () => {
    let l: unknown[] = []
    for (let k = 0; k < INTENTOS_TOPE + 5; k++) l = sumarIntento(l, { en: en(k), leidos: k, delMonto: [], competidoras: 0, estado: 'esperando' })!
    expect(l).toHaveLength(INTENTOS_TOPE)
    expect((l[0] as { leidos: number }).leidos).toBe(0)
    expect((l[l.length - 1] as { leidos: number }).leidos).toBe(INTENTOS_TOPE + 4)
  })
})

describe('atarPendientes (Bruno, 4-dic: «no pueden esperar»): el pago de la venta cobrada con comprobante se ata después', () => {
  const T = Date.parse('2026-12-04T17:14:16.000Z')
  const iso = (ms: number) => new Date(T + ms).toISOString()
  const venta = (id: string, monto: number, ms = 0, extra: Record<string, unknown> = {}) => ({ id, espera_monto: monto, creada_en: iso(ms), ...extra })
  const pago = (id: string, monto: number, ms: number) => ({ id, monto, cuando: iso(ms) })

  it('el caso de Jose (#32379): $99.400 que MP mostró tarde ⇒ se ata', () => {
    expect(atarPendientes({ ventas: [venta('a', 99400)], pagos: [pago('192206523783', 99400, 5_000)], reclamados: [], ahora: T + 15 * 60_000 }))
      .toEqual({ atar: [{ id: 'a', pago: expect.objectContaining({ id: '192206523783', diferencia: 0 }) }], avisar: [] })
  })

  it('🔴 un pago ya tomado, uno de otro monto o uno de mucho antes ⛔ se atan', () => {
    const r = atarPendientes({ ventas: [venta('a', 99400)], pagos: [pago('1', 99400, 5_000), pago('2', 50000, 6_000), pago('3', 99400, -11 * 60_000)], reclamados: ['1'], ahora: T + 60_000 })
    expect(r).toEqual({ atar: [], avisar: [] })
  })

  it('dos ventas del mismo monto y dos pagos: cada una el más cercano a su hora, ⛔ el mismo', () => {
    const r = atarPendientes({ ventas: [venta('b', 30000, 600_000), venta('a', 30000)], pagos: [pago('p2', 30000, 605_000), pago('p1', 30000, 4_000)], reclamados: [], ahora: T + 900_000 })
    expect(r.atar.map((x) => [x.id, x.pago.id])).toEqual([['a', 'p1'], ['b', 'p2']])
  })

  it('🔴 el caso de Camila y Josefina (10-dic): la vieja sin pago ⛔ se lleva el de la nueva', () => {
    const H = 3600_000
    // 12:11 Camila $45.000 (el pago nunca llegó, ya avisada) · 17:25 Josefina $45.000 · el pago entra 17:26
    const ventas = [venta('camila', 45000, 0, { confirmacion: { aviso: { en: 'x' } } }), venta('josefina', 45000, 5 * H + 14 * 60_000)]
    const r = atarPendientes({ ventas, pagos: [pago('p', 45000, 5 * H + 15 * 60_000)], reclamados: [], ahora: T + 5 * H + 19 * 60_000 })
    expect(r.atar.map((x) => [x.id, x.pago.id])).toEqual([['josefina', 'p']])
    expect(r.avisar).toEqual([])
  })

  it('🔴 pasada la hora la venta ⛔ busca más: un pago de 61 min después queda libre', () => {
    const r = atarPendientes({ ventas: [venta('a', 45000, 0, { confirmacion: { aviso: { en: 'x' } } })], pagos: [pago('p', 45000, AVISO_SIN_PAGO_MS + 60_000)], reclamados: [], ahora: T + 2 * AVISO_SIN_PAGO_MS })
    expect(r.atar).toEqual([])
  })

  it('un pago de dentro de la hora que MP muestra tarde se ata igual (cuenta la hora del pago)', () => {
    const r = atarPendientes({ ventas: [venta('a', 45000)], pagos: [pago('p', 45000, 39 * 60_000)], reclamados: [], ahora: T + 70 * 60_000 })
    expect(r.atar.map((x) => [x.id, x.pago.id])).toEqual([['a', 'p']])
    expect(r.avisar).toEqual([])
  })

  it('🔑 gana el par más cercano, ⛔ la venta más vieja: el pago va a la venta de su hora', () => {
    // a 17:00, b 17:40; un solo pago 17:41 ⇒ es de b
    const r = atarPendientes({ ventas: [venta('a', 30000), venta('b', 30000, 40 * 60_000)], pagos: [pago('p', 30000, 41 * 60_000)], reclamados: [], ahora: T + 45 * 60_000 })
    expect(r.atar.map((x) => [x.id, x.pago.id])).toEqual([['b', 'p']])
  })

  it('sin pago: a la hora se avisa, UNA vez', () => {
    const sin = { pagos: [], reclamados: [] }
    expect(atarPendientes({ ventas: [venta('a', 1000)], ...sin, ahora: T + AVISO_SIN_PAGO_MS - 1 }).avisar).toEqual([])
    expect(atarPendientes({ ventas: [venta('a', 1000)], ...sin, ahora: T + AVISO_SIN_PAGO_MS }).avisar).toEqual(['a'])
    expect(atarPendientes({ ventas: [venta('a', 1000, 0, { confirmacion: { aviso: { en: 'x' } } })], ...sin, ahora: T + 2 * AVISO_SIN_PAGO_MS }).avisar).toEqual([])
  })
})
