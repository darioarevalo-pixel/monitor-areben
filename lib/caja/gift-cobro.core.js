/**
 * La gift card en el cobro (Darío y Bruno, 12/14-dic). JS plano y sin red: la pantalla y el servidor hacen la MISMA cuenta.
 *
 * - **VENDERLA** es un renglón más, del producto «Gift card» del ERP, con su monto de precio: lleva el % de la forma de pago como una
 *   prenda a lista ($100.000 en efectivo con 15 % se pagan $85.000). ⛔ Entra en promos ni lleva descuento a mano.
 * - **PAGAR con ella** tapa renglones a lo que dice la etiqueta, sin % ni redondeo; **lo que falta se cobra como siempre**, con el % de
 *   su forma de pago SOBRE LA DIFERENCIA. Tapa primero lo que está en OFERTA: ahí la forma de pago ⛔ descuenta, y así la clienta
 *   conserva el descuento en el resto.
 *   ⇒ `filasConGift` saca de los renglones lo que tapó, y todo lo de siempre (`pagosDeMedio`, `exigirFeria`, `cobro`) corre sobre lo que
 *   queda: ⛔ hay otra cuenta de la plata.
 * - El SALDO lo cuida la base (`sql/migrate-caja-gift-uso.sql`), en la misma transacción de la venta.
 * - 💳 **El SALDO A FAVOR de una clienta, por DNI** (Bruno 18-dic: «Gift card o DNI», sale JUNTO con la gift card) paga IGUAL que la tarjeta:
 *   a lista, tapa primero la oferta, y lo que falta se cobra como siempre. Va con la cuenta `CUENTA_SALDO`; el saldo lo cuida el MOTOR al
 *   registrar la venta (`SALDO_INSUFICIENTE`, con la ficha bloqueada).
 */
import { CUENTA_GIFT, CUENTA_SALDO, cobro, idsDeFeria, rebajaDeVenta, subtotal } from './core.core.js'
import { enmascarado, esCodigo, normalizarCodigo } from './gift.core.js'

/** Lo mínimo para comprar o recargar una tarjeta (Bruno, 12-dic). */
export const MIN_GIFT = 30_000
export const MAX_GIFT = 1_000_000
/** Las que entran en una venta, entre vendidas y usadas. */
export const MAX_TARJETAS = 10
export const SKU_GIFT = 'GIFTCARD'

const exigir = (/** @type {unknown} */ cond, /** @type {string} */ msg) => { if (!cond) throw new Error(msg) }
const centavos = (/** @type {number} */ n) => Math.round(n * 100) / 100
const pesos = (/** @type {number} */ n) => `$${n.toLocaleString('es-AR')}`

/** ¿El monto sirve para vender o recargar? Devuelve qué está mal, o null. @param {unknown} monto @returns {string | null} */
export function errorDeMonto(monto) {
  const m = Number(monto)
  if (!Number.isInteger(m)) return 'El monto va en pesos, sin centavos.'
  if (m < MIN_GIFT) return `El mínimo es ${pesos(MIN_GIFT)}.`
  if (m > MAX_GIFT) return `El máximo es ${pesos(MAX_GIFT)}.`
  return null
}

/**
 * Las tarjetas de la venta, validadas: las que se venden (renglones con `gift`) y con las que se paga. null si ⛔ hay ninguna.
 * @param {{ items: any[], usadas?: any[] | null, conDescuento?: boolean }} p `conDescuento`: hay un descuento a mano a la venta o publicidad
 * @returns {{ ventas: { codigo: string, monto: number }[], canjes: { codigo: string, monto: number }[] } | null}
 */
export function leerGift({ items, usadas, conDescuento = false }) {
  const vendidas = (items || []).filter((it) => it && it.gift)
  const con = Array.isArray(usadas) ? usadas : []
  if (!vendidas.length && !con.length) return null
  exigir(vendidas.length + con.length <= MAX_TARJETAS, `Hasta ${MAX_TARJETAS} gift cards por venta.`)
  exigir(!vendidas.length || !con.length, 'Una gift card no se paga con otra gift card.')
  const codigo = (/** @type {unknown} */ x) => { const c = normalizarCodigo(x); exigir(esCodigo(c), 'El número de la gift card está mal leído: escaneala de nuevo.'); return c }
  const ventas = vendidas.map((it) => {
    exigir(Number(it.cantidad) === 1, 'Cada gift card va en su renglón.')
    const mal = errorDeMonto(it.precio)
    exigir(!mal, `Gift card: ${mal}`)
    exigir(!it.rebaja && !it.descuento && !conDescuento, 'La gift card no lleva descuento a mano: sólo el de la forma de pago.')
    return { codigo: codigo(it.gift), monto: Number(it.precio) }
  })
  const canjes = con.map((u) => {
    const monto = centavos(Number(u && u.monto))
    exigir(Number.isFinite(monto) && monto > 0, 'Falta cuánto se usa de la gift card.')
    return { codigo: codigo(u.codigo), monto }
  })
  const todos = [...ventas, ...canjes].map((x) => x.codigo)
  exigir(new Set(todos).size === todos.length, 'La misma gift card está dos veces.')
  return { ventas, canjes }
}

/**
 * El saldo a favor con que se paga, validado: `{ doc, monto }`, o null si ⛔ hay. ⛔ Compra una gift card (la tarjeta se paga con plata).
 * @param {{ items: any[], saldo?: any }} p
 * @returns {{ doc: string, monto: number } | null}
 */
export function leerSaldo({ items, saldo }) {
  if (saldo == null) return null
  const doc = String((saldo && saldo.doc) ?? '').replace(/\D/g, '')
  exigir(/^\d{7,11}$/.test(doc), 'Falta el DNI del saldo a favor.')
  const monto = centavos(Number(saldo.monto))
  exigir(Number.isFinite(monto) && monto > 0, 'Falta cuánto se usa del saldo a favor.')
  exigir(!(items || []).some((it) => it && it.gift), 'Una gift card no se paga con saldo a favor.')
  return { doc, monto }
}

/** Las promos se calculan SIN las gift cards y los renglones vuelven en su orden. @param {any[]} items @param {(prendas: any[]) => any} aplicar */
export function promosSinGift(items, aplicar) {
  if (!items.some((it) => it && it.gift)) return aplicar(items)
  const prendas = items.filter((it) => !it.gift)
  const r = prendas.length ? aplicar(prendas) : { items: [], venta: null, aplicadas: [], regalos: [] }
  let i = 0
  return { ...r, items: items.map((it) => (it.gift ? it : r.items[i++])) }
}

/** Cuánto se usa de cada tarjeta: en el orden en que se escanearon, hasta cubrir. @param {{ codigo: string, saldo: number }[]} tarjetas @param {number} aPagar */
export function repartirUso(tarjetas, aPagar) {
  let resto = centavos(aPagar)
  return tarjetas.map((t) => {
    const monto = centavos(Math.max(0, Math.min(Number(t.saldo) || 0, resto)))
    resto = centavos(resto - monto)
    return { codigo: t.codigo, monto }
  })
}

/**
 * Lo que queda por cobrar después de la gift card: los renglones sin lo que tapó (la oferta primero) y la rebaja a la venta en pesos.
 * @template {{ product_id: number, importe: number }} F
 * @param {{ filas: F[], usado: number, reglas: any, descuentoVenta: any }} p
 * @returns {{ filas: F[], descuentoVenta: { tipo: 'pesos', valor: number, sinFeria: boolean } | null, aVenta: number, cubre: boolean }}
 */
export function filasConGift({ filas, usado, reglas, descuentoVenta }) {
  const f = /** @type {any} */ (filas)
  const { aVenta } = rebajaDeVenta(f, reglas, descuentoVenta)
  const aPagar = centavos(subtotal(f) - aVenta)
  exigir(usado <= aPagar, `La gift card pasa lo que hay que pagar (${pesos(aPagar)}).`)
  if (usado === aPagar) return { filas: [], descuentoVenta: null, aVenta, cubre: true }
  const oferta = idsDeFeria(reglas)
  let resto = usado
  const queda = filas.map((x) => x.importe)
  for (const enOferta of [true, false]) {
    filas.forEach((x, i) => {
      if (oferta.has(Number(x.product_id)) !== enOferta) return
      const tapa = Math.min(resto, queda[i])
      queda[i] = centavos(queda[i] - tapa)
      resto = centavos(resto - tapa)
    })
  }
  const salen = filas.map((x, i) => ({ ...x, importe: queda[i] })).filter((x) => x.importe > 0)
  return { filas: salen, descuentoVenta: aVenta > 0 ? { tipo: 'pesos', valor: aVenta, sinFeria: !!(descuentoVenta && descuentoVenta.sinFeria) } : null, aVenta, cubre: false }
}

/**
 * El cobro con gift card y/o saldo a favor: la misma forma de `cobro()`, con un pago por tarjeta adelante y después el del saldo. `resto` es lo
 * de `filasConGift` (con `usado` = tarjetas + saldo) y `pagos` con qué se paga la diferencia (vacío si cubren todo).
 * @param {{ filas: any[], canjes: { codigo: string, monto: number }[], saldo?: number, resto: ReturnType<typeof filasConGift>, pagos: any[], reglas: any }} p
 */
export function cobroConGift({ filas, canjes, saldo = 0, resto, pagos, reglas }) {
  const sub = subtotal(filas)
  exigir(canjes.length > 0 || saldo > 0, 'Falta la gift card')
  exigir(!resto.cubre || pagos.length === 0, `${canjes.length ? 'La gift card' : 'El saldo a favor'} cubre todo: no va otra forma de pago.`)
  // El último (tarjeta o saldo) que cubre todo se lleva la rebaja a la venta: la suma de las bases tiene que dar el subtotal.
  const usos = [...canjes.map((x) => ({ cuenta: CUENTA_GIFT, monto: x.monto, gift: enmascarado(x.codigo) })), ...(saldo > 0 ? [{ cuenta: CUENTA_SALDO, monto: centavos(saldo) }] : [])]
  const deGift = usos.map((x, i) => {
    const rebaja = resto.cubre && i === usos.length - 1 ? resto.aVenta : 0
    return { ...x, base: centavos(x.monto + rebaja), rebaja, porcentaje: 0, descuento: 0, redondeo: 0 }
  })
  const c = resto.cubre ? null : cobro({ filas: resto.filas, pagos, reglas, descuentoVenta: resto.descuentoVenta })
  const total = centavos(deGift.reduce((s, p) => s + p.monto, 0) + (c ? c.total : 0))
  return { subtotal: sub, aVenta: resto.aVenta, pagos: [...deGift, ...(c ? c.pagos : [])], total, descuentoVenta: centavos(sub - total) }
}

/** El error de la base para la cajera («caja_gift: …»), o null si es otro. @param {any} error */
export function errorDeGift(error) {
  const m = /caja_gift: ([^\n]+)/.exec(String((error && error.message) || ''))
  // La base escribe el monto pelado («$30000»): acá, con puntos.
  return m ? m[1].replace(/\$(\d+)/g, (_, n) => pesos(Number(n))) : null
}
