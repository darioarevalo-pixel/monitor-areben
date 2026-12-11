/**
 * ERP › Stock › «Pedidos cancelados» — vista POR PEDIDO y su ventana (Bruno 11-dic, maqueta aprobada
 * https://claude.ai/artifact/YKagzjHydC5L26Nqws8yPt). Puro: la pantalla es `components/erp/stock/PedidosCancelados.tsx`;
 * la lista sale del motor (`lib/tn/paquete.mjs`, por `api/_erp-stock.js`) y el verbo es `resolver-paquete`.
 *
 * 🗣️ Palabras con APROBACIÓN INICIAL de Bruno (11-dic), a confirmar con Darío: «Pedidos cancelados» (sección) ·
 * «Desempaquetar» · «No encontrado» · «Empaquetado en» · «Vuelve a». La lista tiene SÓLO los cancelados que quedaron
 * empaquetados: el texto de pantalla lo dice («pedidos empaquetados que después se cancelaron»).
 *   · Desempaquetar = la prenda vuelve al Físico (el disponible ⛔ cambia).
 *   · No encontrado = deja de contarse en el paquete y ⛔ vuelve al Físico (baja el disponible).
 */
import { normal } from './stock-lista.core.js'

/** 🏁 Bruno 11-dic: el aviso salta a MÁS de 1 día (la misma constante que el motor, `DIAS_AVISO_PAQUETE`). */
export const TEXTO_DIAS_AVISO = '1 día'

export const EMPAQUETADO_EN = { tienda_nube: 'Tienda Nube', logistica: 'Logística' }

export const nombreDePedido = (p) => `Tienda Nube ${p.numero}`

/** «hace N días» de la columna Cancelado. */
export function haceDias(dias) {
  if (dias == null) return ''
  if (dias <= 0) return 'hoy'
  return dias === 1 ? 'hace 1 día' : `hace ${dias} días`
}

/** El buscador de la pestaña: pedido, cliente o producto. `linea` = la tienda del menú (vacía: todas). */
export function filtrarPedidos(pedidos, { q = '', linea = '' } = {}) {
  const t = normal(q)
  return (pedidos || []).filter((p) => (!linea || p.tienda === linea)
    && (!t || normal(`${nombreDePedido(p)} ${p.numero} ${p.cliente ?? ''} ${p.lineas.map((l) => `${l.nombre} ${l.talleNombre} ${l.sku ?? ''}`).join(' ')}`).includes(t)))
}

/** Lo de abajo de la lista y el aviso de arriba. */
export function resumenPedidos(pedidos) {
  const productos = pedidos.reduce((a, p) => a + p.lineas.reduce((b, l) => b + l.unidades, 0), 0)
  const atrasados = pedidos.filter((p) => p.atrasado).length
  return { pedidos: pedidos.length, productos, atrasados }
}

const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`

export function textoPie({ pedidos, productos }) {
  return `${plural(pedidos, 'pedido', 'pedidos')} · ${plural(productos, 'producto', 'productos')} · pedidos empaquetados que después se cancelaron y nadie dijo qué pasó con el paquete`
}

export function textoAviso(atrasados) {
  if (!atrasados) return null
  return `${atrasados} ${atrasados === 1 ? 'pedido cancelado sigue' : 'pedidos cancelados siguen'} sin resolver hace más de ${TEXTO_DIAS_AVISO}. El aviso también va a Alertas y al mail diario.`
}

/**
 * Lo que cambia en un producto al confirmar: Físico, Pedidos cancelados y Disponible, antes → después.
 * @param {{ estanteria: number, enBolsas: number, disponible: number } | null} fila la de la lista de stock (null: ⛔ está)
 * @param {'desempaquetado' | 'no_encontrado'} accion @param {number} unidades
 */
export function cambioDe(fila, accion, unidades) {
  const antes = { fisico: fila?.estanteria ?? 0, paquete: fila?.enBolsas ?? unidades, disponible: fila?.disponible ?? 0 }
  const vuelve = accion === 'desempaquetado'
  return {
    antes,
    despues: { fisico: antes.fisico + (vuelve ? unidades : 0), paquete: antes.paquete - unidades, disponible: antes.disponible - (vuelve ? 0 : unidades) },
  }
}

/** La ventana arranca con lo que eligió el botón para TODOS los productos; «Vuelve a» = de donde salió al empaquetarse. */
export function lineasIniciales(pedido, accion) {
  return pedido.lineas.map((l) => ({ product_id: l.product_id, size_id: l.size_id, accion, deposito: pedido.deposito }))
}

/** Lo que viaja al servidor: el depósito sólo si vuelve. */
export const paraMandar = (lineas) => lineas.map((l) => ({ product_id: l.product_id, size_id: l.size_id, accion: l.accion, deposito: l.accion === 'desempaquetado' ? l.deposito : null }))

/** El mensaje verde al confirmar (maqueta): «Tienda Nube 169: 1 producto volvió al stock y 1 producto sale del disponible.» */
export function mensajeResuelto({ numero, desempaquetadas, no_encontradas }) {
  const partes = []
  if (desempaquetadas) partes.push(`${desempaquetadas} ${desempaquetadas === 1 ? 'producto volvió' : 'productos volvieron'} al stock`)
  if (no_encontradas) partes.push(`${no_encontradas} ${no_encontradas === 1 ? 'producto sale' : 'productos salen'} del disponible`)
  return `Tienda Nube ${numero}: ${partes.join(' y ')}.`
}
