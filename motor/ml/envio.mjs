/**
 * ¿El pedido de Mercado Libre estaba empaquetado o ya había salido? (Darío 21-dic, Bruno 22-dic). ML cancela la orden por un reclamo
 * con la funda en la casa del comprador: sin esto la anulación sumaba el stock en el momento (#33863, #34648; #34541, empaquetada).
 * Sale de lo que Logística publica de cada pedido (`logistica_pedido`, sql/073, canal `mercadolibre`; medido 22-dic: las 11 ventas
 * reales de ML están ahí). Mismo vocabulario que `tn_orden.estado`, para que decida `vueltaDe`.
 */

const SALIO = new Set(['dispatched', 'delivered'])

/**
 * 🔴 Los `eventos`, ⛔ el estado solo: al cancelar, el estado pasa a `cancelled` y tapa que había salido. Cuenta lo de después del
 * último `disassembled` (lo desarmado ya volvió al estante). Un pack puede traer varias filas: con una que salió, salió. Puro.
 * @param {Array<{ estado: string, eventos: any, actualizado_en?: any }>} filas
 * @returns {'despachado' | 'listo' | null}
 */
export function estadoDeLogisticaML(filas) {
  let listo = false
  for (const f of filas || []) {
    const pasos = (Array.isArray(f.eventos) ? f.eventos : []).filter((e) => Number.isFinite(Date.parse(e?.at))).map((e) => ({ status: e.status, en: Date.parse(e.at) }))
    if (!pasos.some((p) => p.status === f.estado)) pasos.push({ status: f.estado, en: f.actualizado_en ? new Date(f.actualizado_en).getTime() : Infinity })
    const desarme = Math.max(-Infinity, ...pasos.filter((p) => p.status === 'disassembled').map((p) => p.en))
    const vigentes = pasos.filter((p) => p.en > desarme)
    if (vigentes.some((p) => SALIO.has(p.status))) return 'despachado'
    if (vigentes.some((p) => p.status === 'ready')) listo = true
  }
  return listo ? 'listo' : null
}

/** El estado del pedido de una venta `ml:<pack u orden>`. `q(sql, params)` devuelve filas. Sin la 003 o la 073, null. */
export async function estadoDelPedidoML(q, origenRef) {
  const clave = /^ml:(\d{1,18})$/.exec(String(origenRef ?? ''))?.[1]
  if (!clave) return null
  const [t] = await q(`select to_regclass('logistica_pedido') is not null and to_regclass('ml_orden') is not null as hay`)
  if (!t?.hay) return null
  return estadoDeLogisticaML(await q(`select estado, eventos, actualizado_en from logistica_pedido
    where negocio = 'bdi' and canal = 'mercadolibre'
      and (external_id = $1 or external_id in (select orden_id::text from ml_orden where pack_id = $1::bigint))`, [clave]))
}

/** La venta anulada «a desarmar» de un pedido de ML, por el id con el que lo nombra Logística (el pack o una de sus órdenes). */
export async function ventaADesarmarML(q, externalId) {
  if (!/^\d{1,18}$/.test(String(externalId))) return null
  const [v] = await q(`select v.id from venta v join venta_anulacion a on a.venta_id = v.id
    where v.origen = 'ml' and v.estado = 'anulada' and a.vuelta = 'a_desarmar'
      and v.origen_ref in (select 'ml:' || $1::text union select 'ml:' || coalesce(pack_id, orden_id)::text from ml_orden where orden_id = $1::bigint)
    order by a.anulada_en desc limit 1`, [String(externalId)])
  return v?.id ?? null
}
