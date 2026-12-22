// Corregir los DESCUENTOS de una venta de la Caja (Bruno 21-dic, etapa 3 de «Editar una venta»): el servidor arma la cuenta con lo que
// guardó la Caja y lo elegido (⛔ montos del navegador), manda al motor sólo lo que cambió, y `corregir-precio` rehace el % de la forma
// de pago. Sin la copia del motor: «Todavía no disponible».
import { describe, expect, it } from 'vitest'
import { corregirDescuentoErp, descuentosParaLaFicha, pagosConPrecios } from '../api/_erp-descuento.js'
import { corregirPrecioErp } from '../api/_erp-ventas.js'
import { permisoErpDe } from '../lib/permisos.core.js'
import { ACCIONES } from '../lib/erp/entrada.core.js'

const ID = '5acca434-98b2-44aa-96aa-ed5448b31a5e'
const reglas = { redondeo: 100 }
const caja = {
  renglones: [
    { product_id: 1, size_id: 10, cantidad: 1, precio: 20000, descuento: 0, rebaja: 0, importe: 20000 },
    { product_id: 2, size_id: 20, cantidad: 2, precio: 10000, descuento: 0, rebaja: 2000, importe: 18000, promos: ['2x'] },
  ],
  pagos: [{ cuenta: 11, base: 38000, rebaja: 0, porcentaje: 15, descuento: 5700, redondeo: 0, monto: 32300 }],
  a_mano: { venta: 0 },
}

/** El motor de mentira: la venta de la Caja de $32.300 y lo que le piden escribir. */
function armar({ origen = 'caja' } = {}) {
  const escrito: Array<Record<string, unknown>> = []
  const motor = {
    productosVigentes: async () => [
      { n: 1, sku: 'SER-M', cantidad: 1, precio: 20000, importe: 20000, descuento: 0, rebaja: 0, sacado: 0, origen: null },
      { n: 2, sku: 'REM-M', cantidad: 2, precio: 10000, importe: 18000, descuento: 0, rebaja: 2000, sacado: 0, origen: null },
    ],
    corregirDescuento: async (_db: unknown, e: Record<string, unknown>) => { escrito.push(e); return { ok: true, correccion: { id: 'k1' } } },
  }
  const db = {
    query: async (sql: string) => ({
      rows: sql.includes('from venta where') ? [{ id: ID, tipo: 'venta', origen, origen_ref: 'caja-1', estado: 'confirmada' }] : [],
    }),
  }
  const deps = { conMotor: (_m: string, _q: string, fn: (db: unknown) => unknown) => fn(db), reglas, motor, caja, db }
  return { escrito, deps, db }
}
const pedido = (body: Record<string, unknown>) => ({ marca: 'zattia', usuario: 'bruno', body: { ventaId: ID, ref: `${ID}:descuento:x1`, motivo: 'La promo no correspondía', ...body } })

describe('corregir los descuentos de una venta de la Caja', () => {
  it('apagar la promo y sacar la forma de pago: al motor va la REMERA y la cuenta nueva', async () => {
    const { escrito, deps } = armar()
    const r = await corregirDescuentoErp(pedido({ forma: false, promosApagadas: ['2x'], lineas: [] }), deps)
    expect(r).toMatchObject({ ok: true, total: 40000 })
    expect(escrito[0]).toMatchObject({
      venta_id: ID, usuario: 'bruno', lineas: [{ n: 2, descuento: 0, rebaja: 0, importe: 20000 }],
      pagos: [{ base: 40000, rebaja: 0, porcentaje: 0, descuento: 0, redondeo: 0, monto: 40000 }],
      estado: { forma: false, venta: null, promosApagadas: ['2x'] },
    })
  })

  it('descuento a un producto y a la venta, en % o en $', async () => {
    const { escrito, deps } = armar()
    const r = await corregirDescuentoErp(pedido({ lineas: [{ n: 1, descuento: { tipo: 'pesos', valor: 1000 } }], venta: { tipo: 'pct', valor: 10 } }), deps)
    // 19.000 + 18.000 = 37.000; −10 % = 33.300; −15 % = 28.305 ⇒ 28.300.
    expect(r).toMatchObject({ ok: true, total: 28300 })
    expect(escrito[0]).toMatchObject({ lineas: [{ n: 1, descuento: 0, rebaja: 1000, importe: 19000 }] })
  })

  it('lo que ⛔ va ⛔ llega al motor', async () => {
    const { escrito, deps } = armar()
    expect(await corregirDescuentoErp(pedido({ motivo: ' ' }), deps)).toMatchObject({ status: 400 })
    expect(await corregirDescuentoErp(pedido({ ref: 'x' }), deps)).toMatchObject({ status: 400 })
    expect(await corregirDescuentoErp(pedido({ lineas: [{ n: 1, descuento: { tipo: 'otro', valor: 3 } }] }), deps)).toMatchObject({ status: 400 })
    expect(await corregirDescuentoErp(pedido({ venta: { tipo: 'pct', valor: -3 } }), deps)).toMatchObject({ status: 400 })
    expect(await corregirDescuentoErp({ ...pedido({}), marca: 'otra' }, deps)).toMatchObject({ status: 400 })
    const tn = armar({ origen: 'tn' })
    expect(await corregirDescuentoErp(pedido({ forma: false }), tn.deps)).toMatchObject({ status: 409, error: expect.stringMatching(/Caja/) })
    expect([...escrito, ...tn.escrito]).toHaveLength(0)
  })

  it('sin la copia del motor: «Todavía no disponible»', async () => {
    const { deps } = armar()
    expect(await corregirDescuentoErp(pedido({ forma: false }), { ...deps, motor: {} })).toMatchObject({ status: 409, error: 'Todavía no disponible.' })
  })

  it('la ficha: cómo están los descuentos, o por qué ⛔ se corrigen', async () => {
    const { deps } = armar()
    const d = await descuentosParaLaFicha({ marca: 'zattia', id: ID }, deps)
    expect(d?.estado).toMatchObject({ forma: true, promos: [{ id: '2x', lineas: [2] }], venta: null })
    const tn = armar({ origen: 'tn' })
    expect((await descuentosParaLaFicha({ marca: 'zattia', id: ID }, tn.deps))?.motivo).toMatch(/Caja/)
  })

  it('corregir el precio de una venta de la Caja rehace el % de la forma de pago', async () => {
    const { deps, db } = armar()
    expect(await pagosConPrecios(db, { marca: 'zattia', ventaId: ID, precios: [{ n: 1, precio: 30000 }] }, deps))
      .toEqual([{ base: 48000, rebaja: 0, porcentaje: 15, descuento: 7200, redondeo: 0, monto: 40800 }])
    expect(await pagosConPrecios(armar({ origen: 'tn' }).db, { marca: 'zattia', ventaId: ID, precios: [{ n: 1, precio: 30000 }] }, deps)).toBeNull()
    const pedidos: unknown[] = []
    const correccion = { corregirPrecio: async (_db: unknown, e: unknown) => { pedidos.push(e); return { ok: true, correccion: {} } } }
    await corregirPrecioErp({ marca: 'zattia', body: { ventaId: ID, motivo: 'Precio mal', lineas: [{ n: 1, precio: 30000 }] }, usuario: 'bruno' },
      { correccion, db, pagosConPrecios: (dbx: unknown, x: Parameters<typeof pagosConPrecios>[1]) => pagosConPrecios(dbx, x, deps) })
    expect(pedidos[0]).toMatchObject({ pagos: [{ monto: 40800 }] })
  })

  it('quien corrige el precio corrige los descuentos', () => {
    expect(permisoErpDe({ method: 'POST', vista: '', accion: 'corregir-descuento' })).toBe('corregir-precio')
    expect(ACCIONES).toContain('corregir-descuento')
  })
})
