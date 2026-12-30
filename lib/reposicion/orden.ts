/**
 * El orden en que se recorre el depósito: la lista, el papel de 80 mm, la hoja A4 y la preparación. Puro.
 *
 * 1. **Por posición** (la ubicación del ERP, «5-2»); lo que no tiene posición, al final.
 * 2. 🔑 **Bikinis juntas** (Bruno 12-dic-2026: «son un conjunto que se venden unificadas pero tienen dos partes … en
 *    posicion, estan las bikinis y los corpinos en la misma bolsa, entonces tienen que estar al lado en la lista»): dentro
 *    de la posición, la BOMBACHA y el CORPIÑO del mismo conjunto van seguidos, **S con S, M con M** (Lorena 30-dic-2026, #ee06b615). Hasta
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
import type { LineaZ } from './porVentas'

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
    (ca && cb ? pesoTalle(a.size || '') - pesoTalle(b.size || '') || ca.pieza - cb.pieza : cmpTexto(a.name, b.name) || pesoTalle(a.size || '') - pesoTalle(b.size || '')) ||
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
 * - **variante** (Lorena 30-dic-2026, #2024047d; Bruno: «que se pueda elegir entre por talle o por modelo … no desarrollar algo a medida de
 *   una sola persona»): todos los S, después los M… y adentro por posición. Para todas las marcas, ⛔ sólo Stunned. Sin títulos.
 */
export type OrdenLista = 'grupo' | 'posicion' | 'variante'

/** Los talles del XXS al XXXL («Blanco - L» es L); después lo que tiene número (36, 38, iPhone 15); el resto (un color, única), al final y junto. */
function cmpVariante(a: string, b: string): number {
  const talle = (t: string) => pesoTalle(t.split(/\s+-\s+/).pop() || '')
  const ta = talle(a)
  const tb = talle(b)
  if (ta !== tb) return ta - tb
  if (ta < ORDEN_TALLE.length) return 0
  const na = /\d/.test(a)
  const nb = /\d/.test(b)
  return na && nb ? cmpTexto(normal(a), normal(b)) : Number(nb) - Number(na)
}

/**
 * La lista en el orden elegido. Las fundas para la pared (BDI) van SIEMPRE al final y como vienen: ya están en el recorrido de la pared,
 * de abajo a arriba y de izquierda a derecha (Bruno 23-dic-2026), y ⛔ saltan de lugar mientras el Depósito escribe.
 * `posicionDe` = la posición de hoy de cada renglón. ⛔ No cambia la lista que recibe.
 */
export function ordenarLista<T extends Recorrible & { paraPedido?: number; exhib?: unknown }>(lineas: T[], orden: OrdenLista, posicionDe: (l: T) => string): T[] {
  const peso = (l: T) => (orden === 'grupo' ? GRUPOS_REPOSICION.findIndex((g) => g.clave === grupoDe(l.paraPedido || 0)) : 0)
  const pared = lineas.filter((l) => l.exhib)
  if (pared.length) return [...ordenarLista(lineas.filter((l) => !l.exhib), orden, posicionDe), ...pared]
  const variante = (a: T, b: T) => (orden === 'variante' ? cmpVariante(a.size || '', b.size || '') : 0)
  return [...lineas].sort((a, b) => peso(a) - peso(b) || variante(a, b) || cmpRecorrido({ ...a, ubic: posicionDe(a) }, { ...b, ubic: posicionDe(b) }))
}

/** «Grupo» sólo se ofrece si la lista tiene de los dos: con uno solo da lo mismo que «Posición». */
export const tieneDosGrupos = (lineas: { paraPedido?: number; exhib?: unknown }[]) => new Set(lineas.filter((l) => !l.exhib).map((l) => grupoDe(l.paraPedido || 0))).size > 1

/** ¿Se elige el orden? Sí si hay algo que no sea la pared, que tiene el suyo. */
export const eligeOrden = (lineas: { exhib?: unknown }[]) => lineas.some((l) => !l.exhib)

/** ¿Va cada grupo con su título? Sí con más de uno, salvo Pedidos y Reposición mezclados (por posición o variante saldrían repetidos). */
export const conTitulos = (lineas: { paraPedido?: number; exhib?: unknown }[], orden: OrdenLista) =>
  new Set(lineas.map(tituloDeLinea)).size > 1 && !(orden !== 'grupo' && tieneDosGrupos(lineas))

const CLAVE_ORDEN = 'monitor_repo_orden'

/**
 * Lo último que se eligió en esta compu PARA ESA MARCA (Bruno 30-dic-2026: el depósito de Stunned está por talle y el de Zattia por
 * posición; con uno solo, elegir en una cambiaba la otra). La marca que todavía no eligió toma el de antes, que era uno para todas; sin
 * nada (o si no se puede leer), por grupo.
 */
export function leerOrden(linea: LineaZ): OrdenLista {
  try {
    const o = localStorage.getItem(`${CLAVE_ORDEN}:${linea}`) ?? localStorage.getItem(CLAVE_ORDEN)
    return o === 'posicion' || o === 'variante' ? o : 'grupo'
  } catch {
    return 'grupo'
  }
}

export function guardarOrden(linea: LineaZ, orden: OrdenLista) {
  try {
    localStorage.setItem(`${CLAVE_ORDEN}:${linea}`, orden)
  } catch {
    /* sin lugar o bloqueado: vale para esta vez */
  }
}
