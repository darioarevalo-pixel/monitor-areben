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
import { gananciaDe, REGLA_FALLA } from '../../motor/venta/falla-envio.core.mjs'

/** El cupón para que se quede el producto, en % de la LISTA (Bruno 21-dic: BDI «200 de lista»; Zattia «100% de lista» por ahora). */
export const REGLA_DEVOLUCION = { bdi: { cupon: 200 }, zattia: { cupon: 100 }, stunned: { cupon: 100 } }
/** Lo que se calcula que cuesta la etiqueta de vuelta hasta que el Local cargue la real. ⚠️ SIN MEDIR (~ el envío de ida): `¿?` de Bruno. */
export const ETIQUETA_REFERENCIA = 7000
export const DIAS_DEVOLUCION = 30
/** 🔒 Mientras sea maqueta, la ve sólo Bruno (como el redespacho); abrirla al equipo = `DEVOLUCION_ABIERTA = true`. */
export const DEVOLUCION_ABIERTA = false
export const veDevolucion = (perfil) => DEVOLUCION_ABIERTA || (!!perfil?.admin && String(perfil.name ?? '').trim().toUpperCase() === 'BRUNO AREVALO')

export const ESTADOS_DEVOLUCION = {
  solicitada: 'Solicitada', propuesta: 'Propuesta enviada', etiqueta: 'Falta la etiqueta', vuelve: 'A recibir', revisar: 'Con falla',
  pendiente: 'Pendiente de devolución', devuelta: 'Devuelta', cupon: 'Cupón emitido', reenviar: 'Reenviar', cancelada: 'Cancelada',
}
export const OPCIONES = { cupon: 'Se queda + cupón', vuelve: 'Devuelve + la plata', queda: 'Se queda + la plata' }
export const VIAS = { correo: 'Correo Argentino', andreani: 'Andreani', local: 'La trae al local' }
export const COMO_LLEGO = { bien: 'Bien', usado: 'Usado o dañado', falla: 'Con falla' }
export const DECISION_USADO = { reenviar: 'Reenviar sin devolver', parte: 'Devolver una parte', todo: 'Devolver todo' }
export const DONDE = { local: 'Local', deposito: 'Depósito' }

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
 * @param {{ marca: string, lineas: Array<{ pagado: number, lista?: number|null, costo?: number|null, cantidad: number, sale?: boolean }>,
 *   envio?: number, envioCosto?: number, local?: boolean, cobro?: any, etiqueta?: number|null }} x
 */
export function opcionesDe({ marca, lineas, envio = 0, envioCosto = 0, local = false, cobro = null, etiqueta = null }) {
  const m = marca === 'bdi' ? 'bdi' : marca === 'stunned' ? 'stunned' : 'zattia'
  const pagado = r2(lineas.reduce((s, l) => s + Number(l.pagado) * l.cantidad, 0))
  const lista = r2(lineas.reduce((s, l) => s + (Number(l.lista) > 0 ? Number(l.lista) : Number(l.pagado)) * l.cantidad, 0))
  const costo = r2(lineas.reduce((s, l) => s + Number(l.costo ?? 0) * l.cantidad, 0))
  const sale = lineas.some((l) => l.sale)
  const etq = Number(etiqueta) > 0 ? Number(etiqueta) : ETIQUETA_REFERENCIA
  const gana = gananciaDe({ pagado, costo, envio, envioCosto, local, cobro })
  const pct = REGLA_DEVOLUCION[m].cupon, cupon = cien(lista * pct / 100), cuestaCupon = r2(cupon * REGLA_FALLA[m].costoLista)
  const v = vuelveDe({ costo, gana, etiqueta: etq, sale })
  const opciones = [
    { k: 'cupon', t: OPCIONES.cupon, recibe: `Cupón de $ ${cupon.toLocaleString('es-AR')}`, deja: r2(gana - cuestaCupon) },
    { k: 'vuelve', t: OPCIONES.vuelve, recibe: `$ ${Math.round(pagado).toLocaleString('es-AR')} · la etiqueta la paga el Local`, deja: r2(-etq), noVa: !v.vuelve },
    { k: 'queda', t: OPCIONES.queda, recibe: `$ ${Math.round(pagado).toLocaleString('es-AR')}`, deja: r2(-costo), noVa: v.vuelve },
  ].sort((a, b) => b.deja - a.deja)
  return {
    pagado, lista, costo, gana, sale, etiqueta: etq, etiquetaMedida: Number(etiqueta) > 0, sinCosto: lineas.some((l) => !(Number(l.costo) > 0)),
    cupon: { pct, monto: cupon, cuesta: cuestaCupon }, vuelve: v.vuelve, por: v.por,
    // Lo que se le ofrece, en orden: primero el cupón; si quiere la plata, la que corresponde según si vuelve.
    ofrece: ['cupon', v.vuelve ? 'vuelve' : 'queda'],
    opciones,
  }
}

/** Lo que se le devuelve, según cómo llegó (usado o dañado: lo elige quien recibe). */
export function montoADevolver(d) {
  if (d.respuesta !== 'plata') return 0
  const r = d.recibido
  if (!r || r.como === 'bien') return d.numeros.pagado
  if (r.como === 'usado') return r.decision === 'todo' ? d.numeros.pagado : r.decision === 'parte' ? Number(r.monto) || 0 : 0
  return 0
}

/** La forma de pago de la vuelta: la misma de la compra (tarjeta ⇒ Mercado Pago; transferencia ⇒ Pago Nube o transferencia). */
export const formaDeVuelta = (medio) => (/mercado|mp/i.test(String(medio)) ? 'Mercado Pago' : /nube/i.test(String(medio)) ? 'Pago Nube' : /transf/i.test(String(medio)) ? 'Transferencia' : String(medio || '—'))

/**
 * Los pasos de la tarjeta, según el camino. Cupón: Solicitud → Propuesta → Cupón. Vuelve: … → Etiqueta → A recibir → Recibida →
 * Pendiente de devolución → Devuelta. No vuelve: … → Pendiente de devolución → Devuelta.
 * `abre`: la ventana del paso que falta; `pide`: el permiso (el del Local `cambiar`, el que recibe `desarmar`, Administración `registrar-devolucion`).
 */
export function pasosDevolucion(d) {
  const e = d.estado, hecho = (k) => (d.eventos ?? []).some((x) => x.que === k)
  const p = [
    { k: 'solicitud', t: 'Solicitud', ok: true },
    { k: 'propuesta', t: 'Propuesta enviada', ok: hecho('propuesta'), abre: 'propuesta', pide: 'cambiar' },
    { k: 'respuesta', t: 'Respuesta', ok: hecho('respuesta'), abre: 'respuesta', pide: 'cambiar' },
  ]
  if (d.respuesta === 'cupon') return [...p, { k: 'cupon', t: 'Cupón emitido', ok: e === 'cupon' }]
  if (d.respuesta === 'plata' && d.numeros?.vuelve) {
    p.push({ k: 'etiqueta', t: d.via === 'local' ? 'La trae al local' : 'Etiqueta', ok: hecho('etiqueta'), abre: 'etiqueta', pide: 'cambiar' })
    p.push({ k: 'recibir', t: 'Recibir', ok: hecho('recibida'), abre: 'recibir', pide: 'desarmar' })
  }
  if (e === 'revisar') return [...p, { k: 'admin', t: 'Administración', ok: false, abre: 'revisar', pide: 'revisar-falla' }]
  if (e === 'reenviar') return [...p, { k: 'reenviar', t: 'Reenviar', ok: false }]
  if (d.respuesta === 'plata' || !d.respuesta) {
    p.push({ k: 'pendiente', t: 'Pendiente de devolución', ok: e === 'devuelta' || e === 'pendiente', abre: null })
    p.push({ k: 'devuelta', t: 'Devuelta', ok: e === 'devuelta', abre: e === 'pendiente' ? 'devolver' : null, pide: 'registrar-devolucion' })
  }
  return p
}

/** El botón del paso que falta, o null. */
export function botonDevolucion(d) {
  if (['devuelta', 'cupon', 'cancelada'].includes(d.estado)) return null
  const p = pasosDevolucion(d).find((x) => !x.ok && x.abre)
  if (!p) return null
  const t = { propuesta: 'Enviar propuesta', respuesta: 'Cargar respuesta', etiqueta: 'Cargar etiqueta', recibir: 'Recibir', revisar: 'Revisar devolución', devolver: 'Registrar devolución' }[p.abre]
  return { abre: p.abre, t, pide: p.pide }
}

/**
 * El mensaje para la clienta (⛔ se manda solo: se copia).
 * @param {string} que
 * @param {{ nombre?: string|null, marca: string, cupon?: number|null, monto?: number|null, via?: string|null, codigo?: string|null }} x
 */
export function mensajeDevolucion(que, { nombre, marca, cupon = null, monto = null, via = null, codigo = null }) {
  const hola = `Hola${nombre ? ` ${String(nombre).split(' ')[0]}` : ''}!`
  const cosa = marca === 'bdi' ? 'la funda' : 'el producto'
  const $ = (n) => `$ ${Math.round(Number(n) || 0).toLocaleString('es-AR')}`
  if (que === 'propuesta') return `${hola} Recibimos tu pedido de devolución. Te proponemos algo mejor: quedate con ${cosa} y te damos un cupón de ${$(cupon)} para usar en la tienda (un uso, un año). Si preferís la devolución de la plata, avisanos y seguimos por ahí.`
  if (que === 'vuelve') return `${hola} Te generamos la etiqueta de ${VIAS[via] ?? 'Correo Argentino'}${codigo ? ` (${codigo})` : ''}: despachalo en la sucursal, no tiene costo para vos. Cuando llegue y lo revisemos, te devolvemos ${$(monto)}.`
  if (que === 'local') return `${hola} Podés acercarlo al local cuando quieras. Cuando lo revisemos, te devolvemos ${$(monto)}.`
  if (que === 'queda') return `${hola} No hace falta que nos lo mandes: quedate con ${cosa}. Te devolvemos ${$(monto)} con la misma forma de pago.`
  if (que === 'devuelta') return `${hola} Ya te devolvimos ${$(monto)} con la misma forma de pago. Puede tardar unos días en verse.`
  return ''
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
