// La lectura de la API de Ingresos (`https://ingreso2.arebensrl.com/api/ext/v1`), en funciones puras.
//
// 🔑 Reemplaza al aviso `oc.confirmada`, que Ingresos apagó el 27-oct-2026 (último recibido: 26-oct 15:00 UTC).
// Cada OC leída se traduce a la MISMA forma del aviso y entra por el mismo camino (`procesarEvento`) ⇒ el libro, el
// costo, la pantalla y el PRM ⛔ se enteran de por dónde vino.
//
// ⛔ **Es `.js` plano, no TypeScript**, porque lo importa un handler de `api/` (ver AGENTS.md).

/** Desde cuándo se lee si todavía no se leyó nada: justo después del último aviso. Recupera sola las OC perdidas. */
export const LECTURA_DESDE = '2026-10-26T15:00:06Z'
/** El margen que pide la API: un cambio puede quedar anotado con una hora un poco anterior a la consulta. */
export const MARGEN_MS = 60_000
/** Sólo estas impactaron el catálogo. `partial` todavía ⛔ tiene `confirmed_at` en la cabecera. */
const ESTADOS = { confirmed: 'confirmada', partial: 'parcial' }

/** El id del evento: cambia con cada cambio de la OC, y releer lo mismo ⛔ reprocesa. */
export const idDeEvento = (store, oc) => `api:${store}:${oc.id}:${oc.updated_at}`

/**
 * El id de una RELECTURA: la OC ⛔ movió `updated_at` pero cambió lo contado. Con el id de siempre, «repetido» y ⛔ se guardaría. El total contado lo distingue y releer
 * lo mismo ⛔ reprocesa.
 */
export const idDeRelectura = (store, oc) => `${idDeEvento(store, oc)}:c${contadasDe(oc)}`

/** Hasta dónde para atrás se vuelve a mirar una OC con unidades sin contar. */
export const RELECTURA_DIAS = 90
/** Cuántas por vuelta: lo que ⛔ entre lo toma la siguiente, y la función tiene plazo. */
export const RELECTURA_MAX = 15

/** Lo guardado que puede cambiar sin que `updated_at` se mueva: contó menos de lo pedido, la más nueva primero. BDI confirma antes de contar (Ger, 2-nov). */
export function aReleer(guardadas, yaVistas = new Set()) {
  return (guardadas || [])
    .filter((o) => o.oc_id != null && !yaVistas.has(Number(o.oc_id)) && Number(o.unidades_contadas ?? 0) < Number(o.unidades_pedidas ?? 0))
    .sort((a, b) => Date.parse(b.confirmada_at || 0) - Date.parse(a.confirmada_at || 0))
    .slice(0, RELECTURA_MAX)
}

/** Desde qué instante preguntar, según el último evento procesado. */
export function desdeDe(ultimo) {
  const ms = Date.parse(ultimo || '')
  return Number.isNaN(ms) ? LECTURA_DESDE : new Date(ms - MARGEN_MS).toISOString()
}

/**
 * Qué OC del listado hay que procesar, de la que cambió antes a la que cambió después.
 * 🔴 **El orden importa:** el listado viene por `id` y `confirmed_at`/`updated_at` ⛔ siguen ese orden. Si se cortara a
 * mitad de camino con el orden del listado, la próxima vuelta preguntaría desde una hora posterior a una OC sin leer.
 */
export function aProcesar(items, { soloTerminadas = false } = {}) {
  return (items || [])
    .filter((oc) => oc && ESTADOS[oc.status] && (!soloTerminadas || oc.status === 'confirmed') && oc.updated_at)
    .sort((a, b) => Date.parse(a.updated_at) - Date.parse(b.updated_at) || a.id - b.id)
}

/**
 * 🔴 ZATTIA ENTRA SÓLO TERMINADA (Darío, 2-dic-2026). En Zattia se confirma producto por producto y la OC pasa a `confirmed` cuando ⛔ queda
 * ninguno. Leída a mitad de camino, los renglones sin confirmar vienen SIN color ni SKU (TOP LALI ×16) y al confirmarlos Ingresos los parte
 * por color (Negro 6 · Chocolate 5 · Crema 5): la OC cambia de forma y queda frenada con stock a medias (OC-3074 Contamina −69 u.,
 * OC-3082 Effie −87 u., 2-dic). Por eso en Zattia la OC entra recién con TODO: terminada, cada renglón confirmado con su SKU, y el costo
 * de cada producto confirmado. Mientras tanto espera y se vuelve a mirar cada vuelta (`ESPERA_TERMINADA_DIAS` para atrás, porque el costo
 * puede confirmarse sin mover el `updated_at` de la OC).
 * BDI ⛔: confirma antes de contar (Ger, 2-nov) y necesita que la OC entre de a partes.
 */
export const SOLO_TERMINADAS = new Set(['zattia'])
export const ESPERA_TERMINADA_DIAS = 14

/** Desde dónde preguntar en una marca que espera la OC terminada: lo de siempre, pero nunca menos de `ESPERA_TERMINADA_DIAS` para atrás. */
export function desdeConEspera(desde, ahora = Date.now()) {
  const tope = ahora - ESPERA_TERMINADA_DIAS * 864e5
  return Date.parse(desde) < tope ? desde : new Date(tope).toISOString()
}

/**
 * Qué le falta a una OC (el detalle de la API) para entrar en una marca de `SOLO_TERMINADAS`. `null` = entra.
 * @param {any} oc
 * @param {(productId: number) => boolean} costoConfirmado
 * @returns {null | { motivo: 'sin_terminar' } | { motivo: 'productos_sin_confirmar', renglones: number } | { motivo: 'costos_sin_confirmar', productos: number[] }}
 */
export function faltaParaEntrar(oc, costoConfirmado) {
  if (oc?.status !== 'confirmed') return { motivo: 'sin_terminar' }
  const lineas = oc.lines || []
  const sinConfirmar = lineas.filter((l) => !l.sku || !l.confirmed_at || l.product_id == null).length
  if (sinConfirmar) return { motivo: 'productos_sin_confirmar', renglones: sinConfirmar }
  const sinCosto = [...new Set(lineas.map((l) => Number(l.product_id)))].filter((p) => !costoConfirmado(p))
  if (sinCosto.length) return { motivo: 'costos_sin_confirmar', productos: sinCosto }
  return null
}

/**
 * Si una OC que ya estaba guardada se puede volver a guardar: mismos renglones, en las mismas posiciones.
 *
 * 🔴 La clave del libro sale de la posición del renglón, y una clave que desaparece de una recepción ⛔ se anula (la
 * anulación sola es de las ventas de GN). Si la OC cambió de forma, los renglones corridos entrarían como ingresos nuevos
 * y **se duplicaría el stock**. Medido 2-nov en Zattia: OC-3031 juntó dos talles en un renglón y OC-3035/3026 cambiaron de
 * SKU, todas sin mover `updated_at`. Un conteo corregido sí pasa: misma clave y el libro lo ajusta.
 */
export function mismaForma(guardadas, lineas) {
  const a = guardadas.map(claveDeRenglon); const b = lineas.map(claveDeRenglon)
  return a.length === b.length && a.every((c, i) => c === b[i])
}

const claveDeRenglon = (l) => l.sku || l.codigo_barras || ''

/** Las posiciones de lo guardado que cambiarían al volver a guardar la OC: otro SKU en ese lugar, o el renglón ya ⛔ está. Los renglones nuevos al final ⛔ cuentan: son claves nuevas. */
export function posicionesQueCambian(guardadas, lineas) {
  return guardadas.flatMap((g, i) => (i < lineas.length && claveDeRenglon(g) === claveDeRenglon(lineas[i]) ? [] : [i]))
}

/**
 * Si una OC que cambió de forma se puede volver a guardar sin duplicar stock: ninguna posición que cambia sumó ya en el libro.
 *
 * 🔑 Medido 17-nov en Zattia (OC-3057/3059/3061/3062, frenadas): lo que «cambió» eran renglones guardados SIN SKU y en 0 (el
 * producto todavía ⛔ existía en Ingresos) que después vinieron con SKU y contados, más renglones nuevos al final. Esa posición ⛔
 * tiene movimiento en el libro ⇒ su clave nueva entra una vez. El único renglón con unidades que cambió de SKU (RMI-0056 ×4 →
 * RMI-0056-NG) nunca había cruzado con una variante ⇒ tampoco estaba en el libro.
 *
 * @param {Set<number>|null} conStock las posiciones con movimiento de recepción en el libro; `null` = el libro ⛔ contestó ⇒ el freno de siempre.
 */
export function seGuardaSinDuplicar(guardadas, lineas, conStock, seSacan = []) {
  if (mismaForma(guardadas, lineas)) return true
  if (!conStock) return false
  const hoy = new Set(lineas.map(claveDeRenglon))
  const sacado = (k) => k && seSacan.includes(k) && !hoy.has(k)
  return posicionesQueCambian(guardadas, lineas).every((i) => !conStock.has(i) || sacado(claveDeRenglon(guardadas[i])))
}

/**
 * Códigos que sumaron en el libro y que Ingresos ya ⛔ tiene, aceptados A MANO: la OC se guarda igual y esas unidades se sacan con un ajuste
 * en el ERP (el libro ⛔ las saca solo: una clave de recepción que desaparece ⛔ se anula).
 * OC-3082 Effie (Darío 2-dic): TOP STELLA se confirmó a medias como Chocolate 4 + Verde oliva 5 y en Ingresos quedó Negro 5 · Bordó 3 · Blanco 3.
 * «Mantené lo que dice Ingresos» ⇒ ajuste −4 / −5 en el ERP.
 */
export const SE_SACAN_A_MANO = { 'zattia:3082': ['RTO-0422-CT', 'RTO-0422-VLV'] }

/**
 * 🔑 Pone cada renglón de Ingresos en la posición donde ya está guardado su código, y lo demás en los lugares que quedan, en su orden.
 * `null` si no entra (un código guardado en una posición más allá de los renglones que hay hoy): queda el freno de siempre.
 *
 * Por qué: la clave del libro sale de la posición. Cuando Ingresos parte un renglón por color (TOP LALI ×16 → Negro · Chocolate · Crema) los
 * renglones se corren, y un código que ya sumó en la posición 12 aparecía en la 19 ⇒ clave nueva ⇒ stock doble ⇒ la OC quedaba frenada
 * (OC-3074 Contamina −69 u., OC-3082 Effie −87 u., 2-dic). Acomodado, ese código vuelve a su posición: misma clave, el libro ajusta lo contado,
 * y los colores nuevos entran por lugares que ⛔ sumaron.
 * ⛔ Cambiar la clave al id de renglón de Ingresos duplicaría lo ya entrado: esto deja todas las claves viejas como estaban.
 * Un código que ya ⛔ está (cambió de SKU) ⛔ se acomoda: si sumó, `seGuardaSinDuplicar` sigue frenando, porque el nuevo sería stock doble.
 */
export function acomodarAGuardadas(guardadas, lineas) {
  const n = lineas.length
  const posiciones = new Map()
  guardadas.forEach((g, i) => {
    const k = claveDeRenglon(g)
    if (k) posiciones.set(k, [...(posiciones.get(k) || []), i])
  })
  const lugar = new Array(n).fill(null)
  const resto = []
  for (const l of lineas) {
    const i = posiciones.get(claveDeRenglon(l))?.shift()
    if (i === undefined) { resto.push(l); continue }
    if (i >= n) return null
    lugar[i] = l
  }
  for (let i = 0; i < n; i++) if (!lugar[i]) lugar[i] = resto.shift()
  return lugar
}

/** Una frenada por forma: quedó `ignorado` y se puede volver a intentar cuando el libro diga que ⛔ duplica. */
export const esFrenadaPorForma = (ev) => ev?.estado === 'ignorado' && String(ev?.error || '').startsWith('cambió de forma')

/** Una línea cuenta recién confirmada y contada. Lo pedido ⛔ es lo recibido, y `null` ⛔ es un conteo de cero: todavía no se contó. */
const contadaDe = (l) => (l.confirmed_at && l.quantity_counted != null ? l.quantity_counted : 0)

/** Lo contado de una OC del detalle de la API, con la misma regla con que se guarda. */
export const contadasDe = (oc) => (oc.lines || []).reduce((t, l) => t + Number(contadaDe(l) || 0), 0)

/** El instante de confirmación: el de la OC o, si es parcial, el de su última línea confirmada. */
function confirmadaDe(oc) {
  if (oc.confirmed_at) return oc.confirmed_at
  const ms = (oc.lines || []).map((l) => Date.parse(l.confirmed_at || '')).filter((n) => !Number.isNaN(n))
  return ms.length ? new Date(Math.max(...ms)).toISOString() : null
}

/**
 * El detalle de una OC (`GET /purchase-orders/{id}`) con la forma del aviso `oc.confirmada`.
 *
 * 🔴 Las líneas van ordenadas por su `id`: la clave del libro sale de la posición del renglón
 * (`<store>:<oc>:<orden>`), así que releer la OC con otro orden duplicaría el ingreso.
 */
export function eventoDeOc(oc) {
  const lineas = [...(oc.lines || [])].sort((a, b) => a.id - b.id)
  const t = oc.totals || {}
  return {
    type: 'oc.confirmada',
    timestamp: oc.updated_at,
    origen: 'api',
    data: {
      orden_compra: {
        id: oc.id,
        label: oc.code,
        estado: ESTADOS[oc.status] || oc.status,
        fecha_compra: oc.purchase_date,
        fecha_ingreso: oc.arrival_date,
        confirmada_at: confirmadaDe(oc),
      },
      negocio: oc.business ? { id: oc.business.id, nombre: oc.business.name, slug: oc.business.slug } : null,
      proveedor: oc.supplier ? { id: oc.supplier.id, nombre: oc.supplier.name } : null,
      totales: {
        productos: t.products,
        lineas: t.lines,
        unidades_pedidas: t.units_ordered,
        unidades_contadas: t.units_counted,
        diferencia_unidades: t.units_difference,
        lineas_con_diferencia: t.lines_with_difference,
      },
      lineas: lineas.map((l) => ({
        ingresos_linea_id: l.id,
        sku: l.sku,
        codigo_barras: l.barcode,
        nombre: l.name,
        talle: l.size,
        color: l.color,
        cantidad_pedida: l.quantity_ordered,
        cantidad_contada: contadaDe(l),
        observaciones: l.notes,
        es_nuevo: l.is_new_product === true,
        imagen_url: l.image_url,
        imagen_thumb_url: l.thumbnail_url,
      })),
    },
  }
}
