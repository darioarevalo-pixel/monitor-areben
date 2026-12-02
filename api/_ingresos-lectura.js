// Lee las OC de la API de Ingresos y las guarda como si hubiera llegado el aviso. Qué traduce y por qué: lib/recepciones/lectura.core.js.
//
//   GET ?recurso=ingresos-lectura&tarea=leer         → { ok, marcas } (el cron de vercel.json, cada hora: Bruno, 3-nov, «no hay ingresos todos los días»)
//   GET ?recurso=ingresos-lectura&tarea=leer&seco=1  → lo mismo, sin escribir: dice qué leería
//   GET ?recurso=ingresos-lectura&tarea=costos         → costo y tipo de ingreso (el cron de cada hora; motor `lib/conexion.mjs`). Los costos se
//                                                         escriben sólo desde el corte de la marca (`costoIngresosManda`)
//   GET ?recurso=ingresos-lectura&tarea=costos&seco=1  → qué cargaría, sin escribir nada: es lo que se mira antes de un corte
//
// Cada vuelta anota cómo salió en `conexion_lectura` (motor sql/074): de ahí avisa el vigía si el token se rechaza, vence o no se lee.
//
// ⛔ Archivo `_`: NO es una ruta, entra por `api/datos.js`. Sin sesión: lo llama el cron y se defiende con `CRON_SECRET`.
// 🔴 El token va sólo en la cabecera y ⛔ se sigue una redirección: se lo llevaría a otro host.
import { createClient } from '@supabase/supabase-js'
import { cfgDelMonitor } from './_recepciones-base.js'
import { procesarEvento } from './_recepciones-procesar.js'
import { acomodarAGuardadas, aProcesar, aReleer, contadasDe, desdeDe, desdeConEspera, esFrenadaPorForma, faltaParaEntrar, SOLO_TERMINADAS, eventoDeOc, idDeEvento, idDeRelectura, mismaForma, SE_SACAN_A_MANO, seGuardaSinDuplicar, RELECTURA_DIAS } from '../lib/recepciones/lectura.core.js'
import { normalizarEvento } from '../lib/recepciones/webhook.core.js'
import { configPg } from '../lib/pg.core.js'
import { refrescarStockDeCorte } from './_erp-stock-corte.js'

const BASE = 'https://ingreso2.arebensrl.com/api/ext/v1'
const MARCAS = [
  { store: 'zattia', variable: 'INGRESOS_TOKEN_ZATTIA' },
  { store: 'bdi', variable: 'INGRESOS_TOKEN_BDI' },
]
const ESPERA_MS = 10_000
/**
 * La función tiene 30 s: lo que no entre lo toma la vuelta siguiente, porque se procesa de la más vieja a la más nueva y la hora de lectura es la de la última guardada.
 * 🔴 Con la lectura cada hora pueden llegar varias juntas, y ⛔ se pierde ninguna: sólo tardan una vuelta más (`corto: true`).
 */
const PLAZO_MS = 20_000
const POR_PAGINA = 200
/** La vuelta de costos es más larga: cada una recorre el catálogo entero. Lo que ⛔ entre se repite en la hora siguiente. */
const PLAZO_COSTOS_MS = 25_000
const PG_DE_MARCA = { bdi: 'DATABASE_URL_BDI', zattia: 'DATABASE_URL_ZATTIA' }

async function pedir(ruta, token) {
  const r = await fetch(`${BASE}${ruta}`, {
    redirect: 'manual',
    signal: AbortSignal.timeout(ESPERA_MS),
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'User-Agent': 'AreBenERP/1.0' },
  })
  const cuerpo = await r.json().catch(() => null)
  if (!r.ok) throw Object.assign(new Error(`Ingresos contestó ${r.status}${cuerpo && cuerpo.code ? ` ${cuerpo.code}` : ''}`), { status: r.status, code: cuerpo && cuerpo.code })
  return cuerpo
}

/** Todo el listado desde ese instante. */
async function listar(desde, token) {
  const items = []
  for (let offset = 0; ; offset += POR_PAGINA) {
    const p = await pedir(`/purchase-orders?updated_since=${encodeURIComponent(desde)}&limit=${POR_PAGINA}&offset=${offset}`, token)
    items.push(...(p.items || []))
    if (offset + POR_PAGINA >= (p.total || 0)) return items
  }
}

/** Los productos de Ingresos con el costo confirmado (la misma regla con que se carga el costo, `costoFirme`). Se pide una vez por vuelta y sólo si hace falta. */
async function costosConfirmados(token) {
  const { costoFirme } = await import('../motor/costo-ingresos.mjs')
  const listos = new Set()
  for (let offset = 0; ; offset += POR_PAGINA) {
    const p = await pedir(`/product-costs?limit=${POR_PAGINA}&offset=${offset}`, token)
    for (const c of p.items || []) if (!costoFirme(c).motivo) listos.add(Number(c.product_id))
    if (offset + POR_PAGINA >= (p.total || 0)) return listos
  }
}

async function ultimoLeido(sb, store) {
  const { data, error } = await sb.from('recepcion_evento').select('enviado_en')
    .like('webhook_id', `api:${store}:%`).eq('estado', 'procesado')
    .order('enviado_en', { ascending: false }).limit(1).maybeSingle()
  if (error) throw new Error(`recepcion_evento: ${error.message}`)
  return data ? data.enviado_en : null
}

async function yaProcesados(sb, ids) {
  if (!ids.length) return new Set()
  const { data, error } = await sb.from('recepcion_evento').select('webhook_id, estado, error').in('webhook_id', ids)
  if (error) throw new Error(`recepcion_evento: ${error.message}`)
  // 🔴 Una frenada por forma se vuelve a intentar: el libro puede decir que ya ⛔ duplica. Sin esto, la OC que sigue en el listado
  // (su `updated_at` es posterior al último procesado) ⛔ entra nunca: la relectura la saltea por estar vista (OC-3059/3061/3062, 17-nov).
  return new Set((data || []).filter((f) => f.estado !== 'error' && !esFrenadaPorForma(f)).map((f) => f.webhook_id))
}

async function renglonesGuardados(sb, store, ocId) {
  const { data, error } = await sb.from('recepcion_linea').select('sku, codigo_barras').eq('oc_ref', `${store}:${ocId}`).order('orden')
  if (error) throw new Error(`recepcion_linea: ${error.message}`)
  return data || []
}

/**
 * Las posiciones de esa OC que ya sumaron stock en el libro de su marca (clave `<store>:<oc>:<orden>:…`, ver `lib/fuentes/recepciones.mjs` del motor).
 * Sin base o con un tropiezo ⇒ `null`, y la OC que cambió de forma queda frenada como siempre.
 */
async function posicionesConStock(store, ocId) {
  let db
  try {
    db = await abrirBase(store)
    if (!db) return null
    const { rows } = await db.query(
      `select distinct split_part(clave, ':', 3)::int as orden from stock_movimiento where origen = 'recepcion' and clave like $1`,
      [`${store}:${Number(ocId)}:%`],
    )
    return new Set(rows.map((r) => Number(r.orden)))
  } catch (e) {
    console.error(`[ingresos-lectura] ${store} OC ${ocId}: el libro no contestó (${e.message}); queda frenada`)
    return null
  } finally {
    await db?.end().catch(() => {})
  }
}

/** Si la OC ya guardada se puede pisar: misma forma, o lo que cambia ⛔ había sumado en el libro (`seGuardaSinDuplicar`). */
async function seGuarda(store, ocId, guardadas, lineas) {
  if (seGuardaSinDuplicar(guardadas, lineas, null)) return true
  return seGuardaSinDuplicar(guardadas, lineas, await posicionesConStock(store, ocId), SE_SACAN_A_MANO[`${store}:${Number(ocId)}`])
}

/** La OC que cambió de forma y pisarla duplicaría ⛔ se guarda (ver `seGuardaSinDuplicar`): queda anotada, y como `ignorado` ⛔ se vuelve a pedir. */
async function anotarFrenada(sb, { store, oc, idEvento, payload, motivo }) {
  const { error } = await sb.from('recepcion_evento').upsert({
    webhook_id: idEvento, tipo: payload.type, store, oc_id: oc.id, payload, estado: 'ignorado', error: motivo,
    enviado_en: oc.updated_at, recibido_en: new Date().toISOString(),
  }, { onConflict: 'webhook_id' })
  if (error) throw new Error(`recepcion_evento: ${error.message}`)
  console.error(`[ingresos-lectura] ${store} ${oc.code}: ${motivo}`)
}

/**
 * El evento de una OC con sus renglones acomodados a las posiciones ya guardadas (`acomodarAGuardadas`): un renglón que Ingresos partió por color
 * ⛔ corre a los demás, y lo que ya sumó en el libro conserva su clave.
 */
async function eventoAcomodado(sb, store, oc) {
  const payload = eventoDeOc(oc)
  const guardadas = await renglonesGuardados(sb, store, oc.id)
  if (guardadas.length && !mismaForma(guardadas, payload.data.lineas)) {
    const acomodadas = acomodarAGuardadas(guardadas, payload.data.lineas)
    if (acomodadas) payload.data.lineas = acomodadas
  }
  return { payload, guardadas, norm: normalizarEvento(payload) }
}

async function leerMarca({ sb, store, token, seco, hasta }) {
  // Zattia espera la OC terminada (ver `SOLO_TERMINADAS`): lo que espera ⛔ avanza la hora de lectura, así que se mira siempre unos días para atrás.
  const terminadas = SOLO_TERMINADAS.has(store)
  const leido = desdeDe(await ultimoLeido(sb, store))
  const desde = terminadas ? desdeConEspera(leido) : leido
  const candidatas = aProcesar(await listar(desde, token), { soloTerminadas: terminadas })
  const ya = await yaProcesados(sb, candidatas.map((oc) => idDeEvento(store, oc)))
  const pendientes = candidatas.filter((oc) => !ya.has(idDeEvento(store, oc)))
  const salida = { desde, vistas: candidatas.length, pendientes: pendientes.map((oc) => oc.code), guardadas: [], frenadas: [], esperando: [] }
  let costos = null
  // Los códigos a los que esta vuelta les cambió lo contado: su stock ⛔ espera a la madrugada (`_erp-stock-corte.js`).
  const skus = new Set()
  const anotarSkus = (norm) => { if (norm.ok) for (const l of norm.lineas) if (l.sku && l.cantidad_contada > 0) skus.add(l.sku) }

  for (const resumen of seco ? [] : pendientes) {
    if (Date.now() > hasta) { salida.corto = true; break }
    const oc = await pedir(`/purchase-orders/${resumen.id}`, token)
    // 🔴 Un token de otro negocio guardaría la OC en la marca equivocada.
    if (oc.business?.slug !== store) throw new Error(`el token de ${store} leyó una OC de ${oc.business?.slug}`)
    if (terminadas) {
      costos = costos ?? await costosConfirmados(token)
      const falta = faltaParaEntrar(oc, (p) => costos.has(p))
      if (falta) { salida.esperando.push({ oc: oc.code, ...falta }); continue }
    }
    const idEvento = idDeEvento(store, oc)
    const { payload, guardadas, norm } = await eventoAcomodado(sb, store, oc)
    if (guardadas.length && norm.ok && !(await seGuarda(store, oc.id, guardadas, norm.lineas))) {
      const motivo = `cambió de forma: ${guardadas.length} renglones guardados, ${norm.lineas.length} en Ingresos o con otro SKU. Se deja como estaba, para no duplicar stock.`
      await anotarFrenada(sb, { store, oc, idEvento, payload, motivo })
      salida.frenadas.push({ oc: oc.code, motivo })
      continue
    }
    // Una falla corta la marca: seguir adelantaría la hora de lectura y esta OC ⛔ se volvería a pedir.
    const r = await procesarEvento({ sb, idEvento, payload, enviadoEn: oc.updated_at })
    if (!r.repetido) anotarSkus(norm)
    salida.guardadas.push({ oc: oc.code, ...r })
  }

  // 🔴 Lo que contó menos de lo pedido se vuelve a mirar: BDI confirma antes de contar y `updated_at` ⛔ siempre se mueve (OC-1580: 0 guardadas, 14.185 en la API).
  // Si lo contado es lo mismo, ⛔ se toca nada. Y el libro decide qué hacer: lo de antes de su apertura o del corte de la línea ⛔ lo mueve.
  const lista = await aMirarDeNuevo(sb, store, new Set(candidatas.map((oc) => Number(oc.id))))
  salida.releidas = []
  for (const g of aReleer(lista)) {
    if (Date.now() > hasta) { salida.corto = true; break }
    let oc
    try {
      oc = await pedir(`/purchase-orders/${g.oc_id}`, token)
    } catch (e) {
      // Una OC que ya ⛔ está en Ingresos ⛔ traba al resto: queda como estaba.
      if (e?.status === 404) continue
      throw e
    }
    if (oc.business?.slug !== store) throw new Error(`el token de ${store} leyó una OC de ${oc.business?.slug}`)
    if (contadasDe(oc) === Number(g.unidades_contadas ?? 0)) continue
    const idEvento = idDeRelectura(store, oc)
    salida.releidas.push({ oc: oc.code, antes: Number(g.unidades_contadas ?? 0), ahora: contadasDe(oc) })
    if (seco) continue
    const { payload, guardadas, norm } = await eventoAcomodado(sb, store, oc)
    if (guardadas.length && norm.ok && !(await seGuarda(store, oc.id, guardadas, norm.lineas))) {
      await anotarFrenada(sb, { store, oc, idEvento, payload, motivo: `cambió de forma: ${guardadas.length} renglones guardados, ${norm.lineas.length} en Ingresos o con otro SKU. Se deja como estaba, para no duplicar stock.` })
      salida.frenadas.push({ oc: oc.code })
      continue
    }
    await procesarEvento({ sb, idEvento, payload, enviadoEn: oc.updated_at })
    anotarSkus(norm)
  }
  salida.skus = [...skus]
  return salida
}

/**
 * Las OC de una marca, a pedido («Actualizar Ingresos»): el mismo camino y los mismos frenos que el cron. Devuelve los códigos a los que les cambió lo contado.
 * @param {{ store: 'bdi'|'zattia', token: string, hasta: number }} p
 */
export async function leerOcsDeMarca({ store, token, hasta }) {
  const cfg = cfgDelMonitor()
  if (!cfg.url || !cfg.key) throw new Error('sin credenciales de base')
  return leerMarca({ sb: createClient(cfg.url, cfg.key), store, token, seco: false, hasta })
}

/** Cuántos días se sigue mirando el espejo de una OC: cubre el recálculo que ⛔ contestó a tiempo al importar. */
const DIAS_ESPEJO_OC = 7

/** Los códigos de lo contado en las OC recientes de esa marca. */
async function skusDeOcsRecientes(sb, store) {
  const desde = new Date(Date.now() - DIAS_ESPEJO_OC * 864e5).toISOString()
  const { data: ocs, error } = await sb.from('recepcion_oc').select('id').eq('store', store).gte('confirmada_at', desde)
  if (error) throw new Error(`recepcion_oc: ${error.message}`)
  if (!ocs?.length) return []
  const { data, error: e2 } = await sb.from('recepcion_linea').select('sku, cantidad_contada').in('oc_ref', ocs.map((o) => o.id)).gt('cantidad_contada', 0)
  if (e2) throw new Error(`recepcion_linea: ${e2.message}`)
  return [...new Set((data || []).map((l) => l.sku).filter(Boolean))]
}

/** Lo guardado de esa marca en la ventana de relectura, sin lo que esta vuelta ya vio. */
async function aMirarDeNuevo(sb, store, vistas) {
  const desde = new Date(Date.now() - RELECTURA_DIAS * 864e5).toISOString()
  const { data, error } = await sb.from('recepcion_oc').select('oc_id, unidades_pedidas, unidades_contadas, confirmada_at').eq('store', store).gte('confirmada_at', desde)
  if (error) throw new Error(`recepcion_oc: ${error.message}`)
  return (data || []).filter((o) => !vistas.has(Number(o.oc_id)))
}

/**
 * Las OC que cambiaron y ⛔ se guardaron (`seGuardaSinDuplicar`), de los últimos días: el aviso. Se relee cada vuelta porque la lectura se anota entera: sin esto la alerta se cerraría a los 5 min.
 * ⛔ se pudo cambiar la clave a id de línea sin riesgo de duplicar (ver el PENDIENTES): queda frenada, y alguien la mira.
 */
const DIAS_AVISO_FRENADA = 14
async function frenadasDe(sb, store) {
  const desde = new Date(Date.now() - DIAS_AVISO_FRENADA * 864e5).toISOString()
  const { data, error } = await sb.from('recepcion_evento').select('oc_id, payload, recibido_en').eq('store', store).eq('estado', 'ignorado').like('error', 'cambió de forma%').gte('recibido_en', desde)
  if (error) throw new Error(`recepcion_evento: ${error.message}`)
  if (!data?.length) return []
  // La OC que se volvió a guardar DESPUÉS de frenarse ya ⛔ está frenada: si no, el aviso seguiría 14 días por las frenadas viejas.
  const refs = [...new Set(data.map((e) => `${store}:${e.oc_id}`))]
  const { data: guardadas, error: e2 } = await sb.from('recepcion_oc').select('id, actualizado_en').in('id', refs)
  if (e2) throw new Error(`recepcion_oc: ${e2.message}`)
  const guardadaEn = new Map((guardadas || []).map((o) => [o.id, Date.parse(o.actualizado_en || '') || 0]))
  const siguen = data.filter((e) => Date.parse(e.recibido_en || '') > (guardadaEn.get(`${store}:${e.oc_id}`) ?? 0))
  return [...new Set(siguen.map((e) => e.payload?.data?.orden_compra?.label ?? `#${e.oc_id}`))]
}

/** La base del motor de una marca. Sin la variable ⇒ `null`. */
async function abrirBase(marca) {
  const conexion = process.env[PG_DE_MARCA[marca]]
  if (!conexion) return null
  const { default: pg } = await import('pg')
  const db = new pg.Client({ ...configPg(conexion), connectionTimeoutMillis: 5000, statement_timeout: 15000 })
  await db.connect()
  return db
}

/** Anota cómo salió la lectura de las OC y hasta cuándo sirve el token. 🔴 Un tropiezo acá ⛔ afecta a la lectura: lo que importa ya se guardó. */
async function anotarLaLectura({ store, token, error, frenadas = [] }) {
  let control
  try {
    control = await abrirBase('bdi')
    if (!control) return
    const { anotarLectura, mirarToken } = await import('../motor/conexion.mjs')
    let falla = error
    let vence
    try { vence = (await mirarToken(store, { token })).vence } catch (e) { falla = falla || e }
    await anotarLectura(control, { sistema: 'ingresos', negocio: store, ok: !falla, status: falla ? falla.status ?? null : 200, code: falla ? falla.code ?? 'sin_respuesta' : frenadas.length ? 'oc_frenada' : null, detalle: !falla && frenadas.length ? `Sin guardar: ${frenadas.join(', ')}. Cambiaron en Ingresos: revisar a mano.` : null, vence })
  } catch (e) {
    if (e?.code !== '42P01') console.error(`[ingresos-lectura] ${store}: no se pudo anotar la lectura (${e?.code ?? 'sin código'})`)
  } finally {
    if (control) await control.end().catch(() => {})
  }
}

/** Costo y tipo de ingreso de una marca: el corte decide si se escribe. */
async function costosDeMarca({ store, token, seco, hasta }) {
  const control = await abrirBase('bdi')
  if (!control) return { error: 'falta la conexión del motor' }
  const db = store === 'bdi' ? control : await abrirBase(store)
  try {
    if (!db) return { error: 'falta la conexión del motor' }
    const [{ correrCostos }, { costoIngresosManda, leerCortes }] = await Promise.all([import('../motor/conexion.mjs'), import('../motor/llave-corte.mjs')])
    const manda = costoIngresosManda(store, await leerCortes(db), process.env)
    return await correrCostos({ control, db, negocio: store, token, manda, seco, hasta })
  } finally {
    await control.end().catch(() => {})
    if (db && db !== control) await db.end().catch(() => {})
  }
}

export default async function handler(req, res) {
  const tarea = String((req.query || {}).tarea || '')
  if (req.method !== 'GET' || !['leer', 'costos'].includes(tarea)) {
    return res.status(400).json({ error: 'Sólo GET con tarea=leer o tarea=costos (lo llama el cron).' })
  }
  const esperado = process.env.CRON_SECRET || ''
  if (!esperado) return res.status(503).json({ error: 'La lectura no está configurada (CRON_SECRET).' })
  if (String(req.headers.authorization || '') !== `Bearer ${esperado}`) return res.status(401).json({ error: 'no autorizado' })

  const seco = String((req.query || {}).seco || '') === '1'
  if (tarea === 'costos') {
    const hastaCostos = Date.now() + PLAZO_COSTOS_MS
    const marcas = {}
    let fallo = false
    for (const { store, variable } of MARCAS) {
      const token = process.env[variable]
      if (!token) { marcas[store] = { sinToken: true }; continue }
      try {
        marcas[store] = await costosDeMarca({ store, token, seco, hasta: hastaCostos })
      } catch (e) {
        marcas[store] = { error: e?.code ?? 'falló la base' }
      }
      if (marcas[store].error) { fallo = true; console.error(`[ingresos-lectura] costos ${store}: ${marcas[store].error}`) }
    }
    return res.status(fallo ? 502 : 200).json({ ok: !fallo, seco, marcas })
  }

  const cfg = cfgDelMonitor()
  if (!cfg.url || !cfg.key) return res.status(503).json({ error: 'sin credenciales de base' })
  const sb = createClient(cfg.url, cfg.key)
  const hasta = Date.now() + PLAZO_MS

  const marcas = {}
  let fallo = false
  for (const { store, variable } of MARCAS) {
    const token = process.env[variable]
    if (!token) { marcas[store] = { sinToken: true }; continue }
    try {
      marcas[store] = await leerMarca({ sb, store, token, seco, hasta })
      if (!seco) await anotarLaLectura({ store, token, frenadas: await frenadasDe(sb, store) })
      // Desde el corte, lo que entró ⛔ espera a la madrugada. Recalcula si esta vuelta trajo algo; si ⛔, sólo repasa el espejo de las OC recientes. Sin corte, ⛔ hace nada. Un tropiezo acá ⛔ tira la lectura: lo importante ya se guardó.
      if (!seco) {
        try {
          const trajo = marcas[store].skus.length > 0
          marcas[store].stock = await refrescarStockDeCorte({ marca: store, skus: [...new Set([...marcas[store].skus, ...await skusDeOcsRecientes(sb, store)])], recalcular: trajo, espera: 6_000 })
        } catch (e) {
          console.error(`[ingresos-lectura] ${store}: el stock no se refrescó (${e?.message ?? 'error'})`)
        }
      }
    } catch (e) {
      fallo = true
      marcas[store] = { error: String((e && e.message) || e).slice(0, 300) }
      console.error(`[ingresos-lectura] ${store}: ${marcas[store].error}`)
      if (!seco) await anotarLaLectura({ store, token, error: e })
    }
  }
  // Una marca caída contesta 502: queda en los logs de Vercel, y la otra igual se leyó.
  return res.status(fallo ? 502 : 200).json({ ok: !fallo, seco, marcas })
}
