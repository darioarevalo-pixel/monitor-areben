/**
 * LOS RECLAMOS A TERCEROS (sql/124; Bruno 21-dic, el REDESPACHO): lo que se le reclama al correo o a Envío Nube para recuperar la plata.
 *   abrirReclamo      lo abre el redespacho al guardarse (adentro de SU transacción): Pendiente, sin «a quién»
 *   editarReclamo     Administración: a quién, el código, el monto y el estado. Lo sigue desde el panel de Posventa
 *   reclamosDeVentas  · reclamosAbiertos     para la ficha y para el panel
 * ⛔ mueve plata. Sin la 124 el redespacho sigue sin reclamo y editar da `FALTA_LA_TABLA`.
 */
const q = async (db, sql, p = []) => (db.q ? db.q(sql, p) : (await db.query(sql, p)).rows)
const falla = (codigo, mensaje, campo) => ({ ok: false, error: { codigo, mensaje, ...(campo ? { campo } : {}) } })
const texto = (x) => String(x ?? '').trim()
const pesos = (x) => Math.round(Number(x) * 100) / 100
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const RECLAMO_A = ['Envío Nube', 'Correo Argentino', 'Andreani']
export const ESTADOS_RECLAMO = ['pendiente', 'presentado', 'recuperado', 'perdido']

export const hayReclamos = async (db) => (await q(db, `select to_regclass('reclamo_tercero') is not null as hay`))[0].hay

const montoValido = (m) => m != null && m !== '' && Number.isFinite(Number(m)) && Number(m) >= 0 && Number(m) < 100_000_000

/** Adentro de la transacción del redespacho. `r`: `{ empresa_id, marca, venta_id, cambio_id, monto, ref, prueba, usuario }`. */
export async function abrirReclamo(db, r) {
  if (!(await hayReclamos(db))) return null
  const [ya] = await q(db, 'select id::text from reclamo_tercero where ref = $1', [r.ref])
  if (ya) return ya.id
  const [{ id }] = await q(db, `insert into reclamo_tercero (empresa_id, marca, venta_id, cambio_id, origen, monto, ref, prueba, usuario)
    values ($1, $2, $3, $4, 'redespacho', $5, $6, $7, $8) returning id::text`, [r.empresa_id, r.marca, r.venta_id, r.cambio_id, pesos(r.monto), r.ref, r.prueba, r.usuario])
  await q(db, `insert into reclamo_tercero_evento (reclamo_id, que, detalle, ref, usuario, prueba) values ($1, 'abierto', $2::jsonb, $3, $4, $5)`,
    [id, JSON.stringify({ monto: pesos(r.monto), estado: 'pendiente' }), r.ref, r.usuario, r.prueba])
  return id
}

/** Administración. `e`: `{ id, marca, usuario, ref, a, codigo?, monto, estado }`. Repetible con el mismo `ref`. */
export async function editarReclamo(db, e) {
  const id = texto(e?.id), usuario = texto(e?.usuario), ref = texto(e?.ref)
  if (!UUID.test(id)) return falla('ENTRADA_INVALIDA', 'Falta el reclamo', 'id')
  if (!usuario || !ref) return falla('ENTRADA_INVALIDA', 'Falta quién lo hace', 'usuario')
  const a = texto(e.a) || null, codigo = texto(e.codigo).slice(0, 60) || null, estado = texto(e.estado)
  if (a && !RECLAMO_A.includes(a)) return falla('ENTRADA_INVALIDA', 'A quién se reclama', 'a')
  if (!ESTADOS_RECLAMO.includes(estado)) return falla('ENTRADA_INVALIDA', 'Falta el estado', 'estado')
  if (estado !== 'pendiente' && !a) return falla('ENTRADA_INVALIDA', 'Falta a quién se reclama', 'a')
  if (!montoValido(e.monto)) return falla('ENTRADA_INVALIDA', 'El monto no es válido', 'monto')
  if (!(await hayReclamos(db))) return falla('FALTA_LA_TABLA', 'Todavía no disponible.')
  await q(db, 'begin')
  try {
    const [r] = await q(db, 'select id::text, marca, prueba from reclamo_tercero where id = $1 for update', [id])
    if (!r || r.marca !== texto(e.marca)) { await q(db, 'rollback'); return falla('NO_ENCONTRADA', 'Ese reclamo no existe') }
    const [ya] = await q(db, 'select 1 from reclamo_tercero_evento where reclamo_id = $1 and ref = $2', [id, ref])
    if (!ya) {
      const monto = pesos(e.monto)
      await q(db, 'update reclamo_tercero set a = $2, codigo = $3, monto = $4, estado = $5, actualizado_en = now() where id = $1', [id, a, codigo, monto, estado])
      await q(db, `insert into reclamo_tercero_evento (reclamo_id, que, detalle, ref, usuario, prueba) values ($1, 'editado', $2::jsonb, $3, $4, $5)`,
        [id, JSON.stringify({ a, codigo, monto, estado }), ref, usuario, r.prueba])
    }
    await q(db, 'commit')
    return { ok: true, reclamo: (await leer(db, 'r.id = $1', [id]))[0], ...(ya ? { ya_existia: true } : {}) }
  } catch (err) {
    await q(db, 'rollback').catch(() => {})
    throw err
  }
}

const SQL = `select r.id::text, r.marca, r.venta_id::text, r.cambio_id::text, r.origen, r.a, r.codigo, r.monto::float, r.estado, r.usuario, r.creado_en, r.actualizado_en,
    v.numero::int as venta, (select o.numero::text from tn_orden o where v.origen_ref = o.tienda || ':' || o.tn_id) as pedido
  from reclamo_tercero r join venta v on v.id = r.venta_id`
const leer = (db, donde, p) => q(db, `${SQL} where ${donde} order by r.creado_en`, p)

/** Los de esas ventas (la ficha). Sin la 124: ninguno. */
export async function reclamosDeVentas(db, ventaIds) {
  const ids = [...new Set((ventaIds ?? []).map(String).filter((x) => UUID.test(x)))]
  if (!ids.length || !(await hayReclamos(db))) return []
  return leer(db, 'r.venta_id = any($1::uuid[])', [ids])
}
/** Los abiertos (pendiente o presentado) de una marca, para el panel de Posventa. */
export async function reclamosAbiertos(db, marca) {
  if (!(await hayReclamos(db))) return []
  return leer(db, `r.marca = $1 and r.estado in ('pendiente', 'presentado') and not r.prueba`, [marca])
}
