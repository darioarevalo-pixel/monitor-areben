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
 * marcas van a la tabla `alertas` (base de BDI) con su propio `tipo`, «sin aviso»: ⛔ es una alerta de Administración. ⛔ Mueve plata.
 * Stock: `ajustarNoEncontrado`, lo que faltó sale del DEPÓSITO cuando se cambia, elimina o cancela con «Sin stock» (`seAjustan`).
 */
import { createClient } from '@supabase/supabase-js'
import { cfgDeMarca } from './_recepciones-base.js'
import { LINEAS_DE } from './_erp-cambio-envio-plata.js'
import { claveMarcas, conMarca, DESDE_INCIDENCIA, incidenciaDe, pedidosConFaltantes, REF_AJUSTE_NO_ENCONTRADO, seAjustan, TIPO_MARCAS } from '../lib/erp/no-encontrado.core.js'
import { NO_CIERRAN, VIVAS } from '../lib/alertas/core.core.js'
import { depositosEnMotor } from '../lib/reposicion/armado.core.js'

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

/**
 * La incidencia abierta con lo que el sistema dice que hay en el Depósito (`en_deposito`) de cada producto que falta. Lo que ya se CONTÓ
 * después de faltar (la alerta «No encontrado» cerrada, o un ajuste ahí) va null: si apareció, ⛔ se descuenta. Tira si ⛔ se puede leer.
 */
async function conDeposito(marca, incidencia, venta, deps) {
  if (incidencia?.estado !== 'abierta') return incidencia
  const faltan = incidencia.productos.filter((p) => p.estado === 'falta'), [deposito] = depositosEnMotor(marca, 'llevar')
  const es = (p) => (x) => Number(x.product_id) === p.product_id && Number(x.size_id) === p.size_id
  const { data, error } = await base('bdi', deps).from('alertas').select('estado, resuelta_en, datos').eq('tipo', 'no-encontrado').eq('store', marca).in('datos->>pid', faltan.map((p) => String(p.product_id)))
  if (error) throw new Error(error.message)
  const cerradas = (data ?? []).filter((a) => a.datos?.lado !== 'local' && !VIVAS.includes(a.estado) && a.resuelta_en).map((a) => ({ product_id: a.datos.pid, size_id: a.datos.sid, en: a.resuelta_en }))
  const r = await deps.conMotor(marca, 'No encontrado · Depósito', async (pg) => {
    const p = [venta.tienda, deposito, faltan.map((x) => x.product_id), faltan.map((x) => x.size_id)]
    return {
      hay: (await pg.query(`select product_id::text, size_id::text, sum(cantidad)::int as n from stock_movimiento where linea = $1 and deposito = $2
        and (product_id, size_id) in (select * from unnest($3::bigint[], $4::bigint[])) group by product_id, size_id`, p)).rows,
      ajustes: (await pg.query(`select r.product_id::text, r.size_id::text, max(a.resuelto_en) as en from stock_ajuste a join stock_ajuste_renglon r on r.ajuste_id = a.id
        where a.linea = $1 and a.deposito = $2 and a.estado = 'aplicado' and a.motivo <> all($5::text[]) and not starts_with(coalesce(a.ref, ''), $6)
          and (r.product_id, r.size_id) in (select * from unnest($3::bigint[], $4::bigint[])) group by r.product_id, r.size_id`, [...p, NO_CIERRAN, REF_AJUSTE_NO_ENCONTRADO])).rows,
    }
  })
  if (!r?.hay) throw new Error(r?.error ?? 'sin conexión')
  const contado = (p) => [...cerradas, ...r.ajustes].filter(es(p)).some((x) => new Date(x.en) > new Date(p.falto_en))
  return { ...incidencia, deposito, productos: incidencia.productos.map((p) => (p.estado === 'falta' ? { ...p, en_deposito: contado(p) ? null : r.hay.find(es(p))?.n ?? 0 } : p)) }
}

/** El ajuste automático en el Depósito, después de cambiar o cancelar. Lo hecho ya está: si falla ⛔ tira, y queda «Verificar stock». */
export async function ajustarNoEncontrado({ marca, linea, incidencia, salen, usuario, ref, detalle }, deps) {
  const faltan = seAjustan(incidencia, salen)
  if (!faltan.length) return null
  try {
    const r = await deps.conMotor(marca, 'No encontrado · ajuste', async (db) => {
      const { descontarSinStock } = await import('../motor/stock/sin-stock.mjs')
      return descontarSinStock(db, { linea, deposito: incidencia.deposito, usuario: usuario || 'monitor', ref: `${REF_AJUSTE_NO_ENCONTRADO}${ref}`.slice(0, 120), detalle, pedido: null, faltan })
    })
    if (!r?.ok) throw new Error(r?.error?.mensaje ?? r?.error ?? 'sin respuesta')
    return r.ajuste ? { numero: Number(r.ajuste.numero), deposito: incidencia.deposito } : null
  } catch (e) {
    console.error(`[erp] no-encontrado: ajuste ${ref}`, e?.message ?? e)
    return { error: 'No se pudo hacer el ajuste.' }
  }
}

/** Para la ficha. Si ⛔ se puede leer, nada: la ficha ⛔ se rompe. */
export async function noEncontradoDe({ marca, id }, deps) {
  if (!vale(marca, id)) return null
  try {
    const { incidencia, venta } = await leer({ marca, id }, deps)
    // Sin el stock del Depósito la tarjeta sirve igual: sólo ⛔ se muestra el ajuste.
    return await conDeposito(marca, incidencia, venta, deps).catch((e) => { console.error('[erp] no-encontrado: Depósito', e?.message ?? e); return incidencia })
  } catch (e) {
    console.error('[erp] no-encontrado: ficha', e?.message ?? e)
    return null
  }
}

/** Para «Sin stock» (cambiar o cancelar): la incidencia o tira. Ahí ⛔ se adivina: de eso depende si se ajusta el stock. */
export async function incidenciaParaStock({ marca, id }, deps) {
  if (!vale(marca, id)) return null
  const { incidencia, venta } = await leer({ marca, id }, deps)
  return conDeposito(marca, incidencia, venta, deps)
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
    return { incidencia: await noEncontradoDe({ marca, id }, deps) }
  } catch (e) {
    console.error(`[erp] ${accion}`, e?.message ?? e)
    return mal('No se pudo: volvé a intentar.', 500)
  }
}
