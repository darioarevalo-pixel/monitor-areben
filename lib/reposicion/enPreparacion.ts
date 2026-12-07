/**
 * «En preparación» (BDI, Darío 6-dic-2026): los diseños nuevos que llegan y todavía se están etiquetando ⛔ tienen que
 * saltar en «Llevar al local». Mientras están en preparación la reposición no los pide (como los apagados); online y
 * mayorista siguen saliendo del depósito igual. Darío o Bruno tocan «Listo para local» y entran EN EL MOMENTO.
 *
 * ⛔ No es «Sin reponer» (`sinReponer.ts`): eso es para lo que se deja de vender, y se olvidaba prender. Esto se ve
 * siempre arriba de la lista, con desde cuándo, y el parte de la mañana avisa a los `DIAS_AVISO` días.
 */

import type { EnPreparacion, RepoCfg } from './tipos'

/** A los cuántos días en preparación avisa el parte de la mañana. */
export const DIAS_AVISO = 3

export function enPreparacion(cfg: RepoCfg, pid: string | number): boolean {
  return !!cfg.enPreparacion && Object.prototype.hasOwnProperty.call(cfg.enPreparacion, String(pid))
}

/**
 * Pone estos productos en preparación desde `hoy`. El que ya estaba conserva su fecha. Si estaba en «Sin reponer» sale de
 * ahí: son dos cosas distintas y con las dos juntas «Listo para local» no lo prendería.
 */
export function ponerEnPreparacion(cfg: RepoCfg, productos: { pid: string; nombre?: string }[], hoy: string): RepoCfg {
  const actual = cfg.enPreparacion ?? {}
  const nuevo: Record<string, EnPreparacion> = { ...actual }
  for (const p of productos) {
    const pid = String(p.pid)
    if (!nuevo[pid]) nuevo[pid] = p.nombre ? { desde: hoy, nombre: p.nombre } : { desde: hoy }
  }
  const fuera = new Set(productos.map((p) => String(p.pid)))
  return { ...cfg, enPreparacion: nuevo, apagados: cfg.apagados.map(String).filter((p) => !fuera.has(p)) }
}

/** «Listo para local»: sale de preparación y la reposición lo pide desde ya. */
export function listoParaLocal(cfg: RepoCfg, pids: string[]): RepoCfg {
  if (!cfg.enPreparacion) return cfg
  const fuera = new Set(pids.map(String))
  const resto = Object.fromEntries(Object.entries(cfg.enPreparacion).filter(([pid]) => !fuera.has(pid)))
  return { ...cfg, enPreparacion: resto }
}

/** Días entre dos fechas `aaaa-mm-dd`. */
export function diasEntre(desde: string, hoy: string): number {
  const a = Date.UTC(+desde.slice(0, 4), +desde.slice(5, 7) - 1, +desde.slice(8, 10))
  const b = Date.UTC(+hoy.slice(0, 4), +hoy.slice(5, 7) - 1, +hoy.slice(8, 10))
  return Math.max(0, Math.round((b - a) / 86_400_000))
}

export type FilaPreparacion = { pid: string; nombre: string; desde: string; dias: number }

/** La lista del cartel: lo más viejo primero. `nombreDe` completa el nombre si la config no lo trae. */
export function listaPreparacion(cfg: RepoCfg, hoy: string, nombreDe: (pid: string) => string | undefined = () => undefined): FilaPreparacion[] {
  return Object.entries(cfg.enPreparacion ?? {})
    .map(([pid, e]) => ({ pid, nombre: nombreDe(pid) || e.nombre || `Producto ${pid}`, desde: e.desde, dias: diasEntre(e.desde, hoy) }))
    .sort((a, b) => a.desde.localeCompare(b.desde) || a.nombre.localeCompare(b.nombre, 'es'))
}

/** «6-dic» */
export function fechaCorta(iso: string): string {
  const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
  return `${+iso.slice(8, 10)}-${MESES[+iso.slice(5, 7) - 1]}`
}
