/**
 * El orden en que se recorre el depósito: la lista, el papel de 80 mm, la hoja A4 y la preparación. Puro.
 *
 * 1. **Por posición** (la ubicación del ERP, «5-2»); lo que no tiene posición, al final.
 * 2. 🔑 **Bikinis juntas** (Bruno 12-dic-2026: «son un conjunto que se venden unificadas pero tienen dos partes … en
 *    posicion, estan las bikinis y los corpinos en la misma bolsa, entonces tienen que estar al lado en la lista»): dentro
 *    de la posición, la BOMBACHA y el CORPIÑO del mismo conjunto van seguidos, bombacha primero, cada uno por talle. Hasta
 *    acá salían por SKU: todas las BKB-… y después todas las BKC-….
 * 3. Lo demás, por SKU y, dentro del producto, **los talles del S al XL** (Lorena, 30-dic-2026, por Stunned): el SKU termina en
 *    el talle, y comparado como texto salía L · M · S · XL.
 *
 * 📏 **El conjunto sale del NOMBRE** (sin la primera palabra: «BOMBACHA JULIET RIVIERA» ↔ «CORPIÑO JULIET RIVIERA»), ⛔ del
 * SKU. Medido el 12-dic-2026 en Zattia (68 productos): por nombre se emparejan 29 conjuntos y los sueltos son colores que
 * tienen una sola pieza; por SKU hay 7 números mal cargados (CORPIÑO TAYRA NEGRO con SKU BKB-0002, BKB-0030 WATERMELON contra
 * BKC-0030 HONEY). Bombacha y corpiño del mismo conjunto tienen la MISMA posición (salvo SERENA BLOSSOM, 6-2 y 5-3).
 */

import { ubicCmp } from './core'
import { grupoDe, GRUPOS_REPOSICION, tituloDeLinea } from './paraPedido'

const PIEZA = /^(BOMBACHA|CORPIÑO|CORPINO)\s+(.+)$/

const normal = (t: string) =>
  t
    .toUpperCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()

/** El conjunto de una pieza de bikini («JULIET RIVIERA») y cuál es (0 bombacha, 1 corpiño); `null` si no es una pieza. */
export function conjuntoDe(nombre: string): { clave: string; pieza: 0 | 1 } | null {
  const m = PIEZA.exec(String(nombre || '').trim().toUpperCase())
  if (!m) return null
  return { clave: normal(m[2]), pieza: m[1] === 'BOMBACHA' ? 0 : 1 }
}

const ORDEN_TALLE = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL']
const pesoTalle = (t: string) => {
  const i = ORDEN_TALLE.indexOf(normal(t))
  return i < 0 ? ORDEN_TALLE.length : i
}

export type Recorrible = { ubic?: string | null; name: string; sku?: string | null; size?: string | null }

const cmpTexto = (a: string, b: string) => a.localeCompare(b, 'es', { numeric: true, sensitivity: 'base' })

/** El SKU sin el talle del final («STU-REM-0016-XL» → «STU-REM-0016»). Si ⛔ termina en su talle, entero. */
const skuSinTalle = (x: Recorrible) => {
  const sku = String(x.sku || '').trim()
  const fin = `-${normal(x.size || '')}`
  return (fin.length > 1 && sku.toUpperCase().endsWith(fin) ? sku.slice(0, -fin.length) : sku) || '~'
}

/** Dentro de una misma posición: las dos piezas de un conjunto seguidas; lo demás, por SKU y del S al XL. */
export function cmpDentroDePosicion(a: Recorrible, b: Recorrible): number {
  const ca = conjuntoDe(a.name)
  const cb = conjuntoDe(b.name)
  // La pieza de bikini se ordena por su conjunto, en el lugar de los SKU «BK…»: así queda donde estaban las bikinis.
  const ka = ca ? `BK ${ca.clave}` : skuSinTalle(a)
  const kb = cb ? `BK ${cb.clave}` : skuSinTalle(b)
  return (
    cmpTexto(ka, kb) ||
    (ca && cb ? ca.pieza - cb.pieza || pesoTalle(a.size || '') - pesoTalle(b.size || '') : cmpTexto(a.name, b.name) || pesoTalle(a.size || '') - pesoTalle(b.size || '')) ||
    cmpTexto(String(a.sku || '~'), String(b.sku || '~')) ||
    cmpTexto(a.name, b.name) ||
    pesoTalle(a.size || '') - pesoTalle(b.size || '')
  )
}

/** El orden del recorrido: posición y, dentro, `cmpDentroDePosicion`. */
export function cmpRecorrido(a: Recorrible, b: Recorrible): number {
  return ubicCmp(a.ubic || '', b.ubic || '') || cmpDentroDePosicion(a, b)
}

/**
 * «Ordenar por» de la preparación y de los papeles (Bruno 15-dic-2026, por un reporte de Lorena: los títulos «Pedidos» y
 * «Reposición» salían repetidos, porque se ordenaba sólo por posición):
 * - **grupo**: primero Pedidos y después Reposición, cada uno por posición, con su título. Es como viene.
 * - **posicion**: una sola pasada por el depósito, ⛔ sin títulos; el pedido lo dice la marca del renglón.
 */
export type OrdenLista = 'grupo' | 'posicion'

/**
 * La lista en el orden elegido. Las fundas para la pared (BDI) van SIEMPRE al final y como vienen: ya están en el recorrido de la pared,
 * de abajo a arriba y de izquierda a derecha (Bruno 23-dic-2026), y ⛔ saltan de lugar mientras el Depósito escribe.
 * `posicionDe` = la posición de hoy de cada renglón. ⛔ No cambia la lista que recibe.
 */
export function ordenarLista<T extends Recorrible & { paraPedido?: number; exhib?: unknown }>(lineas: T[], orden: OrdenLista, posicionDe: (l: T) => string): T[] {
  const peso = (l: T) => (orden === 'grupo' ? GRUPOS_REPOSICION.findIndex((g) => g.clave === grupoDe(l.paraPedido || 0)) : 0)
  const pared = lineas.filter((l) => l.exhib)
  if (pared.length) return [...ordenarLista(lineas.filter((l) => !l.exhib), orden, posicionDe), ...pared]
  return [...lineas].sort((a, b) => peso(a) - peso(b) || cmpRecorrido({ ...a, ubic: posicionDe(a) }, { ...b, ubic: posicionDe(b) }))
}

/** Sólo se elige si la lista tiene de los dos grupos: con uno solo, las dos formas dan lo mismo. */
export const tieneDosGrupos = (lineas: { paraPedido?: number; exhib?: unknown }[]) => new Set(lineas.filter((l) => !l.exhib).map((l) => grupoDe(l.paraPedido || 0))).size > 1

/** ¿Va cada grupo con su título? Sí con más de uno, salvo Pedidos y Reposición mezclados por posición (saldrían repetidos). */
export const conTitulos = (lineas: { paraPedido?: number; exhib?: unknown }[], orden: OrdenLista) =>
  new Set(lineas.map(tituloDeLinea)).size > 1 && !(orden === 'posicion' && tieneDosGrupos(lineas))

const CLAVE_ORDEN = 'monitor_repo_orden'

/** Lo último que se eligió en esta compu; si no hay nada (o no se puede leer), por grupo. */
export function leerOrden(): OrdenLista {
  try {
    return localStorage.getItem(CLAVE_ORDEN) === 'posicion' ? 'posicion' : 'grupo'
  } catch {
    return 'grupo'
  }
}

export function guardarOrden(orden: OrdenLista) {
  try {
    localStorage.setItem(CLAVE_ORDEN, orden)
  } catch {
    /* sin lugar o bloqueado: vale para esta vez */
  }
}
