/**
 * CORREGIR EL COBRO DE UN CAMBIO DE LA CAJA YA HECHO (motor sql/128 `lib/venta/cobro-cambio.mjs`; Bruno 21-dic-2026, la 33381 de Zattia:
 * diferencia $5.000 registrada como $4.300 en Efectivo que ⛔ se cobraron). Desde «Editar» del cambio: se bonifica la diferencia (toda o
 * una parte) y el cobro queda en lo que corresponde a lo que falta.
 *
 * 🔑 El cobro nuevo lo calcula ACÁ el MISMO núcleo de la Caja (`cobroDelCambio`, el del cambio en `erp › Caja`) con las reglas de HOY:
 * el descuento de la forma de pago y el redondeo ⛔ los manda el navegador. El motor controla que cierre y escribe la corrección.
 * Quién: el Local con el PIN de la encargada; Administración sin PIN (Bruno 21-dic: «Las dos»). La caja que lo cobró, cerrada o
 * abierta, lee `venta_pago_vigente` ⇒ se recalcula sola (Bruno: «Se recalcula»).
 *
 *   POST { accion: 'corregir-cobro-cambio', marca, ventaId, ref, bonificacion, motivo, encargada?: { persona, pin } }
 */
import { createClient } from '@supabase/supabase-js'
import { cfgDeMarca } from './_recepciones-base.js'
import { reglasDeHoy, reglasGuardadas } from './_caja-reglas.js'
import { autorizarConPin } from './_erp-pin.js'
import { marcaDeCaja } from '../lib/caja/marcas.core.js'
import { cobroDelCambio, textoDelMotor } from '../lib/erp/venta.core.js'
import { codigoArqueo } from '../lib/caja/arqueo.core.js'

const MARCAS = ['bdi', 'zattia']
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const pesos = (n) => Math.round(Number(n) * 100) / 100

/** 🔴 Ruta LITERAL: con la ruta en una variable, Vercel ⛔ mete el archivo en la función. Sin la copia del motor, null. */
async function motorCobro() {
  try { return await import('../motor/venta/cobro-cambio.mjs') } catch { return null }
}

/** Las reglas con las que la Caja cobra HOY (las mismas del cambio de `erp › Caja`). */
export async function reglasDeLaCaja(marca, deps) {
  if (deps.reglas) return deps.reglas
  const { url, key } = cfgDeMarca(marca)
  const sb = createClient(url, key)
  return reglasDeHoy(sb, marca, await reglasGuardadas(sb, marca, marcaDeCaja(marca)))
}

/**
 * El cobro de la diferencia que queda, con la cuenta del cobro del cambio y lo que se llevó (`nuevas`, para repartir la diferencia
 * como la Caja). 🔑 La pantalla hace la MISMA cuenta (`montoDelCambio`) con lo que le manda `cobroCambioParaLaFicha`.
 */
export function cobroNuevo({ diferencia, bonificacion, cuentaGn, reglas, nuevas }) {
  const resto = pesos(diferencia - bonificacion)
  if (!(resto > 0)) return 0
  const c = cobroDelCambio({ diferencia: resto, pagos: [{ cuenta: cuentaGn }], reglas, nuevas })
  return pesos(c.total)
}

/** El cobro del cambio (motor) con la cuenta de GN de cada cobro y lo que se llevó. null si ⛔ es un cambio de la Caja. */
async function leerCobro(db, m, id) {
  const h = await m.cobroDeCambio(db, { venta_id: id })
  if (!h) return null
  const ids = h.cobros.map((p) => p.cuenta_cobro_id)
  const cuentas = ids.length ? (await db.query('select id::text, gn_cuenta_id from cuenta_cobro where id = any($1::uuid[])', [ids])).rows : []
  const gn = new Map(cuentas.map((c) => [c.id, Number(c.gn_cuenta_id)]))
  const nuevas = (await db.query('select product_id, importe::float from venta_linea where venta_id = $1 and importe > 0', [id])).rows
    .map((l) => ({ product_id: Number(l.product_id), importe: l.importe }))
  const [v] = (await db.query('select ocurrida_en from venta where id = $1', [id])).rows
  return { ...h, cobros: h.cobros.map((p) => ({ ...p, cuentaGn: gn.get(p.cuenta_cobro_id) ?? null })), nuevas, ocurrida_en: v?.ocurrida_en ?? null }
}

/**
 * @param {{ marca: string, body: any, usuario: string|null, sinPin: boolean }} x `sinPin`: quien corrige es de Administración
 *   (`corregir-monto`); si no, hace falta el PIN de la encargada.
 * @param {{ conMotor: Function, reglas?: any, motor?: any, autorizar?: Function }} deps
 */
export async function corregirCobroCambioErp({ marca, body, usuario, sinPin }, deps) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Marca inválida' }
  if (!UUID.test(String(body?.ventaId || ''))) return { status: 400, error: 'Venta inválida' }
  const ref = String(body?.ref ?? '').trim()
  if (!ref) return { status: 400, error: 'Falta la referencia.' }
  const motivo = String(body?.motivo ?? '').trim()
  if (!motivo) return { status: 400, error: 'Falta el motivo.' }
  const bonificacion = pesos(body?.bonificacion ?? 0)
  if (!(Number.isFinite(bonificacion) && bonificacion >= 0)) return { status: 400, error: 'Esa bonificación no va.' }
  const m = deps.motor || await motorCobro()
  if (typeof m?.corregirCobroCambio !== 'function') return { status: 409, error: 'Todavía no disponible.' }
  let encargada = null
  if (!sinPin) {
    if (!body?.encargada?.persona || !body?.encargada?.pin) return { status: 400, error: 'Falta el PIN de la encargada.' }
    const a = await (deps.autorizar ?? autorizarConPin)({ marca, persona: body.encargada.persona, pin: body.encargada.pin }, deps)
    if (a.status) return a
    encargada = a.autoriza.usuario
  }
  let reglas
  try {
    reglas = await reglasDeLaCaja(marca, deps)
  } catch (e) {
    return { status: 409, error: `No se pudieron leer las reglas de la Caja: ${e.message}` }
  }
  return deps.conMotor(marca, 'Corregir el cobro del cambio', async (db) => {
    const h = await leerCobro(db, m, body.ventaId)
    if (!h) return { status: 409, error: 'No es un cambio de la Caja.' }
    if (h.cobros.length !== 1) return { status: 409, error: h.cobros.length ? 'El cambio tiene más de un cobro: todavía no se corrige desde acá.' : 'El cambio no tiene un cobro que corregir.' }
    const p = h.cobros[0]
    // Cambiar la FORMA de pago todavía ⛔ (el motor corrige el monto, ⛔ el medio): la pantalla ⛔ lo ofrece.
    if (body.medio != null && body.medio !== p.medio) return { status: 409, error: 'Cambiar la forma de pago del cambio todavía no está.' }
    if (bonificacion > p.base + 0.004) return { status: 400, error: 'La bonificación es más que la diferencia.' }
    let monto
    try {
      monto = cobroNuevo({ diferencia: p.base, bonificacion, cuentaGn: p.cuentaGn, reglas, nuevas: h.nuevas })
    } catch (e) {
      return { status: 400, error: e.message }
    }
    const r = await m.corregirCobroCambio(db, { venta_id: body.ventaId, ref, bonificacion, monto, pago_id: p.id, motivo, usuario: usuario || 'monitor', encargada })
    if (!r.ok) {
      if (r.error.codigo === 'SIN_MIGRACION') return { status: 409, error: 'Todavía no disponible.' }
      return { status: r.error.codigo === 'NO_ENCONTRADA' ? 404 : r.error.codigo === 'ENTRADA_INVALIDA' ? 400 : 409, error: textoDelMotor(r.error) }
    }
    return { ok: true, monto, correccion: r.correccion }
  })
}

/**
 * Para «Editar» y «Cobros» de la ficha: la diferencia, lo bonificado, el cobro y la CAJA donde entró (`Z-0129`, abierta o cerrada).
 * null si ⛔ es un cambio de la Caja, si falta el motor o si falla (la ficha ⛔ se rompe por esto).
 */
export async function cobroCambioParaLaFicha({ marca, id }, deps) {
  try {
    const m = deps.motor || await motorCobro()
    if (typeof m?.cobroDeCambio !== 'function') return null
    const [h, reglas] = await Promise.all([deps.conMotor(marca, 'El cobro del cambio', (db) => leerCobro(db, m, id)), reglasDeLaCaja(marca, deps)])
    if (!h || h.status) return null
    return {
      diferencia: h.diferencia, bonificacion: h.bonificacion, cobrado: h.cobrado, nuevas: h.nuevas, reglas,
      pagos: h.cobros.map((p) => ({ id: p.id, medio: p.medio, cuenta: p.cuenta, monto: p.monto, cuentaGn: p.cuentaGn })),
      caja: await cajaDelCambio(marca, h.ocurrida_en, deps),
    }
  } catch (e) {
    console.error('[erp] cobro del cambio', e?.message ?? e)
    return null
  }
}

/**
 * La caja (turno) donde se cobró el cambio: la del LOCAL abierta a la hora del cambio, como la cuenta el cierre (`cobrosERPDelTurno`
 * de `api/_caja.js`: los cambios de la Caja ⛔ tienen `caja_venta`). null si ⛔ se encuentra.
 */
async function cajaDelCambio(marca, ocurrida, deps) {
  try {
    if (!ocurrida) return null
    const store = marca
    const en = new Date(ocurrida).toISOString()
    const sb = deps.sb || (() => { const { url, key } = cfgDeMarca(marca); return createClient(url, key) })()
    const t = await sb.from('caja_turno').select('numero, cerrado_en, deposito').eq('store', store).lte('abierto_en', en)
      .or(`cerrado_en.is.null,cerrado_en.gt.${en}`).order('abierto_en', { ascending: false }).limit(5)
    const turno = t.error ? null : (t.data || []).find((x) => x.deposito !== 'evento')
    if (!turno) return null
    return { codigo: codigoArqueo(store, turno.numero), abierta: turno.cerrado_en == null }
  } catch {
    return null
  }
}
