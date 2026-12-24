/** Lo que la pantalla deriva de la pared: puro, para probarlo sin dibujar. */
import type { Cambio, Diseno, EstadoCambio, Funda, MotivoCambio, ParedBdi } from './cliente'
import { LUGARES, PISO, PISO_CEL, MAX_NUEVA, porRecorrido, sirve, siguiente } from './reglas.core.js'

/** Una fila de Cambios: lo pedido o, con `id` null, lo que se propone y todavía ⛔ se mandó. */
export type FilaCambio = { id: string | null; lugar: string; sale: Funda | null; entra: Funda | null; motivo: MotivoCambio; estado: EstadoCambio }

export function filasDeCambios(p: ParedBdi): FilaCambio[] {
  return [
    ...p.cambios,
    ...p.recientes,
    ...p.propuestas.map((x) => ({ id: null, estado: 'pendiente' as const, ...x })),
  ].sort(porRecorrido)
}

/** El cambio que hay que mirar en un lugar: el abierto o el propuesto; ⛔ el que ya se exhibió. */
export const cambioDeLugar = (filas: FilaCambio[], lugar: string) => filas.find((c) => c.lugar === lugar && c.estado !== 'exhibida') ?? null

export const buscadorDe = (disenos: Diseno[]) => {
  const m = new Map(disenos.map((d) => [d.id, d]))
  return {
    diseno: (f: Funda | null) => (f ? m.get(f.p) ?? null : null),
    variante: (f: Funda | null) => (f ? m.get(f.p)?.v.find((v) => v.t === f.t) ?? null : null),
  }
}

export type FiltroPared = 'todas' | 'nueva' | 'cambio' | 'proximas' | 'cambiadas'
export function lugaresDelFiltro(p: ParedBdi, filas: FilaCambio[], filtro: FiltroPared): Set<string> {
  if (filtro === 'proximas') return new Set(p.proximas)
  if (filtro === 'cambio') return new Set(filas.filter((c) => c.estado !== 'exhibida').map((c) => c.lugar))
  if (filtro === 'cambiadas') return new Set(p.recientes.map((c) => c.lugar))
  if (filtro === 'nueva') {
    const nuevas = new Set(p.disenos.filter((d) => d.nueva).map((d) => d.id))
    return new Set(p.lugares.filter((l) => l.funda && nuevas.has(l.funda.p)).map((l) => l.lugar))
  }
  return new Set(LUGARES)
}

export function cuentasDeCambios(filas: FilaCambio[]) {
  const de = (f: (c: FilaCambio) => boolean) => filas.filter(f).length
  return {
    pendientes: de((c) => c.estado === 'pendiente' && !!c.entra),
    sinReemplazo: de((c) => c.estado === 'pendiente' && !c.entra),
    enReposicion: de((c) => c.estado === 'en_reposicion'),
    preparadas: de((c) => c.estado === 'preparada' || c.estado === 'retirada'),
    exhibidas: de((c) => c.estado === 'exhibida'),
    abiertos: de((c) => c.estado !== 'exhibida'),
  }
}

/** Los que se mandan a Reposición: pendientes con funda elegida. */
export const paraEnviar = (filas: FilaCambio[]) => filas.flatMap((c) => (c.estado === 'pendiente' && c.entra ? [{ lugar: c.lugar, ...c.entra }] : []))

export const siguienteCambio = (p: ParedBdi) => siguiente(p.cambios) as Cambio | null

/**
 * Los diseños que se pueden elegir a mano en un lugar: los que cumplen el piso de stock y ⛔ ocupan ya el máximo de lugares, más el
 * que ya está o está pedido. Primero el actual, después los del mismo color, después los que más venden.
 */
export function disenosParaElegir(p: ParedBdi, filas: FilaCambio[], lugar: string): Diseno[] {
  const actual = p.lugares.find((l) => l.lugar === lugar)?.funda ?? null
  const pedido = cambioDeLugar(filas, lugar)?.entra ?? null
  const ocupa = new Map<number, number>()
  for (const l of p.lugares) {
    if (l.lugar === lugar) continue
    const f = cambioDeLugar(filas, l.lugar)?.entra ?? l.funda
    if (f) ocupa.set(f.p, (ocupa.get(f.p) ?? 0) + 1)
  }
  const color = p.disenos.find((d) => d.id === (actual ?? pedido)?.p)?.color ?? null
  const va = (d: Diseno) => variantesParaElegir(d, actual).length > 0
    && (d.id === actual?.p || d.id === pedido?.p || (d.total >= PISO && (ocupa.get(d.id) ?? 0) < MAX_NUEVA && d.v.some((v) => sirve(v.celular) && v.libre >= PISO_CEL)))
  const mismo = (d: Diseno) => Number(!!color && d.color === color)
  return p.disenos.filter(va).sort((a, b) => Number(b.id === actual?.p) - Number(a.id === actual?.p) || mismo(b) - mismo(a) || b.n30 - a.n30 || a.nombre.localeCompare(b.nombre))
}

/** Los celulares de un diseño para la pared, con stock, menos la funda que ya está. Primero 18 Pro Max. */
export const variantesParaElegir = (d: Diseno, actual: Funda | null) =>
  d.v.filter((v) => sirve(v.celular) && v.dep > 0 && !(actual?.p === d.id && actual.t === v.t)).sort((a, b) => b.celular.localeCompare(a.celular))
