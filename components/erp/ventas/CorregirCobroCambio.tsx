'use client'

/**
 * La plata de un CAMBIO DE LA CAJA ya hecho (Bruno 21-dic, la #33381: la diferencia se cobró en Efectivo porque la Caja todavía ⛔
 * dejaba bonificarla, «y luego veíamos»). `montoDelCambio`: lo que se cobra con una bonificación, con el MISMO cálculo de la Caja
 * (`cobroDelCambio`, las reglas de la Caja y lo que se llevó, que manda el servidor), ⛔ una copia: el servidor
 * (`api/_erp-cobro-cambio.js`) hace la misma cuenta y es la que vale. La usa «Editar».
 * 🔑 Quién (Bruno 21-dic): el Local con el PIN de la encargada; Administración sin PIN. Motivo siempre.
 * 🔑 La caja del cambio toma lo corregido; si ya cerró, se recalcula (Bruno 21-dic).
 * ⛔ Todavía: cambiarle la FORMA de pago (el motor corrige el monto, ⛔ el medio).
 */

import { Notice } from '@/components/ui'
import { type CobroDeCambio } from '@/lib/erp/cliente'
import { cobroDelCambio } from '@/lib/erp/venta.core.js'
import { plata } from '@/lib/erp/ventas-lista.core.js'

export const MEDIOS = ['efectivo', 'transferencia', 'debito', 'credito'] as const
export type Medio = (typeof MEDIOS)[number]
export const NOMBRE_MEDIO: Record<Medio, string> = { efectivo: 'Efectivo', transferencia: 'Transferencia', debito: 'Débito', credito: 'Crédito' }
export const medioDe = (c: CobroDeCambio): Medio => ((MEDIOS as readonly string[]).includes(c.pagos[0]?.medio ?? '') ? (c.pagos[0].medio as Medio) : 'efectivo')

/** Lo que se cobra con esa forma de pago y esa bonificación: el cálculo de la Caja. `null` si esa forma ⛔ se puede. */
export function montoDelCambio(c: CobroDeCambio, medio: Medio, bonificacion: number): number | null {
  const diferencia = Math.round((c.diferencia - bonificacion) * 100) / 100
  if (!(diferencia > 0)) return 0
  try {
    // La cuenta del cobro que ya tiene el cambio (la misma que usa el servidor): el medio ⛔ se cambia todavía.
    const cuenta = c.pagos[0]?.cuentaGn
    if (!cuenta || c.pagos[0].medio !== medio) return null
    return cobroDelCambio({ diferencia, pagos: [{ cuenta }], reglas: c.reglas, nuevas: c.nuevas }).total
  } catch {
    return null
  }
}

/** «Caja Z-0129: Efectivo $ 4.300 → $ 0.» (y si ya cerró, que se recalcula). ⛔ nada si el efectivo ⛔ cambia. */
export function AvisoCaja({ c, medio, monto }: { c: CobroDeCambio; medio: Medio; monto: number | null }) {
  const antes = c.pagos.filter((p) => p.medio === 'efectivo').reduce((s, p) => s + p.monto, 0)
  const despues = medio === 'efectivo' && monto ? monto : 0
  if (!c.caja || antes === despues) return null
  return <Notice tone="neutral">{`Caja ${c.caja.codigo}: Efectivo ${plata(antes)} → ${plata(despues)}.`}{!c.caja.abierta && ' La caja ya cerró: se recalcula.'}</Notice>
}
