// Cobrar o devolver la diferencia de «Cambiar producto» (Bruno 14/16-dic, Tablero 2556): qué pago se conecta solo, cuál se ofrece, cómo
// se ve en la lista, en el historial y en el cajón. Puro.
import { describe, expect, it } from 'vitest'
import { conectarSolos, descuentosDeDiferencias, diasDeLaDiferencia, diferenciaDeLista, pagosParaElegir, posiblesDe } from '../lib/erp/diferencia.core.js'
import { armarFila, contarVistas, filtrar, historialDeVenta, resumen, accionesDeFila } from '../lib/erp/ventas-lista.core.js'
import { diferenciasEnEfectivo } from '../lib/caja/cierre.core.js'
import { diaArgentino } from '../lib/envios/portal.core.js'

const CAMBIO = '2026-12-16T15:00:00.000Z'
const min = (n: number) => new Date(Date.parse(CAMBIO) + n * 60_000).toISOString()
const pago = (id: string, monto: number, m: number, origen = 'mp') => ({ id, monto, cuando: min(m), origen })
const espera = (venta_id: string, monto: number, x = {}) => ({ venta_id, que: 'cobrar' as const, monto, cambio_en: CAMBIO, ...x })

describe('qué pago se conecta solo', () => {
  const solos = (pagos: ReturnType<typeof pago>[], x: { pendientes?: ReturnType<typeof espera>[]; tomados?: string[]; esperando?: number[] } = {}) =>
    conectarSolos({ pendientes: x.pendientes ?? [espera('v1', 10800)], pagos, tomados: new Set(x.tomados ?? []), esperando: x.esperando }).map((r) => [r.venta_id, r.pago.id])

  it('el del mismo monto, hasta 15 minutos después del cambio', () => {
    expect(solos([pago('a', 10800, 15)])).toEqual([['v1', 'a']])
    expect(solos([pago('a', 10800, 16)])).toEqual([])
  })
  it('⛔ el de antes del cambio, ni uno de otro monto, ni el que ya es de otra venta, ni el descartado', () => {
    expect(solos([pago('a', 10800, -1)])).toEqual([])
    expect(solos([pago('a', 10900, 2)])).toEqual([])
    expect(solos([pago('a', 10800, 2)], { tomados: ['a'] })).toEqual([])
    expect(solos([pago('a', 10800, 2)], { pendientes: [espera('v1', 10800, { descartados: ['a'] })] })).toEqual([])
  })
  it('con duda ⛔: dos pagos iguales, dos ventas iguales, o una venta de la Caja que espera lo mismo', () => {
    expect(solos([pago('a', 10800, 2), pago('b', 10800, 5)])).toEqual([])
    expect(solos([pago('a', 10800, 2)], { pendientes: [espera('v1', 10800), espera('v2', 10800)] })).toEqual([])
    expect(solos([pago('a', 10800, 2)], { esperando: [10800] })).toEqual([])
  })
  it('un cobro con comprobante busca su pago hasta una hora después de cobrado', () => {
    const c = { ...espera('v1', 10800), que: 'comprobante' as const, cobro_en: min(120), venta_pago_id: 'p' }
    const r = (m: number) => conectarSolos({ pendientes: [c], pagos: [pago('a', 10800, m)], tomados: new Set() }).length
    expect([r(100), r(180), r(181)]).toEqual([1, 1, 0])
  })
})

describe('los pagos para elegir', () => {
  const tomados = new Map<string, string | null>([['t', 'BDI #34998']])
  const lista = pagosParaElegir({ pagos: [pago('x', 45000, 30), pago('t', 10800, 4, 'banco'), pago('antes', 10800, -10), pago('ok', 10800, 40)], tomados, monto: 10800, cambioEn: CAMBIO, descartados: [] })
  it('primero los del mismo monto; cada uno con su origen y de quién es', () => {
    expect(lista.map((p) => p.id)).toEqual(['ok', 't', 'antes', 'x'])
    expect(lista[1]).toMatchObject({ origen: 'Otro banco', tomado: true, tomadoPor: 'BDI #34998' })
    expect(lista[2]).toMatchObject({ antes: true, mismo: true })
  })
  it('«Pago posible»: del monto y sin tomar, también el de antes; ⛔ el descartado', () => {
    expect(posiblesDe(lista).map((p: { id: string }) => p.id)).toEqual(['ok', 'antes'])
    expect(posiblesDe(lista.map((p) => ({ ...p, descartado: p.id === 'ok' }))).map((p: { id: string }) => p.id)).toEqual(['antes'])
  })
  it('lee desde el día de antes del cambio hasta hoy, con tope', () => {
    expect(diasDeLaDiferencia(CAMBIO, Date.parse(min(60)), diaArgentino)).toEqual(['2026-12-15', '2026-12-16'])
    const largo = diasDeLaDiferencia(CAMBIO, Date.parse(CAMBIO) + 30 * 86_400_000, diaArgentino)
    expect(largo).toHaveLength(8)
    expect([largo[0], largo[1], largo.at(-1)]).toEqual(['2026-12-15', '2026-12-16', '2027-01-15'])
  })
})

describe('la lista de Ventas', () => {
  const cruda = (x = {}) => ({ kind: 'venta', id: 'v1', numero: 34999, linea: 'bdi', tipo: 'venta', estado: 'confirmada', origen: 'tn', total: 20000, usuario: 'tienda-nube', ocurridaEn: CAMBIO, tnEstado: 'listo', envioTipo: 'ship', pagos: [{ medio: 'transferencia', monto: 18200 }], ...x })
  it('falta cobrar: «Pendiente», y el pedido listo «Espera el cobro» (o «Se cobra al retirar»)', () => {
    const f = armarFila(cruda({ diferencia: { pendiente: 1800, forma: 'Transferencia', pide_plata_en: null } }))
    expect(f).toMatchObject({ cobroKey: 'saldo', saldo: 1800, estadoKey: 'listo_envio', estadoVisto: 'espera_cobro', diferencia: { pendiente: 1800, pidePlata: false } })
    expect(armarFila(cruda({ envioTipo: 'pickup', diferencia: { pendiente: 1800 } })).estadoVisto).toBe('cobra_al_retirar')
    expect(armarFila(cruda({ tnEstado: 'a_preparar', diferencia: { pendiente: 1800 } })).estadoVisto).toBe('a_preparar')
    expect(accionesDeFila(f).cobro).toMatchObject({ verde: true, label: 'Registrar cobro · $ 1.800' })
  })
  it('a favor: «A devolver», después «Pendiente de devolución»; ⛔ frena el envío ni es saldo a cobrar; está en Pendientes', () => {
    const f = armarFila(cruda({ diferencia: { pendiente: -900, pide_plata_en: null } }))
    expect(f).toMatchObject({ cobroKey: 'a_favor', saldo: 0, estadoVisto: 'listo_envio' })
    const p = armarFila(cruda({ id: 'v2', diferencia: { pendiente: -900, pide_plata_en: CAMBIO } }))
    expect(p.cobroKey).toBe('a_devolver')
    expect(filtrar([f, p], { vista: 'saldo' })).toHaveLength(2)
    expect(contarVistas([f, p])).toMatchObject({ saldo: 2, devolver: 1 })
  })
  it('cerrada o anulada: como siempre', () => {
    expect(armarFila(cruda())).toMatchObject({ cobroKey: 'cobrada', diferencia: null, estadoVisto: 'listo_envio' })
    expect(armarFila(cruda({ estado: 'anulada', diferencia: { pendiente: 1800 } }))).toMatchObject({ cobroKey: 'devuelta', diferencia: null })
  })
  it('una de otro mes que está por su diferencia ⛔ suma a lo vendido, sí a lo que falta cobrar', () => {
    const r = resumen([armarFila(cruda()), armarFila(cruda({ id: 'v0', fueraDelPeriodo: true, diferencia: { pendiente: 1800 } }))])
    expect(r).toMatchObject({ vendido: 20000, ventas: 1, porCobrar: 1800 })
  })
})

describe('la ficha', () => {
  const cambio = { id: 'k1', tipo: 'productos', motivo: 'El cliente pidió otro', usuario: 'Lorena', creada_en: CAMBIO, total_antes: 7191, total_despues: 8991, cobrado: 7191, renglones: [], lineas: [],
    detalle: { cambio_tn: true, bonificacion: null, forma: 'Transferencia', porcentaje: 10, descuento_forma: 200, regla: { medio_pct: 10 } } }
  const bonif = { id: 'k2', tipo: 'diferencia', motivo: 'Bonificación', usuario: 'Lorena', creada_en: min(10), total_antes: 8991, total_despues: 8091, cobrado: 7191, lineas: [],
    detalle: { bonificacion: 1000, descuento_forma: 100, forma: 'Transferencia', porcentaje: 10, encargada: 'jime', antes: { bonificacion: 0, forma: 'Transferencia' } } }
  const cobro = { que: 'cobro', en: min(20), monto: 900, venta_pago_id: 'pd', mp_pago_id: '194', pago: { origen: 'Mercado Pago', cuando: min(19), monto: 900 }, encargada: null, usuario: 'caja-atar', detalle: { forma: 'Transferencia' } }

  it('la bonificación y el descuento de la diferencia siguen a la vista después de cobrada', () => {
    expect(descuentosDeDiferencias([cambio, bonif], [cobro])).toMatchObject({ bonificacion: 1000, descuento: 100, formas: ['Transferencia −10%'], ultimo: { bonificacion: 1000, forma: 'Transferencia', porcentaje: 10 } })
    expect(descuentosDeDiferencias([cambio])).toMatchObject({ bonificacion: 0, descuento: 200 })
  })
  it('lista contra lista: sin la bonificación ni los descuentos', () => {
    expect(diferenciaDeLista(cambio)).toBe(2000)
    expect(diferenciaDeLista({ total_antes: 8991, total_despues: 7191, detalle: { regla: { medio_pct: 10 } } })).toBe(-2000)
  })
  it('el historial: cada cosa una vez, con su fecha', () => {
    const ficha = { venta: { ocurridaEn: min(-60), origen: 'tn', tipo: 'venta', usuario: 'tienda-nube', deposito: 'deposito_minorista' }, lineas: [], pagos: [{ id: 'p0', medio: 'transferencia', cuenta: 'Pago Nube', monto: 7191 }, { id: 'pd', medio: 'transferencia', cuenta: 'Transferencia', monto: 900 }] }
    const h = historialDeVenta(ficha, { correcciones: { correcciones: [cambio, bonif] }, diferencia: { pendiente: 0, eventos: [cobro] } })
    expect(h.map((x) => x.titulo)).toEqual(['Venta realizada', 'Cobro recibido · $ 7.191', 'Producto cambiado · El cliente pidió otro', 'A cobrar · $ 1.800', 'Bonificación · $ 1.000', 'Cobro recibido · $ 900'])
    expect(h[4].detalle).toBe('A cobrar $ 900 · Encargada jime · Lorena')
    expect(h[5]).toMatchObject({ cuando: min(20), detalle: 'Transferencia · Mercado Pago · 16/12 12:19 · N° de operación 194 · se conectó solo' })
  })
})

it('el cajón: la diferencia en efectivo suma el día que se cobra, la devuelta resta; ⛔ la transferencia ni lo que cobró Logística', () => {
  const dif = (p: string, x = {}) => ({ venta_pago_id: p, en: CAMBIO, venta: { numero: 1, detalle: { tn: { numero: 22999 } } }, detalle: {}, ...x })
  const r = diferenciasEnEfectivo({ diferencias: [dif('a'), dif('b'), dif('c'), dif('d', { detalle: { entrega: { id: 1 } } })],
    pagos: [{ id: 'a', monto: 1700, cuenta_cobro_id: 'ef' }, { id: 'b', monto: -500, cuenta_cobro_id: 'ef' }, { id: 'c', monto: 900, cuenta_cobro_id: 'tr' }, { id: 'd', monto: 800, cuenta_cobro_id: 'ef' }],
    cuentas: [{ id: 'ef', medio: 'efectivo' }, { id: 'tr', medio: 'transferencia' }] })
  expect(r.map((x) => x.monto)).toEqual([1700, -500])
  expect(r[0]).toMatchObject({ tn: '22999', cambio: true })
})
