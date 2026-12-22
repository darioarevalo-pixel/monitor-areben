/**
 * El CANJE en el POS: las bikinis de Zattia y, desde el 22-dic, las FUNDAS de BDI (`lib/caja/canje-fundas.core.js`).
 *
 * El CANJE DE BIKINIS en el POS (Bruno, 1/2-dic, para el evento del 4/12): la Publicidad toma un canje de Cupones › Canjes y lo
 * acordado (N bikinis) se descuenta solo. Las reglas viven en `lib/caja/publicidad.core.js`; acá sólo se lee y se escribe la base.
 *
 * 🔑 Los canjes viven en la base MAESTRA (la de BDI) para las tres marcas (`api/_canjes.js` › `cfgMaestra`), ⛔ en la de la Caja.
 * 🔴 El canje entregado ⛔ mueve stock: la venta del POS ya lo descontó. Por eso ⛔ se usa `entrega-local` de Canjes (que asume la
 * venta de GN del mostrador de BDI y pide los productos cargados en el canje).
 */

import { createClient } from '@supabase/supabase-js'
import { ESTADOS_CANJE_POS, MARCAS_CANJE_POS, bikinisDelCanje, canjeNoVaAlPos, personaDeCanje } from '../lib/caja/publicidad.core.js'
import { ESTADOS_CANJE_FUNDAS, MARCAS_CANJE_FUNDAS, fundasDeCanje, fundasNoVanALaCaja, notaDeEntrega } from '../lib/caja/canje-fundas.core.js'
import { fechaISO, numeroCanje } from '../lib/canjes/reglas.core.js'
import { leerCostos } from './_costos.js'

function maestra() {
  const url = process.env.SUPABASE_URL || 'https://srqzzffmiiescffabtlc.supabase.co'
  const key = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_KEY
  if (!key) throw new Error('Faltan credenciales de Supabase (base maestra BDI).')
  return createClient(url, key)
}

const COLS = 'id, store, estado, tope_tipo, tope_unidades, entregado_at, persona_id, historial'
const COLS_FUNDAS = `${COLS}, retiro_local, compra_estado, envio_estado, stock_estado, aviso_estado, gn_venta_number, gn_venta_id`

async function personas(sb, ids) {
  if (!ids.length) return new Map()
  const { data, error } = await sb.from('canje_personas').select('id, nombre, apellido, instagram').in('id', ids)
  if (error) throw new Error(error.message)
  return new Map((data || []).map((p) => [p.id, p]))
}

const paraElBuscador = (c, p) => ({ id: c.id, numero: numeroCanje(c.id), persona: personaDeCanje(p, numeroCanje(c.id)), nombre: [p.nombre, p.apellido].filter(Boolean).join(' '), instagram: p.instagram || null })

/** Los canjes de la marca que se pueden retirar en el POS, para el buscador: `{ id, numero, persona, bikinis }` (BDI, `fundas`). */
export async function canjesParaElPos(store) {
  if (MARCAS_CANJE_FUNDAS.includes(store)) {
    const sb = maestra()
    const { data, error } = await sb.from('canjes').select(COLS_FUNDAS).eq('store', store).eq('retiro_local', true).in('estado', ESTADOS_CANJE_FUNDAS).is('entregado_at', null).order('created_at', { ascending: false }).limit(500)
    if (error) throw new Error(error.message)
    const vivos = (data || []).filter((c) => !fundasNoVanALaCaja(c, store))
    const porId = await personas(sb, [...new Set(vivos.map((c) => c.persona_id))])
    return vivos.map((c) => ({ ...paraElBuscador(c, porId.get(c.persona_id) || {}), bikinis: 0, fundas: fundasDeCanje(c) }))
  }
  if (!MARCAS_CANJE_POS.includes(store)) return []
  const sb = maestra()
  const { data, error } = await sb.from('canjes').select(COLS).eq('store', store).in('estado', ESTADOS_CANJE_POS).is('entregado_at', null).eq('tope_tipo', 'unidades').order('created_at', { ascending: false }).limit(500)
  if (error) throw new Error(error.message)
  const vivos = (data || []).filter((c) => !canjeNoVaAlPos(c, store))
  const porId = await personas(sb, [...new Set(vivos.map((c) => c.persona_id))])
  return vivos.map((c) => ({ ...paraElBuscador(c, porId.get(c.persona_id) || {}), bikinis: bikinisDelCanje(c) }))
}

/** La referencia del canje tomado por una venta que todavía ⛔ tiene número. */
const refDeVenta = (ventaId) => `POS ${ventaId}`

/**
 * El canje para cobrar: `{ canje, persona, bikinis }` (BDI, `fundas`) o `{ error }` con el porqué. `ventaId`: si el canje lo tomó ESTA
 * misma venta en un intento que se cortó, sigue siendo suyo.
 */
export async function canjeParaCobrar(store, id, ventaId) {
  const sb = maestra()
  if (MARCAS_CANJE_FUNDAS.includes(store)) {
    const { data, error } = await sb.from('canjes').select(COLS_FUNDAS).eq('id', id).maybeSingle()
    if (error) throw new Error(error.message)
    const suyo = !!data && data.store === store && !!data.retiro_local && !!ventaId && data.gn_venta_number === refDeVenta(ventaId)
    const motivo = suyo ? null : fundasNoVanALaCaja(data, store)
    if (motivo) return { error: motivo }
    const p = (await personas(sb, [data.persona_id])).get(data.persona_id) || {}
    return { canje: data, persona: personaDeCanje(p, numeroCanje(data.id)), fundas: fundasDeCanje(data) }
  }
  const { data, error } = await sb.from('canjes').select(COLS).eq('id', id).maybeSingle()
  if (error) throw new Error(error.message)
  const motivo = canjeNoVaAlPos(data, store)
  if (motivo) return { error: motivo }
  const p = (await personas(sb, [data.persona_id])).get(data.persona_id) || {}
  return { canje: data, persona: personaDeCanje(p, numeroCanje(data.id)), bikinis: bikinisDelCanje(data) }
}

/**
 * El canje queda ENTREGADO con la venta del POS (mismo estado al que lo lleva `entrega-local`: `en_curso`, con los pasos de compra,
 * envío y stock cerrados). 🔑 Sólo si sigue sin entregar (`entregado_at` null en el WHERE): dos cobros a la vez ⛔ lo entregan dos veces.
 * @returns {Promise<boolean>} true si lo marcó.
 */
export async function entregarCanjeEnPos({ store, canjeId, ventaId, numero, usuario, lleva, bikinis }) {
  const sb = maestra()
  const at = new Date().toISOString()
  const { data: previo, error: e1 } = await sb.from('canjes').select('historial').eq('id', canjeId).maybeSingle()
  if (e1) throw new Error(e1.message)
  const historial = Array.isArray(previo && previo.historial) ? previo.historial : []
  historial.push({ estado: 'en_curso', at, usuario, nota: `retiró en el POS ${lleva} de ${bikinis} ${bikinis === 1 ? 'bikini' : 'bikinis'} — venta ${numero || ventaId}` })
  const { data, error } = await sb.from('canjes').update({
    estado: 'en_curso', entregado_at: at, gn_venta_number: numero ? String(numero) : `POS ${ventaId}`,
    compra_estado: 'hecho', compra_at: at, compra_por: usuario, envio_via: 'presencial', envio_estado: 'hecho', envio_at: at,
    stock_estado: 'hecho', aviso_estado: 'no_aplica', historial, updated_at: at,
  }).eq('id', canjeId).is('entregado_at', null).select('id')
  if (error) throw new Error(error.message)
  if (!(data || []).length) return false
  await arrancarPlazos(sb, store, canjeId, at)
  return true
}

/** Lo que prometió publicar empieza a correr desde que lo retiró. Si falla, el canje ya está entregado. */
async function arrancarPlazos(sb, store, canjeId, at) {
  try {
    const [{ data: ents }, { data: cfg }] = await Promise.all([
      sb.from('canje_entregables').select('id, plazo_dias').eq('canje_id', canjeId),
      sb.from('canje_config').select('plazo_entregable_dias_default').eq('store', store).maybeSingle(),
    ])
    for (const e of ents || []) {
      const dias = e.plazo_dias == null ? Number(cfg && cfg.plazo_entregable_dias_default) : Number(e.plazo_dias)
      const d = new Date(at)
      d.setDate(d.getDate() + (Number.isFinite(dias) ? dias : 10))
      await sb.from('canje_entregables').update({ vence_el: fechaISO(d), updated_at: at }).eq('id', e.id)
    }
  } catch (e) {
    console.warn('[caja] canje entregado sin el plazo de lo que publica:', e && e.message)
  }
}

/**
 * 🔑 BDI (22-dic): la venta TOMA el canje ANTES de guardarse. El WHERE lo deja pasar una sola vez: de dos cobros a la vez, el segundo
 * recibe `false` y ⛔ se vende nada. El canje queda entregado con la referencia de la venta; `cerrarCanjeDeFundas` le pone el número.
 * @returns {Promise<{ previo: any } | null>} lo que había, para `soltarCanje`; `null` si ya lo tenía otra venta.
 */
export async function tomarCanje({ store, canje, ventaId, usuario }) {
  const ref = refDeVenta(ventaId)
  if (canje.gn_venta_number === ref) return { previo: null }
  const sb = maestra()
  const at = new Date().toISOString()
  const { data, error } = await sb.from('canjes').update({
    estado: 'en_curso', entregado_at: at, gn_venta_number: ref, compra_estado: 'hecho', compra_at: at, compra_por: usuario,
    envio_via: 'presencial', envio_estado: 'hecho', envio_at: at, stock_estado: 'hecho', aviso_estado: 'no_aplica', updated_at: at,
  }).eq('id', canje.id).eq('store', store).eq('retiro_local', true).in('estado', ESTADOS_CANJE_FUNDAS).is('entregado_at', null).is('gn_venta_number', null).select('id')
  if (error) throw new Error(error.message)
  return (data || []).length ? { previo: canje } : null
}

/** La venta ⛔ se guardó: el canje vuelve a como estaba. Sólo si lo sigue teniendo ESTA venta. */
export async function soltarCanje({ canje, ventaId }) {
  const { error } = await maestra().from('canjes').update({
    estado: canje.estado, entregado_at: null, gn_venta_number: null, compra_estado: canje.compra_estado, compra_at: null, compra_por: null,
    envio_via: null, envio_estado: canje.envio_estado, envio_at: null, stock_estado: canje.stock_estado, aviso_estado: canje.aviso_estado, updated_at: new Date().toISOString(),
  }).eq('id', canje.id).eq('gn_venta_number', refDeVenta(ventaId))
  if (error) throw new Error(error.message)
}

/**
 * Con la venta guardada: el número, qué se llevó y quién autorizó, en el canje. `renglones`: lo que salió por el canje (las fundas y lo
 * bonificado), que REEMPLAZA a lo que hubiera cargado (lo elegido por el link trae ids de Tienda Nube).
 * @param {{ store: string, canjeId: number, ventaId: string, numero: any, usuario: string|null, publicidad: any, renglones: any[] }} p `publicidad` = lo guardado en la venta
 */
export async function cerrarCanjeDeFundas({ store, canjeId, ventaId, numero, usuario, publicidad, renglones }) {
  const sb = maestra()
  const at = new Date().toISOString()
  const { data: previo, error: e1 } = await sb.from('canjes').select('historial').eq('id', canjeId).maybeSingle()
  if (e1) throw new Error(e1.message)
  const historial = Array.isArray(previo && previo.historial) ? previo.historial : []
  historial.push({ estado: 'en_curso', at, usuario, nota: notaDeEntrega(publicidad, numero || ventaId) })
  const { error } = await sb.from('canjes').update({ historial, ...(numero ? { gn_venta_number: String(numero) } : {}), updated_at: at }).eq('id', canjeId).eq('gn_venta_number', refDeVenta(ventaId))
  if (error) throw new Error(error.message)
  await arrancarPlazos(sb, store, canjeId, at)
  let costos = {}
  try { costos = await leerCostos(store, renglones.map((r) => r.product_id)) } catch { /* sin el costo, el balance lo estima (como `item-agregar`) */ }
  const { error: e2 } = await sb.from('canje_items').update({ estado: 'quitado', motivo: 'Se retiró en la Caja', updated_at: at }).eq('canje_id', canjeId).in('estado', ['propuesto', 'confirmado'])
  if (e2) throw new Error(e2.message)
  let quedan = publicidad.fundas
  const items = renglones.flatMap((r) => {
    const base = { canje_id: canjeId, sku: r.sku || null, product_id: String(r.product_id), size_id: String(r.size_id), nombre: r.nombre || null, variante: r.talle || null, costo_unit: costos[String(r.product_id)] ?? null, pvp_unit: r.precio, origen: 'equipo', estado: 'confirmado', usuario }
    // Lo que pasa de lo acordado va como `extra`: por encima del tope (`controlDelTope`).
    const dentro = r.funda ? Math.min(quedan, r.cantidad) : 0
    quedan -= dentro
    return [...(dentro > 0 ? [{ ...base, cantidad: dentro, extra: false }] : []), ...(r.cantidad > dentro ? [{ ...base, cantidad: r.cantidad - dentro, extra: true }] : [])]
  })
  if (!items.length) return
  const { error: e3 } = await sb.from('canje_items').insert(items)
  if (e3) throw new Error(e3.message)
}
