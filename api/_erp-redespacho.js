/**
 * EL REDESPACHO (Bruno 21-dic-2026, punto 1010 «Reenvíos y pérdidas»; maqueta en Ventas, caso «21/12 · Redespacho»). ⛔ Archivo `_`: NO es
 * una ruta; lo monta `api/_erp.js`, que deja pasar sólo a quien lo ve (`veRedespacho`).
 *
 *   GET  ?recurso=erp&vista=redespacho&marca=…&id=<venta>     lo que abre la ventana: los productos con su disponible, el envío original, lo pagado
 *   POST { accion: 'redespacho-crear', marca, ventaId, ref, motivo: 'no_retiro' | 'perdido', retorno: 'vuelve' | 'no_vuelve', transporte, envio,
 *          precarga?, transporte_vuelta?, seguimiento_vuelta?, lineas: [{ lineaId, cantidad }] }
 *   POST { accion: 'redespacho-reclamo', marca, ventaId, id: <reclamo>, ref, a?, codigo?, monto, estado }     Administración
 *
 * El redespacho ES un cambio con envío del MISMO producto (motor `crearCambioEnvio` motivo «Redespacho»): la etiqueta, «Enviar a preparar»,
 * Recibir, No volvió y Cancelar van por las acciones del cambio (`cambio-envio-*`). Sólo si el pedido SALIÓ y ⛔ se entregó (Bruno 21-dic): lo
 * dice Tienda Nube y, si no, el Correo (`fechasDe`; lo que VOLVIÓ también dice «ENTREGADO»). ⛔ por falla: la cubre «Registrar falla».
 * El monto del reclamo lo pone el SERVIDOR (lo que pagó la clienta); lo corrige Administración.
 */
import { avisarStock, LINEAS_DE } from './_erp-cambio-envio-plata.js'
import { leerTodo } from './_erp-cambio-envio.js'
import { SALE_DE } from '../lib/erp/redespacho.core.js'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const mal = (error, status = 400, codigo) => ({ status, error, ...(codigo ? { codigo } : {}) })
const delMotor = (r) => mal(`${String(r.error.mensaje).replace(/\.$/, '')}.`, r.error.codigo === 'NO_ENCONTRADA' ? 404 : 409, r.error.codigo)
export const SITUACION = { volvio: 'Vuelve al remitente', retiro: 'Espera en sucursal', trabado: 'Trabado en el Correo', 'en-camino': 'En camino' }

/** Por qué esta venta ⛔ se redespacha, o null. */
export function frenoRedespacho(v, f) {
  if (v.estado !== 'confirmada') return 'La venta está anulada.'
  if (v.origen !== 'tn' || v.tipo !== 'venta' || !v.tienda) return 'La venta no es de Tienda Nube.'
  if (v.prueba) return 'Venta de prueba.'
  if (v.envio_tipo === 'pickup') return 'Se retiraba en el local.'
  if (f?.entregada) return 'El pedido ya se entregó.'
  // Salió = Tienda Nube lo dice despachado, o el Correo ya lo tiene. ⛔ `f.salio`: sin nada mejor es «empaquetado», que es antes de salir.
  if (v.estado_tn !== 'despachado' && !f?.correo) return 'El pedido todavía no salió.'
  return null
}

/** Un renglón por LÍNEA (el redespacho manda lo mismo), con lo que queda sin cambiar y el disponible donde sale. */
function productosDe(r) {
  const porLinea = new Map()
  for (const p of r.productos) {
    const x = porLinea.get(p.linea_id) ?? { linea_id: p.linea_id, nombre: p.nombre, valores: p.valores, sku: p.sku, cantidad: 0, disponible: 0 }
    x.cantidad++; porLinea.set(p.linea_id, x)
  }
  // El disponible, por la variante de la línea (el mismo número que controla el motor al reservar).
  const lineas = new Map((r.lineasErp ?? []).map((l) => [l.id, l]))
  return [...porLinea.values()].map((x) => {
    const l = lineas.get(x.linea_id)
    return { ...x, disponible: l && r.hay ? Math.max(0, r.hay.get(`${Number(l.product_id)}:${Number(l.size_id)}`) ?? 0) : 0 }
  })
}

const lineasErp = (marca, id, deps) => deps.conMotor(marca, 'Redespacho · líneas', async (pg) => ({
  filas: (await pg.query('select id::text, product_id::text, size_id::text from venta_linea where venta_id = $1 and cantidad > 0', [id])).rows,
}))

export async function datosRedespacho({ marca, id }, deps) {
  if (!UUID.test(String(id || ''))) return mal('Venta inválida')
  const [r, l] = await Promise.all([leerTodo(marca, id, deps, { stock: true }), lineasErp(marca, id, deps)])
  if (r.status) return r
  if (l.status) return l
  const { v, f } = r
  return {
    venta: { id: v.id, numero: v.numero, pedido: v.numero_tn, marca: v.marca },
    envio: { transporte: /andreani/i.test(String(f?.envio ?? '')) ? 'Andreani' : f?.envio ? 'Correo Argentino' : null, seguimiento: f?.tracking ?? null, estado: SITUACION[f?.correo] ?? null },
    pagado: Number(v.total) || 0,
    deposito: SALE_DE[v.marca] ?? null,
    freno: frenoRedespacho(v, f),
    productos: productosDe({ ...r, lineasErp: l.filas }),
  }
}

export async function crearRedespachoErp({ body, usuario }, deps) {
  const b = body ?? {}
  if (!UUID.test(String(b.ventaId || ''))) return mal('Venta inválida')
  const ref = typeof b.ref === 'string' && /^[\w:-]{8,80}$/.test(b.ref) ? b.ref : null
  if (!ref) return mal('Falta la referencia del redespacho.')
  const lineas = Array.isArray(b.lineas) ? b.lineas.slice(0, 30) : []
  if (!lineas.length || !lineas.every((x) => UUID.test(String(x?.lineaId)) && Number.isSafeInteger(Number(x.cantidad)) && Number(x.cantidad) > 0)) return mal('Faltan los productos.')
  if (!['vuelve', 'no_vuelve'].includes(b.retorno)) return mal('Falta si vuelve.')
  const r = await leerTodo(b.marca, b.ventaId, deps, { stock: false })
  if (r.status) return r
  const freno = frenoRedespacho(r.v, r.f)
  if (freno) return mal(freno, 409, 'NO_SE_REDESPACHA')
  const nombres = new Map(r.productos.map((p) => [p.linea_id, [p.nombre, ...p.valores].join(' · ')]))
  const hecho = await deps.conMotor(b.marca, 'Redespacho · guardar', async (pg) => {
    const { crearCambioEnvio } = await import('../motor/venta/cambio-envio.mjs')
    return crearCambioEnvio(pg, {
      ref, marca: r.v.marca, venta_id: b.ventaId, motivo: 'Redespacho', redespacho: { motivo: String(b.motivo || '') },
      camino: b.retorno === 'vuelve' ? 'inversa' : 'novuelve', transporte: b.transporte, envio: b.envio, precarga: b.precarga ?? null,
      seguimiento_vuelta: b.retorno === 'vuelve' ? b.seguimiento_vuelta ?? null : null, reclamo_monto: Number(r.v.total) || 0, usuario,
      detalle: { salio: r.f?.salio ?? null, ...(b.retorno === 'vuelve' && b.transporte_vuelta ? { transporte_vuelta: String(b.transporte_vuelta).slice(0, 40) } : {}) },
      sale: lineas.map((x) => ({ linea_id: String(x.lineaId), cantidad: Number(x.cantidad), nombre: nombres.get(String(x.lineaId).toLowerCase()) ?? 'Producto' })),
    })
  })
  if (hecho.status) return hecho
  if (!hecho.ok) return delMotor(hecho)
  await avisarStock(r.v.marca, deps)
  const cambio = await deps.conMotor(b.marca, 'Redespacho · ficha', async (pg) => {
    const { cambiosParaLaFicha } = await import('./_erp-cambio-envio-plata.js')
    return { c: (await cambiosParaLaFicha(pg, b.ventaId)).find((c) => c.id === hecho.cambio.id) ?? hecho.cambio }
  })
  return { cambio: cambio.c ?? hecho.cambio }
}

/** Administración completa el reclamo. Devuelve el cambio como lo lee la ficha (con su reclamo). */
export async function reclamoRedespachoErp({ body, usuario }, deps) {
  const b = body ?? {}
  if (!UUID.test(String(b.ventaId || '')) || !UUID.test(String(b.id || ''))) return mal('Falta el reclamo.')
  const ref = typeof b.ref === 'string' && /^[\w:-]{8,80}$/.test(b.ref) ? b.ref : null
  if (!ref) return mal('Falta la referencia.')
  const r = await deps.conMotor(b.marca, 'Redespacho · reclamo', async (pg) => {
    const [v] = (await pg.query('select marca from venta where id = $1 and marca = any($2)', [b.ventaId, LINEAS_DE[b.marca]])).rows
    if (!v) return mal('Esa venta no existe.', 404)
    const { editarReclamo } = await import('../motor/venta/reclamo-tercero.mjs')
    const x = await editarReclamo(pg, { id: b.id, marca: v.marca, usuario, ref, a: b.a ?? null, codigo: b.codigo ?? null, monto: b.monto, estado: b.estado })
    if (!x.ok) return x
    if (x.reclamo.venta_id !== String(b.ventaId).toLowerCase()) return mal('Ese reclamo no es de esta venta.', 409)
    const { cambiosParaLaFicha } = await import('./_erp-cambio-envio-plata.js')
    return { ok: true, cambio: (await cambiosParaLaFicha(pg, b.ventaId)).find((c) => c.id === x.reclamo.cambio_id) ?? null }
  })
  if (r.status) return r
  if (!r.ok) return delMotor(r)
  return { cambio: r.cambio }
}
