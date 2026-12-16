/**
 * Lo de la base que comparten la venta (`registrar.mjs`) y la cuenta (`cuenta.mjs`): leer la cuenta de un cliente
 * BLOQUEADA hasta el commit y escribir sus movimientos (sql/025). Sin transacción propia: corre dentro de la del que llama.
 */
import { estado, movimientosDeLibro } from './cuenta.core.mjs'

const q = async (db, sql, p = []) => (await db.query(sql, p)).rows
const AR = `at time zone 'America/Argentina/Buenos_Aires'`

export async function hoyAR(db) {
  const [r] = await q(db, `select (now() ${AR})::date::text as d`)
  return r.d
}

/** El crédito vigente del cliente: `{ credito, tope, dias, puesto_por, puesto_en }` o null (nunca se marcó). */
export async function creditoDe(db, clienteId) {
  const [k] = await q(db, `select credito, tope::float, dias, usuario as puesto_por, creado_en as puesto_en from credito_vigente where cliente_id = $1`, [clienteId])
  return k ?? null
}

/** Las filas del libro de un cliente, con el día AR y el detalle que se ve (el número de la venta, la cuenta del pago). */
export async function filasDe(db, { cliente_id, marca, prueba }) {
  return q(db, `select m.tipo, m.ref, m.monto, to_char(m.ocurrida_en ${AR}, 'YYYY-MM-DD') as fecha, m.detalle->'imputar' as imputar, m.detalle->>'pedido' as pedido, (m.detalle ? 'cliente_antes') as entra,
      case when m.tipo = 'compra' or m.detalle ? 'cliente_antes' then 'Venta ' || v.numero when m.tipo = 'pago' then coalesce(c.nombre, '') when m.tipo = 'apertura' then 'Saldo de apertura' else '' end as detalle
    from cuenta_movimiento m left join venta v on v.id = m.venta_id left join cuenta_cobro c on c.id = m.cuenta_cobro_id
    where m.cliente_id = $1 and m.marca = $2 and m.prueba = $3 order by m.ocurrida_en, m.creado_en`, [cliente_id, marca, prueba])
}

/**
 * Las filas del libro de TODOS los clientes de la marca, en una consulta (la lista: ⛔ 3 consultas por cliente). Mismas
 * columnas que `filasDe` más `cliente_id`, en el mismo orden.
 */
export async function filasDeMarca(db, { empresa_id, marca, prueba }) {
  return q(db, `select m.cliente_id::text, m.tipo, m.ref, m.monto, to_char(m.ocurrida_en ${AR}, 'YYYY-MM-DD') as fecha, m.detalle->'imputar' as imputar, m.detalle->>'pedido' as pedido, (m.detalle ? 'cliente_antes') as entra,
      case when m.tipo = 'compra' or m.detalle ? 'cliente_antes' then 'Venta ' || v.numero when m.tipo = 'pago' then coalesce(c.nombre, '') when m.tipo = 'apertura' then 'Saldo de apertura' else '' end as detalle
    from cuenta_movimiento m left join venta v on v.id = m.venta_id left join cuenta_cobro c on c.id = m.cuenta_cobro_id
    where m.empresa_id = $1 and m.marca = $2 and m.prueba = $3 order by m.ocurrida_en, m.creado_en`, [empresa_id, marca, prueba])
}

/**
 * Las filas del libro de VARIOS clientes en una consulta (la lista de Ventas: ⛔ 2 consultas por cliente). Mismas columnas
 * que `filasDe` más `cliente_id`, `marca` y `prueba`, en el mismo orden; quien llama las separa por (cliente, marca, prueba).
 */
export async function filasDeClientes(db, cliente_ids) {
  return q(db, `select m.cliente_id::text, m.marca, m.prueba, m.tipo, m.ref, m.monto, to_char(m.ocurrida_en ${AR}, 'YYYY-MM-DD') as fecha, m.detalle->'imputar' as imputar, m.detalle->>'pedido' as pedido, (m.detalle ? 'cliente_antes') as entra,
      case when m.tipo = 'compra' or m.detalle ? 'cliente_antes' then 'Venta ' || v.numero when m.tipo = 'pago' then coalesce(c.nombre, '') when m.tipo = 'apertura' then 'Saldo de apertura' else '' end as detalle
    from cuenta_movimiento m left join venta v on v.id = m.venta_id left join cuenta_cobro c on c.id = m.cuenta_cobro_id
    where m.cliente_id = any($1::uuid[]) order by m.ocurrida_en, m.creado_en`, [cliente_ids])
}

/** El crédito vigente de VARIOS clientes: `Map(cliente_id → crédito)` (sólo los que alguna vez lo tuvieron marcado). */
export async function creditosDeClientes(db, cliente_ids) {
  const filas = await q(db, `select cliente_id::text, credito, tope::float, dias, usuario as puesto_por, creado_en as puesto_en from credito_vigente where cliente_id = any($1::uuid[])`, [cliente_ids])
  return new Map(filas.map(({ cliente_id, ...k }) => [cliente_id, k]))
}

/** El crédito vigente de cada cliente de la empresa que alguna vez lo tuvo marcado: `Map(cliente_id → crédito)`. */
export async function creditosDe(db, empresa_id) {
  const filas = await q(db, `select k.cliente_id::text, k.credito, k.tope::float, k.dias, k.usuario as puesto_por, k.creado_en as puesto_en
    from credito_vigente k join cliente c on c.id = k.cliente_id where c.empresa_id = $1`, [empresa_id])
  return new Map(filas.map(({ cliente_id, ...k }) => [cliente_id, k]))
}

/**
 * La cuenta del cliente para DECIDIR (una venta a cuenta, un pago): bloquea (cliente, marca, prueba) hasta el commit,
 * así dos ventas a la vez ⛔ pasan las dos el tope.
 */
export async function cuentaBloqueada(db, { cliente_id, marca, prueba, hoy = null }) {
  await q(db, `select pg_advisory_xact_lock(hashtext('cuenta:' || $1 || ':' || $2 || ':' || $3))`, [cliente_id, marca, String(prueba)])
  const credito = await creditoDe(db, cliente_id)
  const movs = movimientosDeLibro(await filasDe(db, { cliente_id, marca, prueba }))
  return { credito, estado: estado({ movs, credito, hoy: hoy ?? await hoyAR(db) }) }
}

/** La compra (+) de una venta con parte a cuenta. */
export const filaCompra = (venta, monto, detalle = {}) => ({
  empresa_id: venta.empresa_id, marca: venta.marca, cliente_id: venta.cliente_id, tipo: 'compra', ref: `venta:${venta.id}`,
  monto, venta_id: venta.id, prueba: venta.prueba, usuario: venta.usuario, ocurrida_en: venta.ocurrida_en,
  // La compra de un PEDIDO mayorista lleva el pedido (sql/064): el pago imputado lo sigue cuando se edita (`movimientosDeLibro`).
  detalle: venta.detalle?.pedido_mayorista ? { pedido: String(venta.detalle.pedido_mayorista), ...detalle } : detalle,
})

export async function insertarFila(db, f) {
  const cols = Object.keys(f)
  await db.query(`insert into cuenta_movimiento (${cols.join(', ')}) values (${cols.map((_, i) => `$${i + 1}`).join(', ')})`,
    cols.map((k) => (k === 'detalle' ? JSON.stringify(f[k]) : f[k])))
}

/**
 * La venta a cuenta pasa a OTRO cliente sin anularse (Bruno, 16-dic): lo que le debía al de antes sale de su cuenta y entra en la
 * del nuevo, con la fecha de la compra (la antigüedad ⛔ cambia). Son dos filas `correccion` de la misma venta (sql/090) que suman 0:
 * la compra original ⛔ se edita. Quien llama ya bloqueó la venta, comprobó que ⛔ tiene pagos y le cambia el `cliente_id`.
 * @returns {Promise<number>} el monto que pasó
 */
export async function cambiarClienteDeCompra(db, { venta_id, de, a, pedido_id = null, motivo, usuario }) {
  const [c] = await q(db, `select empresa_id, marca, prueba, min(ocurrida_en) as desde, sum(monto)::float as neto
    from cuenta_movimiento where venta_id = $1 and cliente_id = $2 group by 1, 2, 3`, [venta_id, de])
  if (!c?.neto) throw new Error(`La venta ${venta_id} no tiene su compra en la cuenta de ese cliente`)
  const fila = (cliente_id, monto, ref, detalle) => insertarFila(db, {
    empresa_id: c.empresa_id, marca: c.marca, cliente_id, tipo: 'correccion', ref: `venta:${venta_id}:correccion:cliente-${ref}`, monto, venta_id,
    detalle: { motivo, ...detalle }, prueba: c.prueba, usuario, ocurrida_en: c.desde,
  })
  await fila(de, -c.neto, `sale:${a}`, { cliente_nuevo: a })
  await fila(a, c.neto, `entra:${a}`, { cliente_antes: de, ...(pedido_id ? { pedido: String(pedido_id) } : {}) })
  return c.neto
}

/** Al anular la venta: lo que dejó a cuenta se da vuelta (aunque ya se haya pagado: queda a favor). */
export async function anularCompraDe(db, venta, { usuario, motivo, en }) {
  // Una base sin la 025 anula igual (el cruce de mayoristas anula en producción): ⛔ hay cuenta que dar vuelta.
  const [{ hay }] = await q(db, `select to_regclass('cuenta_movimiento') is not null as hay`)
  if (!hay) return 0
  const [r] = await q(db, `select cliente_id, marca, empresa_id, prueba, sum(monto)::float as neto from cuenta_movimiento where venta_id = $1 group by 1, 2, 3, 4 having sum(monto) <> 0`, [venta.id])
  if (!r || !r.neto) return 0
  await insertarFila(db, {
    empresa_id: r.empresa_id, marca: r.marca, cliente_id: r.cliente_id, tipo: 'anulacion', ref: `venta:${venta.id}:anulacion`,
    monto: -r.neto, venta_id: venta.id, detalle: { motivo }, prueba: r.prueba, usuario, ocurrida_en: en,
  })
  return r.neto
}
