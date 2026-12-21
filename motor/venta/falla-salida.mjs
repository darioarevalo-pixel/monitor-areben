/**
 * LA SALIDA DE UNA FALLA (parte 6c; Bruno 21-dic: «tiene que arrancar como falla de producto, y luego redireccionar a cambio de producto … pq uno
 * no sabe hasta que le propone todas las opciones, a ver que elige la persona»). La falla se registra, se revisa y se le propone a la clienta;
 * recién con su respuesta sale un CAMBIO atado a ella:
 *
 *   · «Enviar otro»         ⇒ el cambio con envío (`crearCambioEnvio`, motivo «Falla»).
 *   · «Cambiar en el local» ⇒ el cambio de la Caja (`registrarCambio`, con `falla_id`): lo que vuelve va a «Fallado», ⛔ al stock.
 *
 * Lo que cambia tiene que ser EXACTAMENTE lo de la falla. El cambio deja la falla resuelta; cancelarlo la devuelve a esperar la respuesta.
 * Sin la 122 ⛔ hay fallas: `FALTA_LA_TABLA`.
 */
const q = async (db, sql, p = []) => (db.q ? db.q(sql, p) : (await db.query(sql, p)).rows)
const falla = (codigo, mensaje, campo) => ({ ok: false, error: { codigo, mensaje, ...(campo ? { campo } : {}) } })

/**
 * La falla aceptada (y sin respuesta) de la que sale el cambio, bloqueada. `sale`: `[{ linea_id, cantidad }]`, lo que cambia.
 * @returns {Promise<{ ok: true, id: string, prueba: boolean, vuelve: boolean | null, marca: string } | { ok: false, error: any }>}
 *   `vuelve`: lo que dijo Administración al aceptarla (Zattia y Stunned); null si ⛔ lo dijo.
 */
export async function fallaParaSalir(db, { falla_id, venta_id, sale }) {
  const [{ hay }] = await q(db, `select to_regclass('falla_envio') is not null as hay`)
  if (!hay) return falla('FALTA_LA_TABLA', 'Todavía no disponible.')
  const [f] = await q(db, `select id::text, venta_id::text, marca, estado, respuesta, numeros, prueba from falla_envio where id = $1 for update`, [falla_id])
  if (!f || f.venta_id !== String(venta_id)) return falla('NO_ENCONTRADA', 'Esa falla no es de esta venta', 'falla_id')
  if (f.estado !== 'aceptada') return falla('FALLA_NO_ACEPTADA', f.estado === 'revisar' ? 'Primero la tiene que aceptar Administración.' : 'La falla ya no está abierta.', 'falla_id')
  const lineas = await q(db, `select venta_linea_id::text as id, sum(cantidad)::int as n from falla_envio_linea where falla_id = $1 group by 1`, [f.id])
  const pide = new Map(lineas.map((l) => [l.id, l.n])), van = new Map()
  for (const s of sale ?? []) van.set(String(s.linea_id).toLowerCase(), (van.get(String(s.linea_id).toLowerCase()) ?? 0) + Number(s.cantidad))
  if (van.size !== pide.size || [...van].some(([id, n]) => pide.get(id) !== n)) return falla('NO_ES_LA_FALLA', 'Lo que cambia tiene que ser lo de la falla', 'sale')
  const v = f.numeros?.vuelve
  return { ok: true, id: f.id, prueba: f.prueba, marca: f.marca, vuelve: typeof v === 'boolean' ? v : null }
}

/** La falla queda resuelta con esa respuesta y el cambio que la sigue (en `detalle`). */
export async function resolverFalla(db, f, { respuesta, detalle, ref, usuario }) {
  await q(db, `update falla_envio set respuesta = $2, estado = 'resuelta', actualizado_en = now() where id = $1`, [f.id, respuesta])
  await q(db, `insert into falla_envio_evento (falla_id, que, detalle, ref, usuario, prueba) values ($1, 'respuesta', $2::jsonb, $3, $4, $5)`,
    [f.id, JSON.stringify({ respuesta, ...detalle }), ref, usuario, f.prueba])
}

/** El cambio de la falla se canceló o se anuló: la falla vuelve a esperar la respuesta (se puede elegir otra salida). */
export async function reabrirFalla(db, falla_id, { respuesta, detalle, ref, usuario }) {
  const [f] = await q(db, `select id::text, estado, respuesta, prueba from falla_envio where id = $1 for update`, [falla_id])
  if (!f || f.estado !== 'resuelta' || f.respuesta !== respuesta) return
  await q(db, `update falla_envio set respuesta = null, estado = 'aceptada', actualizado_en = now() where id = $1`, [f.id])
  await q(db, `insert into falla_envio_evento (falla_id, que, detalle, ref, usuario, prueba) values ($1, 'respuesta', $2::jsonb, $3, $4, $5)`,
    [f.id, JSON.stringify({ respuesta: null, ...detalle }), ref, usuario, f.prueba])
}
