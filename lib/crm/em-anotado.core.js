/**
 * 🏷️ EM anotado antes de mandar a preparar (Darío 30-nov): la clienta nueva elige EM, Envío Nube ya dio el número, pero
 * todavía no pagó y el pedido no está en Logística (llega recién al mandarlo a preparar). El número se anota en la hoja del
 * pedido y, cuando el pedido llega a Logística, se le pone solo: la forma de entrega EM y el número. Si nunca paga, nunca
 * llega y no pasa nada.
 *
 * Puro: decide qué hacer con un pedido de Logística y el EM anotado. Lo usa `api/_logistica-em.js`.
 */

/** Forma de entrega «EM» en Logística. */
export const FORMA_EM = 1
/** Despachado y Cancelado: ya no se le carga nada. */
const CERRADOS = [4, 5]

/** Un número de EM válido (sólo dígitos, como lo da Envío Nube). */
export function emValido(v) {
  const n = typeof v === 'string' && /^\d{1,10}$/.test(v.trim()) ? Number(v.trim()) : v
  return Number.isInteger(n) && n > 0 && n <= 9_999_999_999 ? n : null
}

/**
 * Qué hacer con el pedido como lo ve Logística.
 *   - `{ t: 'listo' }`: ya tiene ese EM (y la forma EM).
 *   - `{ t: 'forma', desde }`: falta poner la forma EM (después, el número).
 *   - `{ t: 'numero' }`: tiene la forma EM, falta el número.
 *   - `{ t: 'error', motivo }`: no se le carga (cerrado, u otro EM ya cargado: ⛔ se pisa).
 * @param {{ status?: { code?: number }, dispatch_option?: { code?: number } | null, em?: number | string | null }} p
 * @param {number} em
 */
export function queHacer(p, em) {
  const actual = p.em == null || p.em === '' ? null : Number(p.em)
  if (actual === em && p.dispatch_option?.code === FORMA_EM) return { t: 'listo' }
  if (CERRADOS.includes(Number(p.status?.code))) return { t: 'error', motivo: 'El pedido ya está cerrado en Logística.' }
  if (actual != null && actual !== em) return { t: 'error', motivo: `Logística ya tiene otro EM (${actual}).` }
  if (p.dispatch_option?.code !== FORMA_EM) return { t: 'forma', desde: p.dispatch_option?.code ?? null }
  return { t: 'numero' }
}
