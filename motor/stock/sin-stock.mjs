/**
 * «SIN STOCK»: el producto que falta tiene que QUEDAR EN 0, ⛔ volver a la venta (Bruno 16-dic: «se tiene que descontar, pq si está en
 * cero y no se hace el ajuste, el producto vuelve a 1»). Una sola regla para «Cambiar producto», cambiar el motivo y «Cancelar».
 *
 * 🔴 POR QUÉ ⛔ ES «−1 SIEMPRE» (pedido 7773 de Zattia, 16-dic). Quién bajó esa unidad del libro cambia lo que hay que hacer:
 *   · NADIE: está en el libro, reservada por el pedido (a la vista, 0 disponible) ⇒ al sacarla del pedido volvería a 1 ⇒ ajuste −1.
 *   · ESTE PEDIDO: Logística ya la escaneó (`tn_pedido_libro.neto` < 0) ⇒ al sacarla, el conciliador del armado la devuelve (+1) ⇒ se
 *     escribe esa vuelta ACÁ, con la misma clave que usaría él (después ⛔ la repite), y el ajuste −1 la deja en 0.
 *   · OTRA VENTA: el local vendió la última ⇒ el libro ya está en 0 y el pedido ⛔ devuelve nada ⇒ ⛔ hay qué descontar (−1 quedaría en
 *     negativo, y `guardarAjuste` lo frena). Hasta hoy eso cortaba el cambio con Tienda Nube YA cambiada.
 * Corre DENTRO de la transacción de quien llama.
 */
import { guardarAjuste } from './ajuste.mjs'
import { grupoTN } from '../venta/pago-tn.mjs'

const q = async (db, sql, p = []) => (await db.query(sql, p)).rows
const claveDe = (r) => `${Number(r.product_id)}:${Number(r.size_id)}`

/**
 * Cuánto descontar de una variante. Puro. `falta`: lo que se saca · `libro`: lo que dice el libro en esa ubicación (con la vuelta
 * del pedido ya escrita). Nunca más de lo que hay.
 */
export const aDescontar = ({ falta, libro }) => Math.min(falta, Math.max(0, libro))

/** Lo que el pedido le devuelve al libro cuando deja de llevar esas unidades. Puro. `neto`: ≤ 0, lo que este pedido ya sacó. */
export const vuelveDelPedido = ({ falta, neto, quedan }) => Math.min(falta, Math.max(0, -neto - quedan))

/**
 * @param {import('pg').ClientBase} db  en transacción
 * @param {{ linea: string, deposito: string, usuario: string, ref: string, detalle: string, pedido?: { tienda: string, tn_id: string|number, numero?: number|null }|null,
 *   faltan: { product_id: number, size_id: number, sku?: string|null, barcode?: string|null, cantidad: number, quedan?: number }[] }} e
 *   `cantidad` en positivo; `quedan`: las unidades de esa variante que el pedido SIGUE llevando.
 * @returns {Promise<{ ok: true, ajuste: { numero: number, deposito: string, renglones: any[] }|null } | { ok: false, error: any }>}
 */
export async function ajustarSinStock(db, e) {
  const faltan = new Map()
  for (const r of e.faltan) {
    if (!(Number.isInteger(r.cantidad) && r.cantidad > 0)) continue
    const x = faltan.get(claveDe(r)) ?? { product_id: Number(r.product_id), size_id: Number(r.size_id), sku: r.sku ?? null, barcode: r.barcode ?? null, cantidad: 0, quedan: Number(r.quedan ?? 0) }
    x.cantidad += r.cantidad
    faltan.set(claveDe(r), x)
  }
  if (!faltan.size) return { ok: true, ajuste: null }
  // El reintento ⛔ vuelve a mirar el libro (ya está ajustado): devuelve el que hizo.
  const ref = String(e.ref).slice(0, 120)
  const [previo] = await q(db, 'select id, numero, deposito from stock_ajuste where linea = $1 and ref = $2', [e.linea, ref])
  if (previo) {
    const renglones = await q(db, 'select product_id::float8 as product_id, size_id::float8 as size_id, sku, diferencia as cantidad from stock_ajuste_renglon where ajuste_id = $1 order by n', [previo.id])
    return { ok: true, ajuste: { numero: Number(previo.numero), deposito: previo.deposito, renglones } }
  }
  if (e.pedido) await volverDelPedido(db, e, [...faltan.values()])

  const niveles = new Map((await q(db, `select product_id, size_id, sum(cantidad)::int as n from stock_movimiento
      where linea = $1 and deposito = $2 and (product_id, size_id) in (select * from unnest($3::bigint[], $4::bigint[])) group by product_id, size_id`,
  [e.linea, e.deposito, [...faltan.values()].map((x) => x.product_id), [...faltan.values()].map((x) => x.size_id)])).map((f) => [claveDe(f), f.n]))
  const renglones = [...faltan.values()].map((x) => ({ product_id: x.product_id, size_id: x.size_id, sku: x.sku, barcode: x.barcode, cantidad: -aDescontar({ falta: x.cantidad, libro: niveles.get(claveDe(x)) ?? 0 }) }))
    .filter((r) => r.cantidad < 0)
  if (!renglones.length) return { ok: true, ajuste: null }
  const a = await guardarAjuste(db, { linea: e.linea, deposito: e.deposito, motivo: 'faltante_robo', usuario: e.usuario, ref, detalle: e.detalle, renglones }, { instantaneo: true })
  if (!a.ok) return a
  return { ok: true, ajuste: { numero: Number(a.ajuste.numero), deposito: e.deposito, renglones: renglones.map(({ barcode: _b, ...r }) => r) } }
}

/** La vuelta de lo que ESTE pedido ya había sacado (escaneado): el `desarme` que escribiría `lib/tn/armado.mjs`, con su mismo `origen_ref`. */
async function volverDelPedido(db, e, faltan) {
  const { tienda, tn_id, numero } = e.pedido
  const [{ hay }] = await q(db, `select to_regclass('public.tn_pedido_libro') is not null as hay`)
  if (!hay) return
  const netos = new Map((await q(db, 'select product_id, size_id, neto, previos from tn_pedido_libro where tienda = $1 and tn_id = $2', [tienda, String(tn_id)])).map((f) => [claveDe(f), f]))
  const grupo = grupoTN(tienda, tn_id)
  for (const x of faltan) {
    const k = claveDe(x)
    const f = netos.get(k)
    const n = f ? vuelveDelPedido({ falta: x.cantidad, neto: Number(f.neto), quedan: x.quedan }) : 0
    if (!n) continue
    await db.query(`insert into stock_movimiento (linea, product_id, size_id, sku, barcode, deposito, cantidad, tipo, origen, clave, origen_ref, ocurrido_en, hora_exacta, grupo, detalle)
      values ($1, $2, $3, $4, $5, $6, $7, 'desarme', 'motor', $8, $9, now(), true, $10, $11::jsonb) on conflict (origen, origen_ref) do nothing`,
    [tienda, x.product_id, x.size_id, x.sku, x.barcode, e.deposito, n, `${grupo}:${k}`, `${grupo}:${k}#${Number(f.previos) + 1}`, grupo,
      JSON.stringify({ tn: { numero: numero == null ? null : Number(numero), tn_id: Number(tn_id) }, motivo: 'sin armar', sin_stock: true })])
  }
}

/** `ajustarSinStock` con su transacción (un pedido sin venta, «Cancelar»). `seco`: todo igual y ⛔ guarda nada. */
export async function descontarSinStock(db, e, { seco = false } = {}) {
  await db.query('begin')
  try {
    const r = await ajustarSinStock(db, e)
    await db.query(r.ok && !seco ? 'commit' : 'rollback')
    return r
  } catch (x) {
    await db.query('rollback').catch(() => {})
    throw x
  }
}
