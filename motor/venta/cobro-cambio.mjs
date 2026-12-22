/**
 * CORREGIR EL COBRO DE UN CAMBIO DE LA CAJA YA HECHO (sql/128; Bruno 21-dic-2026, la 33381 de Zattia: diferencia $5.000 registrada como
 * $4.300 en Efectivo que ⛔ se cobraron). Desde «Editar» de la ficha del cambio: se bonifica la diferencia (toda o una parte) y el cobro
 * queda en lo que de verdad entró. ⛔ Edita nada:
 *   · `venta_correccion` tipo `cobro`: el total del cambio (= lo cobrado) antes y después, y en `detalle` la bonificación de antes y de
 *     ahora, el cobro y quién autorizó;
 *   · `venta_pago_correccion`: el monto del cobro antes y después (puede quedar en $0). La caja lee `venta_pago_vigente` ⇒ se recalcula.
 *
 * La cuenta del cobro (el descuento de la forma de pago y el redondeo de la Caja) la hace el monitor con el MISMO núcleo de la Caja
 * (`cobroDelCambio`) y la manda en `monto`; acá se controla que cierre: 0 ≤ bonificación ≤ diferencia y 0 ≤ monto ≤ diferencia − bonificación.
 * Quién puede (y el PIN de la encargada) lo decide el monitor, ⛔ el motor. Con `ref`: repetirla devuelve lo que ya quedó.
 * `db` conectado y SIN transacción. Devuelve `{ ok: true, correccion }` o `{ ok: false, error: { codigo, mensaje, campo? } }`.
 */
import { pagosVigentes } from './correccion-medio.mjs'

const q = async (db, sql, p = []) => (await db.query(sql, p)).rows
const falla = (codigo, mensaje, campo) => ({ ok: false, error: campo ? { codigo, mensaje, campo } : { codigo, mensaje } })
const UUID = /^[0-9a-f-]{36}$/i
const texto = (v, max = 300) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)
const pesos = (n) => Math.round(Number(n) * 100) / 100
const NO_ES_PLATA = ['saldo', 'cuenta', 'entrega', 'gift']

/** ¿La base tiene la sql/128? (el código puede llegar antes que la migración). */
export async function hayCobroCambio(db) {
  const [c] = await q(db, `select pg_get_constraintdef(oid) as d from pg_constraint where conname = 'venta_correccion_tipo_check'`)
  return /'cobro'/.test(c?.d ?? '')
}

/**
 * Cómo está hoy el cobro de un cambio de la Caja: la diferencia (la base del cobro), lo bonificado y los cobros vigentes.
 * `null` si ⛔ es un cambio de la Caja.
 */
export async function cobroDeCambio(db, { venta_id }) {
  if (!UUID.test(String(venta_id ?? ''))) return null
  const [v] = await q(db, 'select id, tipo, origen, estado from venta where id = $1', [venta_id])
  if (!v || v.tipo !== 'cambio' || v.origen !== 'caja') return null
  return { ...(await estado(db, v.id)), anulada: v.estado === 'anulada' }
}

async function estado(db, ventaId) {
  const pagos = await pagosVigentes(db, ventaId)
  const base = await q(db, 'select id::text, base::float, porcentaje::float from venta_pago where venta_id = $1', [ventaId])
  const baseDe = new Map(base.map((b) => [b.id, b]))
  const [ult] = await q(db, `select (detalle->>'bonificacion')::float as bonificacion from venta_correccion where venta_id = $1 and tipo = 'cobro'
    order by creada_en desc, id desc limit 1`, [ventaId])
  const cobros = pagos.filter((p) => !NO_ES_PLATA.includes(p.cuenta_medio)).map((p) => ({ id: p.id, medio: p.medio ?? p.cuenta_medio, cuenta: p.cuenta,
    cuenta_cobro_id: p.cuenta_cobro_id, monto: pesos(p.monto), base: pesos(baseDe.get(p.id)?.base ?? p.monto), porcentaje: baseDe.get(p.id)?.porcentaje ?? 0 }))
  const diferencia = pesos(cobros.reduce((s, c) => s + c.base, 0))
  return { diferencia, bonificacion: pesos(ult?.bonificacion ?? 0), cobrado: pesos(cobros.reduce((s, c) => s + c.monto, 0)), cobros }
}

/**
 * @param {{ venta_id: string, ref: string, bonificacion: number, monto: number, pago_id?: string, motivo: string, usuario: string, encargada?: string|null }} e
 *   `monto`: el cobro nuevo (lo calcula el monitor con la Caja). `pago_id`: hace falta si el cambio tiene más de un cobro en plata.
 *   `encargada`: quién autorizó con su PIN (el Local), o null (Administración).
 */
export async function corregirCobroCambio(db, e) {
  if (!UUID.test(String(e?.venta_id ?? ''))) return falla('NO_ENCONTRADA', 'No está esa venta', 'venta_id')
  if (e.pago_id != null && !UUID.test(String(e.pago_id))) return falla('ENTRADA_INVALIDA', 'El pago no es un id', 'pago_id')
  const bonificacion = pesos(e.bonificacion ?? 0)
  if (!(Number.isFinite(bonificacion) && bonificacion >= 0)) return falla('ENTRADA_INVALIDA', 'La bonificación es un número de 0 para arriba', 'bonificacion')
  const monto = pesos(e.monto)
  if (!(Number.isFinite(monto) && monto >= 0)) return falla('ENTRADA_INVALIDA', 'El cobro es un número de 0 para arriba', 'monto')
  const motivo = texto(e.motivo)
  if (!motivo) return falla('ENTRADA_INVALIDA', 'Falta el motivo', 'motivo')
  const usuario = texto(e.usuario, 100)
  if (!usuario) return falla('ENTRADA_INVALIDA', 'Falta quién corrige', 'usuario')
  const ref = texto(e.ref, 120)
  if (!ref) return falla('ENTRADA_INVALIDA', 'Falta la referencia', 'ref')
  if (!await hayCobroCambio(db)) return falla('SIN_MIGRACION', 'Todavía no disponible: falta la migración 128')
  await db.query('begin')
  try {
    const r = await dentro(db, e, { bonificacion, monto, motivo, usuario, ref, encargada: texto(e.encargada, 100) })
    await db.query(r.ok ? 'commit' : 'rollback')
    return r
  } catch (x) {
    await db.query('rollback').catch(() => {})
    throw x
  }
}

async function dentro(db, e, { bonificacion, monto, motivo, usuario, ref, encargada }) {
  const [v] = await q(db, 'select id, empresa_id, marca, numero, tipo, origen, estado, total::float, prueba from venta where id = $1 for update', [e.venta_id])
  if (!v) return falla('NO_ENCONTRADA', 'No está esa venta', 'venta_id')
  const [ya] = await q(db, `select id::text, detalle, creada_en from venta_correccion where venta_id = $1 and ref = $2`, [v.id, ref])
  if (ya) return { ok: true, ya_existia: true, correccion: { id: ya.id, venta_id: v.id, numero: Number(v.numero), ...ya.detalle, creada_en: ya.creada_en } }
  if (v.estado === 'anulada') return falla('ANULADA', `El cambio ${v.numero} está anulado`)
  if (v.tipo !== 'cambio' || v.origen !== 'caja') return falla('NO_ES_CAMBIO_DE_CAJA', `La ${v.numero} no es un cambio de la Caja`)
  const [f] = await q(db, 'select 1 from venta_factura where venta_id = $1 limit 1', [v.id])
  if (f) return falla('FACTURADA', `El cambio ${v.numero} ya tiene factura: se corrige con una nota de crédito`)
  const h = await estado(db, v.id)
  let p
  if (e.pago_id != null) {
    p = h.cobros.find((x) => x.id === String(e.pago_id).toLowerCase())
    if (!p) return falla('NO_ENCONTRADA', 'Ese pago no es del cambio', 'pago_id')
  } else {
    if (!h.cobros.length) return falla('SIN_COBRO', `El cambio ${v.numero} no tiene un cobro en plata que corregir`)
    if (h.cobros.length > 1) return falla('PAGO_AMBIGUO', `El cambio ${v.numero} tiene ${h.cobros.length} cobros: decí cuál (pago_id)`, 'pago_id')
    p = h.cobros[0]
  }
  if (bonificacion > p.base + 0.004) return falla('BONIFICA_DE_MAS', `La bonificación (${bonificacion}) es más que la diferencia (${p.base})`, 'bonificacion')
  if (monto > pesos(p.base - bonificacion) + 0.004) return falla('COBRO_DE_MAS', `El cobro (${monto}) es más que la diferencia menos la bonificación (${pesos(p.base - bonificacion)})`, 'monto')
  const mismoMonto = Math.round(p.monto * 100) === Math.round(monto * 100)
  if (mismoMonto && Math.round(h.bonificacion * 100) === Math.round(bonificacion * 100)) return falla('SIN_CAMBIO', 'El cobro ya es ése')

  const [ult] = await q(db, 'select total_despues::float as t from venta_correccion where venta_id = $1 order by creada_en desc, id desc limit 1', [v.id])
  const totalAntes = pesos(ult?.t ?? v.total)
  const totalDespues = pesos(totalAntes - p.monto + monto)
  const cobrado = pesos(h.cobrado - p.monto + monto)
  const detalle = { pago_id: p.id, medio: p.medio, cuenta: p.cuenta, diferencia: p.base, bonificacion, monto_antes: p.monto, monto_despues: monto,
    antes: { bonificacion: h.bonificacion }, ...(encargada ? { encargada } : {}) }
  const [k] = await q(db, `insert into venta_correccion (empresa_id, marca, venta_id, motivo, total_antes, total_despues, cobrado, diferencia, prueba, usuario, tipo, ref, detalle)
    values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'cobro', $11, $12::jsonb) returning id::text, creada_en`,
  [v.empresa_id, v.marca, v.id, motivo, totalAntes, totalDespues, cobrado, pesos(totalDespues - cobrado), v.prueba, usuario, ref, JSON.stringify(detalle)])
  if (!mismoMonto) {
    const [pv] = await q(db, `select medio, cuenta_cobro_id::text, cuenta_real_id::text, comision::float, acredita_el::text from venta_pago_vigente where id = $1`, [p.id])
    const comision = pv.comision == null ? null : (p.monto > 0 ? pesos(pv.comision * monto / p.monto) : 0)
    await q(db, `insert into venta_pago_correccion (empresa_id, marca, venta_id, venta_pago_id, medio_antes, medio_despues,
        cuenta_cobro_antes, cuenta_cobro_despues, cuenta_real_antes, cuenta_real_despues, comision_antes, comision_despues,
        acredita_el_antes, acredita_el_despues, monto_antes, monto_despues, motivo, usuario, prueba)
      values ($1, $2, $3, $4, $5, $5, $6, $6, $7, $7, $8, $9, $10, $10, $11, $12, $13, $14, $15)`,
    [v.empresa_id, v.marca, v.id, p.id, pv.medio ?? p.medio, pv.cuenta_cobro_id, pv.cuenta_real_id ?? null, pv.comision ?? null, comision, pv.acredita_el ?? null,
      p.monto, monto, motivo, usuario, v.prueba])
  }
  return { ok: true, ya_existia: false, correccion: { id: k.id, venta_id: v.id, numero: Number(v.numero), ...detalle, motivo, usuario, creada_en: k.creada_en } }
}
