// «Cancelar» con motivo (Bruno 14-dic-2026): `lib/erp/cancelar.core.js` y `api/_erp-cancelar.js`. Motor y base simulados.
// El oráculo: lo que se le manda a la anulación de siempre, al ajuste y a la tabla de la devolución pendiente — y lo que ⛔ se manda.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { faltaParaCancelar, frenoDeCancelar, leerCancelar, quedaPendienteDeDevolucion, renglonesSinStock, textoDelMotivo } from '@/lib/erp/cancelar.core.js'

const h = vi.hoisted(() => ({ incidencia: vi.fn(), enDeposito: vi.fn(), ajuste: vi.fn(), tareas: vi.fn(async (..._a: unknown[]) => {}), alertas: [] as Record<string, unknown>[] }))
vi.mock('../api/_erp-no-encontrado.js', () => ({ incidenciaParaStock: (...a: unknown[]) => h.incidencia(...a), ajustarNoEncontrado: (...a: unknown[]) => h.enDeposito(...a) }))
vi.mock('../motor/stock/sin-stock.mjs', () => ({ descontarSinStock: (...a: unknown[]) => h.ajuste(...a) }))
vi.mock('../api/_alertas.js', () => ({ tareasDeAgenda: (...a: unknown[]) => h.tareas(...a) }))
vi.mock('../api/_recepciones-base.js', () => ({ cfgDeMarca: () => ({ url: 'x', key: 'y' }) }))

import { cancelarVentaPropia, devolucionesPendientes, registrarDevolucionPropia } from '../api/_erp-cancelar.js'

const V = '00000000-0000-0000-0000-0000000000aa'
const L1 = '00000000-0000-0000-0000-0000000000b1'
const L2 = '00000000-0000-0000-0000-0000000000b2'

describe('el núcleo', () => {
  it('lo que falta, en el orden de la ventana', () => {
    expect(faltaParaCancelar({ motivo: '' })).toBe('Elegí el motivo.')
    expect(faltaParaCancelar({ motivo: 'sin_stock', sinStock: [] })).toBe('Marcá qué producto no tiene stock.')
    expect(faltaParaCancelar({ motivo: 'otro', porque: 'no' })).toBe('Escribí el motivo.')
    expect(faltaParaCancelar({ motivo: 'arrepentimiento' })).toBe('')
  })
  it('el motivo que queda en la anulación', () => {
    expect(textoDelMotivo('sin_stock')).toBe('Sin stock')
    expect(textoDelMotivo('no_retiro')).toBe('No se retiró')
    expect(textoDelMotivo('otro', '  se mudó ')).toBe('Otro: se mudó')
  })
  it('el servidor vuelve a exigir el producto con «Sin stock»; los otros motivos ⛔ mandan productos', () => {
    const base = { ventaId: V, devolucion: { forma: 'plata' } }
    expect(leerCancelar({ ...base, motivo: 'sin_stock', sinStock: [] })).toEqual({ error: 'Marcá qué producto no tiene stock.' })
    expect(leerCancelar({ ...base, motivo: 'duplicado', sinStock: [L1] })).toMatchObject({ texto: 'Pedido duplicado', sinStock: [] })
    expect(leerCancelar({ ...base, motivo: 'cualquiera' })).toEqual({ error: 'Elegí el motivo.' })
    expect(leerCancelar({ ventaId: V, motivo: 'duplicado' })).toMatchObject({ error: expect.stringMatching(/Elegí cómo se devuelve/) })
  })
  it('ya salió ⛔; empaquetado sólo frena «Sin stock»', () => {
    expect(frenoDeCancelar({ vuelta: 'a_recibir', motivo: 'arrepentimiento' })).toBe('El pedido ya salió.')
    expect(frenoDeCancelar({ vuelta: 'a_desarmar', motivo: 'sin_stock' })).toBe('Empaquetado: desempaquetar primero.')
    expect(frenoDeCancelar({ vuelta: 'a_desarmar', motivo: 'duplicado' })).toBeNull()
    expect(frenoDeCancelar({ vuelta: 'ya', motivo: 'sin_stock' })).toBeNull()
  })
  it('el ajuste resta lo que QUEDA de cada línea marcada', () => {
    const lineas = [{ id: L1, product_id: '10', size_id: '2', quedan: 2 }, { id: L2, product_id: '11', size_id: '3', quedan: 0 }]
    expect(renglonesSinStock(lineas, [L1])).toEqual({ renglones: [{ product_id: 10, size_id: 2, cantidad: -2 }] })
    expect(renglonesSinStock(lineas, [L2])).toEqual({ error: 'Ese producto no está en la venta.' })
  })
  it('pendiente de devolución: sólo Tienda Nube y plata', () => {
    expect(quedaPendienteDeDevolucion({ origen: 'tn', devolucion: { forma: 'plata', monto: 100 } })).toBe(true)
    expect(quedaPendienteDeDevolucion({ origen: 'tn', devolucion: { forma: 'saldo', monto: 100 } })).toBe(false)
    expect(quedaPendienteDeDevolucion({ origen: 'caja', devolucion: { forma: 'plata', monto: 100 } })).toBe(false)
    expect(quedaPendienteDeDevolucion({ origen: 'tn', devolucion: { forma: 'plata', monto: 0 } })).toBe(false)
  })
})

// La #32822 (pedido 7722, TOP SQUARE, Zattia): un producto, a preparar, cobrada por Pago Nube.
let estadoTN: string | null
let filasML: Record<string, unknown>[] = []
let venta: Record<string, unknown> | null
const sqls: string[] = []
const pg = {
  query: vi.fn(async (sql: string, p: unknown[] = []) => {
    sqls.push(sql)
    if (sql.includes('insert into venta_devolucion_pendiente')) return { rowCount: 1, rows: [] }
    if (sql.includes('from venta where id')) return { rows: venta ? [venta] : [] }
    if (sql.includes("to_regclass('logistica_pedido')")) return { rows: [{ hay: true }] }
    if (sql.includes('from logistica_pedido')) return { rows: filasML }
    if (sql.includes('from tn_orden')) return { rows: [{ numero: '7722', estado: estadoTN }] }
    if (sql.includes('from venta_linea l')) return { rows: [{ id: L1, product_id: '433', size_id: '7', quedan: 1 }] }
    if (sql.includes('to_regclass')) return { rows: [{ hay: true }] }
    if (sql.includes('from stock_movimiento')) return { rows: [{ deposito: 'local', n: 0 }, { deposito: 'deposito', n: 2 }] }
    if (sql.includes('from variante where')) return { rows: [{ sku: 'RTO-0433-CT' }] }
    if (sql.includes('update venta_devolucion_pendiente')) return { rows: p[0] === V ? [{ monto: 46791 }] : [] }
    if (sql.includes('select registrada_en from venta_devolucion_pendiente')) return { rows: [] }
    return { rows: [] }
  }),
}
const anular = vi.fn()
// La Agenda (agenda_items): una consulta encadenada mínima, filtrando por `datos->devolucionPendiente->>ventaId` y `activo`.
type Fila = { id: string, activo: boolean, cuerpo?: string, datos: { devolucionPendiente?: { ventaId?: string } }, [k: string]: unknown }
let agenda: Fila[] = []
const campo = (f: Fila, c: string) => (c === 'activo' ? f.activo : f.datos?.devolucionPendiente?.ventaId)
const consulta = (cambio?: Record<string, unknown>) => {
  const filtros: Array<[string, unknown]> = []
  const correr = () => {
    const xs = agenda.filter((f) => filtros.every(([c, v]) => campo(f, c) === v))
    if (cambio) xs.forEach((f) => Object.assign(f, cambio))
    return { data: xs.map((f) => ({ id: f.id })), error: null }
  }
  type Q = { eq: (c: string, v: unknown) => Q, select: () => Q, then: (ok: (x: unknown) => unknown) => Promise<unknown> }
  const q: Q = { eq: (c: string, v: unknown) => { filtros.push([c, v]); return q }, select: () => q, then: (ok: (x: unknown) => unknown) => Promise.resolve(correr()).then(ok) }
  return q
}
const supabase = () => ({
  from: (tabla: string) => (tabla === 'agenda_items'
    ? { select: () => consulta(), update: (c: Record<string, unknown>) => consulta(c), insert: async (f: Fila) => { agenda.push(f); return { error: null } } }
    : {
      select: () => ({ eq: (_c: string, v: string) => ({ maybeSingle: async () => ({ data: h.alertas.find((a) => a.clave === v) ?? null }) }) }),
      upsert: async (fila: Record<string, unknown>) => { h.alertas.push(fila); return { error: null } },
    }),
})
const deps = { conMotor: async (_m: string, _q: string, fn: (p: typeof pg) => unknown) => fn(pg), anular, supabase }
const pedir = (o: Record<string, unknown> = {}) => cancelarVentaPropia({ marca: 'zattia', usuario: 'Gise', body: { ventaId: V, motivo: 'sin_stock', sinStock: [L1], devolucion: { forma: 'plata' }, ...o } }, deps)

beforeEach(() => {
  estadoTN = 'a_preparar'
  venta = { id: V, numero: '32822', marca: 'zattia', origen: 'tn', origen_ref: 'zattia:1234', deposito: 'local', estado: 'confirmada' }
  sqls.length = 0
  h.alertas = []
  agenda = []
  h.ajuste.mockReset().mockResolvedValue({ ok: true, ajuste: { numero: 81 } })
  h.tareas.mockClear()
  h.incidencia.mockReset()
  h.enDeposito.mockReset().mockResolvedValue({ numero: 90, deposito: 'deposito' })
  anular.mockReset().mockResolvedValue({ ok: true, vuelta: 'ya', devolucion: { forma: 'plata', monto: 46791, pagos: [{ medio: 'pagonube', monto: 46791 }] }, saldo: null, ncPendiente: false })
})

describe('cancelar (el servidor)', () => {
  it('viene de un «Producto no encontrado» (Bruno 29-dic): cancela con «Sin stock», ajusta en el Depósito, ⛔ en el Local ni abre la alerta', async () => {
    h.incidencia.mockResolvedValue({ estado: 'abierta', productos: [{ product_id: 433, size_id: 7, estado: 'falta' }] })
    const r = await pedir({ noEncontrado: true })
    expect(anular).toHaveBeenCalled()
    expect(h.ajuste).not.toHaveBeenCalled()
    expect(h.enDeposito).toHaveBeenCalledWith(expect.objectContaining({ linea: 'zattia', ref: `cancelar:${V}`, salen: [expect.objectContaining({ product_id: 433, size_id: 7 })] }), deps)
    expect(h.alertas).toHaveLength(0)
    expect(r).toMatchObject({ ok: true, ajuste: null, ajusteDeposito: { numero: 90 }, pendiente: { monto: 46791 } })
  })
  it('si ⛔ se puede confirmar el «no encontrado», ⛔ se cancela', async () => {
    h.incidencia.mockRejectedValue(new Error('caída'))
    expect(await pedir({ noEncontrado: true })).toMatchObject({ status: 503 })
    expect(anular).not.toHaveBeenCalled()
  })

  it('el top square: anula con «Sin stock», ajusta −1 en el Local, abre la alerta y deja la plata pendiente', async () => {
    const r = await pedir()
    expect(anular).toHaveBeenCalledWith({ marca: 'zattia', usuario: 'Gise', body: { ventaId: V, motivo: 'Sin stock', devolucion: { forma: 'plata' } } })
    expect(h.ajuste).toHaveBeenCalledWith(pg, expect.objectContaining({ linea: 'zattia', deposito: 'local', ref: `cancelar-sin-stock:${V}`,
      detalle: 'Sin stock: venta #32822', faltan: [{ product_id: 433, size_id: 7, cantidad: 1 }] }))
    expect(h.alertas).toHaveLength(1)
    expect(h.alertas[0]).toMatchObject({ tipo: 'alerta-stock', linea: 'zattia' })
    expect(r).toMatchObject({ ok: true, ajuste: { numero: 81 }, pendiente: { monto: 46791 }, tiendaNube: true })
    expect(sqls.some((s) => s.includes('insert into venta_devolucion_pendiente'))).toBe(true)
  })
  it('22-dic, Mercado Libre: despachada ⛔ se cancela aunque el pedido ya figure cancelado', async () => {
    venta = { ...venta, origen: 'ml', origen_ref: 'ml:2000016' }
    filasML = [{ estado: 'cancelled', eventos: [{ status: 'dispatched', at: '2026-12-01T10:00:00Z' }, { status: 'cancelled', at: '2026-12-02T10:00:00Z' }], actualizado_en: '2026-12-02T10:00:00Z' }]
    expect(await pedir({ motivo: 'arrepentimiento', sinStock: [] })).toEqual({ status: 409, error: 'El pedido ya salió.' })
  })
  it('ya salió: ⛔ anula nada', async () => {
    estadoTN = 'entregado'
    expect(await pedir({ motivo: 'arrepentimiento', sinStock: [] })).toEqual({ status: 409, error: 'El pedido ya salió.' })
    expect(anular).not.toHaveBeenCalled()
  })
  it('empaquetado con «Sin stock»: ⛔ anula nada', async () => {
    estadoTN = 'listo'
    expect(await pedir()).toEqual({ status: 409, error: 'Empaquetado: desempaquetar primero.' })
    expect(anular).not.toHaveBeenCalled()
  })
  it('Arrepentimiento: ⛔ ajuste ni alerta', async () => {
    const r = await pedir({ motivo: 'arrepentimiento', sinStock: [] })
    expect(h.ajuste).not.toHaveBeenCalled()
    expect(h.alertas).toHaveLength(0)
    expect(r).toMatchObject({ ajuste: null, alertas: [], pendiente: { monto: 46791 } })
  })
  it('saldo a favor ⇒ ⛔ queda pendiente; una venta de la Caja tampoco', async () => {
    anular.mockResolvedValue({ ok: true, vuelta: 'ya', devolucion: { forma: 'saldo', monto: 46791, pagos: [] }, saldo: 46791, ncPendiente: false })
    expect((await pedir({ motivo: 'duplicado', sinStock: [], devolucion: { forma: 'saldo' } })).pendiente).toBeNull()
    venta = { ...venta, origen: 'caja', origen_ref: null }
    anular.mockResolvedValue({ ok: true, vuelta: 'ya', devolucion: { forma: 'plata', monto: 100, pagos: [] }, saldo: null, ncPendiente: false })
    expect((await pedir({ motivo: 'duplicado', sinStock: [] })).pendiente).toBeNull()
  })
  it('sin la tabla de pendientes, una de Tienda Nube con plata ⛔ se cancela', async () => {
    const q = pg.query.getMockImplementation()!
    pg.query.mockImplementation(async (sql: string, p?: unknown[]) => (sql.includes('to_regclass') ? { rows: [{ hay: false }] } : q(sql, p)))
    expect(await pedir()).toEqual({ status: 409, error: 'Todavía no disponible.' })
    expect(anular).not.toHaveBeenCalled()
    pg.query.mockImplementation(q)
  })
  it('si la anulación falla, ⛔ se ajusta nada', async () => {
    anular.mockResolvedValue({ status: 409, error: 'Tiene un cambio: primero se anula el cambio.' })
    expect(await pedir()).toEqual({ status: 409, error: 'Tiene un cambio: primero se anula el cambio.' })
    expect(h.ajuste).not.toHaveBeenCalled()
  })
  it('el producto ya estaba en 0 (lo vendió otra venta): sin ajuste, ⛔ error, y la alerta se mira igual', async () => {
    h.ajuste.mockResolvedValue({ ok: true, ajuste: null })
    const r = await pedir()
    expect(r).toMatchObject({ ok: true, ajuste: null })
    expect(h.alertas).toHaveLength(1)
  })
  it('si el ajuste falla, la venta YA está cancelada: se dice', async () => {
    h.ajuste.mockResolvedValue({ ok: false, error: { codigo: 'X', mensaje: 'Sin permiso' } })
    expect(await pedir()).toMatchObject({ ok: true, ajuste: { error: 'Sin permiso' }, alertas: [] })
  })
})

describe('la tarea de Administración (Bruno 14-dic)', () => {
  it('cancelar con la plata pendiente le abre UNA tarea; registrar la devolución la termina', async () => {
    await pedir()
    expect(agenda).toHaveLength(1)
    expect(agenda[0]).toMatchObject({ clase: 'pendiente', activo: true, destino: { tipo: 'roles', roles: ['administracion'] }, marcas: [],
      titulo: 'Devolver la plata: Tienda Nube #7722 · $ 46.791 · Zattia', datos: { arrastra: true, devolucionPendiente: { marca: 'zattia', ventaId: V } } })
    expect(agenda[0].cuerpo).toContain('Cancelá el pedido #7722 en Tienda Nube y devolvé $ 46.791 (Pago Nube) ahí.')
    expect(agenda[0].cuerpo).toContain('«Registrar devolución»')
    expect(await registrarDevolucionPropia({ marca: 'zattia', usuario: 'Lore', body: { ventaId: V } }, deps)).toEqual({ ok: true, monto: 46791 })
    expect(agenda[0].activo).toBe(false)
  })
  it('saldo a favor ⇒ ⛔ tarea', async () => {
    anular.mockResolvedValue({ ok: true, vuelta: 'ya', devolucion: { forma: 'saldo', monto: 46791 }, saldo: 46791, ncPendiente: false })
    await pedir({ devolucion: { forma: 'saldo' } })
    expect(agenda).toHaveLength(0)
  })
  it('si la Agenda falla, la venta YA está cancelada y pendiente: se dice', async () => {
    const r = await cancelarVentaPropia({ marca: 'zattia', usuario: 'Gise', body: { ventaId: V, motivo: 'arrepentimiento', devolucion: { forma: 'plata' } } },
      { ...deps, supabase: () => ({ from: () => { throw new Error('caída') } }) })
    expect(r).toMatchObject({ ok: true, pendiente: { monto: 46791, tarea: { error: 'No se pudo crear la tarea de Administración.' } } })
  })
})

describe('registrar la devolución', () => {
  it('una vez: la pendiente pasa a registrada; otra venta ⛔ tiene', async () => {
    expect(await registrarDevolucionPropia({ marca: 'zattia', usuario: 'Lore', body: { ventaId: V } }, deps)).toEqual({ ok: true, monto: 46791 })
    expect(await registrarDevolucionPropia({ marca: 'zattia', usuario: 'Lore', body: { ventaId: '00000000-0000-0000-0000-0000000000cc' } }, deps)).toEqual({ status: 404, error: 'No tiene devolución pendiente.' })
  })
  it('la lista: sin la tabla, ninguna', async () => {
    const sb = { from: () => ({ select: () => ({ is: async () => ({ error: { message: 'no existe' }, data: null }) }) }) }
    expect((await devolucionesPendientes(sb)).size).toBe(0)
  })
})
