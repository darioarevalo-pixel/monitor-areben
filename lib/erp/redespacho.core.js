// EL REDESPACHO (Bruno 21-dic-2026, punto 1010 del doc de Darío «Reenvíos y pérdidas»): volver a mandar lo que ya se le había mandado a una
// clienta. Entrada PROPIA en la ficha de la venta (⛔ dentro de «Cambiar producto»: «la gente para cargar un redespacho no se si entraria en
// cambiar producto»). Reglas puras: las usan la ficha, las ventanas y la maqueta.
//   · Aparta la unidad desde que se guarda (Reservado). En Zattia sale SIEMPRE del Local («esta armado para bdi ese redespacho»).
//   · «Con retorno o sin retorno, si es con retorno, se carga el numero» (Bruno 21-dic). Lo que vuelve se RECIBE (Local o Depósito, para vender
//     o con falla); lo que ⛔ vuelve es gasto de post-venta al costo, ⛔ «fallado».
//   · Suma el RECLAMO para recuperar la plata: se inicia SIEMPRE al guardar y lo sigue ADMINISTRACIÓN (Bruno 21-dic: el Local ⛔ lo carga):
//     a quién, su código, el monto (propuesto: lo que pagó la clienta) y el estado.
//   · 🔴 MAQUETA (21-dic): sin tabla ni API todavía. La ficha lo muestra sólo con `conRedespacho`, que en producción está apagado.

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
      if (e.que === 'recibido') return { cuando: e.en, titulo: `Recibido · ${d.estado === 'falla' ? 'Con falla' : 'Para vender'}`, detalle: junta(d.deposito, nombres, e.usuario), icono: 'deposito', tono: 'success' }
      if (e.que === 'no_volvio') return { cuando: e.en, titulo: 'No volvió', detalle: junta('Gasto de post-venta al costo', e.usuario), icono: 'reloj', tono: 'warning' }
      if (e.que === 'reclamo') return { cuando: e.en, titulo: `Reclamo · ${ESTADOS_RECLAMO[d.estado] ?? d.estado}`, detalle: junta(d.a ?? 'Administración', d.codigo, d.monto != null ? plata(d.monto) : null, e.usuario), icono: 'pesos', tono: d.estado === 'recuperado' ? 'success' : d.estado === 'perdido' ? 'danger' : 'warning' }
      if (e.que === 'cancelado') return { cuando: e.en, titulo: 'Redespacho cancelado', detalle: junta('Reservado → Disponible', e.usuario), icono: 'sacar', tono: 'neutral' }
      return null
    }).filter(Boolean)
  })
}
