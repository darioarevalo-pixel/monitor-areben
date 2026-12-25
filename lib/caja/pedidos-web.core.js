// Caja — los pedidos web de Zattia que todavía ⛔ se armaron (plan v2, W1, 4-oct-2026). Dos usos:
// el contador «N pedidos web sin armar» de la Caja, y el aviso en el renglón cuando la cajera escanea
// una prenda que está en uno de esos pedidos.
//
// 🔑 «SIN ARMAR» = `envio_estado === 'unpacked'` (el `shipping_status` de TN) y ⛔ cancelada.
// Pagada o SIN PAGAR («a convenir»: retira y paga en el local), marcada aparte (Bruno, 4-oct). Las sin
// pagar también son una venta de GN desde el Local (medido: 7 de 7 el 4-oct) ⇒ también descuentan stock.
// Medido el 4-oct sobre 200 órdenes de 10 días: «pagada + abierta» daba 34, pero 28 de esas ya estaban
// EMPAQUETADAS (`unshipped`: esperan el retiro o el cadete) ⇒ sus prendas ya ⛔ están en la percha.
// `unpacked` daba 6, que es lo que muestra TN como «por empaquetar». ⛔ `estado_orden`: el local cierra
// la orden cuando la empaqueta, pero hay empaquetadas abiertas.
//
// 🔑 EL STOCK DEL LOCAL YA DESCONTÓ EL PEDIDO WEB. Cada orden de TN entra a GN como una venta del store
// «Local» (medido el 4-oct: 4 de 4 pedidos sin armar tenían su venta, toda del Local) ⇒ el «quedan N
// en el local» de la Caja ya es lo LIBRE. El peligro es cuando lo libre ⛔ alcanza: la prenda de la
// percha es la del pedido, y si se vende el pedido queda sin stock. La Caja ⛔ frena (Bruno, 4-oct:
// gana el local, el pedido se resuelve con cambio o devolución): avisa.
//
// 🔑 EL CRUCE ES POR SKU DE VARIANTE: TN y GN usan el mismo (`RCT-0002-VE-S`, medido). Las líneas sin
// SKU ⛔ se pueden cruzar ⇒ se cuentan y se dicen, ⛔ se esconden.

/** La clave del cruce: el SKU de la variante, sin espacios y en mayúsculas. Vacío si ⛔ hay. */
import { esReservaTN } from '../../motor/venta/pago-tn.mjs'

export const claveSku = (sku) => String(sku ?? '').trim().toUpperCase()

/** ¿La orden (`mapOrdenTN` de tiendanube-audit) está pagada o sin pagar, y todavía por empaquetar? */
export function estaSinArmar(o) {
  if (!o || o.cancelada || o.estado_orden === 'cancelled') return false
  return (o.estado_pago === 'paid' || o.estado_pago === 'pending') && o.envio_estado === 'unpacked'
}

/**
 * Los pedidos sin armar, del más viejo al más nuevo (el más viejo es el más urgente), con las horas
 * que lleva cada uno desde que se pagó. `ahoraMs` es obligatorio: ⛔ `Date.now()` adentro.
 * 🔑 `corte` (el de la tienda en `erp_corte`, ISO, o null) es OBLIGATORIO: cada pedido lleva `reserva` = ¿el libro todavía lo
 * tiene en el estante? (`esReservaTN` del motor). Después del corte, todo lo sin preparar —pagado o no— (Bruno 16-nov: la funda
 * baja al PREPARAR); antes, sólo lo sin pagar (lo pagado ya bajó con la venta).
 */
export function pedidosSinArmar(ordenes, ahoraMs, { corte } = {}) {
  if (!Number.isFinite(ahoraMs)) throw new Error('pedidosSinArmar: falta ahoraMs')
  if (corte === undefined) throw new Error('pedidosSinArmar: falta el corte de la tienda (null = todavía no cortó)')
  const pedidos = []
  for (const o of ordenes || []) {
    if (!estaSinArmar(o)) continue
    const desde = o.pagado_en || o.fecha
    const t = Date.parse(desde)
    const prendas = (o.products || []).map((p) => ({
      sku: claveSku(p.sku),
      nombre: String(p.name || ''),
      cantidad: Math.max(1, Number(p.quantity) || 1),
      product_id: p.product_id ?? null,
      variant_id: p.variant_id ?? null,
    }))
    pedidos.push({
      numero: Number(o.number),
      sinPagar: o.estado_pago !== 'paid',
      reserva: esReservaTN({ status: 'open', payment_status: o.estado_pago, pagada_en: o.pagado_en || null, creada_en: o.fecha, envio_estado: 'UNPACKED' }, { corte }),
      desde: desde || null,
      horas: Number.isFinite(t) ? Math.max(0, Math.floor((ahoraMs - t) / 3_600_000)) : null,
      envioTipo: o.envio_tipo || null,
      envio: o.envio || null,
      prendas,
      sinSku: prendas.filter((p) => !p.sku).length,
    })
  }
  return pedidos.sort((a, b) => (Date.parse(a.desde) || 0) - (Date.parse(b.desde) || 0))
}

/**
 * Las variantes de una línea de TN. 🔴 La bikini que se vende como CONJUNTO trae el SKU de sus partes unido con «+»
 * (`BKC-0008-S+BKB-0008-M`): en la Caja se escanean sueltas, y sin partirlo ⛔ avisaba nunca (Bruno 25-dic-2026; Reposición ya lo partía).
 */
const partesDeSku = (sku) => claveSku(sku).split('+').map((s) => s.trim()).filter(Boolean)

/**
 * `{ SKU: [{ numero, cantidad, sinPagar }] }` — qué pedidos sin armar llevan cada variante. Cada parte de un conjunto cuenta la cantidad entera.
 * @returns {Record<string, Array<{ numero: number, cantidad: number, sinPagar: boolean }>>}
 */
export function indicePorSku(pedidos) {
  /** @type {Record<string, Array<{ numero: number, cantidad: number, sinPagar: boolean }>>} */
  const por = {}
  for (const p of pedidos || []) {
    for (const x of p.prendas) {
      for (const sku of partesDeSku(x.sku)) {
        const lista = (por[sku] ||= [])
        const ya = lista.find((y) => y.numero === p.numero)
        if (ya) ya.cantidad += x.cantidad
        else lista.push({ numero: p.numero, cantidad: x.cantidad, sinPagar: !!p.sinPagar, reserva: p.reserva ?? !!p.sinPagar })
      }
    }
  }
  return por
}

/**
 * Los pedidos que TODAVÍA tienen que salir del estante con esta variante (Camila 24-dic-2026, #bc81d6b2). 🔴 El libro baja al ESCANEAR en
 * Logística, pero Tienda Nube sigue diciendo «sin empaquetar» hasta que se marca listo: lo ya escaneado (`fuera`, por pedido y variante
 * `pid_sid`) ⛔ está en el estante ni reservado. Un pedido con todo escaneado ⛔ cuenta; con una parte, cuenta lo que falta.
 * Devuelve la misma forma que `porSku`, sólo con ese SKU.
 * @template {{ numero: number, cantidad: number, sinPagar: boolean, reserva?: boolean }} P
 * @param {{ sku: string, vid: string, porSku: Record<string, P[]>, fuera?: Record<string, Record<string, number>> }} p
 * @returns {Record<string, P[]>}
 */
export function faltaPreparar({ sku, vid, porSku, fuera }) {
  const k = claveSku(sku)
  const lista = (porSku[k] || [])
    .map((p) => ({ ...p, cantidad: p.cantidad - Math.max(0, Number(fuera?.[p.numero]?.[vid]) || 0) }))
    .filter((p) => p.cantidad > 0)
  return lista.length ? { [k]: lista } : {}
}

/**
 * El aviso del renglón. `local` es el stock del Local que ve la Caja (YA sin lo comprado online),
 * `deposito` el del Depósito de GN («para reponer», que el pedido web ⛔ tocó) y `enCarrito` cuántas
 * de esta variante lleva la venta. Todos obligatorios.
 *   · null ⇒ la variante ⛔ está en ningún pedido sin armar, o lo libre del Local alcanza para la venta Y el pedido
 *     (Bruno 25-dic-2026: ⛔ avisar «cuando hay mucho stock»; hasta ahí decía «Pedido #N sin preparar»).
 *   · `reponer` ⇒ el Local ⛔ alcanza pero el Depósito sí: el pedido se arma trayendo N de allá
 *     (Bruno, 4-oct: «si hay 2 para reponer se va a poder cumplir»).
 *   · `sin_stock` ⇒ ⛔ alcanza ni con el Depósito: la prenda que se vende es la del pedido.
 * 🔑 Textos cortos (Bruno 24-dic): «Reservada · Pedido #N»; el tono (ámbar o rojo) dice si hay en el
 * Depósito. Un pedido sin pagar se nombra «#7160 (sin pagar)».
 * @returns {{ tipo: 'reponer' | 'sin_stock', pedidos: Array<{ numero: number, cantidad: number, sinPagar: boolean }>, texto: string } | null}
 */
export function avisoDeRenglon({ sku, local, deposito, enCarrito, porSku }) {
  if (local == null || deposito == null || enCarrito == null || porSku == null) throw new Error('avisoDeRenglon: faltan datos')
  const pedidos = porSku[claveSku(sku)]
  if (!claveSku(sku) || !pedidos || !pedidos.length) return null
  const numeros = pedidos.map((p) => `#${p.numero}${p.sinPagar ? ' (sin pagar)' : ''}`).join(', ')
  const libres = Number(local) - Number(enCarrito)
  if (libres >= 0) return null
  const falta = -libres
  if (Math.max(0, Number(deposito)) >= falta) {
    return { tipo: 'reponer', pedidos, texto: `Reservada · Pedido ${numeros}` }
  }
  return { tipo: 'sin_stock', pedidos, texto: `Reservada · Pedido ${numeros}` }
}

/**
 * 🔴 El stock que ve el aviso, desde el corte. Con GN el pedido SIN PAGAR ya estaba descontado (entra a GN como venta). En el LIBRO ⛔: sin
 * pagar es RESERVA, ⛔ movimiento (`reservasTN` del motor: se le resta a TN, ⛔ al libro) ⇒ sin esto el último par reservado online se ve
 * libre y la Caja dice «armá el pedido» cuando venderlo deja al pedido sin stock (Bruno 18-oct: «si se vende online, el pedido la aparta y
 * la Caja avisa»). Se le resta al depósito de donde vende TN: el Local en Zattia y Stunned, el Depósito Minorista en BDI (`deposito` de la
 * Caja; motor `DEPOSITO_ONLINE`). Lo pagado ya bajó del libro. ⛔ Con `fuente` de GN (`vivo`/`espejo`) ni en el evento (TN ⛔ vende de ahí).
 * @param {{ store: string, enEvento: boolean, stock: { local: number, deposito: number, fuente: string }, sku: string, porSku: Record<string, Array<{ cantidad: number, sinPagar: boolean }>> }} p
 * @returns {{ local: number, deposito: number }}
 */
export function stockSinReservasWeb({ store, enEvento, stock, sku, porSku }) {
  const { local, deposito } = stock
  if (stock.fuente !== 'erp' || enEvento) return { local, deposito }
  // Lo que el libro todavía tiene en el estante (`reserva`, la regla del motor); sin la marca (respuesta vieja), lo sin pagar.
  const reservado = (porSku[claveSku(sku)] || []).filter((p) => p.reserva ?? p.sinPagar).reduce((t, p) => t + Number(p.cantidad || 0), 0)
  return store === 'bdi' ? { local, deposito: deposito - reservado } : { local: local - reservado, deposito }
}

/**
 * Cuántas órdenes del rango ⛔ llegaron: el audit corta en 200 y TN corta por cupo contestando `ok`
 * con menos órdenes adentro. Es la MISMA resta que `ordenesQueNoLlegaron` (lib/envios/core.ts, que
 * es TypeScript y el handler ⛔ puede importar): total del rango menos leídas, y `fallidas` de respaldo.
 */
export function ordenesSinLeer(d, leidas) {
  const total = Number(d && d.total_en_rango)
  if (Number.isFinite(total)) return Math.max(0, total - leidas)
  return Math.max(0, Number(d && d.fallidas) || 0)
}
