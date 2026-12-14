/**
 * «CANCELAR» UNA VENTA CON MOTIVO desde la ficha (Bruno 14-dic-2026, maqueta aprobada https://claude.ai/artifact/BVAmCzCa7AE2EY3yaqmrjv).
 * Reemplaza al «Anular…» de texto libre: el estado de la venta sigue siendo «Anulada» (Bruno: «es cancelar para mi, aunque en erp el
 * estado es anular»). Lo usan la ventana (`components/erp/ventas/CancelarVenta.tsx`) y el servidor (`api/_erp-cancelar.js`).
 *
 *  - Motivo OBLIGATORIO, uno de cinco (Bruno 14-dic: «B»). «Otro» pide escribir el porqué.
 *  - «Sin stock»: hay que marcar AL MENOS un producto (Bruno 14-dic: «tiene que ser obligatorio seleccionar un sin stock si el
 *    motivo es sin stock»). Con un solo producto, viene marcado. El marcado lleva un Ajuste de stock − en la ubicación de la venta.
 *  - Tienda Nube ⛔ se toca desde acá (Bruno 14-dic: «Si no devuelve la plata, mejor a mano, y lo hace admin con la devolucion, me da
 *    miedo que por haber cancelado piensen que esta devuelto»): la API de TN cancela pero ⛔ devuelve un pago de Pago Nube. Una venta de
 *    la tienda con «Devolver la plata» queda «Pendiente de devolución» hasta que Administración la registra.
 */

/** [clave, texto de la pantalla]. El texto es el que queda como motivo de la anulación. */
export const MOTIVOS_CANCELAR = [
  ['sin_stock', 'Sin stock'],
  ['arrepentimiento', 'Arrepentimiento'],
  ['no_retiro', 'No se retiró'],
  ['duplicado', 'Pedido duplicado'],
  ['otro', 'Otro'],
]
const TEXTO = Object.fromEntries(MOTIVOS_CANCELAR)

/** Lo mínimo que se escribe con «Otro» (el `MOTIVO_MINIMO` de siempre). */
export const PORQUE_MINIMO = 5

/**
 * Lo que frena cancelar según adónde iría lo vendido (`vueltaDe` del motor: 'ya' · 'a_desarmar' empaquetado · 'a_recibir' ya salió).
 *  - Ya salió ⇒ ⛔ se cancela: es una devolución (Reclamos).
 *  - Empaquetado y «Sin stock» ⇒ primero se desempaqueta (como «Cambiar producto»): el desempaquetado escanea lo que vuelve y lo que
 *    falta ⛔ tiene cómo quedar ajustado sin contarse dos veces. Los otros motivos van como hoy: a Pedidos cancelados.
 * @param {{ vuelta: string, motivo?: string }} x @returns {string|null}
 */
export function frenoDeCancelar({ vuelta, motivo }) {
  if (vuelta === 'a_recibir') return 'El pedido ya salió.'
  if (vuelta === 'a_desarmar' && motivo === 'sin_stock') return 'Empaquetado: desempaquetar primero.'
  return null
}

const UUID = /^[0-9a-f-]{36}$/i

/**
 * Lo que le falta a la ventana para dejar cancelar, en el orden de la maqueta; '' = lista.
 * @param {{ motivo: string, porque?: string, sinStock?: string[] }} e
 */
export function faltaParaCancelar({ motivo, porque = '', sinStock = [] }) {
  if (!motivo || !TEXTO[motivo]) return 'Elegí el motivo.'
  if (motivo === 'sin_stock' && !sinStock.length) return 'Marcá qué producto no tiene stock.'
  if (motivo === 'otro' && String(porque).trim().length < PORQUE_MINIMO) return 'Escribí el motivo.'
  return ''
}

/** El texto que queda como motivo de la anulación: «Sin stock», «Otro: se mudó», … */
export function textoDelMotivo(motivo, porque = '') {
  if (motivo === 'otro') return `Otro: ${String(porque).trim()}`
  return TEXTO[motivo] ?? ''
}

/**
 * El cuerpo del POST `cancelar`, validado. `sinStock` = ids de `venta_linea` (la ventana los toma de la ficha).
 * @returns {{ error: string } | { ventaId: string, motivo: string, texto: string, sinStock: string[], devolucion: { forma: 'plata'|'saldo' }, cliente: { doc: string|null, nombre: string|null } | null }}
 */
export function leerCancelar(body) {
  const ventaId = String(body?.ventaId ?? '')
  if (!UUID.test(ventaId)) return { error: 'Venta inválida' }
  const motivo = String(body?.motivo ?? '')
  const porque = String(body?.porque ?? '')
  const sinStock = motivo === 'sin_stock' ? [...new Set((Array.isArray(body?.sinStock) ? body.sinStock : []).map(String))] : []
  if (sinStock.some((id) => !UUID.test(id))) return { error: 'Producto inválido' }
  const falta = faltaParaCancelar({ motivo, porque, sinStock })
  if (falta) return { error: falta }
  const forma = body?.devolucion?.forma
  if (forma !== 'plata' && forma !== 'saldo') return { error: 'Elegí cómo se devuelve lo pagado: la plata o saldo a favor.' }
  const c = body?.cliente
  const cliente = c && (String(c.doc ?? '').trim() || String(c.nombre ?? '').trim()) ? { doc: String(c.doc ?? '').trim() || null, nombre: String(c.nombre ?? '').trim() || null } : null
  return { ventaId, motivo, texto: textoDelMotivo(motivo, porque), sinStock, devolucion: { forma }, cliente }
}

/**
 * Los renglones del ajuste «Sin stock»: las unidades que QUEDAN de cada línea marcada (lo ya sacado por una corrección ⛔ se vuelve a
 * restar). `lineas` = las `venta_linea` de la venta con `quedan`. Una marcada que ⛔ es de la venta o sin unidades ⇒ error.
 * @param {Array<{ id: string, product_id: string|number, size_id: string|number, quedan: number }>} lineas @param {string[]} marcadas
 * @returns {{ error: string } | { renglones: Array<{ product_id: number, size_id: number, cantidad: number }> }}
 */
export function renglonesSinStock(lineas, marcadas) {
  const porId = new Map((lineas || []).map((l) => [String(l.id), l]))
  const suma = new Map()
  for (const id of marcadas) {
    const l = porId.get(String(id))
    if (!l || !(Number(l.quedan) > 0)) return { error: 'Ese producto no está en la venta.' }
    const k = `${l.product_id}/${l.size_id}`
    const a = suma.get(k) ?? { product_id: Number(l.product_id), size_id: Number(l.size_id), cantidad: 0 }
    a.cantidad -= Number(l.quedan)
    suma.set(k, a)
  }
  return { renglones: [...suma.values()] }
}

/**
 * ¿Queda «Pendiente de devolución»? Sólo una venta de TIENDA NUBE que devuelve PLATA (la devuelve Administración en Tienda Nube): la del
 * local se devuelve en el mostrador, al instante, y el saldo a favor ⛔ es plata que sale.
 * @param {{ origen: string, devolucion: { forma: string, monto: number } | null }} x
 */
export function quedaPendienteDeDevolucion({ origen, devolucion }) {
  return origen === 'tn' && devolucion?.forma === 'plata' && Number(devolucion.monto) > 0
}
