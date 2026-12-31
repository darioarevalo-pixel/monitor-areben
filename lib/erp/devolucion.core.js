/**
 * LA DEVOLUCIÓN DE UNA COMPRA YA RECIBIDA — las reglas, sin base (Bruno 21-dic-2026, relevamiento `/flujo`; diagrama aprobado
 * https://claude.ai/artifact/KZYCKpZNR7A4DB7HrxhiaR). ⚠️ MAQUETA: todavía ⛔ hay tabla ni motor; esto lo usan la ficha y su maqueta.
 *
 *   · La SOLICITUD la carga el Local desde la ficha de la venta. El sistema calcula TODAS las opciones con sus números y con eso se decide.
 *   · Primero se ofrece que SE QUEDE el producto con un CUPÓN (BDI 200% de la lista, Zattia 100% por ahora). «Devuelve y cupón» ⛔ existe:
 *     «si vamos a mandar cupon es para que se quede lo que tiene, no para que devuelva lo que tiene».
 *   · Si quiere la plata: VUELVE sólo si conviene. ⛔ vuelve si la etiqueta cuesta lo mismo o más que el producto; en SALE, tampoco si la
 *     ganancia de la venta es igual o menor que la etiqueta. Si no vuelve, se queda el producto y se le devuelve la plata igual.
 *   · La etiqueta la emite y la paga el Local: Correo Argentino, de sucursal a sucursal (Andreani sólo si la localidad ⛔ tiene Correo).
 *   · Recibe y revisa el Local o el Depósito, donde llegue. Usado o dañado: elige quien recibe (reenviar sin devolver · una parte · todo).
 *     Con falla: pasa a Administración (en general no termina en devolución; a veces sí).
 *   · Administración devuelve a mano, con la misma forma de pago, SÓLO lo de los productos (⛔ el envío), y la registra.
 * Lo que vuelve se cuenta a COSTO (Bruno 21-dic: ⛔ «recuperar la funda para vender a lista»). El trabajo de recibirlo va en $ 0 por ahora.
 */
import { DEVOLUCIONES, FORMAS_DEVOLUCION, PENDIENTE_DEVOLUCION } from '../../motor/venta/falla-envio.core.mjs'
import { montoADevolver, CERRADAS, vuelveDev } from '../../motor/venta/devolucion-compra.core.mjs'
import { cosaDe, primerNombre } from './falla-envio.core.js'
import { pendientesDe, recibidoTexto, sigueEnRecibir } from './recibir.core.js'

// 🔑 Las REGLAS viven en el motor (`motor/venta/devolucion-compra.core.mjs`, sql/127): las usa el motor para guardar y la ventana para mostrar.
export {
  REGLA_DEVOLUCION, ETIQUETA_REFERENCIA, DIAS_DEVOLUCION, DIAS_CANCELA, OPCIONES, pagadoDeLineas, vuelveDe, opcionesDe, vuelveDev, cuponOfrecido,
  montoADevolver, tipoDevolucionDev, cancelaDevolucion, plazoDeDevolucion,
} from '../../motor/venta/devolucion-compra.core.mjs'
/** 🔓 Abierta al equipo (Bruno 22-dic: «abri devolucion a todo el equipo»), probada con #7742. Cada paso pide su permiso; los costos, sólo los admins. */
export const DEVOLUCION_ABIERTA = true
export const veDevolucion = (perfil) => DEVOLUCION_ABIERTA || (!!perfil?.admin && String(perfil.name ?? '').trim().toUpperCase() === 'BRUNO AREVALO')

/**
 * El día en que la clienta la recibió, cargado por quien abre la devolución (Bruno 22-dic, «dale con la B»): Tienda Nube ⛔ siempre lo sabe (📏 #7742
 * salió por cadetería y quedó «empaquetado»). Desde el día de la compra hasta hoy, en hora de Argentina. De ahí corren los 30 días.
 * @returns {{ recibida: string, error: null } | { recibida: null, error: string }}
 */
export function recibidaCargada(dia, { venta, ahora = Date.now() }) {
  const enAR = (t) => new Date(t).toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' })
  const x = String(dia ?? ''), t = /^\d{4}-\d{2}-\d{2}$/.test(x) ? Date.parse(`${x}T12:00:00-03:00`) : NaN
  if (!Number.isFinite(t) || enAR(t) !== x) return { recibida: null, error: 'Falta la fecha en que la recibió.' }
  if (x > enAR(ahora)) return { recibida: null, error: 'La fecha en que la recibió no puede ser futura.' }
  if (venta && x < enAR(venta)) return { recibida: null, error: 'La fecha en que la recibió es anterior a la compra.' }
  return { recibida: new Date(t).toISOString(), error: null }
}

/**
 * Completa o parcial, sola, por el monto (Bruno 22-dic: «si es del monto que corresponde, es total la devolucion»): contra lo pagado por LO QUE SE
 * DEVUELVE, ⛔ contra el pedido entero (📏 #7742: volvió sólo el sweater, $ 53.091 de $ 53.091 ⇒ completa). Los 50 centavos, los del motor.
 */
export const tipoPorMonto = (d, monto) => (Number(monto) < (Number(d?.numeros?.pagado) || 0) - 0.5 ? 'parcial' : 'completa')

// Las palabras de la falla se REUSAN (Bruno 21-dic: «copiando la estructura de los otros escenarios»): la plata pendiente y su cierre.
export { DEVOLUCIONES, FORMAS_DEVOLUCION, PENDIENTE_DEVOLUCION }
export const ESTADOS_DEVOLUCION = {
  solicitada: 'Solicitada', propuesta: 'Propuesta enviada', etiqueta: 'Falta la etiqueta', vuelve: 'A recibir', revisar: 'Con falla',
  pendiente: PENDIENTE_DEVOLUCION, devuelta: 'Devuelta', cupon: 'Cupón emitido', reenviar: 'Reenviar', reenviada: 'Reenviado', cancelada: 'Cancelada',
}
/** Lo que eligió la clienta, dicho como en la falla. */
export const RESPUESTAS_DEVOLUCION = { cupon: 'Se queda + cupón', plata: 'Quiere la plata' }
export const VIAS = { correo: 'Correo Argentino', andreani: 'Andreani', local: 'La trae al local' }
export const COMO_LLEGO = { bien: 'Bien', usado: 'Usado o dañado', falla: 'Con falla' }
export const DECISION_USADO = { reenviar: 'Reenviar sin devolver', parte: 'Devolver una parte', todo: 'Devolver todo' }
export const DONDE = { local: 'Local', deposito: 'Depósito' }
/** Cómo se le reenvía lo que no se devuelve. */
export const VIAS_REENVIO = { ...VIAS, local: 'La retira en el local' }
/** Cerrada: ⛔ tiene botón ni se cancela (la del motor: «Reenviar» sigue abierta hasta que sale, Bruno 22-dic). */
export const CERRADAS_DEVOLUCION = CERRADAS
/** El evento `que` (el último), o null. */
const evento = (d, que) => [...(d.eventos ?? [])].reverse().find((e) => e.que === que) ?? null
/** La forma de pago de la vuelta: la misma de la compra (tarjeta ⇒ Mercado Pago; transferencia ⇒ Pago Nube o transferencia). */
export const formaDeVuelta = (medio) => (/mercado|mp/i.test(String(medio)) ? 'Mercado Pago' : /nube/i.test(String(medio)) ? 'Pago Nube' : /transf/i.test(String(medio)) ? 'Transferencia' : String(medio || '—'))

/** Días esperando lo que vuelve, desde la etiqueta (como el redespacho). */
export function diasEsperandoDev(d, ahora = Date.now()) {
  if (d.estado !== 'vuelve') return 0
  const desde = Date.parse(d.etiqueta_en ?? evento(d, 'etiqueta')?.en ?? d.creado_en)
  return Number.isFinite(desde) ? Math.floor((ahora - desde) / 86_400_000) : 0
}

/**
 * Los pasos de la tarjeta, como la falla: el nombre dice lo que pasó. Cupón: Solicitud → Propuesta → Respuesta. Vuelve: … → Etiqueta →
 * Recibir → Pendiente de devolución de dinero → Devolución completada. No vuelve: … → Pendiente de devolución de dinero → Devolución completada.
 * `abre`: la ventana del paso que falta; `pide`: el permiso (el del Local `cambiar`, el que recibe `desarmar`, Administración `revisar-falla`).
 */
export function pasosDevolucion(d) {
  const e = d.estado, hecho = (k) => !!evento(d, k), cerrada = CERRADAS_DEVOLUCION.includes(e)
  const resp = d.respuesta, ofrecida = hecho('propuesta')
  // «No la recibió» (Bruno 31-dic, #7866): ⛔ hay cupón ni etiqueta; se espera el mismo paquete que salió.
  const p = d.no_recibida ? [{ k: 'solicitud', t: 'Solicitud', ok: true, abre: null }] : [
    { k: 'solicitud', t: 'Solicitud', ok: true, abre: null },
    { k: 'propuesta', t: ofrecida ? 'Propuesta enviada' : 'Propuesta', ok: ofrecida, abre: !ofrecida ? 'propuesta' : null, pide: 'cambiar' },
    { k: 'respuesta', t: resp ? RESPUESTAS_DEVOLUCION[resp] : 'Respuesta', ok: !!resp, abre: ofrecida && !resp ? 'respuesta' : null, pide: 'cambiar' },
  ]
  if (resp === 'cupon') return p
  if (resp === 'plata' && vuelveDev(d)) {
    const et = hecho('etiqueta')
    if (!d.no_recibida) p.push({ k: 'etiqueta', t: d.via === 'local' ? VIAS.local : 'Etiqueta', ok: et, abre: !et ? 'etiqueta' : null, pide: 'cambiar' })
    const r = d.recibido
    p.push({ k: 'recibir', t: r ? `Recibido · ${DONDE[r.donde]}` : 'Recibir', ok: !!r, abre: (et || d.no_recibida) && !r ? 'recibir' : null, pide: 'desarmar' })
  }
  if (e === 'revisar') return [...p, { k: 'admin', t: 'Revisar devolución', ok: false, abre: 'revisar', pide: 'revisar-falla' }]
  if (e === 'reenviar' || e === 'reenviada') return [...p, { k: 'reenviar', t: ESTADOS_DEVOLUCION[e], ok: e === 'reenviada', abre: e === 'reenviar' ? 'reenviar' : null, pide: 'desarmar' }]
  if (resp === 'plata') {
    const dev = evento(d, 'devuelta')
    p.push({ k: 'devolucion', t: dev ? DEVOLUCIONES[dev.detalle?.tipo] ?? DEVOLUCIONES.completa : PENDIENTE_DEVOLUCION, ok: !!dev, abre: e === 'pendiente' ? 'devolver' : null, pide: 'revisar-falla' })
  }
  return cerrada ? p.map((x) => ({ ...x, abre: null })) : p
}

/** El botón del paso que falta (los mismos nombres que la falla), o null. */
export function botonDevolucion(d) {
  if (CERRADAS_DEVOLUCION.includes(d.estado)) return null
  const p = pasosDevolucion(d).find((x) => !x.ok && x.abre)
  if (!p) return null
  const t = { propuesta: 'Enviar propuesta', respuesta: 'Cargar respuesta', etiqueta: 'Cargar etiqueta', recibir: 'Recibir', revisar: 'Revisar devolución', reenviar: 'Reenviar', devolver: 'Completar devolución' }[p.abre]
  return { abre: p.abre, t, pide: p.pide }
}

const pesos = (n) => `$ ${Math.round(Number(n) || 0).toLocaleString('es-AR')}`
/** El historial de la ficha, como la falla y el redespacho: un renglón por paso. */
export function hechosDeDevolucion(lista, { plata = pesos } = {}) {
  const junta = (...x) => x.filter(Boolean).join(' · ')
  return (lista || []).flatMap((d) => {
    const nombres = d.lineas.map((l) => (l.cantidad > 1 ? `${l.nombre} × ${l.cantidad}` : l.nombre)).join(' · ')
    return (d.eventos || []).map((e) => {
      const x = e.detalle ?? {}
      if (e.que === 'solicitud') return { cuando: e.en, titulo: 'Devolución · Solicitud', detalle: junta(d.no_recibida && 'No la recibió', nombres, d.nota && `«${d.nota}»`, e.usuario), icono: 'cambios', tono: 'warning' }
      if (e.que === 'propuesta') return { cuando: e.en, titulo: 'Propuesta enviada', detalle: junta(x.cupon && `Cupón de ${plata(x.cupon)}`, e.usuario), icono: 'pide', tono: 'brand' }
      if (e.que === 'respuesta' && x.respuesta === 'cupon') return { cuando: e.en, titulo: `Cupón emitido${x.monto ? ` · ${plata(x.monto)}` : ''}`, detalle: junta(x.codigo && `Código ${x.codigo}`, 'Devolución', e.usuario), icono: 'pesos', tono: 'brand' }
      if (e.que === 'respuesta') return { cuando: e.en, titulo: `Devolución · ${RESPUESTAS_DEVOLUCION[x.respuesta] ?? x.respuesta}`, detalle: junta(x.vuelve === false ? 'No vuelve' : x.vuelve ? 'Vuelve' : null, e.usuario), icono: 'pesos', tono: 'brand' }
      if (e.que === 'etiqueta') return { cuando: e.en, titulo: x.via === 'local' ? 'Devolución · La trae al local' : 'Etiqueta de la devolución', detalle: junta(x.via !== 'local' && VIAS[x.via], x.codigo, x.costo && `Costo ${plata(x.costo)}`, e.usuario), icono: 'envios', tono: 'neutral' }
      if (e.que === 'recibida') return { cuando: e.en, titulo: `Recibido · ${COMO_LLEGO[x.como] ?? ''}`, detalle: junta(DONDE[x.donde], recibidoTexto(x.productos) ?? nombres, sigueEnRecibir(x.quedan), x.decision && DECISION_USADO[x.decision], x.nota && `«${x.nota}»`, e.usuario), icono: 'deposito', tono: x.como === 'bien' ? 'success' : 'warning' }
      if (e.que === 'revisada') return { cuando: e.en, titulo: `Devolución revisada · ${DECISION_USADO[x.decision] ?? ''}`, detalle: junta(x.monto && plata(x.monto), e.usuario), icono: 'check', tono: 'brand' }
      if (e.que === 'reenviada') return { cuando: e.en, titulo: 'Devolución · Reenviado', detalle: junta(VIAS_REENVIO[x.via], x.codigo, x.costo && `Costo ${plata(x.costo)}`, e.usuario), icono: 'envios', tono: 'neutral' }
      if (e.que === 'devuelta') return { cuando: e.en, titulo: `${DEVOLUCIONES[x.tipo] ?? DEVOLUCIONES.completa}${x.monto ? ` · ${plata(x.monto)}` : ''}`, detalle: junta(x.forma, x.nota, e.usuario), icono: 'pesos', tono: 'success' }
      if (e.que === 'cancelada') return { cuando: e.en, titulo: 'Devolución cancelada', detalle: junta(x.nota, e.usuario), icono: 'sacar', tono: 'neutral' }
      return null
    }).filter(Boolean)
  })
}

/**
 * El mensaje para la clienta (⛔ se manda solo: se copia), con la FORMA aprobada en la falla (Bruno 21-dic: qué hacemos → es tuyo → si hay un
 * problema te escribimos → gracias) y «forma de pago» (el vocabulario frenó «medio de pago»). Propuesta de la sesión, a mejorar.
 * @param {string} que
 * @param {{ nombre?: string|null, marca: string, cupon?: number|null, monto?: number|null, via?: string|null, codigo?: string|null, vence?: string|null, vuelve?: boolean|null, retira?: boolean }} x
 */
export function mensajeDevolucion(que, { nombre, marca, cupon = null, monto = null, via = null, codigo = null, vence = null, vuelve = null, retira = false }) {
  const cosa = cosaDe(marca), bdi = marca === 'bdi', tu = `tu ${cosa}`, lo = bdi ? 'la' : 'lo', o = bdi ? 'a' : 'o'
  const $ = (n) => (n != null ? pesos(n) : '$ [monto]')
  const forma = 'a través de la forma de pago que usaste en la compra'
  const siFalla = 'Si surge algún inconveniente con la devolución, te vamos a escribir para resolverlo.'
  // BDI: el cupón es el doble de la lista ⇒ se dice (como la falla); Zattia: 100% de la lista, ⛔ se dice nada.
  const doble = bdi ? `, el doble del valor de ${tu}` : ''
  const M = {
    // Bruno 21-dic: «esta raro, pero la idea esta bien». Lo que empuja es el cupón: va primero y vale más que la plata.
    propuesta: `Hola, [nombre]. Recibimos tu pedido de devolución. Antes de avanzar, queremos ofrecerte una alternativa: podés quedárte${lo} y te damos un cupón de ${$(cupon)} para nuestra tienda online${doble}. Es válido por un año para la compra de cualquier producto.\n\nSi preferís la devolución, te reintegramos ${$(monto)} ${forma}${vuelve ? `. Para eso te enviamos una etiqueta para despachar ${tu} sin costo desde una sucursal de ${VIAS.correo}` : ''}.\n\nContanos qué elegís y lo resolvemos.`,
    cupon: `¡Listo, [nombre]! Tu cupón es ${codigo || '[código]'}, por ${$(monto)}, y es válido hasta el ${vence || '[fecha]'} para cualquier producto de nuestra tienda online. ${bdi ? 'La' : 'El'} ${cosa} es tuy${o}, podés quedárte${lo}.\n\n¡Muchas gracias por elegirnos y que lo disfrutes!`,
    queda: `¡Perfecto, [nombre]! Ya estamos gestionando la devolución de ${$(monto)} ${forma}. ${bdi ? 'La' : 'El'} ${cosa} es tuy${o}, no hace falta que nos ${lo} envíes.\n\n${siFalla} ¡Muchas gracias!`,
    // Bruno 21-dic: «si quiere la plata y el producto vuelve, hay que mandarle de nuevo un mensaje asi le explicamos como se maneja» (dictó la forma).
    como: `¡Perfecto, [nombre]! Te contamos cómo sigue la devolución:\n\n1. Te generamos la etiqueta de envío de ${VIAS.correo} y te la mandamos por acá. El envío no tiene costo para vos.\n2. La imprimís, la pegás en el paquete con ${bdi ? 'la' : 'el'} ${cosa} adentro y lo despachás en cualquier sucursal de ${VIAS.correo}.\n3. Cuando nos llega y ${lo} revisamos, te devolvemos ${$(monto)} ${forma}. El envío de tu compra no se reintegra.\n\nConfirmanos y te generamos la etiqueta.`,
    vuelve: `Hola, [nombre]. Te enviamos la etiqueta de ${VIAS[via] ?? VIAS.correo}${codigo ? ` (${codigo})` : ''} para que despaches ${tu} sin costo desde cualquier sucursal. Cuando llegue y ${lo} revisemos, te devolvemos ${$(monto)} ${forma}.\n\n${siFalla} ¡Muchas gracias!`,
    local: `Hola, [nombre]. Podés acercar ${tu} al local cuando te quede cómodo. Cuando ${lo} revisemos, te devolvemos ${$(monto)} ${forma}. ¡Te esperamos!`,
    reenvio: via === 'local'
      ? `Hola, [nombre]. Ya podés retirar ${tu} por el local cuando te quede cómodo. ¡Te esperamos!`
      : `Hola, [nombre]. Te enviamos ${tu} de vuelta por ${VIAS[via] ?? VIAS.correo}${codigo ? `. El código de seguimiento es ${codigo}` : ''}. ¡Muchas gracias!`,
    // Bruno 31-dic (#7866): salió y no le llegó. Se devuelve el TOTAL, con el envío.
    no_recibida: `Hola, [nombre]. Lamentamos mucho que tu pedido no te haya llegado a tiempo. El paquete ya está en camino por ${VIAS[via] ?? VIAS.correo}${codigo ? ` (${codigo})` : ''}, así que no podemos frenarlo.\n\nNo tenés que hacer nada: ${retira ? 'cuando te avisen que está para retirar, no lo retires' : 'si van a entregártelo, no lo recibas'} y vuelve solo a nosotros, sin costo para vos. Cuando llegue y lo revisemos, te devolvemos el total de tu compra, ${$(monto)}, ${forma}.\n\nSi preferís quedártelo, avisanos y cancelamos la devolución. ¡Gracias por tu paciencia!`,
    devuelta: `¡Listo, [nombre]! Ya te devolvimos ${$(monto)} ${forma}. Muchas gracias por tu paciencia.`,
  }
  const pila = primerNombre(nombre)
  return pila ? (M[que] ?? '').replace('[nombre]', pila) : M[que] ?? ''
}

/** La fila del panel de Posventa (Bruno 21-dic: «las opciones tienen que ser casi identicas»): abre la MISMA ficha de la venta. */
export function filaDeDevolucion(d) {
  const recibir = d.estado === 'vuelve'
  return {
    id: `devolucion:${d.id}`, origen: 'devolucion', ref: `Venta ${d.venta_numero}`, etapa: ESTADOS_DEVOLUCION[d.estado] ?? d.estado, marca: d.marca,
    envio: recibir ? 'recibir' : 'revisar', tipo: 'devolucion', transporte: recibir ? (d.via === 'andreani' ? 'andreani' : d.via === 'correo' ? 'correo' : null) : null,
    ...(recibir ? { recibir: { origen: 'devolucion', id: d.id } } : {}),
    codigo: recibir ? d.seguimiento ?? null : null, responsable: d.estado === 'pendiente' || d.estado === 'revisar' ? 'administracion' : d.estado === 'reenviar' && d.recibido?.donde === 'deposito' ? 'deposito' : 'local',
    pedido: d.pedido ?? null, cliente: d.cliente ?? null, producto: (recibir ? pendientesDe(d.lineas, d.recepciones) : d.lineas).map((l) => l.nombre).join(' · '), motivo: [d.no_recibida && 'No la recibió', d.nota].filter(Boolean).join(' · ') || null,
    estado: 'abierta', correo: null, correo_leido_en: null, ultimo_movimiento_en: null, sin_codigo: recibir && d.via !== 'local' && !d.seguimiento, proveedor: null,
    // Con la plata pendiente, cuánto (como la falla).
    monto: d.estado === 'pendiente' ? montoADevolver(d) : null, usuario: d.usuario ?? null, nota: null, creado_en: d.creado_en, abrir: { a: 'venta', id: d.venta_id, numero: d.venta_numero, cuando: d.venta_cuando },
  }
}

/**
 * Los números sin los COSTOS, para quien ⛔ es admin (Bruno 20-dic: «solo admin los numeros», como `fallaSinCostos`): queda lo que se le ofrece
 * (lo pagado, la lista, el cupón, si vuelve y por qué), ⛔ el costo, la ganancia ni lo que nos deja cada opción.
 */
export const numerosSinCostos = (n) => (n ? { ...n, costo: null, gana: null, opciones: [], cupon: { pct: n.cupon?.pct, monto: n.cupon?.monto, cuesta: null } } : n)
export function devolucionSinCostos(d) {
  if (!d) return d
  const { cobro: _c, envio_costo: _e, ...detalle } = d.detalle ?? {}
  return { ...d, detalle, numeros: numerosSinCostos(d.numeros), lineas: (d.lineas ?? []).map((l) => ({ ...l, costo: null })) }
}
