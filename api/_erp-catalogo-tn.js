/**
 * LO PUBLICADO EN LA TIENDA, cada variante con la suya de Areben Gestión: lo que ofrecen los buscadores de «Cambiar producto» (el del
 * pedido, `_erp-cambio-tn.js`, y el cambio con envío, `_erp-cambio-envio.js`). ⛔ Archivo `_`: NO es una ruta.
 */
const num = (v) => (v == null || v === '' ? 0 : Number(v) || 0)

/** El índice de variantes ERP ↔ TN (como `vinculo-db.mjs`): vínculo, código de barras, SKU. */
export async function indiceDe(pg) {
  const { indiceDeVariantes } = await import('../motor/depositos.mjs')
  const q = async (sql, p) => (await pg.query(sql, p)).rows
  const kits = (await q(`select to_regclass('public.tn_kit_pieza') is not null as hay`))[0].hay ? await q('select variant_id, n, product_id, size_id, cantidad from tn_kit_pieza order by variant_id, n') : []
  return indiceDeVariantes(await q('select product_id, size_id, sku, barcode from variante order by product_id, size_id'), await q('select variant_id, product_id, size_id from tn_vinculo'), kits)
}
export const deTN = (indice, tv) => (indice.piezasTN?.(tv.variant_id) ? null : indice.porVarianteTN?.(tv.variant_id) ?? indice.porBarcode?.(tv.barcode) ?? indice.porSku?.(String(tv.sku ?? '').trim().toUpperCase()) ?? null)

/** Las variantes PUBLICADAS (el espejo `tn_variante`), con el precio que cobra la tienda (el promocional si hay). Sin cruce, `erp` null. */
export async function listaPublicada(pg, tienda, indice) {
  const filas = (await pg.query(`select v.variant_id::text, v.tn_product_id::text, v.sku, v.barcode, v.valores, v.precio::float, v.precio_promocional::float, p.nombre
      from tn_variante v join tn_producto p on p.tienda = v.tienda and p.tn_id = v.tn_product_id where v.tienda = $1 and p.publicado`, [tienda])).rows
  return filas.map((f) => {
    const erp = deTN(indice, f)
    return { variant_id: Number(f.variant_id), product_id: Number(f.tn_product_id), nombre: f.nombre ?? '', valores: f.valores ?? [], sku: f.sku ?? null,
      precio: num(f.precio_promocional) > 0 ? num(f.precio_promocional) : num(f.precio), erp: erp ? { product_id: Number(erp.product_id), size_id: Number(erp.size_id) } : null }
  })
}

/** El catálogo con lo que se puede mandar de cada uno (`disponibleParaEnviar`, del motor). Puro: son dos lecturas que se piden a la vez. */
export const conDisponible = (publicado, hay) => publicado.map((i) => ({ ...i, disponible: i.erp ? Math.max(0, hay.get(`${i.erp.product_id}:${i.erp.size_id}`) ?? 0) : 0 }))
/** El catálogo, sin el stock: para nombre, precio y vínculo (al GUARDAR, si queda o no lo decide el motor). */
export const catalogoDe = async (pg, tienda) => listaPublicada(pg, tienda, await indiceDe(pg))
export const nombreDeItem = (x) => [x.nombre, ...x.valores].filter(Boolean).join(' · ')
/** Los elegidos, como los pide el motor: uno por variante con su cantidad. null = alguno ⛔ está vinculado. */
export function entranDe(items, variantes, extra = {}) {
  const entra = new Map()
  for (const id of variantes) {
    const i = items.find((x) => String(x.variant_id) === String(id))
    if (!i?.erp) return null
    const e = entra.get(i.variant_id) ?? { product_id: i.erp.product_id, size_id: i.erp.size_id, cantidad: 0, precio: i.precio, nombre: nombreDeItem(i), ...extra }
    e.cantidad++; entra.set(i.variant_id, e)
  }
  return [...entra.values()]
}
