/**
 * La tarea de Administración de una devolución pendiente (`lib/erp/tarea-devolucion.core.js`). ⛔ Archivo `_`: NO es una ruta.
 * Mejor esfuerzo: si la Agenda no contesta, lo hecho en la venta ya está ⇒ se devuelve `{ error }` para decirlo, ⛔ se deshace nada.
 */
import { createClient } from '@supabase/supabase-js'
import { cfgDeMarca } from './_recepciones-base.js'
import { CAMPO_DEVOLUCION, tareaDeDevolucion } from '../lib/erp/tarea-devolucion.core.js'
import { hoyAR } from '../lib/agenda/correo-diario.core.js'

/** La Agenda vive en la base de BDI (como `tareasDeAgenda`). */
const agenda = (deps) => { const cfg = cfgDeMarca('bdi'); return (deps?.supabase ?? createClient)(cfg.url, cfg.key) }
const deLaVenta = (q, ventaId) => q.eq(`datos->${CAMPO_DEVOLUCION}->>ventaId`, ventaId)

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

/** Apaga la tarea de la venta («Un ítem apagado no arrastra»). @returns {Promise<{ ok: true, apagadas: number } | { error: string }>} */
export async function cerrarTareaDevolucion({ ventaId }, deps) {
  try {
    const sb = agenda(deps)
    const { data, error } = await deLaVenta(sb.from('agenda_items').update({ activo: false }), ventaId).eq('activo', true).select('id')
    if (error) throw error
    return { ok: true, apagadas: data?.length ?? 0 }
  } catch (e) {
    console.error('[erp] tarea de devolución: cerrar', e)
    return { error: 'No se pudo cerrar la tarea de Administración.' }
  }
}
