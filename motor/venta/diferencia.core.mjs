/**
 * LA DIFERENCIA DE «CAMBIAR PRODUCTO» — la cuenta, sin base (sql/105; Bruno 14/16-dic, maqueta v11). La usan el motor (`diferencia.mjs`,
 * lo que se cobra y lo que ve Logística) y el monitor (la ficha y «Registrar cobro»).
 *
 *   pendiente = total vigente − lo cobrado + lo que quedó de saldo a favor.   > 0 falta cobrar · < 0 sobró · 0 cerrada.
 *
 * 🔑 Lista contra lista, y SOBRE esa diferencia el descuento de la forma de pago (Bruno 15-dic): `bruto` (lista) − `bonificacion` = `resto`;
 * `resto` − su % = lo que se cobra. La bonificación va ANTES del %. Cambiar la forma recalcula el %.
 * 🔑 A favor: en PLATA vuelve lo que pagó de más (con el descuento de la compra); en SALDO queda a precio de lista.
 *
 * La cuenta corre desde el último cierre (un cobro, una devolución, un saldo): un segundo cambio después de cobrado el primero arranca
 * de cero; dos cambios sin cobrar se juntan.
 */
export const PORCENTAJE = { Transferencia: 10, Efectivo: 15 }
export const FORMAS = Object.keys(PORCENTAJE)
/** Efectivo sólo si el pedido se retira (Bruno 12 y 16-dic). */
export const formasDe = (retira) => (retira ? FORMAS : ['Transferencia'])

export const pesos = (n) => Math.round(Number(n) * 100) / 100
const num = (v) => (v == null || v === '' ? 0 : Number(v) || 0)
/** Menos de un centavo y medio ⛔ es una diferencia: es el redondeo. */
const nada = (x) => Math.abs(x) < 0.015
const CIERRAN = ['cobro', 'devolucion', 'saldo']

/** Lo que se cobra de una diferencia de lista `bruto` con esa bonificación y esa forma. */
export function cuentaDiferencia({ bruto, bonificacion = 0, forma }) {
  const b = pesos(bruto)
  const bon = pesos(Math.min(Math.max(num(bonificacion), 0), b))
  const resto = pesos(b - bon)
  const porcentaje = PORCENTAJE[forma] ?? 0
  const descuento = pesos((resto * porcentaje) / 100)
  return { bruto: b, bonificacion: bon, resto, forma: forma ?? null, porcentaje, descuento, aCobrar: pesos(resto - descuento) }
}

/**
 * Cómo está la diferencia. Puro.
 * @param {{ total: number, cobrado: number, correcciones: { id: string, tipo: string, creada_en: string|Date, motivo: string, detalle: any }[],
 *   eventos?: { id: string, que: string, en: string|Date, monto?: number|null, monto_lista?: number|null, venta_pago_id?: string|null, mp_pago_id?: string|null,
 *     pago?: any, encargada?: string|null, nota?: string|null, detalle?: any, usuario?: string }[] }} e
 *   `total`: el vigente. `cobrado`: la suma de los pagos vigentes (⛔ con el saldo restado). Correcciones y eventos, del más viejo al más nuevo.
 */
export function estadoDiferencia({ total, cobrado, correcciones, eventos = [] }) {
  const cambios = correcciones.filter((k) => k.tipo === 'productos' && k.detalle?.cambio_tn)
  if (!cambios.length) return null
  const saldo = eventos.filter((x) => x.que === 'saldo').reduce((s, x) => s + num(x.monto), 0)
  const p = pesos(num(total) - num(cobrado) + saldo)
  const pendiente = nada(p) ? 0 : p

  let tramo = { bonificacion: 0, descuento: 0, forma: null }
  const orden = (x) => new Date(x.creada_en ?? x.en).getTime()
  for (const x of [...correcciones, ...eventos].map((y, i) => ({ y, i })).sort((a, b) => orden(a.y) - orden(b.y) || a.i - b.i).map((z) => z.y)) {
    if (x.que) {
      if (CIERRAN.includes(x.que)) tramo = { bonificacion: 0, descuento: 0, forma: null }
      continue
    }
    const d = x.detalle
    if (x.tipo === 'diferencia') tramo = { bonificacion: num(d?.bonificacion), descuento: num(d?.descuento_forma), forma: d?.forma ?? tramo.forma }
    else if (x.tipo === 'productos' && d?.cambio_tn) tramo = { bonificacion: tramo.bonificacion + num(d.bonificacion), descuento: tramo.descuento + num(d.descuento_forma), forma: d.forma ?? tramo.forma }
  }
  const cobra = pendiente > 0
  const resto = cobra ? pesos(pendiente + tramo.descuento) : 0
  // Bonificada entera ⇒ ⛔ falta nada, pero la bonificación se puede corregir mientras ⛔ haya un cierre.
  const bruto = pendiente >= 0 ? pesos(resto + tramo.bonificacion) : 0

  const ultimo = cambios.at(-1)
  const desde = orden(ultimo)
  const pide = [...eventos].reverse().find((x) => x.que === 'pide_plata' || CIERRAN.includes(x.que))
  const cierre = [...eventos].reverse().find((x) => CIERRAN.includes(x.que) && orden(x) >= desde) ?? null
  const medioPct = num([...correcciones].reverse().find((k) => k.detalle?.regla)?.detalle.regla.medio_pct)
  const motivo = [...eventos].reverse().find((x) => x.que === 'motivo' && orden(x) >= desde)?.detalle?.despues ?? ultimo.motivo

  const estado = cobra ? 'a_cobrar'
    : pendiente < 0 ? (pide?.que === 'pide_plata' ? 'pendiente_devolucion' : 'a_devolver')
      : cierre ? { cobro: 'cobrada', devolucion: 'devuelta', saldo: 'saldo' }[cierre.que] : 'sin_diferencia'
  return {
    estado, pendiente, bruto, bonificacion: bruto > 0 ? pesos(tramo.bonificacion) : 0, resto,
    descuento: cobra ? pesos(tramo.descuento) : 0, forma: tramo.forma,
    porcentaje: cobra && resto > 0 ? Math.round((tramo.descuento / resto) * 10000) / 100 : PORCENTAJE[tramo.forma] ?? 0,
    favor: pendiente < 0 ? { plata: pesos(-pendiente), lista: medioPct > 0 && medioPct < 100 ? pesos(-pendiente / (1 - medioPct / 100)) : pesos(-pendiente), medio_pct: medioPct } : null,
    motivo, cambio: { id: ultimo.id, en: new Date(ultimo.creada_en).toISOString(), pedido: ultimo.detalle.pedido ?? null },
    /** La plata se corrige hasta que se cobra (maqueta v11); bonificada entera también. */
    editable: bruto > 0,
    cobros: eventos.filter((x) => x.que === 'cobro' || x.que === 'devolucion' || x.que === 'saldo').map((x) => {
      const con = x.que === 'cobro' && !x.mp_pago_id ? eventos.find((y) => y.que === 'pago_conectado' && y.venta_pago_id === x.venta_pago_id) : null
      return { id: x.id, que: x.que, en: new Date(x.en).toISOString(), monto: num(x.monto), monto_lista: x.monto_lista == null ? null : num(x.monto_lista),
        venta_pago_id: x.venta_pago_id ?? null, mp_pago_id: x.mp_pago_id ?? con?.mp_pago_id ?? null, pago: x.pago ?? con?.pago ?? null,
        comprobante: x.que === 'cobro' && !!x.encargada, encargada: x.encargada ?? null, nota: x.nota ?? null, forma: x.detalle?.forma ?? null, usuario: x.usuario ?? null }
    }),
    descartados: eventos.filter((x) => x.que === 'descarte').map((x) => String(x.mp_pago_id)),
  }
}
