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
  const que = falla ? 'una falla' : publicidad ? 'publicidad' : giftCard ? 'gift card' : saldo ? 'saldo a favor' : descuento ? 'un descuento a la venta' : null
  return que ? `Zattia y Stunned no se cobran juntas con ${que}: cobrá una y después la otra.` : null
}

/**
 * El cobro de las dos con UNA forma de pago. `partes`: los renglones y el descuento por promo de cada marca.
 * El monto para las 6 cuotas es el de las dos juntas: la tarjeta pasa una sola vez.
 * @param {{ partes: Array<{ linea: string, indices: number[], filas: any[], descuentoVenta?: any }>, medio: any, reglas: any, respuestas: any }} o
 */
export function cobroDosMarcas({ partes, medio, reglas, respuestas }) {
  const aPagar = partes.map((p) => aPagarDe(p.filas, reglas, p.descuentoVenta || null))
  if (aPagar.some((x) => !(x > 0))) throw new Error('Una de las dos marcas queda en $0: cobrá una y después la otra.')
  const total = centavos(aPagar.reduce((s, x) => s + x, 0))
  const hechas = partes.map((p) => {
    const pedidos = pagosDeMedio(medio, { filas: p.filas, reglas, total, ...respuestas })
    return { linea: p.linea, indices: p.indices, pedidos, c: cobro({ filas: p.filas, pagos: pedidos, reglas, descuentoVenta: p.descuentoVenta || null }) }
  })
  const suma = (k) => centavos(hechas.reduce((s, h) => s + h.c[k], 0))
  return { partes: hechas, c: { subtotal: suma('subtotal'), aVenta: suma('aVenta'), total: suma('total'), pagos: hechas.flatMap((h) => h.c.pagos) } }
}
