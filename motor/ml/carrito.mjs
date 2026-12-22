/**
 * EL CARRITO DE MERCADO LIBRE AL QUE SE LE CAE UN PRODUCTO (Darío 21-dic, punto 3; Bruno 22-dic). Cada producto del carrito es una
 * ORDEN; si una se cancela y las otras siguen, la venta sigue con el mismo número y SIN ese producto (`corregirProductos`, sql/088).
 *   · Stock: `vueltaDe`, como la anulada: vuelve en el momento, o espera en Stock › A recibir si ya salió o está empaquetado.
 *   · Plata: queda «Pendiente de devolución» (sql/105): Administración la revisa y la registra. ⛔ Se da por devuelta sola.
 */
import { corregirProductos } from '../venta/correccion.mjs'
import { hayCorreccionVuelta } from '../venta/correccion-vuelta.mjs'
import { vueltaDe } from '../venta/devolucion.core.mjs'
import { estadoDelPedidoML } from './envio.mjs'
import { refDeOrden } from './orden.mjs'

const centavos = (n) => Math.round(Number(n) * 100)

/**
 * Qué líneas de la venta son las de la orden caída. Puro. `lineas`: las de la venta con lo que QUEDA de cada una.
 * @returns {{ linea_id: string, cantidad: number }[] | null}  null si algún producto ⛔ está en la venta
 */
export function lineasDeLaOrden(lineas, productos) {
  const queda = new Map(lineas.map((l) => [l.id, Number(l.queda)]))
  const sacar = []
  for (const p of productos) {
    let falta = Number(p.cantidad)
    const suyas = lineas.filter((l) => (p.product_id != null && Number(l.product_id) === p.product_id && Number(l.size_id) === p.size_id) || (p.sku && l.sku === p.sku))
    // La del mismo precio primero: dos órdenes del mismo producto pueden haber pagado distinto.
    for (const l of [...suyas].sort((a, b) => Number(centavos(b.precio) === centavos(p.precio)) - Number(centavos(a.precio) === centavos(p.precio)))) {
      const n = Math.min(falta, queda.get(l.id))
      if (n <= 0) continue
      const ya = sacar.find((s) => s.linea_id === l.id)
      if (ya) ya.cantidad += n
      else sacar.push({ linea_id: l.id, cantidad: n })
      queda.set(l.id, queda.get(l.id) - n)
      falta -= n
    }
    if (falta > 0) return null
  }
  return sacar.length ? sacar : null
}

/** @param {import('pg').Client} db  sin transacción abierta @param {{ venta_id: string, pack: string, orden: string, productos: any[] }} s */
export async function sacarOrdenML(db, s, { usuario = 'mercado-libre' } = {}) {
  const q = async (sql, p) => (await db.query(sql, p)).rows
  if (!(await hayCorreccionVuelta(db))) return { ok: false, error: { codigo: 'SIN_TABLA', mensaje: 'falta la sql/130' } }
  const [v] = await q('select origen_ref from venta where id = $1', [s.venta_id])
  const lineas = await q(`select l.id::text, l.product_id::text, l.size_id::text, l.sku, l.precio::float,
      l.cantidad + coalesce((select sum(d.cantidad) from venta_linea d where d.linea_origen_id = l.id and d.venta_id = l.venta_id), 0)::int as queda
    from venta_linea l where l.venta_id = $1 and l.cantidad > 0 order by l.n`, [s.venta_id])
  const sacar = lineasDeLaOrden(lineas, s.productos)
  if (!sacar) return { ok: false, error: { codigo: 'NO_ESTA', mensaje: `los productos de la orden ${s.orden} no están en la venta` } }
  return corregirProductos(db, { venta_id: s.venta_id, usuario, motivo: 'Cancelado en Mercado Libre', ref: refDeOrden(s.orden), sacar,
    ml: { pack: s.pack, orden: s.orden, vuelta: vueltaDe(await estadoDelPedidoML(q, v?.origen_ref)) } })
}
