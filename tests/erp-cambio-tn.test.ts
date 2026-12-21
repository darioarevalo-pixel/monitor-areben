// La cuenta del «Cambiar producto» de un pedido de TN (lib/erp/cambio-tn.core.js), con el pedido de la prueba del 12-dic:
// BDI #22861, 2 STAR CASE a $ 7.990, progresivo 15% ($ 2.397), 10% transferencia ($ 1.358,30), total $ 12.224,70, retira.
import { describe, expect, it } from 'vitest'
import { cuentasCambio, formasDe, listo, queDiferencia } from '@/lib/erp/cambio-tn.core.js'

const pedido = {
  subtotal: 15980, envio: 0, total: 12224.7, promo: 2397, retira: true,
  medio: { monto: 1358.3, nombre: 'Transferencia', pct: 10 }, cupon: { monto: 0, codigo: null, tipo: null, valor: null },
}

describe('cuentasCambio', () => {
  it('Eliminar una (Resorty: 0 de progresivo con 1): $ 7.990 − 10% = $ 7.191 ⇒ A devolver $ 5.033,70 (lo que TN calculó mal el 12-dic)', () => {
    const c = cuentasCambio({ pedido, lineas: [{ precio: 7990, cantidad: 1 }], progresivo: 0, pagado: true })
    expect(c.ahora).toBe(7191)
    expect(c.dif).toBe(-5033.7)
    expect(queDiferencia(c.dif)).toBe('devolver')
    expect(c.pideForma).toBe(false)
  })

  it('Cambiar por una más cara: la diferencia sin el 10% del pedido, con el de la forma con la que se paga («es la B siempre»)', () => {
    // 7.990 + 9.990 = 17.980; Resorty 15% = 2.697 ⇒ 15.283 contra 13.583 = 1.700 de diferencia
    const base = { pedido, lineas: [{ precio: 7990, cantidad: 1 }, { precio: 9990, cantidad: 1 }], progresivo: 2697, pagado: true }
    const sin = cuentasCambio(base)
    expect(sin.bruto).toBe(1700)
    expect(sin.pideForma).toBe(true)
    expect(listo({ hayCambio: true, motivo: 'Sin stock', cuentas: sin, quedanProductos: true })).toBe(false)
    const t = cuentasCambio({ ...base, forma: 'Transferencia' })
    expect(t.descForma).toBe(170)
    expect(t.dif).toBe(1530)
    expect(t.ahora).toBe(13754.7)
    expect(t.descuentos.find((d) => d.k === 'medio')).toMatchObject({ monto: 1358.3, fijo: true })
    expect(listo({ hayCambio: true, motivo: 'Sin stock', cuentas: t, quedanProductos: true })).toBe(true)
  })

  it('Bonificación: primero se resta, después el % de la forma («Sí, así»); toda ⇒ Sin diferencia y ⛔ pide forma', () => {
    const base = { pedido, lineas: [{ precio: 7990, cantidad: 1 }, { precio: 9990, cantidad: 1 }], progresivo: 2697, pagado: true }
    const parte = cuentasCambio({ ...base, bonificacion: 500, forma: 'Transferencia' })
    expect(parte.resto).toBe(1200)
    expect(parte.dif).toBe(1080)
    const toda = cuentasCambio({ ...base, bonificacion: 99999 })
    expect(toda.bonificacion).toBe(1700)
    expect(toda.dif).toBe(0)
    expect(toda.pideForma).toBe(false)
    expect(queDiferencia(toda.dif)).toBe('igual')
  })

  it('Efectivo sólo si retira; con envío la forma Efectivo ⛔ vale', () => {
    expect(formasDe(true)).toEqual(['Transferencia', 'Efectivo'])
    expect(formasDe(false)).toEqual(['Transferencia'])
    const envio = { ...pedido, retira: false }
    const c = cuentasCambio({ pedido: envio, lineas: [{ precio: 7990, cantidad: 1 }, { precio: 9990, cantidad: 1 }], progresivo: 2697, pagado: true, forma: 'Efectivo' })
    expect(c.forma).toBe(null)
    expect(c.descForma).toBe(0)
    const ef = cuentasCambio({ pedido, lineas: [{ precio: 7990, cantidad: 1 }, { precio: 9990, cantidad: 1 }], progresivo: 2697, pagado: true, forma: 'Efectivo' })
    expect(ef.descForma).toBe(255)
  })

  it('el tilde apaga una regla (la que cambia confirma)', () => {
    const c = cuentasCambio({ pedido, lineas: [{ precio: 7990, cantidad: 2 }], progresivo: 2397, pagado: false, tildes: { prog: false } })
    expect(c.prog).toBe(0)
    expect(c.ahora).toBe(14382)
  })

  it('pedido SIN PAGAR: ⛔ hay diferencia que cobrar; el total nuevo es el que paga en TN, con el envío', () => {
    const c = cuentasCambio({ pedido: { ...pedido, envio: 3000, total: 15224.7 }, lineas: [{ precio: 7990, cantidad: 1 }, { precio: 9990, cantidad: 1 }], progresivo: 2697, pagado: false })
    expect(c.sube).toBe(false)
    expect(c.pideForma).toBe(false)
    expect(c.ahora).toBe(16754.7)
  })

  it('pedido SIN PAGAR que sube: se puede BONIFICAR, antes del % del medio de pago (#c4203369)', () => {
    const sinPagar = { ...pedido, envio: 3000, total: 15224.7 }
    const lineas = [{ precio: 7990, cantidad: 1 }, { precio: 9990, cantidad: 1 }]
    expect(cuentasCambio({ pedido: sinPagar, lineas, progresivo: 2697, pagado: false }).puedeBonificar).toBe(true)
    // «Toda» (la ventana manda el máximo): el total queda como estaba.
    const toda = cuentasCambio({ pedido: sinPagar, lineas, progresivo: 2697, pagado: false, bonificacion: Number.MAX_SAFE_INTEGER })
    expect(toda.bonificacion).toBe(1700)
    expect(toda.ahora).toBe(15224.7)
    expect(toda.medio).toBe(1358.3)
    // La mitad: base 15.283 − 850 = 14.433, −10% = 12.989,70, + envío 3.000.
    const mitad = cuentasCambio({ pedido: sinPagar, lineas, progresivo: 2697, pagado: false, bonificacion: 850 })
    expect(mitad.ahora).toBe(15989.7)
    expect(mitad.pideForma).toBe(false)
  })

  it('un cambio que BAJA ⛔ ofrece bonificar, pagado o no', () => {
    expect(cuentasCambio({ pedido, lineas: [{ precio: 7990, cantidad: 1 }], progresivo: 0, pagado: false }).puedeBonificar).toBe(false)
    expect(cuentasCambio({ pedido, lineas: [{ precio: 7990, cantidad: 1 }], progresivo: 0, pagado: false, bonificacion: 500 }).bonificacion).toBe(0)
    expect(cuentasCambio({ pedido, lineas: [{ precio: 7990, cantidad: 1 }], progresivo: 0, pagado: true }).puedeBonificar).toBe(false)
  })

  it('cupón del pedido: el % se vuelve a aplicar sobre lo que queda; el de monto fijo queda igual', () => {
    const pct = { ...pedido, promo: 0, subtotal: 10000, total: 8100, medio: { monto: 900, nombre: 'Transferencia', pct: 10 }, cupon: { monto: 1000, codigo: 'BDI-AB12', tipo: 'percentage', valor: 10 } }
    expect(cuentasCambio({ pedido: pct, lineas: [{ precio: 8000, cantidad: 1 }], progresivo: 0, pagado: true }).cup).toBe(800)
    const fijo = { ...pct, cupon: { monto: 1000, codigo: 'X', tipo: 'absolute', valor: 1000 } }
    expect(cuentasCambio({ pedido: fijo, lineas: [{ precio: 8000, cantidad: 1 }], progresivo: 0, pagado: true }).cup).toBe(1000)
  })
})

import { historialDeVenta } from '@/lib/erp/ventas-lista.core.js'
describe('el historial de un cambio de Tienda Nube', () => {
  it('Producto cambiado · motivo, el Ajuste de stock en la ubicación de la venta, la Bonificación y A cobrar · forma', () => {
    const ficha = { venta: { tipo: 'venta', origen: 'tn', ocurridaEn: '2026-12-12T15:00:00Z', usuario: 'tienda-nube', deposito: 'deposito_minorista' }, pagos: [] }
    const h = historialDeVenta(ficha, { correcciones: { correcciones: [{ tipo: 'productos', creada_en: '2026-12-13T15:00:00Z', motivo: 'Sin stock', usuario: 'Lorena', total_antes: 12224.7, total_despues: 13754.7,
      lineas: [], renglones: [{ cantidad: -1, sku: 'STAR-NE' }, { cantidad: 1, sku: 'MOON-RO' }],
      detalle: { cambio_tn: true, pedido: 22861, sin_stock: true, bonificacion: 200, forma: 'Transferencia', porcentaje: 10 } }] } })
    const t = h.map((x) => x.titulo)
    expect(t).toContain('Producto cambiado · Sin stock')
    expect(t).toContain('Ajuste de stock · Depósito minorista')
    expect(t).toContain('Bonificación · $ 200')
    expect(h.find((x) => x.titulo.startsWith('A cobrar'))?.detalle).toBe('Transferencia −10%')
    expect(t.some((x) => x === 'Corrigió los productos')).toBe(false)
  })
})

describe('un pedido que Tienda Nube ya editó mal', () => {
  it('22861 el 13-dic (1 funda con el progresivo de 2 ⇒ 24,29%): ⛔ se cambia', () => {
    const roto = { ...pedido, subtotal: 7990, total: 4234.7, medio: { monto: 1358.3, nombre: 'Pago Nube', pct: 24.29 } }
    const c = cuentasCambio({ pedido: roto, lineas: [{ precio: 7990, cantidad: 1 }], progresivo: 0, pagado: true })
    expect(c.noCierra).toBe(true)
    expect(listo({ hayCambio: true, motivo: 'Otro', cuentas: c, quedanProductos: true })).toBe(false)
    expect(cuentasCambio({ pedido, lineas: [{ precio: 7990, cantidad: 1 }], progresivo: 0, pagado: true }).noCierra).toBe(false)
  })
})

import { conDesglose } from '@/lib/erp/cambio-tn.core.js'
describe('un segundo cambio sobre un pedido ya cambiado', () => {
  // Después de «Eliminar una» del 22861: TN con 1 funda, cupón SIN código de $ 799 (total $ 7.191), sin promo ni forma de pago.
  const cambiado = { ...pedido, subtotal: 7990, total: 7191, promo: 0, medio: { monto: 0, nombre: 'Pago Nube', pct: 0 }, cupon: { monto: 799, codigo: null, tipo: null, valor: null } }
  it('el primer cambio deja el desglose (base 7.990, 10%)', () => {
    const c = cuentasCambio({ pedido, lineas: [{ precio: 7990, cantidad: 1 }], progresivo: 0, pagado: true })
    expect(c.regla).toEqual({ base: 7990, medio_pct: 10, medio_nombre: 'Transferencia', cupon_cliente: null })
  })
  it('con el desglose: volver a 2 fundas da otra vez $ 12.224,70 (el cupón corrector ⛔ cuenta como del cliente)', () => {
    const p = conDesglose(cambiado, { base: 7990, medio_pct: 10, medio_nombre: 'Transferencia', cupon_cliente: null })
    const c = cuentasCambio({ pedido: p, lineas: [{ precio: 7990, cantidad: 2 }], progresivo: 2397, pagado: false })
    expect(c.noCierra).toBe(false)
    expect(c.cup).toBe(0)
    expect(c.ahora).toBe(12224.7)
  })
  it('pagado y sube: la diferencia sale de la base guardada', () => {
    const p = conDesglose(cambiado, { base: 7990, medio_pct: 10, cupon_cliente: null })
    const c = cuentasCambio({ pedido: p, lineas: [{ precio: 9990, cantidad: 1 }], progresivo: 0, pagado: true, forma: 'Transferencia' })
    expect(c.bruto).toBe(2000)
    expect(c.dif).toBe(1800)
  })
  it('sin desglose (sin pagar ya cambiado): ⛔ se cambia', () => {
    const c = cuentasCambio({ pedido: conDesglose(cambiado, null), lineas: [{ precio: 7990, cantidad: 1 }], progresivo: 0, pagado: false })
    expect(c.noCierra).toBe(true)
  })
  it('un cupón CON código es del cliente: ⛔ se toca', () => {
    const conCodigo = { ...pedido, cupon: { monto: 500, codigo: 'BDI-1', tipo: 'absolute', valor: 500 } }
    expect(conDesglose(conCodigo, null)).toBe(conCodigo)
  })
})

import { alertasDelPedido } from '@/lib/alertas/stock-cambio.core.js'
describe('el historial muestra lo que salió → lo que entró y la Alerta de stock', () => {
  const ficha = { venta: { tipo: 'venta', origen: 'tn', ocurridaEn: '2026-12-12T15:00:00Z', usuario: 'tienda-nube', deposito: 'deposito_minorista' }, pagos: [],
    lineas: [{ producto: '10', talle: '1', nombre: 'STAR CASE', talleNombre: 'iPhone 11 - Rosa' }, { producto: '20', talle: '2', nombre: 'MAGSAFE CLEAR', talleNombre: 'iPhone 11 - Transparente' }] }
  const correcciones = { correcciones: [{ tipo: 'productos', creada_en: '2026-12-13T15:00:00Z', motivo: 'Sin stock', usuario: 'Lorena', total_antes: 12224.7, total_despues: 13754.7, lineas: [],
    renglones: [{ cantidad: -1, product_id: '10', size_id: '1', sku: 'STAR-RS' }, { cantidad: 1, product_id: '20', size_id: '2', sku: 'MAG-TR' }],
    detalle: { cambio_tn: true, pedido: 22861, sin_stock: true, notificar: true } }] }
  it('Producto cambiado lleva los nombres con su variante, ⛔ los SKU', () => {
    const c = historialDeVenta(ficha, { correcciones }).find((x) => x.titulo === 'Producto cambiado · Sin stock')
    expect(c?.sale).toEqual(['STAR CASE · iPhone 11 - Rosa'])
    expect(c?.entra).toEqual(['MAGSAFE CLEAR · iPhone 11 - Transparente'])
    expect(c?.detalle).toBe('pedido 22861 · Lorena · cliente avisado')
  })
  it('la Alerta de stock sale de Alertas, sólo la de ESE pedido, después del ajuste', () => {
    const filas = [
      { titulo: 'STAR CASE iPhone 11 Rosa', datos: { pedido: 22861, quedan: { deposito_minorista: 0, local: 3 } }, historial: [{ cuando: '2026-12-13T15:00:05Z', que: 'abierta', nota: 'Sin stock en el cambio del pedido 22861' }] },
      { titulo: 'OTRA', datos: { pedido: 22999, quedan: { local: 1 } }, historial: [{ cuando: '2026-12-13T16:00:00Z', que: 'abierta', nota: 'Sin stock en el cambio del pedido 22999' }] },
    ]
    const alertasStock = alertasDelPedido(filas, 22861, { deposito_minorista: 'Depósito minorista', local: 'Local' })
    expect(alertasStock).toEqual([{ cuando: '2026-12-13T15:00:05Z', titulo: 'STAR CASE iPhone 11 Rosa', quedan: 'Depósito minorista 0 · Local 3' }])
    const t = historialDeVenta(ficha, { correcciones, alertasStock }).map((x) => x.titulo)
    expect(t.indexOf('Alerta de stock')).toBeGreaterThan(t.indexOf('Ajuste de stock · Depósito minorista'))
  })
})

import { historialDePedido } from '@/lib/erp/ventas-lista.core.js'

describe('el historial del PEDIDO (sql/103) y, nacida la venta, el completo (Bruno 13-dic)', () => {
  const cambio = { en: '2026-12-14T02:11:19Z', numero: 22887, motivo: 'El cliente pidió otro', usuario: 'Bruno',
    sale: [{ nombre: 'STAR CASE · iPhone 16 Pro Max · Gris', cantidad: 1 }], entra: [{ nombre: 'ACID CASE · iPhone 16 Pro Max', cantidad: 1, precio: 9990 }],
    total_antes: '12224.70', total_despues: 13754.7, detalle: { notificar: true, ajuste: null, bonificacion: null } }
  it('el pedido sin pagar: entró → producto cambiado (salió → entró, antes → ahora)', () => {
    const h = historialDePedido({ tn: { numero: 22887, creadaEn: '2026-12-14T00:43:00Z' }, cambiosPedido: [cambio], alertasStock: [] })
    expect(h.map((x) => x.titulo)).toEqual(['Entró el pedido', 'Producto cambiado · El cliente pidió otro'])
    expect(h[1].sale).toEqual(['STAR CASE · iPhone 16 Pro Max · Gris'])
    expect(h[1].entra).toEqual(['ACID CASE · iPhone 16 Pro Max'])
    expect(h[1].detalle).toBe('pedido 22887 · Bruno · cliente avisado')
  })
  it('con «Sin stock»: el ajuste en su ubicación', () => {
    const h = historialDePedido({ cambiosPedido: [{ ...cambio, motivo: 'Sin stock', detalle: { ajuste: { numero: 9, deposito: 'deposito_minorista' } } }] })
    expect(h.map((x) => x.titulo)).toEqual(['Producto cambiado · Sin stock', 'Ajuste de stock · Depósito minorista'])
  })
  it('nacida la venta, lo del pedido sigue en su historial, antes de la venta', () => {
    const ficha = { venta: { ocurridaEn: '2026-12-14T03:00:00Z', origen: 'tn', tipo: 'venta', usuario: 'Tienda Nube', deposito: 'deposito_minorista' }, lineas: [], correcciones: [] }
    const t = historialDeVenta(ficha as never, { tn: { numero: 22887, creadaEn: '2026-12-14T00:43:00Z' } as never, cambiosPedido: [cambio] } as never).map((x) => x.titulo)
    expect(t.slice(0, 3)).toEqual(['Entró el pedido', 'Producto cambiado · El cliente pidió otro', 'Venta realizada'])
  })
})
