/**
 * CORREGIR LOS DESCUENTOS DE UNA VENTA DE LA CAJA YA HECHA (motor sql/129 `lib/venta/descuento.mjs`; Bruno 21-dic-2026, etapa 3 de «Editar
 * una venta»: «el descuento puede tener la venta completa o el producto… fijate las opciones que tiene el pos de la caja, pq eso tiene que
 * tener todo poderse editar»; «las promos podrian activarse o desactivarse… como opcional»).
 *
 * 🔑 La cuenta la hace ACÁ `lib/erp/descuento-venta.core.js` (la MISMA que dibuja la pantalla) con lo que guardó la Caja al cobrar
 * (`caja_venta`: los renglones con sus promos, los pagos con su % y la rebaja a la venta) y lo que ya se corrigió (el motor). El % de la
 * forma de pago es el que se aplicó al cobrar, ⛔ el de las reglas de hoy; de las reglas sale sólo el redondeo. El navegador manda lo que
 * se ELIGE, ⛔ montos. El motor controla que cierre y guarda la corrección; los pagos ⛔ se tocan: la diferencia queda en «Cobros».
 * Quién: el permiso de corregir el precio (Administración).
 *
 *   POST { accion: 'corregir-descuento', marca, ventaId, ref, motivo, forma, venta, lineas: [{ n, descuento }], promosApagadas }
 */
import { createClient } from '@supabase/supabase-js'
import { cfgDeMarca } from './_recepciones-base.js'
import { reglasDeLaCaja } from './_erp-cobro-cambio.js'
import { cuentaDeDescuentos, descuentoAMano, estadoDeDescuentos, paraElMotor } from '../lib/erp/descuento-venta.core.js'
import { textoDelMotor } from '../lib/erp/venta.core.js'

const MARCAS = ['bdi', 'zattia']
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** 🔴 Ruta LITERAL: con la ruta en una variable, Vercel ⛔ mete el archivo en la función. Sin la copia del motor, null. */
async function motorDescuento() {
  try { return await import('../motor/venta/descuento.mjs') } catch { return null }
}

/** La fila de la Caja de la venta (`caja_venta.id` = `venta.origen_ref`). null si ⛔ está. */
async function cajaDeVenta(marca, ref, deps) {
  if (deps.caja !== undefined) return deps.caja
  const sb = deps.sb || (() => { const { url, key } = cfgDeMarca(marca); return createClient(url, key) })()
  const { data, error } = await sb.from('caja_venta').select('renglones, pagos, a_mano').eq('id', ref).maybeSingle()
  if (error) throw new Error(`caja_venta: ${error.message}`)
  return data ?? null
}

/** Cómo están hoy los descuentos de la venta: `{ estado }` o `{ motivo }` (por qué ⛔ se corrigen), o `{ status, error }`. */
async function leerEstado(db, m, ventaId, { marca, reglas, deps }) {
  const [v] = (await db.query('select id::text, tipo, origen, origen_ref, estado from venta where id = $1', [ventaId])).rows
  if (!v) return { status: 404, error: 'La venta no existe.' }
  const caja = v.origen === 'caja' && v.tipo === 'venta' ? await cajaDeVenta(marca, v.origen_ref, deps) : null
  const lineas = caja ? await m.productosVigentes(db, ventaId) : []
  const [u] = caja ? (await db.query(`select to_jsonb(k)->'detalle'->'estado' as estado from venta_correccion k
    where k.venta_id = $1 and coalesce(to_jsonb(k)->>'tipo', 'precio') = 'descuento' order by k.creada_en desc, k.id desc limit 1`, [ventaId])).rows : []
  return estadoDeDescuentos({ venta: v, lineas, caja, ultimo: u?.estado ?? null, paso: Number(reglas?.redondeo) })
}

/** Lo que se elige, como lo entiende la cuenta (`cuentaDeDescuentos`). Lanza con un texto si algo ⛔ va. */
export function cambiosDelPedido(body) {
  const lineas = Array.isArray(body?.lineas) ? body.lineas : []
  if (lineas.length > 200) throw new Error('Demasiados productos.')
  const manos = {}
  for (const l of lineas) {
    if (!Number.isInteger(l?.n)) throw new Error('Falta cuál producto.')
    if (l.descuento != null && !descuentoAMano(l.descuento)) throw new Error('Ese descuento no va.')
    manos[String(l.n)] = l.descuento == null ? null : descuentoAMano(l.descuento)
  }
  if (body?.venta != null && !descuentoAMano(body.venta)) throw new Error('El descuento a la venta no va.')
  const promosApagadas = Array.isArray(body?.promosApagadas) ? body.promosApagadas.map(String).slice(0, 50) : undefined
  return {
    manos,
    ...(typeof body?.forma === 'boolean' ? { forma: body.forma } : {}),
    ...(body && 'venta' in body ? { venta: body.venta == null ? null : descuentoAMano(body.venta) } : {}),
    ...(promosApagadas ? { promosApagadas } : {}),
  }
}

/**
 * @param {{ marca: string, body: any, usuario: string|null }} x
 * @param {{ conMotor: Function, reglas?: any, motor?: any, caja?: any, sb?: any }} deps
 */
export async function corregirDescuentoErp({ marca, body, usuario }, deps) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Marca inválida' }
  if (!UUID.test(String(body?.ventaId || ''))) return { status: 400, error: 'Venta inválida' }
  const ref = String(body?.ref ?? '').trim()
  if (ref.length < 8 || ref.length > 120) return { status: 400, error: 'Falta el identificador del guardado.' }
  const motivo = String(body?.motivo ?? '').trim()
  if (!motivo) return { status: 400, error: 'Escribí el motivo.' }
  let cambios
  try {
    cambios = cambiosDelPedido(body)
  } catch (e) {
    return { status: 400, error: e.message }
  }
  const m = deps.motor || await motorDescuento()
  if (typeof m?.corregirDescuento !== 'function') return { status: 409, error: 'Todavía no disponible.' }
  let reglas
  try {
    reglas = deps.reglas ?? await reglasDeLaCaja(marca, deps)
  } catch (e) {
    return { status: 409, error: `No se pudieron leer las reglas de la Caja: ${e.message}` }
  }
  return deps.conMotor(marca, 'Corregir el descuento', async (db) => {
    const h = await leerEstado(db, m, body.ventaId, { marca, reglas, deps })
    if (h.status) return h
    if (h.motivo) return { status: 409, error: h.motivo }
    const cuenta = cuentaDeDescuentos(h.estado, cambios)
    if (cuenta.total < 0) return { status: 400, error: 'El total no puede quedar en negativo.' }
    const r = await m.corregirDescuento(db, { venta_id: body.ventaId, ref, motivo, usuario: usuario || 'monitor', ...paraElMotor(h.estado, cuenta) })
    if (!r.ok) {
      if (r.error.codigo === 'SIN_MIGRACION') return { status: 409, error: 'Todavía no disponible.' }
      return { status: r.error.codigo === 'NO_ENCONTRADA' ? 404 : r.error.codigo === 'ENTRADA_INVALIDA' ? 400 : 409, error: textoDelMotor(r.error) }
    }
    return { ok: true, total: cuenta.total, correccion: r.correccion }
  })
}

/**
 * Para «Editar» de la ficha: cómo están los descuentos (`estado`, la pantalla hace la MISMA cuenta) o por qué ⛔ se corrigen (`motivo`).
 * null si falta el motor o si falla (la ficha ⛔ se rompe por esto).
 */
export async function descuentosParaLaFicha({ marca, id }, deps) {
  try {
    const m = deps.motor || await motorDescuento()
    if (typeof m?.productosVigentes !== 'function') return null
    const reglas = deps.reglas ?? await reglasDeLaCaja(marca, deps)
    const h = await deps.conMotor(marca, 'Los descuentos de la venta', (db) => leerEstado(db, m, id, { marca, reglas, deps }))
    if (!h || h.status) return null
    return h.estado ? { estado: h.estado } : { motivo: h.motivo }
  } catch (e) {
    console.error('[erp] descuentos de la venta', e?.message ?? e)
    return null
  }
}

/**
 * Los pagos de la cuenta con PRECIOS nuevos (para `corregirPrecio`: el % de la forma de pago se rehace sobre lo nuevo, con los
 * descuentos de hoy). null si la venta ⛔ es de la Caja o falta algo: el motor corrige como siempre (el % ⛔ se rehace).
 * @param {any} db @param {{ marca: string, ventaId: string, precios: Array<{ n: number, precio: number }> }} x
 */
export async function pagosConPrecios(db, { marca, ventaId, precios }, deps = {}) {
  try {
    const m = deps.motor || await motorDescuento()
    if (typeof m?.productosVigentes !== 'function') return null
    const [v] = (await db.query('select tipo, origen from venta where id = $1', [ventaId])).rows
    if (v?.tipo !== 'venta' || v?.origen !== 'caja') return null
    const reglas = deps.reglas ?? await reglasDeLaCaja(marca, deps)
    const h = await leerEstado(db, m, ventaId, { marca, reglas, deps })
    if (!h.estado) return null
    const cuenta = cuentaDeDescuentos(h.estado, { precios: Object.fromEntries(precios.map((p) => [String(p.n), p.precio])) })
    return paraElMotor(h.estado, cuenta).pagos
  } catch (e) {
    console.error('[erp] pagos con precios nuevos', e?.message ?? e)
    return null
  }
}
