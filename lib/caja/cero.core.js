/**
 * 🎁 **LA VENTA EN $0** (Bruno 21-dic: «no me deja vender en cero pesos»). Con el descuento a mano —a la venta o a los productos—
 * hasta dejar el total en $0, `cobro()` cortaba con «Pago 1: queda en $0»: un pago en $0 ⛔ es un pago. Ahora la venta en $0 se
 * REGISTRA sin forma de pago, como la publicidad que cubre todo (`publicidad.core.js`), pero SIEMPRE con el PIN de la encargada y un
 * MOTIVO escrito (Bruno, elegido entre opciones: «PIN de la encargada» y «Motivo obligatorio»). Sólo al ERP (GN ⛔ toma una venta sin pagos).
 *
 * La pantalla y el servidor usan ESTE núcleo: la pantalla para saber que el total dio $0 y pedir PIN y motivo; el servidor lo vuelve a
 * exigir (sin él, la venta en $0 se arma con `curl`). La publicidad, la gift card y el saldo a favor tienen su camino: acá ⛔ entran.
 *
 * JS plano (sin red ni base): lo importa `api/_caja.js`, que corre en Node sin el compilador de Next.
 */

import { rebajaDeVenta, subtotal } from './core.core.js';

export const MOTIVO_CERO_MIN = 3;
export const MOTIVO_CERO_MAX = 200;

const centavos = (/** @type {number} */ x) => Math.round(x * 100) / 100;

/**
 * El cobro de una venta que con sus descuentos queda en $0, o `null` si queda algo a pagar (va por `cobro()` como siempre).
 * La misma forma que `cobro()`, sin pagos. TIRA si el descuento está mal (lo mismo que `cobro()`).
 * @param {{ filas: any[], reglas: any, descuentoVenta: any }} a
 * @returns {{ subtotal: number, aVenta: number, pagos: never[], total: 0, descuentoVenta: number } | null}
 */
export function cobroEnCero({ filas, reglas, descuentoVenta }) {
  if (!Array.isArray(filas) || !filas.length) return null;
  const sub = subtotal(filas);
  const { aVenta } = rebajaDeVenta(filas, reglas, descuentoVenta ?? null);
  if (centavos(sub - aVenta) > 0) return null;
  return { subtotal: sub, aVenta, pagos: [], total: 0, descuentoVenta: sub };
}

/**
 * Lo que manda la pantalla para la venta en $0: `{ motivo }`. Devuelve `{ motivo }` limpio, `null` si ⛔ vino, o `{ error }`.
 * @param {any} x @returns {{ motivo: string } | { error: string } | null}
 */
export function leerCero(x) {
  if (x == null) return null;
  const motivo = typeof x === 'object' && typeof x.motivo === 'string' ? x.motivo.trim() : '';
  if (motivo.length < MOTIVO_CERO_MIN || motivo.length > MOTIVO_CERO_MAX) return { error: 'Escribí el motivo.' };
  return { motivo };
}

/**
 * La nota que queda en la ficha de la venta del ERP (la de la cajera, si escribió una, va primero). ⛔ Más de 300 caracteres
 * (el tope de la nota de la Caja).
 * @param {{ motivo: string, autoriza: string }} cero @param {string | null} nota
 */
export function notaConCero(cero, nota) {
  const linea = `Venta en $0 · Motivo: ${cero.motivo} · Autorizó: ${cero.autoriza}`;
  return (nota ? `${nota}\n${linea}` : linea).slice(0, 300);
}
