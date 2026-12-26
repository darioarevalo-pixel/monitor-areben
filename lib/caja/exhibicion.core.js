/**
 * Caja — se vendió el EXHIBIDO (Bruno, 26-dic): queda «Pendiente de exhibición» hasta que alguien exhibe otro. JS plano, sin red.
 * 🔑 Sólo Zattia: ⛔ Stunned, ⛔ bikinis (las dos partes van juntas), ⛔ gift cards.
 */

export const claveVariante = (x) => `${Number(x.product_id)}_${Number(x.size_id)}`

/** ¿Este renglón guardado puede marcarse como exhibido? @param {any} r @param {string} linea */
export const admiteExhibido = (r, linea) => linea === 'zattia' && !r.conjunto && !r.gift

/** Las filas de `caja_exhibicion` de una venta recién guardada. @param {any} venta la fila de `caja_venta` */
export function filasDeVenta(venta) {
  const por = new Map()
  for (const r of (venta && venta.renglones) || []) {
    if (!r || r.exhibido !== true || !admiteExhibido(r, r.linea)) continue
    por.set(claveVariante(r), {
      store: venta.store, product_id: Number(r.product_id), size_id: Number(r.size_id), sku: r.sku ?? null, nombre: r.nombre ?? null, talle: r.talle ?? null,
      origen: 'venta', venta_id: venta.id, creado_por: venta.usuario ?? null,
    })
  }
  return [...por.values()]
}

/** ¿La fila cuenta? La de una venta, recién cuando está COBRADA (⛔ esperando la transferencia) y mientras ⛔ se cancele o anule. */
export function cuenta(fila) {
  if (fila.origen !== 'venta') return true
  const v = fila.venta
  return !!v && !v.anulada && !['esperando_pago', 'cancelada', 'descartada'].includes(v.estado)
}

/**
 * Lo pendiente, una línea por variante, de la más vieja a la más nueva. La que ⛔ tiene otra en el local ⛔ se muestra: queda
 * abierta y aparece cuando llega de Reposición.
 * @param {any[]} filas abiertas @param {Map<string, number>} local el stock del local por `claveVariante` @param {Map<string, string>} [codigos]
 */
export function pendientesDe(filas, local, codigos = new Map()) {
  const por = new Map()
  for (const f of filas || []) {
    const k = claveVariante(f)
    if (!cuenta(f) || por.has(k) || !((local.get(k) || 0) > 0)) continue
    por.set(k, { product_id: Number(f.product_id), size_id: Number(f.size_id), sku: f.sku ?? null, barcode: codigos.get(k) ?? null, nombre: f.nombre ?? '', talle: f.talle ?? '', local: local.get(k) })
  }
  return [...por.values()]
}
