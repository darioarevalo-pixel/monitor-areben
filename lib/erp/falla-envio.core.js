/**
 * LA FALLA DE UNA CLIENTA, CON ENVÍO (Bruno 18/19/20-dic-2026, Tablero 2557 parte 6; árbol https://claude.ai/artifact/LZUyrgZx4sM1Cu4sBVz5gL).
 * Puro y JS plano: lo usan la ventana, la ficha y el servidor (`api/_erp-falla-envio.js`), que vuelve a controlar todo antes de guardar.
 * Las reglas y los números de la oferta son del motor (`motor/venta/falla-envio.core.mjs`, los mismos que escribe).
 *
 * 🔒 VISIBLE SÓLO PARA BRUNO hasta que él lo abra. ⛔ cobra, ⛔ Logística, ⛔ mails: los mensajes se COPIAN y los manda quien atiende.
 */
import { ENTREGAS, entregaTexto, ESTADOS_FALLA, motivosDe, motivoTexto, ofreceLocal, plazoDeFalla, RESPUESTAS, respuestasDe, USOS } from '../../motor/venta/falla-envio.core.mjs'

export { ENTREGAS, entregaTexto, ESTADOS_FALLA, motivosDe, motivoTexto, ofreceLocal, plazoDeFalla, RESPUESTAS, respuestasDe, USOS }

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
/** «funda» en BDI (son PRODUCTOS, ⛔ prendas), «producto» en las otras. */
export const cosaDe = (marca) => (marca === 'bdi' ? 'funda' : 'producto')

/**
 * Los mensajes a la clienta (los del árbol, versión 5). Se COPIAN: ⛔ se mandan solos todavía. `[nombre]` lo completa quien escribe.
 * @param {string} k  la clave del paso
 * @param {{ marca: string, oferta?: any, monto?: number|null, codigo?: string|null, vence?: string|null }} x
 */
export function mensajeFalla(k, { marca, oferta = null, monto = null, codigo = null, vence = null, cupon: cuponPedido = null, plata: plataPedida = null } = {}) {
  const cosa = cosaDe(marca), la = marca === 'bdi' ? 'la' : 'el', una = marca === 'bdi' ? 'una' : 'un', otra = marca === 'bdi' ? 'otra' : 'otro', tu = `tu ${cosa}`
  // Los montos de la propuesta: los que puso Administración (`cupon`/`plata`) o los de la regla.
  const cuponN = cuponPedido ?? oferta?.cupon?.monto ?? null, plataN = plataPedida ?? oferta?.dinero?.primera ?? null
  const cupon = cuponN != null ? pesos(cuponN) : '$ [monto]', plata = plataN != null ? pesos(plataN) : '$ [monto]'
  // «el doble del valor»: sólo si el cupón ES 2× la lista (si Administración lo cambió, ⛔ se dice).
  const doble = cuponN != null && oferta?.lista > 0 && Math.abs(cuponN - Math.round(oferta.lista * 2 / 100) * 100) < 1 ? `, el doble del valor de ${tu}` : ''
  const quedate = `quedárte${la}`
  const M = {
    foto: `Hola, [nombre]. Lamentamos lo que pasó con ${tu}. ¿Nos mandás una foto donde se vea la falla? Con eso iniciamos el reclamo y te contestamos dentro de los 2 días hábiles.`,
    recibido: `Hola, [nombre]. Gracias por la foto, lamentamos lo que pasó con ${tu}. Ya iniciamos tu reclamo. Lo estamos revisando y dentro de los próximos 2 días hábiles te escribimos con la solución. No hace falta que hagas nada más.`,
    rechazo: `Hola, [nombre]. Revisamos la foto y lo que se ve es por el uso, no es una falla de fábrica, así que no podemos cubrirlo. Si creés que hay algo que no vimos, mandanos otra foto y lo revisamos de nuevo.`,
    local: `Hola, [nombre]. ${cap(la)} ${cosa} salió con una falla, te pedimos disculpas. ¿Te queda cómodo pasar por el local? Te ${la} cambiamos en el momento.`,
    // 🏁 Bruno 21-dic: «este es el primer aprobado de texto» (⛔ emoji, «lo resolvemos»). Se puede usar = falla ESTÉTICA.
    util: `Hola, [nombre]. Gracias por enviarnos la imagen. Luego de revisarla, confirmamos que ${tu} presenta una falla estética y lamentamos que te haya llegado así. Podés ${quedate} y, para compensarte, te ofrecemos un cupón de ${cupon} para nuestra tienda online${doble}. Es válido por un año para la compra de cualquier producto.\n\nSi no, te podemos ofrecer la devolución de ${plata} a través del medio de pago que usaste en la compra.\n\nContanos qué elegís y lo resolvemos.`,
    // No se puede usar: «solo falla», sin explicar (Bruno 21-dic: «cuando la falla es profunda, que sea limitada la explicacion»).
    consulta: `Hola, [nombre]. Gracias por enviarnos la imagen. Luego de revisarla, confirmamos que ${tu} presenta una falla y lamentamos que te haya llegado así. Para compensarte, te ofrecemos un cupón de ${cupon} para nuestra tienda online${doble}. Es válido por un año para la compra de cualquier producto.\n\nSi no, te enviamos ${otra} igual, sin costo.\n\nContanos qué elegís y lo resolvemos.`,
    cupon: `¡Buenísimo, [nombre]! Tu cupón es ${codigo || '[código]'}, por ${monto ? pesos(monto) : '$ [monto]'}. Vale hasta el ${vence || '[fecha]'}, para lo que quieras de la tienda, en una sola compra. ${cap(la)} ${cosa} quedáte${la}.`,
    dinero: `Perfecto, [nombre]. Pasanos tu alias y te transferimos ${monto ? pesos(monto) : '$ [monto]'}. ${cap(la)} ${cosa} quedáte${la}. Gracias por la paciencia.`,
    enviar: `Hola, [nombre]. Ya estamos preparando ${tu} nuev${marca === 'bdi' ? 'a' : 'o'}, sin costo. Cuando salga te pasamos el seguimiento. ${cap(la)} otr${marca === 'bdi' ? 'a' : 'o'} no hace falta que ${la} devuelvas.`,
    todo: `Hola, [nombre]. Te devolvemos todo lo que pagaste, con el envío incluido: ${oferta?.todo ? pesos(oferta.todo.monto) : '$ [monto]'}. No hace falta que devuelvas ${la} ${cosa}. Te pedimos disculpas otra vez.`,
    mal_preparado: `Hola, [nombre]. Nos equivocamos al preparar tu pedido, te pedimos disculpas. Ya preparamos ${la} ${cosa} que compraste y te ${la} enviamos sin costo.`,
    no_contesta: `Hola, [nombre]. Quedó pendiente lo de ${tu}. ¿Preferís que te enviemos ${otra} o el cupón? Contestanos cuando puedas y lo resolvemos.`,
  }
  void una
  return M[k] ?? ''
}
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1)

/** El mensaje de la oferta según si se puede usar. */
/** El mensaje de la propuesta: con los montos que se ofrecieron (o los que se están por ofrecer: `x`), si no, los de la regla. */
export const mensajeDeOferta = (f, x = {}) => mensajeFalla(f.uso === 'se_usa' ? 'util' : 'consulta', {
  marca: f.marca, oferta: f.numeros?.oferta, cupon: x.cupon ?? f.numeros?.ofrecido?.cupon ?? null, plata: x.plata ?? f.numeros?.ofrecido?.plata ?? null })
/** Cuántos productos tiene la falla, dicho («1 funda», «2 fundas»). Bruno 21-dic: «en el resumen de la falla ver cantidad de productos». */
export const unidadesDeFalla = (f) => {
  const n = (f.lineas ?? []).reduce((s, l) => s + Number(l.cantidad || 0), 0), cosa = cosaDe(f.marca)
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
  return cerrada ? pasos.map((p) => ({ ...p, abre: null })) : pasos
}

/** El renglón de la ficha: el paso que sigue. null = cerrada. */
export function botonFalla(f) {
  const p = pasosFalla(f).find((x) => x.abre)
  if (!p) return null
  // Bruno 20-dic: «revisar la falla podria ser revisar solo o revisar falla»; «anotar que eligio es un termino que no va».
  if (p.abre === 'foto') return { abre: 'foto', t: 'Cargar foto', pide: 'cambiar' }
  if (p.abre === 'ofrecer') return { abre: 'ofrecer', t: 'Enviar propuesta', pide: 'cambiar' }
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
      if (e.que === 'cancelada') return { cuando: e.en, titulo: 'Falla cancelada', detalle: junta(d.nota, e.usuario), icono: 'sacar', tono: 'neutral' }
      return null
    }).filter(Boolean)
  })
}
