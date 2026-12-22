/**
 * El canje de FUNDAS de BDI en la Caja (Bruno, 22-dic): tope justo, de menos, de más con y sin PIN, vidrio, dos cobros a la vez y ya
 * entregado por otro lado. El oráculo es lo que quedó en la base (`caja_venta`, `canjes`, `canje_items`) y lo que se mandó a registrar.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { REGLAS_INICIALES } from '@/lib/caja/core.core.js'
import { fundasNoVanALaCaja, loQueAutoriza, repartoDeFundas } from '@/lib/caja/canje-fundas.core.js'
import { clienteFalso, conPerfil, db, fallar, llamar, vaciar, type Fila } from './_base-falsa'

const registrarEnErp = vi.fn(async (..._a: unknown[]) => ({ ok: true, numero: 77 }))
const autorizarPinDeVenta = vi.fn(async (_s: unknown, persona: unknown, pin: unknown) => (pin === '1234' ? { autoriza: { usuario: String(persona), motivo: 'pin_encargada' } } : { status: 403, error: 'PIN incorrecto.' }))
vi.mock('../api/_caja-corte.js', () => ({ cortesDeCaja: async () => ({ bdi: '2026-11-14T16:12:00Z' }) }))
vi.mock('../api/_caja-motor.js', async (orig) => ({ ...(await orig<object>()), registrarEnErp, autorizarPinDeVenta, faltanEnElLibro: async () => [], conjuntosDeCaja: async () => ({ conjuntos: [] }), eventoActivo: async () => ({ activo: false }) }))
vi.mock('../api/_costos.js', () => ({ leerCostos: async () => ({ 1: 3000, 2: 900 }) }))
vi.mock('@supabase/supabase-js', () => ({ createClient: () => clienteFalso() }))

const TURNO = '11111111-2222-4333-8444-555555555555'
const id = (n: number) => `3f1c2b9e-6a4d-4c1e-9b7a-2d5e8f0a1b${String(n).padStart(2, '0')}`
const FUNDA = { product_id: 1, size_id: 10, precio: 15000 }
const VIDRIO = { product_id: 2, size_id: 20, precio: 8000 }
const PIN = { persona: 'encargada', pin: '1234' }
const EFECTIVO = 12921

const canje = (o: Fila = {}): Fila => ({ id: 108, store: 'bdi', persona_id: 5, estado: 'acuerdo', retiro_local: true, entregado_at: null, tope_tipo: 'unidades', tope_unidades: [{ cantidad: 4, descripcion: 'fundas' }], compra_estado: 'pendiente', envio_estado: 'pendiente', stock_estado: 'pendiente', aviso_estado: 'pendiente', gn_venta_number: null, gn_venta_id: null, historial: [], ...o })
const elCanje = () => db.canjes[0]
const ventas = () => db.caja_venta ?? []

async function cobrar(o: { n?: number; fundas?: number; vidrio?: number; total?: number; publicidad?: Fila; encargada?: Fila; pagos?: Fila[] }) {
  const { default: handler } = await import('../api/_caja.js')
  const items = [...(o.fundas ? [{ ...FUNDA, cantidad: o.fundas, nombre: 'CASE LUNA', talle: 'iPhone 15', sku: 'F-1' }] : []), ...(o.vidrio ? [{ ...VIDRIO, cantidad: o.vidrio, nombre: 'VIDRIO', sku: 'ATE-1' }] : [])]
  return llamar(handler, { method: 'POST', query: { store: 'bdi' }, body: { action: 'confirmar', id: id(o.n ?? 1), items, pagos: o.pagos ?? [], total: o.total ?? 0, pagaCon: null, publicidad: { canjeId: 108, ...o.publicidad }, ...(o.encargada ? { encargada: o.encargada } : {}) } })
}

beforeEach(() => {
  vaciar(); registrarEnErp.mockClear(); autorizarPinDeVenta.mockClear()
  process.env.SUPABASE_SERVICE_KEY = 'k'
  conPerfil({ name: 'cajera', admin: false, cuenta: null, acceso: { bdi: { caja: true } }, funcion: [] })
  db.caja_config = [{ store: 'bdi', reglas: REGLAS_INICIALES, politica_cambio: null }]
  db.caja_turno = [{ id: TURNO, store: 'bdi', deposito: 'local', fondo: 0, abierto_en: '2026-12-22T12:00:00Z', cerrado_en: null, abierto_por: 'cajera', abierto_por_usuario: 'cajera' }]
  db.inventario = [{ product_id: 1, size_id: 10, product_name: 'CASE LUNA', sku: 'F-1' }, { product_id: 2, size_id: 20, product_name: 'VIDRIO TEMPLADO', sku: 'ATE-1' }]
  db.canjes = [canje()]
  db.canje_personas = [{ id: 5, nombre: 'Persona', apellido: 'Prueba', instagram: 'prueba' }]
  db.canje_entregables = [{ id: 1, canje_id: 108, plazo_dias: 7 }]
  // Lo que eligió por el link, con id de Tienda Nube.
  db.canje_items = [{ id: 1, canje_id: 108, origen: 'persona', estado: 'propuesto', product_id: '359143001', size_id: '1', cantidad: 2 }]
})
afterEach(() => { vi.unstubAllGlobals() })

describe('el tope', () => {
  it('justo: 4 de 4 en $0, sin PIN; baja el stock por la venta y el canje queda entregado', async () => {
    const r = await cobrar({ fundas: 4 })
    expect(r.code, JSON.stringify(r.body)).toBe(200)
    expect(autorizarPinDeVenta).not.toHaveBeenCalled()
    expect(registrarEnErp).toHaveBeenCalledTimes(1)
    expect(ventas()[0]).toMatchObject({ store: 'bdi', destino: 'erp', total: 0, subtotal: 60000, a_mano: { venta: 0, publicidad: { canje_id: 108, fundas: 4, lleva: 4, de_mas: 0, a_favor: 60000, sobra: 0 } } })
    expect(elCanje()).toMatchObject({ estado: 'en_curso', gn_venta_number: '77', envio_via: 'presencial' })
    expect(elCanje().entregado_at).toBeTruthy()
    expect((elCanje().historial as Fila[]).at(-1)!.nota).toBe('retiró en el local 4 de 4 fundas — venta 77')
    expect(db.canje_entregables[0].vence_el).toBeTruthy()
  })

  it('🔴 lo elegido por el link (id de Tienda Nube) ⛔ se entrega: queda quitado y en el canje va lo escaneado, con su costo', async () => {
    await cobrar({ fundas: 3 })
    expect(db.canje_items[0]).toMatchObject({ product_id: '359143001', estado: 'quitado' })
    expect(db.canje_items.slice(1)).toEqual([expect.objectContaining({ product_id: '1', size_id: '10', cantidad: 3, extra: false, costo_unit: 3000, estado: 'confirmado' })])
  })

  it('de menos: 2 de 4, sin PIN, y ⛔ queda nada a favor', async () => {
    expect((await cobrar({ fundas: 2 })).code).toBe(200)
    expect(ventas()[0].a_mano).toMatchObject({ publicidad: { lleva: 2, sobra: 0 } })
  })

  it('🔴 de más sin PIN, sin motivo o con el PIN mal: ⛔ se vende y el canje sigue sin entregar', async () => {
    for (const x of [{}, { encargada: PIN }, { encargada: PIN, publicidad: { motivo: 'x' } }, { encargada: { ...PIN, pin: '0' }, publicidad: { motivo: 'La trajo una amiga' } }]) {
      const r = await cobrar({ fundas: 6, ...x })
      expect([400, 403]).toContain(r.code)
    }
    // Ni pagándolas.
    expect((await cobrar({ fundas: 6, total: 30000, pagos: [{ cuenta: EFECTIVO }] })).code).not.toBe(200)
    expect(ventas()).toHaveLength(0)
    expect(elCanje()).toMatchObject({ estado: 'acuerdo', entregado_at: null })
    expect(registrarEnErp).not.toHaveBeenCalled()
  })

  it('🔑 de más con PIN y motivo: $0, y queda quién autorizó y cuántas en la venta Y en el canje', async () => {
    const r = await cobrar({ fundas: 6, encargada: PIN, publicidad: { motivo: 'Trajo a una amiga' } })
    expect(r.code, JSON.stringify(r.body)).toBe(200)
    expect(ventas()[0]).toMatchObject({ total: 0, a_mano: { publicidad: { fundas: 4, lleva: 6, de_mas: 2, autoriza: 'encargada', motivo: 'Trajo a una amiga' }, nota: 'Publicidad · 6 de 4 fundas (2 de más) · Motivo: Trajo a una amiga · Autorizó: encargada' } })
    expect((elCanje().historial as Fila[]).at(-1)!.nota).toBe('retiró en el local 6 de 4 fundas, 2 de más · autorizó encargada: Trajo a una amiga — venta 77')
    expect(db.canje_items.slice(1).map((i) => [i.cantidad, i.extra])).toEqual([[4, false], [2, true]])
  })
})

describe('lo que no es funda', () => {
  it('se cobra, sin PIN, y ⛔ ocupa lugar', async () => {
    const { cobro, renglones } = await import('@/lib/caja/core.core.js')
    const total = cobro({ filas: renglones([{ ...FUNDA, cantidad: 4 }, { ...VIDRIO, cantidad: 1 }]), pagos: [{ cuenta: EFECTIVO }], reglas: REGLAS_INICIALES, descuentoVenta: { tipo: 'pesos', valor: 60000 } }).total
    const r = await cobrar({ fundas: 4, vidrio: 1, total, pagos: [{ cuenta: EFECTIVO }] })
    expect(r.code, JSON.stringify(r.body)).toBe(200)
    expect(total).toBeGreaterThan(0)
    expect(ventas()[0]).toMatchObject({ total, a_mano: { publicidad: { lleva: 4, a_favor: 60000 } } })
    // Lo pagado ⛔ es del canje.
    expect(db.canje_items.slice(1).map((i) => i.product_id)).toEqual(['1'])
  })

  it('bonificado: $0 con PIN y motivo; sin PIN ⛔', async () => {
    expect((await cobrar({ fundas: 4, vidrio: 1, publicidad: { bonificados: [1] } })).code).toBe(400)
    const r = await cobrar({ fundas: 4, vidrio: 1, publicidad: { bonificados: [1], motivo: 'Lo pidió en el local' }, encargada: PIN })
    expect(r.code, JSON.stringify(r.body)).toBe(200)
    expect(ventas()[0]).toMatchObject({ total: 0, a_mano: { publicidad: { de_mas: 0, bonificado: ['VIDRIO TEMPLADO'], autoriza: 'encargada' } } })
    expect(db.canje_items.slice(1).map((i) => [i.product_id, i.extra])).toEqual([['1', false], ['2', true]])
  })

  it('🔴 qué es funda lo dice el inventario: la pantalla ⛔ puede pasar un vidrio por funda', async () => {
    const { default: handler } = await import('../api/_caja.js')
    const r = await llamar(handler, { method: 'POST', query: { store: 'bdi' }, body: { action: 'confirmar', id: id(1), items: [{ ...VIDRIO, cantidad: 1, nombre: 'CASE', sku: 'F-9' }], pagos: [], total: 0, pagaCon: null, publicidad: { canjeId: 108 } } })
    expect(r.code).toBe(400)
    expect(String(r.body.error)).toMatch(/no hay ninguna/)
  })
})

describe('una sola entrega', () => {
  it('🔴 dos cobros a la vez del mismo canje: pasa UNO, y el otro ⛔ guarda ni registra nada', async () => {
    const rs = await Promise.all([cobrar({ n: 1, fundas: 4 }), cobrar({ n: 2, fundas: 4 })])
    expect(rs.map((r) => r.code).filter((c) => c === 200)).toHaveLength(1)
    expect(ventas()).toHaveLength(1)
    expect(registrarEnErp).toHaveBeenCalledTimes(1)
    expect(elCanje().historial).toHaveLength(1)
  })

  it('ya entregado, con envío, sin acordar, con una venta o de otra marca: ⛔', async () => {
    for (const o of [{ entregado_at: '2026-12-01T00:00:00Z' }, { retiro_local: false }, { estado: 'enviada' }, { gn_venta_number: '30714' }, { store: 'zattia' }, { tope_unidades: [] }]) {
      db.canjes = [canje(o)]
      expect((await cobrar({ fundas: 2 })).code, JSON.stringify(o)).toBe(400)
    }
    expect(ventas()).toHaveLength(0)
  })

  it('si la venta ⛔ se guarda, el canje vuelve a como estaba y se puede cobrar de nuevo', async () => {
    fallar['caja_venta.insert'] = { code: 'XX000', message: 'se cortó' }
    expect((await cobrar({ fundas: 4 })).code).toBeGreaterThanOrEqual(400)
    expect(elCanje()).toMatchObject({ estado: 'acuerdo', entregado_at: null, gn_venta_number: null, compra_estado: 'pendiente', stock_estado: 'pendiente' })
    expect((await cobrar({ n: 2, fundas: 4 })).code).toBe(200)
  })

  it('un corte después de tomar el canje: la MISMA venta lo retoma, otra ⛔', async () => {
    db.canjes = [canje({ estado: 'en_curso', entregado_at: '2026-12-22T15:00:00Z', gn_venta_number: `POS ${id(1)}` })]
    expect((await cobrar({ n: 2, fundas: 4 })).code).toBe(400)
    expect((await cobrar({ n: 1, fundas: 4 })).code).toBe(200)
    expect(elCanje().gn_venta_number).toBe('77')
  })
})

describe('el buscador de Publicidad', () => {
  it('trae los que retiran en el local y aceptaron, con sus fundas', async () => {
    db.canjes = [canje(), canje({ id: 2, retiro_local: false }), canje({ id: 3, estado: 'propuesta' }), canje({ id: 4, entregado_at: 'x' }), canje({ id: 5, store: 'zattia' })]
    const { default: handler } = await import('../api/_caja.js')
    const r = await llamar(handler, { method: 'GET', query: { store: 'bdi', action: 'canjes' } })
    expect(r.body.canjes).toEqual([expect.objectContaining({ id: 108, numero: 'CJ-0108', nombre: 'Persona Prueba', fundas: 4, bikinis: 0 })])
  })
})

describe('las reglas', () => {
  it('el reparto y lo que autoriza', () => {
    expect(repartoDeFundas(2, [{ sku: 'F-1', cantidad: 3, importe: 300 }, { sku: 'ATE-1', cantidad: 1, importe: 50 }])).toMatchObject({ lleva: 3, deMas: 1, aFavor: 300, otros: [1], pidePin: true })
    expect(() => loQueAutoriza({ bonificados: [5] }, 2)).toThrow()
    expect(loQueAutoriza({ motivo: ' ok ' }, 1).motivo).toBeNull()
    expect(fundasNoVanALaCaja(canje(), 'bdi')).toBeNull()
  })
})
