/**
 * CAMBIAR PRODUCTO de un pedido de Tienda Nube desde Areben Gestión — LA CUENTA (Bruno 12/13-dic-2026; maqueta v6.6 cerrada,
 * https://claude.ai/artifact/GnSR6WsB4oi6w1i2bJzmUS). Puro y JS plano: lo usan la ventana y el servidor (`api/_erp-cambio-tn.js`),
 * que la vuelve a correr antes de aplicar (⛔ confía en el total del navegador).
 *
 * Los descuentos REGLA POR REGLA (Bruno 12-dic: «en principio tiene que ser la 2»), y la que cambia los confirma con el tilde:
 *   · el progresivo: lo calcula RESORTY sobre el carrito nuevo (Bruno 13-dic, «Del cálculo de Resorty»; llega en `progresivo`);
 *   · el cupón del pedido: el % sobre lo que queda; uno de monto fijo, el mismo monto;
 *   · el del medio de pago: su % sobre lo que queda (22861: 10%).
 * Si el cambio SUBE (Bruno 12-dic: «es la B siempre, siempre»): el descuento del medio de pago queda sobre lo ya pagado, y la
 * DIFERENCIA se cobra por afuera con el % de la forma con la que se paga (Transferencia −10%; Efectivo −15% sólo si retira). La
 * bonificación (Bruno 13-dic: «un descuento manual sobre esa diferencia») se resta ANTES del % («Sí, así»).
 * Pedido SIN PAGAR (Bruno 13-dic: «Sí, también sin pagar»): ⛔ hay diferencia que cobrar: el total nuevo es el que paga en TN.
 * Y si sube, también se puede BONIFICAR (reporte de Bruno #c4203369, 20-dic): se resta de la base nueva ANTES del % del medio
 * de pago, igual que en el pagado ⇒ «Toda» deja el total como estaba. La paga en TN con el total ya bonificado.
 */

export const FORMAS = { Transferencia: 10, Efectivo: 15 }
const r2 = (n) => Math.round(Number(n) * 100) / 100
const num = (v) => (v == null || v === '' ? 0 : Number(v) || 0)

/** Las formas de pago para la diferencia: Efectivo sólo si el pedido es para retirar (Bruno 12-dic). */
export const formasDe = (retira) => (retira ? ['Transferencia', 'Efectivo'] : ['Transferencia'])

/**
 * @param {{ pedido: { subtotal: number, envio: number, total: number, promo: number, retira: boolean,
 *            medio: { monto: number, nombre?: string|null, pct: number }, cupon: { monto: number, codigo?: string|null, tipo?: string|null, valor?: number|null } },
 *   lineas: { precio: number, cantidad: number }[], progresivo: number, progresivoTexto?: string|null,
 *   tildes?: { prog?: boolean, cupon?: boolean, medio?: boolean }, bonificacion?: number|null, forma?: string|null, pagado: boolean }} e
 */
export function cuentasCambio(e) {
  const p = e.pedido
  const t = e.tildes || {}
  // El % de la forma de pago sale de Tienda Nube (descuento ÷ lo que queda). En un pedido sano da entero (22861 original: 10%); en uno
  // que TN ya editó mal da cualquier cosa (22861 el 13-dic: 1 funda con el progresivo de 2 ⇒ 24,29%) ⇒ ⛔ se cambia (`noCierra`).
  const pctCrudo = num(p.medio?.pct)
  const noCierra = !!p.sinDesglose || (num(p.medio?.monto) > 0 && Math.abs(pctCrudo - Math.round(pctCrudo)) > 0.05)
  const pct = Math.round(pctCrudo)
  const sub = r2((e.lineas || []).reduce((s, l) => s + num(l.precio) * num(l.cantidad), 0))
  const prog = t.prog === false ? 0 : r2(Math.min(num(e.progresivo), sub))
  const cupTipo = p.cupon?.tipo
  const cupBase = sub - prog
  const cup = t.cupon === false || !(num(p.cupon?.monto) > 0) ? 0
    : r2(Math.min(cupTipo === 'percentage' ? cupBase * num(p.cupon.valor) / 100 : num(p.cupon.monto), cupBase))
  const baseNueva = r2(sub - prog - cup)
  const baseVieja = p.baseReglas != null ? r2(num(p.baseReglas)) : r2(num(p.subtotal) - num(p.promo) - num(p.cupon?.monto))
  const medioNuevo = t.medio === false ? 0 : r2(baseNueva * pct / 100)
  const envio = num(p.envio)
  const tA = r2(num(p.total))
  const descuentos = [
    ...(num(e.progresivo) > 0 || num(p.promo) > 0 ? [{ k: 'prog', nombre: e.progresivoTexto || 'Progresivo', antes: num(p.promo), monto: prog, on: t.prog !== false }] : []),
    ...(num(p.cupon?.monto) > 0 ? [{ k: 'cupon', nombre: `Cupón${p.cupon.codigo ? ` ${p.cupon.codigo}` : ''}`, antes: num(p.cupon.monto), monto: cup, on: t.cupon !== false }] : []),
  ]
  const bruto = r2(baseNueva - baseVieja)
  const sube = e.pagado && bruto > 0.01
  let tN, bonificacion = 0, resto = 0, descForma = 0, forma = null, medioFinal = medioNuevo
  if (sube) {
    // El del medio de pago se queda con lo que ya se pagó; la diferencia lleva el de la forma con la que se paga.
    descuentos.push({ k: 'medio', nombre: medioNombre(p), antes: num(p.medio?.monto), monto: num(p.medio?.monto), on: true, fijo: true })
    bonificacion = e.bonificacion == null ? 0 : r2(Math.min(Math.max(num(e.bonificacion), 0), bruto))
    resto = r2(bruto - bonificacion)
    forma = e.forma && formasDe(p.retira).includes(e.forma) ? e.forma : null
    descForma = forma && resto > 0.01 ? r2(resto * FORMAS[forma] / 100) : 0
    tN = r2(tA + resto - descForma)
  } else {
    // Sin pagar y sube: la bonificación baja la base antes del % del medio de pago (#c4203369).
    if (!e.pagado && bruto > 0.01 && e.bonificacion != null) bonificacion = r2(Math.min(Math.max(num(e.bonificacion), 0), bruto))
    const base = r2(baseNueva - bonificacion)
    if (bonificacion > 0) medioFinal = t.medio === false ? 0 : r2(base * pct / 100)
    if (num(p.medio?.monto) > 0 || num(p.medio?.pct) > 0) descuentos.push({ k: 'medio', nombre: medioNombre(p), antes: num(p.medio?.monto), monto: medioFinal, on: t.medio !== false })
    tN = r2(base - medioFinal + envio)
  }
  const dif = r2(tN - tA)
  return {
    noCierra, sub, prog, cup, baseNueva,
    /** El desglose que queda guardado en la venta (motor `detalle.regla`): con él se rehace la cuenta de un segundo cambio. */
    regla: { base: baseNueva, medio_pct: pct, medio_nombre: p.medio?.nombre ?? null,
      cupon_cliente: p.cupon?.codigo || p.cupon?.tipo ? { codigo: p.cupon.codigo ?? null, tipo: p.cupon.tipo ?? 'absolute', valor: num(p.cupon.valor ?? p.cupon.monto) } : null }, medio: sube ? num(p.medio?.monto) : medioFinal, envio, bruto, sube, bonificacion, resto, forma, descForma,
    porcentaje: forma ? FORMAS[forma] : null, descuentos, antes: tA, ahora: tN, dif,
    /** Qué falta para el paso «Diferencia»: con un cambio que sube y algo por cobrar, la forma de pago. */
    pideForma: sube && resto > 0.01,
    /** ¿Se ofrece «Bonificar la diferencia»? Cuando el cambio sube, pagado o sin pagar (#c4203369). */
    puedeBonificar: bruto > 0.01,
    formas: formasDe(p.retira),
  }
}

const medioNombre = (p) => `${p.medio?.nombre || 'Forma de pago'}${p.medio?.pct ? ` ${Math.round(p.medio.pct * 100) / 100}%` : ''}`

/** A cobrar / A devolver / Sin diferencia (la maqueta). */
export const queDiferencia = (dif) => (dif > 0.01 ? 'cobrar' : dif < -0.01 ? 'devolver' : 'igual')

/** ¿Se puede aplicar? Productos tocados, motivo, y la forma si hace falta. */
export function listo({ hayCambio, motivo, cuentas, quedanProductos }) {
  if (!hayCambio || !motivo || !quedanProductos || cuentas.noCierra) return false
  return !cuentas.pideForma || !!cuentas.forma
}

/**
 * DEVUELTO EN PARTE (Bruno 29-dic, Zattia #7914: «que se pueda editar aun habiendo devuelto la plata»): Tienda Nube ⛔ deja editar ese
 * pedido ⇒ «Eliminar» cambia la venta y el stock, ⛔ el pedido de TN. ⛔ Entra otro producto: Logística lee el pedido de TN y ⛔ lo vería.
 */
export const devueltoEnParte = (p) => p?.pago === 'partially_refunded'

/**
 * El pedido de TN sin lo que ya salió sólo en Areben Gestión (`venta_correccion.detalle.tn_lineas`: cuánto QUEDA de cada renglón) y con
 * el total que dejó ese cambio. TN sigue mandando el pedido entero. `sacadas` obliga a rehacer la cuenta con la `regla` guardada.
 * @param {any} p @param {{ lineas: { linea_id: number, cantidad: number }[], total: number }|null} s
 */
export function sinSacadas(p, s) {
  if (!s?.lineas?.length) return p
  const quedan = new Map()
  for (const l of s.lineas) quedan.set(Number(l.linea_id), Math.min(num(l.cantidad), quedan.get(Number(l.linea_id)) ?? Infinity))
  return { ...p, sacadas: true, total: num(s.total),
    productos: p.productos.map((x) => ({ ...x, cantidad: Math.min(x.cantidad, quedan.get(x.linea_id) ?? x.cantidad) })).filter((x) => x.cantidad > 0) }
}

export const MOTIVOS = ['Sin stock', 'El cliente pidió otro', 'Otro']

/**
 * Un pedido YA cambiado desde Areben Gestión queda en Tienda Nube con un cupón SIN código (el que lleva el total) y sin el descuento
 * de la forma de pago ⇒ la cuenta ⛔ se puede rehacer desde TN. Con el desglose guardado en el cambio anterior (`regla`, motor
 * `venta_correccion.detalle.regla`) se rehace; sin él (pedido sin pagar ya cambiado, o un cambio de antes del 13-dic) ⇒ `sinDesglose`.
 * @param {any} p el pedido de TN (`resumenPedido` del motor) @param {{ base: number, medio_pct: number, medio_nombre?: string|null, cupon_cliente?: { codigo: string|null, tipo: string, valor: number }|null }|null} regla
 */
export function conDesglose(p, regla) {
  const corrector = num(p.cupon?.monto) > 0 && !p.cupon?.codigo
  if (!corrector && !p.sacadas) return p
  if (!regla || regla.base == null) return { ...p, sinDesglose: true }
  const pct = num(regla.medio_pct)
  const cc = regla.cupon_cliente
  return {
    ...p, promo: 0, baseReglas: num(regla.base),
    cupon: cc ? { monto: num(cc.valor), codigo: cc.codigo ?? null, tipo: cc.tipo, valor: num(cc.valor) } : { monto: 0, codigo: null, tipo: null, valor: null },
    medio: { monto: r2(num(regla.base) * pct / 100), nombre: regla.medio_nombre ?? p.medio?.nombre ?? null, pct },
  }
}
