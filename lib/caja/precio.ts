/**
 * Caja — EL PRECIO DE UNA PRENDA, según su línea (Bruno, 16-oct-2026).
 *
 * 🔑 **Zattia**: el de la etiqueta (`construirPrecios`: su Tienda Nube con la oferta vigente, si no
 * `retailer_price`), y la prenda de feria al precio de SU campaña de Liquidación (`precioDeFeria`).
 *
 * 🔑 **Stunned: SÓLO su Tienda Nube** (store 7516263, ⛔ la de Zattia), con la oferta vigente. ⛔ la lista
 * de GN, ⛔ la feria. Sin la prenda en su tienda ⇒ sin precio: el renglón pide que se escriba.
 * 🔑 **Salvo el precio LOCAL cargado en el ERP** (Bruno, 28-oct: «el precio en local igual al de Tienda Nube o
 * distinto»): la lista `local` del motor sigue a lo que cobra TN; si alguien la CARGA, el local cobra ESA
 * (`localStunned`, product_id → precio, sólo lo cargado: lo lee la config de la Caja). La foto y si está en
 * oferta siguen saliendo de TN.
 *
 * 🔴 Por qué existe (16-oct): el POS le pasaba a Stunned el índice de ZATTIA ⇒ `matchTn` ⛔ enganchaba y
 * caía a `retailer_price`. La REMERA S-MAIL GREY se cobraba $31.490 con la etiqueta en $22.090: 25 de
 * los 40 productos de Stunned tienen oferta en su tienda. Es el mismo pozo que `useTnImages.ts` cuenta
 * para Márgenes (23-ago).
 */
import { construirPrecios } from '@/lib/etiquetas/core'
import { esStunned } from '@/lib/lineas'
import { ofertaVigente } from '@/lib/tienda'
import { imagenDe, matchTn, type IndiceTn } from '@/lib/tn'
import { precioDeCampania, precioDeFeria } from './core.core.js'

type ProductoCaja = Parameters<typeof construirPrecios>[0][number]

/** `oferta`: la prenda de Stunned está en oferta en su tienda ⇒ paga la oferta de su línea (`PCT_OFERTA_DE_LINEA`, 26-oct). */
export type PrecioDeCaja = { precio: number | null; fueraDeTn: boolean; foto: string | null; categorias: string[]; oferta: boolean; /** La lista de Tienda Nube cuando la prenda está en oferta allá (el tachado del tótem); null si ⛔. */ antes?: number | null }

/**
 * ¿La prenda es de Stunned? Sólo en Zattia (en BDI el prefijo `STU` ⛔ significa nada). Mira el SKU del
 * producto y, si viene, el de la variante: hay productos de GN sin SKU propio.
 */
export const esDeStunned = (store: string, producto: { sku?: string | null }, skuVariante?: string | null): boolean =>
  store === 'zattia' && (esStunned(producto.sku) || esStunned(skuVariante))

/**
 * 🔴 La prenda de Stunned que nació HOY en el ERP (Drop 3, 4-dic: «escaneo y no anda»): el escaneo la encuentra (lee el ERP),
 * pero el espejo `productos` la trae recién a la noche ⇒ sin producto ⛔ había precio, aunque el local estuviera CARGADO.
 * `localStunned` sólo tiene productos de Stunned, así que estar ahí alcanza: se cobra ése. Sin carga ⇒ null (como antes).
 */
export function precioSinEspejo(productId: number | string, localStunned: Record<string, number> | null | undefined): PrecioDeCaja | null {
  const local = localStunned?.[String(productId)]
  return local != null && local > 0 ? { precio: local, fueraDeTn: false, foto: null, categorias: [], oferta: false, antes: null } : null
}

/**
 * El precio, la foto y las categorías de Tienda Nube de una prenda en la Caja. `idx` es el índice de la
 * marca, `idxStunned` el de la tienda de Stunned (null mientras carga, como `idx`).
 */
export function precioDeCaja(
  producto: ProductoCaja,
  o: { store: string; skuVariante?: string | null; idx: IndiceTn; idxStunned: IndiceTn | null; reglas: Parameters<typeof precioDeFeria>[0]; localStunned?: Record<string, number> | null },
): PrecioDeCaja {
  if (esDeStunned(o.store, producto, o.skuVariante)) {
    if (!o.idxStunned) return { precio: null, fueraDeTn: false, foto: null, categorias: [], oferta: false }
    const tn = matchTn(producto, o.idxStunned)
    const vigente = ofertaVigente(tn?.price, tn?.promo_price)
    const local = o.localStunned?.[String(producto.id)]
    const precio = local != null && local > 0 ? local : vigente.aCobrar
    return { precio: precio && precio > 0 ? precio : null, fueraDeTn: false, foto: imagenDe(producto, o.idxStunned), categorias: tn?.categories ?? [], oferta: vigente.enOferta, antes: vigente.enOferta && !(local != null && local > 0) ? (vigente.lista ?? null) : null }
  }
  const { precios, promos, fueraDeTn } = construirPrecios([producto], o.idx)
  // 🔑 La prenda de feria va al precio de SU campaña (13-oct): el de TN puede ser el de la «Feria Online».
  // 🔑 La campaña que manda el precio del local (Cyber, 1-nov): el escrito, ⛔ el cruce por nombre con TN.
  const deCampania = precioDeCampania(o.reglas, Number(producto.id))
  const precio = precioDeFeria(o.reglas, Number(producto.id)) ?? deCampania ?? (precios[producto.id] || null)
  // El tachado: la lista de TN sólo si el precio ES el de la oferta de TN (⛔ el de una campaña del local o de feria).
  const deTn = precio != null && precio === precios[producto.id] ? (promos[producto.id]?.normal ?? null) : null
  return { precio, fueraDeTn: deCampania == null && fueraDeTn.has(producto.id), foto: imagenDe(producto, o.idx), categorias: matchTn(producto, o.idx)?.categories ?? [], oferta: false, antes: deTn }
}
