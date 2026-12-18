/**
 * COBRAR O DEVOLVER LA DIFERENCIA DE «CAMBIAR PRODUCTO» — lo que decide el monitor (Bruno 14/16-dic-2026, Tablero 2556, maqueta v11). Puro.
 * La CUENTA (cuánto falta, la bonificación, el %) es del motor: `motor/venta/diferencia.core.mjs`. Acá: qué pago de Mercado Pago le toca a
 * cada venta, cómo se nombra en la lista y en el historial.
 *
 * 🔑 Los pagos (Bruno 14/15-dic):
 *   · el del MISMO monto que entra hasta 15 minutos DESPUÉS del cambio, si es uno solo, se conecta solo;
 *   · más tarde ⇒ «Pago posible»: lo conecta una persona;
 *   · el que entró ANTES del cambio ⇒ «Pago posible · Antes del cambio», ⛔ nunca solo;
 *   · el que ya tomó otra venta, de CUALQUIER marca, ⛔ se ofrece.
 */
export const VENTANA_SOLO_MS = 15 * 60_000
/** Un «Comprobante verificado» busca su pago hasta una hora después de cobrarlo, como la Caja (`AVISO_SIN_PAGO_MS`). */
export const VENTANA_COMPROBANTE_MS = 60 * 60_000

const centavos = (n) => Math.round(Number(n) * 100)
/** El mismo monto: la diferencia es exacta (⛔ la tolerancia de la Caja: $1.134 contra $1.200 es otro pago). El motor redondea a $1. */
export const mismoMonto = (a, b) => Math.abs(centavos(a) - centavos(b)) < 100

const ORIGEN_PAGO = { mp: 'Mercado Pago', banco: 'Otro banco', tarjeta: 'Tarjeta', otro: 'Otro' }
/** De dónde vino el pago, con las palabras de «Validar transferencia». */
export const origenDelPago = (o) => ORIGEN_PAGO[o] ?? o ?? 'Otro'

/**
 * Los pagos para «Registrar cobro»: los del mismo monto primero, después los más nuevos; cada uno dice si lo tomó otra venta.
 * @param {{ pagos: Array<{ id: string, monto: number, cuando: string, origen: string }>, tomados: Map<string, string|null>, monto: number, cambioEn: string, descartados?: string[], cuantos?: number }} x
 */
export function pagosParaElegir({ pagos, tomados, monto, cambioEn, descartados = [], cuantos = 30 }) {
  const t0 = Date.parse(cambioEn)
  if (!Number.isFinite(t0)) throw new Error('Pagos de la diferencia: falta la hora del cambio')
  const no = new Set(descartados.map(String))
  return (pagos || [])
    .map((p) => ({
      id: String(p.id), monto: Number(p.monto), cuando: p.cuando, origen: origenDelPago(p.origen), antes: Date.parse(p.cuando) < t0,
      mismo: mismoMonto(p.monto, monto), tomado: tomados.has(String(p.id)), tomadoPor: tomados.get(String(p.id)) ?? null, descartado: no.has(String(p.id)),
    }))
    .sort((a, b) => Number(b.mismo) - Number(a.mismo) || Date.parse(b.cuando) - Date.parse(a.cuando))
    .slice(0, cuantos)
}

/** Los «Pago posible» de la ficha: del monto, sin tomar y sin «No es este». */
export const posiblesDe = (lista) => lista.filter((p) => p.mismo && !p.tomado && !p.descartado)

/**
 * Qué pagos se conectan SOLOS (el cron, cada 5 minutos). Con cualquier duda ⛔: dos pagos iguales, o dos ventas que podrían tomar el mismo.
 * @param {{ pendientes: Array<{ venta_id: string, que: 'cobrar'|'comprobante', monto: number, cambio_en: string, cobro_en?: string, venta_pago_id?: string|null, descartados?: string[] }>,
 *   pagos: Array<{ id: string, monto: number, cuando: string }>, tomados: { has: (id: string) => boolean }, esperando?: number[] }} x
 *   `esperando`: los montos de las ventas de la Caja que esperan su transferencia (compiten por el pago).
 */
export function conectarSolos({ pendientes, pagos, tomados, esperando = [] }) {
  const pares = []
  for (const d of pendientes || []) {
    const t0 = Date.parse(d.cambio_en)
    const hasta = d.que === 'comprobante' ? Date.parse(d.cobro_en) + VENTANA_COMPROBANTE_MS : t0 + VENTANA_SOLO_MS
    if (!Number.isFinite(t0) || !Number.isFinite(hasta)) throw new Error('Conectar la diferencia: falta la hora')
    const no = new Set((d.descartados || []).map(String))
    const suyos = (pagos || []).filter((p) => {
      const t = Date.parse(p.cuando)
      return mismoMonto(p.monto, d.monto) && t >= t0 && t <= hasta && !tomados.has(String(p.id)) && !no.has(String(p.id))
    })
    if (suyos.length) pares.push({ d, suyos })
  }
  return pares
    .filter(({ d, suyos }) => suyos.length === 1
      && !pares.some((o) => o.d !== d && o.suyos.some((p) => String(p.id) === String(suyos[0].id)))
      && !esperando.some((m) => mismoMonto(m, d.monto)))
    .map(({ d, suyos }) => ({ ...d, pago: suyos[0] }))
}

/** Los días argentinos a leer en Mercado Pago: el de antes del cambio, el del cambio, y los últimos hasta hoy (con tope). */
export function diasDeLaDiferencia(cambioEn, ahora, diaDe, tope = 8) {
  const DIA = 86_400_000, dias = []
  for (let t = Date.parse(cambioEn) - DIA; t <= ahora + DIA; t += DIA) {
    const d = diaDe(t)
    if (!dias.includes(d)) dias.push(d)
    if (d === diaDe(ahora)) break
  }
  return dias.length <= tope ? dias : [...dias.slice(0, 2), ...dias.slice(-(tope - 2))]
}

/** El cobro de la fila por la diferencia: clave de `COBRO`, o null si está cerrada. */
export function cobroPorDiferencia(d) {
  if (!d) return null
  if (d.pendiente > 0.01) return 'saldo'
  if (d.pendiente < -0.01) return d.pide_plata_en ? 'a_devolver' : 'a_favor'
  return null
}

/** El estado que se MUESTRA: un pedido listo con la diferencia sin cobrar espera el cobro (la clave de la fila ⛔ cambia). */
export function estadoConDiferencia(estadoKey, pendiente) {
  if (!(pendiente > 0.01)) return estadoKey
  return estadoKey === 'listo_envio' ? 'espera_cobro' : estadoKey === 'listo_retira' ? 'cobra_al_retirar' : estadoKey
}

/**
 * Los hechos de la diferencia en el historial: los pasos (`venta_diferencia`) y las correcciones de tipo `diferencia`.
 * @param {{ eventos?: any[], correcciones?: any[], plata: (n: number) => string, cuando: (iso: string) => string }} x
 * @returns {Array<{ cuando: string, titulo: string, detalle: string, icono: string, tono: string, antes?: string, despues?: string, sale?: string[], entra?: string[] }>}
 */
export function hechosDeDiferencia({ eventos = [], correcciones = [], plata, cuando }) {
  const junta = (...x) => x.filter(Boolean).join(' · ')
  const dato = (p, id) => (p ? junta(origenDelPago(p.origen), cuando(p.cuando), id ? `N° de operación ${id}` : null) : null)
  /** @type {Array<{ cuando: string, titulo: string, detalle: string, icono: string, tono: string, antes?: string, despues?: string, sale?: string[], entra?: string[] }>} */
  const h = []
  for (const k of correcciones) {
    if (k.tipo !== 'diferencia') continue
    const d = k.detalle || {}, a = d.antes || {}
    const pendiente = Math.round((Number(k.total_despues) - Number(k.cobrado)) * 100) / 100
    const cobrar = pendiente > 0.01 ? `A cobrar ${plata(pendiente)}` : 'Sin diferencia'
    if (Number(d.bonificacion || 0) !== Number(a.bonificacion || 0)) {
      h.push({ cuando: k.creada_en, titulo: d.bonificacion ? `Bonificación · ${plata(d.bonificacion)}` : 'Sin bonificación', icono: 'pesos', tono: 'success',
        detalle: junta(a.bonificacion ? `antes ${plata(a.bonificacion)}` : null, cobrar, d.encargada ? `Encargada ${d.encargada}` : null, k.usuario) })
    } else {
      h.push({ cuando: k.creada_en, titulo: `Forma de pago · ${junta(d.forma, pendiente > 0.01 ? plata(pendiente) : null)}`, icono: 'efectivo', tono: 'warning',
        detalle: junta(a.forma ? `antes ${a.forma}${a.pendiente ? ` · ${plata(a.pendiente)}` : ''}` : null, k.usuario) })
    }
  }
  for (const e of eventos) {
    const solo = e.usuario === USUARIO_SOLO
    const quien = solo ? 'se conectó solo' : e.usuario
    if (e.que === 'cobro') {
      h.push({ cuando: e.en, titulo: `Cobro recibido · ${plata(e.monto)}`, icono: 'efectivo', tono: 'success',
        detalle: junta(e.detalle?.forma, e.encargada ? `Comprobante verificado · Encargada ${e.encargada}` : null, e.nota, dato(e.pago, e.mp_pago_id), quien) })
    } else if (e.que === 'pago_conectado') h.push({ cuando: e.en, titulo: `Pago conectado · ${plata(e.monto)}`, icono: 'efectivo', tono: 'success', detalle: junta(dato(e.pago, e.mp_pago_id), quien) })
    else if (e.que === 'descarte') h.push({ cuando: e.en, titulo: 'No es este pago', icono: 'sacar', tono: 'neutral', detalle: junta(e.pago ? plata(e.pago.monto) : null, dato(e.pago, e.mp_pago_id), e.usuario) })
    else if (e.que === 'motivo') {
      const a = e.detalle?.ajuste
      h.push({ cuando: e.en, titulo: `Motivo · ${e.detalle?.despues ?? ''}`, icono: 'cambios', tono: 'brand',
        detalle: junta(e.detalle?.antes ? `antes ${e.detalle.antes}` : null, a ? `Ajuste de stock ${a.numero}${a.deshecho ? ' eliminado' : ''}` : null, e.usuario) })
    } else if (e.que === 'pide_plata') h.push({ cuando: e.en, titulo: `Pendiente de devolución · ${plata(e.monto)}`, icono: 'reloj', tono: 'warning', detalle: junta('La devuelve y la registra Administración', e.usuario) })
    else if (e.que === 'devolucion') h.push({ cuando: e.en, titulo: `Diferencia devuelta · ${plata(e.monto)}`, icono: 'efectivo', tono: 'neutral', detalle: junta(e.cuenta, e.nota, e.usuario) })
    else if (e.que === 'saldo') h.push({ cuando: e.en, titulo: `Saldo a favor · ${plata(e.monto_lista)}`, icono: 'pesos', tono: 'neutral', detalle: junta('Para otra compra', e.usuario) })
  }
  return h
}

/**
 * La bonificación y el descuento de la forma de pago que quedaron EN el total de la venta (la ficha los detalla también después de
 * cobrados) y los de la última diferencia. Cada cobro, devolución o saldo cierra un tramo, como en el motor.
 * @param {any[]} correcciones @param {any[]} [eventos]
 */
export function descuentosDeDiferencias(correcciones, eventos = []) {
  const num = (v) => (v == null || v === '' ? 0 : Number(v) || 0)
  const cero = () => ({ bonificacion: 0, descuento: 0, forma: null, porcentaje: 0, hay: false })
  const t = (x) => Date.parse(x.creada_en ?? x.en)
  let tramo = cero(), ultimo = cero()
  const suma = { bonificacion: 0, descuento: 0 }, formas = new Set()
  const cerrar = () => {
    if (!tramo.hay) return
    suma.bonificacion += tramo.bonificacion
    suma.descuento += tramo.descuento
    if (tramo.descuento > 0 && tramo.forma) formas.add(`${tramo.forma} −${tramo.porcentaje}%`)
    ultimo = tramo
    tramo = cero()
  }
  for (const x of [...(correcciones || []), ...(eventos || [])].map((y, i) => ({ y, i })).sort((a, b) => t(a.y) - t(b.y) || a.i - b.i).map((z) => z.y)) {
    if (x.que) {
      if (['cobro', 'devolucion', 'saldo'].includes(x.que)) cerrar()
      continue
    }
    const d = x.detalle
    if (x.tipo === 'diferencia') tramo = { bonificacion: num(d?.bonificacion), descuento: num(d?.descuento_forma), forma: d?.forma ?? tramo.forma, porcentaje: num(d?.porcentaje), hay: true }
    else if (x.tipo === 'productos' && d?.cambio_tn) tramo = { bonificacion: tramo.bonificacion + num(d.bonificacion), descuento: tramo.descuento + num(d.descuento_forma), forma: d.forma ?? tramo.forma, porcentaje: num(d.porcentaje) || tramo.porcentaje, hay: true }
  }
  cerrar()
  return { bonificacion: Math.round(suma.bonificacion * 100) / 100, descuento: Math.round(suma.descuento * 100) / 100, formas: [...formas], ultimo }
}

/** Lista contra lista, de UN cambio: lo que subió (o bajó) el producto, sin la bonificación ni los descuentos. */
export function diferenciaDeLista(k) {
  const d = k?.detalle || {}, dif = Number(k?.total_despues) - Number(k?.total_antes)
  const pct = Number(d.regla?.medio_pct) || 0
  const n = dif < 0 ? (pct > 0 && pct < 100 ? dif / (1 - pct / 100) : dif) : dif + (Number(d.bonificacion) || 0) + (Number(d.descuento_forma) || 0)
  return Math.round(n * 100) / 100
}

/** Quién firma lo que conecta el cron. */
export const USUARIO_SOLO = 'caja-atar'
