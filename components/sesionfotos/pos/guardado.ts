/**
 * El guardado de lo que se escanea, sin pisar a nadie ni sumar dos veces (`mezclarConteos` + `baseConfirmada`, 14-dic-2026).
 * Estaba adentro de `SolicitudPos.tsx`; vive aparte desde el 17-dic-2026 porque lo usan las DOS recepciones: la de una
 * solicitud y la de varias (`VariasPos.tsx`). La regla es una sola y va por solicitud.
 */

import { baseConfirmada, mezclarConteos, type GuardadoEnVuelo, type SolicitudPos } from '@/lib/sesionfotos/pos'
import { leerRespaldo } from '@/lib/sesionfotos/respaldo'
import type { AccionesPos } from './useAccionesPos'

/** Lo último guardado de cada solicitud abierta: la base de `mezclarConteos`. */
const BASES = new Map<string, SolicitudPos>()
/** Los guardados mandados sin respuesta todavía (ver `baseConfirmada`): si llegaron, ⛔ se vuelven a sumar. */
const EN_VUELO = new Map<string, GuardadoEnVuelo[]>()
const nuevaMarca = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`

export type Persistir = (mutar: (l: SolicitudPos[]) => SolicitudPos[], opts?: { silencioso?: boolean }) => Promise<boolean>

/**
 * Al abrir se arranca de lo que se abrió. ⛔ Se vacía al salir: el guardado de salida (`useAutosave`) la usa después.
 *
 * 🔴 17-dic-2026: la base es la solicitud AL ABRIR, anotada acá, ⛔ la de la lista: la lista ya muestra lo escaneado aunque el
 * guardado haya fallado, y comparar contra ella daba «nada nuevo»: el reintento ⛔ mandaba lo escaneado y lo daba por guardado.
 * Por lo mismo, si quedó algo sin confirmar (hay copia en la compu) se sigue desde la última base confirmada.
 */
export function abrirBases(sols: SolicitudPos[]): void {
  for (const s of sols) {
    if (BASES.has(s.id) && leerRespaldo(s.id)) continue
    BASES.set(s.id, s)
    EN_VUELO.delete(s.id)
  }
}

export function anotarBase(s: SolicitudPos): void {
  BASES.set(s.id, s)
}

/**
 * Guarda lo escaneado de una o varias solicitudes en una sola pasada. `iniciales` es cómo estaba cada una al abrirla (en el
 * mismo orden ⛔ hace falta). Las que ⛔ cambiaron ⛔ se tocan. Si se guardó una y la otra falló, devuelve `false`: el
 * reintento encuentra la marca de la que sí llegó y ⛔ la vuelve a sumar.
 */
export async function guardarConteos(todas: SolicitudPos[], iniciales: SolicitudPos[], persistir: Persistir, opts?: { silencioso?: boolean }): Promise<boolean> {
  const inicial = new Map(iniciales.map((s) => [s.id, s]))
  const base = new Map(todas.map((w) => [w.id, BASES.get(w.id) ?? inicial.get(w.id) ?? w]))
  const ws = todas.filter((w) => base.get(w.id) !== w)
  if (!ws.length) return true
  const marca = nuevaMarca()
  for (const w of ws) EN_VUELO.set(w.id, [...(EN_VUELO.get(w.id) ?? []), { marca, mia: w }])
  const porId = new Map(ws.map((w) => [w.id, w]))
  // Los guardados en vuelo se leen AL MEZCLAR (⛔ antes): otro guardado pudo salir y llegar mientras se esperaba.
  const enVuelo = (id: string) => (EN_VUELO.get(id) ?? []).filter((v) => v.marca !== marca)
  const ok = await persistir(
    (l) =>
      l.map((x) => {
        const w = porId.get(x.id)
        const b = base.get(x.id)
        if (!w || !b) return x
        return mezclarConteos(x, baseConfirmada(x, b, enVuelo(x.id)), w, marca)
      }),
    opts,
  )
  if (ok) {
    for (const w of ws) {
      BASES.set(w.id, w)
      EN_VUELO.delete(w.id)
    }
  }
  return ok
}

/**
 * Una acción (cerrar un lado, cerrar la recepción…) sobre la solicitud re-leída, con lo escaneado de acá adentro. Devuelve
 * cómo quedó guardada, o `null`.
 */
export async function accionSobre(acciones: AccionesPos, w: SolicitudPos, inicial: SolicitudPos, fn: (x: SolicitudPos) => SolicitudPos): Promise<SolicitudPos | null> {
  const b = BASES.get(w.id) ?? inicial
  // Los guardados en vuelo se leen AL MEZCLAR: escanear y «Cerrar» enseguida manda el escaneo mientras se confirma el cierre.
  const r = await acciones.aplicar(w.id, (x) => fn(mezclarConteos(x, baseConfirmada(x, b, EN_VUELO.get(w.id) ?? []), w)))
  if (r) {
    BASES.set(r.id, r)
    EN_VUELO.delete(r.id)
  }
  return r
}
