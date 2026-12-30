/**
 * POSVENTA en Areben Gestión (Bruno 21-dic-2026; maqueta https://claude.ai/artifact/RhE5QPUjgGuvmYgu7tTMyc). ⛔ Archivo `_`: NO es una ruta;
 * lo monta `api/_erp.js`, que ya pidió el permiso (`posventa-ver` para leer, `posventa-cargar` para cargar, el código y los productos, `posventa` para cerrar).
 *
 *   GET  ?recurso=erp&vista=posventa&marca=…[&leer=1]   las incidencias abiertas; con `leer`, antes le pregunta al Correo por las que lo piden
 *   GET  ?recurso=erp&vista=posventa&marca=…&cerradas=1  lo que terminó en los últimos DIAS_CERRADAS días (pestaña «Cerradas», Bruno 21-dic)
 *   POST { accion: 'posventa-cargar', marca, linea?, ref, envio, tipo?, transporte, codigo?, sin_codigo?, pedido?, cliente?, proveedor?, producto?,
 *          motivo?, nota?, responsable }
 *   POST { accion: 'posventa-codigo', marca, id, ref, codigo }
 *   POST { accion: 'posventa-cerrar', marca, id, ref, cierre, nota? }
 *   POST { accion: 'posventa-productos', marca, id, ref, venta_id, productos: [{ linea_id }] }   los productos de una que se cargó sin ellos
 *
 * Guarda el MOTOR (`motor/posventa/incidencia.mjs`, sql/123). El Correo se lee acá (consulta pública, la misma de Seguimiento de envíos) y la
 * lectura se le pasa al motor. ⛔ Mueve stock ni plata: la que tiene productos se recibe escaneando (`api/_erp-posventa-recibir.js`).
 */
import { createClient } from '@supabase/supabase-js'
import { conLectura, cuerpoCorreo, DIAS_CERRADAS, filaDeCambioCerrado, filaDeDevolucionCerrada, filaDeDiferencia, filaDeDiferenciaCerrada, filaDeFalla, filaDeFallaCerrada, filaDeIncidenciaCerrada, filaDeNoEncontrado, filaDeReclamo, filaDeReclamoCerrado, filaDeReclamoTercero, filasDeCambio, HORAS_LECTURA, lecturaDelCorreo, pideLectura } from '../lib/erp/posventa.core.js'
import { ESTADOS_ABIERTOS } from '../lib/reclamos/casos.core.js'
import { enlaceAndreani } from '../motor/posventa/incidencia.core.mjs'
import { LINEAS_DE } from './_erp-cambio-envio-plata.js'
import { filaDeDevolucion } from '../lib/erp/devolucion.core.js'
import { pendientesDe } from '../lib/erp/recibir.core.js'
import { cfgFor } from './_reclamos.js'
import { noEncontradosAbiertos } from './_erp-no-encontrado.js'

export const ACCIONES_POSVENTA = ['posventa-cargar', 'posventa-codigo', 'posventa-cerrar', 'posventa-productos']
export const MARCAS_POSVENTA = ['bdi', 'zattia']
const CORREO = 'https://www.correoargentino.com.ar/sites/all/modules/custom/ca_forms/api/wsFacade.php'
/** Por pedido, a lo sumo estas lecturas del Correo, de a tantas a la vez: la pantalla ⛔ espera más de ~10 s. */
const LECTURAS_POR_PEDIDO = 24
const A_LA_VEZ = 6

const mal = (error, status = 400, codigo) => ({ status, error, ...(codigo ? { codigo } : {}) })
const delMotor = (r) => mal(`${String(r.error.mensaje).replace(/\.$/, '')}.`, r.error.codigo === 'NO_ENCONTRADA' ? 404 : r.error.codigo === 'ENTRADA_INVALIDA' ? 400 : 409, r.error.codigo)

/** Lo que va a la pantalla: la incidencia y, si es de Andreani, su página. */
const paraPantalla = (i) => ({ ...i,
  // Recibida en parte (sql/133): se muestra lo que falta.
  ...(i.recepciones?.length && i.lineas?.length ? { producto: pendientesDe(i.lineas, i.recepciones).map((l) => l.nombre).join(' · ') || i.producto } : {}),
  andreani: i.transporte === 'andreani' ? enlaceAndreani(i.codigo) : null })

/** La historia de un código en el Correo, o null (no lo encuentra, no contestó o cambió la página). */
export async function preguntarAlCorreo(codigo, { fetch: f = fetch, ahora = Date.now() } = {}) {
  const body = cuerpoCorreo(codigo)
  if (!body) return null
  try {
    const r = await f(CORREO, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'X-Requested-With': 'XMLHttpRequest', 'User-Agent': 'Mozilla/5.0' },
      body,
      signal: AbortSignal.timeout(8000),
    })
    if (!r.ok) return null
    return lecturaDelCorreo(await r.text(), ahora)
  } catch {
    return null
  }
}

async function enTandas(items, n, fn) {
  const out = []
  for (let i = 0; i < items.length; i += n) out.push(...(await Promise.all(items.slice(i, i + n).map(fn))))
  return out
}

// ── PARTE 2: lo que ya existe en otras pantallas (⛔ se guarda acá; cada fila abre su pantalla) ──

/** El pedido de Tienda Nube y la clienta de cada venta (para agrupar con lo demás del mismo pedido). */
const SQL_DE_VENTAS = `select v.id::text, v.numero::int as numero, v.ocurrida_en, o.numero::text as pedido, c.nombre as cliente
  from venta v left join cliente c on c.id = v.cliente_id
  left join tn_orden o on v.origen = 'tn' and o.tienda = split_part(v.origen_ref, ':', 1) and o.tn_id::text = split_part(v.origen_ref, ':', 2)
  where v.id = any($1::uuid[])`
/** Los cambios con envío en curso. Las columnas nuevas, por `to_jsonb` (como el motor): una base sin la 121 ⛔ se cae. */
const SQL_CAMBIOS_EN_CURSO = `select c.id::text, c.venta_id::text, c.marca, c.motivo, c.camino, c.transporte, c.creado_en, to_jsonb(c) as j,
    (select coalesce(jsonb_agg(jsonb_build_object('lado', l.lado, 'n', l.n, 'cantidad', l.cantidad, 'nombre', l.nombre) order by l.lado desc, l.n), '[]') from cambio_envio_linea l where l.cambio_id = c.id) as lineas
  from cambio_envio c where c.estado = 'en_curso' and not coalesce((to_jsonb(c)->>'prueba')::boolean, false) and c.marca = any($1)`

/** La plata a devolver de un «Cambiar producto» (sql/105): lo mismo que Ventas › Pendientes, con lo que salió. */
const SQL_DIFERENCIAS = `select d.venta_id::text, d.marca, (-d.pendiente)::float as monto, d.cambio_en, d.pide_plata_en, c.motivo, c.usuario,
    (select coalesce(jsonb_agg(concat_ws(' · ', p.nombre, v.talle) order by l.n), '[]') from venta_correccion_renglon r join venta_linea l on l.id = r.venta_linea_id
      left join producto p on p.id = l.product_id left join variante v on v.product_id = l.product_id and v.size_id = l.size_id where r.correccion_id = c.id and l.cantidad < 0) as sale
  from venta_diferencia_vigente d cross join lateral (select k.id, k.motivo, k.usuario from venta_correccion k
    where k.venta_id = d.venta_id and k.detalle->>'cambio_tn' = 'true' order by k.creada_en desc, k.id desc limit 1) c
  where d.pendiente < -0.01 and not d.prueba and d.marca = any($1)`

/** Las devoluciones de compras ya recibidas (sql/127), sólo a quien las ve (`veDevolucion`, lo dice `api/_erp.js`). */
const devolucionesDe = async (pg, marcas, cerradas) => {
  const m = await import('../motor/venta/devolucion-compra.mjs')
  return cerradas ? m.devolucionesCerradas(pg, marcas, { dias: DIAS_CERRADAS }) : m.devolucionesAbiertas(pg, marcas)
}
const fecha = (x) => (x ? new Date(x).toISOString() : null)

async function deLaBaseErp(pg, marca, conDevolucion = false) {
  const { hayFallaEnvio, fallasAbiertas, fallasPorDevolver } = await import('../motor/venta/falla-envio.mjs')
  // Las abiertas y las resueltas con plata sin devolver (Bruno 21-dic: «faltan trabajar en esas ordenes»).
  const fallas = (await hayFallaEnvio(pg)) ? [...await fallasAbiertas(pg, LINEAS_DE[marca]), ...await fallasPorDevolver(pg, LINEAS_DE[marca])] : []
  // Los reclamos a terceros abiertos (sql/124, los del redespacho): Zattia trae también los de Stunned.
  const terceros = (await Promise.all(LINEAS_DE[marca].map(async (l) => (await import('../motor/venta/reclamo-tercero.mjs')).reclamosAbiertos(pg, l)))).flat()
  const hayCambios = (await pg.query(`select to_regclass('cambio_envio') is not null as hay`)).rows[0].hay
  const cambios = hayCambios ? (await pg.query(SQL_CAMBIOS_EN_CURSO, [LINEAS_DE[marca]])).rows : []
  // Lo ya recibido de cada cambio (sql/133): el panel muestra sólo lo que falta.
  const recibido = await (await import('../motor/posventa/recepcion.mjs')).recepcionesDe(pg, 'cambio', cambios.map((c) => c.id))
  const hayDiferencias = (await pg.query(`select to_regclass('venta_diferencia_vigente') is not null as hay`)).rows[0].hay
  const diferencias = hayDiferencias ? (await pg.query(SQL_DIFERENCIAS, [LINEAS_DE[marca]])).rows : []
  const ids = [...new Set([...fallas, ...cambios, ...terceros, ...diferencias].map((x) => x.venta_id))]
  const ventas = new Map(ids.length ? (await pg.query(SQL_DE_VENTAS, [ids])).rows.map((v) => [v.id, v]) : [])
  const deVenta = (id) => { const v = ventas.get(id); return { pedido: v?.pedido ?? null, cliente: v?.cliente ?? null, venta_numero: v?.numero ?? null, venta_cuando: v?.ocurrida_en ? new Date(v.ocurrida_en).toISOString() : null } }
  return [
    ...fallas.map((f) => filaDeFalla({ ...f, ...deVenta(f.venta_id) })),
    // La DEVOLUCIÓN trae su pedido y su clienta (Bruno 21-dic: abre la MISMA ficha de la venta).
    ...(conDevolucion ? (await devolucionesDe(pg, LINEAS_DE[marca], false)).map((d) => filaDeDevolucion({ ...d, creado_en: fecha(d.creado_en), venta_cuando: fecha(d.venta_cuando) })) : []),
    ...diferencias.map((d) => filaDeDiferencia({ ...d, cambio_en: fecha(d.cambio_en), ...deVenta(d.venta_id) })),
    ...terceros.map((r) => filaDeReclamoTercero({ ...r, ...deVenta(r.venta_id), pedido: r.pedido ?? deVenta(r.venta_id).pedido })),
    ...cambios.flatMap(({ j, lineas, ...c }) => filasDeCambio({ ...c, ...deVenta(c.venta_id), numero: j.numero ?? null, en_local_en: j.en_local_en ?? null, seguimiento: j.seguimiento ?? null, seguimiento_vuelta: j.seguimiento_vuelta ?? null,
      redespacho_motivo: j.detalle?.redespacho?.motivo ?? null, salio_en: j.salio_en ?? null, preparado_en: j.preparado_en ?? null, vuelta_desde: j.vuelta_desde ?? null, recibido_en: j.recibido_en ?? null, no_volvio_en: j.no_volvio_en ?? null,
      sale: lineas.filter((l) => l.lado === 'sale'), entra: lineas.filter((l) => l.lado === 'entra'), recepciones: recibido.get(c.id) ?? [] })),
    // ⛔ Stock › Pedidos cancelados › A recibir (Bruno 21-dic, tarde: «habria que ver todos esos pedidos cancelados, pero no que esten
    // ahi, pq sino ensucian la vista»): se revisan en Stock, ⛔ en el panel. `filaDeARecibir` y la ventana quedan por si vuelven.
  ]
}

// ── CERRADAS (Bruno 21-dic: «si estan cerradas tambien esta bueno el historial, que va a servir para el futuro panel de estadisticas») ──

const SQL_INCIDENCIAS_CERRADAS = `select i.id::text, i.marca, i.tipo, i.envio, i.estado, i.cierre, i.venta_id::text, i.pedido, i.cliente, i.proveedor, i.producto, i.motivo, i.nota,
    i.responsable, i.transporte, i.codigo, i.sin_codigo, i.usuario, i.creado_en, i.cerrado_en
  from incidencia i where i.marca = any($1) and i.estado = 'cerrada' and not i.prueba and i.cerrado_en >= now() - make_interval(days => $2::int) order by i.cerrado_en desc limit 300`
const SQL_CAMBIOS_CERRADOS = `select c.id::text, c.venta_id::text, c.marca, c.motivo, c.camino, c.transporte, c.creado_en, c.actualizado_en, to_jsonb(c) as j
  from cambio_envio c where c.estado = 'cerrado' and not coalesce((to_jsonb(c)->>'prueba')::boolean, false) and c.marca = any($1)
    and c.actualizado_en >= now() - make_interval(days => $2::int) order by c.actualizado_en desc limit 300`

/** La plata de un «Cambiar producto» ya devuelta o dejada a favor (sql/105), con el cambio que la originó (el último ANTES del cierre). */
const SQL_DIFERENCIAS_CERRADAS = `select x.id::text, x.venta_id::text, x.marca, x.que, x.monto::float, x.monto_lista::float, x.en as cerrado_en, c.creada_en as cambio_en, c.motivo, c.usuario,
    (select coalesce(jsonb_agg(concat_ws(' · ', p.nombre, v.talle) order by l.n), '[]') from venta_correccion_renglon r join venta_linea l on l.id = r.venta_linea_id
      left join producto p on p.id = l.product_id left join variante v on v.product_id = l.product_id and v.size_id = l.size_id where r.correccion_id = c.id and l.cantidad < 0) as sale
  from venta_diferencia x cross join lateral (select k.id, k.creada_en, k.motivo, k.usuario from venta_correccion k
    where k.venta_id = x.venta_id and k.detalle->>'cambio_tn' = 'true' and k.creada_en <= x.en order by k.creada_en desc, k.id desc limit 1) c
  where x.que in ('devolucion', 'saldo') and not x.prueba and x.marca = any($1) and x.en >= now() - make_interval(days => $2::int) order by x.en desc limit 300`

async function cerradasDeLaBaseErp(pg, marca, conDevolucion = false) {
  const { hayFallaEnvio, fallasCerradas } = await import('../motor/venta/falla-envio.mjs')
  const { hayIncidencias } = await import('../motor/posventa/incidencia.mjs')
  const marcas = LINEAS_DE[marca]
  const fallas = (await hayFallaEnvio(pg)) ? await fallasCerradas(pg, marcas, { dias: DIAS_CERRADAS }) : []
  const incidencias = (await hayIncidencias(pg)) ? (await pg.query(SQL_INCIDENCIAS_CERRADAS, [marcas, DIAS_CERRADAS])).rows : []
  const hayCambios = (await pg.query(`select to_regclass('cambio_envio') is not null as hay`)).rows[0].hay
  const cambios = hayCambios ? (await pg.query(SQL_CAMBIOS_CERRADOS, [marcas, DIAS_CERRADAS])).rows : []
  const hayDiferencias = (await pg.query(`select to_regclass('venta_diferencia') is not null as hay`)).rows[0].hay
  const diferencias = hayDiferencias ? (await pg.query(SQL_DIFERENCIAS_CERRADAS, [marcas, DIAS_CERRADAS])).rows : []
  const ids = [...new Set([...fallas, ...cambios, ...diferencias].map((x) => x.venta_id))]
  const ventas = new Map(ids.length ? (await pg.query(SQL_DE_VENTAS, [ids])).rows.map((v) => [v.id, v]) : [])
  const deVenta = (id) => { const v = ventas.get(id); return { pedido: v?.pedido ?? null, cliente: v?.cliente ?? null, venta_numero: v?.numero ?? null, venta_cuando: v?.ocurrida_en ? new Date(v.ocurrida_en).toISOString() : null } }
  return [
    ...diferencias.map((d) => filaDeDiferenciaCerrada({ ...d, ...deVenta(d.venta_id), cambio_en: fecha(d.cambio_en), cerrado_en: fecha(d.cerrado_en) })),
    ...incidencias.map((i) => filaDeIncidenciaCerrada({ ...i, creado_en: new Date(i.creado_en).toISOString(), cerrado_en: i.cerrado_en ? new Date(i.cerrado_en).toISOString() : null })),
    ...fallas.map((f) => filaDeFallaCerrada({ ...f, ...deVenta(f.venta_id), actualizado_en: f.actualizado_en ? new Date(f.actualizado_en).toISOString() : null })),
    ...(conDevolucion ? (await devolucionesDe(pg, marcas, true)).map((d) => filaDeDevolucionCerrada({ ...d, creado_en: fecha(d.creado_en), actualizado_en: fecha(d.actualizado_en), venta_cuando: fecha(d.venta_cuando) })) : []),
    ...cambios.map(({ j, ...c }) => filaDeCambioCerrado({ ...c, ...deVenta(c.venta_id), numero: j.numero ?? null, redespacho_motivo: j.detalle?.redespacho?.motivo ?? null, sale: [], entra: [],
      actualizado_en: c.actualizado_en ? new Date(c.actualizado_en).toISOString() : null })),
  ]
}

/** Los reclamos cerrados o anulados de los últimos DIAS_CERRADAS días (Supabase `devoluciones`). */
async function reclamosCerrados(marca, deps) {
  if (deps.reclamosCerrados) return deps.reclamosCerrados(marca)
  const { url, key } = cfgFor(marca)
  if (!url || !key) return []
  const desde = new Date((deps.ahora ?? Date.now()) - DIAS_CERRADAS * 86_400_000).toISOString()
  const { data, error } = await createClient(url, key).from('devoluciones')
    .select('id, orden_tn, cliente, motivo, estado, compensacion, via_retorno, seguimiento_vuelta, seguimiento_ida, envio_nuevo_estado, retorno_decidido, items, created_at, updated_at')
    .eq('store', marca).in('estado', ['cerrado', 'anulado']).gte('updated_at', desde).order('updated_at', { ascending: false }).limit(300)
  if (error) throw new Error(error.message)
  return (data ?? []).map((r) => filaDeReclamoCerrado(r, marca))
}

/** La pestaña «Cerradas»: todo lo que terminó, lo más nuevo primero. Si una fuente ⛔ se lee, sigue con las demás y lo dice (`faltan`). */
export async function datosPosventaCerradas({ marca }, deps) {
  if (!MARCAS_POSVENTA.includes(marca)) return mal('Todavía no disponible.')
  const faltan = []
  const [erp, rec] = await Promise.all([
    deps.conMotor(marca, 'Posventa · cerradas', (pg) => cerradasDeLaBaseErp(pg, marca, !!deps.conDevolucion)).catch((e) => ({ status: 500, error: e.message })),
    reclamosCerrados(marca, deps).catch(() => null),
  ])
  if (erp?.status) faltan.push('Incidencias, cambios y fallas')
  if (!rec) faltan.push('Reclamos')
  const cerradas = [...(erp?.status ? [] : erp), ...(rec ?? [])].sort((a, b) => String(b.cerrado_en ?? '').localeCompare(String(a.cerrado_en ?? '')))
  return { cerradas: cerradas.map(paraPantalla), faltan }
}

/** Los reclamos abiertos (Supabase `devoluciones` de la marca). */
async function reclamosAbiertos(marca, deps) {
  if (deps.reclamos) return deps.reclamos(marca)
  const { url, key } = cfgFor(marca)
  if (!url || !key) return []
  const { data, error } = await createClient(url, key).from('devoluciones')
    .select('id, orden_tn, cliente, motivo, estado, compensacion, via_retorno, seguimiento_vuelta, seguimiento_ida, envio_nuevo_estado, retorno_decidido, items, created_at')
    .eq('store', marca).in('estado', ESTADOS_ABIERTOS).order('created_at', { ascending: true }).limit(300)
  if (error) throw new Error(error.message)
  return (data ?? []).map((r) => filaDeReclamo(r, marca))
}

/** Lo leído al Correo para las filas de otras pantallas, por código: ⛔ se guarda en la base, vive lo que viva la función. */
const LEIDO = new Map()

/** Las filas de las otras pantallas; si una no se puede leer, el panel sigue con las demás y lo dice (`faltan`). */
async function otrasFuentes(marca, deps) {
  const faltan = []
  const erp = await deps.conMotor(marca, 'Posventa · otras pantallas', (pg) => deLaBaseErp(pg, marca, !!deps.conDevolucion)).catch((e) => ({ status: 500, error: e.message }))
  if (erp?.status) faltan.push('Cambios, fallas y A recibir')
  const [rec, noEnc] = await Promise.all([reclamosAbiertos(marca, deps).catch(() => null),
    (deps.noEncontrados ?? noEncontradosAbiertos)(marca, deps).catch((e) => { console.error('[erp] posventa: no encontrados', e?.message ?? e); return null })])
  if (!rec) faltan.push('Reclamos')
  if (!noEnc) faltan.push('Productos no encontrados')
  const deNoEncontrados = (noEnc ?? []).map(({ incidencia, venta: v }) => filaDeNoEncontrado({ ...incidencia, marca: v.marca, cliente: v.cliente, venta_id: v.id, venta_numero: v.numero, venta_cuando: fecha(v.ocurrida_en) }))
  return { filas: [...(erp?.status ? [] : erp), ...deNoEncontrados, ...(rec ?? [])], faltan }
}

/** Las abiertas de la marca (Zattia trae también Stunned). Con `leer`, antes actualiza las del Correo que hace rato no se leen. */
export async function datosPosventa({ marca, leer = false, prueba = false }, deps) {
  if (!MARCAS_POSVENTA.includes(marca)) return mal('Todavía no disponible.')
  const { hayIncidencias, incidenciasAbiertas, leidaDelCorreo } = await import('../motor/posventa/incidencia.mjs')
  const listar = () => deps.conMotor(marca, 'Posventa · lista', async (pg) => ((await hayIncidencias(pg)) ? { incidencias: await incidenciasAbiertas(pg, marca, { prueba }) } : mal('Todavía no disponible.', 409, 'FALTA_LA_TABLA')))
  const [primera, otras] = await Promise.all([listar(), otrasFuentes(marca, deps)])
  let r = primera
  if (r.status) return r
  const ahora = deps.ahora ?? Date.now()
  const vigente = (x) => x && ahora - x.en < HORAS_LECTURA * 3_600_000
  // Lo de otras pantallas: lo leído hace poco, puesto; con `leer`, lo que falta se le pregunta al Correo (⛔ se guarda).
  let externas = otras.filas.map((f) => (vigente(LEIDO.get(f.codigo)) ? conLectura(f, LEIDO.get(f.codigo).lectura, new Date(LEIDO.get(f.codigo).en).toISOString()) : f))
  if (!leer) return { incidencias: [...r.incidencias.map(paraPantalla), ...externas.map(paraPantalla)], faltan: otras.faltan }
  const pendientes = r.incidencias.filter((i) => pideLectura(i, ahora)).slice(0, LECTURAS_POR_PEDIDO)
  const codigosExternos = [...new Set(externas.filter((f) => f.transporte === 'correo' && cuerpoCorreo(f.codigo) && !f.correo).map((f) => f.codigo))].slice(0, Math.max(0, LECTURAS_POR_PEDIDO - pendientes.length))
  const [leidas, leidosExt] = await Promise.all([
    enTandas(pendientes, A_LA_VEZ, async (i) => ({ i, lectura: await preguntarAlCorreo(i.codigo, { fetch: deps.fetch, ahora }) })),
    enTandas(codigosExternos, A_LA_VEZ, async (codigo) => ({ codigo, lectura: await preguntarAlCorreo(codigo, { fetch: deps.fetch, ahora }) })),
  ])
  for (const { codigo, lectura } of leidosExt) if (lectura) LEIDO.set(codigo, { lectura, en: ahora })
  externas = externas.map((f) => { const x = leidosExt.find((l) => l.codigo === f.codigo && l.lectura); return x ? conLectura(f, x.lectura, new Date(ahora).toISOString()) : f })
  const conLect = leidas.filter((x) => x.lectura)
  if (conLect.length) {
    const leida_en = new Date(ahora).toISOString()
    await deps.conMotor(marca, 'Posventa · Correo', async (pg) => {
      for (const { i, lectura } of conLect) await leidaDelCorreo(pg, { id: i.id, codigo: i.codigo, lectura, leida_en })
    })
    r = await listar()
    if (r.status) return r
  }
  return { incidencias: [...r.incidencias.map(paraPantalla), ...externas.map(paraPantalla)], leidas: pendientes.length + codigosExternos.length, faltan: otras.faltan }
}

/** La línea de la incidencia: en Zattia puede ser Stunned; ⛔ otra. */
const lineaDe = (marca, linea) => (marca === 'zattia' && linea === 'stunned' ? 'stunned' : marca)

export async function accionPosventa({ accion, body, usuario }, deps) {
  const marca = String(body.marca || '')
  if (!MARCAS_POSVENTA.includes(marca)) return mal('Todavía no disponible.')
  const m = await import('../motor/posventa/incidencia.mjs')
  const r = await deps.conMotor(marca, `Posventa · ${accion}`, async (pg) => {
    if (accion === 'posventa-cargar') {
      const { accion: _a, linea, marca: _m, recurso: _r, prueba: _p, ...resto } = body
      return m.cargarIncidencia(pg, { ...resto, marca: lineaDe(marca, linea), usuario })
    }
    // Una incidencia de OTRA base ⛔ se toca desde ésta: el motor la busca por id en la base de la marca.
    const ya = await m.unaIncidencia(pg, String(body.id || '')).catch(() => null)
    if (ya && !(marca === 'zattia' ? ['zattia', 'stunned'] : [marca]).includes(ya.marca)) return { ok: false, error: { codigo: 'NO_ENCONTRADA', mensaje: 'Esa incidencia no existe' } }
    if (accion === 'posventa-productos') return m.ponerProductos(pg, { id: body.id, ref: body.ref, usuario, venta_id: body.venta_id, productos: body.productos })
    if (accion === 'posventa-codigo') return m.codigoDeIncidencia(pg, { id: body.id, ref: body.ref, usuario, codigo: body.codigo })
    return m.cerrarIncidencia(pg, { id: body.id, ref: body.ref, usuario, cierre: body.cierre, nota: body.nota })
  })
  if (r.status) return r
  if (!r.ok) return delMotor(r)
  let inc = r.incidencia
  // Recién cargada o con código nuevo: se lee al Correo ya, así la pantalla dice «El Correo no encuentra ese código» en el momento.
  if (!['posventa-cerrar', 'posventa-productos'].includes(accion) && pideLectura(inc, deps.ahora ?? Date.now())) {
    const lectura = await preguntarAlCorreo(inc.codigo, { fetch: deps.fetch })
    if (lectura) {
      const g = await deps.conMotor(marca, 'Posventa · Correo', async (pg) => {
        await m.leidaDelCorreo(pg, { id: inc.id, codigo: inc.codigo, lectura, leida_en: new Date().toISOString() })
        return { inc: await m.unaIncidencia(pg, inc.id) }
      })
      if (!g.status && g.inc) inc = g.inc
    }
    return { ok: true, ya_existia: r.ya_existia === true, incidencia: paraPantalla(inc), correo: lectura ? 'leido' : 'no-encontrado' }
  }
  return { ok: true, ya_existia: r.ya_existia === true, incidencia: paraPantalla(inc) }
}
