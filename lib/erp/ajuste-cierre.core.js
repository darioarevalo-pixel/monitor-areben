// @ts-check
// EL AJUSTE DEL CIERRE al corregir una venta de una caja YA CERRADA (Bruno 24-dic, elegido entre opciones): se ajusta solo al guardar, y la
// ventana muestra antes el esperado y la diferencia, antes y después. Lo contado y el sobre ⛔ cambian. Al cancelar se pregunta si salió
// plata de la caja de hoy: sí ⇒ la cerrada ⛔ cambia y se resta en la de hoy.
// 🔑 Acá sólo está la VISTA PREVIA (una resta). Lo que se guarda lo rehace el servidor con la cuenta del cierre (`recalcularCierre`).

const centavos = (/** @type {number} */ n) => Math.round(n * 100) / 100

/**
 * La caja de una venta. `esperado`/`diferencia`: los del cierre REHECHO con lo de hoy. `efectivo`: lo que esta venta suma ahí.
 * @typedef {{ codigo: string | null, abierta: boolean, esperado: number, contado: number | null, efectivo: number, hoy: string | null }} CierreDeVenta
 */

/**
 * Qué cambia en el cierre si el efectivo de la venta pasa a `efectivoDespues`. null = nada que ajustar (abierta, o el mismo efectivo).
 * @param {CierreDeVenta | null | undefined} c @param {number | null | undefined} efectivoDespues
 */
export function vistaDelAjuste(c, efectivoDespues) {
  if (!c || c.abierta || c.contado == null || efectivoDespues == null || !Number.isFinite(efectivoDespues)) return null
  const mueve = centavos(efectivoDespues - c.efectivo)
  if (!mueve) return null
  const despues = centavos(c.esperado + mueve)
  return {
    codigo: c.codigo, mueve,
    esperado: { antes: c.esperado, despues },
    diferencia: { antes: centavos(c.contado - c.esperado), despues: centavos(c.contado - despues) },
  }
}

/** ¿Hay que preguntar si salió plata de la caja de hoy? Sólo si se devuelve plata que entró en EFECTIVO en una caja ya cerrada. */
export const preguntaCajaDeHoy = (/** @type {CierreDeVenta | null | undefined} */ c, /** @type {string} */ forma) => !!c && !c.abierta && c.efectivo > 0 && forma === 'plata'
