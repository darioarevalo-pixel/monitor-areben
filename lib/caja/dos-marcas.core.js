/**
 * **Zattia y Stunned en un solo cobro** (`d59f1f3e`; Bruno, 25-dic: «Lo simple»). Se escanea todo y se cobra UNA vez, con una
 * forma de pago; por detrás son DOS ventas, una por marca, porque una venta de Areben Gestión es de una sola marca.
 *
 * 🔑 Cada marca hace SU cuenta (promos, % de la forma de pago, redondeo), la misma que haría cobrada sola, y el total es la suma:
 * ⛔ se reparte nada. Por eso ⛔ va con varios pagos, gift card, saldo a favor, descuento a la venta, publicidad ni $0: ahí se
 * cobra por separado, como siempre.
 *
 * JS plano, sin red: la pantalla y el servidor usan ESTE.
 */
import { aPagarDe, cobro, pagosDeMedio } from './core.core.js'

const centavos = (n) => Math.round(n * 100) / 100

/**
 * Los renglones de cada marca (sus índices en el pedido), primero la de la Caja. Una sola marca ⇒ una sola parte.
 * @param {string[]} lineas la de cada renglón @returns {Array<{ linea: string, indices: number[] }>}
 */
export function partesPorMarca(lineas) {
  const partes = new Map()
  ;(lineas || []).forEach((l, i) => partes.set(l, [...(partes.get(l) || []), i]))
  return [...partes].map(([linea, indices]) => ({ linea, indices })).sort((a, b) => Number(a.linea === 'stunned') - Number(b.linea === 'stunned'))
}

/** Lo que impide cobrarlas juntas, o null. @param {Record<string, unknown>} o */
export function porQueSeparadas({ falla, publicidad, giftCard, saldo, descuento }) {
  const que = falla ? 'Falla no válida' : publicidad ? 'Publicidad no válida' : giftCard ? 'Gift card no válida' : saldo ? 'Forma de pago no válida' : descuento ? 'Descuento a la venta no válido' : null
  return que ? `${que} para venta mixta (Zattia - Stunned): cobralas por separado.` : null
}

/**
 * El cobro de las dos con UNA forma de pago. `partes`: los renglones y el descuento por promo de cada marca.
 * El monto para las 6 cuotas es el de las dos juntas: la tarjeta pasa una sola vez.
 * @param {{ partes: Array<{ linea: string, indices: number[], filas: any[], descuentoVenta?: any }>, medio: any, reglas: any, respuestas: any }} o
 */
export function cobroDosMarcas({ partes, medio, reglas, respuestas }) {
  const aPagar = partes.map((p) => aPagarDe(p.filas, reglas, p.descuentoVenta || null))
  if (aPagar.some((x) => !(x > 0))) throw new Error('Una marca queda en $0 en la venta mixta (Zattia - Stunned): cobralas por separado.')
  const total = centavos(aPagar.reduce((s, x) => s + x, 0))
  const hechas = partes.map((p) => {
    const pedidos = pagosDeMedio(medio, { filas: p.filas, reglas, total, ...respuestas })
    return { linea: p.linea, indices: p.indices, pedidos, c: cobro({ filas: p.filas, pagos: pedidos, reglas, descuentoVenta: p.descuentoVenta || null }) }
  })
  const suma = (k) => centavos(hechas.reduce((s, h) => s + h.c[k], 0))
  return { partes: hechas, c: { subtotal: suma('subtotal'), aVenta: suma('aVenta'), total: suma('total'), pagos: hechas.flatMap((h) => h.c.pagos) } }
}

/**
 * Con cuánto pagó, en cada venta: la primera por su total justo y la segunda con el resto ⇒ el vuelto es el del cobro entero y sale
 * UNA vez. null si ⛔ dijo con cuánto, o si ⛔ alcanza.
 * @param {number | null} pagaCon @param {number[]} totales @returns {Array<number | null>}
 */
export function repartirPagaCon(pagaCon, totales) {
  const total = centavos(totales.reduce((s, x) => s + x, 0))
  if (pagaCon == null || pagaCon < total) return totales.map(() => null)
  return totales.map((t, i) => (i < totales.length - 1 ? t : centavos(pagaCon - centavos(total - t))))
}

/** ¿Es la segunda venta de un cobro de las dos? La espera, el pago y las acciones viven en la primera. */
export const esSegunda = (v) => !!(v && v.a_mano && v.a_mano.junta && !v.a_mano.junta.primera)
/** El id de la otra venta del mismo cobro, o null. @returns {string | null} */
export const idDeLaOtra = (v) => (v && v.a_mano && v.a_mano.junta && v.a_mano.junta.id) || null

/**
 * Las dos ventas como UN cobro, para la pantalla que espera la transferencia: los renglones y los pagos de las dos y el total sumado.
 * El id es el de la primera, que es la que espera el pago por el total.
 */
export function comoUnCobro(primera, segunda) {
  const suma = (k) => centavos(Number(primera[k] || 0) + Number(segunda[k] || 0))
  const am = (k) => centavos(Number(primera.a_mano?.[k] || 0) + Number(segunda.a_mano?.[k] || 0))
  return {
    ...primera, juntas: [primera, segunda],
    renglones: [...(primera.renglones || []), ...(segunda.renglones || [])], pagos: [...(primera.pagos || []), ...(segunda.pagos || [])],
    subtotal: suma('subtotal'), total: suma('total'), a_mano: { ...primera.a_mano, venta: am('venta'), prendas: am('prendas'), precios: am('precios') },
  }
}

/** Las pendientes con cada cobro de las dos que ESPERA la transferencia en UN solo cartel. Lo demás, como vino. */
export function pendientesJuntas(ventas) {
  const porId = new Map(ventas.map((v) => [v.id, v]))
  const espera = (v) => v && v.estado === 'esperando_pago'
  return ventas.filter((v) => !(espera(v) && esSegunda(v) && espera(porId.get(idDeLaOtra(v))))).map((v) => {
    const otra = espera(v) && !esSegunda(v) ? porId.get(idDeLaOtra(v)) : null
    return otra ? comoUnCobro(v, otra) : v
  })
}
