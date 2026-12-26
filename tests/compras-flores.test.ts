import { beforeEach, describe, expect, it } from 'vitest'
import * as n from '@/lib/compras-flores/core.core.js'
import { conLoDelCelular, encolar, leerCola, sacarDeCola, vaciarCola, type Subidores } from '@/lib/compras-flores/cola'
import { almacenMemoria, usarAlmacen } from '@/lib/almacen'
import type { Compra } from '@/lib/compras-flores/tipos'

const compra = (x: Partial<Compra> = {}): Compra => ({
  id: 'cf1', marca: 'zattia', proveedor: 'PLAC', proveedor_erp_id: '7', proveedor_local_id: null, fecha: '2026-12-25', total: 1000,
  pagos: [{ medio: 'Efectivo', monto: 1000 }], factura_modo: 'porcentaje', factura_valor: 50, factura_estado: 'pendiente', factura_para: null,
  fotos: [], facturas: [], capturas: [], productos: [], ...x,
})

describe('la factura: en pesos o en porcentaje, sobre el total que se paga', () => {
  it('dice lo mismo cargada de las dos formas', () => {
    expect(n.montoFactura(compra())).toBe(500)
    expect(n.porcentajeFactura(compra({ factura_modo: 'pesos', factura_valor: 500 }))).toBe(50)
  })
  it('🔴 pasar de pesos a porcentaje y volver ⛔ cambia el monto', () => {
    const c = compra({ total: 1_234_567, factura_modo: 'pesos', factura_valor: 777_777 })
    const ida = n.cambiarModo(c, 'porcentaje')
    expect(n.montoFactura(ida)).toBe(777_777)
    expect(n.cambiarModo(ida, 'pesos').factura_valor).toBe(777_777)
  })
  it('el reparto suma 100 y la plata suma el total', () => {
    const r = n.repartoDe([compra({ total: 3, factura_modo: 'pesos', factura_valor: 1, factura_estado: 'entregada' }), compra({ total: 3, factura_modo: 'pesos', factura_valor: 1 })])
    expect(r.entregada.pct + r.pendiente.pct + r.sin.pct).toBe(100)
    expect(r.entregada.monto + r.pendiente.monto + r.sin.monto).toBe(r.total)
  })
  it('sin compras da cero, ⛔ NaN', () => expect(n.repartoDe([]).sin).toEqual({ monto: 0, pct: 0 }))
})

describe('el pago dividido', () => {
  it('con una sola forma, es el total', () => expect(n.repartirPago([{ medio: 'Cheque', monto: 0 }], 900)[0].monto).toBe(900))
  it('al escribir uno, el otro toma lo que resta', () => {
    const p = [{ medio: 'Efectivo', monto: 300 }, { medio: 'Transferencia', monto: 0 }]
    expect(n.repartirPago(p, 1000, 0).map((x: { monto: number }) => x.monto)).toEqual([300, 700])
    expect(n.repartirPago([p[0], { ...p[1], monto: 250 }], 1000, 1).map((x: { monto: number }) => x.monto)).toEqual([750, 250])
  })
  it('⛔ da un monto negativo', () => expect(n.repartirPago([{ medio: 'Efectivo', monto: 2000 }, { medio: 'Cheque', monto: 0 }], 1000, 0)[1].monto).toBe(0))
})

describe('lo que ⛔ se puede guardar', () => {
  const casos: [string, Partial<Compra>, string][] = [
    ['está bien', {}, ''],
    ['sin factura está bien sin estado', { factura_valor: 0, factura_estado: null }, ''],
    ['sin total', { total: 0 }, 'Falta el total de la compra.'],
    ['pagos de más', { pagos: [{ medio: 'Efectivo', monto: 1500 }] }, 'Los pagos superan el total de la compra.'],
    ['pagos de menos', { pagos: [{ medio: 'Efectivo', monto: 400 }, { medio: 'Cheque', monto: 100 }] }, 'Los pagos no coinciden con el total de la compra.'],
    ['un pago en cero', { pagos: [{ medio: 'Efectivo', monto: 1000 }, { medio: 'Cheque', monto: 0 }] }, 'Falta el monto de una forma de pago.'],
    ['la misma forma dos veces', { pagos: [{ medio: 'Efectivo', monto: 500 }, { medio: 'Efectivo', monto: 500 }] }, 'Falta la forma de pago.'],
    ['sin decir la factura', { factura_valor: null }, 'Falta la factura.'],
    ['factura mayor al total', { factura_modo: 'pesos', factura_valor: 1001 }, 'La factura supera el total de la compra.'],
    ['sin estado', { factura_estado: null }, 'Falta el estado de la factura: entregada o pendiente.'],
  ]
  for (const [que, x, motivo] of casos) it(que, () => expect(n.errorDeCompra(compra(x))).toBe(motivo))
  it('la fecha comprometida queda sólo en una pendiente', () => {
    expect(n.prepararCompra(compra({ factura_para: '2026-12-28' })).factura_para).toBe('2026-12-28')
    expect(n.prepararCompra(compra({ factura_para: '2026-12-28', factura_estado: 'entregada' })).factura_para).toBeNull()
    expect(n.prepararCompra(compra({ factura_para: '2026-12-28', factura_valor: 0 }))).toMatchObject({ factura_estado: 'sin', factura_para: null })
  })
})

describe('las facturas pendientes', () => {
  it('primero la más vencida y al final las que ⛔ tienen fecha', () => {
    const l = [compra({ id: 'sin' }), compra({ id: 'mañana', factura_para: '2026-12-26' }), compra({ id: 'vencida', factura_para: '2026-12-20' }), compra({ id: 'entregada', factura_estado: 'entregada' })]
    expect(n.facturasPendientes(l).map((c: Compra) => c.id)).toEqual(['vencida', 'mañana', 'sin'])
  })
  it('dice cuándo vence', () => {
    const t = (d: string | null) => n.vencimientoDe(d, '2026-12-25').texto
    expect([t(null), t('2026-12-24'), t('2026-12-20'), t('2026-12-25'), t('2027-01-02')]).toEqual(['Sin fecha comprometida', 'Vencida hace 1 día', 'Vencida hace 5 días', 'Vence hoy', 'Vence el 02/01'])
  })
  it('el link de WhatsApp lleva el número completo, y sin número deja elegir', () => {
    expect(n.linkDeWhatsapp('011 5555-1234', 'a b')).toBe('https://wa.me/5491155551234?text=a%20b')
    expect(n.linkDeWhatsapp('+54 9 11 5555 1234', '')).toBe('https://wa.me/5491155551234?text=')
    expect(n.linkDeWhatsapp(null, 'x')).toBe('https://wa.me/?text=x')
  })
})

describe('las vendidas, sin sale', () => {
  const v = (x = {}) => ({ producto: '1', variante: '9', dia: '2026-12-25', cantidad: 1, precio: '1000', ...x })
  const lista = [{ producto: '1', lista: 'local', dia: '2026-10-01', precio: '1000' }]
  const de = (ventas: object[], precios: object[] = lista) => n.contarVendidas(ventas, precios, '2026-12-25').get('1|9')
  it('cuenta con hasta 24% de descuento y ⛔ con 25%', () => {
    expect(de([v({ precio: '760' })])).toEqual({ v7: 1, v30: 1 })
    expect(de([v({ precio: '750' })])).toBeUndefined()
  })
  it('un regalo ⛔ cuenta y una devolución resta', () => expect(de([v({ cantidad: 3 }), v({ precio: '0' }), v({ cantidad: -1 })])).toEqual({ v7: 2, v30: 2 }))
  it('7 y 30 días, contando hoy', () => expect(de([v({ dia: '2026-12-19' }), v({ dia: '2026-12-18' }), v({ dia: '2026-11-26' }), v({ dia: '2026-11-25' })])).toEqual({ v7: 1, v30: 3 }))
  it('🔴 mide el descuento contra el precio de ESE día, ⛔ el de hoy', () => {
    const suba = [...lista, { producto: '1', lista: 'local', dia: '2026-12-20', precio: '2000' }]
    expect(de([v({ dia: '2026-12-10' })], suba)).toEqual({ v7: 0, v30: 1 })
    expect(de([v({ dia: '2026-12-21' })], suba)).toBeUndefined()
  })
  it('sin precio de lista cuenta: ⛔ se puede decir que fue sale', () => expect(de([v()], [])).toEqual({ v7: 1, v30: 1 }))
})

describe('los proveedores', () => {
  const armar = (x = {}) => n.armarProveedores({
    proveedores: [{ id: '7', nombre: 'PLAC', prm_id: 'pl7', ingresos_id: null }, { id: '1', nombre: 'Zattia', prm_id: null, ingresos_id: null }, { id: '8', nombre: 'Fei', prm_id: null, ingresos_id: '88' }],
    locales: [{ id: 'pl7', nombre: 'Plac SRL', telefono: '11', proveedor_id_ingresos: 70 }, { id: 'pl8', nombre: 'FEI!', telefono: '22', proveedor_id_ingresos: 88 }, { id: 'pl9', nombre: 'Nuevo', telefono: null }, { id: 'plx', nombre: 'Viejo', estado: 'descartado' }],
    productos: [{ id: 'a', nombre: 'TOP', proveedor: '7', codigo: 'c1' }, { id: 'b', nombre: 'QUIETO', proveedor: '7', codigo: null }],
    variantes: [{ producto: 'a', variante: '1', nombre: 'S', sku: 'x', activa: true }, { producto: 'a', variante: '2', nombre: 'M', sku: 'y', activa: false }, { producto: 'b', variante: '1', nombre: 'S', sku: 'z', activa: true }],
    vendidas: new Map([['a|1', { v7: 1, v30: 4 }]]), stock: new Map([['a|1', 2]]), costos: null, ...x,
  })
  it('une la ficha del ERP con la del PRM, deja afuera lo propio y lo descartado, y suma al que está sólo en el PRM', () => {
    expect(armar().map((p) => [p.nombre, p.local_id, p.whatsapp])).toEqual([['PLAC', 'pl7', '11'], ['Fei', 'pl8', '22'], ['Nuevo', 'pl9', null]])
  })
  it('el producto sin ventas ni stock ⛔ viene, y la variante dada de baja tampoco', () => {
    const [p] = armar()
    expect(p).toMatchObject({ v30: 4, stock: 2 })
    expect(p.productos).toHaveLength(1)
    expect(p.productos[0].variantes).toEqual([{ nombre: 'S', v7: 1, v30: 4, stock: 2 }])
  })
  it('🔴 sin permiso el costo ⛔ viaja, ni vacío', () => {
    expect('costo' in armar()[0].productos[0]).toBe(false)
    expect(armar({ costos: new Map([['a', 500]]) })[0].productos[0]).toMatchObject({ costo: 500 })
  })
  it('la compra de un proveedor nuevo lo sigue cuando entra al ERP', () => {
    const c = compra({ proveedor: 'Nuevo', proveedor_erp_id: null, proveedor_local_id: 'pl9' })
    expect(n.esDelProveedor(c, { erp_id: '99', local_id: 'pl9', nombre: 'NUEVO SA' })).toBe(true)
    expect(n.esDelProveedor(c, { erp_id: '98', local_id: null, nombre: 'Otro' })).toBe(false)
  })
})

describe('lo que se carga sin señal', () => {
  beforeEach(() => usarAlmacen(almacenMemoria()))
  const poner = (x: Partial<Compra> = {}) => encolar({ tipo: 'compra', marca: 'zattia', compra: compra(x) })
  const s = (x: Partial<Subidores> = {}): Subidores => ({ compra: async (c) => c, proveedor: async () => {}, respuesta: async () => {}, esRechazo: (e) => !(e instanceof TypeError), ...x })
  const ids = async () => (await leerCola()).map((x) => (x.tipo === 'compra' ? x.compra.id : x.tipo === 'proveedor' ? x.proveedor.id : x.respuesta.id))

  it('sube en orden: el proveedor nuevo antes que su compra', async () => {
    await encolar({ tipo: 'proveedor', marca: 'zattia', proveedor: { id: 'pl1', nombre: 'Nuevo', whatsapp: '' } })
    await poner()
    const orden: string[] = []
    expect(await vaciarCola(s({ proveedor: async () => orden.push('proveedor'), compra: async (c) => { orden.push('compra'); return c } }))).toBe(2)
    expect(orden).toEqual(['proveedor', 'compra'])
    expect(await ids()).toEqual([])
  })
  it('🔴 sin señal queda todo guardado, y ⛔ se prueba con las demás', async () => {
    await poner(); await poner({ id: 'cf2' })
    let intentos = 0
    expect(await vaciarCola(s({ compra: async () => { intentos++; throw new TypeError('Failed to fetch') } }))).toBe(0)
    expect(intentos).toBe(1)
    expect(await ids()).toEqual(['cf1', 'cf2'])
  })
  it('una que el servidor rechaza queda con su motivo y las otras suben', async () => {
    await poner(); await poner({ id: 'cf2' })
    expect(await vaciarCola(s({ compra: async (c) => { if (c.id === 'cf1') throw new Error('Falta la factura.'); return c } }))).toBe(1)
    expect(await leerCola()).toMatchObject([{ compra: { id: 'cf1' }, error: 'Falta la factura.' }])
  })
  it('🔴 si se edita mientras sube, la versión nueva también sube', async () => {
    await poner({ total: 1000 })
    const totales: number[] = []
    await vaciarCola(s({ compra: async (c, alSubir) => {
      totales.push(c.total)
      if (c.total === 1000) { await poner({ total: 2000 }); await alSubir(c) }
      return c
    } }))
    expect(totales).toEqual([1000, 2000])
    expect(await ids()).toEqual([])
  })
  it('las fotos que ya subieron ⛔ vuelven a subir en el próximo intento', async () => {
    await poner({ fotos: ['data:1', 'data:2'] })
    await vaciarCola(s({ compra: async (c, alSubir) => { await alSubir({ ...c, fotos: ['https://1', 'data:2'] }); throw new TypeError('Failed to fetch') } }))
    expect(await leerCola()).toMatchObject([{ compra: { fotos: ['https://1', 'data:2'] } }])
  })
  it('dos pedidos de subir a la vez ⛔ suben dos veces', async () => {
    await poner()
    let veces = 0
    const uno = s({ compra: async (c) => { veces++; return c } })
    await Promise.all([vaciarCola(uno), vaciarCola(uno)])
    expect(veces).toBe(1)
  })
  it('lo del celular tapa la versión del servidor, y eliminar la saca', async () => {
    await poner({ total: 9 })
    const ver = async () => conLoDelCelular([compra(), compra({ id: 'otra' })], await leerCola(), 'zattia').map((c) => [c.id, c.total])
    expect(await ver()).toEqual([['otra', 1000], ['cf1', 9]])
    await sacarDeCola('cf1')
    expect(await ver()).toEqual([['otra', 1000], ['cf1', 1000]])
  })
})
