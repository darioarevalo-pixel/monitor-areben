/**
 * «ALERTA DE STOCK» — la abre el CAMBIO DE PRODUCTOS de un pedido de Tienda Nube con motivo «Sin stock» (Bruno 13-dic-2026).
 *
 * El cambio resta lo que faltó en la ubicación donde se vendió (el ajuste del motor). Si DESPUÉS de ese ajuste el sistema todavía
 * tiene unidades de ese producto en CUALQUIER ubicación, se abre esta alerta. Bruno: «lo importante es que esa alerta la genere
 * incluso cuando el stock de otra ubicacion esta includido, no es que mira solo el stock de la ubicacion donde se arma» y «por atras
 * esa alerta le llega a lorena» ⇒ «Igual que No encontrado» (13-dic): una fila en Alertas y una tarea «Verificar stock» en la Agenda
 * de Administración (`agenda-no-encontrado.core.js`).
 *
 * La cierra un ajuste aplicado de ese producto en CUALQUIER ubicación, posterior a la alerta (⛔ el del propio cambio).
 * Puro: lo usan `api/_erp-cambio-tn.js` (abrir) y `api/_alertas.js` (cerrar, tareas).
 */
import { VIVAS } from './core.core.js'

export const TIPO_STOCK = 'alerta-stock'
export const NOMBRE_STOCK = 'Alerta de stock'
/** El `ref` del ajuste que hace el propio cambio (motor `corregirProductos` con `tn`): ⛔ cierra la alerta que él abre. */
export const REF_AJUSTE_CAMBIO = 'cambio-sin-stock:'

/** `store` = la base (bdi · zattia); Stunned vive en la de Zattia y se distingue por `linea`. */
export const claveStock = (store, pid, sid) => `${TIPO_STOCK}:${store}:${pid}:${sid}`

const historial = (a) => (Array.isArray(a?.historial) ? a.historial : [])

/** Lo que queda en cada ubicación (`{ deposito: n }`) ⇒ ¿hay algo en alguna? */
export const quedaAlgo = (quedan) => Object.values(quedan || {}).some((n) => Number(n) > 0)

/**
 * La fila a guardar (upsert por `clave`), o null si ⛔ queda nada en ninguna ubicación. Si la misma alerta ya está viva, se
 * actualiza (otro cambio sobre el mismo producto); si estaba resuelta, se REABRE.
 * @param {{ store: string, linea: string, pid: number, sid: number, sku?: string|null, titulo: string, deposito: string,
 *   quedan: Record<string, number>, pedido?: number|null, venta?: number|null, persona?: string|null }} c
 * @param {any|null} previa  la alerta con esa clave, si existe
 */
export function alertaDeCambio(c, previa, ahora) {
  if (!quedaAlgo(c.quedan)) return null
  const datos = { pid: Number(c.pid), sid: Number(c.sid), sku: c.sku ?? null, deposito: c.deposito, quedan: c.quedan, pedido: c.pedido ?? null, venta: c.venta ?? null, persona: c.persona ?? null }
  const nota = `Sin stock en el cambio${c.pedido ? ` del pedido ${c.pedido}` : ''}`
  if (previa && VIVAS.includes(previa.estado)) {
    return { ...previa, titulo: c.titulo, datos, actualizada_en: ahora, historial: [...historial(previa), { cuando: ahora, que: 'otra vez', quien: c.persona ?? null, nota }] }
  }
  if (previa) {
    return { ...previa, estado: 'reabierta', resuelta_en: null, resuelta_por: null, como: null, nota: null, titulo: c.titulo, datos, actualizada_en: ahora,
      historial: [...historial(previa), { cuando: ahora, que: 'reabierta', quien: c.persona ?? null, nota }] }
  }
  return {
    clave: claveStock(c.store, c.pid, c.sid), tipo: TIPO_STOCK, store: c.store, linea: c.linea, titulo: c.titulo, datos,
    estado: 'abierta', abierta_en: ahora, actualizada_en: ahora, historial: [{ cuando: ahora, que: 'abierta', quien: c.persona ?? null, nota }],
  }
}

/** «Depósito minorista 0 · Local 3», en el orden en que vienen. `nombres`: id del depósito → nombre. */
export const textoQuedan = (quedan, nombres = {}) => Object.entries(quedan || {}).map(([d, n]) => `${nombres[d] ?? d} ${n}`).join(' · ')

/**
 * Las «Alerta de stock» que abrió el cambio de UN pedido, para el historial de su venta (la alerta vive en Alertas; ⛔ en la venta).
 * Cada vez que un cambio de ese pedido la abrió, la reabrió o la volvió a tocar (`historial` de la alerta, nota «… del pedido N»).
 * @param {any[]} filas  las alertas `alerta-stock` de la tienda
 * @param {number} pedido  el número del pedido de Tienda Nube
 * @param {Record<string, string>} nombres  id del depósito → nombre
 * @returns {Array<{ cuando: string, titulo: string, quedan: string }>}
 */
export function alertasDelPedido(filas, pedido, nombres = {}) {
  const nota = `Sin stock en el cambio del pedido ${pedido}`
  const out = []
  for (const a of filas || []) {
    for (const h of historial(a)) {
      if (h?.nota !== nota) continue
      out.push({ cuando: h.cuando, titulo: a.titulo, quedan: Number(a.datos?.pedido) === Number(pedido) ? textoQuedan(a.datos?.quedan, nombres) : '' })
    }
  }
  return out
}
