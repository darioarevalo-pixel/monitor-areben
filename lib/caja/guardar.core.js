/**
 * Cómo queda guardado un renglón en `caja_venta`: la plata la calcula el servidor (`renglones`) y la pantalla agrega lo que el ticket
 * muestra. Lo usan «confirmar» y el cobro de Zattia y Stunned juntas (`api/_caja-dos-marcas.js`). JS plano, sin red.
 */
import { enmascarado } from './gift.core.js'
import { limpiarRepetida } from './repetida.core.js'

const centavos = (n) => Math.round(n * 100) / 100
/** Un texto de la pantalla, recortado, o null. @param {unknown} x @param {number} max */
export const aTexto = (x, max) => (typeof x === 'string' ? x.trim().slice(0, max) : '') || null

/** @param {any} f el renglón calculado @param {any} item el que mandó la pantalla @param {string[] | undefined} promos */
export function renglonGuardado(f, item, promos) {
  const it = item || {}
  // B5: el precio de la etiqueta cuando la cajera lo cambió (lo manda la pantalla: es para mostrar).
  const lista = Number(it.precioLista)
  // La prenda repetida (14-oct): qué contestó la cajera al escanearla de nuevo. Queda para revisar después.
  const repetida = limpiarRepetida(it.repetida)
  const cambiado = Number.isFinite(lista) && lista > 0 && Math.round(lista * 100) !== Math.round(f.precio * 100)
  if (it.gift) return { ...f, nombre: 'Gift card', talle: enmascarado(it.gift), sku: 'GIFTCARD', foto: null, gift: enmascarado(it.gift) }
  return { ...f, nombre: aTexto(it.nombre, 120), talle: aTexto(it.talle, 60), sku: aTexto(it.sku, 80), foto: /^https:\/\//.test(String(it.foto || '')) ? aTexto(it.foto, 500) : null, ...(promos ? { promos } : {}), ...(cambiado ? { precio_lista: lista } : {}), ...(repetida ? { repetida } : {}), ...(it.exhibido === true && !it.conjunto ? { exhibido: true } : {}) }
}

/**
 * 🔑 B5 (Bruno, 11-oct): el descuento a mano y el cambio de precio son LIBRES, pero A LA VISTA: cuánto se rebajó a mano en las prendas
 * y bajando el precio. @param {any[]} filas @param {any[]} conPromo los ítems con sus promos @param {any[]} guardados los de `renglonGuardado`
 */
export const rebajasAMano = (filas, conPromo, guardados) => ({
  prendas: centavos(filas.reduce((s, f, i) => s + (conPromo[i].promos ? 0 : f.cantidad * f.precio - f.importe), 0)),
  precios: centavos(guardados.reduce((s, f) => s + (f.precio_lista ? Math.max(0, f.precio_lista - f.precio) * f.cantidad : 0), 0)),
})
