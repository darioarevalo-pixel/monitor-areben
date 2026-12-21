/**
 * POSVENTA en Areben Gestión (Bruno 21-dic-2026; maqueta https://claude.ai/artifact/RhE5QPUjgGuvmYgu7tTMyc): lo puro que comparten el
 * servidor (`api/_erp-posventa.js`) y la pantalla (`components/erp/posventa/PosventaErp.tsx`). Las reglas de la incidencia viven en el
 * motor (`motor/posventa/incidencia.core.mjs`).
 *
 * 🔑 El Correo se lee por la consulta pública (`wsFacade.php`), la misma de Seguimiento de envíos, pero con DOS formas (medido 21-dic):
 *   - la pieza nacional (HC-585030905-AR): `action=ondnc` ⇒ trae la historia SIEMPRE;
 *   - el código largo de Tienda Nube / Envío Nube: `action=ecommerce` ⇒ sólo si Envío Nube dejó vinculado el HC (en #7632, ⛔).
 */
import { codigoCorreo, demorada } from '../../motor/posventa/incidencia.core.mjs'
import { leerHistoriaCorreo, leerPiezaCorreo, situacionDe } from '../seguimiento-envios/core.core.js'

/** Lo que se le manda al Correo para un código, o null si el código ⛔ es del Correo. */
export function cuerpoCorreo(codigo) {
  const k = codigoCorreo(codigo)
  if (!k) return null
  return k.clase === 'hc' ? `action=ondnc&producto=HC&id=${k.id}&pais=AR` : `action=ecommerce&id=${encodeURIComponent(k.id)}`
}

/** Cada cuánto se vuelve a preguntar al Correo por una incidencia abierta. */
export const HORAS_LECTURA = 2

/**
 * La respuesta del Correo, leída: `{ pieza, situacion, entregado, volvio, historia: [{ fecha ISO, planta, historia, estado }] }`, la más nueva
 * primero. Sin filas: null (el Correo ⛔ lo encuentra, o cambió la página).
 */
export function lecturaDelCorreo(html, ahora = Date.now()) {
  const filas = leerHistoriaCorreo(html)
  if (!filas.length) return null
  const s = situacionDe(filas, ahora)
  return {
    pieza: leerPiezaCorreo(html),
    situacion: s.situacion,
    entregado: s.situacion === 'entregado' || s.situacion === 'volvio',
    volvio: s.volvio,
    historia: filas.map((f) => ({ fecha: new Date(f.instante).toISOString(), planta: f.planta, historia: f.historia, estado: f.estado })),
  }
}

/** ¿Hay que volver a preguntarle al Correo por esta incidencia? */
export function pideLectura(inc, ahora = Date.now()) {
  if (inc?.estado !== 'abierta' || inc.transporte !== 'correo' || !cuerpoCorreo(inc.codigo)) return false
  if (!inc.correo_leido_en) return true
  return ahora - new Date(inc.correo_leido_en).getTime() >= HORAS_LECTURA * 3_600_000
}

/**
 * El estado del paquete en pantalla (Bruno 21-dic, palabras A de la lámina 8; falta verificarlas con Darío): En camino · En sucursal ·
 * Entregado · Vuelve al remitente · Demorado. `clave` decide el color. ⛔ Del Correo: «Falta el código» (Correo sin código), «Sin datos».
 */
export function estadoDe(inc, ahora = Date.now()) {
  if (inc.transporte === 'correo' && !inc.codigo) return { clave: 'falta', texto: 'Falta el código' }
  if (inc.transporte !== 'correo') return { clave: 'sin-consulta', texto: null }
  const c = inc.correo
  if (!c) return { clave: 'sin-datos', texto: 'Sin datos' }
  if (demorada(inc, ahora)) return { clave: 'demorado', texto: 'Demorado' }
  if (c.entregado) return { clave: 'entregado', texto: 'Entregado' }
  if (c.situacion === 'retiro') return { clave: 'sucursal', texto: 'En sucursal' }
  if (c.volvio) return { clave: 'vuelve', texto: 'Vuelve al remitente' }
  return { clave: 'camino', texto: 'En camino' }
}

/** Las pestañas (palabras A de las láminas 2 a 6). «Demorados» es la roja. */
export const PESTANIAS = [
  { key: 'todas', label: 'Todas' },
  { key: 'recibir', label: 'A recibir' },
  { key: 'despachado', label: 'Despachados' },
  { key: 'proveedor', label: 'Pedidos a proveedores' },
  { key: 'demorados', label: 'Demorados' },
]
export const enPestania = (inc, p, ahora = Date.now()) => p === 'todas' || (p === 'demorados' ? demorada(inc, ahora) : inc.envio === p)

/** Las incidencias juntas por pedido (las de proveedor, por proveedor), el grupo más viejo primero. */
export function porPedido(incs) {
  const grupos = new Map()
  for (const i of incs) {
    const k = i.envio === 'proveedor' ? `p:${i.marca}:${(i.proveedor || '').toLowerCase()}` : i.pedido ? `v:${i.marca}:${i.pedido}` : `i:${i.id}`
    if (!grupos.has(k)) grupos.set(k, { clave: k, pedido: i.envio === 'proveedor' ? null : i.pedido, cliente: i.cliente, proveedor: i.proveedor, marca: i.marca, incidencias: [] })
    grupos.get(k).incidencias.push(i)
  }
  return [...grupos.values()]
}

/** Los nombres de pantalla (palabras A de la lámina 7). */
export const TIPO_TEXTO = { redespacho: 'Redespacho', retorno: 'Retorno', cambio: 'Cambio', devolucion: 'Devolución', falla: 'Falla', pedido_cancelado: 'Pedido cancelado', pedido_proveedor: 'Pedido a proveedor', otro: 'Otro' }
export const TRANSPORTE_TEXTO = { correo: 'Correo Argentino', andreani: 'Andreani', cadete: 'Cadete', otro: 'Otro' }
export const RESPONSABLE_TEXTO = { administracion: 'Administración', deposito: 'Depósito', local: 'Local', bruno: 'Bruno' }
export const CIERRE_TEXTO = { recibido: 'Recibir', entregado: 'Entregado', no_volvio: 'No volvió', cerrada: 'Cerrar incidencia' }
