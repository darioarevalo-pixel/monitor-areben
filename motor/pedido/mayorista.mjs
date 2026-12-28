/**
 * El PEDIDO MAYORISTA que manda el catálogo (`bdi-catalogo`, `api/proxy.js`) ⇒ la fila de `pedido_mayorista`
 * (sql/017, 029, 033). Puro. ⛔ es la venta: al confirmar ⛔ hay cobro (ver la 017).
 *
 * 🔑 Bruno (21-oct): sin GN, el pedido NACE DERECHO EN EL ERP ⇒ se reconoce por su `clave` PROPIA (la idempotencia que
 * manda el catálogo, una por confirmación) y la venta de GN es OPCIONAL: el vínculo mientras GN viva (sql/033). Hasta que
 * el catálogo mande `clave`, llega sólo con `gn` y se reconoce por ahí, como antes.
 * `total` = Σ renglones REDONDEADO con la configuración (`redondeo`, sql/029; sin ella ⛔ redondea) — como lo cobra GN —
 * y `total_catalogo` = Σ renglones tal cual.
 */
import { depositoDeId } from '../depositos.mjs'
import { redondear } from '../venta/redondeo.mjs'

const pesos = (x) => Math.round(Number(x) * 100) / 100
export const CLAVE = /^[A-Za-z0-9_-]{8,100}$/
/** Lo que el cliente escribe en el catálogo; el resto se descarta. Hoy va a GN como texto en `comments`. */
export const CAMPOS_CONTACTO = Object.freeze({ nombre: 200, telefono: 60, email: 200, pago: 100, entrega: 300, obs: 2000, cupon: 200 })

/** El contacto, limpio: sólo los campos conocidos, texto recortado y ⛔ vacíos. `null` sin nada; `{ error }` si viene roto. */
export function contactoDe(c) {
  if (c == null) return { contacto: null }
  if (typeof c !== 'object' || Array.isArray(c)) return { error: 'contacto inválido' }
  const contacto = {}
  for (const [k, max] of Object.entries(CAMPOS_CONTACTO)) {
    if (c[k] == null) continue
    if (typeof c[k] !== 'string') return { error: `contacto: ${k} inválido` }
    const t = c[k].trim()
    if (t.length > max) return { error: `contacto: ${k} demasiado largo` }
    if (t) contacto[k] = t
  }
  return { contacto: Object.keys(contacto).length ? contacto : null }
}

/**
 * @param {{ base: 'bdi'|'stunned', origen: 'catalogo'|'admin', clave?: string, gn?: { id: any, number?: any } | null, contacto?: object | null,
 *   pedido: { store_id?: any, items: Array<{product_id: any, size_id?: any, quantity: any, unit_price: any}> }, redondeo?: { paso: number, modo: string } | null }} p
 * @returns {{ fila?: object, error?: string }}
 */
export function pedidoMayoristaDe({ base, origen, clave = null, gn = null, contacto = null, pedido, redondeo = null }) {
  if (clave != null && (typeof clave !== 'string' || !CLAVE.test(clave))) return { error: 'clave inválida' }
  const conGN = gn != null && gn.id != null
  const gnId = conGN ? Number(gn.id) : null
  if (conGN && (!Number.isSafeInteger(gnId) || gnId <= 0)) return { error: 'id de la venta de GN inválido' }
  if (clave == null && !conGN) return { error: 'falta la clave del pedido' }
  if (!['catalogo', 'admin'].includes(origen)) return { error: 'origen inválido' }
  const c = contactoDe(contacto)
  if (c.error) return { error: c.error }
  const items = pedido?.items
  if (!Array.isArray(items) || !items.length) return { error: 'el pedido no tiene renglones' }
  const lineas = []
  for (const i of items) {
    const product_id = Number(i?.product_id)
    const size_id = i?.size_id == null ? null : Number(i.size_id)
    const cantidad = Number(i?.quantity)
    const precio = pesos(i?.unit_price)
    if (!Number.isSafeInteger(product_id) || product_id <= 0 || (size_id !== null && !Number.isSafeInteger(size_id))) return { error: 'renglón sin producto' }
    if (!Number.isInteger(cantidad) || cantidad <= 0) return { error: 'renglón con cantidad inválida' }
    if (!Number.isFinite(precio) || precio < 0) return { error: 'renglón con precio inválido' }
    lineas.push({ product_id, size_id, cantidad, precio })
  }
  const storeId = Number(pedido.store_id)
  return {
    fila: {
      empresa_id: 'areben', marca: base, clave, gn_sale_id: gnId, gn_number: conGN && gn.number != null ? String(gn.number) : null, origen,
      deposito: Number.isFinite(storeId) ? depositoDeId(base, storeId) : null,
      total: redondear(lineas.reduce((s, l) => s + l.precio * l.cantidad, 0), redondeo),
      total_catalogo: pesos(lineas.reduce((s, l) => s + l.precio * l.cantidad, 0)),
      unidades: lineas.reduce((s, l) => s + l.cantidad, 0),
      lineas,
      contacto: c.contacto,
    },
  }
}
