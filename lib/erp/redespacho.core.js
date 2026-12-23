// EL REDESPACHO (Bruno 21-dic-2026, punto 1010 del doc de Darío «Reenvíos y pérdidas»): volver a mandar lo que ya se le había mandado a una
// clienta. Entrada PROPIA en la ficha de la venta (⛔ dentro de «Cambiar producto»: «la gente para cargar un redespacho no se si entraria en
// cambiar producto»). Reglas puras: las usan la ficha, las ventanas y la maqueta.
//   · Aparta la unidad desde que se guarda (Reservado). En Zattia sale SIEMPRE del Local («esta armado para bdi ese redespacho»).
//   · «Con retorno o sin retorno, si es con retorno, se carga el numero» (Bruno 21-dic). Lo que vuelve se RECIBE (Local o Depósito, para vender
//     o con falla); lo que ⛔ vuelve es gasto de post-venta al costo, ⛔ «fallado».
//   · Suma el RECLAMO para recuperar la plata: se inicia SIEMPRE al guardar y lo sigue ADMINISTRACIÓN (Bruno 21-dic: el Local ⛔ lo carga):
//     a quién, su código, el monto (propuesto: lo que pagó la clienta) y el estado.
//   · Se GUARDA como un cambio con envío del mismo producto (motor, motivo «Redespacho»); su reclamo, en `reclamo_tercero` (sql/124).
//     `aRedespacho` lo traduce a lo que dibuja la tarjeta. Sólo si el pedido salió y ⛔ se entregó (Bruno 21-dic).
//   · 🔒 Mientras se termina, lo ve sólo Bruno (`veRedespacho`); abrirlo al equipo = `REDESPACHO_ABIERTO = true`.

/** 🔒 ¿Lo ve el equipo? Hasta entonces, sólo Bruno (como el cambio con envío y la falla mientras se hacían). */
import { recibidoTexto, sigueEnRecibir } from './recibir.core.js'
export const REDESPACHO_ABIERTO = false
export const veRedespacho = (perfil) => REDESPACHO_ABIERTO || (!!perfil?.admin && String(perfil.name ?? '').trim().toUpperCase() === 'BRUNO AREVALO')
export const MOTIVO_REDESPACHO = 'Redespacho'
/** ¿Este cambio con envío es un redespacho? */
export const esRedespacho = (c) => c?.motivo === MOTIVO_REDESPACHO && !!c?.detalle?.redespacho?.motivo

// ⛔ Falla (Bruno 21-dic: «en el caso de redespacho por falla, ya tiene que estar apagado esa opcion pq la cubre la falla»): va por «Registrar falla».
export const MOTIVOS_REDESPACHO = { no_retiro: 'No lo retiró', perdido: 'Se perdió en el camino' }
export const RETORNOS_REDESPACHO = { vuelve: 'Con retorno', no_vuelve: 'Sin retorno' }
export const TRANSPORTES_REDESPACHO = ['Correo Argentino', 'Andreani']
export const RECLAMO_A = ['Envío Nube', 'Correo Argentino', 'Andreani']
export const ESTADOS_RECLAMO = { pendiente: 'Pendiente', presentado: 'Presentado', recuperado: 'Recuperado', perdido: 'Perdido' }
/** De dónde sale: Zattia y Stunned, el Local; BDI, el depósito minorista (como el cambio con envío). */
export const SALE_DE = { bdi: 'deposito_minorista', zattia: 'local', stunned: 'local' }
/** A los cuántos días sin volver se avisa (el mismo plazo del cambio con envío, Bruno 18-dic). */
export const DIAS_VUELTA_REDESPACHO = 20

/** «Se perdió» arranca sin retorno; lo demás, con retorno. Se puede cambiar. */
export const retornoInicial = (motivo) => (motivo === 'perdido' ? 'no_vuelve' : motivo ? 'vuelve' : null)

/** Lo que vuelve: ¿ya se resolvió (recibido o no volvió)? */
export const vueltaResuelta = (r) => r.retorno !== 'vuelve' || !!r.recibido_en || !!r.no_volvio_en

/** Días esperando lo que vuelve, desde que salió el redespacho (o desde que se cargó). */
export function diasEsperando(r, ahora = Date.now()) {
  if (vueltaResuelta(r)) return 0
  const desde = Date.parse(r.salio_en ?? r.creado_en)
  return Number.isFinite(desde) ? Math.floor((ahora - desde) / 86_400_000) : 0
}
export const demorado = (r, ahora) => diasEsperando(r, ahora) > DIAS_VUELTA_REDESPACHO

/** Los pasos de la tarjeta, en orden. `abre` = la ventana que lo hace; `pide` = el permiso. Preparado y En camino los marca Logística. */
export function pasosRedespacho(r) {
  if (r.estado === 'cancelado') return []
  const pasos = [
    { k: 'reservado', t: 'Reservado', ok: true, abre: null },
    { k: 'etiqueta', t: 'Etiqueta', ok: !!r.seguimiento, abre: r.enviado_en ? null : 'etiqueta', pide: 'cambiar' },
    { k: 'preparar', t: 'Enviar a preparar', ok: !!r.enviado_en, abre: r.enviado_en ? null : 'preparar', pide: 'cambiar', traba: r.seguimiento ? undefined : 'Falta la etiqueta.' },
    { k: 'preparado', t: 'Preparado', ok: !!r.preparado_en, abre: null },
    { k: 'salio', t: 'En camino', ok: !!r.salio_en, abre: null },
  ]
  if (r.retorno === 'vuelve') pasos.push({ k: 'vuelta', t: r.no_volvio_en ? 'No volvió' : 'Recibido', ok: !!(r.recibido_en || r.no_volvio_en), abre: r.recibido_en || r.no_volvio_en ? null : 'recibir', pide: 'desarmar' })
  return pasos
}

/** El título de la tarjeta. */
export function tituloRedespacho(r) {
  if (r.estado === 'cancelado') return 'Redespacho cancelado'
  if (r.estado === 'cerrado') return 'Redespacho cerrado'
  return `Redespacho · ${MOTIVOS_REDESPACHO[r.motivo] ?? r.motivo}`
}

/** Se cierra cuando salió y lo que vuelve ya se resolvió. El reclamo sigue aparte. */
export const cierraRedespacho = (r) => !!r.salio_en && vueltaResuelta(r)

/** Se cancela mientras ⛔ se mandó a preparar (después, ya lo tiene Logística). */
export const frenoCancelarRedespacho = (r) => (r.enviado_en ? 'Ya se mandó a preparar.' : null)

const pesos = (n) => `$ ${Math.round(Number(n) || 0).toLocaleString('es-AR')}`
/** El historial de la ficha. */
export function hechosDeRedespacho(lista, { plata = pesos } = {}) {
  const junta = (...x) => x.filter(Boolean).join(' · ')
  return (lista || []).flatMap((r) => {
    const nombres = r.lineas.map((l) => (l.cantidad > 1 ? `${l.nombre} × ${l.cantidad}` : l.nombre)).join(' · ')
    return (r.eventos || []).map((e) => {
      const d = e.detalle ?? {}
      if (e.que === 'creado') return { cuando: e.en, titulo: `Redespacho · ${MOTIVOS_REDESPACHO[r.motivo] ?? r.motivo}`, detalle: junta(nombres, RETORNOS_REDESPACHO[r.retorno], e.usuario), icono: 'envios', tono: 'brand' }
      if (e.que === 'etiqueta') return { cuando: e.en, titulo: 'Etiqueta del redespacho', detalle: junta(d.transporte, d.seguimiento, e.usuario), icono: 'envios', tono: 'neutral' }
      if (e.que === 'preparar') return { cuando: e.en, titulo: 'Redespacho · Enviado a preparar', detalle: junta(nombres, e.usuario), icono: 'envios', tono: 'brand' }
      if (e.que === 'preparado') return { cuando: e.en, titulo: 'Redespacho · Preparado', detalle: 'Logística', icono: 'envios', tono: 'neutral' }
      if (e.que === 'salio') return { cuando: e.en, titulo: 'Redespacho · En camino', detalle: junta(r.seguimiento, r.retorno === 'no_vuelve' ? 'Gasto de post-venta al costo' : null), icono: 'envios', tono: 'success' }
      if (e.que === 'recibido') return { cuando: e.en, titulo: `Recibido · ${d.estado === 'falla' ? 'Con falla' : 'Para vender'}`, detalle: junta(d.deposito, recibidoTexto(d.productos) ?? nombres, sigueEnRecibir(d.quedan), e.usuario), icono: 'deposito', tono: 'success' }
      if (e.que === 'no_volvio') return { cuando: e.en, titulo: 'No volvió', detalle: junta('Gasto de post-venta al costo', e.usuario), icono: 'reloj', tono: 'warning' }
      if (e.que === 'reclamo') return { cuando: e.en, titulo: `Reclamo · ${ESTADOS_RECLAMO[d.estado] ?? d.estado}`, detalle: junta(d.a ?? 'Administración', d.codigo, d.monto != null ? plata(d.monto) : null, e.usuario), icono: 'pesos', tono: d.estado === 'recuperado' ? 'success' : d.estado === 'perdido' ? 'danger' : 'warning' }
      if (e.que === 'cancelado') return { cuando: e.en, titulo: 'Redespacho cancelado', detalle: junta('Reservado → Disponible', e.usuario), icono: 'sacar', tono: 'neutral' }
      return null
    }).filter(Boolean)
  })
}

// Lo que el motor anota en `cambio_envio_pago` y cómo lo llama el historial del redespacho.
// «En camino» ⛔ es un evento: es la columna `salio_en` (la marca Logística al despachar).
const QUE = { etiqueta: 'etiqueta', enviado: 'preparar', preparado: 'preparado', recibido: 'recibido', no_volvio: 'no_volvio' }

/** El cambio con envío (como lo lee la ficha, con su `reclamo`) ⇒ el redespacho que dibujan la tarjeta y el historial. */
export function aRedespacho(c) {
  const d = c.detalle ?? {}
  const eventos = [{ que: 'creado', detalle: null, usuario: c.usuario, en: c.creado_en }]
  for (const e of c.eventos ?? []) {
    const que = QUE[e.que]
    if (!que) continue
    const det = e.que === 'etiqueta' ? { transporte: e.detalle?.despues?.transporte ?? c.transporte, seguimiento: e.detalle?.despues?.seguimiento ?? c.seguimiento }
      : e.que === 'recibido' ? { deposito: e.detalle?.deposito ?? c.recibido_deposito, estado: e.detalle?.estado ?? c.recibido_estado, productos: e.detalle?.productos, quedan: e.detalle?.quedan } : e.detalle ?? null
    eventos.push({ que, detalle: det, usuario: e.usuario, en: e.en })
  }
  if (c.salio_en) eventos.push({ que: 'salio', detalle: null, usuario: 'Logística', en: c.salio_en })
  if (c.reclamo) eventos.push({ que: 'reclamo', detalle: { a: c.reclamo.a, codigo: c.reclamo.codigo, monto: c.reclamo.monto, estado: c.reclamo.estado }, usuario: c.reclamo.usuario, en: c.reclamo.actualizado_en ?? c.reclamo.creado_en })
  if (c.estado === 'cancelado') eventos.push({ que: 'cancelado', detalle: null, usuario: c.cancelado_por, en: c.cancelado_en })
  return {
    id: c.id, marca: c.marca, venta_id: c.venta_id, estado: c.estado,
    motivo: d.redespacho?.motivo, retorno: c.camino === 'novuelve' ? 'no_vuelve' : 'vuelve',
    deposito: c.deposito, transporte: c.transporte, envio: c.envio ?? null, seguimiento: c.seguimiento ?? null, precarga: c.precarga ?? null,
    transporte_vuelta: c.camino === 'novuelve' ? null : d.transporte_vuelta ?? null, seguimiento_vuelta: c.seguimiento_vuelta ?? null,
    enviado_en: c.enviado_en ?? null, preparado_en: c.preparado_en ?? null, salio_en: c.salio_en ?? null,
    recibido_en: c.recibido_en ?? null, recibido_deposito: c.recibido_deposito ?? null, recibido_estado: c.recibido_estado ?? null, no_volvio_en: c.no_volvio_en ?? null,
    reclamo: c.reclamo ? { id: c.reclamo.id, a: c.reclamo.a, codigo: c.reclamo.codigo, monto: c.reclamo.monto, estado: c.reclamo.estado } : null,
    usuario: c.usuario, creado_en: c.creado_en,
    lineas: (c.sale ?? []).map((l) => ({ n: l.n, linea_id: l.linea_id, nombre: l.nombre, cantidad: l.cantidad })),
    eventos: eventos.sort((a, b) => Date.parse(a.en) - Date.parse(b.en)),
  }
}
