import { describe, expect, it } from 'vitest'
import { armarCobro, armarContraentrega, armarDevolucionParcial, armarEntregaSinCobrar, contarVistas, esDeCobros, filtrar, mediosOrdenados, rangoDeCobros, resumen, textoDelReintento } from '@/lib/erp/cobros.core.js'

const c = (o: Record<string, unknown>) => ({
  id: '1', origen: 'venta', fecha: '2026-10-20', en: '2026-10-20T13:00:00.000Z', clase: 'plata', monto: 1000, medio: 'efectivo',
  cuenta: { id: 'c', nombre: 'Efectivo local' }, cuenta_real: null, venta: { id: 'v', numero: 860, canal: null, origen: 'caja' },
  cliente: null, usuario: 'Lorena', comision: null, acredita_el: null, anulado: false, ref: null, linea: 'zattia', ...o,
})

describe('Areben Gestión › Cobros', () => {
  const filas = [
    c({ id: '1' }),
    c({ id: '2', monto: -200, venta: { id: 'v2', numero: 861, canal: null, origen: 'caja' } }),
    c({ id: '3', origen: 'pago_a_cuenta', venta: null, medio: 'transferencia', cliente: { id: 'k', nombre: 'Manuel Sosa' }, ref: 'pago-1' }),
    c({ id: '4', clase: 'a_cuenta', medio: 'cuenta', monto: 5000 }),
    c({ id: '5', anulado: true, linea: 'stunned' }),
    c({ id: '6', origen: 'devolucion', monto: -300 }),
  ].map(armarCobro)

  it('dice qué fue cada cobro en palabras', () => {
    expect(filas.map((f) => f.que)).toEqual([
      'Venta 860 · Caja', 'Vuelto · venta 861 · Caja', 'Pago', 'Venta 860 · Caja', 'Venta 860 · Caja', 'Devolución de la venta 860',
    ])
    expect(filas[3].medioTexto).toBe('A cuenta')
  })

  it('cada vista cuenta lo suyo (Bruno 10-dic): lo anulado ⛔ entra en «Cobros»; lo que quedó debiendo ⛔ es de Cobros', () => {
    expect(contarVistas(filas)).toEqual({ todos: 5, cobros: 2, devoluciones: 2, cc: 1, anulados: 1, contraentrega: 0, gift: 0, revisar: 0 })
    expect(filas.filter(esDeCobros).map((f) => f.id)).not.toContain('venta:4')
    expect(esDeCobros({ clase: 'saldo' })).toBe(false)
  })

  it('🎁 lo pagado con gift card va en su vista: ⛔ en «Todos» ni en el total (la plata entró al vender la tarjeta)', () => {
    const g = armarCobro(c({ id: '9', clase: 'gift', medio: 'gift', monto: 20000 }))
    expect(g.medioTexto).toBe('Gift card')
    expect(contarVistas([g])).toMatchObject({ todos: 0, cobros: 0, gift: 1 })
    expect(resumen({}, [g])).toMatchObject({ cobrado: 0, cobros: 0 })
  })

  it('el Origen es el de la venta, y «Pago» si es lo que un cliente paga a su cuenta corriente', () => {
    expect(filas.map((f) => f.origenTexto)).toEqual(['Caja', 'Caja', 'Pago', 'Caja', 'Caja', 'Caja'])
    expect(filtrar(filas, { vista: 'cc' }).map((f) => f.id)).toEqual(['pago_a_cuenta:3'])
  })

  it('lo confirmado en Pagos (transferencia mayorista sin cuenta real) se lee «Cuentas de terceros»; el resto, su cuenta (Darío 29-dic)', () => {
    const tm = { id: 'tm', nombre: 'Transferencia Mayorista' }
    const pago = (o: Record<string, unknown>) => armarCobro(c({ origen: 'pago_a_cuenta', venta: null, medio: 'transferencia', cuenta: tm, linea: 'bdi', ...o }))
    const t = pago({})
    expect(t.cuenta).toBe('Cuentas de terceros')
    expect(filtrar([t], { q: 'terceros' })).toHaveLength(1)
    expect(filtrar([t], { q: 'transferencia mayorista' })).toHaveLength(1)
    expect(pago({ cuenta_real: { id: 'r', nombre: 'Caja de Ahorro' } }).cuenta).toBe('Transferencia Mayorista')
    expect(pago({ cuenta: { id: 'q', nombre: 'Cheque' }, medio: 'cheque' }).cuenta).toBe('Cheque')
    expect(pago({ origen: 'venta' }).cuenta).toBe('Transferencia Mayorista')
  })

  it('busca por cliente, número y medio; filtra por línea y medio', () => {
    expect(filtrar(filas, { q: 'sosa' }).map((f) => f.id)).toEqual(['pago_a_cuenta:3'])
    expect(filtrar(filas, { q: '#861' }).map((f) => f.id)).toEqual(['venta:2'])
    expect(filtrar(filas, { linea: 'stunned' })).toHaveLength(1)
    expect(filtrar(filas, { medio: 'transferencia' })).toHaveLength(1)
  })

  it('el cobrado sale de los totales del MOTOR por línea; a cuenta se cuenta aparte', () => {
    const totales = {
      zattia: { plata: 1500, entro: 2000, salio: 500, por_medio: { efectivo: 500, transferencia: 1000 } },
      stunned: { plata: 0, entro: 0, salio: 0, por_medio: {} },
    }
    const r = resumen(totales, filas)
    expect(r).toMatchObject({ cobrado: 1500, entro: 2000, salio: 500, debe: 5000 })
    expect(resumen(totales, filas, 'stunned').cobrado).toBe(0)
    expect(mediosOrdenados(r.porMedio).map((m) => m.nombre)).toEqual(['Transferencia', 'Efectivo'])
  })

  it('la contraentrega abierta ⛔ es un cobro: sólo en su vista, fuera del cobrado, con lo que está en la calle', () => {
    const abiertas = [
      { venta_id: 'v9', numero: 870, canal: 'local', origen: 'manual', en: '2026-10-18T15:00:00.000Z', monto: 25000, cliente: { id: 'k', nombre: 'Ana Paz' }, linea: 'zattia' },
      { venta_id: 'v8', numero: 865, canal: 'local', origen: 'manual', en: '2026-10-15T15:00:00.000Z', monto: 5000.5, cliente: null, linea: 'stunned' },
    ].map(armarContraentrega)
    const todas = [...filas, ...abiertas]
    expect(abiertas[0]).toMatchObject({ id: 'contraentrega:v9', que: 'Venta 870 · Manual', medioTexto: 'Contraentrega', clase: 'entrega' })
    expect(contarVistas(todas)).toMatchObject({ todos: 5, cobros: 2, contraentrega: 2 })
    expect(filtrar(todas, { vista: 'contraentrega', q: 'paz' }).map((f) => f.id)).toEqual(['contraentrega:v9'])
    const totales = { zattia: { plata: 1500, entro: 2000, salio: 500, por_medio: {} } }
    expect(resumen(totales, todas)).toMatchObject({ cobrado: 1500, cobros: 4, calle: 30000.5, enLaCalle: 2, calleDesde: '2026-10-15T15:00:00.000Z' })
    expect(resumen(totales, todas, 'zattia')).toMatchObject({ calle: 25000, enLaCalle: 1 })
  })

  it('el mes pasado y hoy, en días argentinos', () => {
    expect(rangoDeCobros('anterior', '2026-10-20')).toEqual({ desde: '2026-09-01', hasta: '2026-09-30' })
    expect(rangoDeCobros('hoy', '2026-10-20')).toEqual({ desde: '2026-10-20', hasta: '2026-10-20' })
  })

  it('la entrega sin cobrar ⛔ es un cobro: sólo en su vista, fuera de «Todos» y del cobrado, con su motivo', () => {
    const e = (o: Record<string, unknown>) => ({ id: 'ent-1', linea: 'bdi', numero: '4512', forma_pago: 'transferencia', monto: null, entrego: 'Ger', entregada_en: '2026-10-25T15:00:00.000Z', avisos: [], motivo: 'sin_cuenta', intento_en: '2026-10-26T09:00:00.000Z', intentos: '2', ...o })
    const sin = [e({}), e({ id: 'ent-2', numero: '4513', forma_pago: 'efectivo', monto: 12500.5, motivo: null, entregada_en: '2026-10-24T10:00:00.000Z' })].map(armarEntregaSinCobrar)
    expect(sin[0]).toMatchObject({ id: 'sin_cobrar:ent-1', que: 'Pedido 4512 · entregó Ger', medioTexto: 'Transferencia', clase: 'sin_cobrar', montoDicho: false, motivo: 'sin_cuenta', intentos: 2 })
    expect(sin[1]).toMatchObject({ montoDicho: true, monto: 12500.5, medioTexto: 'Efectivo', motivo: 'Sin motivo.' })
    const todas = [...filas, ...sin]
    expect(contarVistas(todas)).toMatchObject({ todos: 5, revisar: 2 })
    expect(filtrar(todas, { vista: 'revisar', q: '4513' }).map((f) => f.id)).toEqual(['sin_cobrar:ent-2'])
    expect(filtrar(todas, { vista: 'revisar', linea: 'zattia' })).toEqual([])
    expect(resumen({}, todas)).toMatchObject({ cobros: 4, sinCobrar: 2, sinCobrarDesde: '2026-10-24T10:00:00.000Z', enLaCalle: 0 })
  })
})

describe('textoDelReintento', () => {
  it('dice cuántas se cobraron y por qué siguen las otras', () => {
    expect(textoDelReintento({ revisadas: 0, registradas: 0, siguen: [] })).toBe('Sin entregas para reintentar.')
    expect(textoDelReintento({ revisadas: 2, registradas: 2, siguen: [] })).toBe('Cobradas: 2.')
    expect(textoDelReintento({ revisadas: 3, registradas: 1, siguen: [{ motivo: 'sin_venta' }, { motivo: null }] }))
      .toBe('Cobradas: 1. Sin cobrar: 2 (Esa venta ya existe · Sin motivo).')
    expect(textoDelReintento({ revisadas: 1, registradas: 0, siguen: [{ motivo: 'x' }] })).toBe('Cobradas: 0. Sin cobrar: 1 (x).')
  })

  it('🔑 devolución parcial de TN (Bruno 12-dic): en «Para revisar», ⛔ en Todos ni en el resumen', () => {
    const d = armarDevolucionParcial({ venta_id: '91', venta_numero: 33991, linea: 'bdi', total: 48965, ocurrida_en: '2026-11-25T17:33:22.000Z',
      pedido: '22684', actualizada_en: '2026-12-05T20:36:24.000Z', gateway: 'Mercado Pago', medio: null, cliente_id: null, cliente: null, unidades: 5 })
    expect([d.clase, d.cuenta, d.monto, d.medioTexto, d.ventaNumero, d.pedidoNumero, d.unidades]).toEqual(['devolucion_parcial', 'Devolución parcial en Tienda Nube', 48965, 'Mercado Pago', 33991, '22684', 5])
    const c = contarVistas([d])
    expect([c.revisar, c.todos, c.cobros]).toEqual([1, 0, 0])
    expect(filtrar([d], { vista: 'revisar', q: '33991' })).toHaveLength(1)
    const r = resumen({}, [d])
    expect([r.cobros, r.sinCobrar]).toEqual([0, 0])
  })
})
