/**
 * LO QUE SE RECIBIÓ, producto por producto (sql/133; Bruno 23-dic-2026). Las reglas: `recepcion.core.mjs`. Lo escribe cada caso, dentro de SU
 * transacción: la devolución (`venta/devolucion-compra.mjs`), el cambio y el redespacho (`venta/cambio-envio-cierre.mjs`) y la incidencia
 * cargada a mano (`posventa/incidencia.mjs`). Acá ⛔ se mueve stock.
 */
import { insertarMovimientos } from '../venta/registrar.mjs'

const q = async (db, sql, p = []) => (db.q ? db.q(sql, p) : (await db.query(sql, p)).rows)

/** ¿Está la 133? El motor se publica antes que la migración: sin ella se recibe entero, como hasta ahora. */
export const hayRecepcion = async (db) => (await q(db, `select to_regclass('posventa_recepcion') is not null as hay`))[0].hay

/** Las recepciones de esos casos, por caso, en orden. Sin la 133, ninguna. */
export async function recepcionesDe(db, origen, ids) {
  const por = new Map(ids.map((id) => [id, []]))
  if (!ids.length || !(await hayRecepcion(db))) return por
  const filas = await q(db, `select caso_id::text, vez, n, cantidad, estado, deposito, detalle, usuario, en from posventa_recepcion
    where origen = $1 and caso_id = any($2::uuid[]) order by vez, n, estado`, [origen, ids])
  for (const { caso_id, ...r } of filas) por.get(caso_id)?.push(r)
  return por
}

/** Qué número de recepción es ésta (1 la primera). */
export const vezDe = (recepciones) => Math.max(0, ...(recepciones ?? []).map((r) => Number(r.vez))) + 1

/** Guarda lo recibido ahora. `nuevas`: lo que devolvió `leerRenglones`. */
export async function guardarRecepcion(db, { origen, caso_id, vez, deposito, nuevas, detalle = null, usuario, prueba }) {
  await q(db, `insert into posventa_recepcion (origen, caso_id, vez, n, cantidad, estado, deposito, detalle, usuario, prueba)
    select $1, $2, $3, x.n, x.cantidad, x.estado, $4, $5::jsonb, $6, $7 from jsonb_to_recordset($8::jsonb) as x(n int, cantidad int, estado text)`,
  [origen, caso_id, vez, deposito, detalle ? JSON.stringify(detalle) : null, usuario, prueba, JSON.stringify(nuevas)])
}

/**
 * Lo que entra al stock: un `cambio_entra` por renglón en el depósito de donde llegó. `renglones`: `[{ product_id, size_id, sku, barcode, cantidad }]`.
 * La clave lleva la recepción (`<grupo>:r<vez>:<i>`): la segunda ⛔ choca con la primera.
 */
export const entraRecibido = (db, { linea, grupo, vez, deposito, renglones, detalle, en }) => insertarMovimientos(db, renglones.map((r, i) => {
  const clave = `${grupo}:r${vez}:${i + 1}`
  return { linea, product_id: Number(r.product_id), size_id: Number(r.size_id), sku: r.sku ?? null, barcode: r.barcode ?? null, deposito, cantidad: r.cantidad, tipo: 'cambio_entra', origen: 'motor',
    clave, origen_ref: clave, ocurrido_en: en, hora_exacta: true, grupo, detalle }
}))
