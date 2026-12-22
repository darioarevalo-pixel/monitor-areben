/**
 * LOS DESCUENTOS DE UNA VENTA DE LA CAJA, para corregirlos desde «Editar» (Bruno 21-dic-2026, etapa 3: «el descuento puede tener la venta
 * completa o el producto… fijate las opciones que tiene el pos de la caja, pq eso tiene que tener todo poderse editar»; «las promos podrian
 * activarse o desactivarse… como opcional»). Lo que la Caja deja poner al cobrar:
 *   · por PRODUCTO: el descuento a mano (`CampoRebaja`: % o $) o la promo (que la Caja guarda como rebaja en $ y el nombre en `promos`);
 *     🔑 el descuento a mano REEMPLAZA a la promo de ese producto (`promos.core.js`, regla 4);
 *   · a la VENTA: el descuento a mano (% o $) o la promo de compra (monto mínimo), que se reparten entre los pagos por su base;
 *   · el % de la FORMA DE PAGO de cada pago (el que se aplicó al cobrar: ⛔ el de las reglas de hoy), que se deja o se saca; y el
 *     redondeo de la Caja.
 *
 * Una sola cuenta para la pantalla (lo que muestra «Ahora») y el servidor (lo que manda al motor, que controla que cierre:
 * `corregirDescuento` y `corregirPrecio` del motor, sql/129). Pura: sin red ni base. JS plano: lo importa `api/`.
 *
 * Lo que queda elegido (el descuento a mano de cada producto, el de la venta, la forma de pago y las promos apagadas) se guarda ENTERO en
 * cada corrección (`detalle.estado`) y es el punto de partida de la próxima.
 */
import { CUENTA_GIFT, CUENTA_SALDO, redondeo } from '../caja/core.core.js'

const c = (n) => Math.round(Number(n) * 100) / 100
const num = (x) => Number(x || 0)
/** La promo de compra (monto mínimo) se apaga con este id. */
export const PROMO_COMPRA = 'compra'

/** Un descuento a mano `{ tipo: 'pct' | 'pesos', valor }` válido, o null. */
export function descuentoAMano(d) {
  if (!d || (d.tipo !== 'pct' && d.tipo !== 'pesos')) return null
  const valor = Number(d.valor)
  return Number.isFinite(valor) && valor > 0 ? { tipo: d.tipo, valor: d.tipo === 'pct' ? Math.min(c(valor), 100) : c(valor) } : null
}

/** El descuento a mano con que se cobró un renglón de la Caja (sin promo): `descuento` % o `rebaja` $. */
const manoDeRenglon = (r) => (Array.isArray(r?.promos) && r.promos.length ? null
  : num(r?.descuento) > 0 ? { tipo: 'pct', valor: c(r.descuento) } : num(r?.rebaja) > 0 ? { tipo: 'pesos', valor: c(r.rebaja) } : null)

/**
 * Cómo está hoy: lo que se puede corregir y desde dónde. Devuelve `{ estado }` o `{ motivo }` (por qué ⛔ se puede, para la pantalla).
 * @param {{
 *   venta: { tipo: string, origen: string, estado: string },
 *   lineas: Array<{ n: number, sku?: string|null, cantidad: number, precio: number, importe: number, descuento: number, rebaja: number, sacado?: number, origen?: string|null }>,
 *   caja: { renglones?: any[], pagos?: any[], a_mano?: any } | null,
 *   ultimo: any, paso: number,
 * }} x `lineas`: los productos como valen hoy (motor `productosVigentes`). `caja`: la fila de `caja_venta`. `ultimo`: el `estado` de la
 *   última corrección de descuento, o null. `paso`: el redondeo de la Caja.
 */
export function estadoDeDescuentos({ venta, lineas, caja, ultimo, paso }) {
  if (!venta || venta.tipo !== 'venta') return { motivo: 'Un cambio se corrige en la venta original.' }
  if (venta.estado === 'anulada') return { motivo: 'La venta está anulada.' }
  if (venta.origen !== 'caja') return { motivo: 'Por ahora sólo se corrigen los descuentos de una venta de la Caja.' }
  if (!caja || !Array.isArray(caja.renglones) || !Array.isArray(caja.pagos) || !caja.pagos.length) return { motivo: 'No está el cobro de la Caja de esta venta.' }
  if (caja.a_mano?.publicidad) return { motivo: 'Es una venta con Publicidad: lo a favor ya es el descuento.' }
  if (caja.a_mano?.cero) return { motivo: 'Es una venta en $0.' }
  if (caja.pagos.some((p) => [CUENTA_GIFT, CUENTA_SALDO].includes(Number(p.cuenta)))) return { motivo: 'Se pagó con gift card o saldo a favor: todavía no se corrige acá.' }
  if (!(Number.isFinite(paso) && paso > 0)) return { motivo: 'Falta el redondeo de la Caja.' }

  const promos = new Map()
  const filas = lineas.map((l) => {
    const r = caja.renglones[l.n - 1]
    const fija = !(l.cantidad > 0) || !!l.origen || num(l.sacado) > 0
    const nombres = r && Array.isArray(r.promos) ? r.promos.map(String) : []
    for (const p of nombres) promos.set(p, [...(promos.get(p) ?? []), l.n])
    const base = { n: l.n, sku: l.sku ?? null, cantidad: l.cantidad, precio: c(l.precio), importe: c(l.importe), descuento: c(l.descuento), rebaja: c(l.rebaja), fija }
    // La promo: la rebaja en $ con que la Caja la guardó. Un producto agregado después ⛔ tiene renglón de la Caja: su descuento es el suyo.
    return { ...base, promo: nombres.length ? c(num(r.rebaja)) : 0, promos: nombres,
      mano: r ? manoDeRenglon(r) : l.descuento > 0 ? { tipo: 'pct', valor: c(l.descuento) } : l.rebaja > 0 ? { tipo: 'pesos', valor: c(l.rebaja) } : null }
  })
  const pagos = caja.pagos.map((p) => {
    const neto = c(num(p.base ?? p.monto) - num(p.rebaja))
    return { base: c(num(p.base ?? p.monto)), pct: neto > 0 ? num(p.descuento) / neto * 100 : 0, cuenta: Number(p.cuenta) }
  })
  const rebajaVenta = c(caja.pagos.reduce((s, p) => s + num(p.rebaja), 0))
  const manual = num(caja.a_mano?.venta) > 0
  const compra = !manual && rebajaVenta > 0 ? { id: PROMO_COMPRA, nombre: 'Promo de compra', valor: rebajaVenta } : null

  // Lo elegido: el de la última corrección, o el de la venta.
  const u = ultimo && typeof ultimo === 'object' ? ultimo : null
  const manos = u?.manos && typeof u.manos === 'object' ? u.manos : {}
  for (const f of filas) if (Object.prototype.hasOwnProperty.call(manos, String(f.n))) f.mano = descuentoAMano(manos[String(f.n)])
  return {
    estado: {
      lineas: filas,
      promos: [...promos].map(([id, ls]) => ({ id, nombre: id, lineas: ls })),
      compra, pagos, paso,
      forma: u ? u.forma !== false : true,
      venta: u ? descuentoAMano(u.venta) : manual ? { tipo: 'pesos', valor: rebajaVenta } : null,
      promosApagadas: u && Array.isArray(u.promosApagadas) ? u.promosApagadas.map(String) : [],
    },
  }
}

/**
 * LA CUENTA con lo que cambia (la cascada de la Caja: producto ⇒ venta ⇒ forma de pago, y el redondeo). Sin cambios da lo de hoy.
 * @param {any} estado el de `estadoDeDescuentos`
 * @param {{ forma?: boolean, venta?: any, promosApagadas?: string[], manos?: Record<string, any>, precios?: Record<string, number> }} [cambios]
 *   `venta`: undefined = la de hoy, null = sin. `manos[n]`: el descuento a mano del producto `n` (null = sin). `precios[n]`: el precio nuevo.
 * @returns {{ lineas: any[], subtotal: number, aVenta: number, pagos: any[], total: number, forma: boolean, venta: any, promosApagadas: string[], manos: Record<string, any> }}
 */
export function cuentaDeDescuentos(estado, cambios = {}) {
  const forma = cambios.forma ?? estado.forma
  const venta = cambios.venta !== undefined ? descuentoAMano(cambios.venta) : estado.venta
  const off = new Set(cambios.promosApagadas ?? estado.promosApagadas)
  const pedidas = cambios.manos ?? {}
  const precios = cambios.precios ?? {}
  /** @type {Record<string, any>} */
  const manos = {}
  const lineas = estado.lineas.map((l) => {
    if (l.fija) return { n: l.n, sku: l.sku, precio: l.precio, descuento: l.descuento, rebaja: l.rebaja, importe: l.importe, promo: 0, fija: true }
    const precio = Number.isFinite(Number(precios[l.n])) ? c(precios[l.n]) : l.precio
    const mano = Object.prototype.hasOwnProperty.call(pedidas, String(l.n)) ? descuentoAMano(pedidas[String(l.n)]) : l.mano
    manos[String(l.n)] = mano
    const bruto = c(l.cantidad * precio)
    let descuento = 0, rebaja = 0, promo = 0
    if (mano) {
      if (mano.tipo === 'pct') descuento = mano.valor
      else rebaja = Math.min(mano.valor, bruto)
    } else if (l.promo > 0 && !l.promos.some((id) => off.has(id))) {
      promo = rebaja = Math.min(l.promo, bruto)
    }
    // Como el motor: con el mismo descuento, el importe vigente (y con otro precio, el que da `corregirPrecio`); con otro, la cuenta de la Caja.
    const mismo = descuento === l.descuento && rebaja === l.rebaja
    const importe = mismo && precio === l.precio ? l.importe
      : mismo && descuento === 0 ? c(l.importe + (precio - l.precio) * l.cantidad)
        : c(c(l.cantidad * precio * (1 - descuento / 100)) - rebaja)
    return { n: l.n, sku: l.sku, precio, descuento, rebaja, importe, promo, mano }
  })
  const subtotal = c(lineas.reduce((s, l) => s + l.importe, 0))

  // A la venta: el descuento a mano reemplaza a la promo de compra (Bruno 5-oct).
  const compraOn = !!estado.compra && !off.has(PROMO_COMPRA) && !venta
  const aVenta = venta ? (venta.tipo === 'pct' ? c(subtotal * venta.valor / 100) : Math.min(venta.valor, Math.max(subtotal, 0)))
    : compraOn ? Math.min(estado.compra.valor, Math.max(subtotal, 0)) : 0

  // Los pagos: la base de cada uno en la proporción de la venta (el último se lleva el resto), la rebaja a la venta por su base, y el %.
  const total0 = estado.pagos.reduce((s, p) => s + p.base, 0)
  let resto = subtotal
  const bases = estado.pagos.map((p, i) => {
    const b = i === estado.pagos.length - 1 ? c(resto) : c(total0 > 0 ? subtotal * p.base / total0 : 0)
    resto = c(resto - b)
    return b
  })
  const conPeso = bases.map((b, i) => (b > 0 ? i : -1)).reduce((a, b) => Math.max(a, b), -1)
  const sumaBases = bases.reduce((s, b) => s + Math.max(b, 0), 0)
  let restoRebaja = aVenta
  const pagos = estado.pagos.map((p, i) => {
    const base = bases[i]
    const rebaja = !(base > 0) ? 0 : i === conPeso ? c(restoRebaja) : c(aVenta * base / sumaBases)
    restoRebaja = c(restoRebaja - rebaja)
    const neto = c(base - rebaja)
    const pct = forma ? p.pct : 0
    const descuento = c(neto * pct / 100)
    const crudo = c(neto - descuento)
    const r = crudo > 0 ? redondeo(crudo, estado.paso) : { total: 0, ajuste: c(-crudo) }
    return { base, rebaja, porcentaje: c(pct), descuento, redondeo: r.ajuste, monto: c(r.total), cuenta: p.cuenta }
  })
  const total = c(pagos.reduce((s, p) => s + p.monto, 0))
  return { lineas, subtotal, aVenta, pagos, total, forma, venta, promosApagadas: [...off], manos }
}

/**
 * Lo que va al motor (`corregirDescuento`): sólo los productos cuyo descuento cambió contra el vigente, los pagos y lo que queda elegido.
 * @param {any} estado @param {ReturnType<typeof cuentaDeDescuentos>} cuenta
 */
export function paraElMotor(estado, cuenta) {
  const antes = new Map(estado.lineas.map((l) => [l.n, l]))
  const lineas = cuenta.lineas.filter((l) => !l.fija && (l.descuento !== antes.get(l.n).descuento || l.rebaja !== antes.get(l.n).rebaja))
    .map((l) => ({ n: l.n, descuento: l.descuento, rebaja: l.rebaja, importe: l.importe }))
  const pagos = cuenta.pagos.map(({ cuenta: _cuenta, ...p }) => p)
  return { lineas, pagos, estado: { forma: cuenta.forma, venta: cuenta.venta, promosApagadas: cuenta.promosApagadas, manos: cuenta.manos } }
}
