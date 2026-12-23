/**
 * Los pagos de Mercado Pago que YA tomó alguien, para que ⛔ se ofrezcan dos veces (Bruno 14-dic-2026: «de cualquier marca»).
 * ⛔ Archivo `_`: NO es una ruta. Dos lecturas:
 *   - `pagosDeDiferencias`: los que tomó algo que la Caja ⛔ ve: la diferencia de un «Cambiar producto» (motor sql/105), un cambio con envío
 *     (sql/107), una corrección a Transferencia (sql/134, Bruno 23-dic) o un cambio de la Caja (`venta.detalle.mp`), en las DOS bases. Los excluyen la Caja
 *     (`api/_caja.js`), el cron que ata (`api/_caja-atar.js`) y el cambio del ERP (`api/_erp.js`).
 *   - `pagosTomados`: TODOS —ventas de la Caja, «Varios pagos», cambios del ERP y diferencias—, con la venta que lo tiene.
 *
 * 🔑 La base de la OTRA marca se lee sólo si las dos cobran en la MISMA cuenta de Mercado Pago (Bruno 21-dic: «solo consulte si las
 * cuentas son las mismas, sino no»): con cuentas distintas ⛔ hay pago que se pueda tomar dos veces. Así, si la otra base se cae
 * (BDI, 21-dic 16:25), Transferencia sigue. Para comparar se toman TODAS las cuentas que cada base usó alguna vez (`mp_cuenta_uso`).
 * Si las cuentas de la otra ⛔ se pueden leer en `TOPE_MS`, se sigue sin ella (Bruno 21-dic, opción A).
 */
import { createClient } from '@supabase/supabase-js'
import { cfgDeMarca } from './_recepciones-base.js'
import { leerTodo } from '../lib/supabase/paginar.core.js'
import { baseDeLinea } from '../lib/lineas.core.js'

const MARCAS = ['bdi', 'zattia']
const NOMBRE = { bdi: 'BDI', zattia: 'Zattia', stunned: 'Stunned' }
const QUE = ['cobro', 'pago_conectado']
/** La tabla todavía ⛔ está (antes de la migración). */
const falta = (e) => e && (e.code === '42P01' || e.code === 'PGRST205')

/** Cuánto se espera a la base de la OTRA marca (la propia, sin tope: sin ella ⛔ hay cobro). */
export const TOPE_MS = 3000

/** `p`, o un error si tarda más de `ms`: una base lenta ⛔ cuelga la Caja. */
function conTope(p, ms, que) {
  let t
  return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => rej(new Error(`${que}: sin respuesta en ${ms} ms`)), ms) })]).finally(() => clearTimeout(t))
}

/** Todas las cuentas de MP que usó alguna vez la base (de cualquier store de esa base). */
async function cuentasUsadas(sb) {
  const r = await sb.from('mp_cuenta_uso').select('cuenta_id')
  if (r.error && !falta(r.error)) throw new Error(r.error.message)
  return new Set((r.data || []).map((x) => String(x.cuenta_id)))
}

/**
 * ¿Hay que leer la base `otra`? Sí sólo si comparte alguna cuenta con la propia. Si las cuentas de la otra ⛔ contestan, ⛔ (opción A).
 * @returns {Promise<boolean>}
 */
async function compartenCuenta(propia, otra, m, tope) {
  const mias = await cuentasUsadas(propia)
  if (!mias.size) return false
  try {
    const suyas = await conTope(cuentasUsadas(otra), tope, `cuentas de ${m}`)
    return [...suyas].some((c) => mias.has(c))
  } catch (e) {
    console.warn(`[pagos] ${e?.message ?? e}: se sigue sin ${m}`)
    return false
  }
}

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
  // Los de una corrección a Transferencia (sql/134): la vista trae sólo los que valen HOY.
  let m = sb.from('venta_pago_mp').select('mp_pago_id, venta_id, marca').not('mp_pago_id', 'is', null)
  if (desde) m = m.gte('en', desde)
  const [r, k, x] = await Promise.all([q.limit(1000), c.limit(1000), m.limit(1000)])
  if (r.error && !falta(r.error)) throw new Error(r.error.message)
  if (k.error && !falta(k.error)) throw new Error(k.error.message)
  if (x.error && !falta(x.error)) throw new Error(x.error.message)
  return [...(r.data || []), ...(k.data || []).map((x) => ({ mp_pago_id: x.mp_pago_id, venta_id: x.cambio_envio?.venta_id, marca: x.cambio_envio?.marca })), ...(x.data || [])]
}

/** Los que tomó un cambio de la Caja al cobrarse: el pago atado (`pago_id`) y los de «Varios pagos» (`pagos`), con su número. */
async function deCambios(sb, desde) {
  const filas = await leerTodo(sb, 'venta', (q) => { const c = q.select('id, numero, marca, mp:detalle->mp').eq('estado', 'confirmada').not('detalle->mp', 'is', null); return (desde ? c.gte('registrada_en', desde) : c).order('id') })
  return filas.flatMap((r) => [r.mp?.pago_id, ...(Array.isArray(r.mp?.pagos) ? r.mp.pagos : [])].filter((id) => id != null).map((id) => ({ mp_pago_id: String(id), numero: r.numero, marca: r.marca })))
}
/** Todo lo que toma un pago sin pasar por `caja_venta`. */
const fueraDeLaCaja = async (sb, desde) => (await Promise.all([deUnaBase(sb, desde), deCambios(sb, desde)])).flat()

/**
 * Los ids que tomó una diferencia desde `desde` (ISO). Si la base de la OTRA marca ⛔ contesta, la Caja ⛔ se frena: se avisa en el log.
 * @param {{ sb?: any, store?: string, desde?: string, supabase?: Function, tope?: number }} x `sb` de `store`, si ya está abierta
 * @returns {Promise<string[]>}
 */
export async function pagosDeDiferencias({ sb, store, desde, supabase, tope = TOPE_MS } = {}) {
  const propia = baseDeLinea(store)
  const ids = await Promise.all(MARCAS.map(async (m) => {
    try {
      const b = baseDe(m, { sb, store: propia, supabase })
      if (!b) return []
      if (m !== propia) {
        const mia = baseDe(propia, { sb, store: propia, supabase })
        if (!mia || !(await compartenCuenta(mia, b, m, tope))) return []
        return (await conTope(fueraDeLaCaja(b, desde), tope, `diferencias de ${m}`)).map((r) => String(r.mp_pago_id))
      }
      return (await fueraDeLaCaja(b, desde)).map((r) => String(r.mp_pago_id))
    } catch (e) {
      if (m === propia) throw e
      console.warn(`[pagos] diferencias de ${m}:`, e?.message ?? e)
      return []
    }
  }))
  return ids.flat()
}

/**
 * Todos los pagos tomados desde `desde`, en las dos marcas: id → «#32790» (o «BDI #34998»), null si ⛔ se sabe el número.
 * La otra marca entra sólo si comparte cuenta (arriba). 🔴 Si una base que SÍ hay que leer ⛔ contesta, TIRA: antes que ofrecer un
 * pago que ya es de otra venta, ⛔ se ofrece ninguno.
 * @returns {Promise<Map<string, string|null>>}
 */
export async function pagosTomados({ desde, marca, supabase, tope = TOPE_MS }) {
  const propia = baseDeLinea(marca)
  const mia = baseDe(propia, { supabase })
  if (!mia) throw new Error(`Falta la base de ${propia}`)
  const tomados = new Map()
  const nombre = (m, n) => (n == null ? null : `${m === marca ? '' : `${NOMBRE[m] ?? m} `}#${n}`)
  const poner = (id, texto) => { if (id != null && (!tomados.has(String(id)) || texto)) tomados.set(String(id), texto ?? null) }
  await Promise.all(MARCAS.map(async (m) => {
    const sb = m === propia ? mia : baseDe(m, { supabase })
    if (!sb) { if (m === propia) throw new Error(`Falta la base de ${m}`); return }
    if (m !== propia && !(await compartenCuenta(mia, sb, m, tope))) return
    const leer = (p) => (m === propia ? p : conTope(p, tope, `pagos tomados de ${m}`))
    const [uno, varios, cambios, dif] = await leer(Promise.all([
      leerTodo(sb, 'caja_venta', (q) => q.select('id, mp_pago_id, erp_numero, gn_number').not('mp_pago_id', 'is', null).gte('creada_en', desde).order('id')),
      leerTodo(sb, 'caja_venta_mp', (q) => q.select('mp_pago_id, venta_id').gte('creado_en', desde).order('mp_pago_id')),
      deCambios(sb, desde),
      deUnaBase(sb, desde),
    ]))
    for (const r of uno) poner(r.mp_pago_id, nombre(m, r.erp_numero ?? r.gn_number))
    const ventas = [...new Set(varios.map((r) => r.venta_id))]
    const deVarios = ventas.length ? await leer(sb.from('caja_venta').select('id, erp_numero, gn_number').in('id', ventas.slice(0, 300))) : { data: [] }
    const numeroDe = new Map((deVarios.data || []).map((v) => [v.id, v.erp_numero ?? v.gn_number]))
    for (const r of varios) poner(r.mp_pago_id, nombre(m, numeroDe.get(r.venta_id)))
    for (const r of cambios) poner(r.mp_pago_id, nombre(r.marca, r.numero))
    const idsDif = [...new Set(dif.map((r) => r.venta_id))]
    const deDif = idsDif.length ? await leer(sb.from('venta').select('id, numero').in('id', idsDif.slice(0, 300))) : { data: [] }
    const nDif = new Map((deDif.data || []).map((v) => [v.id, v.numero]))
    for (const r of dif) poner(r.mp_pago_id, nombre(r.marca, nDif.get(r.venta_id)))
  }))
  return tomados
}
