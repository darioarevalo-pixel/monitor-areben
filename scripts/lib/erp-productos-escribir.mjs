// Escribe en `productos` (el espejo de GN) filas que salen del motor (`planProductosErp`). Es un alimentador del espejo, ⛔ una puerta
// que lo lee: lo usan `scripts/erp-productos-espejo.mjs` (la copia de la noche) y `api/_actualizar-inventario.js` (el botón).
const DE_A = 500

/**
 * Dos tandas: un upsert de PostgREST pisa las columnas que manda, y los existentes ⛔ mandan `created_at` ni `sku`.
 * @param {any} sb @param {Array<Record<string, unknown>>} existentes @param {Array<Record<string, unknown>>} nuevos
 */
export async function escribirProductos(sb, existentes, nuevos) {
  for (const filas of [existentes, nuevos]) {
    for (let i = 0; i < filas.length; i += DE_A) {
      const { error } = await sb.from('productos').upsert(filas.slice(i, i + DE_A), { onConflict: 'id' })
      if (error) throw new Error(`escribiendo productos: ${error.message}`)
    }
  }
}
