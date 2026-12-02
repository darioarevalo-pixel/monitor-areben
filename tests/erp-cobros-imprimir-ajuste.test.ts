/**
 * Ventas › el $ y la impresora abren MODAL, y el ajuste desde el local con PIN (Bruno 2-dic; diseño aprobado
 * https://claude.ai/artifact/8T5ZqiB4ivD4XJjgF2vgsr). El servidor: cobrar un pedido de TN, leer los cobros de una venta y
 * ajustar el Local con el PIN de quien lo hace. El motor (`cobrarPedidoTN`) tiene su prueba contra Postgres en `areben-motor`.
 */
import { describe, expect, it, vi } from 'vitest'
import { cobrarPedidoErp, cobrosDeVentaErp } from '../api/_erp-ventas.js'
import { ajustarLocalErp, usuarioDePin } from '../api/_erp-ajustes.js'
import { permisoErpDe, puedeErp } from '../lib/permisos.core.js'

const PEDIDO = 'tn:stunned:1840000168'
const CUENTA = '00000000-0000-0000-0000-00000000000a'
const db = (numero: number | null) => ({ query: vi.fn(async () => ({ rows: numero == null ? [] : [{ numero }] })) })

describe('cobrar un pedido de Tiendanube desde el modal', () => {
  it('🔑 manda el número del pedido, la cuenta, «sin envío», quién cobra y una clave propia', async () => {
    const cobrarPedidoTN = vi.fn(async () => ({ ok: true, ya: false, venta_id: 'v1', numero: 51, total: 74664 }))
    const r = await cobrarPedidoErp({ marca: 'zattia', body: { pedido: PEDIDO, cuenta: CUENTA, sinEnvio: true, ref: 'abcdef12-3456' }, usuario: 'lucia' }, { db: db(168), entrega: { cobrarPedidoTN } })
    expect(r).toEqual({ ok: true, ventaId: 'v1', numero: 51, total: 74664, yaExistia: false })
    expect(cobrarPedidoTN).toHaveBeenCalledWith(expect.objectContaining({ tienda: 'stunned', pedido: 168, cuenta: CUENTA, sinEnvio: true, usuario: 'lucia', ref: 'erp-pedido:abcdef12-3456' }))
  })

  it('«sin envío» sólo con `true` (⛔ un texto); lo que el motor rechaza vuelve con su motivo', async () => {
    const cobrarPedidoTN = vi.fn(async () => ({ ok: false, error: { codigo: 'YA_COBRADO', mensaje: 'El pedido #168 ya tiene su venta' } }))
    const r = await cobrarPedidoErp({ marca: 'zattia', body: { pedido: PEDIDO, cuenta: CUENTA, sinEnvio: 'si', ref: 'abcdef12-3456' }, usuario: 'lucia' }, { db: db(168), entrega: { cobrarPedidoTN } })
    expect(cobrarPedidoTN).toHaveBeenCalledWith(expect.objectContaining({ sinEnvio: false }))
    expect(r).toEqual({ status: 409, error: 'El pedido #168 ya tiene su venta (YA_COBRADO)' })
  })

  it('se frena antes del motor: pedido mal escrito, sin cuenta, sin clave, pedido que ⛔ está', async () => {
    const cobrarPedidoTN = vi.fn()
    const deps = { db: db(168), entrega: { cobrarPedidoTN } }
    expect((await cobrarPedidoErp({ marca: 'zattia', body: { pedido: 'v1', cuenta: CUENTA, ref: 'abcdef12' }, usuario: 'x' }, deps)).status).toBe(400)
    expect((await cobrarPedidoErp({ marca: 'zattia', body: { pedido: PEDIDO, cuenta: '', ref: 'abcdef12' }, usuario: 'x' }, deps)).error).toBe('Elegí la cuenta.')
    expect((await cobrarPedidoErp({ marca: 'zattia', body: { pedido: PEDIDO, cuenta: CUENTA }, usuario: 'x' }, deps)).status).toBe(400)
    expect((await cobrarPedidoErp({ marca: 'zattia', body: { pedido: PEDIDO, cuenta: CUENTA, ref: 'abcdef12' }, usuario: 'x' }, { ...deps, db: db(null) })).status).toBe(404)
    expect(cobrarPedidoTN).not.toHaveBeenCalled()
  })
})

/** Un supabase-js de mentira: cada tabla contesta lo suyo, y anota los filtros. */
function sb(tablas: Record<string, unknown[]>) {
  const filtros: string[] = []
  const desde = (t: string) => {
    const q: Record<string, unknown> = {}
    const listo = { data: tablas[t] ?? [], error: null }
    for (const f of ['select', 'eq', 'in', 'order', 'contains']) q[f] = (...a: unknown[]) => { filtros.push(`${t}.${f}:${JSON.stringify(a)}`); return q }
    q.maybeSingle = async () => ({ data: (tablas[t] ?? [])[0] ?? null, error: null })
    q.then = (ok: (x: unknown) => unknown) => Promise.resolve(listo).then(ok)
    return q
  }
  return { from: desde, filtros }
}

describe('leer los cobros del modal', () => {
  it('un PEDIDO: productos · descuento · envío · total, si retira, y sólo las cuentas de plata que entra', async () => {
    const s = sb({
      tn_orden: [{ numero: 168, subtotal: '82960', descuento: '8296', envio: '8842', total: '83506', status: 'open', payment_status: 'pending', envio_tipo: 'pickup' }],
      cuenta_cobro: [{ id: 'e', nombre: 'Efectivo', medio: 'efectivo' }, { id: 'c', nombre: 'Cuenta corriente', medio: 'cuenta' }, { id: 't', nombre: 'Transferencia', medio: 'transferencia', activa: false }],
    })
    const r = await cobrosDeVentaErp({ marca: 'zattia', id: PEDIDO }, { sb: s })
    expect(r).toEqual({ pedido: { numero: 168, subtotal: 82960, descuento: 8296, envio: 8842, total: 83506, retira: true }, cuentas: [{ id: 'e', nombre: 'Efectivo', medio: 'efectivo' }] })
    expect(s.filtros).toContain('tn_orden.eq:["tienda","stunned"]')
  })

  it('una VENTA: los pagos imputados a ESA venta (su parte), ⛔ los anulados, con cuenta y responsable', async () => {
    const V = '11111111-2222-3333-4444-555555555555'
    const s = sb({
      cuenta_movimiento: [
        { ref: 'erp-cobro:a', monto: -30000, cuenta_cobro_id: 'e', usuario: 'lucia', ocurrida_en: '2026-12-02T17:40:00Z', detalle: { imputar: [{ venta_id: V, monto: 20000 }] } },
        { ref: 'erp-cobro:b', monto: -5000, cuenta_cobro_id: 'e', usuario: 'ana', ocurrida_en: '2026-12-02T18:00:00Z', detalle: { imputar: [{ venta_id: V, monto: 5000 }] } },
      ],
      cuenta_cobro: [{ id: 'e', nombre: 'Efectivo' }],
    })
    // La 2ª lectura de `cuenta_movimiento` (las anulaciones) devuelve la misma tabla: se arma a mano la que anula `b`.
    const desde = s.from
    let n = 0
    s.from = (t: string) => (t === 'cuenta_movimiento' && n++ === 1 ? sb({ x: [{ ref: 'erp-cobro:b:anulacion' }] }).from('x') : desde(t))
    const r = await cobrosDeVentaErp({ marca: 'bdi', id: V }, { sb: s })
    expect(r).toEqual({ cobros: [{ fecha: '2026-12-02T17:40:00Z', cuenta: 'Efectivo', usuario: 'lucia', monto: 20000 }] })
  })
})

describe('ajustar el Local con el PIN de quien lo hace', () => {
  const motor = { renglones: [{ producto: '1', talle: '10', sku: 'Z-M', barcode: null, cantidad: -1 }] }
  const body = { linea: 'zattia', deposito: 'local', motivo: 'fallado', detalle: '', ...motor, persona: 'Lucia', pin: '1234' }

  it('⛔ otra ubicación que el Local, ⛔ más de un producto, y el PIN malo frena antes de escribir', async () => {
    const conMotor = vi.fn()
    const autorizarConPin = vi.fn(async () => ({ status: 403, error: 'PIN incorrecto', codigo: 'PIN_INCORRECTO', quedan: 4 }))
    expect((await ajustarLocalErp({ body: { ...body, deposito: 'deposito' }, aprobar: true }, { conMotor, autorizarConPin })).status).toBe(400)
    expect((await ajustarLocalErp({ body: { ...body, renglones: [...motor.renglones, ...motor.renglones] }, aprobar: true }, { conMotor, autorizarConPin })).error).toBe('Un producto por vez.')
    expect(await ajustarLocalErp({ body, aprobar: true }, { conMotor, autorizarConPin })).toMatchObject({ status: 403, codigo: 'PIN_INCORRECTO' })
    expect(autorizarConPin).toHaveBeenCalledWith({ marca: 'zattia', persona: 'Lucia', pin: '1234' }, expect.anything())
    // Sólo se leyó quién tiene PIN; ⛔ se abrió la escritura de ajustes.
    expect(conMotor).not.toHaveBeenCalledWith('zattia', 'Los ajustes', expect.anything())
  })

  it('🔑 «Camila» (Bruno 2-dic: le daba erróneo) → `camilaquintana`, la ÚNICA con PIN que empieza así; dos o ninguno ⇒ lo escrito', async () => {
    const conMotor = async (_b: string, _q: string, fn: (db: unknown) => unknown) => fn({ query: async () => ({ rows: [{ usuario: 'camilaquintana' }, { usuario: 'josefinabatter' }, { usuario: 'josefinaperez' }, { usuario: 'bruno arevalo' }] }) })
    expect(await usuarioDePin('zattia', 'Camila', conMotor)).toBe('camilaquintana')
    expect(await usuarioDePin('zattia', ' Camila Quintana ', conMotor)).toBe('camilaquintana')
    expect(await usuarioDePin('zattia', 'Bruno Arévalo', conMotor)).toBe('bruno arevalo')
    expect(await usuarioDePin('zattia', 'Josefina', conMotor)).toBe('Josefina')
    expect(await usuarioDePin('zattia', 'Lucía', conMotor)).toBe('Lucía')
  })

  it('🔑 el nombre en vez del USUARIO («Camila» ⛔ `camilaquintana`): lo dice', async () => {
    const autorizarConPin = vi.fn(async () => ({ status: 400, error: 'Esa persona no tiene PIN: lo fija un Admin', codigo: 'SIN_PIN' }))
    const r = await ajustarLocalErp({ body: { ...body, persona: 'Camila' }, aprobar: true }, { conMotor: vi.fn(), autorizarConPin })
    expect(r).toMatchObject({ status: 400, codigo: 'SIN_PIN', error: 'No hay PIN para «Camila». Escribí tu nombre y apellido, o tu usuario del monitor.' })
  })

  it('🔑 con el PIN bueno el ajuste queda a nombre de ESA persona; con la aprobación prendida, pendiente', async () => {
    const autorizarConPin = vi.fn(async () => ({ autoriza: { usuario: 'lucia', motivo: 'pin_encargada' } }))
    const pg = { query: vi.fn() }
    const conMotor = vi.fn(async (_b: string, _q: string, fn: (pg: unknown) => unknown) => fn(pg))
    const m = await import('../motor/stock/ajuste.mjs')
    const crear = vi.spyOn(m, 'crearAjuste').mockResolvedValue({ ok: true, ajuste: { id: 'a1', numero: 77 }, renglones: [] } as never)
    const aprobar = vi.spyOn(m, 'aprobarAjuste').mockResolvedValue({ ok: true, ajuste: { numero: 77, estado: 'aplicado' }, movimientos: 1 } as never)
    try {
      const r = await ajustarLocalErp({ body, aprobar: true }, { conMotor, autorizarConPin })
      expect(r).toMatchObject({ ok: true, numero: 77, pendiente: false, responsable: 'lucia' })
      expect(crear).toHaveBeenCalledWith(pg, expect.objectContaining({ deposito: 'local', usuario: 'lucia', renglones: [expect.objectContaining({ cantidad: -1 })] }))
      expect(aprobar).toHaveBeenCalledWith(pg, { ajuste_id: 'a1', usuario: 'lucia' })
      aprobar.mockClear()
      expect(await ajustarLocalErp({ body, aprobar: false }, { conMotor, autorizarConPin })).toMatchObject({ ok: true, pendiente: true })
      expect(aprobar).not.toHaveBeenCalled()
    } finally { crear.mockRestore(); aprobar.mockRestore() }
  })
})

describe('los permisos', () => {
  const local = { name: 'zattialocal', admin: false, cuenta: null, acceso: { zattia: { erp: true } }, funcion: ['local'] }
  const consulta = { ...local, funcion: ['consulta'] }
  it('cobrar un pedido pide `cobrar`; leer los cobros, `ver`; ajustar el Local, `ajustar-local` (Local y Depósito)', () => {
    expect(permisoErpDe({ method: 'POST', accion: 'cobrar-pedido' })).toBe('cobrar')
    expect(permisoErpDe({ method: 'GET', vista: 'cobros-venta' })).toBe('ver')
    expect(permisoErpDe({ method: 'POST', accion: 'ajustar-local' })).toBe('ajustar-local')
    expect(puedeErp(local as never, 'zattia', 'ajustar-local')).toBe(true)
    expect(puedeErp(local as never, 'zattia', 'ajustar')).toBe(false)
    expect(puedeErp(consulta as never, 'zattia', 'ajustar-local')).toBe(false)
    // Quien ajusta cualquier ubicación (por su acceso propio) ajusta también el Local, con su PIN.
    expect(puedeErp({ ...consulta, acceso: { zattia: { erp: true, 'erp.ajustar': true } } } as never, 'zattia', 'ajustar-local')).toBe(true)
  })
})

describe('la venta que nace de cobrar un pedido (Bruno 2-dic, #168 de Stunned)', () => {
  it('cobrada en el local SIN envío dice «retira» aunque en TN el pedido sea con envío', async () => {
    const { filaCruda } = await import('../api/_erp-ventas.js')
    const a = { deVenta: () => null, orden: () => ({ numero: 168, estado: 'listo', envio_tipo: 'ship' }), facGn: () => null, erp: new Map(), vueltas: new Map(), pedido: () => null }
    const v = { id: 'v', numero: 120, origen: 'tn', marca: 'stunned', total: 74664, pagos: [], facturas: [] }
    expect(filaCruda({ ...v, detalle: { cobro_erp: { ref: 'x', retira_local: true } } } as never, a as never, new Map()).envioTipo).toBe('pickup')
    expect(filaCruda({ ...v, detalle: { cobro_erp: { ref: 'x' } } } as never, a as never, new Map()).envioTipo).toBe('ship')
  })
})
