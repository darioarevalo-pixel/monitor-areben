// LA DEVOLUCIÓN DE UNA COMPRA YA RECIBIDA (Bruno 21-dic-2026): la puerta del monitor (`api/_erp-devolucion.js`). Lo que guarda lo prueba el motor
// contra Postgres (`areben-motor/test/devolucion-compra-pg.mjs`); acá, lo que agrega el servidor: el permiso de cada paso, los costos sólo para
// los admins, la tarea de la Agenda al quedar la plata pendiente (y su cierre) y las filas del panel.
import { describe, expect, it, vi } from 'vitest'
import { accionDevolucion, datosDevolucion } from '@/api/_erp-devolucion.js'
import { permisoErpDe } from '@/lib/permisos.core.js'
import { devolucionSinCostos, filaDeDevolucion, pasosDevolucion, PENDIENTE_DEVOLUCION, recibidaCargada, tipoPorMonto } from '@/lib/erp/devolucion.core.js'
import { filaDeDevolucionCerrada } from '@/lib/erp/posventa.core.js'
import { tareaDeDevolucionCompra } from '@/lib/erp/tarea-devolucion.core.js'

const ID = '11111111-2222-4333-8444-555555555555', VENTA = '99999999-2222-4333-8444-555555555555'
const dev = (x: Record<string, unknown> = {}) => ({
  id: ID, marca: 'bdi', venta_id: VENTA, venta_numero: 33879, venta_cuando: '2026-11-19T19:38:16Z', pedido: '22638', cliente: 'Clienta', estado: 'pendiente', nota: 'No le gustó',
  medio: 'Pago Nube', respuesta: 'plata', vuelve: false, via: null, seguimiento: null, etiqueta_costo: null, etiqueta_en: null, recibido: null, cupon: null, devuelto: null,
  usuario: 'Local BDI', creado_en: '2026-12-21T12:00:00Z', actualizado_en: '2026-12-21T12:00:00Z',
  detalle: { recibida: '2026-11-26T15:00:00Z', cobro: { total: 20394 }, envio_costo: 5404 },
  lineas: [{ linea_id: 'l1', nombre: 'HALFTONE CASE · iPhone 16 Pro', cantidad: 1, pagado: 14990, lista: 14990, costo: 1456, sale: false }],
  numeros: { pagado: 14990, lista: 14990, costo: 1456, gana: 12000, sale: false, etiqueta: 7000, etiquetaMedida: false, sinCosto: [], cupon: { pct: 200, monto: 30000, cuesta: 3960 },
    vuelve: false, por: 'La etiqueta cuesta más que el producto.', ofrece: ['cupon', 'queda'], opciones: [{ k: 'cupon', t: 'Se queda + cupón', recibe: '', deja: 8040 }] },
  eventos: [{ que: 'solicitud', detalle: null, usuario: 'Local BDI', en: '2026-12-21T12:00:00Z' }], ...x,
})
/** Un `conMotor` de mentira: contesta lo que diría el motor, sin base. */
const conMotor = (r: unknown) => vi.fn(async () => r)
const pedir = (accion: string, puede: (v: string) => boolean, deps: Record<string, unknown>, numeros = false) =>
  accionDevolucion({ accion, body: { marca: 'bdi', id: ID, ref: 'r1', respuesta: 'plata' }, usuario: 'Local BDI', puede, numeros }, deps as never)

describe('la puerta de la devolución', () => {
  it('cada paso está nombrado con SU permiso en la puerta: recibir el del que recibe, la plata Administración', () => {
    expect(permisoErpDe({ method: 'POST', accion: 'devolucion-recibir' })).toBe('desarmar')
    expect(permisoErpDe({ method: 'POST', accion: 'devolucion-devuelta' })).toBe('revisar-falla')
    expect(permisoErpDe({ method: 'POST', accion: 'devolucion-revisar' })).toBe('revisar-falla')
    expect(permisoErpDe({ method: 'POST', accion: 'devolucion-crear' })).toBe('cambiar')
    expect(permisoErpDe({ method: 'GET', vista: 'devolucion' })).toBe('cambiar')
  })

  it('los costos salen sólo para los admins', async () => {
    const deps = { conMotor: conMotor({ ok: true, devolucion: dev() }), abrirTarea: vi.fn(), cerrarTarea: vi.fn() }
    const local = (await pedir('devolucion-cancelar', () => true, deps)) as { devolucion: ReturnType<typeof dev> }
    expect(local.devolucion.lineas[0].costo).toBeNull()
    expect(local.devolucion.numeros).toMatchObject({ costo: null, gana: null, opciones: [], vuelve: false, cupon: { monto: 30000, cuesta: null } })
    expect(local.devolucion.detalle).toEqual({ recibida: '2026-11-26T15:00:00Z' })
    const admin = (await pedir('devolucion-cancelar', () => true, deps, true)) as { devolucion: ReturnType<typeof dev> }
    expect(admin.devolucion.numeros.gana).toBe(12000)
  })

  it('al quedar «Pendiente de devolución de dinero» abre la tarea de Administración; la plata devuelta la cierra', async () => {
    const abrirTarea = vi.fn(), cerrarTarea = vi.fn()
    await pedir('devolucion-responder', () => true, { conMotor: conMotor({ ok: true, ya_existia: false, pasa: 'pendiente', devolucion: dev() }), abrirTarea, cerrarTarea })
    expect(abrirTarea).toHaveBeenCalledWith(expect.objectContaining({ ventaId: VENTA, numero: 33879, pedido: '22638', monto: 14990, medio: 'Pago Nube' }), expect.anything())
    // La ref repetida ⛔ abre otra.
    abrirTarea.mockClear()
    await pedir('devolucion-responder', () => true, { conMotor: conMotor({ ok: true, ya_existia: true, pasa: 'pendiente', devolucion: dev() }), abrirTarea, cerrarTarea })
    expect(abrirTarea).not.toHaveBeenCalled()
    await pedir('devolucion-devuelta', () => true, { conMotor: conMotor({ ok: true, ya_existia: false, devolucion: dev({ estado: 'devuelta' }) }), abrirTarea, cerrarTarea })
    expect(cerrarTarea).toHaveBeenCalledWith({ ventaId: VENTA }, expect.anything())
  })

  it('completa o parcial sale del monto, contra lo que se devuelve; lo que mande la ventana ⛔ cuenta (Bruno 22-dic, #7742)', async () => {
    const d = dev({ numeros: { ...dev().numeros, pagado: 53091 } })
    expect([53091, 53090.6, 53090, 30000].map((x) => tipoPorMonto(d, x))).toEqual(['completa', 'completa', 'parcial', 'parcial'])
    const guardar = async (monto: number, tipo: string) => {
      let dado: string | undefined
      const query = async (sql: string, p: unknown[] = []) => {
        if (/insert into devolucion_compra_evento/.test(sql)) dado = JSON.parse(String(p[2])).tipo
        if (/to_regclass/.test(sql)) return { rows: [{ hay: true }] }
        if (/for update/.test(sql)) return { rows: [{ id: ID }] }
        return { rows: /select d\.id::text, d\.marca/.test(sql) ? [d] : [] }
      }
      const r = await accionDevolucion({ accion: 'devolucion-devuelta', body: { marca: 'bdi', id: ID, ref: 'r', monto, tipo, forma: 'Mercado Pago' }, usuario: 'Bruno', puede: () => true },
        { conMotor: async (_m: string, _q: string, f: (pg: unknown) => unknown) => f({ query }), cerrarTarea: vi.fn() } as never)
      expect(r).toHaveProperty('devolucion')
      return dado
    }
    expect(await guardar(53091, 'parcial')).toBe('completa')
    expect(await guardar(30000, 'completa')).toBe('parcial')
  })

  it('un error del motor sale con su código', async () => {
    const r = await pedir('devolucion-cancelar', () => true, { conMotor: conMotor({ ok: false, error: { codigo: 'CERRADA', mensaje: 'Ya se recibió: no se cancela' } }) })
    expect(r).toEqual({ status: 409, error: 'Ya se recibió: no se cancela.', codigo: 'CERRADA' })
  })
})

describe('la devolución en las otras pantallas', () => {
  it('la tarea de la Agenda dice cuánto, por dónde y que el envío ⛔ se devuelve', () => {
    const t = tareaDeDevolucionCompra({ marca: 'bdi', ventaId: VENTA, numero: 33879, pedido: '22638', monto: 14990, medio: 'Pago Nube', usuario: 'Local BDI', motivo: null, hoy: '2026-12-21' })
    expect(t.titulo).toBe('Devolver la plata de una devolución: Tienda Nube #22638 · $ 14.990 · BDI')
    expect(t.cuerpo).toContain('Devolvé $ 14.990 por Pago Nube, sólo lo de los productos (el envío no)')
    expect(t.cuerpo).toContain('«Completar devolución»')
    expect(t.datos).toEqual({ arrastra: true, devolucionCompra: { marca: 'bdi', ventaId: VENTA } })
  })

  it('el panel: la abierta va a Administración con la plata pendiente; la cerrada dice cómo terminó', () => {
    const f = filaDeDevolucion(dev())
    expect(f).toMatchObject({ origen: 'devolucion', ref: 'Venta 33879', etapa: PENDIENTE_DEVOLUCION, responsable: 'administracion', pedido: '22638' })
    expect(filaDeDevolucionCerrada(dev({ estado: 'devuelta', devuelto: { tipo: 'parcial', monto: 10000, forma: 'Pago Nube', en: '' } }))).toMatchObject({ estado: 'cerrada', etapa: 'Devolución parcial completada' })
    expect(filaDeDevolucionCerrada(dev({ estado: 'cancelada' }))).toMatchObject({ etapa: 'Devolución cancelada' })
  })

  it('sin costos la tarjeta sigue sabiendo si vuelve (los pasos ⛔ dependen del costo)', () => {
    const d = devolucionSinCostos(dev({ estado: 'vuelve', vuelve: true, via: 'correo', numeros: { ...dev().numeros, vuelve: true } }))
    expect(pasosDevolucion(d).map((p: { k: string }) => p.k)).toEqual(['solicitud', 'propuesta', 'respuesta', 'etiqueta', 'recibir', 'devolucion'])
  })
})

describe('la clienta ya lo tiene y Tienda Nube no lo sabe (Bruno 22-dic, #7742: cadetería, quedó empaquetado)', () => {
  const ahora = Date.parse('2026-12-22T15:00:00Z'), LINEA = '8efd6094-a8c8-4dd2-8a64-c4d19414cc55'
  /** La base de mentira: contesta la venta con ese estado de Tienda Nube, sin devoluciones. Guarda lo que se intenta insertar. */
  const base = (estado_tn: string, venta: Record<string, unknown> = {}) => {
    const escrito: unknown[][] = []
    const query = async (sql: string, p: unknown[] = []) => {
      if (/insert into devolucion_compra /.test(sql)) escrito.push(p)
      if (/string_agg/.test(sql)) return { rows: [{ id: VENTA, marca: 'zattia', numero: 32843, estado: 'confirmada', tipo: 'venta', origen: 'tn', ocurrida_en: new Date('2026-12-14T13:22:09Z'), subtotal: 58990, total: 53091, tienda: 'zattia', tn_id: '1', numero_tn: '7742', estado_tn, envio_tipo: 'ship', envio: 0, envio_costo: 0, medio: 'Mercado Pago', ...venta }] }
      if (/coalesce\(p\.nombre/.test(sql)) return { rows: [{ id: LINEA, n: 1, nombre: 'SWEATER', talle: 'BEIGE', cantidad: 1, precio: 58990, importe: 58990, costo: 25455, online: 58990, quedan: 1 }] }
      if (/to_regclass/.test(sql)) return { rows: [{ hay: false }] }
      return { rows: /coalesce\(sum\(monto\)/.test(sql) ? [{ total: 53091, comision: 0 }] : [] }
    }
    return { escrito, deps: { env: {}, ahora: () => ahora, conMotor: async (_m: string, _q: string, f: (pg: unknown) => unknown) => f({ query }) } }
  }
  const leer = (estado: string, venta?: Record<string, unknown>) => datosDevolucion({ marca: 'zattia', id: VENTA }, base(estado, venta).deps as never) as Promise<Record<string, unknown>>
  const crear = (estado: string, recibida?: string) => accionDevolucion({ accion: 'devolucion-crear', body: { marca: 'zattia', ventaId: VENTA, ref: 'r', lineas: [LINEA], recibida }, usuario: 'Local', puede: () => true }, base(estado).deps as never) as Promise<Record<string, unknown>>

  it('empaquetado o enviado: pide confirmar, ⛔ frena', async () => {
    for (const e of ['listo', 'despachado']) expect(await leer(e)).toMatchObject({ freno: null, confirmar: true, recibida: null })
  })
  it('sin empaquetar, sin pagar o cancelado sigue frenado; la venta anulada también', async () => {
    for (const e of ['pedido', 'a_preparar', 'en_preparacion', 'cancelado']) expect((await leer(e)).freno).toBe('El pedido todavía no está entregado.')
    expect((await leer('listo', { estado: 'anulada' })).freno).toBe('La venta está anulada.')
  })
  it('crear sin la fecha, o con una que no puede ser, no pasa', async () => {
    expect(await crear('listo')).toMatchObject({ status: 400, error: 'Falta la fecha en que la recibió.' })
    expect(await crear('listo', '2026-12-23')).toMatchObject({ status: 400 })
    expect(await crear('listo', '2026-12-13')).toMatchObject({ status: 400 })
    expect(await crear('cancelado', '2026-12-16')).toMatchObject({ status: 409, codigo: 'FRENO' })
    // Con la fecha pasa el control y llega al motor (acá, sin la tabla).
    expect(await crear('listo', '2026-12-16')).toMatchObject({ codigo: 'FALTA_LA_TABLA' })
  })
  it('la fecha es un día de Argentina, desde la compra hasta hoy', () => {
    const x = { venta: '2026-12-14T13:22:09Z', ahora }
    expect(recibidaCargada('2026-12-14', x).recibida).toBe('2026-12-14T15:00:00.000Z')
    expect(recibidaCargada('2026-12-22', x).error).toBeNull()
    for (const mal of ['2026-02-31', '', null, '16/12/2026']) expect(recibidaCargada(mal, x).recibida).toBeNull()
  })
})
