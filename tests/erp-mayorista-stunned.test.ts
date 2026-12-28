/** El mayorista de Stunned, lo puro: la cuenta del pedido, el descuento guardado, los estados y las vistas, y la puerta sin base. */
import { describe, expect, it } from 'vitest'
import { codigoPedido, coincide, cuentaDelPedido, descuentoDe, estadoDelPedido, familiaDe, pagoDelPedido, porCodigo, VISTAS_PEDIDOS } from '@/lib/erp/mayorista.core.js'
import { accionMayorista, leerPedido } from '../api/_erp-mayorista.js'
import { permisoErpDe, puedeErp } from '@/lib/permisos.core.js'

const linea = (product_id: number, precio: number, cantidad = 1) => ({ product_id, size_id: product_id * 10, precio, cantidad })
const pedido = (x: Record<string, unknown>) => ({ etapa: 'pedido', sinCliente: false, falta: 0, pago: 'pagado', cuenta: false, zona: 'despacho', ...x })

describe('la cuenta', () => {
  it('descuento por renglón, redondeo del canal y el envío aparte (⛔ se redondea)', () => {
    expect(cuentaDelPedido({ lineas: [linea(1, 10000, 2), linea(3, 4995, 3)], descuento: 10, envio: 5000 })).toEqual({ subtotal: 34985, total: 36486.5, unidades: 5 })
    expect(cuentaDelPedido({ lineas: [linea(3, 4995)], envio: 50, redondeo: { paso: 100, modo: 'cercano' } }).total).toBe(5050)
    expect(cuentaDelPedido({ lineas: [] })).toEqual({ subtotal: 0, total: 0, unidades: 0 })
  })
  it('🔴 el descuento guardado vale sólo si CIERRA con los renglones; si no, el precio es el del renglón', () => {
    const contacto = { descuento: { pct: 10, precios: { '1:10': 10000 } } }
    expect(descuentoDe(contacto, [linea(1, 9000)])).toEqual({ pct: 10, precios: { '1:10': 10000 } })
    expect(descuentoDe(contacto, [linea(1, 8000)])).toEqual({ pct: 0, precios: { '1:10': 8000 } })
    expect(descuentoDe(contacto, [linea(1, 9000), linea(2, 500)])).toEqual({ pct: 0, precios: { '1:10': 9000, '2:20': 500 } })
    expect(descuentoDe(null, [linea(1, 9000)]).pct).toBe(0)
  })
})

describe('buscar y filtrar', () => {
  const p = { nombre: 'REMERA BOX', variantes: [{ sku: 'STU-1-M', barcode: '779001' }] }
  it('por nombre, SKU o el código entero', () => {
    for (const t of ['', 'box', 'remera bóx', 'stu-1', '779001']) expect(coincide(p, t), t).toBe(true)
    for (const t of ['buzo', '7790']) expect(coincide(p, t), t).toBe(false)
    expect(porCodigo([p], 'stu 1 m')?.variante.sku).toBe('STU-1-M')
    expect(porCodigo([p], '7790')).toBeNull()
    expect(porCodigo([{ nombre: 'X', variantes: [{ sku: null, barcode: null }] }], ' - ')).toBeNull()
  })
  it('la familia sale del nombre', () => {
    expect(['REMERA NN', 'BUZO SKY', 'Bermuda X', 'GORRA'].map(familiaDe)).toEqual(['Remeras', 'Buzos', 'Bermudas', 'Otros'])
  })
})

describe('estados y vistas', () => {
  it('preparado sin pagar ⇒ «Pendiente de pago»; con cuenta corriente, «Preparado»', () => {
    expect(estadoDelPedido({ etapa: 'preparado', zona: 'pendiente_pago' }).texto).toBe('Pendiente de pago')
    expect(estadoDelPedido({ etapa: 'preparado', zona: 'despacho' }).texto).toBe('Preparado')
    expect(pagoDelPedido({ etapa: 'pedido', pago: 'sin_pagar', cuenta: true })?.texto).toBe('Cuenta corriente')
    expect(pagoDelPedido({ etapa: 'anulado', pago: 'pagado' })).toBeNull()
    expect(codigoPedido(14)).toBe('M-0014')
  })
  it('un anulado sólo está en «Todos»', () => {
    const en = (p: unknown) => VISTAS_PEDIDOS.filter((v) => v.de(p)).map((v) => v.key)
    expect(en(pedido({ etapa: 'anulado', sinCliente: true, falta: 100 }))).toEqual(['todos'])
    expect(en(pedido({ sinCliente: true, falta: 100 }))).toEqual(['todos', 'sin-cliente', 'sin-pagar', 'sin-preparar'])
    expect(en(pedido({ etapa: 'preparado' }))).toEqual(['todos', 'para-despachar'])
  })
})

describe('la puerta', () => {
  const bueno = { lineas: [{ productId: 1, sizeId: 10, cantidad: 2 }], descuento: 0, entrega: 'Envío', envio: 100 }
  it('lee el pedido y rechaza lo roto', () => {
    expect(leerPedido(bueno)).toMatchObject({ envio: 100, descuento: 0 })
    expect(leerPedido({ ...bueno, entrega: 'Retira en el local' })).toMatchObject({ envio: 0 })
    for (const x of [{ lineas: [] }, { lineas: [{ productId: 1, sizeId: 10, cantidad: 0 }] }, { lineas: [...bueno.lineas, ...bueno.lineas] }, { descuento: 100 }, { descuento: -1 }, { entrega: 'x' }, { envio: -5 }]) {
      expect(leerPedido({ ...bueno, ...x }), JSON.stringify(x)).toHaveProperty('error')
    }
  })
  it('sin la venta real prendida o sin usuario ⛔ abre la base', async () => {
    const conMotor = () => { throw new Error('no tenía que abrir la base') }
    expect(await accionMayorista({ accion: 'mayorista-guardar', body: bueno, usuario: 'b' }, { conMotor, escribir: false })).toMatchObject({ status: 409 })
    expect(await accionMayorista({ accion: 'mayorista-guardar', body: bueno, usuario: null }, { conMotor, escribir: true })).toMatchObject({ status: 400 })
  })
  it('nace cerrada: sólo Admin; facturar pide además el permiso de facturar', () => {
    const abierto = (funcion: string[]) => ({ name: 'x', admin: false, funcion, acceso: { bdi: { erp: true }, zattia: { erp: true } } })
    for (const f of ['local', 'mayorista', 'deposito', 'administracion']) expect(puedeErp(abierto([f]) as never, 'zattia', 'mayorista')).toBe(false)
    expect(permisoErpDe({ method: 'POST', accion: 'mayorista-guardar' })).toBe('mayorista')
    expect(permisoErpDe({ method: 'POST', accion: 'mayorista-facturar' })).toBe('facturar-venta')
  })
})
