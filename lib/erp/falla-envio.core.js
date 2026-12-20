/**
 * LA FALLA DE UNA CLIENTA, CON ENVÍO (Bruno 18/19/20-dic-2026, Tablero 2557 parte 6; árbol https://claude.ai/artifact/LZUyrgZx4sM1Cu4sBVz5gL).
 * Puro y JS plano: lo usan la ventana, la ficha y el servidor (`api/_erp-falla-envio.js`), que vuelve a controlar todo antes de guardar.
 * Las reglas y los números de la oferta son del motor (`motor/venta/falla-envio.core.mjs`, los mismos que escribe).
 *
 * 🔒 VISIBLE SÓLO PARA BRUNO hasta que él lo abra. ⛔ cobra, ⛔ Logística, ⛔ mails: los mensajes se COPIAN y los manda quien atiende.
 */
import { ENTREGAS, ESTADOS_FALLA, ofreceLocal, plazoDeFalla, RESPUESTAS, respuestasDe, USOS } from '../../motor/venta/falla-envio.core.mjs'

export { ENTREGAS, ESTADOS_FALLA, ofreceLocal, plazoDeFalla, RESPUESTAS, respuestasDe, USOS }

/** ¿Está abierto al equipo? Todavía no (Bruno 20-dic: «construyamos y luego definimos»). */
export const FALLA_ENVIO_ABIERTA = false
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
export function mensajeFalla(k, { marca, oferta = null, monto = null, codigo = null, vence = null } = {}) {
  const cosa = cosaDe(marca), la = marca === 'bdi' ? 'la' : 'el', una = marca === 'bdi' ? 'una' : 'un', otra = marca === 'bdi' ? 'otra' : 'otro', tu = `tu ${cosa}`
  const cupon = oferta?.cupon ? pesos(oferta.cupon.monto) : '$ [monto]'
  const M = {
    foto: `Hola, [nombre]. Lamentamos lo que pasó con ${tu}. ¿Nos mandás una foto donde se vea la falla? Con eso iniciamos el reclamo y te contestamos dentro de los 2 días hábiles.`,
    recibido: `Hola, [nombre]. Gracias por la foto, lamentamos lo que pasó con ${tu}. Ya iniciamos tu reclamo. Lo estamos revisando y dentro de los próximos 2 días hábiles te escribimos con la solución. No hace falta que hagas nada más.`,
    rechazo: `Hola, [nombre]. Revisamos la foto y lo que se ve es por el uso, no es una falla de fábrica, así que no podemos cubrirlo. Si creés que hay algo que no vimos, mandanos otra foto y lo revisamos de nuevo.`,
    local: `Hola, [nombre]. ${cap(la)} ${cosa} salió con una falla, te pedimos disculpas. ¿Te queda cómodo pasar por el local? Te ${la} cambiamos en el momento.`,
    util: `Hola, [nombre]. Vimos la foto: ${la} ${cosa} salió con una falla y te pedimos disculpas. ${cap(la)} ${cosa} quedáte${la}, y elegí cómo preferís que te lo compensemos:\n\n🎁 Cupón de ${cupon} para la tienda online, vale un año y se usa en una sola compra\n💵 ${oferta?.dinero ? pesos(oferta.dinero.primera) : '$ [monto]'} en dinero, por transferencia\n\n¿Cuál preferís? Si querés que te enviemos ${otra} igual, también podemos.`,
    consulta: `Hola, [nombre]. Vimos la foto: ${la} ${cosa} salió con una falla y te pedimos disculpas. Elegí cómo preferís que lo resolvamos:\n\n🎁 Cupón de ${cupon} para la tienda online, vale un año y se usa en una sola compra\n📦 Te enviamos ${otra} igual, sin costo\n\n¿Cuál preferís?`,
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
export const mensajeDeOferta = (f) => mensajeFalla(f.uso === 'se_usa' ? 'util' : 'consulta', { marca: f.marca, oferta: f.numeros?.oferta })

/**
 * Los pasos de la tarjeta de la ficha: qué está hecho y qué falta. `abre`: la ventana del paso; `pide`: el permiso.
 * @returns {Array<{ k: string, t: string, ok: boolean, abre?: string|null, pide?: string }>}
 */
export function pasosFalla(f) {
  const revisada = f.estado !== 'revisar', rechazada = f.estado === 'rechazada', cerrada = ['resuelta', 'rechazada', 'cancelada'].includes(f.estado)
  const pasos = [{ k: 'registrada', t: 'Registrada', ok: true, abre: null }]
  pasos.push({ k: 'revisar', t: !revisada ? 'Por revisar' : rechazada ? 'Rechazada' : `Aceptada · ${USOS[f.uso] ?? ''}`, ok: revisada, abre: revisada ? null : 'revisar', pide: 'revisar-falla' })
  if (!rechazada && f.estado !== 'cancelada') {
    const resp = f.respuesta
    pasos.push({ k: 'respuesta', t: !resp ? 'A ofrecer' : resp === 'no_contesta' ? 'No contesta' : RESPUESTAS[resp], ok: f.estado === 'resuelta', abre: f.estado === 'aceptada' ? 'responder' : null, pide: 'cambiar' })
  }
  return cerrada ? pasos.map((p) => ({ ...p, abre: null })) : pasos
}

/** El renglón de la ficha: el paso que sigue. null = cerrada. */
export function botonFalla(f) {
  const p = pasosFalla(f).find((x) => x.abre)
  if (!p) return null
  return p.abre === 'revisar' ? { abre: 'revisar', t: 'Revisar la falla', pide: 'revisar-falla' } : { abre: 'responder', t: 'Anotar qué eligió', pide: 'cambiar' }
}

/** Los hechos del historial de la venta. */
export function hechosDeFalla(fallas, { plata = pesos } = {}) {
  const junta = (...x) => x.filter(Boolean).join(' · ')
  return (fallas || []).flatMap((f) => {
    const nombres = f.lineas.map((l) => (l.cantidad > 1 ? `${l.nombre} × ${l.cantidad}` : l.nombre)).join(' · ')
    return (f.eventos || []).map((e) => {
      const d = e.detalle ?? {}
      if (e.que === 'registrada') return { cuando: e.en, titulo: `Falla registrada · ${ENTREGAS[f.entrega]}`, detalle: junta(nombres, `${d.fotos ?? f.fotos.length} foto${(d.fotos ?? 1) === 1 ? '' : 's'}`, e.usuario), icono: 'cambios', tono: 'warning' }
      if (e.que === 'aceptada') return { cuando: e.en, titulo: `Falla aceptada · ${USOS[d.uso] ?? ''}`, detalle: junta(nombres, e.usuario), icono: 'check', tono: 'success' }
      if (e.que === 'rechazada') return { cuando: e.en, titulo: 'Falla rechazada', detalle: junta(d.motivo, e.usuario), icono: 'sacar', tono: 'neutral' }
      if (e.que === 'respuesta') return { cuando: e.en, titulo: `Falla · ${RESPUESTAS[d.respuesta] ?? d.respuesta}${d.monto ? ` · ${plata(d.monto)}` : ''}`, detalle: junta(d.codigo && `Cupón ${d.codigo}`, d.nota, e.usuario), icono: 'pesos', tono: d.respuesta === 'no_contesta' ? 'warning' : 'brand' }
      if (e.que === 'cancelada') return { cuando: e.en, titulo: 'Falla cancelada', detalle: junta(d.nota, e.usuario), icono: 'sacar', tono: 'neutral' }
      return null
    }).filter(Boolean)
  })
}
