// Ata el pago de Mercado Pago a las ventas cobradas con «Comprobante verificado» (Bruno, 4-dic: la búsqueda de MP muestra
// un pago con minutos de demora y la cajera ⛔ puede esperar, «tienen el cliente ahí»). Qué pago le toca a cada venta:
// `atarPendientes` (lib/caja/cruce.core.js). Si en una hora ⛔ apareció, mail a `MAIL_CAJA_A` (una vez por venta).
//
//   GET ?recurso=caja-atar&tarea=atar   → { ok, marcas: { zattia: { pendientes, atadas, avisadas }, bdi: … } }   (el cron, cada 5 min)
//
// También conecta la DIFERENCIA de un «Cambiar producto» de Areben Gestión (Bruno 14-dic, `conectarDiferencias`).
//
// ⛔ Archivo `_`: NO es una ruta, entra por `api/datos.js`. Sin sesión: lo llama el cron de Vercel y se defiende con `CRON_SECRET`.
import { createClient } from '@supabase/supabase-js'
import { cfgDeMarca } from './_recepciones-base.js'
import { pagosDeDiferencias } from './_pagos-diferencias.js'
import { conectarDiferencias } from './_erp-diferencia.js'
import { configPg } from '../lib/pg.core.js'
import { cuentasDe, pagosDelDia, usosDe } from './_pagos-recibidos.js'
import { PENDIENTE_HASTA_MS, atarPendientes, diasDelCruce } from '../lib/caja/cruce.core.js'
import { mailComprobanteSinPago } from '../lib/caja/otra-cuenta.core.js'
import { pedirAvisoInterno } from '../lib/mailer/aviso.core.js'

const MARCAS = ['zattia', 'bdi']
const COLUMNAS = 'id, store, espera_monto, total, creada_en, confirmacion, gn_number, erp_numero'

/** Una marca: lee las pendientes, los pagos de los días que tocan y lo ya tomado; ata y avisa. */
export async function atarDeMarca(sb, store, { ahora, mailer, para }) {
  const desde = new Date(ahora - PENDIENTE_HASTA_MS).toISOString()
  const p = await sb.from('caja_venta').select(COLUMNAS).eq('store', store).eq('mp_cruce', 'comprobante').is('mp_pago_id', null)
    // La segunda venta de Zattia y Stunned juntas ⛔ tiene monto que esperar: el pago lo busca la primera, por el total de las dos.
    .not('espera_monto', 'is', null)
    .neq('estado', 'cancelada').gte('creada_en', desde)
  if (p.error) throw new Error(p.error.message)
  const ventas = p.data || []
  if (!ventas.length) return { pendientes: 0, atadas: 0, avisadas: 0 }
  const usos = await usosDe(sb, store)
  if (!usos.length) return { pendientes: ventas.length, atadas: 0, avisadas: 0, sinCuenta: true }
  const dias = [...new Set(ventas.flatMap((v) => diasDelCruce(Date.parse(v.creada_en), ahora)))]
  const masVieja = Math.min(...ventas.map((v) => Date.parse(v.creada_en)))
  const tomadosDesde = new Date(masVieja - 2 * 86400000).toISOString()
  const [porDia, deDiferencias, unoSolo, sumados] = await Promise.all([
    Promise.all(dias.map((dia) => pagosDelDia(sb, usos, dia))),
    pagosDeDiferencias({ sb, store, desde: tomadosDesde }),
    sb.from('caja_venta').select('mp_pago_id').eq('store', store).not('mp_pago_id', 'is', null).gte('creada_en', tomadosDesde),
    sb.from('caja_venta_mp').select('mp_pago_id').eq('store', store).gte('creado_en', tomadosDesde),
  ])
  if (unoSolo.error) throw new Error(unoSolo.error.message)
  if (sumados.error && sumados.error.code !== '42P01') throw new Error(sumados.error.message)
  const vistos = new Set()
  const pagos = porDia.flatMap((x) => x.pagos).filter((x) => !vistos.has(x.id) && vistos.add(x.id))
  const reclamados = [...(unoSolo.data || []), ...(sumados.data || [])].map((r) => r.mp_pago_id).concat(deDiferencias)
  const { atar, avisar } = atarPendientes({ ventas, pagos, reclamados, ahora })

  let atadas = 0
  for (const { id, pago } of atar) {
    const v = ventas.find((x) => x.id === id)
    const confirmacion = { ...(v.confirmacion || {}), atado: { id: String(pago.id), monto: Number(pago.monto), cuando: pago.cuando, en: new Date(ahora).toISOString() } }
    // 🔑 Sólo si sigue sin pago (otra vuelta pudo atarlo); el índice único de `mp_pago_id` frena el pago ya tomado (23505).
    const u = await sb.from('caja_venta').update({ mp_pago_id: String(pago.id), mp_pago_en: pago.cuando, mp_diferencia: pago.diferencia || 0, confirmacion })
      .eq('id', id).eq('store', store).is('mp_pago_id', null).select('id').maybeSingle()
    if (u.error && u.error.code !== '23505') throw new Error(u.error.message)
    if (u.data) atadas++
  }

  let avisadas = 0
  if (avisar.length) {
    let cuenta = null
    try { cuenta = (await cuentasDe(sb, store)).enUso?.nombre ?? null } catch { /* el nombre es una ayuda */ }
    for (const id of avisar) {
      const v = ventas.find((x) => x.id === id)
      const r = await pedirAvisoInterno(mailer, { para, ...mailComprobanteSinPago({ venta: v, cuenta }) })
      // Se anota aunque el mail ⛔ salga: ⛔ se reintenta cada 5 min un mail roto (queda el error en la venta).
      const aviso = r.ok ? { en: new Date(ahora).toISOString(), a: r.enviados } : { en: new Date(ahora).toISOString(), error: r.configurado ? r.motivo : 'Falta la conexión con Mailer' }
      const u = await sb.from('caja_venta').update({ confirmacion: { ...(v.confirmacion || {}), aviso } }).eq('id', id).eq('store', store).is('mp_pago_id', null)
      if (u.error) throw new Error(u.error.message)
      if (r.ok) avisadas++
    }
  }
  return { pendientes: ventas.length, atadas, avisadas }
}

const PG_DE_MARCA = { bdi: 'DATABASE_URL_BDI', zattia: 'DATABASE_URL_ZATTIA' }
/** La conexión del motor de la marca para el cron (la misma forma que `conMotor` de `api/_erp.js`). La usa también el reloj de la devolución. */
export async function conMotor(marca, que, fn) {
  const url = process.env[PG_DE_MARCA[marca]]
  if (!url) return { status: 409, error: `Falta ${PG_DE_MARCA[marca]}` }
  const { default: pg } = await import('pg')
  const db = new pg.Client({ ...configPg(url), connectionTimeoutMillis: 8000, query_timeout: 20000, statement_timeout: 20000 })
  db.on('error', (e) => console.warn(`[caja-atar] ${que}: la conexión se cortó:`, e?.message ?? e))
  await db.connect()
  try { return await fn(db) } finally { await db.end().catch(() => {}) }
}

export default async function handler(req, res) {
  if (req.method !== 'GET' || String((req.query || {}).tarea || '') !== 'atar') {
    return res.status(400).json({ error: 'Sólo GET con tarea=atar (lo llama el cron).' })
  }
  const esperado = process.env.CRON_SECRET || ''
  if (!esperado) return res.status(503).json({ error: 'No está configurado (CRON_SECRET).' })
  if (String(req.headers.authorization || '') !== `Bearer ${esperado}`) return res.status(401).json({ error: 'no autorizado' })

  const mailer = { url: process.env.MAILER_URL, key: process.env.MAILER_TICKET_KEY, fetch }
  const para = String(process.env.MAIL_CAJA_A || 'brunoarevalo@arebensrl.com,darioarevalo@arebensrl.com').split(',').map((x) => x.trim()).filter(Boolean)
  const marcas = {}
  let falla = false
  for (const store of MARCAS) {
    const cfg = cfgDeMarca(store)
    if (!cfg.url || !cfg.key) { marcas[store] = { error: 'Faltan credenciales de Supabase.' }; falla = true; continue }
    try {
      marcas[store] = await atarDeMarca(createClient(cfg.url, cfg.key), store, { ahora: Date.now(), mailer, para })
    } catch (e) {
      console.warn('[caja-atar]', store, e && e.message)
      marcas[store] = { error: String((e && e.message) || e) }
      falla = true
    }
    // La diferencia de un «Cambiar producto» (Bruno 14-dic): su pago se conecta solo hasta 15 minutos después del cambio. Aparte: que
    // falle ⛔ frena lo de la Caja.
    try {
      marcas[store] = { ...marcas[store], diferencias: await conectarDiferencias({ marca: store }, { conMotor }) }
    } catch (e) {
      console.warn('[caja-atar] diferencias', store, e && e.message)
      marcas[store] = { ...marcas[store], diferencias: { error: String((e && e.message) || e) } }
      falla = true
    }
  }
  return res.status(falla ? 502 : 200).json({ ok: !falla, marcas })
}
