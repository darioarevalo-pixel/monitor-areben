/**
 * Exhibición de BDI, la parte que hace REPOSICIÓN: los cambios enviados que esperan que el Depósito los prepare, y marcarlos
 * `preparada` al transferir. La usa `api/_repo-armado.js`; ⛔ mueve stock (eso es la transferencia Depósito → Exhibición de allá).
 *
 * 🔑 Cada funda de la preparación lleva un `ref`: el id de su cambio (`exhibicion_cambio`). El de una cargada en Reposición lo pone la
 *    pantalla y la fila se crea recién acá, con ese id ⇒ reintentar ⛔ la duplica.
 * 🔴 Se marca ANTES de mover (`tomarPreparadas`): un lugar ocupado frena sin haber movido nada. Si después el motor dice que no,
 *    `soltarPreparadas` deja todo como estaba.
 *
 * ⛔ Archivo `_`: NO es una ruta.
 */
import { ABIERTOS, enTransaccion, no, q } from './_exhibicion-bdi.js'
import { indiceDe, porRecorrido } from '../lib/exhibicion-bdi/reglas.core.js'

/** Lo que espera al Depósito, de abajo a arriba y de izquierda a derecha. Sin la migración o apagada: nada, ⛔ un error. */
export async function enReposicion(db) {
  try {
    const [dep] = await q(db, `select activo from deposito where marca = 'bdi' and id = 'exhibicion'`)
    const filas = await q(db, `select c.id, c.lugar, c.entra_product_id::text as pid, c.entra_size_id::text as sid, p.nombre as name, v.talle as size, v.sku, v.barcode
      from exhibicion_cambio c
      join producto p on p.marca = 'bdi' and p.id = c.entra_product_id
      join variante v on v.empresa_id = p.empresa_id and v.product_id = p.id and v.size_id = c.entra_size_id
      where c.estado = 'en_reposicion'`)
    return { activa: dep?.activo === true, cambios: filas.sort(porRecorrido) }
  } catch (e) {
    if (e?.code === '42P01') return { activa: false, cambios: [] }
    throw e
  }
}

/** «Sacar» del grupo Exhibición: el cambio vuelve a Pendientes de Exhibición, ⛔ se pierde. */
export function sacarDeReposicion(db, id) {
  return enTransaccion(db, async () => {
    const r = await q(db, `update exhibicion_cambio set estado = 'pendiente', enviado_en = null, enviado_por = null where id::text = $1 and estado = 'en_reposicion' returning id`, [String(id ?? '')])
    return r.length ? { ok: true } : no(409, 'Ese cambio ya no está en Reposición: actualizá.')
  })
}

/**
 * Deja `preparada` cada funda escaneada, con el lugar que le puso el Depósito.
 * @param {{ ref: string, lugar: string, p: number, t: number }[]} fundas
 * @returns {Promise<{ ok: true, previas: any[], nuevas: string[] } | { status: number, error: string }>} lo que pide `soltarPreparadas`
 */
export function tomarPreparadas(db, fundas, usuario) {
  const refs = fundas.map((f) => f.ref), lugares = fundas.map((f) => f.lugar)
  if (lugares.some((l) => indiceDe(l) < 0) || new Set(lugares).size !== lugares.length) return no(400, 'Falta un lugar o está repetido.')
  return enTransaccion(db, async () => {
    const [dep] = await q(db, `select activo from deposito where marca = 'bdi' and id = 'exhibicion'`)
    if (dep?.activo !== true) return no(409, 'La ubicación Exhibición no está activa.')
    const filas = await q(db, 'select * from exhibicion_cambio where id = any($1::uuid[]) or (lugar = any($2) and estado = any($3))', [refs, lugares, ABIERTOS])
    const porId = new Map(filas.map((r) => [r.id, r]))
    const enPared = new Map((await q(db, 'select * from exhibicion_lugar where lugar = any($1)', [lugares])).map((r) => [r.lugar, r]))
    const previas = [], nuevas = [], hacer = []
    for (const f of fundas) {
      const suya = porId.get(f.ref)
      if (suya && (suya.estado === 'descartada' || Number(suya.entra_product_id) !== f.p || Number(suya.entra_size_id) !== f.t)) return no(409, `${f.lugar} cambió en Exhibición: sacá esa funda de lo escaneado.`)
      if (filas.some((r) => r.lugar === f.lugar && ABIERTOS.includes(r.estado) && !refs.includes(r.id))) return no(409, `${f.lugar} ya tiene otro cambio: elegí otro lugar.`)
      // Un reintento de una que el Local ya retiró o exhibió: está hecha.
      if (suya && ['retirada', 'exhibida'].includes(suya.estado)) continue
      if (suya) previas.push(suya)
      else nuevas.push(f.ref)
      hacer.push(f)
    }
    // El índice de «uno abierto por lugar» se mira fila por fila: para poder intercambiar dos lugares, primero se sueltan todos.
    await db.query(`update exhibicion_cambio set estado = 'descartada' where id = any($1::uuid[])`, [previas.map((r) => r.id)])
    for (const f of hacer) {
      const sale = enPared.get(f.lugar)
      await db.query(`insert into exhibicion_cambio (id, lugar, sale_product_id, sale_size_id, entra_product_id, entra_size_id, motivo, estado, creado_por, enviado_en, enviado_por, preparado_en, preparado_por)
        values ($1, $2, $3, $4, $5, $6, $7, 'preparada', $8, now(), $8, now(), $8)
        on conflict (id) do update set lugar = excluded.lugar, sale_product_id = excluded.sale_product_id, sale_size_id = excluded.sale_size_id,
          estado = 'preparada', preparado_en = now(), preparado_por = excluded.preparado_por`,
      [f.ref, f.lugar, sale?.product_id ?? null, sale?.size_id ?? null, f.p, f.t, sale?.product_id ? 'manual' : 'armado', usuario])
    }
    return { ok: true, previas, nuevas }
  })
}

/** La transferencia ⛔ salió: cada cambio vuelve a como estaba. */
export function soltarPreparadas(db, { previas, nuevas }) {
  return enTransaccion(db, async () => {
    await db.query(`delete from exhibicion_cambio where id = any($1::uuid[]) and estado = 'preparada'`, [nuevas])
    await db.query(`update exhibicion_cambio set estado = 'descartada' where id = any($1::uuid[])`, [previas.map((r) => r.id)])
    for (const r of previas) {
      await db.query('update exhibicion_cambio set lugar = $2, sale_product_id = $3, sale_size_id = $4, estado = $5, preparado_en = $6, preparado_por = $7 where id = $1',
        [r.id, r.lugar, r.sale_product_id, r.sale_size_id, r.estado, r.preparado_en, r.preparado_por])
    }
    return { ok: true }
  })
}
