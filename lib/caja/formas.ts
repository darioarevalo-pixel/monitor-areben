/**
 * Lo que ELIGE la cajera al cobrar (Darío, 29-dic): el crédito son DOS tarjetas, siempre a la vista.
 * - `credito`: Visa / Mastercard. Es la de la promo bancaria del día (y la de las 6 cuotas).
 * - `credito_otra`: Cabal, Amex y Naranja X. ⛔ Entra en la promo (lo dice la Agenda) y ⛔ pregunta las 6 cuotas.
 * Para todo lo demás (el pago, el ticket, el cierre, el ERP) las dos son `credito`: por eso acá se traduce y ⛔ se
 * guarda `credito_otra` en ningún lado. La cuenta la sigue eligiendo `cuentaDeMedio`, con `esDelBanco`.
 */
import { NOMBRE_MEDIO } from '@/lib/caja/core.core.js'
import type { Medio } from '@/lib/caja/cliente'

export type FormaCaja = Medio | 'credito_otra'

export const FORMAS_CREDITO = ['credito', 'credito_otra'] as const satisfies readonly FormaCaja[]

export const medioDeForma = (f: FormaCaja): Medio => (f === 'credito_otra' ? 'credito' : f)
export const esCredito = (f: FormaCaja) => medioDeForma(f) === 'credito'

/** Las respuestas del crédito para `cuentaDeMedio`. `seis`: lo que contestó la cajera. */
export const respuestasDe = (f: FormaCaja, q: { promoCreditoHoy: boolean; seisCuotas: boolean }) => ({
  promoCreditoHoy: q.promoCreditoHoy,
  esDelBanco: f !== 'credito_otra',
  seisCuotas: f !== 'credito_otra' && q.seisCuotas,
})

/** El nombre en una lista desplegable, donde ⛔ entran los logos. */
export const NOMBRE_FORMA: Record<FormaCaja, string> = {
  ...NOMBRE_MEDIO,
  credito: 'Crédito Visa / Mastercard',
  credito_otra: 'Crédito Cabal / Amex / Naranja X',
}
