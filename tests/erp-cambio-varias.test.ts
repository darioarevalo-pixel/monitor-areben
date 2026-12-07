/**
 * Un cambio con productos de VARIAS ventas del ERP (Bruno 7-dic, «el punto intermedio»): cada producto se elige desde SU venta y
 * el cambio ⛔ se cuelga de ninguna. Lo que no se ve si falla: el cambio sale colgado de una sola venta (la otra se puede volver a
 * cambiar entera), el precio lo pone la pantalla, pide el PIN de «sin ticket», o junta dos marcas o una venta de prueba con una real.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { REGLAS_INICIALES } from '../lib/caja/core.core.js'
import { origenDelCambio } from '@/lib/erp/ticket-erp'
import { unirVentas, type VentaOriginal } from '@/components/caja/useCambio'

type Fila = Record<string, unknown>
/** Las líneas de las ventas del ERP, con su venta. */
let lineas: Array<Fila & { id: string; venta_id: string }> = []
let ventas: Record<string, Fila> = {}

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    from: () => {
      const q = { select: () => q, eq: () => q, in: () => q, limit: () => q, maybeSingle: async () => ({ data: null, error: null }), then: (ok: (r: { data: Fila[]; error: null }) => unknown) => Promise.resolve({ data: [], error: null }).then(ok) }
      return q
    },
  }),
}))

vi.mock('pg', () => ({
  default: {
    Client: class {
      async connect() {}
      async end() {}
      async query(sql: string, params: unknown[] = []) {
        const ids = (params[0] as string[]) || []
        const conVenta = (l: Fila & { venta_id: string }) => ({ ...l, ...ventas[l.venta_id] })
        if (/from venta_linea l join venta v [\s\S]* where l\.id = any/.test(sql)) return { rows: lineas.filter((l) => ids.includes(l.id)).map(conVenta) }
        if (/from venta_linea where venta_id = any/.test(sql)) return { rows: lineas.filter((l) => ids.includes(l.venta_id)) }
        if (/from venta_factura f join venta v/.test(sql)) return { rows: ids.filter((v) => ventas[v]?.facturada).map((v) => ({ numero: ventas[v].numero })) }
        return { rows: [] }
      }
    },
  },
}))

const registrarCambio = vi.fn()
vi.mock('../motor/venta/registrar.mjs', () => ({ registrarCambio: (...a: unknown[]) => registrarCambio(...a) }))
vi.mock('../api/_caja-reglas.js', () => ({ reglasGuardadas: async () => REGLAS_INICIALES, reglasDeHoy: async () => REGLAS_INICIALES, feriaDeCampanias: async () => ({}) }))
const autorizarConPin = vi.fn(async () => ({ autoriza: { usuario: 'Encargada', motivo: 'pin_encargada' } }))
vi.mock('../api/_erp-pin.js', async (orig) => ({ ...(await orig<Record<string, unknown>>()), autorizarConPin: () => autorizarConPin() }))

process.env.DATABASE_URL_ZATTIA = 'postgres://u:p@127.0.0.1:5432/z'
process.env.DATABASE_URL_BDI = 'postgres://u:p@127.0.0.1:5432/b'
process.env.ZATTIA_SUPABASE_URL = 'https://z.example'
process.env.ZATTIA_SUPABASE_SERVICE_KEY = 'k'
process.env.SUPABASE_URL = 'https://b.example'
process.env.SUPABASE_SERVICE_ROLE_KEY = 'k'
process.env.SUPABASE_SERVICE_KEY = 'k'
process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://b.example'

const { cambiarVentaPropia } = await import('../api/_erp.js')

const uuid = (n: number) => `0f8fad5b-d9cb-469f-a165-${String(n).padStart(12, '0')}`
const [VA, VB, VC, VP] = [uuid(901), uuid(902), uuid(903), uuid(904)]
const [LA, LB, LC, LP] = [uuid(11), uuid(12), uuid(13), uuid(14)]
let n = 0
const cambio = (devueltas: Array<{ lineaId: string; cantidad: number }>, items: Fila[] = [], extra: object = {}) =>
  cambiarVentaPropia({ marca: 'zattia', usuario: 'Cajera', body: { id: uuid(500 + ++n), varias: true, devueltas, items, pagos: [], ...extra } }) as Promise<{ status?: number; error?: string; ok?: boolean }>

beforeEach(() => {
  registrarCambio.mockReset()
  registrarCambio.mockResolvedValue({ ok: true, venta: { id: 'c1', numero: 1 }, a_favor: 0, saldo: null, nc_pendiente: false, ya_existia: false })
  autorizarConPin.mockClear()
  ventas = {
    [VA]: { marca: 'zattia', prueba: false, estado: 'confirmada', origen: 'caja', gn_sale_id: null, detalle: {} },
    [VB]: { marca: 'zattia', prueba: false, estado: 'confirmada', origen: 'caja', gn_sale_id: null, detalle: {} },
    [VC]: { marca: 'stunned', prueba: false, estado: 'confirmada', origen: 'caja', gn_sale_id: null, detalle: {} },
    [VP]: { marca: 'zattia', prueba: true, estado: 'confirmada', origen: 'caja', gn_sale_id: null, detalle: {} },
  }
  lineas = [
    { id: LA, venta_id: VA, product_id: 2, size_id: 10, cantidad: 1, importe: 12990 },
    { id: LB, venta_id: VB, product_id: 4, size_id: 10, cantidad: 2, importe: 20000 },
    { id: LC, venta_id: VC, product_id: 1, size_id: 10, cantidad: 1, importe: 10000 },
    { id: LP, venta_id: VP, product_id: 2, size_id: 10, cantidad: 1, importe: 12990 },
  ]
})

describe('el cambio con productos de varias ventas, en el servidor', () => {
  it('va al motor con la LÍNEA de cada venta, ⛔ colgado de una, ⛔ PIN, y la diferencia con lo PAGADO', async () => {
    // devuelve 12.990 (A) + 10.000 (1 de las 2 de B) y se lleva una de 22.990 ⇒ sin diferencia
    const r = await cambio([{ lineaId: LA, cantidad: 1 }, { lineaId: LB, cantidad: 1 }], [{ product_id: 9, size_id: 10, cantidad: 1, precio: 22990 }], { total: 0 })
    expect(r).toMatchObject({ ok: true })
    const e = registrarCambio.mock.calls[0][1]
    expect(e.venta_original_id).toBeUndefined()
    expect(e.devueltas).toEqual([{ linea_origen_id: LA, cantidad: 1 }, { linea_origen_id: LB, cantidad: 1 }])
    expect([e.marca, e.prueba, e.autoriza]).toEqual(['zattia', false, undefined])
    expect(autorizarConPin).not.toHaveBeenCalled()
  })

  it('⛔ dos marcas, ⛔ una venta de prueba, ⛔ una línea que no es de una venta', async () => {
    expect(await cambio([{ lineaId: LA, cantidad: 1 }, { lineaId: LC, cantidad: 1 }])).toMatchObject({ status: 400, error: expect.stringMatching(/una sola marca/) })
    expect(await cambio([{ lineaId: LA, cantidad: 1 }, { lineaId: LP, cantidad: 1 }])).toMatchObject({ status: 409, error: expect.stringMatching(/prueba se cambia sola/) })
    expect(await cambio([{ lineaId: uuid(77), cantidad: 1 }])).toMatchObject({ status: 400, error: expect.stringMatching(/no es de una venta/) })
    expect(registrarCambio).not.toHaveBeenCalled()
  })

  it('⛔ una venta con su propia factura (Bruno 7-dic: se cambia sola, con su NC)', async () => {
    ventas[VB] = { ...ventas[VB], facturada: true, numero: 32115 }
    expect(await cambio([{ lineaId: LA, cantidad: 1 }, { lineaId: LB, cantidad: 1 }])).toMatchObject({ status: 409, error: 'La venta #32115 tiene factura: se cambia sola.' })
    expect(registrarCambio).not.toHaveBeenCalled()
  })

  it('⛔ el precio de la pantalla: la devuelta viaja sin él', async () => {
    await cambio([{ lineaId: LA, cantidad: 1, precio: 1 } as never], [{ product_id: 9, size_id: 10, cantidad: 1, precio: 12990 }])
    expect(registrarCambio.mock.calls[0][1].devueltas[0]).toEqual({ linea_origen_id: LA, cantidad: 1 })
  })
})

const ventaErp = (ventaId: string, numero: number, marca = 'zattia', prueba = false, bikini = false): VentaOriginal => ({
  origen: { tipo: 'erp', ventaId, numero, cliente: null, prueba, gnSaleId: null, marca },
  vendidas: [{ clave: `l-${numero}`, productId: numero, sizeId: 10, sku: null, nombre: `P${numero}`, talle: 'S', cantidad: 1, precio: 1000, cambiado: 0, lineaId: `l-${numero}`, importe: 1000, bikini: bikini ? { indice: 0, nombre: 'Bikini' } : null }],
  conjuntos: bikini ? [{ variant_id: 1, nombre: 'Bikini', cantidad: 1, piezas: [] }] : [],
})

describe('unirVentas (la pantalla: «Agregar otra venta»)', () => {
  it('junta las líneas con el número de SU venta y corre el índice de las bikinis', () => {
    const u = unirVentas(ventaErp(VA, 32100, 'zattia', false, true), ventaErp(VB, 32115, 'zattia', false, true))
    expect(u.origen).toMatchObject({ tipo: 'varias', ventas: [{ numero: 32100 }, { numero: 32115 }] })
    expect(u.vendidas.map((l) => [l.clave, l.ventaNumero, l.bikini?.indice])).toEqual([['l-32100', 32100, 0], ['l-32115', 32115, 1]])
    expect(u.conjuntos).toHaveLength(2)
    // una tercera, y la misma otra vez (⛔ se duplica)
    const t = unirVentas(u, ventaErp(VC, 32200))
    expect(t.origen).toMatchObject({ tipo: 'varias', ventas: [{ numero: 32100 }, { numero: 32115 }, { numero: 32200 }] })
    expect(unirVentas(t, ventaErp(VB, 32115))).toBe(t)
  })

  it('⛔ otra marca, ⛔ prueba, ⛔ con Gestión Nube o sin venta', () => {
    expect(() => unirVentas(ventaErp(VA, 1), ventaErp(VC, 2, 'stunned'))).toThrow(/una sola marca/)
    expect(() => unirVentas(ventaErp(VA, 1), ventaErp(VP, 2, 'zattia', true))).toThrow(/prueba se cambia sola/)
    // la que tiene factura, sea la nueva o la que ya estaba
    const conFactura = (v: VentaOriginal): VentaOriginal => ({ ...v, origen: { ...(v.origen as Extract<VentaOriginal['origen'], { tipo: 'erp' }>), facturada: true } })
    expect(() => unirVentas(ventaErp(VA, 1), conFactura(ventaErp(VB, 2)))).toThrow('La venta #2 tiene factura: se cambia sola.')
    expect(() => unirVentas(conFactura(ventaErp(VA, 1)), ventaErp(VB, 2))).toThrow('La venta #1 tiene factura: se cambia sola.')
    expect(() => unirVentas({ origen: { tipo: 'suelto' }, vendidas: [] }, ventaErp(VA, 1))).toThrow(/otra venta o sin venta/)
    expect(() => unirVentas(ventaErp(VA, 1), { origen: { tipo: 'gn', id: '9', numero: 9, fecha: null, cliente: null, prueba: false }, vendidas: [] })).toThrow(/otra venta o sin venta/)
  })
})

describe('el ticket del cambio (reimprimir desde ERP)', () => {
  it('«Ventas #A · #B»', () => {
    expect(origenDelCambio({ ventas: [{ id: VA, numero: 32100 }, { id: VB, numero: 32115 }] }, null)).toBe('Ventas #32100 · #32115')
  })
})
