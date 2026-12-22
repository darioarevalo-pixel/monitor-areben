/**
 * Las ventas de Mercado Libre PAGAS que ⛔ entraron al ERP, con el porqué (Darío 21-dic, punto 4). `planVentasML` las saltea
 * (`sin_variante`, `total_distinto`, …) y eso quedaba sólo en el log de la corrida: el stock ⛔ baja y la unidad se vende dos veces.
 * La que todavía ⛔ se registró porque la corrida ⛔ pasó ⛔ está acá: el plan la registraría. Lo lee el monitor (Alertas); sólo lectura.
 */
import { cargarIndice } from '../cargar.mjs'
import { comoMotor } from '../tn/armado.mjs'
import { varianteDeLineaTN } from '../tn/cruce.mjs'
import { leerCortes } from '../llave-corte.mjs'
import { planDeML } from './aplicar.mjs'
import { cargarPacksMovidos } from './guardar.mjs'
import { claveGN } from './orden.mjs'

/** Puro. `falta` = el producto cuyo código ⛔ existe en el ERP. */
export function detalleSinEntrar({ ordenes, saltadas, variante }) {
  const porClave = new Map()
  for (const o of ordenes) porClave.set(claveGN(o), [...(porClave.get(claveGN(o)) ?? []), o])
  return Object.entries(saltadas).flatMap(([motivo, claves]) => claves.map((clave) => {
    const vivas = (porClave.get(clave) ?? []).filter((o) => o.status !== 'cancelled' && o.status !== 'invalid')
    const fecha = vivas.map((o) => o.cerrada_en || o.creada_en).filter(Boolean).map((d) => new Date(d).toISOString()).sort().at(-1) ?? null
    return {
      clave, motivo, fecha, total: Math.round(100 * vivas.reduce((s, o) => s + Number(o.total), 0)) / 100,
      productos: vivas.flatMap((o) => (o.lineas ?? []).map((l) => ({ sku: l.seller_sku ?? null, titulo: l.titulo ?? null, cantidad: Number(l.cantidad), falta: !variante({ sku: l.seller_sku, barcode: null }) }))),
    }
  }))
}

/**
 * @param db  el `{ q }` del motor o un cliente pg (base de BDI)
 * @returns {Promise<Array<{ clave: string, motivo: string, fecha: string | null, total: number, productos: Array<{ sku: string | null, titulo: string | null, cantidad: number, falta: boolean }> }>>}
 */
export async function ventasMLSinEntrar(db) {
  db = comoMotor(db)
  const [t] = await db.q(`select to_regclass('ml_orden') is not null and to_regclass('erp_corte') is not null as hay`)
  if (!t?.hay) return []
  const corte = (await leerCortes(db)).bdi
  if (!corte) return []
  // Barato primero: casi siempre ⛔ hay ninguna, y el índice de variantes ⛔ se carga.
  const candidatas = await db.q(`select coalesce(o.pack_id, o.orden_id)::text as clave, min(o.actualizada_en) as desde from ml_orden o
    where coalesce(o.cerrada_en, o.creada_en) > $1 and o.status in ('paid', 'partially_refunded')
      and not exists (select 1 from venta v where v.origen = 'ml' and v.origen_ref = 'ml:' || coalesce(o.pack_id, o.orden_id)::text)
    group by 1`, [corte])
  if (!candidatas.length) return []
  const claves = new Set(candidatas.map((c) => c.clave))
  const desde = new Date(Math.min(...candidatas.map((c) => new Date(c.desde).getTime()))).toISOString()
  const ordenes = (await cargarPacksMovidos(db, desde)).filter((o) => claves.has(claveGN(o)))
  const { saltadas } = await planDeML(db, ordenes)
  if (!Object.keys(saltadas).length) return []
  const titulos = new Map((await db.q('select orden_id::text, n, titulo from ml_orden_linea where orden_id = any($1::bigint[])', [ordenes.map((o) => o.orden_id)])).map((l) => [`${l.orden_id}:${l.n}`, l.titulo]))
  for (const o of ordenes) o.lineas = o.lineas.map((l) => ({ ...l, titulo: titulos.get(`${o.orden_id}:${l.n}`) ?? null }))
  return detalleSinEntrar({ ordenes, saltadas, variante: varianteDeLineaTN(await cargarIndice(db)) })
}
