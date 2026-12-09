/**
 * La RESERVA del pedido de Tienda Nube sin pagar, y su vencimiento (paso 4). Puro.
 *
 * 🔑 Bruno, 12-oct: el stock se aparta CUANDO ENTRA EL PEDIDO (como hoy en GN y en TN, que descuenta al crearlo).
 * ⇒ un pedido abierto es, para el stock, una de dos cosas, ⛔ las dos ni ninguna:
 *   - VENTA: pagado (`PAGADA` y con `pagada_en`) — la misma condición con que `planVentasTN` la registra;
 *   - RESERVA: todo lo demás que siga abierto (⛔ cancelado ni devuelto).
 * La reserva descuenta del stock que se empuja a TN (`planStockTN`, `reservado`): si no, el motor le devolvería
 * a TN las prendas que TN ya apartó y se venderían dos veces.
 *
 * 🔴 Medido 14-oct (tn_orden, 30 días): el pago llega enseguida (mediana BDI 0 h · Zattia 0,6 h; p90 Zattia 69 h,
 * las transferencias) pero los que ⛔ se pagan quedan COLGADOS una semana (BDI 133 de 248 con más de 3 días) y
 * retienen las prendas. ⇒ a las `horas` de creado (🔑 Bruno, 20-oct: 15 DÍAS) el pedido pasa a VENCIDA: hay que cancelarlo.
 * 🔑 Bruno, 3-nov: **se cancela a mano en TN, el ERP avisa y ⛔ escribe ahí**. ⇒ una vencida SIGUE apartando hasta que la
 * cancelen: TN sigue teniendo el pedido abierto, y soltarla acá volvería a publicar prendas de un pedido que puede
 * pagarse o prepararse (se venderían dos veces). El stock vuelve cuando TN avisa la cancelación.
 */
import { DEVUELTA, DIAS_PARA_CANCELAR, despuesDelCorteTN, esReservaTN, esVentaTN, puedeVencer, reservaSinLoArmado } from '../venta/pago-tn.mjs'
import { piezasDeLineaTN } from './cruce.mjs'

// La regla de pago (venta / reserva / puede vencer) vive en `lib/venta/pago-tn.mjs`: es la MISMA que usa la
// pantalla «Pedidos sin pagar» del monitor (❓ c de Bruno, 15-oct). Se re-exporta para no romper a quien la importa de acá.
export { esReservaTN, esVentaTN, puedeVencer }

export const HORAS_RESERVA = DIAS_PARA_CANCELAR * 24

/**
 * @param {object} p
 * @param {Array} p.ordenes  filas de tn_orden, con `lineas` (sus filas de tn_orden_linea)
 * @param {object} p.indice  indiceDeVariantes del inventario
 * @param {number} p.ahora   ms
 * @param {number} [p.horas] cuándo vence la reserva, desde que se creó el pedido
 * @param {string | null} p.corte  OBLIGATORIO: el corte de la tienda (`erp_corte`, ISO) o null. Después del corte reserva lo que
 *   ⛔ se armó, pagado o no (Bruno 16-nov); lo armado ya está fuera del libro (`lib/tn/armado.mjs`). Las LISTAS (vigentes, vencidas,
 *   pagadas sin fecha) son el aviso de lo que hay que cobrar o cancelar y ⛔ cambian con el corte.
 * @param {Map<string, Map<string, number>>} [p.netos]  tn_id → el libro del pedido ('pid:sid' → neto). Después del corte, lo que ya
 *   salió del estante (lo ESCANEADO en Logística aunque TN ⛔ lo marque empaquetado, Bruno 9-dic) deja de reservarse. Sin `netos`,
 *   el pedido reserva entero hasta que TN lo marque armado.
 * @returns {{ reservado: Map<string, number>, vigentes: any[], vencidas: any[], pagadas_sin_fecha: any[], sin_variante: number }}
 *   `reservado`: 'pid:sid' → unidades de TODO pedido que retiene: vigentes, vencidas y pagadas sin fecha (lo que se descuenta al empujar stock).
 */
export function reservasTN({ ordenes, indice, ahora, horas = HORAS_RESERVA, corte, netos = null }) {
  if (!(horas > 0)) throw new Error(`horas inválidas: ${horas}`)
  if (corte === undefined) throw new Error('reservasTN: falta el corte de la tienda (null = todavía no cortó)')
  const piezas = piezasDeLineaTN(indice)
  const reservado = new Map()
  const vigentes = []
  const vencidas = []
  const pagadasSinFecha = []
  let sinVariante = 0
  for (const o of ordenes) {
    // La lista: abierto, ⛔ devuelto y todavía ⛔ venta (sin pagar, o pagado sin fecha), antes y después del corte.
    if (o.status === 'open' && !DEVUELTA.has(o.payment_status) && !esVentaTN(o)) {
      const edad = (ahora - Date.parse(o.creada_en)) / 3_600_000
      const unidades = (o.lineas || []).reduce((s, l) => s + Number(l.cantidad || 0), 0)
      const fila = { tienda: o.tienda, tn_id: Number(o.tn_id), numero: Number(o.numero), horas: Math.floor(edad), pago: o.payment_status, medio: o.medio ?? null, unidades, total: Number(o.total || 0) }
      // Al borde exacto ya venció: la reserva dura `horas`, ⛔ `horas` y un poco. Un pagado sin fecha aparta sin vencer.
      if (!puedeVencer(o)) pagadasSinFecha.push(fila)
      else if (edad >= horas) vencidas.push(fila)
      else vigentes.push(fila)
    }
    if (!esReservaTN(o, { corte })) continue
    let delPedido = new Map()
    for (const l of o.lineas || []) {
      // Un conjunto (la bikini) aparta CADA pieza.
      const ps = piezas({ variant_id: l.variant_id, sku: l.sku, barcode: l.barcode, cantidad: Number(l.cantidad || 0) })
      if (!ps) { sinVariante++; continue }
      for (const v of ps) {
        const k = `${v.product_id}:${v.size_id}`
        delPedido.set(k, (delPedido.get(k) || 0) + v.cantidad)
      }
    }
    if (netos && despuesDelCorteTN(o, corte)) delPedido = reservaSinLoArmado(delPedido, netos.get(String(o.tn_id)))
    for (const [k, n] of delPedido) reservado.set(k, (reservado.get(k) || 0) + n)
  }
  vencidas.sort((a, b) => b.horas - a.horas)
  return { reservado, vigentes, vencidas, pagadas_sin_fecha: pagadasSinFecha, sin_variante: sinVariante }
}
