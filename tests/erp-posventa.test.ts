// POSVENTA en Areben Gestión (Bruno 21-dic-2026): leer al Correo con sus dos consultas y el estado de pantalla.
// Las respuestas son REALES (21-dic, consulta pública del Correo): la historia de nuestros paquetes, sin datos del cliente.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { preguntarAlCorreo } from '../api/_erp-posventa.js'
import { cuerpoCorreo, enPestania, estadoDe, lecturaDelCorreo, pideLectura, porPedido } from '@/lib/erp/posventa.core.js'

const html = (f: string) => readFileSync(`tests/correo/${f}.html`, 'utf8')
const AHORA = Date.parse('2026-12-21T12:00:00Z')

describe('qué se le pregunta al Correo', () => {
  it('la pieza HC va por la consulta nacional; el código largo, por la de e-commerce', () => {
    expect(cuerpoCorreo('HC-585030905-AR')).toBe('action=ondnc&producto=HC&id=585030905&pais=AR')
    expect(cuerpoCorreo('hc585030905')).toBe('action=ondnc&producto=HC&id=585030905&pais=AR')
    expect(cuerpoCorreo('00008336405GE33G6I3C501')).toBe('action=ecommerce&id=00008336405GE33G6I3C501')
    expect(cuerpoCorreo('360002411329')).toBeNull()
    expect(cuerpoCorreo(null)).toBeNull()
  })
})

describe('lo que contesta el Correo', () => {
  it('la pieza que vuelve (#7632): toda la historia, la más nueva primero, y ⛔ entregada', () => {
    const l = lecturaDelCorreo(html('hc-vuelve'), AHORA)!
    expect(l.pieza).toBe('HC-585030905-AR')
    expect(l.historia[0]).toMatchObject({ fecha: '2026-12-19T12:10:00.000Z', planta: 'CTP BUENOS AIRES', historia: 'EN PROCESO DE CLASIFICACIÓN' })
    expect(l.historia.length).toBeGreaterThan(4)
    expect(l.entregado).toBe(false)
  })
  it('por el código largo también trae la pieza y su historia', () => {
    const l = lecturaDelCorreo(html('ecommerce-sucursal'), AHORA)!
    expect(l.pieza).toMatch(/^HC-\d{9}-AR$/)
    expect(l.historia.length).toBeGreaterThan(0)
  })
  it('«No se encontraron resultados» ⇒ null, ⛔ una historia vacía', () => {
    expect(lecturaDelCorreo(html('no-encontrado'), AHORA)).toBeNull()
    expect(lecturaDelCorreo('', AHORA)).toBeNull()
  })
})

describe('cuándo se vuelve a leer', () => {
  const inc = { estado: 'abierta', transporte: 'correo', codigo: 'HC-585030905-AR', correo_leido_en: null as string | null }
  it('sin leer, se lee; leída hace menos de 2 horas, ⛔', () => {
    expect(pideLectura(inc, AHORA)).toBe(true)
    expect(pideLectura({ ...inc, correo_leido_en: '2026-12-21T10:30:00Z' }, AHORA)).toBe(false)
    expect(pideLectura({ ...inc, correo_leido_en: '2026-12-21T10:00:00Z' }, AHORA)).toBe(true)
  })
  it('cerrada, sin código o de Andreani ⛔ se lee', () => {
    expect(pideLectura({ ...inc, estado: 'cerrada' }, AHORA)).toBe(false)
    expect(pideLectura({ ...inc, codigo: null }, AHORA)).toBe(false)
    expect(pideLectura({ ...inc, transporte: 'andreani', codigo: '360002411329' }, AHORA)).toBe(false)
  })
})

describe('el estado en pantalla', () => {
  const base = { estado: 'abierta', transporte: 'correo', codigo: 'HC-585030905-AR', ultimo_movimiento_en: '2026-12-19T12:10:00Z', correo: { entregado: false, volvio: false, situacion: 'en-camino' } }
  it('cada estado', () => {
    expect(estadoDe({ ...base, codigo: null }, AHORA).texto).toBe('Falta el código')
    expect(estadoDe({ ...base, correo: null }, AHORA).texto).toBe('Sin datos')
    expect(estadoDe(base, AHORA).texto).toBe('En camino')
    expect(estadoDe({ ...base, correo: { ...base.correo, situacion: 'retiro' } }, AHORA).texto).toBe('En sucursal')
    expect(estadoDe({ ...base, correo: { ...base.correo, volvio: true } }, AHORA).texto).toBe('Vuelve al remitente')
    expect(estadoDe({ ...base, correo: { ...base.correo, entregado: true } }, AHORA).texto).toBe('Entregado')
    expect(estadoDe({ ...base, ultimo_movimiento_en: '2026-12-10T12:00:00Z' }, AHORA).texto).toBe('Demorado')
    expect(estadoDe({ ...base, transporte: 'andreani' }, AHORA).texto).toBeNull()
  })
})

describe('pestañas y grupos', () => {
  const a = { id: '1', marca: 'zattia', envio: 'recibir', pedido: '7632', cliente: 'X', estado: 'abierta', transporte: 'correo', ultimo_movimiento_en: '2026-12-01T00:00:00Z', correo: {} }
  const b = { ...a, id: '2', envio: 'despachado', ultimo_movimiento_en: '2026-12-20T00:00:00Z' }
  const c = { ...a, id: '3', envio: 'proveedor', pedido: null, proveedor: 'Taller DTF', transporte: 'cadete' }
  it('las pestañas', () => {
    expect([a, b, c].filter((i) => enPestania(i, 'recibir', AHORA)).map((i) => i.id)).toEqual(['1'])
    expect([a, b, c].filter((i) => enPestania(i, 'demorados', AHORA)).map((i) => i.id)).toEqual(['1'])
    expect([a, b, c].filter((i) => enPestania(i, 'todas', AHORA))).toHaveLength(3)
  })
  it('el retorno y el redespacho del mismo pedido van juntos', () => {
    const g = porPedido([a, b, c])
    expect(g).toHaveLength(2)
    expect(g[0].incidencias.map((i: { id: string }) => i.id)).toEqual(['1', '2'])
    expect(g[1].proveedor).toBe('Taller DTF')
  })
})

describe('la consulta al Correo (con un fetch falso: ⛔ se le pega al Correo desde el CI)', () => {
  it('manda la consulta que corresponde y lee la respuesta', async () => {
    const pedidos: string[] = []
    const f = (async (_u: string, o: { body: string }) => { pedidos.push(o.body); return new Response(html('hc-vuelve')) }) as unknown as typeof fetch
    const l = await preguntarAlCorreo('HC585030905', { fetch: f, ahora: AHORA })
    expect(pedidos).toEqual(['action=ondnc&producto=HC&id=585030905&pais=AR'])
    expect(l?.pieza).toBe('HC-585030905-AR')
  })
  it('sin respuesta, con error o con un código que ⛔ es del Correo: null, sin preguntar', async () => {
    let n = 0
    const cae = (async () => { n++; throw new Error('sin red') }) as unknown as typeof fetch
    expect(await preguntarAlCorreo('HC585030905', { fetch: cae })).toBeNull()
    expect(await preguntarAlCorreo('360002411329', { fetch: cae })).toBeNull()
    expect(n).toBe(1)
    const vacio = (async () => new Response(html('no-encontrado'))) as unknown as typeof fetch
    expect(await preguntarAlCorreo('HC585030905', { fetch: vacio })).toBeNull()
  })
})

// ── PARTE 2 (21-dic): lo que ya existe en otras pantallas, junto en el panel. Los casos son los de producción del 21-dic. ──
import { conLectura, filaDeARecibir, filaDeFalla, filaDeReclamo, filaDeReclamoTercero, filasDeCambio, numeroReclamo, transporteDe } from '@/lib/erp/posventa.core.js'
import { datosPosventa } from '../api/_erp-posventa.js'

describe('las filas de otras pantallas', () => {
  it('la falla con envío a revisar (Karen, BDI #22716) ⇒ «Para revisar», abre la ficha de la venta', () => {
    const f = filaDeFalla({ id: 'f1', marca: 'bdi', venta_id: 'v1', venta_numero: 34056, venta_cuando: '2026-11-27T17:34:10Z', estado: 'revisar', pedido: '22716', cliente: 'Renzo Pla',
      lineas: [{ nombre: 'POP CASE PINK · iPhone 17 Pro' }], creado_en: '2026-12-21T14:22:07Z', usuario: 'karenf' })
    expect(f).toMatchObject({ origen: 'falla_envio', envio: 'revisar', tipo: 'falla', pedido: '22716', etapa: 'A revisar', abrir: { a: 'venta', id: 'v1', numero: 34056 } })
    expect(estadoDe(f)).toEqual({ clave: 'revisar', texto: 'Para revisar' })
    expect(enPestania(f, 'revisar')).toBe(true)
    expect(filaDeFalla({ ...f, estado: 'aceptada', lineas: [] }).etapa).toBe('Aceptada')
  })
  it('la falla aceptada ⛔ dice «Para revisar»: dice su paso, desde cuándo y el botón que sigue (Bruno 30-dic, BDI #22850)', () => {
    const f = { id: 'f2', marca: 'bdi', venta_id: 'v2', venta_numero: 34451, estado: 'aceptada', uso: 'se_usa', entrega: 'otra_provincia', fotos: ['https://x/f.jpg'], eventos: [], pedido: '22850',
      lineas: [{ nombre: 'CLEAR MAGSAFE · iPhone 17 Pro', cantidad: 1 }], creado_en: '2026-12-28T12:00:00Z', revisado_en: '2026-12-30T11:00:00Z', actualizado_en: '2026-12-31T12:00:00Z' }
    const ver = (x: object) => { const i = filaDeFalla({ ...f, ...x }); return [estadoDe(i).texto, i.desde, i.boton, enPestania(i, 'revisar')] }
    expect(ver({ estado: 'revisar', revisado_en: null })).toEqual(['Para revisar', f.creado_en, 'Revisar falla', true])
    expect(ver({})).toEqual(['Aceptada', f.revisado_en, 'Enviar propuesta', true])
    expect(ver({ ofrecida_en: '2026-12-30T12:00:00Z' })).toEqual(['Propuesta enviada', '2026-12-30T12:00:00Z', 'Cargar respuesta', true])
    expect(ver({ ofrecida_en: '2026-12-30T12:00:00Z', respuesta: 'no_contesta' })).toEqual(['No contesta', f.actualizado_en, 'Cargar respuesta', true])
    expect(ver({ estado: 'resuelta', respuesta: 'dinero', ofrecida_en: '2026-12-30T12:00:00Z' })).toEqual(['Pendiente de devolución de dinero', f.creado_en, 'Completar devolución', true])
  })
  it('el reclamo en tránsito (CB-0051) ⇒ «A recibir» con su código de vuelta; el borrador ⇒ «Para revisar»', () => {
    const r = filaDeReclamo({ id: 51, orden_tn: '21134', cliente: 'Giuliana Toto', motivo: 'otro', estado: 'en_transito', compensacion: 'otro_producto', via_retorno: 'andreani',
      seguimiento_vuelta: '360003093028640', items: [{ producto: 'SHINY CASE (iPhone 13)' }], created_at: '2026-09-07T14:01:37Z' }, 'bdi')
    expect(r).toMatchObject({ origen: 'reclamo', ref: 'CB-0051', envio: 'recibir', tipo: 'cambio', transporte: 'andreani', codigo: '360003093028640', pedido: '21134', abrir: { a: 'reclamos', id: 51 } })
    const b = filaDeReclamo({ id: 23, orden_tn: '21100', motivo: 'no_esperaba', estado: 'borrador', items: [], created_at: '2026-08-27T00:00:00Z' }, 'bdi')
    expect(b).toMatchObject({ envio: 'revisar', tipo: 'devolucion', transporte: null, codigo: null, etapa: 'Sin escribirle' })
    expect(filaDeReclamo({ id: 9, estado: 'en_revision', motivo: 'falla', created_at: 'x' }, 'zattia').tipo).toBe('falla')
    // Resuelto con lo nuevo saliendo y sin retorno ⇒ «Despachados»
    expect(filaDeReclamo({ id: 8, estado: 'resuelto', via_retorno: null, seguimiento_ida: 'HC123456789AR', envio_nuevo_estado: 'pendiente', compensacion: 'otra_unidad', created_at: 'x' }, 'bdi'))
      .toMatchObject({ envio: 'despachado', tipo: 'cambio', transporte: 'correo', codigo: 'HC123456789AR' })
    // El mismo número que Reclamos (`lib/reclamos/tipos.ts`): `CB-` desde el 13-nov; el panel decía `R-`.
    expect(numeroReclamo(7)).toBe('CB-0007')
  })
  it('el cambio con envío en curso ⇒ lo que vuelve y lo que sale, del mismo pedido; si ⛔ vuelve, sólo lo que sale', () => {
    const c = { id: 'c1', venta_id: 'v9', marca: 'zattia', camino: 'primero', transporte: 'Correo Argentino', pedido: '7650', cliente: 'Paula', creado_en: '2026-12-19T00:00:00Z',
      seguimiento: null, seguimiento_vuelta: 'HC-585030905-AR', entra: [{ nombre: 'Short · 38' }], sale: [{ nombre: 'Short · 40' }] }
    const xs = filasDeCambio(c)
    expect(xs.map((x) => [x.envio, x.codigo, x.transporte])).toEqual([['recibir', 'HC-585030905-AR', 'correo'], ['despachado', null, 'correo']])
    expect(porPedido(xs)).toHaveLength(1)
    expect(filasDeCambio({ ...c, camino: 'novuelve' }).map((x) => x.envio)).toEqual(['despachado'])
    expect(filasDeCambio({ ...c, recibido_en: '2026-12-20T00:00:00Z' }).map((x) => x.envio)).toEqual(['despachado'])
  })
  it('el REDESPACHO (Bruno 21-dic): el cambio con motivo «Redespacho» se nombra así, con su motivo', () => {
    const xs = filasDeCambio({ id: 'c2', venta_id: 'v9', marca: 'zattia', motivo: 'Redespacho', redespacho_motivo: 'no_retiro', numero: 12, camino: 'inversa', transporte: 'Correo Argentino', creado_en: 'x',
      seguimiento_vuelta: 'HC-585030905-AR', sale: [{ nombre: 'Corpiño · M' }], entra: [{ nombre: 'Corpiño · M' }] })
    expect(xs.map((x) => [x.tipo, x.ref, x.motivo])).toEqual([['redespacho', 'Redespacho 12', 'No lo retiró'], ['redespacho', 'Redespacho 12', 'No lo retiró']])
  })
  it('el reclamo a terceros abierto ⇒ «Para revisar», de Administración, y abre la venta', () => {
    const r = filaDeReclamoTercero({ id: 'r1', marca: 'stunned', venta_id: 'v9', venta: 7701, pedido: '7701', cliente: 'Paula', a: null, codigo: null, monto: 81190, estado: 'pendiente', creado_en: 'x', usuario: 'Local' })
    expect(r).toMatchObject({ origen: 'reclamo_tercero', envio: 'revisar', tipo: 'redespacho', ref: 'Reclamo', etapa: 'Pendiente', responsable: 'administracion', motivo: '$ 81.190', abrir: { a: 'venta', id: 'v9', numero: 7701 } })
    expect(estadoDe(r).clave).toBe('revisar')
    expect(filaDeReclamoTercero({ ...r, id: 'r2', a: 'Envío Nube', codigo: 'EN-1', estado: 'presentado', monto: 100 })).toMatchObject({ ref: 'Reclamo a Envío Nube', etapa: 'Presentado', motivo: '$ 100 · EN-1' })
  })
  it('A recibir de Pedidos cancelados ⇒ sin código («Sin consulta»), abre A recibir', () => {
    const a = filaDeARecibir({ id: 'v2', numero: 33799, marca: 'bdi', pedido: 22619, cliente: 'Candela', motivo: 'Cancelado', anulada_en: '2026-11-17T00:00:00Z', lineas: [{ cantidad: 2 }, { cantidad: 3 }] })
    expect(a).toMatchObject({ origen: 'a_recibir', envio: 'recibir', tipo: 'pedido_cancelado', pedido: '22619', producto: '5 productos', abrir: { a: 'a-recibir' } })
    expect(estadoDe(a)).toEqual({ clave: 'sin-datos', texto: 'Sin consulta' })
  })
  it('con lo leído al Correo, la fila dice dónde está y desde cuándo (para «Demorados»)', () => {
    const c = filasDeCambio({ id: 'c1', venta_id: 'v', marca: 'zattia', camino: 'primero', transporte: 'Correo Argentino', seguimiento_vuelta: 'HC-585030905-AR', creado_en: '2026-12-01T00:00:00Z', sale: [], entra: [] })[0]
    const l = conLectura(c, { pieza: 'HC-585030905-AR', situacion: 'transito', entregado: false, volvio: false, historia: [{ fecha: '2026-12-02T10:00:00Z', planta: 'CTP', historia: 'EN TRANSITO', estado: '' }] }, '2026-12-21T00:00:00Z')
    expect(l.ultimo_movimiento_en).toBe('2026-12-02T10:00:00Z')
    expect(estadoDe(l, Date.parse('2026-12-21T00:00:00Z')).clave).toBe('demorado')
    expect(conLectura(c, null, 'x')).toBe(c)
  })
  it('el transporte, con las palabras del panel', () => {
    expect([transporteDe('Correo Argentino'), transporteDe('andreani'), transporteDe('cadete'), transporteDe('presencial'), transporteDe(null)]).toEqual(['correo', 'andreani', 'cadete', 'otro', null])
  })
})

describe('el servidor junta las otras pantallas (con bases falsas)', () => {
  it('si una fuente ⛔ se puede leer, el panel sigue y lo dice', async () => {
    const conMotor = async (_m: string, etiqueta: string) => {
      if (etiqueta === 'Posventa · lista') return { incidencias: [] }
      throw new Error('sin base')
    }
    const r = await datosPosventa({ marca: 'bdi' }, { conMotor, noEncontrados: async () => [], reclamos: async () => [filaDeReclamo({ id: 51, estado: 'borrador', created_at: 'x' }, 'bdi')] }) as { incidencias: unknown[]; faltan: string[] }
    expect(r.incidencias).toHaveLength(1)
    expect(r.faltan).toEqual(['Cambios, fallas y A recibir'])
  })
})

describe('quién usa el panel (verlo, 23-dic, y cargar, 30-dic: Local, Depósito y Administración; cerrar, Administración)', () => {
  const quien = (funcion: string[]) => ({ name: 'X', admin: false, cuenta: null, funcion, acceso: { bdi: { erp: true }, zattia: { erp: true } } })
  it('Local, Depósito y Administración ven y cargan; cierra sólo Administración; Consulta y Mayorista, nada', async () => {
    const { puedeErp, permisoErpDe } = await import('@/lib/permisos.core.js')
    for (const m of ['bdi', 'zattia']) {
      expect(puedeErp(quien(['administracion']), m, 'posventa')).toBe(true)
      for (const f of ['local', 'deposito', 'consulta', 'mayorista']) expect(puedeErp(quien([f]), m, 'posventa')).toBe(false)
      for (const p of ['posventa-ver', 'posventa-cargar']) {
        for (const f of ['local', 'deposito', 'administracion']) expect(puedeErp(quien([f]), m, p)).toBe(true)
        for (const f of ['consulta', 'mayorista']) expect(puedeErp(quien([f]), m, p)).toBe(false)
      }
      // Ver el panel ⛔ abre los costos ni el margen.
      for (const f of ['local', 'deposito']) for (const p of ['costos', 'margen']) expect(puedeErp(quien([f]), m, p)).toBe(false)
    }
    expect(permisoErpDe({ method: 'GET', vista: 'posventa' })).toBe('posventa-ver')
    for (const a of ['posventa-cargar', 'posventa-codigo', 'posventa-productos']) expect(permisoErpDe({ method: 'POST', accion: a })).toBe('posventa-cargar')
    for (const v of ['posventa-correo', 'posventa-productos']) expect(permisoErpDe({ method: 'GET', vista: v })).toBe('posventa-cargar')
    expect(permisoErpDe({ method: 'POST', accion: 'posventa-cerrar' })).toBe('posventa')
    // Recibir / No volvió de A recibir siguen siendo de quien desarma: Administración ⛔ (en el panel salen apagados).
    expect(puedeErp(quien(['administracion']), 'bdi', 'desarmar')).toBe(false)
  })
})

// La DEVOLUCIÓN de la plata y las CERRADAS (Bruno 21-dic: «si faltan devolucion tienen que aparecer ahi» · «tambien esta bueno el historial»).
import { cierreDeFalla, filaDeFallaCerrada, filaDeIncidenciaCerrada, filaDeReclamoCerrado } from '@/lib/erp/posventa.core.js'
import { botonFalla, pasosFalla } from '@/lib/erp/falla-envio.core.js'
import { permisoErpDe } from '@/lib/permisos.core.js'

describe('la falla con plata elegida y todavía sin devolver', () => {
  const base = { id: 'f9', marca: 'bdi', venta_id: 'v9', venta_numero: 34481, estado: 'resuelta', respuesta: 'dinero', lineas: [{ nombre: 'COCOA CASE · 15' }], creado_en: '2026-12-21T14:23:11Z',
    eventos: [{ que: 'respuesta', detalle: { respuesta: 'dinero', monto: 7800 }, usuario: 'micaresolani', en: '2026-12-21T21:58:45Z' }] }
  it('vuelve al panel como «Pendiente de devolución de dinero», con el monto, para Administración', () => {
    const f = filaDeFalla(base)
    expect(f.etapa).toBe('Pendiente de devolución de dinero')
    expect(f.motivo).toBe('Devolver una parte · $ 7.800')
    expect(f.responsable).toBe('administracion')
    expect(estadoDe(f, AHORA)).toEqual({ clave: 'devolver', texto: 'Pendiente de devolución de dinero' })
    expect(enPestania(f, 'revisar', AHORA)).toBe(true)
    expect(enPestania(f, 'cerradas', AHORA)).toBe(false)
  })
  it('en la ficha: el paso y el botón «Completar devolución», con el permiso de Administración', () => {
    expect(pasosFalla(base).at(-1)).toMatchObject({ k: 'devolucion', t: 'Pendiente de devolución de dinero', ok: false, abre: 'devolver', pide: 'revisar-falla' })
    expect(botonFalla(base)).toEqual({ abre: 'devolver', t: 'Completar devolución', pide: 'revisar-falla' })
    expect(permisoErpDe({ method: 'POST', accion: 'falla-devolver' })).toBe('revisar-falla')
  })
  it('completada: sale del panel, el paso dice cómo terminó y va a «Cerradas»', () => {
    const hecha = { ...base, actualizado_en: '2026-12-22T12:00:00Z', eventos: [...base.eventos, { que: 'devuelta', detalle: { tipo: 'parcial', monto: 7800, forma: 'Pago Nube' }, usuario: 'adm', en: '2026-12-22T12:00:00Z' }] }
    expect(pasosFalla(hecha).at(-1)).toMatchObject({ t: 'Devolución parcial completada', ok: true, abre: null })
    expect(botonFalla(hecha)).toBeNull()
    expect(cierreDeFalla(hecha)).toBe('Devolución parcial completada · $ 7.800')
    const c = filaDeFallaCerrada(hecha)
    expect(c.estado).toBe('cerrada')
    expect(estadoDe(c, AHORA)).toEqual({ clave: 'cerrada', texto: 'Devolución parcial completada · $ 7.800' })
    expect(enPestania(c, 'cerradas', AHORA)).toBe(true)
    expect(enPestania(c, 'todas', AHORA)).toBe(false)
  })
})

describe('«Cerradas»: cómo terminó cada una', () => {
  it('el cupón, con su monto y código; rechazada y cancelada', () => {
    const cupon = { estado: 'resuelta', respuesta: 'cupon', eventos: [{ que: 'respuesta', detalle: { respuesta: 'cupon', monto: 10999, codigo: 'BDI-CWQTAR' } }] }
    expect(cierreDeFalla(cupon)).toBe('Cupón emitido · $ 10.999 · BDI-CWQTAR')
    expect(cierreDeFalla({ estado: 'rechazada' })).toBe('Falla rechazada')
    expect(cierreDeFalla({ estado: 'cancelada' })).toBe('Falla cancelada')
  })
  it('una incidencia del panel y un reclamo anulado', () => {
    expect(filaDeIncidenciaCerrada({ id: 'i1', marca: 'zattia', tipo: 'retorno', envio: 'recibir', cierre: 'recibido', creado_en: 'x', cerrado_en: '2026-12-20T10:00:00Z' }).etapa).toBe('Recibida')
    const r = filaDeReclamoCerrado({ id: 22, estado: 'anulado', orden_tn: '21033', created_at: 'x', updated_at: '2026-12-21T19:07:03Z' }, 'bdi')
    expect(r).toMatchObject({ estado: 'cerrada', etapa: 'Anulado', ref: 'CB-0022', cerrado_en: '2026-12-21T19:07:03Z' })
    expect(enPestania(r, 'revisar', AHORA)).toBe(false)
  })
})

describe('el vencimiento del cupón en el mensaje (21-dic: decía 20/12/2027 y Tienda Nube vence el 21)', () => {
  it('la fecha sola de Resorty se muestra tal cual; una hora real, en hora argentina', async () => {
    const { fechaVenceCupon } = await import('@/lib/erp/falla-envio.core.js')
    expect(fechaVenceCupon('2027-12-21T00:00:00.000Z')).toBe('21/12/2027')
    expect(fechaVenceCupon('2027-12-21')).toBe('21/12/2027')
    expect(fechaVenceCupon('2027-01-05T02:59:00.000Z')).toBe('4/1/2027')
    expect(fechaVenceCupon(null)).toBeNull()
  })
})

describe('«Ver mensaje» (21-dic, pedido de Micaela Resolani: «los mensajes se pierden si se cierra»)', () => {
  it('arma de nuevo el último mensaje con lo guardado', async () => {
    const { mensajeGuardado } = await import('@/lib/erp/falla-envio.core.js')
    const cupon = { marca: 'bdi', estado: 'resuelta', respuesta: 'cupon', eventos: [{ que: 'respuesta', detalle: { respuesta: 'cupon', monto: 22000, codigo: 'BDI-7AAD4W', vence: '2027-12-21T00:00:00.000Z' } }] }
    const m = mensajeGuardado(cupon, { nombre: 'Renzo Pla' })
    expect(m?.texto).toContain('¡Listo, Renzo! Tu cupón es BDI-7AAD4W, por $ 22.000, y es válido hasta el 21/12/2027')
    expect(mensajeGuardado({ ...cupon, respuesta: 'dinero', eventos: [{ que: 'respuesta', detalle: { respuesta: 'dinero', monto: 7800 } }] })?.texto).toContain('devolución de $ 7.800')
    expect(mensajeGuardado({ marca: 'bdi', estado: 'revisar', fotos: [] })?.texto).toContain('¿nos podés enviar una foto')
    expect(mensajeGuardado({ marca: 'bdi', estado: 'rechazada' })?.texto).toContain('corresponde al uso')
    expect(mensajeGuardado({ marca: 'bdi', estado: 'aceptada', uso: 'se_usa', ofrecida_en: 'x', numeros: { ofrecido: { cupon: 22000, plata: 5600 } } })).toMatchObject({ titulo: 'La propuesta' })
    expect(mensajeGuardado({ marca: 'bdi', estado: 'aceptada' })).toBeNull()               // todavía ⛔ hay mensaje: se arma en «Enviar propuesta»
    expect(mensajeGuardado({ marca: 'bdi', estado: 'resuelta', respuesta: 'local' })).toBeNull()
  })
})

// La plata a devolver de «Cambiar producto» (Bruno 30-dic, venta 33867: «no lo veo en posventa … si queda pendiente la devolucion»).
import { filaDeDiferencia } from '@/lib/erp/posventa.core.js'
describe('la plata a devolver de un «Cambiar producto»', () => {
  const d = { venta_id: 'v1', marca: 'zattia', venta_numero: 33867, pedido: '7914', cliente: 'Ana', monto: 14390, cambio_en: '2026-12-30T01:25:42Z', pide_plata_en: null as string | null, motivo: 'Sin stock', usuario: 'X', sale: ['SHORT KAOS · 36'], venta_cuando: null }
  it('está en «Para revisar» como «Pendiente de devolución de dinero», con el monto, y abre la venta', () => {
    const f = filaDeDiferencia(d)
    expect(estadoDe(f, AHORA)).toEqual({ clave: 'devolver', texto: 'Pendiente de devolución de dinero' })
    expect(enPestania(f, 'revisar', AHORA)).toBe(true)
    expect(f).toMatchObject({ tipo: 'cambio', pedido: '7914', producto: 'SHORT KAOS · 36', motivo: 'Sin stock · $ 14.390', monto: 14390, responsable: null, abrir: { a: 'venta', id: 'v1', numero: 33867 } })
  })
  it('elegida la plata, es de Administración', () => expect(filaDeDiferencia({ ...d, pide_plata_en: '2026-12-30T10:00:00Z' }).responsable).toBe('administracion'))
  it('el servidor la trae de la base de la marca; sin la vista (sql/105), ⛔ se cae', async () => {
    for (const hay of [true, false]) {
      const vistas: string[] = []
      const pg = { query: async (sql: string) => {
        if (sql.includes("to_regclass('venta_diferencia_vigente')")) return { rows: [{ hay }] }
        if (sql.includes('from venta_diferencia_vigente')) { vistas.push(sql); return { rows: [d] } }
        if (sql.includes('to_regclass')) return { rows: [{ hay: false }] }
        if (sql.includes('from venta v left join cliente')) return { rows: [{ id: 'v1', numero: 33867, pedido: '7914', cliente: 'Ana', ocurrida_en: '2026-12-28T13:50:01Z' }] }
        return { rows: [] }
      } }
      const conMotor = async (_m: string, etiqueta: string, fn: (pg: unknown) => unknown) => (etiqueta === 'Posventa · lista' ? { incidencias: [] } : fn(pg))
      const r = await datosPosventa({ marca: 'zattia' }, { conMotor, noEncontrados: async () => [], reclamos: async () => [] }) as { incidencias: { id: string }[]; faltan: string[] }
      expect(r.faltan).toEqual([])
      expect(r.incidencias.map((i) => i.id)).toEqual(hay ? ['cambio_producto:v1'] : [])
      expect(vistas).toHaveLength(hay ? 1 : 0)
    }
  })
  it('devuelta o dejada a favor, pasa a «Cerradas» diciendo cómo terminó', async () => {
    const c = { id: 'x1', venta_id: 'v1', marca: 'zattia', que: 'devolucion', monto: 14390, monto_lista: null as number | null, cerrado_en: '2026-12-30T15:00:00Z', cambio_en: d.cambio_en, motivo: 'Sin stock', usuario: 'X', sale: d.sale }
    const pg = { query: async (sql: string) => {
      if (sql.includes("to_regclass('venta_diferencia')")) return { rows: [{ hay: true }] }
      if (sql.includes('from venta_diferencia x')) return { rows: [c, { ...c, id: 'x2', que: 'saldo', monto: 13000, monto_lista: 14390, cerrado_en: '2026-12-29T15:00:00Z' }] }
      if (sql.includes('to_regclass')) return { rows: [{ hay: false }] }
      if (sql.includes('from venta v left join cliente')) return { rows: [{ id: 'v1', numero: 33867, pedido: '7914', cliente: 'Ana', ocurrida_en: '2026-12-28T13:50:01Z' }] }
      return { rows: [] }
    } }
    const { datosPosventaCerradas } = await import('../api/_erp-posventa.js')
    const r = await datosPosventaCerradas({ marca: 'zattia' }, { conMotor: async (_m: string, _e: string, fn: (pg: unknown) => unknown) => fn(pg), reclamosCerrados: async () => [] }) as { cerradas: Parameters<typeof estadoDe>[0][]; faltan: string[] }
    expect(r.faltan).toEqual([])
    expect(r.cerradas.map((i) => estadoDe(i, AHORA).texto)).toEqual(['Devolución completada · $ 14.390', 'Saldo a favor · $ 14.390'])
    expect(r.cerradas.every((i) => enPestania(i, 'cerradas', AHORA) && !enPestania(i, 'revisar', AHORA))).toBe(true)
    expect(r.cerradas[0]).toMatchObject({ estado: 'cerrada', pedido: '7914', producto: 'SHORT KAOS · 36', abrir: { a: 'venta', id: 'v1', numero: 33867 } })
  })
})
