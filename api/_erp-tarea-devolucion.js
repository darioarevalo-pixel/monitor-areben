/**
 * La tarea de Administración de una devolución pendiente (`lib/erp/tarea-devolucion.core.js`). ⛔ Archivo `_`: NO es una ruta.
 * Mejor esfuerzo: si la Agenda no contesta, lo hecho en la venta ya está ⇒ se devuelve `{ error }` para decirlo, ⛔ se deshace nada.
 */
import { createClient } from '@supabase/supabase-js'
import { cfgDeMarca } from './_recepciones-base.js'
import { CAMPO_CAMBIO_ENVIO, CAMPO_DEVOLUCION, CAMPO_DEVOLUCION_COMPRA, CAMPO_DIFERENCIA, tareaDeCambioEnvio, tareaDeDevolucion, tareaDeDevolucionCompra, tareaDeDiferencia, tareaDePlataML } from '../lib/erp/tarea-devolucion.core.js'
import { hoyAR } from '../lib/agenda/correo-diario.core.js'

/** La Agenda vive en la base de BDI (como `tareasDeAgenda`). */
const agenda = (deps) => { const cfg = cfgDeMarca('bdi'); return (deps?.supabase ?? createClient)(cfg.url, cfg.key) }
const deLaVenta = (q, ventaId, campo = CAMPO_DEVOLUCION) => q.eq(`datos->${campo}->>ventaId`, ventaId)

/** Abre la tarea (una sola por venta: si ya hay una, ⛔ crea otra). @returns {Promise<{ ok: true } | { error: string }>} */
export async function abrirTareaDevolucion(x, deps) {
  try {
    const sb = agenda(deps)
    const { data: hay, error: e0 } = await deLaVenta(sb.from('agenda_items').select('id'), x.ventaId)
    if (e0) throw e0
    if (hay?.length) return { ok: true }
    const fila = { id: `it${Date.now()}_${Math.random().toString(36).slice(2, 8)}`, ...tareaDeDevolucion({ ...x, hoy: hoyAR() }) }
    const { error } = await sb.from('agenda_items').insert(fila)
    if (error) throw error
    return { ok: true }
  } catch (e) {
    console.error('[erp] tarea de devolución: abrir', e)
    return { error: 'No se pudo crear la tarea de Administración.' }
  }
}

/** La de la DIFERENCIA de un «Cambiar producto»: una ABIERTA por venta (otro cambio, más adelante, puede pedir otra). */
export const abrirTareaDiferencia = (x, deps) => abrirUna(x, CAMPO_DIFERENCIA, tareaDeDiferencia, deps)
/** La de un producto cancelado en Mercado Libre (22-dic): el mismo campo, la cierra `cerrarTareaDiferencia`. */
export const abrirTareaPlataML = (x, deps) => abrirUna(x, CAMPO_DIFERENCIA, tareaDePlataML, deps)
/** La de un cambio con envío (Bruno 17-dic): igual, una ABIERTA por venta. */
export const abrirTareaCambioEnvio = (x, deps) => abrirUna(x, CAMPO_CAMBIO_ENVIO, tareaDeCambioEnvio, deps)

/** La de una devolución de una compra ya recibida (Bruno 21-dic): una ABIERTA por venta. */
export const abrirTareaDevolucionCompra = (x, deps) => abrirUna(x, CAMPO_DEVOLUCION_COMPRA, tareaDeDevolucionCompra, deps)
/** Apaga la de la devolución de una compra. */
export const cerrarTareaDevolucionCompra = ({ ventaId }, deps) => cerrarTareaDevolucion({ ventaId, campo: CAMPO_DEVOLUCION_COMPRA }, deps)

async function abrirUna(x, campo, armar, deps) {
  try {
    const sb = agenda(deps)
    const { data: hay, error: e0 } = await deLaVenta(sb.from('agenda_items').select('id'), x.ventaId, campo).eq('activo', true)
    if (e0) throw e0
    if (hay?.length) return { ok: true }
    const { error } = await sb.from('agenda_items').insert({ id: `it${Date.now()}_${Math.random().toString(36).slice(2, 8)}`, ...armar({ ...x, hoy: hoyAR() }) })
    if (error) throw error
    return { ok: true }
  } catch (e) {
    console.error('[erp] tarea de la diferencia: abrir', e)
    return { error: 'No se pudo crear la tarea de Administración.' }
  }
}

/** Apaga la de la diferencia. */
export const cerrarTareaDiferencia = ({ ventaId }, deps) => cerrarTareaDevolucion({ ventaId, campo: CAMPO_DIFERENCIA }, deps)

/** Apaga la del cambio con envío. */
export const cerrarTareaCambioEnvio = ({ ventaId }, deps) => cerrarTareaDevolucion({ ventaId, campo: CAMPO_CAMBIO_ENVIO }, deps)

/** Apaga la tarea de la venta («Un ítem apagado no arrastra»). @returns {Promise<{ ok: true, apagadas: number } | { error: string }>} */
export async function cerrarTareaDevolucion({ ventaId, campo = CAMPO_DEVOLUCION }, deps) {
  try {
    const sb = agenda(deps)
    const { data, error } = await deLaVenta(sb.from('agenda_items').update({ activo: false }), ventaId, campo).eq('activo', true).select('id')
    if (error) throw error
    return { ok: true, apagadas: data?.length ?? 0 }
  } catch (e) {
    console.error('[erp] tarea de devolución: cerrar', e)
    return { error: 'No se pudo cerrar la tarea de Administración.' }
  }
}
