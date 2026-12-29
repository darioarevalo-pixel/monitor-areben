// Alertas — la bandeja de ADMINISTRACIÓN del monitor (Bruno 28-nov y 30-nov-2026). Tabla `alertas` en la base de BDI
// (`sql/migrate-alertas.sql`). La regla vive en `lib/alertas/core.core.js`; la ficha es `docs/secciones/alertas.md`.
//
//   GET  ?recurso=alertas                                   → { ok, alertas }            ⚠️ SOLO admin
//   GET  ?recurso=alertas&vista=contador                    → { ok, abiertas }           ⚠️ SOLO admin (el número del menú)
//   GET  ?recurso=alertas&vista=no-encontrados&store=zattia&linea=stunned → { ok, vivos: { vid: { veces, desde } } }
//                                                             quien ve Reposición: la etiqueta «No encontrado»
//   POST { recurso:'alertas', action:'resolver'|'no-avisar'|'volver-a-avisar', id, nota? }   ⚠️ SOLO admin
//   GET  ?recurso=alertas&tarea=mail[&simulacro=1]          → el reloj de las 16 h (CRON_SECRET): lee el catálogo y manda el mail
//
// 🆕 9-dic: «Oculto con stock» y «Publicado sin stock» (`lib/alertas/catalogo.core.js`) salen de la copia de la tienda en la
// base del ERP de cada marca; se leen al abrir la bandeja y en el reloj de las 16 h (⛔ en el contador del menú: es por página).
//
// 🔑 Las «No encontrado» ⛔ las crea la transferencia del armado (cuatro caminos de cierre que mueven stock): salen de LEER
// los armados transferidos de las dos bases en cada lectura (`alertasDeArmados`, idempotente: cada armado cuenta una vez).
// Y se CIERRAN SOLAS con un ajuste de stock aplicado de esa prenda en el Depósito (`cierresPorAjuste`, Bruno 30-nov).
import { createClient } from '@supabase/supabase-js'
import { exigirUsuario } from './_auth.js'
import { esAdmin, puedeVerAlguna } from '../lib/permisos.core.js'
import { cfgDeMarca } from './_recepciones-base.js'
import { CAMPO_NO_ENCONTRADO, conciliarTareas } from '../lib/alertas/agenda-no-encontrado.core.js'
import { hoyAR } from '../lib/agenda/correo-diario.core.js'
import { DESDE_NO_ENCONTRADO, SQL_AJUSTE_QUE_DEJO_EN_CERO, VIVAS, accionSobre, alertasDeArmados, alertasDeSolicitudes, cierresPorAjuste, noEncontradosVivos, vivaDesde } from '../lib/alertas/core.core.js'
import { depositosEnMotor } from '../lib/reposicion/armado.core.js'
import { noEncontradosDe } from '../lib/sesionfotos/pos.core.js'
import { conMotor } from './_motor-pg.js'
import { SQL_CATALOGO, TIPOS_CATALOGO, alertasDeCatalogo, leerFilas } from '../lib/alertas/catalogo.core.js'
import { armarMailAlertas } from '../lib/alertas/mail.core.js'
import { TIENDAS_EN_AVISO, idsAMirar, leerMotivos, planDeVisibilidad } from '../lib/alertas/visibilidad.core.js'
import { TIPOS_PAQUETE, alertasDePaquetes } from '../lib/alertas/pedidos-cancelados.core.js'
import { pedidosCanceladosEnPaquete } from '../motor/tn/paquete.mjs'
import { TIPOS_CAMBIO_A_RECIBIR, TIPOS_VUELTA, alertasDeCambios, alertasDeVueltas } from '../lib/erp/a-recibir.core.js'
import { ventasARecibir } from './_erp-stock.js'
import { CAMPO_VENTA_ML, TIPO_VENTA_ML, alertasDeVentasML, conciliarTareasML } from '../lib/alertas/venta-ml.core.js'
import { ventasMLSinEntrar } from '../motor/ml/sin-entrar.mjs'
import { abrirTareaPlataML } from './_erp-tarea-devolucion.js'
import { TIPO_MARCAS } from '../lib/erp/no-encontrado.core.js'
import { pedirAvisoInterno } from '../lib/mailer/aviso.core.js'

const UUID = /^[0-9a-f-]{36}$/i
const CAMPOS = 'id, clave, tipo, store, linea, titulo, datos, estado, abierta_en, actualizada_en, resuelta_en, resuelta_por, como, nota, historial'
const sinTabla = (e) => e && (e.code === '42P01' || /does not exist|schema cache/i.test(e.message || ''))
const STORES = ['zattia', 'bdi']

const cliente = (store) => {
  const c = cfgDeMarca(store)
  if (!c.url || !c.key) throw new Error(`Faltan credenciales de Supabase (${store}).`)
  return createClient(c.url, c.key)
}

/** Lee los armados transferidos desde `DESDE_NO_ENCONTRADO` y guarda lo que cambian en las alertas. */
async function sincronizarNoEncontrados(sb) {
  const armados = []
  for (const store of STORES) {
    const { data, error } = await cliente(store).from('repo_armado').select('id, store, linea, sentido, fecha, persona, pedido, faltantes, escaneos, cerrado_en').eq('estado', 'transferido').eq('sentido', 'llevar').gte('cerrado_en', DESDE_NO_ENCONTRADO).limit(500)
    if (error) throw new Error(`${store}: ${error.message}`)
    armados.push(...(data || []))
  }
  // 🆕 13-dic: los «No encontrado» de la sesión de fotos (al cerrar la preparación de un lado). Mejor esfuerzo: si una base
  // no contesta, las de Reposición siguen igual.
  const deFotos = []
  for (const store of STORES) {
    try {
      const { data, error } = await cliente(store).from('solicitudes').select('store, datos').eq('kind', 'sesionfotos').not('datos->noEncontrado', 'is', null).gte('updated_at', DESDE_NO_ENCONTRADO).limit(500)
      if (error) throw new Error(error.message)
      for (const r of data || []) deFotos.push(...noEncontradosDe([r.datos], r.store))
    } catch (e) {
      console.error(`[alertas] no encontrados de fotos (${store})`, e)
    }
  }
  if (!deFotos.length && !armados.some((a) => Object.values(a.faltantes || {}).includes('no-estaba'))) return
  const { data: existentes, error } = await sb.from('alertas').select(CAMPOS).eq('tipo', 'no-encontrado')
  if (error) throw error
  const ahora = new Date().toISOString()
  const deArmados = alertasDeArmados(armados, existentes || [], ahora)
  const tras = new Map((existentes || []).map((a) => [a.clave, a]))
  for (const f of deArmados) tras.set(f.clave, f)
  const filas = [...new Map([...deArmados, ...alertasDeSolicitudes(deFotos, [...tras.values()], ahora)].map((f) => [f.clave, f])).values()]
  if (!filas.length) return
  const { error: e2 } = await sb.from('alertas').upsert(filas.map(({ id: _id, ...f }) => f), { onConflict: 'clave' })
  if (e2) throw e2
}

/**
 * Cierra las «No encontrado» vivas que ya tienen un ajuste de stock aplicado en el Depósito (base del motor de cada marca).
 * Si el motor no contesta, la bandeja se lee igual: se cierra en la próxima lectura.
 */
async function cerrarPorAjustes(sb) {
  const { data: vivas, error } = await sb.from('alertas').select(CAMPOS).in('tipo', ['no-encontrado', 'alerta-stock']).in('estado', VIVAS)
  if (error) throw error
  if (!vivas || !vivas.length) return
  const ajustes = []
  for (const store of STORES) {
    const deStore = vivas.filter((a) => a.store === store && a.datos?.pid && a.datos?.sid)
    if (!deStore.length) continue
    const desde = deStore.map(vivaDesde).sort()[0]
    try {
      // El Depósito (Reposición y fotos) y el Local (lo que la sesión de fotos no encontró en el Local): `cierresPorAjuste` mira cuál.
      const r = await conMotor(store, 'Alertas › cierre por ajuste', async (pg) => (await pg.query(
        `select a.numero, a.motivo, a.resuelto_en, a.resuelto_por, a.deposito, a.ref, r.product_id, r.size_id
           from stock_ajuste a join stock_ajuste_renglon r on r.ajuste_id = a.id
          where a.estado = 'aplicado' and (a.deposito = any($1::text[]) or $5::boolean) and a.resuelto_en > $2
            and (r.product_id, r.size_id) in (select * from unnest($3::bigint[], $4::bigint[]))`,
        // La «Alerta de stock» la cierra un ajuste en cualquier ubicación ($5): `cierresPorAjuste` filtra por tipo.
        [depositosEnMotor(store, 'llevar'), desde, deStore.map((a) => Number(a.datos.pid)), deStore.map((a) => Number(a.datos.sid)), deStore.some((a) => a.tipo === 'alerta-stock')])).rows)
      if (Array.isArray(r)) ajustes.push(...r.map((x) => ({ ...x, store })))
      const noEncontradas = deStore.filter((a) => a.tipo === 'no-encontrado')
      if (!noEncontradas.length) continue
      const ceros = await conMotor(store, 'Alertas › ajuste que dejó en 0', async (pg) => (await pg.query(SQL_AJUSTE_QUE_DEJO_EN_CERO,
        [noEncontradas.map((a) => Number(a.datos.pid)), noEncontradas.map((a) => Number(a.datos.sid))])).rows)
      if (Array.isArray(ceros)) ajustes.push(...ceros.map((x) => ({ ...x, store })))
    } catch (e) {
      console.error(`[alertas] cierre por ajuste (${store})`, e)
    }
  }
  for (const c of cierresPorAjuste(vivas, ajustes, new Date().toISOString())) {
    const { error: e2 } = await sb.from('alertas').update(c.cambios).eq('id', c.id).eq('estado', c.estado)
    if (e2) throw e2
  }
}

/**
 * «Oculto con stock» y «Publicado sin stock»: lee la copia de la tienda en la base del ERP de cada marca, abre lo nuevo,
 * reabre lo que volvió y cierra («Se corrigió») lo que ya no está así. Una base que no contesta ⛔ cierra nada de lo suyo.
 */
async function sincronizarCatalogo(sb) {
  const detectados = []
  const leidas = []
  for (const store of STORES) {
    try {
      const { data: ign, error: eIgn } = await cliente(store).from('tn_ignorados').select('tn_id')
      if (eIgn) throw new Error(`tn_ignorados: ${eIgn.message}`)
      const rows = await conMotor(store, 'Alertas › catálogo', async (pg) => (await pg.query(SQL_CATALOGO)).rows)
      const r = leerFilas(rows, new Set((ign || []).map((x) => String(x.tn_id))))
      detectados.push(...r.detectados)
      leidas.push(...r.leidas)
    } catch (e) {
      console.error(`[alertas] catálogo (${store})`, e)
    }
  }
  if (!leidas.length) return { leidas, nuevas: 0, cambios: 0 }
  const { data: existentes, error } = await sb.from('alertas').select(CAMPOS).in('tipo', Object.keys(TIPOS_CATALOGO))
  if (error) throw error
  const { nuevas, cambios } = alertasDeCatalogo({ detectados, leidas, existentes: existentes || [], ahora: new Date().toISOString() })
  if (nuevas.length) {
    const { error: e1 } = await sb.from('alertas').upsert(nuevas, { onConflict: 'clave' })
    if (e1) throw e1
  }
  for (const c of cambios) {
    const { error: e2 } = await sb.from('alertas').update(c.cambios).eq('id', c.id).eq('estado', c.estado)
    if (e2) throw e2
  }
  return { leidas, nuevas: nuevas.length, cambios: cambios.length }
}

/** Las tiendas de cada base (Stunned vive en la de Zattia). */
const TIENDAS_DE = { bdi: ['bdi'], zattia: ['zattia', 'stunned'] }

/**
 * «Pedido cancelado» (Bruno 11-dic): el pedido de TN cancelado que sigue empaquetado MÁS DE 1 DÍA. La lista sale del motor
 * (la misma de ERP › Stock › «Pedidos cancelados»); se cierra sola cuando ya ⛔ está. Una base que ⛔ contesta ⛔ cierra nada.
 */
async function sincronizarPaquetes(sb) {
  const pedidos = []
  const leidas = []
  for (const store of STORES) {
    try {
      const r = await conMotor(store, 'Alertas › pedidos cancelados', async (pg) => {
        const xs = []
        for (const tienda of TIENDAS_DE[store]) for (const p of await pedidosCanceladosEnPaquete(pg, tienda)) xs.push({ ...p, tienda, store })
        return xs
      })
      if (!Array.isArray(r)) continue
      pedidos.push(...r)
      leidas.push(store)
    } catch (e) {
      console.error(`[alertas] pedidos cancelados (${store})`, e)
    }
  }
  if (!leidas.length) return
  const { data: existentes, error } = await sb.from('alertas').select(CAMPOS).in('tipo', Object.keys(TIPOS_PAQUETE))
  if (error) throw error
  const { nuevas, cambios } = alertasDePaquetes({ pedidos, leidas, existentes: existentes || [], ahora: new Date().toISOString() })
  if (nuevas.length) {
    const { error: e1 } = await sb.from('alertas').upsert(nuevas, { onConflict: 'clave' })
    if (e1) throw e1
  }
  for (const c of cambios) {
    const { error: e2 } = await sb.from('alertas').update(c.cambios).eq('id', c.id).eq('estado', c.estado)
    if (e2) throw e2
  }
}

/**
 * «Venta a recibir» (Bruno 12-dic, punto 6): la venta anulada que espera el producto hace MÁS de 7 días. La lista es la de
 * Stock › Pedidos cancelados › A recibir; se cierra sola cuando ya ⛔ está. Una base que ⛔ contesta ⛔ cierra nada.
 */
async function sincronizarVueltas(sb) {
  const ventas = []
  const leidas = []
  for (const store of STORES) {
    try {
      const r = await conMotor(store, 'Alertas › a recibir', async (pg) => (await ventasARecibir(pg)).map((v) => ({ ...v, store })))
      if (!Array.isArray(r)) continue
      ventas.push(...r)
      leidas.push(store)
    } catch (e) {
      console.error(`[alertas] a recibir (${store})`, e)
    }
  }
  if (!leidas.length) return
  const { data: existentes, error } = await sb.from('alertas').select(CAMPOS).in('tipo', Object.keys(TIPOS_VUELTA))
  if (error) throw error
  await guardarAlertas(sb, alertasDeVueltas({ ventas, leidas, existentes: existentes || [], ahora: new Date().toISOString() }))
}

/** Los cambios con envío que todavía esperan el producto, en las dos bases. Sin la sql/121 ninguno tiene `vuelta_desde`. */
const SQL_CAMBIOS_A_RECIBIR = `select c.id::text, c.marca, v.numero::int, o.numero::text as pedido, nullif(trim(coalesce(cl.nombre, '')), '') as cliente, to_jsonb(c)->>'vuelta_desde' as desde,
    (select coalesce(sum(l.cantidad), 0)::int from cambio_envio_linea l where l.cambio_id = c.id and l.lado = 'sale') as productos
  from cambio_envio c join venta v on v.id = c.venta_id left join tn_orden o on v.origen = 'tn' and v.origen_ref = o.tienda || ':' || o.tn_id::text left join cliente cl on cl.id = v.cliente_id
  where c.estado = 'en_curso' and c.camino <> 'novuelve' and to_jsonb(c)->>'vuelta_desde' is not null and to_jsonb(c)->>'recibido_en' is null and to_jsonb(c)->>'no_volvio_en' is null`

/** «Cambio a recibir» (Bruno 18-dic): el producto que ⛔ volvió a los 20 días. Misma mecánica que «Venta a recibir». */
async function sincronizarCambios(sb) {
  const pendientes = [], leidas = []
  for (const store of STORES) {
    try {
      const r = await conMotor(store, 'Alertas › cambios a recibir', async (pg) => ((await pg.query(`select to_regclass('cambio_envio') is not null as hay`)).rows[0]?.hay ? (await pg.query(SQL_CAMBIOS_A_RECIBIR)).rows : []))
      if (!Array.isArray(r)) continue
      pendientes.push(...r.map((c) => ({ ...c, store })))
      leidas.push(store)
    } catch (e) {
      console.error(`[alertas] cambios a recibir (${store})`, e)
    }
  }
  if (!leidas.length) return
  const { data: existentes, error } = await sb.from('alertas').select(CAMPOS).in('tipo', Object.keys(TIPOS_CAMBIO_A_RECIBIR))
  if (error) throw error
  await guardarAlertas(sb, alertasDeCambios({ cambios: pendientes, leidas, existentes: existentes || [], ahora: new Date().toISOString() }))
}

/**
 * «Venta sin registrar» (Darío 21-dic): la venta paga de Mercado Libre que ⛔ entró. Va en `sincronizar` (también con el contador del
 * menú) para que la tarea de Administración nazca ⛔ sólo cuando alguien abre la bandeja: el motor primero cuenta las candidatas, y casi
 * siempre ⛔ hay ninguna. La base que ⛔ contesta ⛔ cierra nada.
 */
async function sincronizarVentasML(sb) {
  const ventas = await conMotor('bdi', 'Alertas › ventas de Mercado Libre', ventasMLSinEntrar)
  if (!Array.isArray(ventas)) return
  const leer = async () => {
    const { data, error } = await sb.from('alertas').select(CAMPOS).eq('tipo', TIPO_VENTA_ML)
    if (error) throw error
    return data || []
  }
  const existentes = await leer()
  if (!ventas.length && !existentes.length) return
  const r = alertasDeVentasML({ ventas, existentes, ahora: new Date().toISOString() })
  await guardarAlertas(sb, r)
  const { data: items, error } = await sb.from('agenda_items').select('id, activo, datos').not(`datos->${CAMPO_VENTA_ML}`, 'is', null)
  if (error) throw error
  await guardarTareas(sb, conciliarTareasML(r.nuevas.length || r.cambios.length ? await leer() : existentes, items || [], hoyAR()))
}

/**
 * La plata de los productos cancelados en Mercado Libre que Administración tiene que revisar (el motor los saca de la venta solo, ⛔ hay
 * quien apriete «Devolver la plata»): una tarea por venta. La cierra «Registrar devolución».
 */
async function tareasDePlataML() {
  const filas = await conMotor('bdi', 'Alertas › plata de Mercado Libre', async (pg) => (await pg.query(`select d.venta_id::text as "ventaId", d.numero::text as numero, (-d.pendiente)::float as monto
    from venta_diferencia_vigente d join venta v on v.id = d.venta_id where v.origen = 'ml' and not d.prueba and d.pide_plata_en is not null and d.pendiente < -0.01`)).rows)
  if (!Array.isArray(filas)) return
  for (const f of filas) if (f.ventaId) await abrirTareaPlataML({ marca: 'bdi', ...f })
}

async function guardarAlertas(sb, { nuevas, cambios }) {
  if (nuevas.length) {
    const { error } = await sb.from('alertas').upsert(nuevas, { onConflict: 'clave' })
    if (error) throw error
  }
  for (const c of cambios) {
    const { error } = await sb.from('alertas').update(c.cambios).eq('id', c.id).eq('estado', c.estado)
    if (error) throw error
  }
}

/** Lo que cambia las alertas antes de leerlas: los armados nuevos las abren, los ajustes las cierran. */
async function sincronizar(sb) {
  await sincronizarNoEncontrados(sb)
  await cerrarPorAjustes(sb)
  await tareasDeAgenda(sb).catch((e) => console.error('[alertas] agenda', e))
  await sincronizarVentasML(sb).catch((e) => console.error('[alertas] ventas de Mercado Libre', e))
  await tareasDePlataML().catch((e) => console.error('[alertas] plata de Mercado Libre', e))
}

/**
 * 🆕 12-dic (Bruno): cada «No encontrado» viva es una TAREA en la Agenda de Administración: verificar el stock y, si no
 * está, hacer el ajuste. Concilia (`lib/alertas/agenda-no-encontrado.core.js`): crea la que falta y APAGA la de una alerta
 * que ya se cerró. Mejor esfuerzo: si la Agenda no contesta, las alertas se leen igual.
 */
export async function tareasDeAgenda(sb) {
  const { data: alertas, error } = await sb.from('alertas').select(CAMPOS).in('tipo', ['no-encontrado', 'alerta-stock'])
  if (error) throw error
  const { data: items, error: e1 } = await sb.from('agenda_items').select('id, activo, datos').not(`datos->${CAMPO_NO_ENCONTRADO}`, 'is', null)
  if (e1) throw e1
  await guardarTareas(sb, conciliarTareas(alertas || [], items || [], hoyAR()))
}

async function guardarTareas(sb, { crear, apagar }) {
  if (crear.length) {
    const filas = crear.map((f) => ({ id: `it${Date.now()}_${Math.random().toString(36).slice(2, 8)}`, ...f }))
    const { error: e2 } = await sb.from('agenda_items').insert(filas)
    if (e2) throw e2
  }
  if (apagar.length) {
    const { error: e3 } = await sb.from('agenda_items').update({ activo: false }).in('id', apagar)
    if (e3) throw e3
  }
}

/** Qué se mostraría y qué se ocultaría (modo aviso, ⛔ escribe). Si las fotos no contestan, el mail sale igual y lo dice. */
async function planesDeVisibilidad(alertas, leidas) {
  const planes = []
  for (const tienda of TIENDAS_EN_AVISO) {
    const leida = leidas.includes(tienda)
    const ids = leida ? idsAMirar(alertas, tienda) : []
    const motivos = await leerMotivos(ids, tienda, fetch).catch((e) => { console.error('[alertas] visibilidad', e); return null })
    planes.push(planDeVisibilidad({ alertas, tienda, leida, motivos }))
  }
  return planes
}

/**
 * 🕓 El mail de las 16 h (Bruno 28-nov), lo llama el reloj de Vercel (`vercel.json`, 19 UTC todos los días). ⛔ hay sesión:
 * se defiende con `CRON_SECRET` (sin él, cerrado). Sale por Mailer (SES) a `MAIL_ALERTAS_A` (por defecto Bruno y Darío).
 * `&simulacro=1` lo arma y lo devuelve sin mandarlo.
 */
async function relojDelMail(req, res) {
  const esperado = process.env.CRON_SECRET || ''
  if (!esperado) return res.status(503).json({ error: 'El mail de alertas no está configurado (CRON_SECRET).' })
  if (String(req.headers.authorization || '') !== `Bearer ${esperado}`) return res.status(401).json({ error: 'no autorizado' })
  try {
    const sb = cliente('bdi')
    const catalogo = await sincronizarCatalogo(sb)
    await sincronizarPaquetes(sb).catch((e) => console.error('[alertas] pedidos cancelados', e))
    await sincronizarVueltas(sb).catch((e) => console.error('[alertas] a recibir', e))
    await sincronizarCambios(sb).catch((e) => console.error('[alertas] cambios a recibir', e))
    await sincronizar(sb)
    const { data, error } = await sb.from('alertas').select(CAMPOS).in('estado', VIVAS).limit(2000)
    if (error) throw error
    const visibilidad = await planesDeVisibilidad(data || [], catalogo.leidas)
    const m = armarMailAlertas({ alertas: data || [], ahora: new Date().toISOString(), visibilidad })
    if (String(req.query.simulacro || '') === '1') return res.status(200).json({ ok: true, simulacro: true, catalogo, asunto: m.asunto, texto: m.texto })
    const para = String(process.env.MAIL_ALERTAS_A || 'brunoarevalo@arebensrl.com,darioarevalo@arebensrl.com').split(',').map((x) => x.trim()).filter(Boolean)
    const r = await pedirAvisoInterno({ url: process.env.MAILER_URL, key: process.env.MAILER_TICKET_KEY, fetch }, { para, asunto: m.asunto, html: m.html, texto: m.texto })
    if (!r.ok && !r.configurado) return res.status(503).json({ error: 'Falta la conexión con Mailer (MAILER_URL / MAILER_TICKET_KEY) en Vercel.' })
    if (!r.ok) return res.status(502).json({ error: r.motivo })
    return res.status(200).json({ ok: true, catalogo, asunto: m.asunto, enviados: r.enviados, fallas: r.fallas })
  } catch (e) {
    console.error('[alertas] mail', e)
    return res.status(500).json({ error: e instanceof Error ? e.message : String(e?.message || e) })
  }
}

export default async function handler(req, res) {
  if (req.method === 'GET' && String((req.query || {}).tarea || '') === 'mail') return relojDelMail(req, res)
  const perfil = await exigirUsuario(req, res)
  if (!perfil) return
  const admin = esAdmin(perfil)
  let sb
  try {
    sb = cliente('bdi')
  } catch (e) {
    return res.status(500).json({ error: e.message })
  }
  const falta = () => res.status(409).json({ error: 'Falta correr sql/migrate-alertas.sql en la base de BDI.' })

  try {
    if (req.method === 'GET') {
      const vista = String(req.query.vista || '')
      if (vista === 'no-encontrados') {
        const store = String(req.query.store || '')
        if (!STORES.includes(store)) return res.status(400).json({ error: 'Marca inválida.' })
        if (!puedeVerAlguna(perfil, store, ['reposicion'])) return res.status(403).json({ error: 'No tenés acceso a Reposición.' })
        await sincronizar(sb)
        const { data, error } = await sb.from('alertas').select('tipo, linea, estado, datos').eq('tipo', 'no-encontrado').eq('store', store).in('estado', VIVAS)
        if (error) throw error
        return res.status(200).json({ ok: true, vivos: noEncontradosVivos(data || [], req.query.linea ? String(req.query.linea) : null) })
      }
      if (!admin) return res.status(403).json({ error: 'Las alertas las ve un admin.' })
      // La bandeja relee el catálogo; el contador del menú ⛔ (se pide en cada página). Si falla, la bandeja se lee igual.
      if (vista !== 'contador') await sincronizarCatalogo(sb).catch((e) => console.error('[alertas] catálogo', e))
      if (vista !== 'contador') await sincronizarPaquetes(sb).catch((e) => console.error('[alertas] pedidos cancelados', e))
      if (vista !== 'contador') await sincronizarVueltas(sb).catch((e) => console.error('[alertas] a recibir', e))
      if (vista !== 'contador') await sincronizarCambios(sb).catch((e) => console.error('[alertas] cambios a recibir', e))
      await sincronizar(sb)
      if (vista === 'contador') {
        const { count, error } = await sb.from('alertas').select('id', { count: 'exact', head: true }).in('estado', VIVAS)
        if (error) throw error
        return res.status(200).json({ ok: true, abiertas: count || 0 })
      }
      const { data, error } = await sb.from('alertas').select(CAMPOS).neq('tipo', TIPO_MARCAS).order('actualizada_en', { ascending: false }).limit(500)
      if (error) throw error
      return res.status(200).json({ ok: true, alertas: data || [] })
    }

    if (req.method === 'POST') {
      if (!admin) return res.status(403).json({ error: 'Las alertas las resuelve un admin.' })
      const b = req.body || {}
      const id = String(b.id || '')
      if (!UUID.test(id)) return res.status(400).json({ error: 'id inválido.' })
      const { data: alerta, error } = await sb.from('alertas').select(CAMPOS).eq('id', id).maybeSingle()
      if (error) throw error
      if (!alerta) return res.status(404).json({ error: 'No existe esa alerta.' })
      const r = accionSobre(alerta, String(b.action || ''), { quien: perfil.name || null, nota: b.nota, ahora: new Date().toISOString() })
      if ('error' in r) return res.status(409).json({ error: r.error })
      // Sólo si nadie la cambió en el medio (otra compu).
      const { data: hecha, error: e2 } = await sb.from('alertas').update(r.cambios).eq('id', id).eq('estado', alerta.estado).select(CAMPOS)
      if (e2) throw e2
      if (!hecha || !hecha.length) return res.status(409).json({ error: 'La alerta cambió recién: volvé a cargar.' })
      return res.status(200).json({ ok: true, alerta: hecha[0] })
    }
    return res.status(405).json({ error: 'Método no permitido.' })
  } catch (e) {
    if (sinTabla(e)) return falta()
    console.error('[alertas]', e)
    return res.status(500).json({ error: e instanceof Error ? e.message : String(e?.message || e) })
  }
}
