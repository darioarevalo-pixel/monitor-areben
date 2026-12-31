/**
 * LA DEVOLUCIÓN DE UNA COMPRA YA RECIBIDA — las reglas, sin base (sql/127; Bruno 21-dic-2026, relevamiento `/flujo`; diagrama aprobado
 * https://claude.ai/artifact/KZYCKpZNR7A4DB7HrxhiaR). La usan el motor (`devolucion-compra.mjs`, lo que se guarda) y el monitor (la ficha y su
 * ventana: `lib/erp/devolucion.core.js` las importa de acá).
 *
 * 🔴 ⛔ Es la «devolución» de la Caja (`devolucion.core.mjs`, contrato §17): aquélla es la plata de una venta del local; ésta, una clienta que
 * ya recibió su compra online y la quiere devolver.
 *
 *   · La SOLICITUD la carga el Local desde la ficha de la venta, hasta 30 días desde que la recibió. El sistema calcula TODAS las opciones.
 *   · Primero se ofrece que SE QUEDE el producto con un CUPÓN (BDI 200%, Zattia 100% por ahora) del precio con que se vendió: el PROMOCIONAL si
 *     tenía, si no el de lista; ⛔ se le resta el descuento por forma de pago ni el cupón (Bruno 22-dic). «Devuelve y cupón» ⛔ existe:
 *     «si vamos a mandar cupon es para que se quede lo que tiene, no para que devuelva lo que tiene».
 *   · Si quiere la plata: VUELVE sólo si conviene. ⛔ vuelve si la etiqueta cuesta lo mismo o más que el producto; con PRECIO PROMOCIONAL, tampoco si la
 *     ganancia de la venta es igual o menor que la etiqueta. Si no vuelve, se queda el producto y se le devuelve la plata igual.
 *   · La etiqueta la emite y la paga el Local: Correo Argentino, de sucursal a sucursal (Andreani sólo si la localidad ⛔ tiene Correo).
 *     Si el producto ⛔ llega a los 20 días de la etiqueta, la devolución se CANCELA sola (Bruno 21-dic: sin producto ⛔ hay devolución).
 *   · Recibe y revisa el Local o el Depósito, donde llegue. Usado o dañado: elige quien recibe (reenviar sin devolver · una parte · todo).
 *     Con falla: pasa a Administración. «Reenviar sin devolver» sigue ABIERTA hasta que sale o la retira (Bruno 22-dic, sql/131).
 *   · Un CONJUNTO (la bikini) se devuelve ENTERO (Bruno 22-dic): `conjuntoPartido` de `conjuntos.mjs`.
 *   · Administración devuelve a mano, con la misma forma de pago, SÓLO lo de los productos (⛔ el envío), y la registra.
 *   · «NO LA RECIBIÓ» (Bruno 31-dic, #7866): el pedido salió, ⛔ llegó y ya ⛔ lo quiere. Vuelve ENTERO el mismo paquete: ⛔ hay cupón, etiqueta
 *     ni plazo de 30 días. Nace «A recibir» y, cuando llega, se devuelve el TOTAL con el envío. ⛔ Se cancela sola: los tiempos son del correo.
 * Lo que vuelve se cuenta a COSTO (Bruno 21-dic: ⛔ «recuperar la funda para vender a lista»).
 */
import { DEVOLUCIONES, FORMAS_DEVOLUCION, gananciaDe, LIMITE_CUPON, REGLA_FALLA } from './falla-envio.core.mjs'

/** El cupón para que se quede el producto, en % del precio con que se vendió (Bruno 21-dic: BDI «200 de lista»; Zattia «100% de lista» por ahora; 22-dic: «si tiene precio promocional», de ése). */
export const REGLA_DEVOLUCION = { bdi: { cupon: 200 }, zattia: { cupon: 100 }, stunned: { cupon: 100 } }
/** Lo que se calcula que cuesta la etiqueta de vuelta hasta que el Local cargue la real. ⚠️ SIN MEDIR (~ el envío de ida): `¿?` de Bruno. */
export const ETIQUETA_REFERENCIA = 7000
/** Hasta cuántos días desde que la recibió se pide (Bruno 21-dic: «1 y 2 estan bien»). */
export const DIAS_DEVOLUCION = 30
/** A los cuántos días de la etiqueta, sin el producto, se cancela sola (Bruno 21-dic). */
export const DIAS_CANCELA = 20

export const ESTADOS = ['solicitada', 'propuesta', 'etiqueta', 'vuelve', 'revisar', 'pendiente', 'devuelta', 'cupon', 'reenviar', 'reenviada', 'cancelada']
/** Cerrada: ⛔ tiene paso ni se cancela. */
export const CERRADAS = ['devuelta', 'cupon', 'reenviada', 'cancelada']
export const OPCIONES = { cupon: 'Se queda + cupón', vuelve: 'Devuelve + la plata', queda: 'Se queda + la plata' }
export const VIAS = ['correo', 'andreani', 'local']
export const DONDES = ['local', 'deposito']
export const COMOS = ['bien', 'usado', 'falla']
export const DECISIONES = ['reenviar', 'parte', 'todo']
/** El depósito de cada marca donde entra lo que llegó (como `RECIBE_EN` del cambio con envío). */
export const depositoDe = (marca, donde) => (donde === 'local' ? 'local' : marca === 'bdi' ? 'deposito_minorista' : 'deposito')
export { DEVOLUCIONES, FORMAS_DEVOLUCION }

const r2 = (n) => Math.round(Number(n) * 100) / 100
const cien = (n) => Math.round(n / 100) * 100
const DIA = 86_400_000

/**
 * Lo PAGADO por cada línea: su importe con el descuento del pedido repartido (cupón, promo), ⛔ el envío (Bruno 21-dic: «le devuelvo solo
 * el monto en productos»). #7742: sweater $ 58.990 con el −10% del cupón ⇒ $ 53.091.
 * @param {{ importe: number }[]} lineas  @param {{ subtotal: number, total: number, envio?: number }} venta
 */
export function pagadoDeLineas(lineas, { subtotal, total, envio = 0 }) {
  const productos = Math.max(0, Number(total) - (Number(envio) || 0))
  const f = Number(subtotal) > 0 ? Math.min(1, productos / Number(subtotal)) : 1
  return lineas.map((l) => r2(Number(l.importe) * f))
}

/**
 * «No la recibió»: lo que se devuelve, el TOTAL con el envío. ⛔ Más de lo que de verdad pagó (📏 31-dic: 2 de 787 ventas online cobraron distinto).
 * @param {{ total: number, cobrado: number, envio?: number }} x  @returns {{ total: number, envio: number, productos: number }}
 */
export function totalSinRecibir({ total, cobrado, envio = 0 }) {
  const t = r2(Math.max(0, Math.min(Number(total) || 0, Number(cobrado) || 0))), e = r2(Math.min(t, Math.max(0, Number(envio) || 0)))
  return { total: t, envio: e, productos: r2(t - e) }
}

/** El plazo: hasta 30 días desde que la recibió. Sin fecha de entrega, ⛔ se frena (la dice Tienda Nube). */
export function plazoDeDevolucion({ recibida }, ahora = Date.now()) {
  const t = Date.parse(recibida ?? '')
  if (!Number.isFinite(t)) return { vence: null, freno: null }
  const vence = new Date(t + DIAS_DEVOLUCION * DIA).toISOString()
  return { vence, freno: ahora > t + DIAS_DEVOLUCION * DIA ? `Pasaron más de ${DIAS_DEVOLUCION} días desde que la recibió.` : null }
}

/**
 * ¿Tenía PRECIO PROMOCIONAL? (Bruno 22-dic: «el precio inicial… se llama precio de lista… luego se van haciendo descuentos… ahi se llama precio
 * promocional… algo que esta en descuento es algo que tiene precio promocional», sea SALE o no). Los dos, vigentes el día de la venta
 * (`producto_precio`: `online` = lista, `oferta` = promocional; sin descuento, la oferta es igual a la lista). ⛔ se adivina por lo cobrado: la
 * pieza de una bikini lleva su parte del precio del conjunto y parecía rebajada (📏 130 líneas de Zattia en 30 días).
 */
export const conPromocional = ({ lista, promocional }) => Number(promocional) > 0 && Number(lista) > 0 && Number(promocional) < Number(lista)

/**
 * ¿Vuelve el producto? (Bruno 21-dic: «no puede salir el envio mas caro que el costo del producto, y tampoco vuelve si el margen actual en
 * la venta es igual o menos que el costo del envio» · «completamente sirve solo para prendas de sale»).
 * @returns {{ vuelve: boolean, por: string }}
 */
export function vuelveDe({ costo, gana, etiqueta, sale = false }) {
  if (!(Number(costo) > Number(etiqueta))) return { vuelve: false, por: 'La etiqueta cuesta más que el producto.' }
  if (sale && !(Number(gana) > Number(etiqueta))) return { vuelve: false, por: 'Con precio promocional, la etiqueta se come la ganancia.' }
  return { vuelve: true, por: sale ? 'El producto y la ganancia pesan más que la etiqueta.' : 'El producto cuesta más que la etiqueta.' }
}

/**
 * TODAS las opciones con lo que nos deja cada una (la venta al final), de la mejor a la peor para nosotros, y cuál se le ofrece.
 *   · Se queda + cupón: la ganancia menos lo que nos cuesta el cupón (la mercadería que se lleva: `costoLista` de la falla).
 *   · Devuelve + la plata: la venta se deshace y el producto vuelve a costo ⇒ perdemos la etiqueta.
 *   · Se queda + la plata: perdemos el costo del producto.
 * 🔴 Con un producto SIN COSTO cargado ⛔ se calcula: `sinCosto`, sin ganancia ni opciones, y `vuelve: null` ⇒ si quiere la plata, lo dice
 * Administración (como el «¿vuelve?» de la falla).
 * `precio` de cada línea: con cuánto se vendió, antes de los descuentos del pedido (cupón, forma de pago). De ahí sale el cupón; `base` es la suma.
 * @param {{ marca: string, lineas: Array<{ pagado: number, precio?: number|null, lista?: number|null, costo?: number|null, cantidad: number, sale?: boolean, nombre?: string }>,
 *   envio?: number, envioCosto?: number, local?: boolean, cobro?: any, etiqueta?: number|null }} x
 */
export function opcionesDe({ marca, lineas, envio = 0, envioCosto = 0, local = false, cobro = null, etiqueta = null }) {
  const m = marca === 'bdi' ? 'bdi' : marca === 'stunned' ? 'stunned' : 'zattia'
  const pagado = r2(lineas.reduce((s, l) => s + Number(l.pagado) * l.cantidad, 0))
  const lista = r2(lineas.reduce((s, l) => s + (Number(l.lista) > 0 ? Number(l.lista) : Number(l.pagado)) * l.cantidad, 0))
  const de = (l) => [l.precio, l.lista, l.pagado].map(Number).find((x) => x > 0) ?? 0
  const precio = r2(lineas.reduce((s, l) => s + de(l) * l.cantidad, 0))
  const sinCosto = lineas.filter((l) => !(Number(l.costo) > 0)).map((l) => l.nombre ?? 'Producto')
  const sale = lineas.some((l) => l.sale)
  const etq = Number(etiqueta) > 0 ? Number(etiqueta) : ETIQUETA_REFERENCIA
  const pct = REGLA_DEVOLUCION[m].cupon, cupon = cien(precio * pct / 100), cuestaCupon = r2(cupon * REGLA_FALLA[m].costoLista)
  const base = { pagado, lista, precio, sale, etiqueta: etq, etiquetaMedida: Number(etiqueta) > 0, cupon: { pct, monto: cupon, cuesta: cuestaCupon } }
  if (sinCosto.length) return { ...base, costo: null, gana: null, sinCosto, vuelve: null, por: 'Producto sin costo cargado: no se puede calcular.', ofrece: ['cupon'], opciones: [] }
  const costo = r2(lineas.reduce((s, l) => s + Number(l.costo) * l.cantidad, 0))
  const gana = gananciaDe({ pagado, costo, envio, envioCosto, local, cobro })
  const v = vuelveDe({ costo, gana, etiqueta: etq, sale })
  const opciones = [
    { k: 'cupon', t: OPCIONES.cupon, recibe: `Cupón de $ ${cupon.toLocaleString('es-AR')}`, deja: r2(gana - cuestaCupon) },
    { k: 'vuelve', t: OPCIONES.vuelve, recibe: `$ ${Math.round(pagado).toLocaleString('es-AR')} · la etiqueta la paga el Local`, deja: r2(-etq), noVa: !v.vuelve },
    { k: 'queda', t: OPCIONES.queda, recibe: `$ ${Math.round(pagado).toLocaleString('es-AR')}`, deja: r2(-costo), noVa: v.vuelve },
  ].sort((a, b) => b.deja - a.deja)
  return { ...base, costo, gana, sinCosto: [], vuelve: v.vuelve, por: v.por, ofrece: ['cupon', v.vuelve ? 'vuelve' : 'queda'], opciones }
}

/** ¿Vuelve? Lo que calculó el sistema o, sin costo, lo que dijo Administración al cargar la respuesta. null = falta decirlo. */
export const vuelveDev = (d) => (typeof d?.vuelve === 'boolean' ? d.vuelve : d?.numeros?.vuelve ?? null)

/** Sobre qué se calcula el cupón: el precio con que se vendió (las de antes del 22-dic guardaron sólo la lista). */
const baseCupon = (d) => Number(d?.numeros?.precio ?? d?.numeros?.lista ?? d?.numeros?.pagado) || 0
/** El tope del cupón: el 200% de ese precio, como en la falla. */
export const topeCuponDev = (d) => Math.ceil(baseCupon(d) * LIMITE_CUPON / 100 / 100) * 100
/** El cupón ofrecido en la propuesta (lo puede cambiar Administración), si no el de la regla. */
export const cuponOfrecido = (d) => {
  const p = [...(d?.eventos ?? [])].reverse().find((e) => e.que === 'propuesta')
  return Number(p?.detalle?.cupon) || Number(d?.numeros?.cupon?.monto) || 0
}

/** Lo que se le devuelve, según cómo llegó (usado o dañado: lo elige quien recibe; con falla, Administración). */
export function montoADevolver(d) {
  if (d?.respuesta !== 'plata') return 0
  const r = d.recibido, pagado = Number(d.numeros?.pagado) || 0
  if (!r || r.como === 'bien') return pagado
  // «Reenviar» con otro producto que llegó bien (sql/133): se devuelve lo de ése.
  return r.decision === 'todo' ? pagado : r.decision === 'parte' ? Number(r.monto) || 0 : Number(r.bien) || 0
}
/** Completa o parcial, como la falla. */
export const tipoDevolucionDev = (d) => (montoADevolver(d) < (Number(d?.numeros?.pagado) || 0) ? 'parcial' : 'completa')

/** Se cancela hasta que se recibe (después ya entró al stock o se devolvió la plata). */
export const cancelaDevolucion = (d) => !CERRADAS.includes(d?.estado) && !d?.recibido && !d?.recepciones?.length && d?.estado !== 'pendiente'

/** ¿Venció? Esperando el producto más de 20 días desde la etiqueta. */
export function vencidaDev(d, ahora = Date.now()) {
  if (d?.estado !== 'vuelve' || d.recibido || d.recepciones?.length || d.no_recibida) return false
  const t = Date.parse(d.etiqueta_en ?? '')
  return Number.isFinite(t) && ahora - t > DIAS_CANCELA * DIA
}

// ── Los frenos: por qué ⛔ se hace cada paso, o null. Los usa el motor (y la ventana, para no mandar lo que se va a frenar). ──

/** Enviar la propuesta. `admin`: cambia el monto del cupón (hasta el tope); el resto, el de la regla. */
export function frenoPropuestaDev(d, { cupon = null } = {}, { admin = false } = {}) {
  if (d.estado !== 'solicitada') return 'La propuesta ya se envió.'
  if (cupon == null || cupon === '') return null
  const c = Number(cupon)
  if (!(c > 0)) return 'Falta el monto del cupón.'
  if (!admin && Math.abs(c - Number(d.numeros?.cupon?.monto)) > 0.5) return 'El monto del cupón lo cambia Administración.'
  if (c > topeCuponDev(d)) return `El cupón llega hasta $ ${topeCuponDev(d).toLocaleString('es-AR')} (${LIMITE_CUPON}% del precio).`
  return null
}

/** Lo que eligió: `cupon` (con su monto) o `plata` (si ⛔ se sabe si vuelve, lo dice Administración). */
export function frenoRespuestaDev(d, { respuesta, monto = null, vuelve = null }, { admin = false } = {}) {
  if (d.estado !== 'propuesta') return d.estado === 'solicitada' ? 'Primero se envía la propuesta.' : 'La respuesta ya está cargada.'
  if (respuesta === 'cupon') {
    const m = Number(monto)
    if (!(m > 0)) return 'Falta el monto del cupón.'
    if (!admin && Math.abs(m - cuponOfrecido(d)) > 0.5) return 'El monto del cupón lo cambia Administración.'
    if (m > topeCuponDev(d)) return `El cupón llega hasta $ ${topeCuponDev(d).toLocaleString('es-AR')} (${LIMITE_CUPON}% del precio).`
    return null
  }
  if (respuesta !== 'plata') return 'Falta la respuesta.'
  if (d.numeros?.vuelve == null) {
    if (typeof vuelve !== 'boolean') return 'Falta si el producto vuelve.'
    if (!admin) return 'Sin costo cargado: si vuelve lo dice Administración.'
  }
  return null
}

/** La etiqueta (o la trae al local). */
export function frenoEtiquetaDev(d, { via, codigo = null, costo = null }) {
  if (d.estado !== 'etiqueta') return d.estado === 'vuelve' ? 'La etiqueta ya está cargada.' : 'Esta devolución no lleva etiqueta.'
  if (!VIAS.includes(via)) return 'Falta por dónde vuelve.'
  if (via === 'local') return null
  if (!String(codigo ?? '').trim()) return 'Falta el código de seguimiento.'
  if (!(Number(costo) > 0)) return 'Falta el costo de la etiqueta.'
  return null
}

/** Reenviar sin devolver: por dónde sale (con su código y su costo) o la retira en el local. */
export function frenoReenviarDev(d, { via, codigo = null, costo = null }) {
  if (d.estado !== 'reenviar') return d.estado === 'reenviada' ? 'El reenvío ya está cargado.' : 'Esta devolución no se reenvía.'
  if (!VIAS.includes(via)) return 'Falta cómo se le envía.'
  if (via === 'local') return null
  if (!String(codigo ?? '').trim()) return 'Falta el código de seguimiento.'
  if (!(Number(costo) > 0)) return 'Falta el costo del envío.'
  return null
}

/** Recibir. Usado o dañado: qué se hace (y el monto si es una parte); con algo que no está bien, qué tiene. */
export function frenoRecibirDev(d, { donde, como, decision = null, monto = null, nota = null }) {
  if (d.recibido) return 'Ya está recibido.'
  if (d.estado !== 'vuelve') return 'Todavía no se espera el producto.'
  if (!DONDES.includes(donde)) return 'Falta dónde llegó.'
  if (!COMOS.includes(como)) return 'Falta cómo llegó.'
  if (como === 'usado') {
    if (!DECISIONES.includes(decision)) return 'Falta qué se hace.'
    if (decision === 'parte' && !(Number(monto) > 0 && Number(monto) < Number(d.numeros?.pagado))) return 'El monto tiene que ser menos de lo que pagó.'
  }
  if (como !== 'bien' && !String(nota ?? '').trim()) return 'Falta qué tiene.'
  return null
}

/** Con falla, decide Administración. */
export function frenoRevisarDev(d, { decision, monto = null }) {
  if (d.estado !== 'revisar') return 'Esta devolución no está para revisar.'
  if (!DECISIONES.includes(decision)) return 'Falta qué se hace.'
  if (decision === 'parte' && !(Number(monto) > 0 && Number(monto) < Number(d.numeros?.pagado))) return 'El monto tiene que ser menos de lo que pagó.'
  return null
}

/** La plata ya se devolvió (por afuera). */
export function frenoDevueltaDev(d, { tipo, monto, forma }) {
  if (d.estado === 'devuelta') return 'La devolución ya está completada.'
  if (d.estado !== 'pendiente') return 'Esta devolución no tiene plata para devolver.'
  if (!DEVOLUCIONES[tipo]) return 'Falta si fue completa o parcial.'
  if (!(Number(monto) > 0)) return 'Falta el monto.'
  if (Number(monto) > (Number(d.numeros?.pagado) || 0) + 0.5) return d.no_recibida ? 'Es más de lo que pagó.' : 'Es más de lo que pagó por los productos.'
  if (!FORMAS_DEVOLUCION.includes(forma)) return 'Falta la forma de pago.'
  return null
}
