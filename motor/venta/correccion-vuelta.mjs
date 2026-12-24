/**
 * Lo que se SACÓ de una venta y todavía no volvió (sql/130): el producto cancelado de un carrito de Mercado Libre que ya había salido o
 * estaba empaquetado. Es `resolverVuelta` para una corrección: lo escaneado entra al libro en la ubicación elegida; lo que no,
 * «No volvió» (ajuste `no_volvio` al costo de la venta, sin movimiento), con el motivo. Una vez sola.
 */
import { guardarAjuste } from '../stock/ajuste.mjs'
import { movimientoDe } from './armar.mjs'
import { insertarMovimientos } from './registrar.mjs'

const q = async (db, sql, p = []) => (await db.query(sql, p)).rows
const falla = (codigo, mensaje, campo) => ({ ok: false, error: campo ? { codigo, mensaje, campo } : { codigo, mensaje } })
const UUID = /^[0-9a-f-]{36}$/i

/** ¿La base tiene la sql/130? (el código puede llegar antes que la migración). */
export const hayCorreccionVuelta = async (db) => (await q(db, `select to_regclass('venta_correccion_vuelta') is not null as hay`))[0].hay === true

/**
 * @param {import('pg').ClientBase} db  sin transacción abierta
 * @param {{ correccion_id: string, usuario: string, deposito?: string, recibidas?: Record<string, number>, motivo?: string }} e
 *   `recibidas`: unidades por línea SACADA (el id de la línea negativa).
 */
export async function resolverCorreccionVuelta(db, e) {
  const usuario = typeof e?.usuario === 'string' ? e.usuario.trim() : ''
  if (!usuario) return falla('ENTRADA_INVALIDA', 'Falta quién lo recibió', 'usuario')
  if (!UUID.test(String(e?.correccion_id ?? '')) || !(await hayCorreccionVuelta(db))) return falla('NO_ENCONTRADA', 'No está ese producto', 'correccion_id')
  const recibidas = e?.recibidas && typeof e.recibidas === 'object' ? e.recibidas : {}
  await db.query('begin')
  try {
    const r = await dentro(db, { ...e, usuario, recibidas })
    await db.query(r.ok ? 'commit' : 'rollback')
    return r
  } catch (x) {
    await db.query('rollback').catch(() => {})
    throw x
  }
}

async function dentro(db, e) {
  const [w] = await q(db, 'select * from venta_correccion_vuelta where correccion_id = $1 for update', [e.correccion_id])
  if (!w) return falla('NO_ENCONTRADA', 'No está ese producto', 'correccion_id')
  const [v] = await q(db, 'select * from venta where id = $1', [w.venta_id])
  const numero = Number(v.numero)
  if (w.resuelta_en) return falla('YA_VOLVIO', `Lo que se sacó de la venta ${numero} ya se resolvió`)
  const lineas = (await q(db, `select l.* from venta_linea l join venta_correccion_renglon r on r.venta_linea_id = l.id
    where r.correccion_id = $1 and l.cantidad < 0 order by l.n`, [w.correccion_id]))
    .map((l) => ({ ...l, product_id: Number(l.product_id), size_id: Number(l.size_id), sacadas: -Number(l.cantidad) }))
  for (const [id, n] of Object.entries(e.recibidas)) {
    const l = lineas.find((x) => x.id === id)
    if (!l) return falla('ENTRADA_INVALIDA', 'Un producto que no es de esta venta', 'recibidas')
    if (!Number.isInteger(Number(n)) || Number(n) < 0 || Number(n) > l.sacadas) return falla('ENTRADA_INVALIDA', `${l.sku || l.id}: se reciben de 0 a ${l.sacadas}`, 'recibidas')
  }
  const con = lineas.map((l) => ({ l, vuelve: Number(e.recibidas[l.id] ?? 0) }))
  const vuelven = con.filter((x) => x.vuelve > 0)
  const faltan = con.map((x) => ({ l: x.l, n: x.l.sacadas - x.vuelve })).filter((x) => x.n > 0)
  const motivo = typeof e.motivo === 'string' ? e.motivo.trim() : ''
  if (faltan.length && motivo.length < 3) return falla('ENTRADA_INVALIDA', 'Falta por qué no volvió', 'motivo')
  const deposito = String(e.deposito || v.deposito)
  if (vuelven.length) {
    const [d] = await q(db, `select d.vende and coalesce((to_jsonb(d) ->> 'activo')::boolean, true) as activo from deposito d where id = $1 and marca = $2`, [deposito, v.marca])
    if (!d?.activo) return falla('ENTRADA_INVALIDA', `Ubicación desconocida para ${v.marca}: ${deposito}`, 'deposito')
  }
  const en = new Date().toISOString()
  let ajuste = null
  if (faltan.length) {
    const porVariante = new Map()
    for (const { l, n } of faltan) {
      const k = `${l.product_id}:${l.size_id}`
      const p = porVariante.get(k)
      if (p) p.cantidad -= n
      else porVariante.set(k, { product_id: l.product_id, size_id: l.size_id, sku: l.sku, barcode: l.barcode, cantidad: -n })
    }
    const costos = new Map(faltan.filter((x) => x.l.costo_unitario != null).map(({ l }) => [l.product_id, { costo: Number(l.costo_unitario), fuente: l.costo_fuente || 'costo' }]))
    const r = await guardarAjuste(db, { linea: v.marca, deposito: v.deposito, motivo: 'no_volvio', fuente: 'vuelta', sin_movimiento: true, usuario: e.usuario,
      detalle: `Venta ${numero}: ${motivo}`, ref: `no-volvio:${w.correccion_id}`, renglones: [...porVariante.values()] }, { instantaneo: true, costos })
    if (!r.ok) return r
    ajuste = { id: r.ajuste.id, numero: Number(r.ajuste.numero) }
  }
  const movimientos = await insertarMovimientos(db, vuelven.map(({ l, vuelve }) => ({ ...movimientoDe({ ...v, deposito }, l, 'venta'), cantidad: vuelve,
    ocurrido_en: en, detalle: { venta_numero: numero, correccion: w.correccion_id, vuelta: w.vuelta } })))
  await q(db, 'update venta_correccion_vuelta set resuelta_en = $2, usuario = $3, deposito = $4, detalle = $5::jsonb where correccion_id = $1',
    [w.correccion_id, en, e.usuario, vuelven.length ? deposito : null, JSON.stringify({
      recibidas: vuelven.map((x) => ({ linea_id: x.l.id, cantidad: x.vuelve })), no_volvio: faltan.map((x) => ({ linea_id: x.l.id, cantidad: x.n })), motivo: motivo || null, ajuste })])
  return { ok: true, venta: { id: v.id, numero }, vuelta: w.vuelta, movimientos: movimientos.length,
    recibidas: vuelven.reduce((s, x) => s + x.vuelve, 0), no_volvieron: faltan.reduce((s, x) => s + x.n, 0), ajuste }
}
