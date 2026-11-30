/**
 * 📅 Fechas de pago de un pedido (Darío 30-nov): al cliente con crédito se le arregla CUÁNDO paga cada pedido («el 15 la mitad
 * y el 30 el resto»). Se anotan en la hoja del pedido; el día que vence, el cobro aparece arriba de la solapa Agenda y, cuando
 * el pago entra al ERP, se va solo.
 *
 * 🔑 Qué parte está paga ⛔ se marca a mano: sale de lo PAGADO del pedido en el ERP DESPUÉS de anotarlas (`base` = lo pagado en ese
 * momento: las fechas reparten lo que faltaba), contado de la primera fecha a la última (pagó $60.000 de dos partes de $50.000 ⇒
 * la 1ª paga, la 2ª debe $40.000). Puro: lo usan la hoja y `api/_pagos-agendados.js`.
 */

/** Hasta 12 fechas por pedido. */
export const MAX_FECHAS = 12

const esFecha = (f) => typeof f === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(f) && !Number.isNaN(Date.parse(`${f}T12:00:00Z`))

function diasEntre(desde, hasta) {
  return Math.round((Date.parse(`${hasta}T12:00:00Z`) - Date.parse(`${desde}T12:00:00Z`)) / 86_400_000)
}

/**
 * Las fechas como las manda la pantalla ⇒ ordenadas por fecha, o el motivo del rechazo. Lista vacía = sacar todas.
 * @param {unknown} cuotas @returns {{ cuotas: Array<{ fecha: string, monto: number }> } | { error: string }}
 */
export function validarCuotas(cuotas) {
  if (!Array.isArray(cuotas)) return { error: 'Faltan las fechas.' }
  if (cuotas.length > MAX_FECHAS) return { error: `Hasta ${MAX_FECHAS} fechas por pedido.` }
  const out = []
  for (const c of cuotas) {
    const fecha = String(c?.fecha ?? '')
    const monto = Math.round(Number(c?.monto) * 100) / 100
    if (!esFecha(fecha)) return { error: 'Hay una fecha que no es válida.' }
    if (!(monto > 0) || monto > 1e10) return { error: 'Cada fecha lleva un monto mayor a cero.' }
    out.push({ fecha, monto })
  }
  out.sort((a, b) => a.fecha.localeCompare(b.fecha))
  return { cuotas: out }
}

/**
 * Cada fecha con lo que falta pagar de ella y su estado, repartiendo lo pagado del pedido de la primera a la última.
 * Falta $1 o menos ⇒ paga (redondeos).
 * @param {Array<{ fecha: string, monto: number }>} cuotas @param {number} pagado @param {string} hoy `YYYY-MM-DD`
 * @returns {Array<{ fecha: string, monto: number, falta: number, estado: 'pagada'|'atrasada'|'hoy'|'agendada', dias: number }>}
 */
export function estadoDeCuotas(cuotas, pagado, hoy) {
  let queda = Math.max(0, Number(pagado) || 0)
  return [...cuotas].sort((a, b) => a.fecha.localeCompare(b.fecha)).map((c) => {
    const cubre = Math.min(queda, c.monto)
    queda -= cubre
    const falta = Math.round((c.monto - cubre) * 100) / 100
    const dias = diasEntre(hoy, c.fecha)
    const estado = falta <= 1 ? 'pagada' : dias < 0 ? 'atrasada' : dias === 0 ? 'hoy' : 'agendada'
    return { fecha: c.fecha, monto: c.monto, falta: falta <= 1 ? 0 : falta, estado, dias }
  })
}

/**
 * Lo que hay que cobrar HOY: un renglón por pedido con lo vencido (hasta hoy) que falta. Ni pagado del todo, ni anulado.
 * La más atrasada primero.
 * @param {Array<{ numero: number|string, cuotas: Array<{ fecha: string, monto: number }>, base?: number }>} notas
 * @param {Record<string, { pagado: number, anulado?: boolean, cliente?: string|null, whatsapp?: string|null, telefono?: string|null } | undefined>} estados
 *   por número de pedido (del ERP: el cliente y su teléfono ⛔ se guardan en la nota)
 * @param {string} hoy
 */
export function cobrosDeHoy(notas, estados, hoy) {
  const out = []
  for (const n of notas) {
    const e = estados[String(n.numero)]
    if (!e || e.anulado) continue
    const vencidas = estadoDeCuotas(n.cuotas, (Number(e.pagado) || 0) - (Number(n.base) || 0), hoy).filter((c) => c.estado === 'atrasada' || c.estado === 'hoy')
    if (!vencidas.length) continue
    out.push({
      numero: Number(n.numero), cliente: e.cliente || 'Sin nombre', telefono: e.whatsapp || e.telefono || null,
      fecha: vencidas[0].fecha, dias: -vencidas[0].dias, monto: Math.round(vencidas.reduce((a, c) => a + c.falta, 0) * 100) / 100,
    })
  }
  return out.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.numero - b.numero)
}
