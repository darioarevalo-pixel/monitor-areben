/**
 * Los pagos de Mercado Pago que YA tomó alguien, para que ⛔ se ofrezcan dos veces (Bruno 14-dic-2026: «de cualquier marca»).
 * ⛔ Archivo `_`: NO es una ruta. Dos lecturas:
 *   - `pagosDeDiferencias`: los que tomó la diferencia de un «Cambiar producto» (motor sql/105) o un cambio con envío (sql/107), en las DOS bases. Los excluyen la Caja
 *     (`api/_caja.js`), el cron que ata (`api/_caja-atar.js`) y el cambio del ERP (`api/_erp.js`).
 *   - `pagosTomados`: TODOS —ventas de la Caja, «Varios pagos», cambios del ERP y diferencias—, con la venta que lo tiene.
 */
import { createClient } from '@supabase/supabase-js'
import { cfgDeMarca } from './_recepciones-base.js'
import { leerTodo } from '../lib/supabase/paginar.core.js'

const MARCAS = ['bdi', 'zattia']
const NOMBRE = { bdi: 'BDI', zattia: 'Zattia', stunned: 'Stunned' }
const QUE = ['cobro', 'pago_conectado']
/** La tabla todavía ⛔ está (antes de la migración). */
const falta = (e) => e && (e.code === '42P01' || e.code === 'PGRST205')

/** La base de una marca, o null si este servidor ⛔ la tiene configurada. */
function baseDe(marca, { sb, store, supabase = createClient } = {}) {
  if (sb && store === marca) return sb
  const cfg = cfgDeMarca(marca)
  return cfg.url && cfg.key ? supabase(cfg.url, cfg.key) : null
}

async function deUnaBase(sb, desde) {
  let q = sb.from('venta_diferencia').select('mp_pago_id, venta_id, marca').in('que', QUE).not('mp_pago_id', 'is', null)
  if (desde) q = q.gte('en', desde)
  // Los del cambio con envío: su venta es la original (la que la persona reconoce por el número).
  let c = sb.from('cambio_envio_pago').select('mp_pago_id, cambio_envio(venta_id, marca)').in('que', QUE).not('mp_pago_id', 'is', null)
  if (desde) c = c.gte('en', desde)
  const [r, k] = await Promise.all([q.limit(1000), c.limit(1000)])
  if (r.error && !falta(r.error)) throw new Error(r.error.message)
  if (k.error && !falta(k.error)) throw new Error(k.error.message)
  return [...(r.data || []), ...(k.data || []).map((x) => ({ mp_pago_id: x.mp_pago_id, venta_id: x.cambio_envio?.venta_id, marca: x.cambio_envio?.marca }))]
}

/**
 * Los ids que tomó una diferencia desde `desde` (ISO). Si la base de la OTRA marca ⛔ contesta, la Caja ⛔ se frena: se avisa en el log.
 * @param {{ sb?: any, store?: string, desde?: string, supabase?: Function }} x `sb` de `store`, si ya está abierta
 * @returns {Promise<string[]>}
 */
export async function pagosDeDiferencias({ sb, store, desde, supabase } = {}) {
  const ids = await Promise.all(MARCAS.map(async (m) => {
    try {
      const b = baseDe(m, { sb, store, supabase })
      return b ? (await deUnaBase(b, desde)).map((r) => String(r.mp_pago_id)) : []
    } catch (e) {
      if (m === store) throw e
      console.warn(`[pagos] diferencias de ${m}:`, e?.message ?? e)
      return []
    }
  }))
  return ids.flat()
}

/**
 * Todos los pagos tomados desde `desde`, en las dos marcas: id → «#32790» (o «BDI #34998»), null si ⛔ se sabe el número.
 * 🔴 Si una base ⛔ contesta, TIRA: antes que ofrecer un pago que ya es de otra venta, ⛔ se ofrece ninguno.
 * @returns {Promise<Map<string, string|null>>}
 */
export async function pagosTomados({ desde, marca, supabase }) {
  const tomados = new Map()
  const nombre = (m, n) => (n == null ? null : `${m === marca ? '' : `${NOMBRE[m] ?? m} `}#${n}`)
  const poner = (id, texto) => { if (id != null && (!tomados.has(String(id)) || texto)) tomados.set(String(id), texto ?? null) }
  await Promise.all(MARCAS.map(async (m) => {
    const sb = baseDe(m, { supabase })
    if (!sb) throw new Error(`Falta la base de ${m}`)
    const [uno, varios, cambios, dif] = await Promise.all([
      leerTodo(sb, 'caja_venta', (q) => q.select('id, mp_pago_id, erp_numero, gn_number').not('mp_pago_id', 'is', null).gte('creada_en', desde).order('id')),
      leerTodo(sb, 'caja_venta_mp', (q) => q.select('mp_pago_id, venta_id').gte('creado_en', desde).order('mp_pago_id')),
      leerTodo(sb, 'venta', (q) => q.select('id, numero, marca, mp:detalle->mp').eq('estado', 'confirmada').not('detalle->mp', 'is', null).gte('registrada_en', desde).order('id')),
      deUnaBase(sb, desde),
    ])
    for (const r of uno) poner(r.mp_pago_id, nombre(m, r.erp_numero ?? r.gn_number))
    const ventas = [...new Set(varios.map((r) => r.venta_id))]
    const deVarios = ventas.length ? await sb.from('caja_venta').select('id, erp_numero, gn_number').in('id', ventas.slice(0, 300)) : { data: [] }
    const numeroDe = new Map((deVarios.data || []).map((v) => [v.id, v.erp_numero ?? v.gn_number]))
    for (const r of varios) poner(r.mp_pago_id, nombre(m, numeroDe.get(r.venta_id)))
    for (const r of cambios) for (const id of [r.mp?.pago_id, ...(Array.isArray(r.mp?.pagos) ? r.mp.pagos : [])]) poner(id, nombre(r.marca, r.numero))
    const idsDif = [...new Set(dif.map((r) => r.venta_id))]
    const deDif = idsDif.length ? await sb.from('venta').select('id, numero').in('id', idsDif.slice(0, 300)) : { data: [] }
    const nDif = new Map((deDif.data || []).map((v) => [v.id, v.numero]))
    for (const r of dif) poner(r.mp_pago_id, nombre(r.marca, nDif.get(r.venta_id)))
  }))
  return tomados
}
