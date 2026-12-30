/**
 * LO QUE SALIÓ DEL PEDIDO SIN PASAR POR TIENDA NUBE (Bruno 29-dic, Zattia #7914: «que se pueda editar aun habiendo devuelto la plata»).
 *
 * TN ⛔ deja editar un pedido devuelto en parte (422) ⇒ «Cambiar producto» saca el producto SÓLO en Areben Gestión, y TN lo sigue
 * mandando en cada lectura. Si `tn_orden_linea` lo llevara, el pedido lo seguiría reservando y al armarlo saldría del libro una prenda
 * que ⛔ viaja. La corrección guarda cómo quedó cada renglón (`venta_correccion.detalle.tn_lineas` = `[{ linea_id, cantidad }]`, ids de
 * TN, la cantidad que QUEDA) y se aplica en los dos lugares que escriben `tn_orden_linea`: al corregir y al guardar lo leído de TN.
 */
export function leerTnLineas(v) {
  if (!Array.isArray(v)) return null
  const l = v.map((x) => ({ linea_id: Number(x?.linea_id), cantidad: Number(x?.cantidad) }))
  return l.length && l.every((x) => Number.isSafeInteger(x.linea_id) && x.linea_id > 0 && Number.isInteger(x.cantidad) && x.cantidad >= 0) ? l : null
}

/**
 * Baja en `tn_orden_linea` lo que ya salió de esos pedidos. ⛔ Sube nada (`least`) y se puede correr las veces que sea.
 * @param {(sql: string, p?: any[]) => Promise<any[]>} q @param {string} tienda @param {(number|string)[]} ids
 */
export async function aplicarSacadas(q, tienda, ids) {
  if (!ids.length) return
  // 🔴 Se PREGUNTA si está (⛔ try/catch): dentro de una transacción, el error de tabla inexistente la aborta entera.
  const [{ hay }] = await q(`select to_regclass('public.venta_correccion') is not null and exists (select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'venta_correccion' and column_name = 'detalle') as hay`)
  if (!hay) return
  const filas = await q(`select split_part(v.origen_ref, ':', 2) as tn_id, x.linea_id, min(x.cantidad)::int as cantidad
      from venta v join venta_correccion k on k.venta_id = v.id
      cross join lateral jsonb_to_recordset(k.detalle->'tn_lineas') as x(linea_id bigint, cantidad int)
     where v.origen = 'tn' and v.estado <> 'anulada' and v.origen_ref = any($1) and jsonb_typeof(k.detalle->'tn_lineas') = 'array'
     group by 1, 2`, [ids.map((id) => `${tienda}:${id}`)])
  for (const f of filas) {
    if (f.cantidad > 0) await q('update tn_orden_linea set cantidad = least(cantidad, $4) where tienda = $1 and tn_id = $2 and linea_id = $3', [tienda, f.tn_id, f.linea_id, f.cantidad])
    else await q('delete from tn_orden_linea where tienda = $1 and tn_id = $2 and linea_id = $3', [tienda, f.tn_id, f.linea_id])
  }
}
