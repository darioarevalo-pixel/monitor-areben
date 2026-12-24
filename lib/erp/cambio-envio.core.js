/**
 * EL CAMBIO CON ENVÍO (Bruno 14/17-dic-2026, Tablero 2557; maqueta v13 aprobada https://claude.ai/artifact/7BLuLgd9Lkh7cNizx6yrnC).
 * La clienta ya tiene el producto y se le manda otro. Puro y JS plano: lo usan la ventana, la ficha, la lista y el servidor
 * (`api/_erp-cambio-envio.js`), que vuelve a controlar todo antes de guardar.
 *
 * Está publicado POR PARTES (8). Hoy: la precarga (2), la plata (3), la etiqueta con el cierre (4) y Zattia con lo que vuelve (5). 🔓 ABIERTO AL EQUIPO desde
 * el 18-dic (Bruno: «si que esperen»). La salida a Logística se prende por marca (`MARCAS_EN_LOGISTICA`, del motor): en las demás los cambios ESPERAN en «Enviar a preparar».
 * La cuenta de la plata es del motor (`motor/venta/cambio-envio.core.mjs`, la misma que escribe).
 */
import { cambiosEnLogistica, esperaVuelta, frenoEnviar, frenoEtiqueta, frenoRecibir, GIFT, MARCAS_RETIRO, plataDelCambio, SALDO } from '../../motor/venta/cambio-envio.core.mjs'
import { origenDelPago, USUARIO_SOLO } from './diferencia.core.js'
import { recibidoTexto, sigueEnRecibir } from './recibir.core.js'

export const DIAS_CAMBIO = 30
/** Sin fecha de entrega por ningún lado, los 30 días se cuentan desde que salió + esto de viaje (Bruno 17-dic: «dale si con 10»). */
export const DIAS_VIAJE = 10
const DIA_MS = 86_400_000

/** ¿Está abierto al equipo? Sí, con el OK de Bruno (18-dic): lo ve quien puede cambiar y Administración recibe la tarea de cada devolución. */
export const CAMBIO_ENVIO_ABIERTO = true
/** Quién lo ve: todos (cerrado, sólo Bruno). Quién lo HACE lo dice el permiso «cambiar». El MISMO chequeo en la pantalla y en el servidor. */
export const veCambioEnvio = (perfil) => CAMBIO_ENVIO_ABIERTO || !!perfil?.admin && String(perfil.name ?? '').trim().toUpperCase() === 'BRUNO AREVALO'

/** Las BASES que lo tienen: Stunned vive en la de Zattia, con su tienda (Bruno 18-dic: «tiene que entrar stunned también»). */
export const MARCAS_CAMBIO_ENVIO = ['bdi', 'zattia']
/** «Falla» es la parte 6: hasta entonces ⛔ se ofrece. */
export const MOTIVOS_CAMBIO_ENVIO = ['Variante', 'No le gustó', 'Otro']
export const TRANSPORTES = ['Andreani', 'Correo Argentino']
export const CAMINOS = { inversa: 'Logística inversa', primero: 'Vuelve primero', novuelve: 'No vuelve' }
/** El retorno que viene marcado: en BDI, «No vuelve» (Bruno 18-dic: las tres se pueden elegir); en Zattia y Stunned se elige. */
export const caminoInicial = (marca) => (marca === 'bdi' ? 'novuelve' : null)

/**
 * ¿Retiró en el LOCAL? (su pedido ⛔ tiene dirección). La sucursal del correo también es `pickup` en Tienda Nube: se reconoce por el
 * nombre. Sin el nombre se toma como retiro en el local: pedir la dirección de más ⛔ rompe nada, ⛔ pedirla sí.
 */
export const retiroEnElLocal = ({ envioTipo, envio }) => envioTipo === 'pickup' && !/correo|andreani|punto de retiro|sucursal/i.test(String(envio ?? ''))

const dia = (x) => { const t = Date.parse(String(x ?? '')); return Number.isFinite(t) ? t : null }
/** @param {{ entregada?: string|null, salio?: string|null }} f @returns {{ vence: string|null, pasado: boolean, freno: string|null }} */
export function plazoDeCambio({ entregada, salio }, ahora = Date.now()) {
  const base = dia(entregada) ?? (dia(salio) == null ? null : dia(salio) + DIAS_VIAJE * DIA_MS)
  if (base == null) return { vence: null, pasado: false, freno: 'Sin fecha de entrega.' }
  // Por días de calendario en la Argentina (UTC−3): el día 30 entero todavía vale.
  const diaDe = (t) => Math.floor((t - 3 * 3_600_000) / DIA_MS)
  const pasado = diaDe(ahora) - diaDe(base) > DIAS_CAMBIO
  return { vence: new Date(base + DIAS_CAMBIO * DIA_MS).toISOString(), pasado, freno: pasado ? 'Pasaron más de 30 días.' : null }
}

/**
 * El cambio de la CAJA (Bruno 24-dic: «un bloqueo de que pasó 30 días y además, si lo activás, que lo pida con pin»): ¿la venta ya pasó el
 * plazo? Los mismos 30 días de calendario, desde el día de la VENTA. Sin fecha ⛔ se frena. Lo miran la pantalla y el servidor.
 * @param {any} fecha
 */
export function ventaFueraDePlazo(fecha, ahora = Date.now()) {
  if (fecha == null || fecha === '') return false
  // Un día sin hora es ese día en la Argentina (a las 00:00 UTC todavía sería el anterior).
  const t = fecha instanceof Date ? fecha.toISOString() : /^\d{4}-\d{2}-\d{2}$/.test(String(fecha)) ? `${fecha}T12:00:00Z` : String(fecha)
  return dia(t) != null && plazoDeCambio({ entregada: t }, ahora).pasado
}

/** RETIRA EN EL LOCAL (Bruno 22-dic): viene del depósito por Reposición y espera en el local estos días, desde que llegó. */
export const RETIRA = 'Retira en el local'
export const DIAS_RETIRO = 7
export const esRetiro = (c) => c.camino === 'retira'
/** 🔓 Abierto al equipo (Bruno 23-dic); `false` = lo pide sólo Bruno. El MISMO chequeo en la pantalla y en el servidor. Reposición y la Caja lo ven igual: sólo hay si alguien lo pidió. */
export const RETIRO_ABIERTO = true
export const veRetiro = (perfil) => RETIRO_ABIERTO || !!perfil?.admin && String(perfil.name ?? '').trim().toUpperCase() === 'BRUNO AREVALO'
/** Las marcas que lo ofrecen: viene por la Reposición de Zattia, que lleva los CB (Stunned también). BDI ⛔. */
export const ofreceRetiro = (marca) => MARCAS_RETIRO.includes(marca)
export const nombreCamino = (camino) => (camino === 'retira' ? RETIRA : CAMINOS[camino])
const diaMes = (t) => new Date(t - 3 * 3_600_000).toISOString().slice(5, 10).split('-').reverse().join('/')
export const venceRetiro = (c) => (c.en_local_en ? diaMes(Date.parse(c.en_local_en) + DIAS_RETIRO * DIA_MS) : null)

/** Pasó el plazo y nadie lo retiró: AVISA; la solicitud la cancela una persona (Bruno 22-dic: «que avise y la cancele una persona … inicialmente»). */
export const retiroVencido = (c, ahora = Date.now()) => esRetiro(c) && c.estado === 'en_curso' && !!c.en_local_en && ahora > Date.parse(c.en_local_en) + DIAS_RETIRO * DIA_MS

const r2 = (n) => Math.round(Number(n) * 100) / 100
/** Lo que sale y lo que entra, a precio de LISTA (Bruno 17-dic). El envío va aparte: ⛔ se netean (Bruno 14-dic). */
export function cuentaCambioEnvio(renglones) {
  const sale = r2(renglones.reduce((s, r) => s + r.sale, 0)), entra = r2(renglones.reduce((s, r) => s + r.entra, 0))
  return { sale, entra, diferencia: r2(entra - sale) }
}

/** El monto que se escribe en «Envío»: «6.500» ⇒ 6500; vacío ⇒ null. */
export const montoEscrito = (t) => Number(String(t ?? '').replace(/\D/g, '')) || null

/** La plata del cambio: viene calculada del motor; lo que llega sin ella (la lista, un servidor viejo) se calcula acá con la misma cuenta. */
export const plataDe = (c) => c.plata ?? plataDelCambio({ estado: 'en_curso', ...c })

/**
 * Los pasos de la ficha (la maqueta): qué está hecho y qué falta. `abre`: la ventana del paso (null = ⛔ se toca). Lo hecho se edita hasta
 * «Enviar a preparar»: el envío (pagado, sólo sube), la forma (hasta cobrar) y la etiqueta. «Preparado» y «En camino» los dice Logística.
 * @returns {Array<{ k: string, t: string, ok: boolean, monto?: number|null, abre: string|null, traba?: string }>}
 */
export function pasosCambioEnvio(c) {
  if (esRetiro(c)) {
    const retirado = c.estado === 'cerrado', llego = retirado || !!c.en_local_en
    return [{ k: 'reservado', t: 'Reservado', ok: true, abre: null }, { k: 'enlocal', t: llego ? 'En el local' : 'A llevar al local', ok: llego, abre: null }, { k: 'retirado', t: retirado ? 'Retirado' : retiroVencido(c) ? `No lo retiró · venció ${venceRetiro(c)}` : llego ? `A retirar · hasta ${venceRetiro(c)}` : 'A retirar', ok: retirado, abre: null }]
  }
  const p = plataDe(c), enviado = !!c.enviado_en, cerrado = c.estado === 'cerrado', salio = cerrado || !!c.salio_en, conEnvio = c.envio != null, mp = p.diferencia?.forma === 'Mercado Pago'
  // En una falla el envío es nuestro: sin diferencia por cobrar, el cobro ya está.
  const trOk = salio || (conEnvio && !p.falta_forma && (p.pagado.envio > 0 || !!p.falla) && !(p.transferencia.monto > 0))
  // ⛔ Se cobra sin saber cuánto: primero el envío y después la forma de pago.
  const cobra = !conEnvio ? 'envio' : p.falta_forma ? 'forma' : null
  const pasos = [{ k: 'envio', t: conEnvio ? 'Envío' : 'Envío pendiente', ok: conEnvio, monto: c.envio, abre: 'envio' }]
  if (p.diferencia) pasos.push({ k: 'forma', t: p.diferencia.forma ?? 'Forma de pago pendiente', ok: !!p.diferencia.forma, abre: !p.diferencia.forma || p.forma_editable ? 'forma' : null })
  pasos.push({ k: 'cobro', t: trOk ? 'Cobro' : p.pagado.envio > 0 ? 'A cobrar · saldo' : 'A cobrar', ok: trOk, abre: trOk ? null : cobra ?? 'cobro' })
  if (mp) { const ok = !(p.mercado_pago > 0); pasos.push({ k: 'cobromp', t: ok ? 'Cobro · Mercado Pago' : 'A cobrar · Mercado Pago', ok, abre: ok ? null : cobra ?? 'cobromp' }) }
  const listo = !!c.preparado_en || salio, traba = trabaDeEnviar({ ...c, plata: p }), abreEtiqueta = frenoEtiqueta({ ...c, plata: p }) ? null : 'etiqueta'
  const primero = c.camino === 'primero'
  // «Vuelve primero»: dos etiquetas, y el nuevo sale recién con el viejo recibido. La inversa lo recibe al final: hasta ahí sigue en curso.
  const recibido = { k: 'recibido', t: c.no_volvio_en ? 'No volvió' : c.recibido_en ? 'Recibido' : 'A recibir', ok: !!c.recibido_en || !!c.no_volvio_en, abre: frenoRecibir({ ...c, plata: p }) ? null : 'recibir' }
  if (primero) pasos.push({ k: 'vuelta', t: c.seguimiento_vuelta ? 'Etiqueta de vuelta' : 'Etiqueta de vuelta pendiente', ok: !!c.seguimiento_vuelta, abre: c.recibido_en ? null : abreEtiqueta }, recibido)
  const etiqueta = primero ? 'Etiqueta de ida' : 'Etiqueta'
  pasos.push(
    { k: 'etiqueta', t: c.seguimiento ? etiqueta : `${etiqueta} pendiente`, ok: !!c.seguimiento, abre: abreEtiqueta },
    { k: 'orden', t: enviado ? 'Enviado a preparar' : 'A enviar a preparar', ok: enviado, abre: traba ? null : 'enviar', ...(!enviado && traba ? { traba } : {}) },
    { k: 'preparado', t: listo ? 'Preparado' : 'A preparar', ok: listo, abre: null }, { k: 'salio', t: salio ? 'En camino' : 'Lista', ok: salio, abre: null })
  if (c.camino === 'inversa') pasos.push(recibido)
  // Ya salió: está todo hecho.
  if (cerrado) return pasos.filter((x) => x.k !== 'forma' || p.diferencia.forma).map((x) => ({ ...x, ok: true, abre: null }))
  return enviado ? pasos.map((x) => ({ ...x, abre: x.k === 'recibido' ? x.abre : null })) : pasos
}
/** Por qué ⛔ se puede enviar a preparar, o null. La salida a Logística se prende por marca (el motor contesta lo mismo). */
const trabaDeEnviar = (c) => frenoEnviar(c) ?? (cambiosEnLogistica(c.marca) ? null : 'Todavía no disponible.')
const pesosDe = (n) => `$ ${Math.round(n).toLocaleString('es-AR')}`

/** «No volvió»: sólo la inversa que ya salió, y sólo Administración (`registrar-devolucion`). */
export const puedeNoVolver = (c) => c.camino === 'inversa' && !!c.salio_en && esperaVuelta(c)
/** Por qué ⛔ se cancela, o null (Bruno 18-dic: el candado con el viejo ya recibido). */
export const frenoCancelarCambio = (c) => (c.recibido_en || c.recepciones?.length ? 'El producto ya volvió.' : null)
/** Un producto agregado se saca mientras ⛔ se haya cobrado (el motor vuelve a mirar). */
export const seSaca = (c, l) => !!l.agregado && !c.enviado_en && c.estado === 'en_curso' && (!(plataDe(c).pagado.diferencia > 0 || plataDe(c).cubierto > 0) || plataDe(c).por_cubrir >= l.precio * l.cantidad - 0.5)

/** El primero que falta (null = ya salió). */
export const pasoActual = (c) => pasosCambioEnvio(c).find((p) => !p.ok) ?? null
/** Lo que le queda a favor y todavía ⛔ se devolvió ni quedó de saldo: sigue a la vista aunque el cambio ya haya salido. */
export const favorPendiente = (c) => c.estado !== 'cancelado' && ['a_decidir', 'pendiente_devolucion'].includes(plataDe(c).favor?.estado)
/** En qué está, como clave de `ESTADO` (`ventas-lista.core.js`). */
export const estadoCambioEnvio = (c) => retiroVencido(c) ? 'cambio_vencido' : `cambio_${pasoActual(c)?.k ?? 'devolver'}`

/** El pago que espera: la transferencia que falta cobrar, o la que se cobró con comprobante y todavía ⛔ tiene su pago. */
export function esperaPagoCambio(c) {
  const p = plataDe(c)
  if (c.estado === 'en_curso' && c.envio != null && !p.falta_forma && p.transferencia.monto > 0) return { que: 'cobrar', monto: p.transferencia.monto }
  const sin = p.cobros.findLast((k) => k.que === 'cobro' && k.forma === 'Transferencia' && !k.mp_pago_id)
  return sin ? { que: 'comprobante', monto: sin.monto, cobro_id: sin.id, cobro_en: sin.en } : null
}

/**
 * El renglón de botones de la ficha: el paso que sigue, con lo que hay que cobrar. `traba`: con candado y por qué. Sin `abre`, lo hace
 * Logística: sólo se dice (`ubicacion`: con el nombre de dónde se prepara). null = ya salió.
 */
export function botonCambioEnvio(c) {
  if (esRetiro(c)) return { pill: retiroVencido(c) ? `No lo retiró · venció ${venceRetiro(c)}` : c.en_local_en ? `En el local · hasta ${venceRetiro(c)}` : 'A llevar al local' }
  const p = plataDe(c), paso = pasoActual(c), a = paso?.abre
  if (a === 'envio') return { abre: a, t: 'Envío', pide: 'cambiar' }
  if (a === 'forma') return { abre: a, t: 'Elegir forma de pago', pide: 'cambiar' }
  if (a === 'cobro') return { abre: a, t: 'Registrar cobro', pide: 'cobrar', pill: `A cobrar · ${pesosDe(p.transferencia.monto)}` }
  if (a === 'cobromp') return { abre: a, t: 'Registrar cobro', pide: 'cobrar', pill: `A cobrar · Mercado Pago · ${pesosDe(p.mercado_pago)}` }
  if (a === 'etiqueta') return { abre: a, t: 'Etiqueta', pide: 'cambiar' }
  if (a === 'recibir') return { abre: a, t: 'Recibir', pide: 'desarmar' }
  if (paso?.k === 'orden') return { abre: 'enviar', t: 'Enviar a preparar', pide: 'cambiar', traba: paso.traba ?? null, pill: '', ubicacion: true }
  if (paso?.k === 'preparado' || paso?.k === 'salio') return { pill: paso.t, ubicacion: true }
  return null
}

/** Los hechos del historial de la venta: cambiado, reservado, la plata y, si se canceló, quién y cuándo. */
export function hechosDeCambioEnvio(cambios, { plata, deposito, cuando = (x) => x }) {
  const junta = (...x) => x.filter(Boolean).join(' · ')
  const dato = (e) => (e.pago ? junta(origenDelPago(e.pago.origen), cuando(e.pago.cuando), `N° de operación ${e.mp_pago_id}`) : null)
  const quien = (e) => (e.usuario === USUARIO_SOLO ? 'se conectó solo' : e.usuario)
  return (cambios || []).flatMap((c) => {
    const nombres = (l) => l.map((x) => (x.cantidad > 1 ? `${x.nombre} × ${x.cantidad}` : x.nombre))
    // El envío con que se CARGÓ: si después se puso o se corrigió, su hecho lo dice.
    const eventos = c.eventos ?? [], primero = eventos.find((e) => e.que === 'envio'), envio = primero ? primero.detalle?.antes ?? null : c.envio
    const h = [
      { cuando: c.creado_en, titulo: `Producto ${esRetiro(c) ? 'solicitado' : 'cambiado'} · ${c.motivo} · ${nombreCamino(c.camino)}`, detalle: esRetiro(c) ? junta(`CB-${c.numero}`, c.usuario) : [c.transporte, envio != null ? `envío ${plata(envio)}` : 'envío —', c.usuario].filter(Boolean).join(' · '), icono: 'cambios', tono: 'brand', ...(esRetiro(c) ? {} : { sale: nombres(c.sale), entra: nombres(c.entra) }) },
      { cuando: c.creado_en, titulo: `Reservado · ${deposito(esRetiro(c) ? 'deposito' : c.deposito)}`, detalle: nombres(c.entra).join(' · '), icono: 'envios', tono: 'warning' },
    ]
    for (const e of eventos) {
      const d = e.detalle ?? {}
      const hecho = (titulo, detalle, icono, tono) => h.push({ cuando: e.en, titulo, detalle, icono, tono })
      if (e.que === 'en_local') hecho('En el local', junta(nombres(c.entra).join(' · '), `hasta ${venceRetiro(c)}`, e.usuario), 'envios', 'brand')
      else if (e.que === 'retirado') h.push({ cuando: e.en, titulo: 'Producto cambiado', detalle: junta(d.venta && `Cambio #${d.venta}`, e.usuario), icono: 'cambios', tono: 'success', sale: nombres(c.sale), entra: nombres(d.entra ?? c.entra) })
      else if (e.que === 'envio') hecho(`Envío · ${d.antes == null || d.antes === d.despues ? '' : `${plata(d.antes)} → `}${plata(d.despues)}`, junta(c.transporte, 'Transferencia', d.precarga && `Precarga ${d.precarga}`, d.precarga_vuelta && `Precarga de vuelta ${d.precarga_vuelta}`, e.usuario), 'envios', 'info')
      else if (e.que === 'forma') hecho(`Forma de pago · ${d.antes ? `${d.antes} → ` : ''}${d.despues}`, junta(`Diferencia ${plata(d.monto)}`, e.usuario), 'efectivo', 'warning')
      else if (e.que === 'cobro' && (d.forma === SALDO || d.forma === GIFT)) hecho(`${d.forma} · ${plata(e.monto)}`, junta(d.gift, 'diferencia', e.usuario), 'pesos', 'success')
      else if (e.que === 'cobro') hecho(`Cobro recibido · ${plata(e.monto)}`, junta(d.forma, e.monto_envio > 0 && e.monto_diferencia > 0 ? `envío ${plata(e.monto_envio)} + diferencia ${plata(e.monto_diferencia)}` : e.monto_envio > 0 ? 'envío' : 'diferencia',
        e.encargada ? `Comprobante verificado · Encargada ${e.encargada}` : null, e.nota, dato(e), quien(e)), 'efectivo', 'success')
      else if (e.que === 'pago_conectado') hecho(`Pago conectado · ${plata(e.monto)}`, junta(dato(e), quien(e)), 'efectivo', 'success')
      else if (e.que === 'descarte') hecho('No es este pago', junta(e.pago ? plata(e.pago.monto) : null, dato(e), e.usuario), 'sacar', 'neutral')
      else if (e.que === 'pide_plata') hecho(`Pendiente de devolución · ${plata(e.monto)}`, junta('La devuelve y la registra Administración', e.usuario), 'reloj', 'warning')
      else if (e.que === 'devolucion') hecho(`${c.estado === 'cancelado' ? 'Plata devuelta' : 'Diferencia devuelta'} · ${plata(e.monto)}`, junta(e.nota, e.usuario), 'efectivo', 'neutral')
      else if (e.que === 'etiqueta') {
        const a = d.antes ?? {}, b = d.despues ?? {}, pasa = (x, y) => (y == null ? null : x && x !== y ? `${x} → ${y}` : y)
        hecho(`Etiqueta · ${(a.seguimiento || a.seguimiento_vuelta) && a.transporte !== b.transporte ? `${a.transporte} → ` : ''}${b.transporte}`,
          junta(b.seguimiento_vuelta && `De vuelta ${pasa(a.seguimiento_vuelta, b.seguimiento_vuelta)}`, b.seguimiento && `${c.camino === 'primero' ? 'De ida ' : ''}${pasa(a.seguimiento, b.seguimiento)}`, b.archivo_nuevo && 'PDF', e.usuario), 'envios', 'brand')
      }
      else if (e.que === 'agregado' || e.que === 'sacado') hecho(e.que === 'agregado' ? 'Producto agregado' : 'Producto sacado', junta(nombres(d.productos ?? []).join(' · '), plata((d.productos ?? []).reduce((s, x) => s + x.precio * x.cantidad, 0)), e.usuario), 'cambios', e.que === 'agregado' ? 'brand' : 'neutral')
      else if (e.que === 'salio') h.push({ cuando: d.en ?? e.en, titulo: 'En camino', detalle: junta(c.transporte, c.seguimiento, d.venta && `Venta #${d.venta}`, e.usuario), icono: 'envios', tono: 'neutral' })
      else if (e.que === 'recibido') {
        hecho(`Recibido · ${deposito(d.deposito)}`, junta(recibidoTexto(d.productos) ?? nombres(c.sale).join(' · '), new Set((d.productos ?? []).map((p) => p.estado)).size > 1 ? null : d.estado === 'falla' ? 'Con falla' : 'Para vender', sigueEnRecibir(d.quedan), e.usuario), 'envios', 'brand')
        if (d.ajuste) hecho(`Ajuste de stock · Con falla · ${deposito(d.deposito)}`, d.productos ? recibidoTexto(d.productos.filter((p) => p.estado === 'falla')) : nombres(c.sale).join(' · '), 'pesos', 'warning')
        if (d.cierra) hecho('Cambio cerrado', '', 'cambios', 'success')
      }
      else if (e.que === 'no_volvio') {
        // ⛔ el monto: es el costo.
        hecho('No volvió', junta(nombres(c.sale).join(' · '), 'Gasto de post-venta · al costo', e.usuario), 'pesos', 'warning')
        hecho('Cambio cerrado', '', 'cambios', 'success')
      }
      else if (e.que === 'desestimado') hecho(`Diferencia desestimada · ${plata(e.monto_lista)}`, junta(`Encargada ${e.encargada}`, e.usuario), 'sacar', 'neutral')
      else if (e.que === 'enviado') hecho(`Enviado a preparar · ${deposito(d.deposito ?? c.deposito)}`, junta(nombres(c.entra).join(' · '), c.seguimiento, e.usuario), 'envios', 'brand')
      else if (e.que === 'preparado') h.push({ cuando: d.en ?? e.en, titulo: `Preparado · ${deposito(c.deposito)}`, detalle: junta(nombres(c.entra).join(' · '), e.usuario), icono: 'envios', tono: 'brand' })
      else if (e.que === 'cerrado') {
        const en = d.en ?? e.en
        h.push({ cuando: en, titulo: 'En camino', detalle: junta(c.transporte, c.seguimiento, e.usuario), icono: 'envios', tono: 'neutral' })
        // ⛔ el monto: es el costo, y el historial lo ve todo el equipo.
        if (d.gasto_ajuste) h.push({ cuando: en, titulo: 'Gasto de post-venta · al costo', detalle: junta('Cambio', 'no vuelve', 'se queda el producto'), icono: 'pesos', tono: 'warning' })
        h.push({ cuando: en, titulo: 'Cambio cerrado', detalle: d.venta ? `Venta #${d.venta}` : '', icono: 'cambios', tono: 'success' })
      }
      else if (e.que === 'saldo') hecho(`Saldo a favor · ${plata(e.monto_lista)}`, junta('Para otra compra', e.usuario), 'pesos', 'neutral')
    }
    if (c.estado === 'cancelado') h.push({ cuando: c.cancelado_en, titulo: esRetiro(c) ? 'Solicitud cancelada' : 'Cambio cancelado', icono: 'cambios', tono: 'neutral', detalle: junta(c.cancelado_por, `Disponible · ${deposito(esRetiro(c) && !c.en_local_en ? 'deposito' : c.deposito)}`,
      c.plata?.pagado?.total > 0 ? `Pendiente de devolución ${plata(c.plata.pagado.total)}` : null, eventos.some((e) => e.que === 'saldo') ? 'Saldo a favor descontado' : null, c.plata?.cubierto > 0 ? `Saldo y gift card devueltos ${plata(c.plata.cubierto)}` : null) })
    return h
  })
}
