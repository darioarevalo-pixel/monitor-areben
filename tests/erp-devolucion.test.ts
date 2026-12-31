// LA DEVOLUCIÓN DE UNA COMPRA YA RECIBIDA (Bruno 21-dic-2026): la puerta del monitor (`api/_erp-devolucion.js`). Lo que guarda lo prueba el motor
// contra Postgres (`areben-motor/test/devolucion-compra-pg.mjs`); acá, lo que agrega el servidor: el permiso de cada paso, los costos sólo para
// los admins, la tarea de la Agenda al quedar la plata pendiente (y su cierre) y las filas del panel.
import { describe, expect, it, vi } from 'vitest'
import { accionDevolucion, datosDevolucion } from '@/api/_erp-devolucion.js'
import { permisoErpDe } from '@/lib/permisos.core.js'
import { botonDevolucion, devolucionSinCostos, filaDeDevolucion, hechosDeDevolucion, mensajeDevolucion, pasosDevolucion, PENDIENTE_DEVOLUCION, recibidaCargada, tipoPorMonto, veDevolucion } from '@/lib/erp/devolucion.core.js'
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
    expect(permisoErpDe({ method: 'POST', accion: 'devolucion-reenviar' })).toBe('desarmar')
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

  it('«Reenviar sin devolver» sigue abierta, de quien tiene el producto, hasta que sale (Bruno 22-dic)', () => {
    const recibido = { donde: 'deposito', como: 'usado', decision: 'reenviar', nota: 'manchada' }
    const eventos = ['solicitud', 'propuesta', 'respuesta', 'etiqueta', 'recibida'].map((que) => ({ que, detalle: null, usuario: 'Local BDI', en: '2026-12-21T12:00:00Z' }))
    const d = dev({ estado: 'reenviar', vuelve: true, via: 'correo', recibido, eventos })
    expect(botonDevolucion(d)).toEqual({ abre: 'reenviar', t: 'Reenviar', pide: 'desarmar' })
    expect(filaDeDevolucion(d)).toMatchObject({ estado: 'abierta', etapa: 'Reenviar', responsable: 'deposito' })
    expect(filaDeDevolucion(dev({ estado: 'reenviar', recibido: { ...recibido, donde: 'local' } })).responsable).toBe('local')
    const salio = dev({ ...d, estado: 'reenviada', eventos: [...d.eventos, { que: 'reenviada', detalle: { via: 'correo', codigo: 'HC-2-AR', costo: 7000 }, usuario: 'Depósito', en: '2026-12-22T12:00:00Z' }] })
    expect(botonDevolucion(salio)).toBeNull()
    expect(pasosDevolucion(salio).at(-1)).toMatchObject({ t: 'Reenviado', ok: true })
    expect(filaDeDevolucionCerrada(salio)).toMatchObject({ estado: 'cerrada', etapa: 'Reenviado sin devolver' })
    expect(hechosDeDevolucion([salio]).at(-1)).toMatchObject({ titulo: 'Devolución · Reenviado', detalle: 'Correo Argentino · HC-2-AR · Costo $ 7.000 · Depósito' })
    expect(mensajeDevolucion('reenvio', { nombre: 'Ana Paz', marca: 'bdi', via: 'correo', codigo: 'HC-2-AR' })).toContain('HC-2-AR')
    expect(mensajeDevolucion('reenvio', { nombre: 'Ana Paz', marca: 'bdi', via: 'local' })).toContain('retirar tu funda')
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

  it('el promocional y el conjunto salen de lo guardado, ⛔ de lo cobrado (Bruno 22-dic, #7856)', async () => {
    const deps = (l: Record<string, unknown>[], detalle: unknown = null) => { const b = base('entregado', { detalle, subtotal: 54990, total: 54990 }); return { ...b.deps, conMotor: async (_m: string, _q: string, f: (pg: unknown) => unknown) => f({ query: async (s: string, p?: unknown[]) => (/coalesce\(p\.nombre/.test(s) ? { rows: l } : (b.deps.conMotor('', '', (pg) => (pg as { query: (s: string, p?: unknown[]) => unknown }).query(s, p)))) }) } }
    const pieza = (id: string, nombre: string, product_id: string, precio: number, online: number, promocional = online) => ({ id, n: 1, nombre, talle: 'M', product_id, size_id: '1', cantidad: 1, precio, importe: precio, costo: 5000, online, promocional, quedan: 1 })
    const bikini = [pieza('a', 'CORPIÑO', '1', 22930.54, 29490), pieza('b', 'BOMBACHA', '2', 32059.46, 25490)]
    const conj = { tn: { conjuntos: [{ nombre: 'BIKINI JULIET', cantidad: 1, piezas: [{ product_id: 1, size_id: 1, cantidad: 1 }, { product_id: 2, size_id: 1, cantidad: 1 }] }] } }
    const d = (await datosDevolucion({ marca: 'zattia', id: VENTA, numeros: true }, deps(bikini, conj) as never)) as never as { productos: Array<Record<string, unknown>>; numeros: { cupon: { monto: number }; sale: boolean } }
    expect(d.productos.map((p) => [p.sale, p.lista, (p.conjunto as { k: number; nombre: string }).nombre])).toEqual([[false, 29490, 'BIKINI JULIET'], [false, 25490, 'BIKINI JULIET']])
    expect(d.numeros).toMatchObject({ sale: false, cupon: { monto: 55000 } })
    const s = (await datosDevolucion({ marca: 'zattia', id: VENTA, numeros: true }, deps([pieza('c', 'VESTIDO MALIA', '3', 9990, 22490, 9990)]) as never)) as never as typeof d
    expect(s.productos[0]).toMatchObject({ sale: true, conjunto: null, precio: 9990, lista: 22490 })
    expect(s.numeros.cupon.monto).toBe(10000)
  })
  it('abierta al equipo (Bruno 22-dic): el Local la ve, y lo que lee ⛔ trae costos ni ganancia', async () => {
    expect(veDevolucion({ name: 'Local Zattia', admin: false })).toBe(true)
    const local = (await datosDevolucion({ marca: 'zattia', id: VENTA }, base('entregado').deps as never)) as Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(local.productos[0]).toMatchObject({ pagado: 53091, costo: null })
    expect(local.numeros).toMatchObject({ pagado: 53091, costo: null, gana: null, opciones: [], cupon: { monto: 59000, cuesta: null } })
    expect(local).toMatchObject({ cobro: null, envioCosto: 0 })
    expect(JSON.stringify(local)).not.toContain('25455')
  })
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

describe('«No la recibió» (Bruno 31-dic, #7866: salió, no llegó para las fiestas y ya no lo quiere)', () => {
  const LINEA = '8efd6094-a8c8-4dd2-8a64-c4d19414cc55'
  type Caso = { estado_tn?: string; cobrado?: number; quedan?: number; enCambio?: boolean; envio?: Record<string, unknown> | null; correo?: string }
  /** La base y Tienda Nube de mentira, con los números medidos del #7866. `escrito`: lo que se inserta y se actualiza. */
  const armar = ({ estado_tn = 'despachado', cobrado = 34948.23, quedan = 1, enCambio = false, envio = { estado: 'shipped', tracking: '1978170LMT5AI22601', opcion: 'Correo Argentino' } }: Caso = {}) => {
    const escrito: Array<[string, unknown[]]> = []
    const query = async (sql: string, p: unknown[] = []) => {
      if (/^\s*(insert|update)/.test(sql)) escrito.push([sql, p])
      if (/for update of v/.test(sql)) return { rows: [{ id: VENTA, empresa_id: 'areben', marca: 'zattia', numero: 33566, tipo: 'venta', estado: 'confirmada', origen: 'tn', prueba: false, ocurrida_en: new Date('2026-12-22T22:40:00Z'), subtotal: 31490, total: 34948.23, envio: 6607.23, envio_costo: 6607.23, envio_tipo: 'pickup', estado_tn }] }
      if (/string_agg/.test(sql)) return { rows: [{ id: VENTA, marca: 'zattia', numero: 33566, estado: 'confirmada', tipo: 'venta', origen: 'tn', ocurrida_en: new Date('2026-12-22T22:40:00Z'), subtotal: 31490, total: 34948.23, tienda: 'zattia', tn_id: '1', numero_tn: '7866', estado_tn, envio_tipo: 'pickup', envio: 6607.23, envio_costo: 6607.23, medio: 'Pago Nube' }] }
      if (/from venta_linea l/.test(sql) && /linea_origen_id = any/.test(sql)) return { rows: [] }
      if (/from venta_linea l/.test(sql)) return { rows: [{ id: LINEA, n: 1, nombre: 'FALDA NAIROBI', talle: 'BLANCO', product_id: '1', size_id: '1', cantidad: 1, precio: 31490, importe: 31490, costo: 9000, costo_unitario: 9000, online: 31490, promocional: 31490, quedan }] }
      if (/from cambio_envio where/.test(sql)) return { rows: enCambio ? [{}] : [] }
      if (/to_regclass|information_schema/.test(sql)) return { rows: [{ hay: true, hay_plataforma: false }] }
      return { rows: /sum\(monto\)/.test(sql) ? [{ total: cobrado, comision: 0, plataforma: 0, sin_comision: 0 }] : [] }
    }
    const fetchFn = async (url: string) => (/correo/i.test(String(url)) ? { ok: false, text: async () => '' } : { ok: true, status: 200, json: async () => ({ envio }) })
    return { escrito, deps: { env: { ERP_LLAVE_MONITOR: 'x' }, fetchFn, ahora: () => Date.parse('2026-12-31T15:00:00Z'), conMotor: async (_m: string, _q: string, f: (pg: unknown) => unknown) => f({ query }) } }
  }
  const leer = async (c?: Caso) => (await datosDevolucion({ marca: 'zattia', id: VENTA }, armar(c).deps as never)) as Record<string, unknown>
  const crear = async (a: ReturnType<typeof armar>, x: Record<string, unknown> = {}) => accionDevolucion({ accion: 'devolucion-crear', body: { marca: 'zattia', ventaId: VENTA, ref: 'r', no_recibida: true, lineas: [], ...x }, usuario: 'Local', puede: () => true }, a.deps as never) as Promise<Record<string, unknown>>

  it('se ofrece con el código, el transporte y el total con el envío', async () => {
    expect((await leer()).sinRecibir).toEqual({ via: 'correo', seguimiento: '1978170LMT5AI22601', situacion: null, retira: true, total: 34948.23, envio: 6607.23, productos: 28341 })
    expect((await leer({ envio: { estado: 'shipped', tracking: 'A1', opcion: 'Andreani a sucursal' } })).sinRecibir).toMatchObject({ via: 'andreani' })
    expect((await leer({ cobrado: 30000 })).sinRecibir).toMatchObject({ total: 30000 })
  })
  it('⛔ se ofrece si no salió, ya se entregó, no se sabe qué paquete esperar, no está entero o tiene un cambio en curso', async () => {
    for (const c of [{ estado_tn: 'listo' }, { estado_tn: 'entregado' }, { envio: { estado: 'delivered', despachado_en: '2026-12-29T12:00:00Z', tracking: 'X', opcion: 'Correo Argentino' } }, { envio: null }, { envio: { estado: 'shipped', opcion: 'Cadetería' } }, { quedan: 0 }, { enCambio: true }, { cobrado: 0 }] as Caso[])
      expect((await leer(c)).sinRecibir, JSON.stringify(c)).toBeNull()
  })
  it('se guarda «A recibir» con todo el paquete, sin fecha ni propuesta; el servidor lo controla de nuevo', async () => {
    const a = armar()
    await crear(a)
    const de = (re: RegExp) => a.escrito.find(([s]) => re.test(s))?.[1] ?? []
    const [, , , , , , numeros, detalle] = de(/insert into devolucion_compra /)
    expect(JSON.parse(String(numeros))).toMatchObject({ pagado: 34948.23, productos: 28341, envio: 6607.23, vuelve: true, opciones: [] })
    expect(JSON.parse(String(detalle))).toMatchObject({ no_recibida: true, recibida: null, vence: null })
    expect(de(/estado = 'vuelve'/).slice(1)).toEqual(['correo', '1978170LMT5AI22601'])
    expect(a.escrito.filter(([s]) => /insert into devolucion_compra_linea/.test(s))).toHaveLength(1)
    const mal = armar({ estado_tn: 'entregado', envio: null })
    expect(await crear(mal)).toMatchObject({ status: 409, codigo: 'FRENO' })
    expect(mal.escrito).toEqual([])
    // Sin la marca sigue pidiendo la fecha.
    expect(await crear(armar(), { no_recibida: undefined, lineas: [LINEA] })).toMatchObject({ status: 400, error: 'Falta la fecha en que la recibió.' })
  })
  it('en la ficha y en Posventa: Solicitud → Recibir → la plata, con el monto; la tarea dice que va con el envío', async () => {
    const d = dev({ estado: 'vuelve', no_recibida: true, vuelve: true, via: 'correo', seguimiento: 'HC1', nota: 'Era para las fiestas', etiqueta_en: '2026-12-31T12:00:00Z', numeros: { ...dev().numeros, pagado: 34948.23, vuelve: true } })
    expect(pasosDevolucion(d).map((p: { k: string }) => p.k)).toEqual(['solicitud', 'recibir', 'devolucion'])
    expect(botonDevolucion(d)).toMatchObject({ abre: 'recibir' })
    expect(filaDeDevolucion(d)).toMatchObject({ envio: 'recibir', codigo: 'HC1', transporte: 'correo', motivo: 'No la recibió · Era para las fiestas', monto: null })
    const pendiente = { ...d, estado: 'pendiente', recibido: { donde: 'deposito', como: 'bien' } }
    expect(filaDeDevolucion(pendiente)).toMatchObject({ etapa: PENDIENTE_DEVOLUCION, responsable: 'administracion', monto: 34948.23 })
    expect(filaDeDevolucionCerrada({ ...d, estado: 'devuelta' }).motivo).toBe('No la recibió · Era para las fiestas')
    const abrirTarea = vi.fn()
    await pedir('devolucion-recibir', () => true, { conMotor: conMotor({ ok: true, ya_existia: false, pasa: 'pendiente', devolucion: pendiente }), abrirTarea, cerrarTarea: vi.fn() })
    expect(abrirTarea).toHaveBeenCalledWith(expect.objectContaining({ monto: 34948.23, conEnvio: true }), expect.anything())
    const t = tareaDeDevolucionCompra({ marca: 'zattia', ventaId: VENTA, numero: 33566, pedido: '7866', monto: 34948.23, medio: 'Pago Nube', usuario: null, motivo: null, hoy: '2026-12-31', conEnvio: true })
    expect(t.cuerpo).toContain('Devolvé $ 34.948 por Pago Nube, el total con el envío. El pedido no se cancela.')
  })
})
