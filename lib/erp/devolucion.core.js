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
import { DEVOLUCIONES, FORMAS_DEVOLUCION, gananciaDe, PENDIENTE_DEVOLUCION, REGLA_FALLA } from '../../motor/venta/falla-envio.core.mjs'
import { cosaDe, primerNombre } from './falla-envio.core.js'

/** El cupón para que se quede el producto, en % de la LISTA (Bruno 21-dic: BDI «200 de lista»; Zattia «100% de lista» por ahora). */
export const REGLA_DEVOLUCION = { bdi: { cupon: 200 }, zattia: { cupon: 100 }, stunned: { cupon: 100 } }
/** Lo que se calcula que cuesta la etiqueta de vuelta hasta que el Local cargue la real. ⚠️ SIN MEDIR (~ el envío de ida): `¿?` de Bruno. */
export const ETIQUETA_REFERENCIA = 7000
export const DIAS_DEVOLUCION = 30
/** 🔒 Mientras sea maqueta, la ve sólo Bruno (como el redespacho); abrirla al equipo = `DEVOLUCION_ABIERTA = true`. */
export const DEVOLUCION_ABIERTA = false
export const veDevolucion = (perfil) => DEVOLUCION_ABIERTA || (!!perfil?.admin && String(perfil.name ?? '').trim().toUpperCase() === 'BRUNO AREVALO')

// Las palabras de la falla se REUSAN (Bruno 21-dic: «copiando la estructura de los otros escenarios»): la plata pendiente y su cierre.
export { DEVOLUCIONES, FORMAS_DEVOLUCION, PENDIENTE_DEVOLUCION }
export const ESTADOS_DEVOLUCION = {
  solicitada: 'Solicitada', propuesta: 'Propuesta enviada', etiqueta: 'Falta la etiqueta', vuelve: 'A recibir', revisar: 'Con falla',
  pendiente: PENDIENTE_DEVOLUCION, devuelta: 'Devuelta', cupon: 'Cupón emitido', reenviar: 'Reenviar', cancelada: 'Cancelada',
}
export const OPCIONES = { cupon: 'Se queda + cupón', vuelve: 'Devuelve + la plata', queda: 'Se queda + la plata' }
/** Lo que eligió la clienta, dicho como en la falla. */
export const RESPUESTAS_DEVOLUCION = { cupon: 'Se queda + cupón', plata: 'Quiere la plata' }
export const VIAS = { correo: 'Correo Argentino', andreani: 'Andreani', local: 'La trae al local' }
export const COMO_LLEGO = { bien: 'Bien', usado: 'Usado o dañado', falla: 'Con falla' }
export const DECISION_USADO = { reenviar: 'Reenviar sin devolver', parte: 'Devolver una parte', todo: 'Devolver todo' }
export const DONDE = { local: 'Local', deposito: 'Depósito' }
/** Cerrada: ⛔ tiene botón ni se cancela. */
export const CERRADAS_DEVOLUCION = ['devuelta', 'cupon', 'cancelada']

const r2 = (n) => Math.round(Number(n) * 100) / 100
const cien = (n) => Math.round(n / 100) * 100

/**
 * Lo PAGADO por cada línea: su importe con el descuento del pedido repartido (cupón, promo), ⛔ el envío (Bruno 21-dic: «le devuelvo solo
 * el monto en productos»). #7742: sweater $ 58.990 con el −10% del cupón ⇒ $ 53.091.
 * @param {{ importe: number, cantidad?: number }[]} lineas  @param {{ subtotal: number, total: number, envio?: number }} venta
 */
export function pagadoDeLineas(lineas, { subtotal, total, envio = 0 }) {
  const productos = Math.max(0, Number(total) - (Number(envio) || 0))
  const f = Number(subtotal) > 0 ? Math.min(1, productos / Number(subtotal)) : 1
  return lineas.map((l) => r2(Number(l.importe) * f))
}

/**
 * ¿Vuelve el producto? (Bruno 21-dic: «no puede salir el envio mas caro que el costo del producto, y tampoco vuelve si el margen actual en
 * la venta es igual o menos que el costo del envio» · «completamente sirve solo para prendas de sale»).
 * @returns {{ vuelve: boolean, por: string }}
 */
export function vuelveDe({ costo, gana, etiqueta, sale = false }) {
  if (!(Number(costo) > Number(etiqueta))) return { vuelve: false, por: 'La etiqueta cuesta más que el producto.' }
  if (sale && !(Number(gana) > Number(etiqueta))) return { vuelve: false, por: 'Producto de sale: la etiqueta se come la ganancia.' }
  return { vuelve: true, por: sale ? 'El producto y la ganancia pesan más que la etiqueta.' : 'El producto cuesta más que la etiqueta.' }
}

/**
 * TODAS las opciones con lo que nos deja cada una (la venta al final), de la mejor a la peor para nosotros, y cuál se le ofrece.
 *   · Se queda + cupón: la ganancia menos lo que nos cuesta el cupón (la mercadería que se lleva: `costoLista` de la falla).
 *   · Devuelve + la plata: la venta se deshace y el producto vuelve a costo ⇒ perdemos la etiqueta.
 *   · Se queda + la plata: perdemos el costo del producto.
 * 🔴 Con un producto SIN COSTO cargado ⛔ se calcula (sesión 21-dic: con el top del #7742 tildado daba Costo $ 25.455 y Ganancia $ 59.645 para
 * los dos): `sinCosto`, sin ganancia ni opciones, y `vuelve: null` ⇒ si quiere la plata, lo dice Administración (como el «¿vuelve?» de la falla).
 * @param {{ marca: string, lineas: Array<{ pagado: number, lista?: number|null, costo?: number|null, cantidad: number, sale?: boolean }>,
 *   envio?: number, envioCosto?: number, local?: boolean, cobro?: any, etiqueta?: number|null }} x
 */
export function opcionesDe({ marca, lineas, envio = 0, envioCosto = 0, local = false, cobro = null, etiqueta = null }) {
  const m = marca === 'bdi' ? 'bdi' : marca === 'stunned' ? 'stunned' : 'zattia'
  const pagado = r2(lineas.reduce((s, l) => s + Number(l.pagado) * l.cantidad, 0))
  const lista = r2(lineas.reduce((s, l) => s + (Number(l.lista) > 0 ? Number(l.lista) : Number(l.pagado)) * l.cantidad, 0))
  const sinCosto = lineas.filter((l) => !(Number(l.costo) > 0)).map((l) => l.nombre ?? 'Producto')
  const sale = lineas.some((l) => l.sale)
  const etq = Number(etiqueta) > 0 ? Number(etiqueta) : ETIQUETA_REFERENCIA
  const pct = REGLA_DEVOLUCION[m].cupon, cupon = cien(lista * pct / 100), cuestaCupon = r2(cupon * REGLA_FALLA[m].costoLista)
  const base = { pagado, lista, sale, etiqueta: etq, etiquetaMedida: Number(etiqueta) > 0, cupon: { pct, monto: cupon, cuesta: cuestaCupon } }
  if (sinCosto.length) return { ...base, costo: null, gana: null, sinCosto, vuelve: null, por: 'Producto sin costo cargado: no se puede calcular.', ofrece: ['cupon'], opciones: [] }
  const costo = r2(lineas.reduce((s, l) => s + Number(l.costo) * l.cantidad, 0))
  const gana = gananciaDe({ pagado, costo, envio, envioCosto, local, cobro })
  const v = vuelveDe({ costo, gana, etiqueta: etq, sale })
  const opciones = [
    { k: 'cupon', t: OPCIONES.cupon, recibe: `Cupón de $ ${cupon.toLocaleString('es-AR')}`, deja: r2(gana - cuestaCupon) },
    { k: 'vuelve', t: OPCIONES.vuelve, recibe: `$ ${Math.round(pagado).toLocaleString('es-AR')} · la etiqueta la paga el Local`, deja: r2(-etq), noVa: !v.vuelve },
    { k: 'queda', t: OPCIONES.queda, recibe: `$ ${Math.round(pagado).toLocaleString('es-AR')}`, deja: r2(-costo), noVa: v.vuelve },
  ].sort((a, b) => b.deja - a.deja)
  // Lo que se le ofrece, en orden: primero el cupón; si quiere la plata, la que corresponde según si vuelve.
  return { ...base, costo, gana, sinCosto: [], vuelve: v.vuelve, por: v.por, ofrece: ['cupon', v.vuelve ? 'vuelve' : 'queda'], opciones }
}

/** ¿Vuelve? Lo que calculó el sistema o, sin costo, lo que dijo Administración al cargar la respuesta. null = falta decirlo. */
export const vuelveDev = (d) => (d.numeros?.vuelve ?? d.vuelve ?? null)

/** El evento `que` (el último), o null. */
const evento = (d, que) => [...(d.eventos ?? [])].reverse().find((e) => e.que === que) ?? null
/** El cupón ofrecido en la propuesta (lo puede cambiar Administración), si no el de la regla. */
export const cuponOfrecido = (d) => Number(evento(d, 'propuesta')?.detalle?.cupon) || d.numeros.cupon.monto

/** Lo que se le devuelve, según cómo llegó (usado o dañado: lo elige quien recibe; con falla, Administración). */
export function montoADevolver(d) {
  if (d.respuesta !== 'plata') return 0
  const r = d.recibido
  if (!r || r.como === 'bien') return d.numeros.pagado
  return r.decision === 'todo' ? d.numeros.pagado : r.decision === 'parte' ? Number(r.monto) || 0 : 0
}
/** Completa o parcial, como la falla. */
export const tipoDevolucionDev = (d) => (montoADevolver(d) < d.numeros.pagado ? 'parcial' : 'completa')

/** La forma de pago de la vuelta: la misma de la compra (tarjeta ⇒ Mercado Pago; transferencia ⇒ Pago Nube o transferencia). */
export const formaDeVuelta = (medio) => (/mercado|mp/i.test(String(medio)) ? 'Mercado Pago' : /nube/i.test(String(medio)) ? 'Pago Nube' : /transf/i.test(String(medio)) ? 'Transferencia' : String(medio || '—'))

/** Días esperando lo que vuelve, desde la etiqueta (como el redespacho). */
export function diasEsperandoDev(d, ahora = Date.now()) {
  if (d.estado !== 'vuelve') return 0
  const desde = Date.parse(evento(d, 'etiqueta')?.en ?? d.creado_en)
  return Number.isFinite(desde) ? Math.floor((ahora - desde) / 86_400_000) : 0
}

/** Se cancela hasta que se recibe (después ya entró al stock o se devolvió la plata). */
export const cancelaDevolucion = (d) => !CERRADAS_DEVOLUCION.includes(d.estado) && !d.recibido && d.estado !== 'pendiente'

/**
 * Los pasos de la tarjeta, como la falla: el nombre dice lo que pasó. Cupón: Solicitud → Propuesta → Respuesta. Vuelve: … → Etiqueta →
 * Recibir → Pendiente de devolución de dinero → Devolución completada. No vuelve: … → Pendiente de devolución de dinero → Devolución completada.
 * `abre`: la ventana del paso que falta; `pide`: el permiso (el del Local `cambiar`, el que recibe `desarmar`, Administración `revisar-falla`).
 */
export function pasosDevolucion(d) {
  const e = d.estado, hecho = (k) => !!evento(d, k), cerrada = CERRADAS_DEVOLUCION.includes(e)
  const resp = d.respuesta, ofrecida = hecho('propuesta')
  const p = [
    { k: 'solicitud', t: 'Solicitud', ok: true, abre: null },
    { k: 'propuesta', t: ofrecida ? 'Propuesta enviada' : 'Propuesta', ok: ofrecida, abre: !ofrecida ? 'propuesta' : null, pide: 'cambiar' },
    { k: 'respuesta', t: resp ? RESPUESTAS_DEVOLUCION[resp] : 'Respuesta', ok: !!resp, abre: ofrecida && !resp ? 'respuesta' : null, pide: 'cambiar' },
  ]
  if (resp === 'cupon') return p
  if (resp === 'plata' && vuelveDev(d)) {
    const et = hecho('etiqueta')
    p.push({ k: 'etiqueta', t: d.via === 'local' ? VIAS.local : 'Etiqueta', ok: et, abre: !et ? 'etiqueta' : null, pide: 'cambiar' })
    const r = d.recibido
    p.push({ k: 'recibir', t: r ? `Recibido · ${DONDE[r.donde]}` : 'Recibir', ok: !!r, abre: et && !r ? 'recibir' : null, pide: 'desarmar' })
  }
  if (e === 'revisar') return [...p, { k: 'admin', t: 'Revisar devolución', ok: false, abre: 'revisar', pide: 'revisar-falla' }]
  if (e === 'reenviar') return [...p, { k: 'reenviar', t: DECISION_USADO.reenviar, ok: true, abre: null }]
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
  const t = { propuesta: 'Enviar propuesta', respuesta: 'Cargar respuesta', etiqueta: 'Cargar etiqueta', recibir: 'Recibir', revisar: 'Revisar devolución', devolver: 'Completar devolución' }[p.abre]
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
      if (e.que === 'solicitud') return { cuando: e.en, titulo: 'Devolución · Solicitud', detalle: junta(nombres, d.nota && `«${d.nota}»`, e.usuario), icono: 'cambios', tono: 'warning' }
      if (e.que === 'propuesta') return { cuando: e.en, titulo: 'Propuesta enviada', detalle: junta(x.cupon && `Cupón de ${plata(x.cupon)}`, e.usuario), icono: 'pide', tono: 'brand' }
      if (e.que === 'respuesta' && x.respuesta === 'cupon') return { cuando: e.en, titulo: `Cupón emitido${x.monto ? ` · ${plata(x.monto)}` : ''}`, detalle: junta(x.codigo && `Código ${x.codigo}`, 'Devolución', e.usuario), icono: 'pesos', tono: 'brand' }
      if (e.que === 'respuesta') return { cuando: e.en, titulo: `Devolución · ${RESPUESTAS_DEVOLUCION[x.respuesta] ?? x.respuesta}`, detalle: junta(x.vuelve === false ? 'No vuelve' : x.vuelve ? 'Vuelve' : null, e.usuario), icono: 'pesos', tono: 'brand' }
      if (e.que === 'etiqueta') return { cuando: e.en, titulo: x.via === 'local' ? 'Devolución · La trae al local' : 'Etiqueta de la devolución', detalle: junta(x.via !== 'local' && VIAS[x.via], x.codigo, x.costo && `Costo ${plata(x.costo)}`, e.usuario), icono: 'envios', tono: 'neutral' }
      if (e.que === 'recibida') return { cuando: e.en, titulo: `Recibido · ${COMO_LLEGO[x.como] ?? ''}`, detalle: junta(DONDE[x.donde], nombres, x.decision && DECISION_USADO[x.decision], x.nota && `«${x.nota}»`, e.usuario), icono: 'deposito', tono: x.como === 'bien' ? 'success' : 'warning' }
      if (e.que === 'revisada') return { cuando: e.en, titulo: `Devolución revisada · ${DECISION_USADO[x.decision] ?? ''}`, detalle: junta(x.monto && plata(x.monto), e.usuario), icono: 'check', tono: 'brand' }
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
 * @param {{ nombre?: string|null, marca: string, cupon?: number|null, monto?: number|null, via?: string|null, codigo?: string|null, vence?: string|null, vuelve?: boolean|null }} x
 */
export function mensajeDevolucion(que, { nombre, marca, cupon = null, monto = null, via = null, codigo = null, vence = null, vuelve = null }) {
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
    codigo: recibir ? d.seguimiento ?? null : null, responsable: d.estado === 'pendiente' || d.estado === 'revisar' ? 'administracion' : 'local',
    pedido: d.pedido ?? null, cliente: d.cliente ?? null, producto: d.lineas.map((l) => l.nombre).join(' · '), motivo: d.nota ?? null,
    estado: 'abierta', correo: null, correo_leido_en: null, ultimo_movimiento_en: null, sin_codigo: recibir && d.via !== 'local' && !d.seguimiento, proveedor: null,
    usuario: d.usuario ?? null, nota: null, creado_en: d.creado_en, abrir: { a: 'venta', id: d.venta_id, numero: d.venta_numero, cuando: d.venta_cuando },
  }
}
