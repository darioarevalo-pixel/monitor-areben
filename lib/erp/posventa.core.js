/**
 * POSVENTA en Areben Gestión (Bruno 21-dic-2026; maqueta https://claude.ai/artifact/RhE5QPUjgGuvmYgu7tTMyc): lo puro que comparten el
 * servidor (`api/_erp-posventa.js`) y la pantalla (`components/erp/posventa/PosventaErp.tsx`). Las reglas de la incidencia viven en el
 * motor (`motor/posventa/incidencia.core.mjs`).
 *
 * 🔑 El Correo se lee por la consulta pública (`wsFacade.php`), la misma de Seguimiento de envíos, pero con DOS formas (medido 21-dic):
 *   - la pieza nacional (HC-585030905-AR): `action=ondnc` ⇒ trae la historia SIEMPRE;
 *   - el código largo de Tienda Nube / Envío Nube: `action=ecommerce` ⇒ sólo si Envío Nube dejó vinculado el HC (en #7632, ⛔).
 */
import { codigoCorreo, demorada } from '../../motor/posventa/incidencia.core.mjs'
import { leerHistoriaCorreo, leerPiezaCorreo, situacionDe } from '../seguimiento-envios/core.core.js'
import { retiroVencido, venceRetiro } from './cambio-envio.core.js'
import { MOTIVOS_REDESPACHO } from './redespacho.core.js'
import { pendientesDe } from './recibir.core.js'
import { botonFalla } from './falla-envio.core.js'
import { DEVOLUCIONES, devolucionDe, montoADevolver, PENDIENTE_DEVOLUCION, pideDevolucion, RESPUESTAS } from '../../motor/venta/falla-envio.core.mjs'

/** Lo que se le manda al Correo para un código, o null si el código ⛔ es del Correo. */
export function cuerpoCorreo(codigo) {
  const k = codigoCorreo(codigo)
  if (!k) return null
  return k.clase === 'hc' ? `action=ondnc&producto=HC&id=${k.id}&pais=AR` : `action=ecommerce&id=${encodeURIComponent(k.id)}`
}

/** Cada cuánto se vuelve a preguntar al Correo por una incidencia abierta. */
export const HORAS_LECTURA = 2

/**
 * La respuesta del Correo, leída: `{ pieza, situacion, entregado, volvio, historia: [{ fecha ISO, planta, historia, estado }] }`, la más nueva
 * primero. Sin filas: null (el Correo ⛔ lo encuentra, o cambió la página).
 */
export function lecturaDelCorreo(html, ahora = Date.now()) {
  const filas = leerHistoriaCorreo(html)
  if (!filas.length) return null
  const s = situacionDe(filas, ahora)
  return {
    pieza: leerPiezaCorreo(html),
    situacion: s.situacion,
    entregado: s.situacion === 'entregado' || s.situacion === 'volvio',
    volvio: s.volvio,
    historia: filas.map((f) => ({ fecha: new Date(f.instante).toISOString(), planta: f.planta, historia: f.historia, estado: f.estado })),
  }
}

/** ¿Hay que volver a preguntarle al Correo por esta incidencia? */
export function pideLectura(inc, ahora = Date.now()) {
  if (inc?.estado !== 'abierta' || inc.transporte !== 'correo' || !cuerpoCorreo(inc.codigo)) return false
  if (!inc.correo_leido_en) return true
  return ahora - new Date(inc.correo_leido_en).getTime() >= HORAS_LECTURA * 3_600_000
}

/**
 * El estado del paquete en pantalla (Bruno 21-dic, palabras A de la lámina 8; falta verificarlas con Darío): En camino · En sucursal ·
 * Entregado · Vuelve al remitente · Demorado. `clave` decide el color. ⛔ Del Correo: «Falta el código» (Correo sin código), «Sin datos».
 */
export function estadoDe(inc, ahora = Date.now()) {
  // Lo CERRADO (pestaña «Cerradas», Bruno 21-dic): dice cómo terminó.
  if (inc.estado === 'cerrada') return { clave: 'cerrada', texto: inc.etapa || 'Cerrada' }
  // La plata elegida en una falla, todavía sin devolver (Bruno 21-dic: «pendiente devolucion de dinero»).
  if (inc.envio === 'revisar' && inc.etapa === PENDIENTE_DEVOLUCION) return { clave: 'devolver', texto: PENDIENTE_DEVOLUCION }
  // La falla ya revisada dice en qué paso está (Bruno 30-dic: «acepté y sigue apareciendo para revisar»).
  if (inc.envio === 'revisar' && inc.origen === 'falla_envio' && PASOS_FALLA.includes(inc.etapa)) return { clave: 'en-curso', texto: inc.etapa }
  if (inc.envio === 'revisar') return { clave: 'revisar', texto: 'Para revisar' }
  if (!inc.transporte) return { clave: 'sin-datos', texto: 'Sin consulta' }
  if (inc.transporte === 'correo' && !inc.codigo) return { clave: 'falta', texto: 'Falta el código' }
  if (inc.transporte !== 'correo') return { clave: 'sin-consulta', texto: null }
  const c = inc.correo
  if (!c) return { clave: 'sin-datos', texto: 'Sin datos' }
  if (demorada(inc, ahora)) return { clave: 'demorado', texto: 'Demorado' }
  if (c.entregado) return { clave: 'entregado', texto: 'Entregado' }
  if (c.situacion === 'retiro') return { clave: 'sucursal', texto: 'En sucursal' }
  if (c.volvio) return { clave: 'vuelve', texto: 'Vuelve al remitente' }
  return { clave: 'camino', texto: 'En camino' }
}

/** Las pestañas (palabras A de las láminas 2 a 6). «Demorados» es la roja. */
export const PESTANIAS = [
  { key: 'todas', label: 'Todas' },
  { key: 'recibir', label: 'A recibir' },
  { key: 'despachado', label: 'Despachados' },
  { key: 'proveedor', label: 'Pedidos a proveedores' },
  { key: 'revisar', label: 'Para revisar' },
  { key: 'demorados', label: 'Demorados' },
  // Lo que ya terminó (Bruno 21-dic: «si estan cerradas tambien esta bueno el historial, que va a servir para el futuro panel de estadisticas»).
  // Viene en su propia lista (`datosPosventaCerradas`); «Todas» sigue siendo sólo lo abierto.
  { key: 'cerradas', label: 'Cerradas' },
]
/** Cuántos días para atrás trae «Cerradas». */
export const DIAS_CERRADAS = 120
export const enPestania = (inc, p, ahora = Date.now()) => (p === 'cerradas' ? inc.estado === 'cerrada' : inc.estado !== 'cerrada' && (p === 'todas' || (p === 'demorados' ? demorada(inc, ahora) : inc.envio === p)))

/** Las incidencias juntas por pedido (las de proveedor, por proveedor), el grupo más viejo primero. */
export function porPedido(incs) {
  const grupos = new Map()
  for (const i of incs) {
    const k = i.envio === 'proveedor' ? `p:${i.marca}:${(i.proveedor || '').toLowerCase()}` : i.pedido ? `v:${i.marca}:${i.pedido}` : `i:${i.id}`
    if (!grupos.has(k)) grupos.set(k, { clave: k, pedido: i.envio === 'proveedor' ? null : i.pedido, cliente: i.cliente, proveedor: i.proveedor, marca: i.marca, incidencias: [] })
    grupos.get(k).incidencias.push(i)
  }
  return [...grupos.values()]
}

/** Los nombres de pantalla (palabras A de la lámina 7). */
export const TIPO_TEXTO = { redespacho: 'Redespacho', retorno: 'Retorno', cambio: 'Cambio', devolucion: 'Devolución', falla: 'Falla', pedido_cancelado: 'Pedido cancelado', pedido_proveedor: 'Pedido a proveedor', no_encontrado: 'Producto no encontrado', otro: 'Otro' }
export const TRANSPORTE_TEXTO = { correo: 'Correo Argentino', andreani: 'Andreani', cadete: 'Cadete', otro: 'Otro' }
export const RESPONSABLE_TEXTO = { administracion: 'Administración', deposito: 'Depósito', local: 'Local', bruno: 'Bruno' }
export const CIERRE_TEXTO = { recibido: 'Recibir', entregado: 'Entregado', no_volvio: 'No volvió', cerrada: 'Cerrar incidencia' }

// ── PARTE 2 (Bruno 21-dic): lo que YA existe en otras pantallas, junto en el panel. ⛔ Se decide ni se cierra acá: cada fila abre su pantalla
// de origen (`abrir`). Lo único que el panel le suma es la lectura del Correo cuando la fila trae código.

/** De dónde viene cada fila que ⛔ se cargó en el panel. */
export const ORIGENES = ['reclamo', 'cambio_envio', 'falla_envio', 'a_recibir', 'reclamo_tercero', 'devolucion', 'cambio_producto']

/** El transporte, con las palabras del panel. Reclamos dice `via_retorno` (correo · andreani · cadete · presencial); cambio con envío, el nombre. */
export function transporteDe(t) {
  const s = String(t ?? '').toLowerCase()
  if (!s) return null
  if (s.includes('correo')) return 'correo'
  if (s.includes('andreani')) return 'andreani'
  if (s.includes('cadete')) return 'cadete'
  return 'otro'
}

/** El número del reclamo como lo muestra Reclamos (`lib/reclamos/tipos.ts`, `numeroReclamo`): `CB-0051` desde el 13-nov (el panel decía `R-`). */
export const numeroReclamo = (id) => `CB-${String(id).padStart(4, '0')}`

// Los nombres de Reclamos (`lib/reclamos/tipos.ts`, ESTADO_LABEL): la misma palabra en las dos pantallas.
const ETAPA_RECLAMO = { borrador: 'Sin escribirle', esperando_cliente: 'Esperando al cliente', en_revision: 'Para revisar', resuelto: 'Resuelto, en curso', en_transito: 'En camino de vuelta', recibido: 'Recibido' }
const base = (o) => ({ estado: 'abierta', responsable: null, correo: null, correo_leido_en: null, ultimo_movimiento_en: null, sin_codigo: false, proveedor: null, nota: null, usuario: null, ...o })
const productos = (xs, nombre) => { const n = (xs ?? []).map(nombre).filter(Boolean); return n.length ? n.join(' · ') : null }

/**
 * Un reclamo abierto (Supabase `devoluciones`) ⇒ una fila. Vuelve un paquete (en tránsito, o resuelto con el retorno pedido) ⇒ «A recibir» con
 * `seguimiento_vuelta`; sale lo nuevo sin entregar ⇒ «Despachados» con `seguimiento_ida`; el resto espera una decisión ⇒ «Para revisar».
 */
export function filaDeReclamo(r, marca) {
  const via = r.via_retorno && r.via_retorno !== 'presencial' ? r.via_retorno : null
  const vuelve = r.estado === 'en_transito' || (r.estado === 'resuelto' && via && r.retorno_decidido !== false)
  const sale = !vuelve && r.estado === 'resuelto' && r.seguimiento_ida && r.envio_nuevo_estado === 'pendiente'
  const envio = vuelve ? 'recibir' : sale ? 'despachado' : 'revisar'
  const tipo = r.motivo === 'falla' ? 'falla' : ['otro_producto', 'otra_unidad'].includes(r.compensacion) ? 'cambio' : 'devolucion'
  const codigo = envio === 'recibir' ? r.seguimiento_vuelta || null : envio === 'despachado' ? r.seguimiento_ida || null : null
  return base({
    id: `reclamo:${marca}:${r.id}`, origen: 'reclamo', ref: numeroReclamo(r.id), etapa: ETAPA_RECLAMO[r.estado] ?? r.estado, marca, envio, tipo,
    transporte: envio === 'revisar' ? null : transporteDe(via ?? (envio === 'despachado' ? 'correo' : null)), codigo,
    pedido: r.orden_tn ? String(r.orden_tn).replace(/^#/, '') : null, cliente: r.cliente || null, producto: productos(r.items, (i) => i.producto),
    motivo: null, creado_en: r.created_at, abrir: { a: 'reclamos', id: r.id },
  })
}

/** Un cambio con envío en curso (`cambio_envio`) ⇒ hasta DOS filas: lo que vuelve (si vuelve y no llegó) y lo que sale. */
export function filasDeCambio(c) {
  // El REDESPACHO (Bruno 21-dic) se guarda como un cambio con envío: acá se nombra como lo que es.
  const red = c.motivo === 'Redespacho'
  // `sale` = lo que la clienta tenía (vuelve a nosotros); `entra` = lo que se le manda (sql/106).
  const vuelve = pendientesDe(c.sale, c.recepciones)
  const comun = { origen: 'cambio_envio', ref: `${red ? 'Redespacho' : 'Cambio'}${c.numero ? ` ${c.numero}` : ''}`, marca: c.marca, tipo: red ? 'redespacho' : 'cambio', pedido: c.pedido ?? null, cliente: c.cliente ?? null,
    motivo: red ? MOTIVOS_REDESPACHO[c.redespacho_motivo] ?? null : c.motivo ?? null, creado_en: c.creado_en, transporte: transporteDe(c.transporte), abrir: { a: 'venta', id: c.venta_id, numero: c.venta_numero, cuando: c.venta_cuando } }
  // El que se retira en el local (Bruno 22-dic) ⛔ viaja: entra acá recién cuando venció, para que una persona lo cancele.
  if (c.camino === 'retira') return retiroVencido({ estado: 'en_curso', ...c }) ? [base({ ...comun, id: `cambio_envio:${c.id}:retira`, ref: `CB-${c.numero}`, transporte: null, envio: 'revisar', etapa: `No lo retiró · venció ${venceRetiro(c)}`, codigo: null, producto: productos(c.entra, (l) => l.nombre) })] : []
  const out = []
  if (c.camino !== 'novuelve' && !c.recibido_en && !c.no_volvio_en) {
    out.push(base({ ...comun, id: `cambio_envio:${c.id}:vuelve`, envio: 'recibir', etapa: c.vuelta_desde ? 'Vuelve' : 'Por volver', codigo: c.seguimiento_vuelta || null, producto: productos(vuelve, (l) => l.nombre),
      // Se recibe cuando ya se espera: la inversa, con el nuevo en camino; «Vuelve primero», desde la etiqueta (`frenoRecibir` del motor).
      ...((c.camino === 'primero' ? c.seguimiento_vuelta : c.salio_en) ? { recibir: { origen: 'cambio', id: c.id } } : {}) }))
  }
  out.push(base({ ...comun, id: `cambio_envio:${c.id}:sale`, envio: 'despachado', etapa: c.salio_en ? 'Salió' : c.preparado_en ? 'Preparado' : 'Por salir', codigo: c.seguimiento || null, producto: productos(c.entra, (l) => l.nombre) }))
  return out
}

const ESTADO_RECLAMO_TERCERO = { pendiente: 'Pendiente', presentado: 'Presentado' }
const pesos = (n) => `$ ${Math.round(Number(n) || 0).toLocaleString('es-AR')}`
/**
 * Un RECLAMO A TERCEROS abierto (`reclamo_tercero`, sql/124; hoy los del redespacho) ⇒ «Para revisar», de Administración (Bruno 21-dic: «ahi se
 * gestionan reclamos, se inician reclamos a terceros»). Se completa en la ficha de la venta, con «Reclamo».
 */
export function filaDeReclamoTercero(r) {
  return base({
    id: `reclamo_tercero:${r.id}`, origen: 'reclamo_tercero', ref: r.a ? `Reclamo a ${r.a}` : 'Reclamo', etapa: ESTADO_RECLAMO_TERCERO[r.estado] ?? r.estado, marca: r.marca,
    envio: 'revisar', tipo: 'redespacho', transporte: null, codigo: null, responsable: 'administracion', pedido: r.pedido ?? null, cliente: r.cliente ?? null, producto: null,
    motivo: [pesos(r.monto), r.codigo].filter(Boolean).join(' · '), creado_en: r.creado_en, usuario: r.usuario ?? null,
    abrir: { a: 'venta', id: r.venta_id, numero: r.venta_numero ?? r.venta, cuando: r.venta_cuando },
  })
}

/** Los pasos de una falla aceptada, con las palabras de la ficha (`pasosFalla`). */
const PASOS_FALLA = ['Aceptada', 'Propuesta enviada', 'No contesta']
/** En qué paso está una falla abierta y desde cuándo. @returns {[string, any]} */
const pasoDeFalla = (f) => f.estado !== 'aceptada' ? ['A revisar', f.creado_en]
  : f.respuesta === 'no_contesta' ? ['No contesta', f.actualizado_en]
  : f.ofrecida_en ? ['Propuesta enviada', f.ofrecida_en] : ['Aceptada', f.revisado_en]
/**
 * Una falla con envío a revisar o aceptada (`falla_envio`) ⇒ «Para revisar». También la RESUELTA con plata sin devolver (Bruno 21-dic: «si
 * faltan devolucion tienen que aparecer ahi, pq faltan trabajar en esas ordenes») ⇒ «Pendiente de devolución de dinero», con el monto.
 */
export function filaDeFalla(f) {
  const debe = pideDevolucion(f), monto = debe ? montoADevolver(f) : null
  const [paso, desde] = pasoDeFalla(f)
  return base({
    id: `falla_envio:${f.id}`, origen: 'falla_envio', ref: f.venta_numero ? `Venta ${f.venta_numero}` : 'Venta', etapa: debe ? PENDIENTE_DEVOLUCION : paso, desde: (debe ? null : desde) ?? f.creado_en, boton: botonFalla(f)?.t ?? null, marca: f.marca, envio: 'revisar', tipo: 'falla',
    transporte: null, codigo: null, pedido: f.pedido ?? null, cliente: f.cliente ?? null, producto: productos(f.lineas, (l) => l.nombre), motivo: debe ? [RESPUESTAS[f.respuesta], monto != null && pesos(monto)].filter(Boolean).join(' · ') : f.nota ?? null,
    responsable: debe ? 'administracion' : null, monto, creado_en: f.creado_en, usuario: f.usuario ?? null, abrir: { a: 'venta', id: f.venta_id, numero: f.venta_numero, cuando: f.venta_cuando },
  })
}

/**
 * La plata a devolver de un «Cambiar producto» (`venta_diferencia_vigente` a favor de la clienta; Bruno 30-dic, venta 33867: «no lo veo en
 * posventa … si queda pendiente la devolucion») ⇒ «Para revisar», con el monto. Sale sola con «Registrar devolución» o el saldo a favor.
 * Es de Administración cuando ya se eligió devolver la plata; antes, de quien lo resuelva.
 */
export function filaDeDiferencia(d) {
  return base({
    id: `cambio_producto:${d.venta_id}`, origen: 'cambio_producto', ref: `Venta ${d.venta_numero}`, etapa: PENDIENTE_DEVOLUCION, marca: d.marca, envio: 'revisar', tipo: 'cambio',
    transporte: null, codigo: null, pedido: d.pedido ?? null, cliente: d.cliente ?? null, producto: productos(d.sale, (l) => l), motivo: [d.motivo, pesos(d.monto)].filter(Boolean).join(' · '), monto: Number(d.monto),
    responsable: d.pide_plata_en ? 'administracion' : null, creado_en: d.cambio_en, usuario: d.usuario ?? null, abrir: { a: 'venta', id: d.venta_id, numero: d.venta_numero, cuando: d.venta_cuando },
  })
}

/** «Producto no encontrado» (Bruno 29-dic, `lib/erp/no-encontrado.core.js`): el pedido con productos que la preparación ⛔ encontró ⇒ «Para revisar», del Local. */
export function filaDeNoEncontrado(x) {
  return base({
    id: `no_encontrado:${x.id}`, origen: 'no_encontrado', ref: `Venta ${x.venta_numero}`, etapa: x.avisada_en ? 'Cliente avisado' : 'Sin avisar', marca: x.marca, envio: 'revisar', tipo: 'no_encontrado',
    transporte: null, codigo: null, pedido: String(x.pedido), cliente: x.cliente ?? null, producto: x.productos.filter((p) => p.estado === 'falta').map((p) => p.nombre).join(' · '), motivo: 'No encontrado en la preparación',
    responsable: 'local', creado_en: x.creada_en, usuario: 'Reposición', abrir: { a: 'venta', id: x.venta_id, numero: x.venta_numero, cuando: x.venta_cuando },
  })
}

// ── CERRADAS (Bruno 21-dic): el historial, una fila por caso, que dice CÓMO terminó (`etapa`) y cuándo (`cerrado_en`). ⛔ Se toca: se abre allá.
const cerrada = (o) => base({ ...o, estado: 'cerrada', envio: o.envio ?? 'revisar' })
const respuestaDe = (f) => [...(f.eventos ?? [])].reverse().find((e) => e.que === 'respuesta')?.detalle ?? null
/** Cómo terminó una falla. */
export function cierreDeFalla(f) {
  if (f.estado === 'rechazada') return 'Falla rechazada'
  if (f.estado === 'cancelada') return 'Falla cancelada'
  const dev = devolucionDe(f)
  if (dev) return [DEVOLUCIONES[dev.detalle?.tipo] ?? DEVOLUCIONES.completa, dev.detalle?.monto != null && pesos(dev.detalle.monto)].filter(Boolean).join(' · ')
  const d = respuestaDe(f)
  if (f.respuesta === 'cupon') return ['Cupón emitido', d?.monto != null && pesos(d.monto), d?.codigo].filter(Boolean).join(' · ')
  return RESPUESTAS[f.respuesta] ?? 'Resuelta'
}
export function filaDeFallaCerrada(f) {
  return cerrada({
    id: `falla_envio:${f.id}`, origen: 'falla_envio', ref: f.venta_numero ? `Venta ${f.venta_numero}` : 'Venta', etapa: cierreDeFalla(f), marca: f.marca, tipo: 'falla',
    transporte: null, codigo: null, pedido: f.pedido ?? null, cliente: f.cliente ?? null, producto: productos(f.lineas, (l) => l.nombre), motivo: f.nota ?? null,
    creado_en: f.creado_en, cerrado_en: f.actualizado_en, usuario: f.usuario ?? null, abrir: { a: 'venta', id: f.venta_id, numero: f.venta_numero, cuando: f.venta_cuando },
  })
}
/** La plata de un «Cambiar producto», ya devuelta o dejada a favor (Bruno 30-dic: «si se cierra … no pasa a cerradas entonces?»). Una por cierre: la venta puede volver a cambiar. */
export function filaDeDiferenciaCerrada(d) {
  return cerrada({
    id: `cambio_producto:${d.id}`, origen: 'cambio_producto', ref: `Venta ${d.venta_numero}`, marca: d.marca, tipo: 'cambio',
    etapa: d.que === 'saldo' ? `Saldo a favor · ${pesos(d.monto_lista ?? d.monto)}` : `${DEVOLUCIONES.completa} · ${pesos(d.monto)}`,
    transporte: null, codigo: null, pedido: d.pedido ?? null, cliente: d.cliente ?? null, producto: productos(d.sale, (l) => l), motivo: d.motivo ?? null,
    creado_en: d.cambio_en, cerrado_en: d.cerrado_en, usuario: d.usuario ?? null, abrir: { a: 'venta', id: d.venta_id, numero: d.venta_numero, cuando: d.venta_cuando },
  })
}
/** Una devolución de una compra ya recibida, cerrada (devuelta, cupón, reenviada o cancelada). */
export function filaDeDevolucionCerrada(d) {
  const etapa = { devuelta: d.devuelto?.tipo === 'parcial' ? DEVOLUCIONES.parcial : DEVOLUCIONES.completa, cupon: 'Cupón emitido', reenviada: 'Reenviado sin devolver', cancelada: 'Devolución cancelada' }[d.estado] ?? 'Cerrada'
  return cerrada({
    id: `devolucion:${d.id}`, origen: 'devolucion', ref: d.venta_numero ? `Venta ${d.venta_numero}` : 'Venta', etapa, marca: d.marca, tipo: 'devolucion',
    transporte: null, codigo: null, pedido: d.pedido ?? null, cliente: d.cliente ?? null, producto: productos(d.lineas, (l) => l.nombre), motivo: [d.no_recibida && 'No la recibió', d.nota].filter(Boolean).join(' · ') || null,
    creado_en: d.creado_en, cerrado_en: d.actualizado_en, usuario: d.usuario ?? null, abrir: { a: 'venta', id: d.venta_id, numero: d.venta_numero, cuando: d.venta_cuando },
  })
}
/** Cómo terminó una incidencia del panel (`cierre`, sql/123). */
export const CIERRE_PASADO = { recibido: 'Recibida', entregado: 'Entregada', no_volvio: 'No volvió', cerrada: 'Cerrada' }
export const filaDeIncidenciaCerrada = (i) => cerrada({ ...i, etapa: CIERRE_PASADO[i.cierre] ?? 'Cerrada', cerrado_en: i.cerrado_en })
/** Un reclamo cerrado o anulado (Supabase `devoluciones`). */
export function filaDeReclamoCerrado(r, marca) {
  const f = filaDeReclamo(r, marca)
  return cerrada({ ...f, envio: f.envio, transporte: null, codigo: null, etapa: r.estado === 'anulado' ? 'Anulado' : 'Cerrado', cerrado_en: r.updated_at ?? null })
}
/** Un cambio con envío cerrado (`cambio_envio`): una sola fila. */
export function filaDeCambioCerrado(c) {
  const [f] = filasDeCambio({ ...c, camino: 'novuelve' })
  return cerrada({ ...f, id: `cambio_envio:${c.id}`, envio: 'despachado', transporte: null, codigo: null, etapa: c.motivo === 'Redespacho' ? 'Redespacho cerrado' : 'Cambio cerrado', cerrado_en: c.actualizado_en })
}

/** Una venta anulada que espera el producto (Stock › Pedidos cancelados › A recibir) ⇒ «A recibir». Sin código: la venta ⛔ lo guarda. */
export function filaDeARecibir(v) {
  const n = (v.lineas ?? []).reduce((s, l) => s + (l.cantidad || 0), 0)
  return base({
    id: `a_recibir:${v.id}`, origen: 'a_recibir', ref: `Venta ${v.numero}`, etapa: 'A recibir', marca: v.marca, envio: 'recibir', tipo: 'pedido_cancelado', transporte: null, codigo: null,
    pedido: v.pedido ? String(v.pedido) : null, cliente: v.cliente ?? null, producto: n ? `${n} ${n === 1 ? 'producto' : 'productos'}` : null, motivo: v.motivo ?? null,
    creado_en: v.anulada_en, abrir: { a: 'a-recibir' },
  })
}

/** La lectura del Correo puesta en una fila de otra pantalla (⛔ se guarda: se lee de nuevo cada HORAS_LECTURA). */
export const conLectura = (fila, lectura, leida_en) => (lectura ? { ...fila, correo: lectura, correo_leido_en: leida_en, ultimo_movimiento_en: lectura.historia?.[0]?.fecha ?? null } : fila)
