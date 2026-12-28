/**
 * EL CAMINO del Local al Depósito de un pedido mayorista (sql/137; Bruno 28-dic: se prepara en el Depósito y el Local le manda lo suyo).
 *
 * El documento es una transferencia de Reposición (`lib/stock/transferencia.mjs`) con `origen_ref` = `mayorista:<numero>:<lo que siga>`.
 * 🔑 Mientras viaja, la unidad ⛔ está en el libro de ninguna ubicación ⇒ el `reparto` la pasa a `en_camino`, que ⛔ aparta: si apartara, el
 * Disponible la restaría dos veces y Tienda Nube mostraría de menos.
 *   sale   : reparto local → en_camino
 *   llega  : en_camino → deposito · lo que salió y ⛔ llegó vuelve a `local` (se sigue debiendo)
 * Dentro de la transacción de la transferencia: el libro y el reparto se mueven juntos o ⛔ se mueve ninguno.
 */
import { DEPOSITO_PREPARA, EN_CAMINO, moverEnReparto, reparte } from './reparto.mjs'

const q = async (db, sql, p = []) => (await db.query(sql, p)).rows
const REF = /^mayorista:(\d{1,12}):/

/** El `origen_ref` del documento que lleva lo de un pedido. `tanda` lo hace único y repetible. */
export const refDeCamino = (numero, tanda) => `mayorista:${Number(numero)}:${tanda}`

/** El pedido vivo de esa transferencia, bloqueado; o null (otra transferencia, otra marca, o el pedido se cayó: el producto queda libre). */
async function pedidoDe(db, t) {
  const m = REF.exec(String(t.origen_ref ?? ''))
  if (!m || !reparte(t.linea) || t.desde !== 'local' || t.hacia !== DEPOSITO_PREPARA) return null
  await q(db, 'select pg_advisory_xact_lock(hashtext($1))', [`mayorista-reparto:${t.linea}`])
  const [p] = await q(db, 'select id::text, reparto from pedido_mayorista where marca = $1 and numero = $2 and anulado_en is null and preparado_en is null for update', [t.linea, Number(m[1])])
  return p?.reparto ? p : null
}

const guardar = (db, p, reparto) => q(db, 'update pedido_mayorista set reparto = $2::jsonb where id = $1', [p.id, JSON.stringify(reparto)])

/** Salió del Local. @param {any[]} renglones con `armada` */
export async function salioAlDeposito(db, t, renglones) {
  const p = await pedidoDe(db, t)
  if (!p) return
  let reparto = p.reparto
  for (const r of renglones) reparto = moverEnReparto(reparto, r, 'local', EN_CAMINO, r.armada)
  await guardar(db, p, reparto)
}

/** Llegó al Depósito. @param {any[]} renglones con `enviada` y `recibida` */
export async function llegoAlDeposito(db, t, renglones) {
  const p = await pedidoDe(db, t)
  if (!p) return
  let reparto = p.reparto
  for (const r of renglones) {
    reparto = moverEnReparto(reparto, r, EN_CAMINO, DEPOSITO_PREPARA, Math.min(r.recibida, r.enviada))
    if (r.enviada > r.recibida) reparto = moverEnReparto(reparto, r, EN_CAMINO, 'local', r.enviada - r.recibida)
  }
  await guardar(db, p, reparto)
  await publicarSiEstaCompleto(db, p.id)
}

/** ¿Todo lo del pedido está en el Depósito? Puro. */
export const estaCompleto = (reparto) => Array.isArray(reparto) && reparto.length > 0 && reparto.every((r) => r.deposito === DEPOSITO_PREPARA)

/** Mandado a preparar y completo en el Depósito ⇒ desde ahora Logística lo ve. Repetible. Sólo la marca que reparte. */
export async function publicarSiEstaCompleto(db, id) {
  const [p] = await q(db, `select reparto from pedido_mayorista where id = $1 and a_logistica_en is null and a_preparar_en is not null and venta_id is not null and anulado_en is null`, [id])
  if (!p || !estaCompleto(p.reparto)) return false
  await q(db, 'update pedido_mayorista set a_logistica_en = now() where id = $1 and a_logistica_en is null', [id])
  return true
}
