/**
 * El CANJE DE BIKINIS en el POS (Bruno, 1/2-dic, para el evento del 4/12): la Publicidad toma un canje de Cupones › Canjes y lo
 * acordado (N bikinis) se descuenta solo. Las reglas viven en `lib/caja/publicidad.core.js`; acá sólo se lee y se escribe la base.
 *
 * 🔑 Los canjes viven en la base MAESTRA (la de BDI) para las tres marcas (`api/_canjes.js` › `cfgMaestra`), ⛔ en la de la Caja.
 * 🔴 El canje entregado ⛔ mueve stock: la venta del POS ya lo descontó. Por eso ⛔ se usa `entrega-local` de Canjes (que asume la
 * venta de GN del mostrador de BDI y pide los productos cargados en el canje).
 */

import { createClient } from '@supabase/supabase-js'
import { ESTADOS_CANJE_POS, MARCAS_CANJE_POS, bikinisDelCanje, canjeNoVaAlPos, personaDeCanje } from '../lib/caja/publicidad.core.js'
import { fechaISO, numeroCanje } from '../lib/canjes/reglas.core.js'

function maestra() {
  const url = process.env.SUPABASE_URL || 'https://srqzzffmiiescffabtlc.supabase.co'
  const key = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_KEY
  if (!key) throw new Error('Faltan credenciales de Supabase (base maestra BDI).')
  return createClient(url, key)
}

const COLS = 'id, store, estado, tope_tipo, tope_unidades, entregado_at, persona_id, historial'

async function personas(sb, ids) {
  if (!ids.length) return new Map()
  const { data, error } = await sb.from('canje_personas').select('id, nombre, apellido, instagram').in('id', ids)
  if (error) throw new Error(error.message)
  return new Map((data || []).map((p) => [p.id, p]))
}

/** Los canjes de la marca que se pueden retirar en el POS, para el buscador: `{ id, numero, persona, bikinis }`. */
export async function canjesParaElPos(store) {
  if (!MARCAS_CANJE_POS.includes(store)) return []
  const sb = maestra()
  const { data, error } = await sb.from('canjes').select(COLS).eq('store', store).in('estado', ESTADOS_CANJE_POS).is('entregado_at', null).eq('tope_tipo', 'unidades').order('created_at', { ascending: false }).limit(500)
  if (error) throw new Error(error.message)
  const vivos = (data || []).filter((c) => !canjeNoVaAlPos(c, store))
  const porId = await personas(sb, [...new Set(vivos.map((c) => c.persona_id))])
  return vivos.map((c) => {
    const p = porId.get(c.persona_id) || {}
    return { id: c.id, numero: numeroCanje(c.id), persona: personaDeCanje(p, numeroCanje(c.id)), nombre: [p.nombre, p.apellido].filter(Boolean).join(' '), instagram: p.instagram || null, bikinis: bikinisDelCanje(c) }
  })
}

/** El canje para cobrar: `{ canje, persona, bikinis }` o `{ error }` con el porqué. */
export async function canjeParaCobrar(store, id) {
  const sb = maestra()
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
  // Lo que prometió publicar empieza a correr desde que lo retiró (lo mismo que `entrega-local`). Si falla, el canje ya está entregado.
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
  return true
}
