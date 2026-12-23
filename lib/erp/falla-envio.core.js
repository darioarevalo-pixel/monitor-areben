/**
 * LA FALLA DE UNA CLIENTA, CON ENVÍO (Bruno 18/19/20-dic-2026, Tablero 2557 parte 6; árbol https://claude.ai/artifact/LZUyrgZx4sM1Cu4sBVz5gL).
 * Puro y JS plano: lo usan la ventana, la ficha y el servidor (`api/_erp-falla-envio.js`), que vuelve a controlar todo antes de guardar.
 * Las reglas y los números de la oferta son del motor (`motor/venta/falla-envio.core.mjs`, los mismos que escribe).
 *
 * 🔒 VISIBLE SÓLO PARA BRUNO hasta que él lo abra. ⛔ cobra, ⛔ Logística, ⛔ mails: los mensajes se COPIAN y los manda quien atiende.
 */
import { DEVOLUCIONES, devolucionDe, ENTREGAS, entregaTexto, ESTADOS_FALLA, FORMAS_DEVOLUCION, frenoDevolucion, montoADevolver, motivosDe, motivoTexto, ofreceLocal, PENDIENTE_DEVOLUCION, pideDevolucion, plazoDeFalla, RESPUESTAS, respuestasDe, tipoDevolucionDe, USOS } from '../../motor/venta/falla-envio.core.mjs'

export { DEVOLUCIONES, devolucionDe, ENTREGAS, entregaTexto, ESTADOS_FALLA, FORMAS_DEVOLUCION, frenoDevolucion, montoADevolver, motivosDe, motivoTexto, ofreceLocal, PENDIENTE_DEVOLUCION, pideDevolucion, plazoDeFalla, RESPUESTAS, respuestasDe, tipoDevolucionDe, USOS }

/**
 * Lo que sale del servidor para quien NO es admin: sin costos, sin ganancia, sin el techo ni la regla (Bruno 20-dic: «solo admin los numeros»,
 * ⛔ el rol Administración). Queda lo que hace falta para los mensajes a la clienta: el cupón, la primera oferta en dinero y devolver todo.
 */
export function fallaSinCostos(f) {
  if (!f) return f
  const o = f.numeros?.oferta
  const oferta = o ? {
    pagado: o.pagado, lista: o.lista, unidades: o.unidades, envio: o.envio, local: o.local ? {} : null, cupon: { monto: o.cupon?.monto },
    dinero: o.dinero ? { primera: o.dinero.primera } : null, todo: o.todo,
  } : null
  const { envio_costo: _ec, cobro: _c, ...detalle } = f.detalle ?? {}
  return {
    ...f, detalle, lineas: (f.lineas ?? []).map((l) => ({ ...l, costo: null })),
    numeros: f.numeros ? { motivo: f.numeros.motivo ?? null, oferta, ofrecido: f.numeros.ofrecido ?? null } : null,
  }
}

/**
 * El vencimiento del cupón, para la pantalla y el mensaje. Resorty lo manda como FECHA sola («2027-12-21», válido hasta el fin de ese día en
 * la tienda; llega como medianoche UTC): pasada a hora argentina daba el día ANTERIOR (21-dic, BDI-7AAD4W: el mensaje decía 20/12/2027 y
 * Tienda Nube vence el 21 a las 23:59). Una fecha sola se muestra tal cual; una hora real, en hora argentina.
 */
export function fechaVenceCupon(iso) {
  if (!iso) return null
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T00:00:00(?:\.000)?Z)?$/.exec(String(iso))
  if (m) return `${Number(m[3])}/${Number(m[2])}/${m[1]}`
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' })
}

/** La entrega de una falla ya cargada, con su provincia. */
export const entregaDeFalla = (f) => entregaTexto(f.entrega, f.detalle?.provincia)
/** Se cancela mientras está abierta (Bruno 20-dic: «si en el camino, no pasa nada, se tiene que poder cancelar»). */
export const cancelaFalla = (f) => f.estado === 'revisar' || f.estado === 'aceptada'

/** ¿Está abierto al equipo? Sí, desde el 21-dic (Bruno: «necesito que el registrar falla lo puedan ver todos asi lo vamos probando»). */
export const FALLA_ENVIO_ABIERTA = true
/** Quién la ve: con la falla cerrada, sólo Bruno. El MISMO chequeo en la pantalla y en el servidor. */
export const veFallaEnvio = (perfil) => FALLA_ENVIO_ABIERTA || (!!perfil?.admin && String(perfil.name ?? '').trim().toUpperCase() === 'BRUNO AREVALO')
export const MARCAS_FALLA_ENVIO = ['bdi', 'zattia']

/** Una falla se registra en una venta online ENTREGADA o retirada (la misma que se cambia con envío). */
export const ENTREGADAS_FALLA = ['entregado', 'retirado']

const pesos = (n) => `$ ${Math.round(Number(n) || 0).toLocaleString('es-AR')}`
/**
 * El nombre de la clienta para el mensaje: el PRIMERO, prolijo («MARIA PEREZ» → «Maria»). Bruno 21-dic: «el nombre lo trae de la venta entonces?».
 * Sin nombre, o uno que no es de una persona, null: el mensaje queda con «[nombre]» y lo completa quien escribe.
 */
export function primerNombre(n) {
  const p = String(n ?? '').trim().split(/\s+/)[0] ?? ''
  if (!/^\p{L}{2,}$/u.test(p) || /^(consumidor|cliente|clienta|sin)$/i.test(p)) return null
  return p.charAt(0).toLocaleUpperCase('es-AR') + p.slice(1).toLocaleLowerCase('es-AR')
}
/** «funda» en BDI (son PRODUCTOS, ⛔ prendas), «producto» en las otras. */
export const cosaDe = (marca) => (marca === 'bdi' ? 'funda' : 'producto')

/**
 * Los mensajes a la clienta (los del árbol, versión 5). Se COPIAN: ⛔ se mandan solos todavía. `[nombre]` lo completa quien escribe.
 * @param {string} k  la clave del paso
 * @param {{ marca: string, nombre?: string|null, oferta?: any, monto?: number|null, codigo?: string|null, vence?: string|null, cupon?: number|null, plata?: number|null, unidades?: number }} x
 */
export function mensajeFalla(k, { marca, nombre = null, oferta = null, monto = null, codigo = null, vence = null, cupon: cuponPedido = null, plata: plataPedida = null, unidades = 1 } = {}) {
  // Con dos productos o más, el texto va en plural (Tablero 1248): las mismas frases aprobadas, ⛔ otras.
  const varias = Number(unidades) > 1, f = marca === 'bdi', S = varias ? 's' : ''
  const cosa = cosaDe(marca) + S, la = varias ? (f ? 'las' : 'los') : f ? 'la' : 'el', otra = `${f ? 'otra' : 'otro'}${S}`, tu = `${varias ? 'tus' : 'tu'} ${cosa}`
  // Los montos de la propuesta: los que puso Administración (`cupon`/`plata`) o los de la regla.
  const cuponN = cuponPedido ?? oferta?.cupon?.monto ?? null, plataN = plataPedida ?? oferta?.dinero?.primera ?? null
  const cupon = cuponN != null ? pesos(cuponN) : '$ [monto]', plata = plataN != null ? pesos(plataN) : '$ [monto]'
  // «el doble del valor»: sólo si el cupón ES 2× la lista (si Administración lo cambió, ⛔ se dice).
  const doble = cuponN != null && oferta?.lista > 0 && Math.abs(cuponN - Math.round(oferta.lista * 2 / 100) * 100) < 1 ? `, el doble del valor de ${tu}` : ''
  // `la` es el ARTÍCULO («la funda» / «el producto»); `lo`, el PRONOMBRE («quedártela» / «quedártelo»).
  const lo = `${f ? 'la' : 'lo'}${S}`, o = f ? 'a' : 'o', presenta = varias ? 'presentan' : 'presenta', haya = varias ? 'hayan' : 'haya'
  const quedate = `quedárte${lo}`
  const esTuya = varias ? `${cap(la)} ${cosa} son tuy${o}s` : `${cap(la)} ${cosa} es tuy${o}`
  const gracias = 'Muchas gracias por tu paciencia y, nuevamente, disculpá las molestias.'
  const siFalla = 'Si surge algún inconveniente con la devolución, te vamos a escribir para resolverlo.'
  const M = {
    // 21-dic: el mismo tono que los textos aprobados (Bruno: «mejoremos la forma de los mensajes»). Propuesta de la sesión, a mejorar.
    foto: `Hola, [nombre]. Lamentamos mucho lo que pasó con ${tu}. Para iniciar el reclamo, ¿nos podés enviar una foto donde se vea la falla? Una vez que la recibamos, te respondemos dentro de los 2 días hábiles. ¡Muchas gracias!`,
    recibido: `Hola, [nombre]. Gracias por enviarnos la imagen. Ya iniciamos tu reclamo y lo estamos revisando: dentro de los próximos 2 días hábiles te escribimos con la solución. No hace falta que hagas nada más. ¡Gracias por tu paciencia!`,
    rechazo: `Hola, [nombre]. Gracias por enviarnos la imagen. Luego de revisarla, vimos que lo que ${presenta} ${tu} corresponde al uso y no a una falla de fábrica, por lo que no podemos cubrirlo. Si creés que hay algo que no tuvimos en cuenta, enviános otra foto y lo revisamos nuevamente. ¡Gracias por comunicarte!`,
    local: `Hola, [nombre]. Luego de revisar la imagen, confirmamos que ${tu} ${presenta} una falla y lamentamos que te ${haya} llegado así. Si te queda cómodo acercarte al local, te ${lo} cambiamos en el momento. ¡Te esperamos!`,
    // 🏁 Bruno 21-dic: «este es el primer aprobado de texto» (⛔ emoji, «lo resolvemos»). Se puede usar = falla ESTÉTICA.
    util: `Hola, [nombre]. Gracias por enviarnos la imagen. Luego de revisarla, confirmamos que ${tu} ${presenta} una falla estética y lamentamos que te ${haya} llegado así. Podés ${quedate} y, para compensarte, te ofrecemos un cupón de ${cupon} para nuestra tienda online${doble}. Es válido por un año para la compra de cualquier producto.\n\nSi no, te podemos ofrecer la devolución de ${plata} a través de la forma de pago que usaste en la compra.\n\nContanos qué elegís y lo resolvemos.`,
    // No se puede usar: «solo falla», sin explicar (Bruno 21-dic: «cuando la falla es profunda, que sea limitada la explicacion»).
    consulta: `Hola, [nombre]. Gracias por enviarnos la imagen. Luego de revisarla, confirmamos que ${tu} ${presenta} una falla y lamentamos que te ${haya} llegado así. Para compensarte, te ofrecemos un cupón de ${cupon} para nuestra tienda online${doble}. Es válido por un año para la compra de cualquier producto.\n\nSi no, te enviamos ${otra} igual${varias ? 'es' : ''}, sin costo.\n\nContanos qué elegís y lo resolvemos.`,
    // 🏁 Bruno 21-dic, la FORMA de los cierres: qué hacemos → es tuya → si hay un problema te escribimos → gracias y disculpas
    // («dale si sumemos esta nueva forma, como la aprobada y luego seguimos mejorando»).
    cupon: `¡Listo, [nombre]! Tu cupón es ${codigo || '[código]'}, por ${monto ? pesos(monto) : '$ [monto]'}, y es válido hasta el ${vence || '[fecha]'} para cualquier producto de nuestra tienda online. ${esTuya}, podés ${quedate}.\n\n${gracias} ¡Que lo disfrutes!`,
    dinero: `¡Perfecto, [nombre]! Ya estamos gestionando la devolución de ${monto ? pesos(monto) : '$ [monto]'} con la misma forma de pago que usaste en tu compra. ${esTuya}, podés ${quedate}.\n\n${siFalla} ${gracias}`,
    enviar: `¡Perfecto, [nombre]! Ya estamos preparando ${tu} nuev${o}${S}, sin costo. Apenas salga, te enviamos el número de seguimiento. ${cap(la)} que tenés ${varias ? 'son' : 'es'} tuy${o}${S}, no hace falta que ${lo} devuelvas.\n\n${gracias}`,
    todo: `Hola, [nombre]. Ya estamos gestionando la devolución total de tu compra, envío incluido: ${oferta?.todo ? pesos(oferta.todo.monto) : '$ [monto]'}, con la misma forma de pago que usaste. ${esTuya}, no hace falta que ${lo} devuelvas.\n\n${siFalla} ${gracias}`,
    mal_preparado: `Hola, [nombre]. Nos equivocamos al preparar tu pedido, te pedimos disculpas. Ya preparamos ${la} ${cosa} que compraste y te ${lo} enviamos sin costo.`,
    no_contesta: `Hola, [nombre]. Te escribimos para retomar el reclamo de ${tu}: quedó pendiente que nos cuentes qué opción preferís. Cuando puedas, respondenos y lo resolvemos. ¡Gracias!`,
  }
  const pila = primerNombre(nombre)
  return pila ? (M[k] ?? '').replace('[nombre]', pila) : M[k] ?? ''
}
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1)

/** El mensaje de la oferta según si se puede usar. */
/** El mensaje de la propuesta: con los montos que se ofrecieron (o los que se están por ofrecer: `x`), si no, los de la regla. */
export const mensajeDeOferta = (f, x = {}) => mensajeFalla(f.uso === 'se_usa' ? 'util' : 'consulta', {
  marca: f.marca, unidades: cuantasFalla(f), nombre: x.nombre ?? null, oferta: f.numeros?.oferta, cupon: x.cupon ?? f.numeros?.ofrecido?.cupon ?? null, plata: x.plata ?? f.numeros?.ofrecido?.plata ?? null })
/**
 * El ÚLTIMO mensaje para la clienta, armado de nuevo con lo guardado (Bruno 21-dic, pedido de Micaela Resolani: «ese mensaje se puede ver una
 * sola vez … los mensajes se pierden si se cierra»). Lo muestra «Ver mensaje» en la tarjeta de la falla. null = en ese paso ⛔ hay mensaje.
 * El cupón sale con el código, el monto y el vencimiento de la respuesta guardada.
 * @param {any} f
 * @param {{ nombre?: string | null }} [x]
 * @returns {{ titulo: string, texto: string } | null}
 */
export function mensajeGuardado(f, { nombre = null } = {}) {
  const x = { nombre, marca: f.marca, oferta: f.numeros?.oferta, unidades: cuantasFalla(f) }
  const para = (texto) => ({ titulo: 'Mensaje para la clienta', texto })
  if (f.estado === 'revisar') return para(mensajeFalla((f.fotos ?? []).length ? 'recibido' : 'foto', x))
  if (f.estado === 'rechazada') return para(mensajeFalla('rechazo', x))
  if (f.estado === 'aceptada') {
    if (f.respuesta === 'no_contesta') return para(mensajeFalla('no_contesta', x))
    return f.ofrecida_en ? { titulo: 'La propuesta', texto: mensajeDeOferta(f, { nombre }) } : null
  }
  if (f.estado !== 'resuelta' || !['cupon', 'dinero', 'todo', 'enviar'].includes(f.respuesta)) return null
  const d = [...(f.eventos ?? [])].reverse().find((e) => e.que === 'respuesta')?.detalle ?? {}
  return para(mensajeFalla(f.respuesta, { ...x, monto: d.monto ?? null, codigo: d.codigo ?? null, vence: fechaVenceCupon(d.vence) }))
}
/** Cuántos productos tiene la falla. */
export const cuantasFalla = (f) => (f.lineas ?? []).reduce((s, l) => s + Number(l.cantidad || 0), 0)
/** Cuántos productos tiene la falla, dicho («1 funda», «2 fundas»). Bruno 21-dic: «en el resumen de la falla ver cantidad de productos». */
export const unidadesDeFalla = (f) => {
  const n = cuantasFalla(f), cosa = cosaDe(f.marca)
  return n ? `${n} ${cosa}${n === 1 ? '' : 's'}` : null
}

/**
 * Los pasos de la tarjeta de la ficha: qué está hecho y qué falta. `abre`: la ventana del paso; `pide`: el permiso.
 * @returns {Array<{ k: string, t: string, ok: boolean, abre?: string|null, pide?: string }>}
 */
export function pasosFalla(f) {
  const revisada = f.estado !== 'revisar', rechazada = f.estado === 'rechazada', cerrada = ['resuelta', 'rechazada', 'cancelada'].includes(f.estado)
  const pasos = [{ k: 'registrada', t: 'Registrada', ok: true, abre: null }]
  // Sin foto (Bruno 20-dic: «si se registra la falla, iniciamos ese reclamo de falla y se pide la imagen»): ⛔ se revisa hasta que llega.
  if (!(f.fotos ?? []).length && f.estado === 'revisar') pasos.push({ k: 'foto', t: 'Sin foto', ok: false, abre: 'foto', pide: 'cambiar' })
  pasos.push({ k: 'revisar', t: !revisada ? 'Por revisar' : rechazada ? 'Rechazada' : `Aceptada · ${USOS[f.uso] ?? ''}`, ok: revisada, abre: revisada || !(f.fotos ?? []).length ? null : 'revisar', pide: 'revisar-falla' })
  if (!rechazada && f.estado !== 'cancelada') {
    const resp = f.respuesta, ofrecida = !!f.ofrecida_en || !!resp
    // Bruno 20-dic: «faltaria enviar respuesta, cargar que se envio la propuesta, y luego seleccionar respuesta».
    pasos.push({ k: 'propuesta', t: ofrecida ? 'Propuesta enviada' : 'Propuesta', ok: ofrecida, abre: f.estado === 'aceptada' && !ofrecida ? 'ofrecer' : null, pide: 'cambiar' })
    pasos.push({ k: 'respuesta', t: !resp ? 'Respuesta' : resp === 'no_contesta' ? 'No contesta' : RESPUESTAS[resp], ok: f.estado === 'resuelta', abre: f.estado === 'aceptada' && ofrecida ? 'responder' : null, pide: 'cambiar' })
  }
  // La plata elegida queda «Pendiente de devolución de dinero» hasta que Administración la completa (Bruno 21-dic, sql/125).
  const dev = devolucionDe(f)
  if (f.estado === 'resuelta' && (['dinero', 'todo'].includes(f.respuesta) || dev)) {
    pasos.push({ k: 'devolucion', t: dev ? DEVOLUCIONES[dev.detalle?.tipo] ?? DEVOLUCIONES.completa : PENDIENTE_DEVOLUCION, ok: !!dev, abre: pideDevolucion(f) ? 'devolver' : null, pide: 'revisar-falla' })
  }
  return cerrada ? pasos.map((p) => (p.abre === 'devolver' ? p : { ...p, abre: null })) : pasos
}

/** El renglón de la ficha: el paso que sigue. null = cerrada. */
export function botonFalla(f) {
  const p = pasosFalla(f).find((x) => x.abre)
  if (!p) return null
  // Bruno 20-dic: «revisar la falla podria ser revisar solo o revisar falla»; «anotar que eligio es un termino que no va».
  if (p.abre === 'foto') return { abre: 'foto', t: 'Cargar foto', pide: 'cambiar' }
  if (p.abre === 'ofrecer') return { abre: 'ofrecer', t: 'Enviar propuesta', pide: 'cambiar' }
  if (p.abre === 'devolver') return { abre: 'devolver', t: 'Completar devolución', pide: 'revisar-falla' }
  return p.abre === 'revisar' ? { abre: 'revisar', t: 'Revisar falla', pide: 'revisar-falla' } : { abre: 'responder', t: 'Cargar respuesta', pide: 'cambiar' }
}

/** Los hechos del historial de la venta. */
export function hechosDeFalla(fallas, { plata = pesos } = {}) {
  const junta = (...x) => x.filter(Boolean).join(' · ')
  return (fallas || []).flatMap((f) => {
    const nombres = f.lineas.map((l) => (l.cantidad > 1 ? `${l.nombre} × ${l.cantidad}` : l.nombre)).join(' · ')
    return (f.eventos || []).map((e) => {
      const d = e.detalle ?? {}
      if (e.que === 'registrada') return { cuando: e.en, titulo: `Falla registrada · ${entregaDeFalla(f)}`, detalle: junta(nombres, d.fotos ? `${d.fotos} foto${d.fotos === 1 ? '' : 's'}` : 'Sin foto', e.usuario), icono: 'cambios', tono: 'warning' }
      if (e.que === 'foto') return { cuando: e.en, titulo: 'Foto de la falla', detalle: junta(`${d.fotos ?? 1} foto${(d.fotos ?? 1) === 1 ? '' : 's'}`, e.usuario), icono: 'cambios', tono: 'warning' }
      if (e.que === 'aceptada') return { cuando: e.en, titulo: `Falla aceptada · ${USOS[d.uso] ?? ''}`, detalle: junta(d.motivo && motivoTexto({ marca: f.marca, numeros: { motivo: d.motivo } }), nombres, e.usuario), icono: 'check', tono: 'success' }
      if (e.que === 'ofrecida') return { cuando: e.en, titulo: 'Propuesta enviada', detalle: junta(nombres, e.usuario), icono: 'pide', tono: 'brand' }
      if (e.que === 'rechazada') return { cuando: e.en, titulo: 'Falla rechazada', detalle: junta(d.motivo, e.usuario), icono: 'sacar', tono: 'neutral' }
      // El cupón emitido queda asentado con su código (Bruno 20-dic).
      if (e.que === 'respuesta' && d.respuesta === 'cupon') return { cuando: e.en, titulo: `Cupón emitido${d.monto ? ` · ${plata(d.monto)}` : ''}`, detalle: junta(d.codigo && `Código ${d.codigo}`, 'Falla', d.nota, e.usuario), icono: 'pesos', tono: 'brand' }
      if (e.que === 'respuesta') return { cuando: e.en, titulo: `Falla · ${RESPUESTAS[d.respuesta] ?? d.respuesta}${d.monto ? ` · ${plata(d.monto)}` : ''}`, detalle: junta(d.nota, e.usuario), icono: 'pesos', tono: d.respuesta === 'no_contesta' ? 'warning' : 'brand' }
      if (e.que === 'devuelta') return { cuando: e.en, titulo: `${DEVOLUCIONES[d.tipo] ?? DEVOLUCIONES.completa}${d.monto ? ` · ${plata(d.monto)}` : ''}`, detalle: junta(d.forma, d.nota, e.usuario), icono: 'pesos', tono: 'success' }
      if (e.que === 'cancelada') return { cuando: e.en, titulo: 'Falla cancelada', detalle: junta(d.nota, e.usuario), icono: 'sacar', tono: 'neutral' }
      return null
    }).filter(Boolean)
  })
}
