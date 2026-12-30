// `api/_erp-cambio-tn.js` (Bruno 13-dic): Tienda Nube primero (si ⛔ acepta, ⛔ se escribe nada), la venta con el MISMO total que la
// ventana, el ajuste con «Sin stock» y la «Alerta de stock» si queda en CUALQUIER ubicación. Motor, base y Tienda Nube simulados.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  corregir: vi.fn(), ajuste: vi.fn(), incidencia: vi.fn(), enDeposito: vi.fn(), tareas: vi.fn(async (..._a: unknown[]) => {}),
  alertas: [] as Record<string, unknown>[],
}))
vi.mock('../motor/depositos.mjs', () => ({
  indiceDeVariantes: () => ({ piezasTN: () => null, porVarianteTN: (v: string) => ({ '101': { product_id: 1, size_id: 11 }, '202': { product_id: 2, size_id: 22 } } as Record<string, unknown>)[String(v)] ?? null, porBarcode: () => null, porSku: () => null }),
}))
vi.mock('../motor/venta/correccion.mjs', () => ({ corregirProductos: (...a: unknown[]) => h.corregir(...a) }))
vi.mock('../motor/stock/sin-stock.mjs', () => ({ descontarSinStock: (...a: unknown[]) => h.ajuste(...a) }))
vi.mock('../api/_erp-stock.js', () => ({ listaDeStock: async () => ({ filas: [], depositos: ['deposito_minorista', 'local'] }) }))
vi.mock('../api/_alertas.js', () => ({ tareasDeAgenda: (...a: unknown[]) => h.tareas(...a) }))
vi.mock('../api/_erp-no-encontrado.js', () => ({ incidenciaParaStock: (...a: unknown[]) => h.incidencia(...a), ajustarNoEncontrado: (...a: unknown[]) => h.enDeposito(...a) }))
vi.mock('../api/_recepciones-base.js', () => ({ cfgDeMarca: () => ({ url: 'x', key: 'y' }) }))

import { aplicarCambioTN } from '../api/_erp-cambio-tn.js'

// BDI #22861 (la prueba del 12-dic): 2 STAR CASE a $ 7.990, progresivo 15%, 10% transferencia.
const PEDIDO = {
  tn_id: 1907, numero: 22861, status: 'open', pago: 'paid', estado_envio: 'unpacked', editable: true, retira: true,
  subtotal: 15980, envio: 0, total: 12224.7, promo: 2397, medio: { monto: 1358.3, nombre: 'Transferencia', pct: 10 },
  cupon: { monto: 0, codigo: null, tipo: null, valor: null },
  productos: [{ linea_id: 555, product_id: 9, variant_id: 101, sku: 'A', nombre: 'STAR CASE', cantidad: 2, precio: 7990 }],
}
let editado: Record<string, unknown> | null
let pago = 'paid'
let sacadas: Record<string, unknown> | null = null
let releido = 0
const fetchFn = vi.fn(async (_url: string, init: { body: string }) => {
  const b = JSON.parse(init.body)
  if (b.accion === 'releer') { releido++; return new Response(JSON.stringify({ ok: true })) }
  if (b.accion === 'cotizar' && b.tn_id) return new Response(JSON.stringify({ ok: true, pedido: { ...PEDIDO, pago }, progresivo: { monto: 2397, texto: '15% OFF' } }))
  if (b.accion === 'cotizar') return new Response(JSON.stringify({ ok: true, progresivo: { monto: b.lineas.length > 1 ? 2697 : 0, texto: null }, precios: { 202: 9990 } }))
  editado = b
  return new Response(JSON.stringify({ ok: true, pedido: { numero: 22861, total: b.total }, cupon: 100 }))
})
const pg = {
  query: vi.fn(async (sql: string) => {
    if (sql.includes('to_regclass')) return { rows: [{ hay: false }] }
    if (sql.includes('tn_lineas')) return { rows: [sacadas ?? { lineas: null, total: null }] }
    if (sql.includes("detalle->'regla'")) return { rows: sacadas ? [{ regla: { base: 7990, medio_pct: 10, medio_nombre: 'Transferencia', cupon_cliente: null } }] : [] }
    if (sql.includes('from venta_correccion')) return { rows: [] }
    if (sql.includes('from tn_variante')) return { rows: [{ variant_id: '101', sku: 'A', barcode: null }, { variant_id: '202', sku: 'B', barcode: null }] }
    if (sql.includes('from venta_linea')) return { rows: [{ id: 'L1', product_id: '1', size_id: '11', cantidad: 2, quedan: 2 }] }
    if (sql.includes('from stock_movimiento')) return { rows: [{ deposito: 'deposito_minorista', n: 0 }, { deposito: 'local', n: 3 }] }
    if (sql.includes('from variante where')) return { rows: [{ sku: 'A' }] }
    return { rows: [] }
  }),
}
const supabase = () => ({
  from: () => ({
    select: () => ({ eq: (_c: string, v: string) => ({ maybeSingle: async () => ({ data: h.alertas.find((a) => a.clave === v) ?? null }) }) }),
    upsert: async (fila: Record<string, unknown>) => { h.alertas.push(fila); return { error: null } },
  }),
})
const deps = { conMotor: async (_m: string, _q: string, fn: (p: typeof pg) => unknown) => fn(pg), fetchFn, env: { ERP_LLAVE_MONITOR: 'k' }, supabase }
const base = { marca: 'bdi', tienda: 'bdi', tn_id: 1907, venta_id: '11111111-1111-1111-1111-111111111111', ref: 'cambio-1907-abc', notificar: false }

beforeEach(() => {
  editado = null
  pago = 'paid'; sacadas = null; releido = 0
  h.alertas = []
  h.corregir.mockReset().mockResolvedValue({ ok: true, correccion: { numero: 7, total_despues: 0, diferencia: 0 }, ajuste: { numero: 3 } })
  h.ajuste.mockReset().mockResolvedValue({ ok: true, ajuste: { numero: 4 } })
  h.tareas.mockClear()
  h.incidencia.mockReset()
  h.enDeposito.mockReset().mockResolvedValue({ numero: 90, deposito: 'deposito' })
})

describe('aplicarCambioTN', () => {
  it('Eliminar una con «Sin stock»: TN con el total de Areben Gestión, la venta, y la Alerta de stock (queda 3 en el Local)', async () => {
    const r = await aplicarCambioTN({ body: { ...base, motivo: 'Sin stock', cambiar: [{ linea_id: 555, cantidad: 1 }], agregar: [] }, usuario: 'Lorena' }, deps)
    expect(r.status).toBe(200)
    expect(editado).toMatchObject({ tn_id: 1907, total: 7191, cambiar: [{ linea_id: 555, cantidad: 1 }] })
    expect(h.corregir.mock.calls.map((x) => x[2])).toEqual([{ seco: true }, { seco: false }])
    const [, e] = h.corregir.mock.calls[1]
    expect(e).toMatchObject({ venta_id: base.venta_id, ref: base.ref, sacar: [{ linea_id: 'L1', cantidad: 1 }], agregar: [], tn: { total: 7191, sin_stock: true, pedido: 22861 } })
    expect(h.alertas).toHaveLength(1)
    expect(h.alertas[0]).toMatchObject({ clave: 'alerta-stock:bdi:1:11', tipo: 'alerta-stock', linea: 'bdi', estado: 'abierta' })
    expect(h.tareas).toHaveBeenCalledOnce()
  })

  it('Cambiar por una más cara sin forma de pago ⇒ 400 y ⛔ toca Tienda Nube', async () => {
    const r = await aplicarCambioTN({ body: { ...base, motivo: 'El cliente pidió otro', cambiar: [{ linea_id: 555, cantidad: 1 }], agregar: [{ product_id: 8, variant_id: 202, cantidad: 1 }] }, usuario: 'x' }, deps)
    expect(r.status).toBe(400)
    expect(editado).toBeNull()
    expect(h.corregir).not.toHaveBeenCalled()
  })

  // «Producto no encontrado» (Bruno 29-dic): lo que faltó en la preparación se ajusta en el Depósito, ⛔ en el Local.
  const sinStock = { ...base, motivo: 'Sin stock', cambiar: [{ linea_id: 555, cantidad: 1 }], agregar: [] }
  const abierta = { estado: 'abierta', productos: [{ product_id: 1, size_id: 11, estado: 'falta' }] }
  it('viene de un «no encontrado»: la venta cambia sin su ajuste, va el del Depósito y ⛔ alerta de stock', async () => {
    h.incidencia.mockResolvedValue(abierta)
    const r = await aplicarCambioTN({ body: { ...sinStock, no_encontrado: true }, usuario: 'Lorena' }, deps)
    expect(r.status).toBe(200)
    expect((h.corregir.mock.calls.at(-1)![1] as { motivo: string; tn: { sin_stock: boolean } })).toMatchObject({ motivo: 'Sin stock', tn: { sin_stock: false } })
    expect(h.alertas).toHaveLength(0)
    expect(h.enDeposito).toHaveBeenCalledWith(expect.objectContaining({ linea: 'bdi', incidencia: abierta, salen: [expect.objectContaining({ product_id: 1, size_id: 11, cantidad: 1 })] }), deps)
    expect(r).toMatchObject({ ajuste: { numero: 90 }, aviso: null })
    h.corregir.mockResolvedValue({ ok: true, correccion: { numero: 7 }, ajuste: null }) // sin `sin_stock`, el motor ⛔ ajusta
    h.enDeposito.mockResolvedValue({ error: 'No se pudo hacer el ajuste.' })
    expect(await aplicarCambioTN({ body: { ...sinStock, no_encontrado: true }, usuario: 'Lorena' }, deps)).toMatchObject({ status: 200, ajuste: null, aviso: 'El ajuste de stock no se hizo: No se pudo hacer el ajuste.' })
  })
  it('la ficha dice «no encontrado» pero ese producto ⛔ faltó: se ajusta como siempre', async () => {
    h.incidencia.mockResolvedValue({ ...abierta, productos: [{ product_id: 9, size_id: 9, estado: 'falta' }] })
    await aplicarCambioTN({ body: { ...sinStock, no_encontrado: true }, usuario: 'x' }, deps)
    expect((h.corregir.mock.calls.at(-1)![1] as { tn: { sin_stock: boolean } }).tn.sin_stock).toBe(true)
  })
  it('si ⛔ se puede confirmar, ⛔ se toca Tienda Nube ni la venta', async () => {
    h.incidencia.mockRejectedValue(new Error('caída'))
    const r = await aplicarCambioTN({ body: { ...sinStock, no_encontrado: true }, usuario: 'x' }, deps)
    expect(r.status).toBe(503)
    expect(editado).toBe(null)
    expect(h.corregir).not.toHaveBeenCalled()
  })
  it('sin el aviso de la ficha ⛔ se pregunta nada: el cambio de siempre', async () => {
    await aplicarCambioTN({ body: sinStock, usuario: 'x' }, deps)
    expect(h.incidencia).not.toHaveBeenCalled()
    expect((h.corregir.mock.calls.at(-1)![1] as { tn: { sin_stock: boolean } }).tn.sin_stock).toBe(true)
  })

  it('con Transferencia: el total sube sólo la diferencia menos su 10%; sin «Sin stock» ⛔ hay alerta', async () => {
    const r = await aplicarCambioTN({ body: { ...base, motivo: 'El cliente pidió otro', forma: 'Transferencia', cambiar: [{ linea_id: 555, cantidad: 1 }], agregar: [{ product_id: 8, variant_id: 202, cantidad: 1 }] }, usuario: 'x' }, deps)
    expect(r.status).toBe(200)
    expect(editado).toMatchObject({ total: 13754.7 })
    expect(h.corregir.mock.calls[0][1]).toMatchObject({ agregar: [{ product_id: 2, size_id: 22, cantidad: 1, precio: 9990 }], tn: { forma: 'Transferencia', porcentaje: 10, descuento_forma: 170 } })
    expect(h.alertas).toHaveLength(0)
  })

  it('Tienda Nube rechaza ⇒ ⛔ se escribe la venta', async () => {
    fetchFn.mockImplementationOnce(async () => new Response(JSON.stringify({ ok: true, pedido: PEDIDO, progresivo: { monto: 0 } }), { status: 200 }))
      .mockImplementationOnce(async () => new Response(JSON.stringify({ ok: true, progresivo: { monto: 0 }, precios: {} })))
      .mockImplementationOnce(async () => new Response(JSON.stringify({ ok: false, error: { codigo: 'EMPAQUETADO', mensaje: 'Ya está empaquetado.' } }), { status: 409 }))
    const r = await aplicarCambioTN({ body: { ...base, motivo: 'Otro', cambiar: [{ linea_id: 555, cantidad: 1 }], agregar: [] }, usuario: 'x' }, deps)
    expect(r.status).toBe(409)
    expect(h.corregir.mock.calls.map((x) => x[2])).toEqual([{ seco: true }])
  })

  it('pedido SIN PAGAR con «Sin stock»: ⛔ venta, el ajuste en la ubicación de la tienda online', async () => {
    const r = await aplicarCambioTN({ body: { ...base, venta_id: null, motivo: 'Sin stock', cambiar: [{ linea_id: 555, cantidad: 1 }], agregar: [] }, usuario: 'x' }, deps)
    expect(r.status).toBe(200)
    expect(editado).toMatchObject({ total: 7191 })
    expect(h.corregir).not.toHaveBeenCalled()
    expect(h.ajuste.mock.calls[0][1]).toMatchObject({ linea: 'bdi', deposito: 'deposito_minorista', pedido: { tienda: 'bdi', tn_id: '1907' }, faltan: [{ product_id: 1, size_id: 11, cantidad: 1, quedan: 1 }] })
    expect(String(h.ajuste.mock.calls[0][1].ref)).toMatch(/^cambio-sin-stock:/)
  })

  // 16-dic, pedido 7773 de Zattia: Tienda Nube cambió y la venta ⛔ (el libro ya estaba en 0).
  it('si la venta ⛔ se puede corregir, se sabe ANTES: Tienda Nube ⛔ se toca', async () => {
    h.corregir.mockResolvedValue({ ok: false, error: { codigo: 'FACTURADA', mensaje: 'La venta 7 ya tiene factura' } })
    const r = await aplicarCambioTN({ body: { ...base, motivo: 'Sin stock', cambiar: [{ linea_id: 555, cantidad: 1 }], agregar: [] }, usuario: 'x' }, deps)
    expect(r).toMatchObject({ status: 409, error: 'La venta 7 ya tiene factura' })
    expect(editado).toBeNull()
  })

  it('el producto ya estaba en 0 (lo vendió el local): el cambio se hace, sin ajuste', async () => {
    h.corregir.mockResolvedValue({ ok: true, correccion: { numero: 7, total_despues: 0, diferencia: 0 }, ajuste: null })
    const r = await aplicarCambioTN({ body: { ...base, motivo: 'Sin stock', cambiar: [{ linea_id: 555, cantidad: 1 }], agregar: [] }, usuario: 'x' }, deps)
    expect(r).toMatchObject({ status: 200, ajuste: null })
    expect(editado).not.toBeNull()
  })

  // Bruno 29-dic, Zattia #7914: Tienda Nube ⛔ deja editar un pedido devuelto en parte.
  describe('devuelto en parte', () => {
    const elimina = { ...base, motivo: 'Sin stock', notificar: true, cambiar: [{ linea_id: 555, cantidad: 1 }], agregar: [] }
    it('Eliminar: la venta y el stock, ⛔ Tienda Nube; queda guardado qué salió y se relee el pedido', async () => {
      pago = 'partially_refunded'
      const r = await aplicarCambioTN({ body: elimina, usuario: 'Local' }, deps)
      expect(r).toMatchObject({ status: 200, aviso: 'Ya se devolvió plata en Tienda Nube: mirá cuánto antes de devolver.' })
      expect(editado).toBeNull()
      expect(releido).toBe(1)
      expect(h.corregir.mock.calls.map((x) => x[2])).toEqual([{ seco: true }, { seco: false }])
      expect(h.corregir.mock.calls[1][1]).toMatchObject({ sacar: [{ linea_id: 'L1', cantidad: 1 }], tn: { total: 7191, sin_stock: true, cupon: null, notificar: false, tn_lineas: [{ linea_id: 555, cantidad: 1 }] } })
    })
    it('⛔ entra otro producto, ni sin venta', async () => {
      pago = 'partially_refunded'
      expect((await aplicarCambioTN({ body: { ...elimina, agregar: [{ product_id: 8, variant_id: 202, cantidad: 1 }] }, usuario: 'x' }, deps)).status).toBe(409)
      expect((await aplicarCambioTN({ body: { ...elimina, venta_id: null }, usuario: 'x' }, deps)).status).toBe(409)
      expect(h.corregir).not.toHaveBeenCalled()
      expect(h.ajuste).not.toHaveBeenCalled()
    })
    it('un segundo cambio parte de lo que quedó: ⛔ se puede sacar lo que ya salió', async () => {
      pago = 'partially_refunded'
      sacadas = { lineas: [{ linea_id: 555, cantidad: 1 }], total: 7191 }
      const r = await aplicarCambioTN({ body: { ...elimina, cambiar: [{ linea_id: 555, cantidad: 0 }] }, usuario: 'x' }, deps)
      expect(r).toMatchObject({ status: 400, error: 'El pedido no puede quedar sin productos.' })
    })
    it('un cambio normal ⛔ guarda renglones de Tienda Nube ni relee', async () => {
      await aplicarCambioTN({ body: elimina, usuario: 'x' }, deps)
      expect(editado).not.toBeNull()
      expect(releido).toBe(0)
      expect((h.corregir.mock.calls[1][1] as { tn: object }).tn).not.toHaveProperty('tn_lineas')
    })
  })
  it('lo que Tienda Nube rechaza se dice sin su JSON', async () => {
    fetchFn.mockImplementationOnce(async () => new Response(JSON.stringify({ ok: true, pedido: PEDIDO, progresivo: { monto: 0 } })))
      .mockImplementationOnce(async () => new Response(JSON.stringify({ ok: true, progresivo: { monto: 0 }, precios: {} })))
      .mockImplementationOnce(async () => new Response(JSON.stringify({ ok: false, error: { codigo: 'RECHAZADO', mensaje: 'Tienda Nube no lo aceptó: { "code": 422 }' } }), { status: 409 }))
    expect(await aplicarCambioTN({ body: { ...base, motivo: 'Otro', cambiar: [{ linea_id: 555, cantidad: 1 }], agregar: [] }, usuario: 'x' }, deps))
      .toMatchObject({ status: 409, error: 'Tienda Nube no aceptó el cambio del pedido.' })
  })

  it('si igual se cae después de Tienda Nube, lo dice (⛔ «no se pudo» a secas)', async () => {
    h.corregir.mockResolvedValueOnce({ ok: true, correccion: {}, ajuste: null }).mockRejectedValueOnce(new Error('se cortó la base'))
    const r = await aplicarCambioTN({ body: { ...base, motivo: 'Sin stock', cambiar: [{ linea_id: 555, cantidad: 1 }], agregar: [] }, usuario: 'x' }, deps)
    expect(r).toMatchObject({ status: 409, parcial: true })
    expect((r as { error: string }).error).toContain('de Tienda Nube ya cambió, pero la venta no')
  })
})
