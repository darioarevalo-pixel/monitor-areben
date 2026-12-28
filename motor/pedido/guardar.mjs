/**
 * Guardar el PEDIDO MAYORISTA que entra por la puerta del ERP (`api/pedido-mayorista.js`). La fila la arma
 * `pedidoMayoristaDe` (`lib/pedido/mayorista.mjs`); acá sólo lo que escribe.
 *
 * Idempotente por la `clave` del catálogo o, sin ella, por la venta de GN: el mismo pedido dos veces (el proxy reintenta,
 * o el cliente toca dos veces) devuelve `ya`; la misma clave (o venta) con OTRO contenido es `conflicto` (⛔ se pisa: lo
 * que llegó primero queda, y se ve en el log). El número se toma en la MISMA transacción que el alta ⇒ un repetido ⛔
 * gasta número.
 */

/** @param {import('pg').ClientBase} db  @param {object} fila  @returns {Promise<{ ok: true, ya: boolean, id: string, numero: number } | { ok: false, codigo: 'CONFLICTO' }>} */
export async function guardarPedidoMayorista(db, fila) {
  await db.query('begin')
  try {
    const { rows: [n] } = await db.query(`insert into pedido_numero (marca, ultimo) values ($1, 1)
      on conflict (marca) do update set ultimo = pedido_numero.ultimo + 1 returning ultimo`, [fila.marca])
    const { rows: [nuevo] } = await db.query(`insert into pedido_mayorista (empresa_id, marca, clave, numero, gn_sale_id, gn_number, origen, deposito, total, unidades, lineas, total_catalogo, contacto)
      values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12, $13::jsonb) on conflict do nothing returning id, numero`,
    [fila.empresa_id, fila.marca, fila.clave ?? null, n.ultimo, fila.gn_sale_id ?? null, fila.gn_number ?? null, fila.origen, fila.deposito, fila.total, fila.unidades,
      JSON.stringify(fila.lineas), fila.total_catalogo ?? null, fila.contacto ? JSON.stringify(fila.contacto) : null])
    if (nuevo) { await db.query('commit'); return { ok: true, ya: false, id: nuevo.id, numero: Number(nuevo.numero) } }
    await db.query('rollback')
  } catch (err) {
    await db.query('rollback').catch(() => {})
    throw err
  }
  // Ya estaba: el mismo pedido es el de la misma clave (o, sin clave, el de la misma venta de GN) con lo mismo adentro.
  const { rows: [ya] } = fila.clave
    ? await db.query('select id, numero, total, unidades from pedido_mayorista where marca = $1 and clave = $2', [fila.marca, fila.clave])
    : await db.query('select id, numero, total, unidades from pedido_mayorista where marca = $1 and gn_sale_id = $2', [fila.marca, fila.gn_sale_id])
  if (ya && Math.abs(Number(ya.total) - fila.total) <= 0.01 && Number(ya.unidades) === fila.unidades) return { ok: true, ya: true, id: ya.id, numero: Number(ya.numero) }
  return { ok: false, codigo: 'CONFLICTO' }
}
