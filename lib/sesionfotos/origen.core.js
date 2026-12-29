/**
 * **De dónde se retira un producto (Depósito o Local)**: la regla, una sola vez. `core.ts` la re-exporta para la pantalla y la usa
 * también el servidor (`lib/mcp/solicitud-fotos.core.js`): los handlers de `api/` ⛔ importan TypeScript. El porqué, en `core.ts`.
 */

/** @typedef {'deposito' | 'local'} Origen */
/** @typedef {{ local: number, deposito: number }} StockPartido */

/**
 * ¿El stock ubica el producto de UN SOLO lado?
 * @param {StockPartido} v @param {number} qty @returns {Origen | null}
 */
export function ubicaSola(v, qty) {
  const q = Math.max(1, Number(qty) || 1)
  const dep = (Number(v.deposito) || 0) >= q
  const loc = (Number(v.local) || 0) >= q
  if (dep === loc) return null // alcanza en los dos, o en ninguno
  return dep ? 'deposito' : 'local'
}

/**
 * @param {StockPartido} v @param {number} qty @param {Origen} prioridad @param {Origen} [origenManual] @returns {Origen}
 */
export function origenDe(v, qty, prioridad, origenManual) {
  const solo = ubicaSola(v, qty)
  if (solo) return solo
  if (origenManual) return origenManual
  const q = Math.max(1, Number(qty) || 1)
  return prioridad === 'local' ? ((Number(v.local) || 0) >= q ? 'local' : 'deposito') : (Number(v.deposito) || 0) >= q ? 'deposito' : 'local'
}
