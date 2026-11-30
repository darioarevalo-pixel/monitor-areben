/**
 * «Cargar pago» del panel de WhatsApp (Darío 30-nov): en vez de elegir entre todas las cuentas, cuatro botones —
 * Transf. mayorista · Transf. Areben · Efectivo · Cheque— y la cuenta real a la que entra la plata se pone sola
 * (la que se venía usando: mayorista → Mercado Pago de Darío, Areben → Galicia). Se puede cambiar con «Otra».
 * El cheque no lleva cuenta real: queda en cartera y la cuenta se elige al depositarlo.
 */

const sinTildes = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()

/** Las cuatro formas, en el orden de los botones. `real` = la cuenta real que se pone sola (titular + banco + nombre). */
export const FORMAS_DE_PAGO_PANEL = [
  { clave: 'mayorista', etiqueta: 'Transf. mayorista', cuenta: (c) => sinTildes(c.nombre) === 'transferencia mayorista', real: { titular: 'dario', banco: 'mercado pago' } },
  { clave: 'areben', etiqueta: 'Transf. Areben', cuenta: (c) => sinTildes(c.nombre) === 'transferencia areben', real: { titular: 'areben', banco: 'galicia' } },
  { clave: 'efectivo', etiqueta: 'Efectivo', cuenta: (c) => c.medio === 'efectivo', real: { titular: 'areben', nombre: 'efectivo' } },
  { clave: 'cheque', etiqueta: 'Cheque', cuenta: (c) => c.medio === 'cheque', real: null },
]

/**
 * Los botones que se pueden mostrar con las cuentas de cobro que llegaron (la de cheque sólo le llega a un admin).
 * Si falta alguna de las dos transferencias, devuelve [] y la pantalla vuelve a la lista de siempre.
 * @template {{ id: string|number, nombre: string, medio?: string }} T @param {T[]} cuentas
 * @returns {Array<{ clave: string, etiqueta: string, id: string }>}
 */
export function formasDelPanel(cuentas = []) {
  const out = []
  for (const f of FORMAS_DE_PAGO_PANEL) {
    const c = cuentas.find(f.cuenta)
    if (c) out.push({ clave: f.clave, etiqueta: f.etiqueta, id: String(c.id) })
  }
  return out.some((f) => f.clave === 'mayorista') && out.some((f) => f.clave === 'areben') ? out : []
}

/**
 * La cuenta real que se pone sola para esa forma, o '' si no la encuentra (entonces se pregunta como antes).
 * @param {string} clave @param {Array<{ id: string, titular: string|null, banco: string|null, nombre: string }>} reales
 */
export function cuentaRealDeLaForma(clave, reales = []) {
  const f = FORMAS_DE_PAGO_PANEL.find((x) => x.clave === clave)
  if (!f?.real) return ''
  const r = reales.find((c) => Object.entries(f.real).every(([k, v]) => sinTildes(c[k]) === v))
  return r ? String(r.id) : ''
}
