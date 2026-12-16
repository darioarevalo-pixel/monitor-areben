/**
 * «En preparación» (BDI, Darío 6-dic-2026): los diseños nuevos que llegan y todavía se están etiquetando ⛔ tienen que
 * saltar en «Llevar al local». Mientras están en preparación la reposición no los pide (como los apagados); online y
 * mayorista siguen saliendo del depósito igual. Darío o Bruno tocan «Listo para local» y entran EN EL MOMENTO.
 *
 * ⛔ No es «Sin reponer» (`sinReponer.ts`): eso es para lo que se deja de vender, y se olvidaba prender. Esto se ve
 * siempre arriba de la lista, con desde cuándo, y el parte de la mañana avisa a los `DIAS_AVISO` días.
 *
 * 🔑 **Zattia: queda SOLO** (Darío, 16-dic-2026: «ayer hubo ingreso que todavía falta etiquetar … la vista es larguísima»: 145
 * de 166 unidades). Todo lo que entra de una compra (`ingreso` en el libro) está en preparación hasta «Listo para local»
 * (`conIngresos`). ⛔ Se guarda producto por producto: se guarda sólo lo liberado (`cfg.listos`) y un ingreso posterior lo
 * vuelve a poner. Lo vendido en un pedido se sigue pidiendo (`decidir`: negativo del Local).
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

/**
 * «Listo para local»: sale de preparación y la reposición lo pide desde ya. `hasta` (Zattia) = la hora del stock que se veía
 * al tocarlo: lo que entró hasta ahí queda liberado; ⛔ la hora del toque, que liberaría un ingreso que nadie vio.
 */
export function listoParaLocal(cfg: RepoCfg, pids: string[], hasta?: Date): RepoCfg {
  const fuera = new Set(pids.map(String))
  const out: RepoCfg = { ...cfg }
  if (cfg.enPreparacion) out.enPreparacion = Object.fromEntries(Object.entries(cfg.enPreparacion).filter(([pid]) => !fuera.has(pid)))
  if (hasta) {
    // El servidor mira 60 días de ingresos: lo liberado antes de eso ya no hace falta.
    const viejo = hasta.getTime() - 61 * 86_400_000
    const vivos = Object.entries(cfg.listos ?? {}).filter(([, h]) => Date.parse(h) >= viejo)
    out.listos = { ...Object.fromEntries(vivos), ...Object.fromEntries([...fuera].map((pid) => [pid, hasta.toISOString()])) }
  }
  return out
}

/** El último ingreso de compra de un producto de Zattia (`SQL_INGRESOS_ZATTIA`). */
export type IngresoZattia = { pid: string; ultimo: string; proveedor: string | null }

const diaAR = (iso: string) => new Date(Date.parse(iso) - 3 * 3600_000).toISOString().slice(0, 10)

/**
 * La config con lo que entró de compras puesto en preparación. ⛔ Se guarda: es sólo para calcular y para el cartel. Lo que
 * está en «Sin reponer» o es Exclusivo online ⛔ entra: de eso la reposición igual no pide para el local.
 */
export function conIngresos(cfg: RepoCfg, ingresos: IngresoZattia[]): RepoCfg {
  if (!ingresos.length) return cfg
  const apagados = new Set(cfg.apagados.map(String))
  const modos = cfg.ventas?.modosProd ?? {}
  const prep: Record<string, EnPreparacion> = { ...(cfg.enPreparacion ?? {}) }
  for (const i of ingresos) {
    const listo = cfg.listos?.[i.pid]
    if (apagados.has(i.pid) || modos[i.pid]?.modo === 'online') continue
    if (listo && Date.parse(i.ultimo) <= Date.parse(listo)) continue
    prep[i.pid] = { ...prep[i.pid], desde: prep[i.pid]?.desde ?? diaAR(i.ultimo), ...(i.proveedor ? { proveedor: i.proveedor } : {}) }
  }
  return { ...cfg, enPreparacion: prep }
}

/** Días entre dos fechas `aaaa-mm-dd`. */
export function diasEntre(desde: string, hoy: string): number {
  const a = Date.UTC(+desde.slice(0, 4), +desde.slice(5, 7) - 1, +desde.slice(8, 10))
  const b = Date.UTC(+hoy.slice(0, 4), +hoy.slice(5, 7) - 1, +hoy.slice(8, 10))
  return Math.max(0, Math.round((b - a) / 86_400_000))
}

export type FilaPreparacion = { pid: string; nombre: string; desde: string; dias: number; proveedor: string }

/** La lista del cartel: lo más viejo primero. `nombreDe` completa el nombre si la config no lo trae. */
export function listaPreparacion(cfg: RepoCfg, hoy: string, nombreDe: (pid: string) => string | undefined = () => undefined): FilaPreparacion[] {
  return Object.entries(cfg.enPreparacion ?? {})
    .map(([pid, e]) => ({ pid, nombre: nombreDe(pid) || e.nombre || `Producto ${pid}`, desde: e.desde, dias: diasEntre(e.desde, hoy), proveedor: e.proveedor || '' }))
    .sort((a, b) => a.desde.localeCompare(b.desde) || a.nombre.localeCompare(b.nombre, 'es'))
}

/** El cartel por proveedor (Zattia), en orden alfabético. Lo que no tiene proveedor va al final, como «Sin proveedor». */
export function porProveedor(filas: FilaPreparacion[]): { proveedor: string; desde: string; dias: number; filas: FilaPreparacion[] }[] {
  const m = new Map<string, FilaPreparacion[]>()
  for (const f of filas) m.set(f.proveedor, [...(m.get(f.proveedor) ?? []), f])
  return [...m.entries()]
    .sort(([a], [b]) => (!a !== !b ? (a ? -1 : 1) : a.localeCompare(b, 'es')))
    .map(([p, fs]) => {
      const vieja = fs.reduce((x, f) => (f.desde < x.desde ? f : x))
      return { proveedor: p || 'Sin proveedor', desde: vieja.desde, dias: vieja.dias, filas: [...fs].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')) }
    })
}

/** «6-dic» */
export function fechaCorta(iso: string): string {
  const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
  return `${+iso.slice(8, 10)}-${MESES[+iso.slice(5, 7) - 1]}`
}
