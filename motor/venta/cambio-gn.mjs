// @ts-check
/**
 * Lo ya cambiado de una venta de GN, por producto y talle VENDIDO (`producto:talle ⇒ unidades`). La que volvió en otro talle (Bruno 19-dic)
 * está escrita en el que volvió: `cambio_de.otro_talle` la pasa al del ticket. La lee también el monitor (la venta de GN que se cambia).
 * @param {any} db @param {string[]} marcas @param {string} saleId @param {boolean} [prueba] @returns {Promise<Map<string, number>>}
 */
export async function yaCambiadoDeGN(db, marcas, saleId, prueba = false) {
  const filas = (await db.query(`with c as (select id, detalle->'cambio_de' as de from venta
      where marca = any($1::text[]) and tipo = 'cambio' and estado = 'confirmada' and prueba = $3 and detalle->'cambio_de'->>'gn_venta' = $2),
    o as (select x.* from c, jsonb_to_recordset(coalesce(c.de->'otro_talle', '[]'::jsonb)) as x(product_id bigint, vendido bigint, volvio bigint, cantidad int)),
    t as (select l.product_id, l.size_id, -l.cantidad as n from c join venta_linea l on l.venta_id = c.id where l.cantidad < 0
      union all select product_id, vendido, cantidad from o union all select product_id, volvio, -cantidad from o)
    select product_id, size_id, sum(n)::int as n from t group by 1, 2`, [marcas, saleId, prueba === true])).rows
  return new Map(filas.filter((/** @type {any} */ f) => Number(f.n)).map((/** @type {any} */ f) => [`${Number(f.product_id)}:${Number(f.size_id)}`, Number(f.n)]))
}
