// El cierre que se ajusta al corregir una venta de una caja cerrada (Bruno 24-dic). Casos reales: #33423 (caja 129 de Zattia).
import { describe, expect, it, vi } from 'vitest'
import { REGLAS_INICIALES } from '@/lib/caja/core.core.js'
import { conCobrosVigentes, resumenTurno, ventasSinAjustar } from '@/lib/caja/cierre.core.js'
import { avisoSinAjustar } from '@/lib/erp/ajuste-cierre.core.js'
import { cancelarConCaja, conAjusteDeCaja } from '@/api/_erp-ajuste-cierre.js'

const EF = REGLAS_INICIALES.medios.efectivo.normal, TR = REGLAS_INICIALES.medios.transferencia.opciones[0]
const venta = (x = {}) => ({ id: 'v1', estado: 'en_erp', total: 10200, renglones: [], creada_en: '2026-12-21T21:51:00Z', pagos: [{ cuenta: EF, monto: 10200 }], ...x })
const cierre = (ventas: unknown[]) => resumenTurno({ turno: { fondo: 57600 }, ventas, movs: [], reglas: REGLAS_INICIALES, nombres: {}, cobrosGN: [], cobrosERP: [], anuladasGN: [] } as never)
const cambio = (ahora = {}, antes = {}) => ({ ventaCaja: 'v1', antes: { gn: EF, medio: 'efectivo', monto: 10200, ...antes }, ahora: { gn: TR, medio: 'transferencia', nombre: 'Transferencia', monto: 10200, ...ahora } })

describe('conCobrosVigentes', () => {
  it('🔴 Efectivo → Transferencia: sale del esperado y pasa a Transferencia; el total ⛔ cambia', () => {
    const antes = cierre([venta()]), r = conCobrosVigentes({ ventas: [venta()], cambios: [cambio()], reglas: REGLAS_INICIALES }), d = cierre(r.ventas)
    expect([antes.efectivo.esperado, d.efectivo.esperado]).toEqual([67800, 57600])
    expect(d.total).toBe(antes.total)
    expect(d.porForma.map((f: { nombre: string }) => f.nombre)).toEqual(['Transferencia'])
  })
  it('el monto corregido; en $ 0 el cobro desaparece', () => {
    const con = (monto: number) => cierre(conCobrosVigentes({ ventas: [venta()], cambios: [cambio({ gn: EF, medio: 'efectivo', nombre: 'Efectivo', monto })], reglas: REGLAS_INICIALES }).ventas).efectivo.esperado
    expect(con(9200)).toBe(66800)
    expect(con(0)).toBe(57600)
  })
  it('a una forma que la Caja ⛔ tiene: con su nombre', () => {
    const r = cierre(conCobrosVigentes({ ventas: [venta()], cambios: [cambio({ gn: null, medio: 'otro', nombre: 'Pago Nube' })], reglas: REGLAS_INICIALES }).ventas)
    expect(r.porForma.map((f: { nombre: string }) => f.nombre)).toEqual(['Pago Nube'])
  })
  it('dos cobros: cambia sólo el suyo', () => {
    const v = venta({ pagos: [{ cuenta: EF, monto: 5000 }, { cuenta: EF, monto: 10200 }] })
    expect(cierre(conCobrosVigentes({ ventas: [v], cambios: [cambio()], reglas: REGLAS_INICIALES }).ventas).efectivo.cobrado).toBe(5000)
  })
  it('🔴 si ⛔ encuentra el cobro, la venta queda igual y lo dice', () => {
    const r = conCobrosVigentes({ ventas: [venta()], cambios: [cambio({}, { monto: 999 })], reglas: REGLAS_INICIALES })
    expect(r.sin).toEqual(['v1'])
    expect(r.ventas[0].pagos).toEqual(venta().pagos)
  })
})

describe('la cancelada con la caja cerrada', () => {
  it('deja de sumar; con `en_caja` (salió de la de hoy, o saldo a favor) sigue sumando', () => {
    expect(cierre([venta({ anulada: { en: 'x' } })]).efectivo.esperado).toBe(57600)
    expect(cierre([venta({ anulada: { en: 'x', en_caja: true } })]).efectivo.esperado).toBe(67800)
  })
})

describe('ventasSinAjustar', () => {
  const T = { id: 't', cerrado_en: '2026-12-21T22:01:00Z', resumen: {} as Record<string, unknown> }
  const cobro = (x = {}) => ({ turno: 't', venta: 33423, deCaja: true, medio: 'transferencia', monto: 10200, anulada: null, correcciones: [{ en: '2026-12-22T12:00:00Z', medio_antes: 'efectivo', monto_antes: null }], ...x })
  const sin = (c: object, t = T) => ventasSinAjustar({ turnos: [t], cobros: [c] } as never).get('t')
  const HOY = { ...T, resumen: { vigentes: true } }
  const recalculada = (x = {}) => ({ ...T, resumen: { recalculos: [{ en: '2026-12-23T12:00:00Z' }], ...x } })
  it('corregida después de cerrar', () => expect(sin(cobro())).toEqual([33423]))
  it('🔴 un recálculo VIEJO ⛔ la vio; uno de los de ahora sí', () => {
    expect(sin(cobro(), recalculada())).toEqual([33423])
    expect(sin(cobro(), recalculada({ vigentes: true }))).toBeUndefined()
    expect(sin(cobro({ deCaja: false }), recalculada())).toBeUndefined()
  })
  it('🔴 corregida con la caja ABIERTA: el cierre de antes del 24-dic ⛔ la vio; el de ahora sí', () => {
    const c = cobro({ correcciones: [{ en: '2026-12-21T21:59:00Z', medio_antes: 'efectivo', monto_antes: null }] })
    expect(sin(c)).toEqual([33423])
    expect(sin(c, HOY)).toBeUndefined()
  })
  it('⛔ si volvió a como estaba o si ⛔ mueve efectivo', () => {
    expect(sin(cobro({ medio: 'efectivo', correcciones: [{ en: '2026-12-22T12:00:00Z', medio_antes: 'efectivo', monto_antes: null }, { en: '2026-12-22T13:00:00Z', medio_antes: 'transferencia', monto_antes: null }] }))).toBeUndefined()
    expect(sin(cobro({ correcciones: [{ en: '2026-12-22T12:00:00Z', medio_antes: 'debito', monto_antes: null }] }))).toBeUndefined()
  })
  it('el monto corregido y la anulada después de cerrar', () => {
    expect(sin(cobro({ medio: 'efectivo', monto: 9200, correcciones: [{ en: '2026-12-22T12:00:00Z', medio_antes: 'efectivo', monto_antes: 10200 }] }))).toEqual([33423])
    expect(sin(cobro({ medio: 'efectivo', correcciones: [], anulada: '2026-12-22T12:00:00Z' }))).toEqual([33423])
    expect(sin(cobro({ medio: 'efectivo', correcciones: [], anulada: '2026-12-21T21:58:00Z' }))).toBeUndefined()
  })
})

const V = '11111111-1111-4111-8111-111111111111', perfil = { name: 'Camila', email: 'c@x' }
const caja = (x = {}) => ({ turno: { id: 't129', cerrado_en: '2026-12-21T22:01:00Z' }, efectivo: 10200, principal: true, deCaja: true, numero: 33423, ...x })
function lectura({ aportes = [caja()] as unknown[], hoy = { id: 't134' } as unknown, error = null as unknown } = {}) {
  const insert = vi.fn(async () => ({ error }))
  return { insert, l: { sb: { from: () => ({ insert }) }, aportesDeVenta: vi.fn(async () => aportes), turnoDe: vi.fn(async () => hoy), ajustarPorVenta: vi.fn(async () => [{ codigo: 'Z-0129', ajustada: true }]) } }
}
const cancelar = (body: object, x: ReturnType<typeof lectura>, hecho = vi.fn(async () => ({ ok: true }))) =>
  cancelarConCaja({ marca: 'zattia', body: { ventaId: V, ...body }, perfil }, hecho, { lectura: x.l }).then((r: unknown) => ({ r, hecho }))

describe('cancelarConCaja', () => {
  it('sin contestar ⇒ 400 y ⛔ cancela', async () => {
    const { r, hecho } = await cancelar({ devolucion: { forma: 'plata' } }, lectura())
    expect(r).toMatchObject({ status: 400 }); expect(hecho).not.toHaveBeenCalled()
  })
  it('SÍ salió de la de hoy: la cerrada ⛔ cambia y se carga la salida en la abierta', async () => {
    const x = lectura(), { r, hecho } = await cancelar({ devolucion: { forma: 'plata' }, cajaDeHoy: true }, x)
    expect(hecho).toHaveBeenCalledWith(true)
    expect(x.insert).toHaveBeenCalledWith({ turno_id: 't134', tipo: 'salida', monto: 10200, motivo: 'Venta #33423 cancelada', usuario: 'Camila', usuario_cuenta: 'c@x' })
    expect(x.l.ajustarPorVenta).not.toHaveBeenCalled(); expect(r).toMatchObject({ salida: 10200 })
  })
  it('SÍ, sin caja abierta ⇒ 409 y ⛔ cancela; si la salida ⛔ se carga, lo dice', async () => {
    const a = await cancelar({ devolucion: { forma: 'plata' }, cajaDeHoy: true }, lectura({ hoy: null }))
    expect(a.r).toMatchObject({ status: 409 }); expect(a.hecho).not.toHaveBeenCalled()
    expect((await cancelar({ devolucion: { forma: 'plata' }, cajaDeHoy: true }, lectura({ error: { message: 'x' } }))).r).toMatchObject({ ok: true, salidaSinCargar: 10200 })
  })
  it('NO ⇒ se ajusta la cerrada; saldo a favor ⇒ ⛔ cambia nada', async () => {
    const x = lectura(), { r, hecho } = await cancelar({ devolucion: { forma: 'plata' }, cajaDeHoy: false }, x)
    expect(hecho).toHaveBeenCalledWith(false); expect(r).toMatchObject({ cajas: [{ codigo: 'Z-0129', ajustada: true }] }); expect(x.insert).not.toHaveBeenCalled()
    const y = lectura(), s = await cancelar({ devolucion: { forma: 'saldo' } }, y)
    expect(s.hecho).toHaveBeenCalledWith(true); expect(y.l.ajustarPorVenta).not.toHaveBeenCalled()
  })
  it('caja abierta, sin efectivo o pedido web ⇒ como siempre, sin preguntar', async () => {
    for (const a of [caja({ turno: { id: 't', cerrado_en: null } }), caja({ efectivo: 0 }), caja({ deCaja: false })]) {
      const x = lectura({ aportes: [a] }), { r, hecho } = await cancelar({ devolucion: { forma: 'plata' } }, x)
      expect(r).toEqual({ ok: true }); expect(hecho).toHaveBeenCalledWith(false); expect(x.l.ajustarPorVenta).not.toHaveBeenCalled()
    }
  })
})

describe('conAjusteDeCaja', () => {
  const con = (x: ReturnType<typeof lectura>, r: unknown) => conAjusteDeCaja({ marca: 'zattia', ventaId: V, perfil }, async () => r, { lectura: x.l })
  it('ajusta después de corregir; si la corrección ⛔ se hizo, ⛔ ajusta', async () => {
    const x = lectura()
    expect(await con(x, { ok: true })).toEqual({ ok: true, cajas: [{ codigo: 'Z-0129', ajustada: true }] })
    const y = lectura()
    expect(await con(y, { status: 409, error: 'no' })).toEqual({ status: 409, error: 'no' }); expect(y.l.ajustarPorVenta).not.toHaveBeenCalled()
  })
  it('🔑 si ⛔ se puede leer la caja, la corrección se hace igual', async () => {
    const x = lectura(); x.l.aportesDeVenta.mockRejectedValue(new Error('caída'))
    expect(await con(x, { ok: true })).toEqual({ ok: true })
  })
  it('el aviso', () => expect(avisoSinAjustar([{ codigo: 'Z-0129', ajustada: false }, { codigo: 'Z-0130', ajustada: true }])).toBe(' Caja Z-0129 sin ajustar.'))
})
