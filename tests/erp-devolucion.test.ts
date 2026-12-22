// LA DEVOLUCIÓN DE UNA COMPRA YA RECIBIDA (Bruno 21-dic-2026): la puerta del monitor (`api/_erp-devolucion.js`). Lo que guarda lo prueba el motor
// contra Postgres (`areben-motor/test/devolucion-compra-pg.mjs`); acá, lo que agrega el servidor: el permiso de cada paso, los costos sólo para
// los admins, la tarea de la Agenda al quedar la plata pendiente (y su cierre) y las filas del panel.
import { describe, expect, it, vi } from 'vitest'
import { accionDevolucion } from '@/api/_erp-devolucion.js'
import { permisoErpDe } from '@/lib/permisos.core.js'
import { devolucionSinCostos, filaDeDevolucion, pasosDevolucion, PENDIENTE_DEVOLUCION } from '@/lib/erp/devolucion.core.js'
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
