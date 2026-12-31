/**
 * LA PLATA DEL CAMBIO CON ENVÍO — la cuenta, sin base (sql/107; Bruno 14/17-dic-2026, maqueta v13). La usan el motor
 * (`cambio-envio-plata.mjs`, lo que se cobra) y el monitor (la ficha, la lista y sus ventanas).
 *
 *   · El ENVÍO, sólo por transferencia, a lo que sale. Pagado, sólo sube: se cobra lo que falta.
 *   · La DIFERENCIA a cobrar (lista contra lista): por Transferencia −10% y va en el MISMO pago que el envío; por Mercado Pago, a lista y
 *     aparte. La forma ⛔ viene elegida y se corrige hasta el primer cobro.
 *   · A FAVOR: en plata vuelve lo que pagó (−10% si la compra fue por transferencia); en saldo queda a lista. ⛔ se descuenta del envío y
 *     ⛔ lo frena.
 *   · CANCELADO con plata adentro: se debe TODO lo cobrado, hasta que Administración lo devuelve.
 *   · SALDO A FAVOR y GIFT CARD (18-dic): cubren la diferencia a precio de lista, ⛔ el envío; el −10% va sobre lo que falta. ⛔ son plata: al
 *     cancelar vuelven solos al saldo o a la tarjeta.
 *   · AGREGAR un producto suma a la misma diferencia. Lo que quedó a favor y YA se resolvió (devuelto, de saldo, desestimado) ⛔ lo paga.
 */
import { pesos, PORCENTAJE } from './diferencia.core.mjs'

export const FORMAS_CAMBIO = ['Transferencia', 'Mercado Pago']
/** 🔒 Mercado Pago está bloqueado (Bruno 18-dic): por ahora sólo Transferencia. `CAMBIOS_CON_MERCADO_PAGO=si` es sólo para las pruebas. */
export const MERCADO_PAGO_EN_CAMBIOS = false
export const conMercadoPago = (env = globalThis.process?.env) => MERCADO_PAGO_EN_CAMBIOS || env?.CAMBIOS_CON_MERCADO_PAGO === 'si'
/** Lo que cubre la diferencia sin ser plata que entra. */
export const SALDO = 'Saldo a favor', GIFT = 'Gift card'
const cubre = (x) => [SALDO, GIFT].includes(x.detalle?.forma)

/** Las marcas que tienen el cambio con envío. Stunned vive en la base de Zattia, con su tienda (Bruno 18-dic: «tiene que entrar stunned también»). */
export const MARCAS_CAMBIO_ENVIO = ['bdi', 'zattia', 'stunned']
/** Dónde se puede recibir lo que vuelve, la más común primero: entra al stock de donde llegó. */
export const RECIBE_EN = { bdi: ['deposito_minorista', 'local'], zattia: ['local', 'deposito'], stunned: ['local', 'deposito'] }
/** A los cuántos días sin volver se le avisa a Administración (Bruno 18-dic). ⛔ se cierra solo. */
export const DIAS_VUELTA = 20
const num = (v) => (v == null || v === '' ? 0 : Number(v) || 0)
const suma = (l, k) => pesos(l.reduce((s, x) => s + num(x[k]), 0))
/** El % con que se pagó la COMPRA: en Tienda Nube sólo la transferencia lo lleva. */
export const pctDeLaCompra = (medioTn) => (medioTn === 'wire_transfer' ? PORCENTAJE.Transferencia : 0)

/** Lo que se cobra de una diferencia de lista con esa forma de pago. */
export function diferenciaConForma(lista, forma) {
  const porcentaje = forma === 'Transferencia' ? PORCENTAJE.Transferencia : 0
  const descuento = pesos((num(lista) * porcentaje) / 100)
  return { porcentaje, descuento, monto: pesos(num(lista) - descuento) }
}

/** El `origen_ref` (origen `postventa`) de la venta en que termina un cambio con envío. */
export const VENTA_DE_CAMBIO = 'cambio-envio:'
/**
 * 🔒 Las marcas cuyos cambios con envío SALEN a Logística. En las demás «Enviar a preparar» ⛔ envía y `GET /internal-orders` ⛔ los muestra.
 * Logística avisa que salieron desde el 22-dic (`channel: exchange`). Stunned desde el 22-dic; BDI y Zattia desde el 31-dic (Ger confirmó el
 * 23-dic que lee lo que sale del Local de Zattia). Cada marca se suma con el sí de Bruno. Sin marca ⇒ apagado. `CAMBIOS_A_LOGISTICA=si` es sólo para las pruebas.
 */
export const MARCAS_EN_LOGISTICA = Object.freeze(['stunned', 'bdi', 'zattia'])
export const cambiosEnLogistica = (marca, env = globalThis.process?.env) => MARCAS_EN_LOGISTICA.includes(marca) || env?.CAMBIOS_A_LOGISTICA === 'si'

/** El código de la etiqueta, sin espacios y en mayúsculas; null si ⛔ parece uno. */
export function leerSeguimiento(v) {
  const t = String(v ?? '').replace(/\s+/g, '').toUpperCase()
  return /^[A-Z0-9-]{6,40}$/.test(t) && /\d/.test(t) ? t : null
}
/** El código de PRECARGA que da el correo al cotizar (Bruno 18-dic). ⛔ es el de seguimiento: sirve hasta generar la etiqueta. */
export function leerPrecarga(v) {
  const t = String(v ?? '').replace(/\s+/g, '').toUpperCase()
  return /^[A-Z0-9-]{2,40}$/.test(t) ? t : null
}
/**
 * Por qué ⛔ se puede ese retorno, o null. La inversa la hace sólo Andreani. En Zattia y Stunned «No vuelve» va sólo si el envío sale más caro
 * que el producto (Bruno 14-dic); en BDI, siempre. `sale`: lo que tenía la clienta.
 * @param {{ marca: any, camino: any, transporte: any, envio: any, sale: any, motivo?: string | null, detalle?: any }} x
 */
export function frenoRetorno({ marca, camino, transporte, envio, sale, motivo = null, detalle = null }) {
  // El REDESPACHO ⛔ es una logística inversa: lo que vuelve es el paquete original, que el correo devuelve solo.
  if (esRedespacho({ motivo, detalle })) return null
  if (camino === 'inversa' && transporte && transporte !== 'Andreani') return 'La logística inversa es sólo por Andreani.'
  // En una falla, si vuelve lo decide Administración al revisarla (Bruno 19-dic: «en Zattia lo define Administración»).
  if (camino !== 'novuelve' || marca === 'bdi' || esFalla({ motivo, detalle })) return null
  const producto = suma((sale ?? []).map((s) => ({ n: num(s.precio) * num(s.cantidad) })), 'n')
  return envio != null && num(envio) > producto ? null : 'No vuelve: sólo si el envío sale más caro que el producto.'
}
/** ¿Es el «Enviar otro» de una FALLA (parte 6c)? Lleva el motivo y la falla de donde salió. */
export const esFalla = (c) => c?.motivo === MOTIVO_FALLA && !!c?.detalle?.falla?.id
export const MOTIVO_FALLA = 'Falla'

/**
 * EL REDESPACHO (Bruno 21-dic, punto 1010 «Reenvíos y pérdidas»): volver a mandarle a la clienta lo que ⛔ le llegó. Es un cambio con envío
 * del MISMO producto al MISMO precio (la diferencia da 0) con el envío a cargo nuestro (gasto al salir, como la falla). «Con retorno» espera
 * el paquete original (camino `inversa`, su código en `seguimiento_vuelta`); «Sin retorno», `novuelve` (gasto de post-venta al salir).
 * Sólo si el pedido salió y ⛔ se entregó (eso lo mira el monitor con Tienda Nube y el Correo). ⛔ por falla: la cubre «Registrar falla».
 */
export const MOTIVO_REDESPACHO = 'Redespacho'
export const MOTIVOS_DE_REDESPACHO = { no_retiro: 'No lo retiró', perdido: 'Se perdió en el camino' }
export const esRedespacho = (c) => c?.motivo === MOTIVO_REDESPACHO && !!MOTIVOS_DE_REDESPACHO[c?.detalle?.redespacho?.motivo]
/** El envío lo pagamos nosotros (⛔ se le cobra a la clienta): va a gasto al salir. */
export const envioNuestro = (c) => esFalla(c) || esRedespacho(c)

/** «Retira en el local» (sql/132): viene del Depósito por la Reposición de Zattia, que es la que lleva los CB. BDI ⛔. */
export const MARCAS_RETIRO = ['zattia', 'stunned']

/** ¿Este cambio todavía espera el producto viejo? */
export const esperaVuelta = (c) => c.estado === 'en_curso' && !['novuelve', 'retira'].includes(c.camino) && !c.recibido_en && !c.no_volvio_en
/** Por qué todavía ⛔ se recibe el viejo, o null. */
export function frenoRecibir(c) {
  if (c.recibido_en) return 'Ya se recibió.'
  if (c.no_volvio_en) return 'Figura como «No volvió».'
  if (!esperaVuelta(c)) return 'No hay nada que recibir.'
  if (c.camino === 'inversa') return c.salio_en ? null : 'El pedido todavía no salió.'
  return frenoEtiqueta(c) ?? (c.seguimiento_vuelta ? null : 'Primero la etiqueta de vuelta.')
}
/** Por qué todavía ⛔ va la etiqueta, o null. Lo que quedó a favor ⛔ la frena (Bruno 14-dic). */
export function frenoEtiqueta(c) {
  const p = c.plata
  return c.envio == null || p.falta_forma || p.transferencia.monto > 0 || p.mercado_pago > 0 ? 'Primero el cobro.' : null
}
/** Por qué todavía ⛔ se envía a preparar, o null. */
export const frenoEnviar = (c) => frenoEtiqueta(c) ?? (!c.seguimiento ? 'Primero la etiqueta.' : c.camino === 'primero' && !c.recibido_en ? 'Primero recibir el producto.' : c.direccion && !c.destino ? 'Falta la dirección.' : null)

/** Los campos de la dirección a la que se manda, sólo si retiró en el local. */
const CAMPOS_DESTINO = ['calle', 'numero', 'piso', 'depto', 'cp', 'localidad', 'provincia']
const PEDIDOS_DESTINO = { calle: 'la calle', numero: 'el número', cp: 'el código postal', localidad: 'la localidad', provincia: 'la provincia' }
/** @returns {{ ok: true, destino: Record<string, string>, texto: string } | { ok: false, falta: string, campo: string }} */
export function leerDestino(d) {
  const destino = {}
  for (const k of CAMPOS_DESTINO) { const t = String(d?.[k] ?? '').trim().replace(/\s+/g, ' ').slice(0, 80); if (t) destino[k] = t }
  for (const [campo, falta] of Object.entries(PEDIDOS_DESTINO)) if (!destino[campo]) return { ok: false, falta, campo }
  const { calle, numero, piso, depto, cp, localidad, provincia } = destino
  return { ok: true, destino, texto: [`${calle} ${numero}`, piso && `piso ${piso}`, depto && `depto ${depto}`, `${localidad} (${cp})`, provincia].filter(Boolean).join(', ') }
}

/**
 * Cómo está la plata de un cambio. Puro.
 * @param {{ estado: string, envio?: number|null, forma?: string|null, diferencia: number, medio_pct?: number, eventos?: any[], motivo?: string|null, detalle?: any, camino?: string|null }} c
 *   `diferencia`: a lista (> 0 la clienta debe, < 0 le queda a favor). `eventos`: las filas de `cambio_envio_pago`, la más vieja primero.
 */
export function plataDelCambio({ estado, envio = null, forma = null, diferencia, medio_pct = 0, eventos = [], motivo = null, detalle = null, camino = null }) {
  // La que se retira en el local (sql/132): la diferencia la cobra o la devuelve la Caja. Acá ⛔ se debe nada.
  if (camino === 'retira') diferencia = 0
  // Una FALLA (parte 6c): el envío va a cargo nuestro (⛔ se le cobra: es un gasto al cerrar) y la diferencia de un modelo más caro se puede
  // bonificar (Bruno 19-dic: «aca se puede bonificar la diferencia tambien, como opcional»). Lo que le queda a favor sigue el camino de siempre.
  const deFalla = esFalla({ motivo, detalle }), bonifica = deFalla && !!detalle?.falla?.bonifica
  const de = (que) => eventos.filter((x) => x.que === que)
  const todos = de('cobro'), cobros = todos.filter((x) => !cubre(x))
  const pagado = { total: suma(cobros, 'monto'), envio: suma(cobros, 'monto_envio'), diferencia: suma(cobros, 'monto_diferencia') }
  const cubierto = suma(todos.filter(cubre), 'monto')
  const devuelto = suma(de('devolucion'), 'monto')
  const enCurso = estado === 'en_curso', pct = num(medio_pct)

  // Lo que quedó a favor y ya se resolvió: de ahí en más ⛔ cuenta. `monto_lista` es de la 121: lo de antes, lo que da la cuenta.
  const ultimo = (que) => eventos.findLast((x) => x.que === que)
  const resuelve = estado === 'cancelado' ? null : ultimo('saldo') ?? ultimo('desestimado') ?? ultimo('pide_plata') ?? null
  const resuelto = resuelve ? (resuelve.monto_lista == null ? pesos(Math.max(-num(diferencia), 0)) : num(resuelve.monto_lista)) : 0
  const bruta = pesos(num(diferencia) + resuelto), bonificado = bonifica && bruta > 0 ? bruta : 0
  const neta = pesos(bruta - bonificado), debe = neta > 0

  const restante = pesos(Math.max(neta - cubierto, 0)), d = diferenciaConForma(restante, forma)
  const faltaEnvio = enCurso && envio != null && !envioNuestro({ motivo, detalle }) ? pesos(Math.max(num(envio) - pagado.envio, 0)) : 0
  const faltaDif = enCurso && restante > 0 && forma ? pesos(Math.max(d.monto - pagado.diferencia, 0)) : 0
  const transferencia = { envio: faltaEnvio, diferencia: forma === 'Transferencia' ? faltaDif : 0 }

  const lista = resuelve ? resuelto : pesos(Math.max(-neta, 0))
  const plata = resuelve?.que === 'pide_plata' && resuelve.monto != null ? num(resuelve.monto) : pesos(lista * (1 - pct / 100))
  const favor = !lista || estado === 'cancelado' ? null : {
    lista, plata, medio_pct: pct,
    estado: ultimo('devolucion') ? 'devuelta' : resuelve?.que === 'saldo' ? 'saldo' : resuelve?.que === 'desestimado' ? 'desestimada' : resuelve ? 'pendiente_devolucion' : 'a_decidir',
  }
  const aDevolver = estado === 'cancelado' ? pesos(Math.max(pagado.total - devuelto, 0)) : 0
  return {
    pagado, devuelto,
    /** Falla: el envío es nuestro y lo bonificado de la diferencia (a lista). */
    falla: deFalla ? { envio_nuestro: envio == null ? null : num(envio), bonificado } : null,
    /** Redespacho: el envío es nuestro. */
    redespacho: esRedespacho({ motivo, detalle }) ? { envio_nuestro: envio == null ? null : num(envio) } : null,
    /** Pagado con saldo a favor o gift card, a precio de lista; y lo que todavía pueden cubrir. */
    cubierto, por_cubrir: enCurso ? pesos(Math.max(restante - pagado.diferencia / (1 - d.porcentaje / 100), 0)) : 0,
    diferencia: debe ? { lista: neta, forma, ...d } : null,
    /** La forma de pago pendiente de elegir. */
    falta_forma: enCurso && restante > 0 && !forma,
    /** Lo que falta cobrar, por cada camino: la transferencia es UN pago (envío + diferencia). */
    transferencia: { ...transferencia, monto: pesos(transferencia.envio + transferencia.diferencia) },
    mercado_pago: forma === 'Mercado Pago' ? faltaDif : 0,
    favor,
    /** Cancelado con plata adentro: lo que falta devolverle. */
    a_devolver: aDevolver,
    /** Lo que Administración tiene para devolver ahora: la diferencia a favor pedida, o todo lo del cancelado. */
    pendiente_devolucion: aDevolver || (favor?.estado === 'pendiente_devolucion' ? plata : 0),
    forma_editable: enCurso && debe && !(pagado.diferencia > 0),
    cobros: eventos.filter((x) => ['cobro', 'devolucion', 'saldo'].includes(x.que)).map((x) => {
      const con = x.que === 'cobro' && !x.mp_pago_id ? eventos.find((y) => y.que === 'pago_conectado' && y.cobro_id === x.id) : null
      return { id: x.id, que: x.que, en: new Date(x.en).toISOString(), monto: num(x.monto), monto_envio: num(x.monto_envio), monto_diferencia: num(x.monto_diferencia),
        monto_lista: x.monto_lista == null ? null : num(x.monto_lista), forma: x.detalle?.forma ?? null, mp_pago_id: x.mp_pago_id ?? con?.mp_pago_id ?? null, pago: x.pago ?? con?.pago ?? null,
        comprobante: x.que === 'cobro' && !!x.encargada, encargada: x.encargada ?? null, nota: x.nota ?? null, usuario: x.usuario ?? null }
    }),
    descartados: de('descarte').map((x) => String(x.mp_pago_id)),
  }
}
