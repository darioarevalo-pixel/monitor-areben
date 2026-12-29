/**
 * «PRODUCTO NO ENCONTRADO» de un pedido, en la ficha de la venta y en Posventa (Bruno 29-dic-2026; maqueta
 * https://claude.ai/artifact/GnSR6WsB4oi6w1i2bJzmUS). ⛔ Archivo `_`: NO es una ruta; lo monta `api/_erp.js`.
 *
 *   GET  ?recurso=erp&vista=venta-extra&…                                   suma `noEncontrado` a la ficha
 *   GET  ?recurso=erp&vista=posventa&…                                      suma las abiertas a «Para revisar»
 *   POST { accion: 'no-encontrado-encontrado', marca, ventaId, variante }   «Marcar encontrado»
 *   POST { accion: 'no-encontrado-avisada', marca, ventaId }                «Marcar avisado»
 *
 * 🔑 La incidencia se CALCULA (`lib/erp/no-encontrado.core.js`): las preparaciones cerradas de la marca (`repo_armado`) contra la venta. Las
 * marcas van a la tabla `alertas` (base de BDI) con su propio `tipo`, «sin aviso»: ⛔ es una alerta de Administración. ⛔ Mueve stock ni plata.
 */
import { createClient } from '@supabase/supabase-js'
import { cfgDeMarca } from './_recepciones-base.js'
import { LINEAS_DE } from './_erp-cambio-envio-plata.js'
import { claveMarcas, conMarca, DESDE_INCIDENCIA, incidenciaDe, pedidosConFaltantes, TIPO_MARCAS } from '../lib/erp/no-encontrado.core.js'

export const ACCIONES_NO_ENCONTRADO = ['no-encontrado-encontrado', 'no-encontrado-avisada']
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const mal = (error, status = 400) => ({ status, error })
/** Posventa mira las preparaciones de estos días: un pedido que sigue sin armar después de eso ⛔ se resuelve por acá. */
const DIAS = 60

const base = (marca, deps) => {
  const { url, key } = cfgDeMarca(marca)
  if (!url || !key) throw new Error(`faltan credenciales de Supabase (${marca})`)
  return (deps.supabase ?? createClient)(url, key)
}

/** Las preparaciones cerradas: las que llevan ese pedido, o (sin `pedido`) las de los últimos DIAS. */
async function armadosDe(marca, { tienda, pedido } = {}, deps) {
  const desde = pedido ? DESDE_INCIDENCIA : [DESDE_INCIDENCIA, new Date((deps.ahora ?? Date.now()) - DIAS * 86_400_000).toISOString()].sort()[1]
  let q = base(marca, deps).from('repo_armado').select('id, linea, sentido, pedido, faltantes, escaneos, cerrado_en').eq('estado', 'transferido').eq('sentido', 'llevar').gte('cerrado_en', desde)
  if (pedido) q = q.eq('linea', tienda).contains('pedido', JSON.stringify([{ nros: [pedido] }]))
  const { data, error } = await q.order('cerrado_en', { ascending: false }).limit(500)
  if (error) throw new Error(error.message)
  return data ?? []
}

async function marcasDe(claves, deps) {
  if (!claves.length) return new Map()
  const { data, error } = await base('bdi', deps).from('alertas').select('clave, datos, historial').eq('tipo', TIPO_MARCAS).in('clave', claves)
  if (error) throw new Error(error.message)
  return new Map((data ?? []).map((a) => [a.clave, a]))
}

const SQL_VENTA = `select v.id::text, v.numero::int, v.marca, v.estado, v.ocurrida_en, o.tienda, o.numero::int as pedido, o.estado as estado_tn, c.nombre as cliente,
    a.anulada_en, a.usuario as anulada_por,
    (select jsonb_agg(jsonb_build_object('product_id', l.product_id, 'size_id', l.size_id,
        'quedan', l.cantidad + coalesce((select sum(d.cantidad) from venta_linea d where d.linea_origen_id = l.id), 0))) from venta_linea l where l.venta_id = v.id and l.cantidad > 0) as lineas,
    (select jsonb_build_object('en', k.creada_en, 'usuario', k.usuario, 'entra', exists(select 1 from venta_correccion_renglon r join venta_linea l on l.id = r.venta_linea_id where r.correccion_id = k.id and l.cantidad > 0))
      from venta_correccion k where k.venta_id = v.id and k.tipo = 'productos' order by k.creada_en desc limit 1) as cambio
  from venta v join tn_orden o on v.origen = 'tn' and v.origen_ref = o.tienda || ':' || o.tn_id::text
    left join cliente c on c.id = v.cliente_id left join venta_anulacion a on a.venta_id = v.id`

/** La venta y su incidencia (o null). Tira si algo ⛔ se puede leer: quien llama decide qué hacer. */
async function leer({ marca, id }, deps) {
  const v = await deps.conMotor(marca, 'No encontrado · venta', async (pg) => (await pg.query(`${SQL_VENTA} where v.id = $1 and v.marca = any($2)`, [id, LINEAS_DE[marca]])).rows[0] ?? null)
  if (v?.error) throw new Error(v.error)
  if (!v) return { venta: null, incidencia: null }
  const caso = pedidosConFaltantes(await armadosDe(marca, { tienda: v.tienda, pedido: v.pedido }, deps)).get(`${v.tienda}:${v.pedido}`)
  if (!caso) return { venta: v, incidencia: null }
  const previa = (await marcasDe([claveMarcas(v.tienda, v.pedido)], deps)).get(claveMarcas(v.tienda, v.pedido)) ?? null
  return { venta: v, caso, previa, incidencia: incidenciaDe(caso, v, previa?.datos ?? null) }
}

const vale = (marca, id) => Object.hasOwn(LINEAS_DE, marca) && UUID.test(String(id || ''))

/** Para la ficha. Si ⛔ se puede leer, nada: la ficha ⛔ se rompe. */
export async function noEncontradoDe({ marca, id }, deps) {
  if (!vale(marca, id)) return null
  try {
    return (await leer({ marca, id }, deps)).incidencia
  } catch (e) {
    console.error('[erp] no-encontrado: ficha', e?.message ?? e)
    return null
  }
}

/** Para «Sin stock» (cambiar o cancelar): la incidencia o tira. Ahí ⛔ se adivina: de eso depende si se ajusta el stock. */
export async function incidenciaParaStock({ marca, id }, deps) {
  return vale(marca, id) ? (await leer({ marca, id }, deps)).incidencia : null
}

/** Las abiertas de la marca, para Posventa › Para revisar: `[{ incidencia, venta }]`. Tira si ⛔ se puede leer. */
export async function noEncontradosAbiertos(marca, deps) {
  const casos = pedidosConFaltantes(await armadosDe(marca, {}, deps))
  const lista = [...casos.values()].filter((c) => LINEAS_DE[marca].includes(c.tienda))
  if (!lista.length) return []
  const ventas = await deps.conMotor(marca, 'No encontrado · abiertas', async (pg) => (await pg.query(
    `${SQL_VENTA} join unnest($1::text[], $2::bigint[]) as p(tienda, numero) on p.tienda = o.tienda and p.numero = o.numero where v.estado <> 'anulada'`,
    [lista.map((c) => c.tienda), lista.map((c) => c.pedido)])).rows)
  if (!Array.isArray(ventas)) throw new Error(ventas?.error ?? 'sin conexión')
  const marcas = await marcasDe(lista.map((c) => claveMarcas(c.tienda, c.pedido)), deps)
  return ventas.map((v) => ({ venta: v, incidencia: incidenciaDe(casos.get(`${v.tienda}:${v.pedido}`), v, marcas.get(claveMarcas(v.tienda, v.pedido))?.datos ?? null) }))
    .filter((x) => x.incidencia?.estado === 'abierta')
}

/** «Marcar encontrado» y «Marcar avisado». */
export async function accionNoEncontrado({ accion, body, usuario }, deps) {
  const marca = String(body?.marca || ''), id = String(body?.ventaId || '')
  if (!vale(marca, id)) return mal('Venta inválida')
  try {
    const { venta, previa, incidencia } = await leer({ marca, id }, deps)
    if (incidencia?.estado !== 'abierta') return mal('Ya está resuelto: volvé a abrir la venta.', 409)
    const variante = accion === 'no-encontrado-encontrado' ? String(body.variante || '') : null
    if (variante != null && !incidencia.productos.some((p) => p.linea_id === variante && p.estado === 'falta')) return mal('Ese producto ya no falta: volvé a abrir la venta.', 409)
    const fila = conMarca(previa, { tienda: venta.tienda, store: marca, pedido: venta.pedido, accion, variante, usuario, ahora: new Date(deps.ahora ?? Date.now()).toISOString() })
    const { error } = await base('bdi', deps).from('alertas').upsert(fila, { onConflict: 'clave' })
    if (error) throw new Error(error.message)
    return { incidencia: (await leer({ marca, id }, deps)).incidencia }
  } catch (e) {
    console.error(`[erp] ${accion}`, e?.message ?? e)
    return mal('No se pudo: volvé a intentar.', 500)
  }
}
