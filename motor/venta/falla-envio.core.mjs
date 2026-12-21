/**
 * LA FALLA DE UNA CLIENTA, CON ENVÍO — las reglas, sin base (sql/122; Bruno 18/19/20-dic-2026, Tablero 2557 parte 6).
 * Árbol de decisiones: https://claude.ai/artifact/LZUyrgZx4sM1Cu4sBVz5gL. La usan el motor (`falla-envio.mjs`, lo que se guarda) y el monitor
 * (la ficha y sus ventanas).
 *
 *   · Hasta 6 MESES desde la entrega (Bruno 18-dic, «luego definimos»). El cambio común sigue en 30 días.
 *   · La ENTREGA filtra primero (Bruno 19-dic): el local ⛔ se le ofrece a quien es de otra provincia. Nunca traba: se puede cambiar de camino.
 *   · Administración ACEPTA (y dice si se puede usar) o RECHAZA con motivo. Sin aceptar ⛔ se ofrece nada.
 *   · La oferta, en orden (Bruno 19-dic: «nuestro mejor plan, luego viene enviar, y luego devolver en dinero»):
 *       1. CUPÓN de Tienda Nube por un % de lo que pagó por ESE producto (límite 200%), a lista, un año, un uso. Si se puede usar, va JUNTO
 *          con una parte en DINERO y se queda el producto («como si fuese rappi»).
 *       2. ENVIAR OTRO (el mismo, u otro modelo: la diferencia se cobra o se bonifica; si es menor, queda a favor o se desestima).
 *       3. DEVOLVER TODO, sólo si lo pide: lo que pagó con el envío inicial («al ser falla nuestra, si devolvemos, tenemos que devolver todo»).
 *   · Si ⛔ se puede usar, ⛔ hay devolución parcial (Bruno 19-dic: «no vamos a devolver parcial algo que no se puede usar»).
 *   · DINERO: la primera oferta la hace el Local (30%); hasta el TECHO (lo que ganamos en esa venta, sin pasar lo que cuesta enviar otro),
 *     Administración.
 *
 * 🔑 Bruno 20-dic: «construyamos y luego definimos las cosas como porcentajes, y reglas» ⇒ los NÚMEROS de `REGLA_FALLA` son PROPUESTA y se
 * cambian acá sin tocar el resto. Lo que se le ofreció a una clienta queda guardado con sus números (`numeros` de sql/122).
 */

export const MESES_FALLA = 6
const DIA_MS = 86_400_000

/** Los números de cada marca. ⚠️ PROPUESTA (Bruno 20-dic: se definen con las primeras fallas cargadas). `costoLista`: lo que nos cuesta un
 * peso de cupón (lo que compra con él, a precio de lista; 📏 19-dic BDI 13,2%, Zattia ~36%; Stunned: costo mediano sobre precio, 82%). */
// 🏁 Bruno 21-dic (las 2 primeras fallas reales, `erp-monitor/posventa/casos.md`): el CUPÓN sale del PRECIO DE LISTA («el cupon si tiene que ser
// de lista») y la PLATA de lo PAGADO, con tope en el margen («asi no perdemos»). BDI: 60% (sale de sus decisiones: $ 5.600 y $ 8.000).
// Zattia y Stunned siguen con la plata del 30%: ⛔ decidido todavía. Administración cambia el monto caso por caso al enviar la propuesta.
export const REGLA_FALLA = {
  bdi: { cupon: 200, plata: 60, costoLista: 0.132, propuesta: true },
  zattia: { cupon: 150, plata: 30, costoLista: 0.364, propuesta: true },
  stunned: { cupon: 100, plata: 30, costoLista: 0.82, propuesta: true },
}
export const LIMITE_CUPON = 200
/** El tope del cupón: el `LIMITE_CUPON`% de la lista, redondeado a la centena para arriba (el cupón se redondea: 2 × $ 16.990 = $ 34.000). */
export const topeCupon = (o) => Math.ceil((Number(o?.lista ?? o?.pagado) || 0) * LIMITE_CUPON / 100 / 100) * 100
/** Comisiones del cobro original (las cuentas del árbol, 19-dic). */
export const COMISION = 0.025

export const ENTREGAS = { local: 'Retiro en el local', santa_fe: 'Envío a Santa Fe', otra_provincia: 'Envío', sin_provincia: 'Envío' }
/** Cómo se dice la entrega en pantalla: con la PROVINCIA (Bruno 20-dic: ⛔ «otra provincia», «es medio raro el termino»). */
export const entregaTexto = (entrega, provincia) => entrega === 'local' ? ENTREGAS.local : String(provincia ?? '').trim() ? `Envío a ${String(provincia).trim()}` : ENTREGAS[entrega] ?? 'Envío'
export const USOS = { se_usa: 'Se puede usar', no_se_usa: 'No se puede usar' }
export const RESPUESTAS = {
  cupon: 'Cupón', dinero: 'Devolver una parte', enviar: 'Enviar otro', todo: 'Devolver todo', local: 'Cambiar en el local',
  mal_preparado: 'Pedido mal preparado', no_contesta: 'No contesta',
}
/**
 * El MOTIVO de la falla, de una lista por marca (Bruno 20-dic: «cuando se verifica la falla, habria que tener un boton de motivo de falla, asi
 * podes ver los motivos mas comunes, y armar una devolucion o un porcentaje para cada situacion»). Lo elige Administración al aceptar.
 * 📏 Salen de las fallas de local y depósito escritas a mano (`mediciones/falla-motivos-20dic-lectura.mjs`). Stunned usa la de Zattia (ropa).
 * 🔑 BDI `marca` = «Despintada o marcada» (Bruno 21-dic, «sin sumar muchos motivos mas»): la despintada entró RENOMBRANDO, ⛔ como motivo
 *   nuevo — las dos son de superficie y van con la misma propuesta. La CLAVE no cambia: lo ya guardado como `marca` se lee con el nombre nuevo.
 */
export const MOTIVOS_FALLA = {
  bdi: { despegada: 'Despegada', pieza: 'Le falta una pieza', rota: 'Rota', marca: 'Despintada o marcada', otro: 'Otro' },
  zattia: { descosido: 'Descosido', pieza: 'Le falta una pieza', roto: 'Roto', cierre: 'Cierre o broche', mancha: 'Mancha', otro: 'Otro' },
}
export const motivosDe = (marca) => MOTIVOS_FALLA[marca === 'bdi' ? 'bdi' : 'zattia']
/** Cómo se lee el motivo guardado: «Otro» lleva su texto. */
export const motivoTexto = (f) => { const m = f?.numeros?.motivo; if (!m) return null; return m.k === 'otro' ? (m.texto || 'Otro') : motivosDe(f.marca)[m.k] ?? m.k }
export const ESTADOS_FALLA = { revisar: 'Por revisar', aceptada: 'Aceptada', rechazada: 'Rechazada', resuelta: 'Resuelta', cancelada: 'Cancelada' }

/**
 * Cómo se entregó, del pedido de Tienda Nube. 🔴 `pickup` ⛔ es sólo el local: con costo de envío es SUCURSAL DEL CORREO (📏 19-dic, BDI 350
 * de 527) ⇒ retiró en el local = `pickup` sin costo (o con el nombre del local). Sólo hay provincia, ⛔ ciudad.
 * @param {{ envio_tipo?: string|null, envio_costo?: number|string|null, envio?: number|string|null, envio_nombre?: string|null, provincia?: string|null }} o
 */
export function entregaDe(o) {
  const costo = Number(o?.envio_costo ?? 0) > 0 || Number(o?.envio ?? 0) > 0
  const nombre = String(o?.envio_nombre ?? '')
  if (o?.envio_tipo === 'pickup' && (/store|pop up|local/i.test(nombre) || (!costo && !/correo|andreani|sucursal|punto/i.test(nombre)))) return 'local'
  const p = String(o?.provincia ?? '').trim()
  if (!p) return 'sin_provincia'
  return /^santa\s*fe$/i.test(p.normalize('NFD').replace(/[\u0300-\u036f]/g, '')) ? 'santa_fe' : 'otra_provincia'
}
/** ¿Se le ofrece primero cambiar en el local? Retiró ahí, o es de Santa Fe / sin provincia (se le consulta si puede venir). */
export const ofreceLocal = (entrega) => entrega !== 'otra_provincia'

const dia = (x) => { const t = Date.parse(String(x ?? '')); return Number.isFinite(t) ? t : null }
/** Hasta cuándo se registra: 6 meses desde la entrega, por días de calendario en la Argentina. Sin fecha ⛔ traba (se avisa). */
export function plazoDeFalla({ entregada }, ahora = Date.now()) {
  const base = dia(entregada)
  if (base == null) return { vence: null, pasado: false, freno: null, aviso: 'Sin fecha de entrega.' }
  const d = new Date(base - 3 * 3_600_000)
  const vence = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + MESES_FALLA, d.getUTCDate()) + 3 * 3_600_000 + DIA_MS - 1
  const pasado = ahora > vence
  return { vence: new Date(vence).toISOString(), pasado, freno: pasado ? 'Pasaron más de 6 meses desde la entrega.' : null, aviso: null }
}

const cien = (n) => Math.round(n / 100) * 100
const abajo = (n) => Math.floor(n / 100) * 100
const r2 = (n) => Math.round(Number(n) * 100) / 100

/**
 * La GANANCIA del producto con falla en esa venta (Bruno 20-dic: «calculemos mejor los ganancias, inicialmente mas cerca a todo»): lo pagado
 * menos el costo, menos la comisión real de los cobros y lo que se quedó Tienda Nube, y más (o menos) lo que dejó el envío (lo que pagó la
 * clienta menos el costo de envío). Lo de la venta entera se reparte por lo pagado del producto sobre lo cobrado. ⛔ Impuestos: se cargan por mes.
 * Sin `cobro` (una falla de antes), la cuenta vieja: 2,5% de comisión.
 * @param {{ pagado: number, costo: number, envio?: number, envioCosto?: number, local?: boolean, cobro?: { total: number, comision: number, plataforma: number, sin_comision?: number } | null }} x
 *   `sin_comision`: lo cobrado con tarjeta, Mercado Pago o Pago Nube que ⛔ tiene su comisión cargada.
 */
export function gananciaDe({ pagado, costo, envio = 0, envioCosto = 0, local = false, cobro = null }) {
  if (!cobro || !(Number(cobro.total) > 0)) return r2(pagado - costo - (pagado + (local ? 0 : envio)) * COMISION)
  // Los cargos del cobro, por la parte de la plata que es de este producto; lo que dejó el envío, por su parte de los productos.
  const total = Number(cobro.total), env = local ? 0 : Number(envio) || 0, productos = total - env > 0 ? total - env : total
  // Un cobro electrónico sin su comisión cargada (la cuenta sin tasa) ⛔ cuenta como gratis: 2,5% de lo cobrado.
  const cargos = (Number(cobro.comision) || 0) + (Number(cobro.plataforma) || 0) + (Number(cobro.sin_comision) || 0) * COMISION
  const envioNeto = local ? 0 : env - (Number(envioCosto) || 0)
  return r2(pagado - costo - cargos * Math.min(1, pagado / total) + envioNeto * Math.min(1, pagado / productos))
}

/**
 * La oferta, con lo que cuesta cada final. Todo sobre los productos CON FALLA (⛔ el pedido entero).
 * @param {{ lineas: Array<{ pagado: number, lista?: number|null, costo?: number|null, cantidad: number }>, envio?: number, envioCosto?: number, entrega: string, uso?: string|null, regla: { cupon: number, plata: number, costoLista: number }, cobro?: { total: number, comision: number, plataforma: number } | null }} x
 *   `envio`: lo que PAGÓ de envío en la compra (0 si fue gratis o retiró): entra en «Devolver todo». `envioCosto`: lo que nos costó ese envío;
 *   es la referencia de lo que cuesta mandar otro (Bruno 19-dic: «cargar con el costo del envio inicial como el de referencia»). Sin él, lo pagado.
 */
export function ofertaDe({ lineas, envio = 0, envioCosto = 0, entrega, uso = null, regla, cobro = null }) {
  const pagado = r2(lineas.reduce((s, l) => s + Number(l.pagado) * l.cantidad, 0))
  // El precio de LISTA (el de la línea de la venta, antes del descuento del pedido): de ahí sale el cupón. Sin él, lo pagado.
  const lista = r2(lineas.reduce((s, l) => s + (Number(l.lista) > 0 ? Number(l.lista) : Number(l.pagado)) * l.cantidad, 0))
  const unidades = lineas.reduce((s, l) => s + Number(l.cantidad), 0)
  const costo = r2(lineas.reduce((s, l) => s + Number(l.costo ?? 0) * l.cantidad, 0))
  const sinCosto = lineas.some((l) => !(Number(l.costo) > 0))
  const local = entrega === 'local', env = local ? 0 : Math.max(0, Number(envio) || 0)
  const referencia = local ? 0 : Math.max(0, Number(envioCosto) || 0) || env
  const gana = gananciaDe({ pagado, costo, envio: env, envioCosto, local, cobro })
  const cupon = cien(lista * Math.min(LIMITE_CUPON, Number(regla.cupon) || 0) / 100)
  const enviarOtro = r2(costo + referencia)
  const techo = uso === 'se_usa' ? Math.max(0, abajo(Math.min(gana, local ? gana : enviarOtro))) : 0
  const primera = uso === 'se_usa' ? Math.min(techo, cien(pagado * (Number(regla.plata) || 0) / 100)) : 0
  return {
    pagado, lista, unidades, costo, envio: env, envio_referencia: referencia, gana, sin_costo: sinCosto,
    local: ofreceLocal(entrega) ? { cuesta: costo } : null,
    cupon: { monto: cupon, cuesta: r2(cupon * regla.costoLista) },
    dinero: uso === 'se_usa' ? { primera, techo } : null,
    enviar: { cuesta: enviarOtro },
    todo: { monto: r2(pagado + env) },
  }
}

/** Las respuestas que se pueden anotar con ese uso. «Devolver una parte», sólo si se puede usar. */
// «Pedido mal preparado» ⛔ es una respuesta de la clienta (Bruno 20-dic: «no entiendo pq en cargar respuesta, existe la opcion de pedido mal preparado»):
// queda en RESPUESTAS sólo para leer lo viejo; ⛔ se ofrece.
export const respuestasDe = (f) => Object.keys(RESPUESTAS).filter((k) => k !== 'mal_preparado' && (k !== 'dinero' || f.uso === 'se_usa') && (k !== 'local' || ofreceLocal(f.entrega)))

/**
 * Por qué ⛔ se anota esa respuesta, o null. `admin`: Administración (puede llegar al techo). `monto`: el dinero, o el valor del cupón.
 * @param {{ estado: string, uso?: string|null, entrega: string, numeros?: any }} f
 */
export function frenoRespuesta(f, { respuesta, monto = null, codigo = null }, { admin = false, resorty = false } = {}) {
  if (f.estado !== 'aceptada') return f.estado === 'revisar' ? 'Primero la tiene que aceptar Administración.' : 'La falla ya no está abierta.'
  if (!RESPUESTAS[respuesta]) return 'Falta qué eligió.'
  // Las dos que mandan producto salen de su CAMBIO (parte 6c): ⛔ se anotan sueltas.
  if (respuesta === 'enviar') return 'Enviar otro se carga haciendo el cambio con envío.'
  if (respuesta === 'local') return 'Cambiar en el local se carga haciendo el cambio en la Caja.'
  if (!respuestasDe(f).includes(respuesta)) return respuesta === 'mal_preparado' ? 'No es una respuesta de la falla.' : respuesta === 'dinero' ? 'Si no se puede usar, no hay devolución parcial.' : 'Es de otra provincia: no se le ofrece el local.'
  const o = f.numeros?.oferta, ofr = f.numeros?.ofrecido
  if (respuesta === 'dinero') {
    const m = Number(monto)
    if (!(m > 0)) return 'Falta el monto.'
    // ⛔ dice el techo: es un número sólo para los admins (Bruno 20-dic).
    if (o?.dinero && m > o.dinero.techo + 0.5) return 'Pasa el máximo para devolver.'
    const primera = ofr?.plata ?? o?.dinero?.primera
    if (primera != null && m > primera + 0.5 && !admin) return 'Más que la primera oferta lo autoriza Administración.'
  }
  if (respuesta === 'cupon') {
    const m = Number(monto)
    if (!(m > 0)) return 'Falta el monto del cupón.'
    if (o && m > topeCupon(o) + 0.5) return `El cupón llega hasta el ${LIMITE_CUPON}% del precio de lista.`
    // `resorty`: el código lo crea Resorty DESPUÉS de este freno (Bruno 21-dic, parte 6d) ⇒ ⛔ se pide escrito.
    if (!resorty && !String(codigo ?? '').trim()) return 'Falta el código del cupón.'
  }
  return null
}

/**
 * LA DEVOLUCIÓN DE LA PLATA (Bruno 21-dic, sql/125): la clienta eligió plata («Devolver una parte» o «Devolver todo») y la falla queda
 * «Pendiente de devolución de dinero» hasta que Administración completa la devolución (se hace por afuera, Pago Nube).
 * «devolucion completada o devolucion parcial completada»: la parcial es la de «Devolver una parte».
 */
export const DEVOLUCIONES = { completa: 'Devolución completada', parcial: 'Devolución parcial completada' }
export const PENDIENTE_DEVOLUCION = 'Pendiente de devolución de dinero'
export const FORMAS_DEVOLUCION = ['Pago Nube', 'Mercado Pago', 'Transferencia', 'Efectivo']
/** El tipo que corresponde a lo que eligió la clienta. */
export const tipoDevolucionDe = (f) => (f?.respuesta === 'todo' ? 'completa' : 'parcial')
/** El evento de la devolución ya hecha, o null. */
export const devolucionDe = (f) => (f?.eventos ?? []).find((e) => e.que === 'devuelta') ?? null
/** ¿Falta devolver la plata? */
export const pideDevolucion = (f) => f?.estado === 'resuelta' && ['dinero', 'todo'].includes(f?.respuesta) && !devolucionDe(f)
/** Lo que eligió la clienta en plata (el monto de la respuesta), o null. */
export const montoADevolver = (f) => { const d = [...(f?.eventos ?? [])].reverse().find((e) => e.que === 'respuesta')?.detalle; return d?.monto != null ? Number(d.monto) : null }

/** Por qué ⛔ se completa la devolución, o null. */
export function frenoDevolucion(f, { tipo, monto, forma }) {
  if (devolucionDe(f)) return 'La devolución ya está completada.'
  if (!pideDevolucion(f)) return 'Esta falla no tiene plata para devolver.'
  if (!DEVOLUCIONES[tipo]) return 'Falta si fue completa o parcial.'
  if (!(Number(monto) > 0)) return 'Falta el monto.'
  if (!FORMAS_DEVOLUCION.includes(forma)) return 'Falta la forma de pago.'
  return null
}

/** ¿Al aceptar se dice si el producto vuelve? En BDI ⛔ vuelve nunca (Bruno 14-dic); en Zattia y Stunned lo define Administración. */
export const pideVuelve = (marca) => marca !== 'bdi'
/** Si el producto de una falla aceptada vuelve: BDI nunca; el resto, lo que dijo Administración. */
export const vuelveDe = (f) => (f?.marca === 'bdi' ? false : typeof f?.numeros?.vuelve === 'boolean' ? f.numeros.vuelve : null)

/** Por qué ⛔ se acepta o rechaza, o null. */
export function frenoRevisar(f, { decision, uso = null, motivo = null, motivo_falla = null, motivo_texto = null, vuelve = null }) {
  if (f.estado !== 'revisar') return 'Ya está revisada.'
  if (!(f.fotos ?? []).length) return 'Falta la foto de la falla.'
  if (decision === 'aceptar') {
    if (!motivosDe(f.marca)[motivo_falla]) return 'Falta el motivo de la falla.'
    if (motivo_falla === 'otro' && !String(motivo_texto ?? '').trim()) return 'Falta cuál es el motivo.'
    if (!USOS[uso]) return 'Falta si se puede usar.'
    // Si vuelve, lo dice Administración en Zattia y Stunned (Bruno 19-dic); en BDI ⛔ vuelve nunca (Bruno 14-dic).
    return pideVuelve(f.marca) && typeof vuelve !== 'boolean' ? 'Falta si el producto vuelve.' : null
  }
  if (decision === 'rechazar') return String(motivo ?? '').trim() ? null : 'Falta el motivo.'
  return 'Falta aceptar o rechazar.'
}

/**
 * Los montos de la PROPUESTA (Bruno 21-dic: «eso caso por caso»): los de la regla, o los que pone Administración. Por qué ⛔, o null.
 * Cupón: hasta el `LIMITE_CUPON`% de la lista. Plata (sólo si se puede usar): hasta el techo, que es no perder con la venta.
 * @param {{ estado: string, uso?: string|null, numeros?: any, ofrecida_en?: any }} f
 * @param {{ cupon?: number|null, plata?: number|null }} x
 */
export function frenoPropuesta(f, { cupon = null, plata = null } = {}, { admin = false } = {}) {
  if (f.estado !== 'aceptada') return 'La falla no está aceptada.'
  if (f.ofrecida_en) return 'La propuesta ya se envió.'
  const o = f.numeros?.oferta
  if (!o) return 'La falla no tiene oferta.'
  const c = cupon == null ? o.cupon.monto : Number(cupon), d = plata == null ? (o.dinero?.primera ?? null) : Number(plata)
  if (!(c > 0)) return 'Falta el monto del cupón.'
  if (c > topeCupon(o) + 0.5) return `El cupón llega hasta el ${LIMITE_CUPON}% del precio de lista.`
  if (f.uso === 'se_usa') {
    if (!(d > 0)) return 'Falta el monto de la devolución.'
    if (o.dinero && d > o.dinero.techo + 0.5) return 'Pasa el máximo para devolver.'
  } else if (plata != null) return 'Si no se puede usar, no hay devolución parcial.'
  const cambia = Math.abs(c - o.cupon.monto) > 0.5 || (f.uso === 'se_usa' && Math.abs(d - (o.dinero?.primera ?? 0)) > 0.5)
  if (cambia && !admin) return 'Cambiar los montos lo autoriza Administración.'
  return null
}
