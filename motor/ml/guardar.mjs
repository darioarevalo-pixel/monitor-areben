/**
 * Lo que lee y escribe la sombra de Mercado Libre en la base de BDI. Sólo SQL.
 */
import { existe, tieneColumna } from '../db.mjs'
import { claveNumero } from '../tn/cruce.mjs'

const COLS = ['orden_id', 'pack_id', 'creada_en', 'actualizada_en', 'cerrada_en', 'status', 'pagos_status', 'medio', 'moneda', 'total', 'pagado', 'cancelacion']
const COLS_LINEA = ['orden_id', 'n', 'item_id', 'variation_id', 'seller_sku', 'titulo', 'cantidad', 'precio']

export const hayTablasML = (db) => existe(db, 'ml_orden')

export async function credencial(db) {
  const [r] = await db.q('select user_id, refresh_token from ml_credencial where id = 1')
  return r ?? null
}

/** 🔴 En su PROPIA transacción (`dbCred` abierta para escribir): el token viejo ya murió al renovar. */
export async function guardarRefresh(dbCred, { refreshToken, userId }) {
  await dbCred.run(
    `insert into ml_credencial (id, user_id, refresh_token, actualizado_en) values (1, $1, $2, now())
     on conflict (id) do update set user_id = excluded.user_id, refresh_token = excluded.refresh_token, actualizado_en = now()`,
    [userId ?? null, refreshToken],
  )
  // Un refresh nuevo (autorizar) deja viejo el access guardado (sql/065): se borra y el próximo `tokenML` renueva.
  if ((await dbCred.q(`select 1 from information_schema.columns where table_name = 'ml_credencial' and column_name = 'access_token'`)).length) {
    await dbCred.run('update ml_credencial set access_token = null, access_vence_en = null where id = 1')
  }
}

export async function leidoHastaML(db) {
  const [r] = await db.q('select leido_hasta from ml_lectura where id = 1')
  return r ? new Date(r.leido_hasta).toISOString() : null
}

/**
 * Como la de TN: la versión vieja ⛔ pisa a la nueva, y las líneas se reemplazan con las de esa versión.
 * `compradores` (orden_id → `compradorDeOrdenML`, sql/085): la ficha del comprador, que la orden apunta y la venta `ml` de su
 * pack hereda si todavía ⛔ tiene cliente. Sin la 085, o sin `compradores`, la orden se guarda como antes.
 */
export async function guardarLoteML(db, filas, lineas, leidoHasta, compradores = null) {
  let pisadas = 0
  // sql/068: lo que ML se queda de la orden. Sin la migración se guarda como antes.
  let cols = (await tieneColumna(db, 'ml_orden', 'comision')) ? [...COLS, 'comision'] : COLS
  const con085 = await tieneColumna(db, 'ml_orden', 'cliente_id')
  if (con085) cols = [...cols, 'comprador_id']
  for (const f of filas) {
    const n = await db.run(
      `insert into ml_orden (${cols.join(', ')}, leida_en) values (${cols.map((_, i) => `$${i + 1}`).join(', ')}, now())
       on conflict (orden_id) do update set ${cols.slice(1).map((c) => `${c} = excluded.${c}`).join(', ')}, leida_en = now()
       where ml_orden.actualizada_en <= excluded.actualizada_en`,
      cols.map((c) => f[c]),
    )
    if (!n) continue
    pisadas++
    await db.run('delete from ml_orden_linea where orden_id = $1', [f.orden_id])
    for (const l of lineas.filter((x) => x.orden_id === f.orden_id)) {
      await db.run(`insert into ml_orden_linea (${COLS_LINEA.join(', ')}) values (${COLS_LINEA.map((_, i) => `$${i + 1}`).join(', ')})`, COLS_LINEA.map((c) => l[c]))
    }
    if (con085 && compradores?.get(f.orden_id)) await ligarCompradorML(db, f.orden_id, compradores.get(f.orden_id))
  }
  if (leidoHasta) {
    await db.run(
      `insert into ml_lectura (id, leido_hasta, leida_en, ordenes) values (1, $1, now(), $2)
       on conflict (id) do update set leido_hasta = greatest(ml_lectura.leido_hasta, excluded.leido_hasta), leida_en = now(), ordenes = excluded.ordenes`,
      [leidoHasta, filas.length],
    )
  }
  return pisadas
}

/**
 * La ficha del comprador de UNA orden ya guardada (sql/085) ⇒ `ml_orden.cliente_id`, y la venta `ml` de su pack sin cliente
 * la hereda. UNA FICHA POR COMPRADOR, ⛔ por compra. Se busca: la que la orden ya tenía · la del id de ML
 * (`cliente.ml_comprador_id`) · la del DNI (`comprador.doc`, de `billing_info`: la persona que ya compró por TN o el local,
 * Bruno 18-nov) · si ⛔ hay, se crea con nombre y DNI. A la que se encuentra se le LLENA lo vacío (id de ML, DNI si ⛔ es de
 * otra ficha) y el nombre sólo si todavía es el APODO de ML; lo demás ⛔ se pisa. Devuelve su `id`.
 */
export async function ligarCompradorML(db, ordenId, comprador) {
  if (!comprador?.ml_id) return null
  const [o] = await db.q('select cliente_id::text, coalesce(pack_id, orden_id)::text as clave from ml_orden where orden_id = $1', [ordenId])
  if (!o) return null
  const [m] = await db.q(`select empresa_id from marca where id = 'bdi'`)
  if (!m) throw new Error('la marca bdi no está en esta base')
  const emp = m.empresa_id, doc = comprador.doc || null
  let id = o.cliente_id ? (await db.q('select id::text from cliente where id = $1', [o.cliente_id]))[0]?.id ?? null : null
  if (!id) id = (await db.q('select id::text from cliente where empresa_id = $1 and ml_comprador_id = $2', [emp, comprador.ml_id]))[0]?.id ?? null
  if (!id && doc) id = (await db.q('select id::text from cliente where empresa_id = $1 and doc = $2', [emp, doc]))[0]?.id ?? null
  if (!id) {
    // Dos corridas a la vez dan la misma (el `unique` parcial de 085).
    const [r] = await db.q(`insert into cliente (empresa_id, nombre, ml_comprador_id, doc) values ($1, $2, $3, $4)
      on conflict (empresa_id, ml_comprador_id) where ml_comprador_id is not null do update set ml_comprador_id = excluded.ml_comprador_id
      returning id::text`, [emp, comprador.nombre, comprador.ml_id, doc])
    id = r.id
  } else {
    // Lo vacío: el id de ML si ninguna otra ficha lo tiene (el `unique` de 085) y el DNI si ninguna otra lo tiene (el de 007).
    await db.run(`update cliente set
        ml_comprador_id = coalesce(ml_comprador_id, case when not exists (select 1 from cliente x where x.empresa_id = $2 and x.ml_comprador_id = $3) then $3::bigint end),
        doc = coalesce(doc, case when $4::text is not null and not exists (select 1 from cliente x where x.empresa_id = $2 and x.doc = $4) then $4 end)
      where id = $1 and (ml_comprador_id is null or (doc is null and $4::text is not null))`, [id, emp, comprador.ml_id, doc])
    // La ficha que nació con el APODO (la búsqueda de ML ⛔ trae el nombre) toma el nombre; una renombrada a mano ⛔ se toca.
    if (comprador.apodo && comprador.nombre !== comprador.apodo) await db.run('update cliente set nombre = $2 where id = $1 and nombre = $3', [id, comprador.nombre, comprador.apodo])
  }
  if (id !== o.cliente_id) await db.run('update ml_orden set cliente_id = $2 where orden_id = $1', [ordenId, id])
  await db.run(`update venta set cliente_id = $2 where origen = 'ml' and origen_ref = $1 and cliente_id is null`, [`ml:${o.clave}`, id])
  return id
}

/** De estos ids de orden, los que ya tienen ficha de comprador (`ml_orden.cliente_id`, sql/085). Sin la 085, ninguno. */
export async function ordenesConFichaML(db, ids) {
  if (!ids.length || !(await tieneColumna(db, 'ml_orden', 'cliente_id'))) return new Set()
  const rows = await db.q('select orden_id::text from ml_orden where cliente_id is not null and orden_id = any($1::bigint[])', [ids])
  return new Set(rows.map((r) => r.orden_id))
}

/** Las órdenes creadas desde `desde`, con sus líneas, y todas las claves de GN (pack u orden) conocidas. */
export async function cargarOrdenesML(db, desde) {
  const ordenes = await db.q(`select orden_id::text, pack_id::text, creada_en, status from ml_orden where creada_en >= $1`, [desde])
  const lineas = await db.q(
    `select l.orden_id::text, l.seller_sku, l.cantidad from ml_orden_linea l join ml_orden o using (orden_id) where o.creada_en >= $1`,
    [desde],
  )
  const por = new Map()
  for (const l of lineas) {
    if (!por.has(l.orden_id)) por.set(l.orden_id, [])
    por.get(l.orden_id).push(l)
  }
  for (const o of ordenes) o.lineas = por.get(o.orden_id) ?? []
  const claves = new Set((await db.q('select coalesce(pack_id, orden_id)::text as k from ml_orden')).map((r) => claveNumero(r.k)))
  return { ordenes, claves }
}

/** Las ventas de ML del espejo (las que tienen `ml_pack`), agrupadas por pack, con sus renglones. */
export async function cargarVentasML(db, desdeFecha) {
  if (!(await db.q(`select 1 from information_schema.columns where table_name = 'ventas' and column_name = 'ml_pack'`)).length) {
    return { porOrden: null, detalles: new Map(), ventas: [] }
  }
  const ventas = await db.q(`select id, date_sale, ml_pack from ventas where date_sale >= $1 and ml_pack is not null`, [desdeFecha])
  const porOrden = new Map()
  for (const v of ventas) {
    const k = claveNumero(v.ml_pack)
    if (!porOrden.has(k)) porOrden.set(k, [])
    porOrden.get(k).push(v)
  }
  const detalles = new Map()
  if (ventas.length) {
    for (const d of await db.q('select sale_id, product_id, size_id, quantity from venta_detalles where sale_id = any($1)', [ventas.map((v) => v.id)])) {
      const k = Number(d.sale_id)
      if (!detalles.has(k)) detalles.set(k, [])
      detalles.get(k).push(d)
    }
  }
  return { porOrden, detalles, ventas }
}

/**
 * Las órdenes de los packs que se MOVIERON desde `desde` (por `actualizada_en`, la de ML), con TODAS las órdenes de cada
 * pack y sus líneas completas: el plan de ventas (`lib/ml/venta.mjs`) arma una venta por pack.
 */
export async function cargarPacksMovidos(db, desde) {
  // La comisión (068) va al pago de la venta y la ficha (085) a su cliente; sin la migración, null.
  const comision = (await tieneColumna(db, 'ml_orden', 'comision')) ? 'comision' : 'null::numeric as comision'
  const cliente = (await tieneColumna(db, 'ml_orden', 'cliente_id')) ? 'cliente_id::text' : 'null::text as cliente_id'
  const ordenes = await db.q(
    `with movidos as (select distinct coalesce(pack_id, orden_id) as k from ml_orden where actualizada_en >= $1)
     select orden_id::text, pack_id::text, creada_en, cerrada_en, status, medio, total, ${comision}, ${cliente} from ml_orden
     where coalesce(pack_id, orden_id) in (select k from movidos) order by creada_en`,
    [desde],
  )
  if (!ordenes.length) return []
  const lineas = await db.q(
    `select orden_id::text, n, seller_sku, cantidad, precio from ml_orden_linea where orden_id = any($1::bigint[]) order by orden_id, n`,
    [ordenes.map((o) => o.orden_id)],
  )
  const por = new Map()
  for (const l of lineas) {
    if (!por.has(l.orden_id)) por.set(l.orden_id, [])
    por.get(l.orden_id).push(l)
  }
  for (const o of ordenes) o.lineas = por.get(o.orden_id) ?? []
  return ordenes
}
