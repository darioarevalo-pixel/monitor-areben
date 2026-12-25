// Caja — el TURNO PROPIO (plan v2, W3, 4-oct-2026): qué cobró la Caja en el turno, por cuenta, y
// cuánto efectivo tiene que haber en el cajón al cerrarlo.
//
// 🔑 EL TURNO VIVE EN LA CAJA (Bruno, 4-oct): la API de GN ⛔ tiene turnos, y si todos los cobros pasan
// por la Caja, la Caja ordena los pagos del turno. El turno de GN se deja de usar. Un día puede tener
// dos turnos. Una venta es del turno donde se COBRÓ (`caja_venta.turno_id`), ⛔ de cuando llegó a GN.
//
// 🔑 SE CUENTA SÓLO EL EFECTIVO (Bruno, 4-oct): `esperado = fondo + cobrado en efectivo + aportes − salidas`.
// Tarjeta y transferencia se muestran como total. Una cuenta es de efectivo si su regla dice
// `efectivo: true` (Efectivo 12921 y Feria - Efectivo 25867, `caja_config`).
//
// - `esperando_pago` (la transferencia todavía ⛔ llegó a MP) ⛔ suma: se lista aparte. Si llega,
//   suma al turno donde se cobró. 🔴 SALVO su parte en EFECTIVO (auditoría A2, 11-oct): ese billete
//   ya está en el cajón ⇒ suma al esperado (`efectivo.deEspera`). Si la venta se cancela, deja de sumar
//   y la cajera lo devuelve.
// - `cancelada` ⛔ se cobró nunca.
// - Las cobradas que todavía ⛔ están en GN (`borrador`, `enviando`, `error`) SÍ suman: la clienta
//   pagó. Se listan aparte porque GN las tiene que recibir igual.
//
// 🔑 LOS COBROS DE GN (v2, W3b, Bruno 4-oct): el pedido web que se paga al retirar se cobra EN GN, a
// mano (la API ⛔ deja agregarle un pago a una venta que ya existe: medido en la doc el 4-oct). La plata
// queda en el cajón ⇒ el turno lee de GN el efectivo que ENTRÓ COMO COBRO, ⛔ como venta en el local, y
// lo suma al esperado. Va al turno por la HORA en que se cargó el cobro (`payments[].created_at`).
//
// 🔑 LAS VENTAS DEL POS DE GN TAMBIÉN SUMAN (Bruno, 13-oct: las dos cajas abiertas en paralelo, «si una
// venta no anda en una, que vaya a la otra»): el cajón es UNO, y el efectivo de una venta hecha en el POS
// de GN está adentro. Antes el canal «Mi Local» se salteaba (se suponía que todo pasaba por la Caja) y el
// cierre daba un faltante falso. Las de la Caja se saltean por su id de GN (`deCaja`), ⛔ sólo por
// `integration_source`: una venta reintentada en otro turno lleva la hora del reintento.
//
// 🔑 LOS COBROS DEL ERP (Stunned, 29-oct): desde el corte (28-oct) el pedido web de Stunned ⛔ llega a GN. Se paga al
// retirar marcándolo pagado EN TIENDA NUBE y la venta nace sola en el ERP, con el cobro en «Efectivo». La plata está
// en el cajón ⇒ suma al esperado, como el cobro de GN. Va al turno por la hora del pago (`venta.ocurrida_en` = el
// `paid_at` de TN). Sin esto, el TN #140 de prueba (venta #30, efectivo) ⛔ figuró en el cierre del 28-oct.

import { CUENTA_GIFT, CUENTA_SALDO, medioDeCuenta, nombreEnCaja } from './core.core.js'

const exigir = (cond, msg) => { if (!cond) throw new Error(msg) }
const centavos = (n) => Math.round(n * 100) / 100

/** Canal «Mi Local» de GN: la venta presencial (el POS de GN). Se marca `pos` para listarla aparte. */
const CANAL_PRESENCIAL = 3
/** El `integration_source` de las ventas de la Caja: ya suman por `caja_venta`. */
const FUENTE_CAJA = 'monitor-caja'

const ESPERA = 'esperando_pago'
const SIN_GN = ['borrador', 'enviando', 'error']

/**
 * @param {{ turno: { fondo: number }, ventas: any[], movs: { tipo?: string, monto: number, anulado_en?: string | null }[], reglas: { cuentas: Record<string, { nombre: string, efectivo?: boolean }> }, nombres: Record<string, string>, cobrosGN: { monto: number, en: string }[] | null, cobrosERP: { monto: number, en: string, venta?: number }[] | null, anuladasGN: string[] | null }} args
 *   `ventas`: las filas de `caja_venta` DEL turno (estado, pagos, total, creada_en, id, a_mano).
 *   `movs`: los movimientos del turno (`caja_turno_mov`): `salida` resta, `aporte` suma (B4), el anulado ⛔ cuenta.
 *   `nombres`: id de cuenta ⇒ el nombre a mostrar. Obligatorio, puede venir vacío (cae al de la regla).
 *   `cobrosGN`: lo de `cobrosDeGN`, o `null` si GN ⛔ contestó (⛔ suman, y el resumen lo dice).
 *   `cobrosERP`: lo de `cobrosDeERP` (pedidos web de Stunned cobrados en efectivo), `[]` si la marca ⛔ vende en el ERP,
 *   o `null` si el ERP ⛔ contestó (⛔ suman, y el resumen lo dice).
 *   `anuladasGN`: los ids de las ventas que GN ya ⛔ tiene (`anuladasEnGN`, A12), o `null` si ⛔ se pudo mirar.
 */
export function resumenTurno({ turno, ventas, movs, reglas, nombres, cobrosGN, cobrosERP, anuladasGN }) {
  exigir(turno && Number.isFinite(Number(turno.fondo)), 'Falta la caja con su fondo')
  exigir(Array.isArray(ventas), 'Faltan las ventas de la caja')
  exigir(Array.isArray(movs), 'Faltan los movimientos de la caja')
  exigir(reglas && reglas.cuentas, 'Faltan las reglas de la caja')
  exigir(nombres && typeof nombres === 'object', 'Faltan los nombres de las cuentas')
  exigir(cobrosGN === null || Array.isArray(cobrosGN), 'Faltan los cobros de GN (null si no se pudieron leer)')
  exigir(cobrosERP === null || Array.isArray(cobrosERP), 'Faltan los cobros de Areben Gestión ([] si la marca no vende en Areben Gestión, null si no se pudieron leer)')
  exigir(anuladasGN === null || Array.isArray(anuladasGN), 'Faltan las anuladas en GN (null si no se pudo mirar)')

  const anuladas = new Set((anuladasGN || []).map(String))
  const por = new Map()
  let total = 0, n = 0, cobradoEfectivo = 0, deEspera = 0
  const esperando = [], sinGN = [], enGNAnuladas = []
  const aMano = { ventas: 0, venta: 0, prendas: 0, precios: 0 }
  // 🎁 Gift cards: lo USADO ⛔ es plata de hoy (entró al vender la tarjeta) ⇒ ⛔ suma al total ni a una forma de pago. Lo VENDIDO sí está
  // en el total, por su forma de pago: acá se dice cuánto se cargó.
  const gift = { usadas: 0, usado: 0, vendidas: 0, cargado: 0 }
  // 💳 Lo pagado con saldo a favor (18-dic): como la gift card, ⛔ es plata que entra hoy ⇒ ⛔ suma al total ni al efectivo.
  const saldoFavor = { usos: 0, usado: 0 }
  for (const v of ventas) {
    // `descartada` (B2): GN la rechazó y se resolvió que ⛔ se cobró. Como la cancelada, ⛔ suma.
    if (v.estado === 'cancelada' || v.estado === 'descartada') continue
    const corto = { id: v.id, estado: v.estado, total: Number(v.total), creada_en: v.creada_en, gn_number: v.gn_number ?? null, erp_numero: v.erp_numero ?? null }
    if (v.estado === ESPERA) {
      // Zattia y Stunned juntas (25-dic): son dos ventas y UNA transferencia; se lista la primera, por el total.
      if (!(v.a_mano?.junta && !v.a_mano.junta.primera)) esperando.push(v.a_mano?.junta ? { ...corto, total: Number(v.a_mano.junta.total) } : corto)
      for (const p of v.pagos || []) {
        const regla = reglas.cuentas[Number(p.cuenta)]
        if (regla && regla.efectivo && Number.isFinite(Number(p.monto))) deEspera = centavos(deEspera + Number(p.monto))
      }
      continue
    }
    // 🔴 A12 (11-oct): la venta anulada A MANO en GN —GN la ELIMINA, ⛔ tiene estado— deja de sumar: la
    // plata se devolvió. Se lista aparte para que se vea.
    // `en_caja` (Bruno 24-dic): se canceló con la caja ya cerrada y la plata ⛔ salió de ESTE cajón (salió de la caja de hoy, o quedó de saldo a favor) ⇒ sigue sumando.
    // La del ERP (Stunned) lleva su anulación en la propia fila (`caja_venta.anulada`): ⛔ hay que preguntarle a GN.
    if ((v.estado === 'en_gn' && anuladas.has(String(v.id))) || (v.estado === 'en_erp' && v.anulada && !v.anulada.en_caja)) {
      enGNAnuladas.push(corto)
      continue
    }
    if (SIN_GN.includes(v.estado)) sinGN.push(corto)
    n++
    // B5 (Bruno, 11-oct): el descuento a mano y el cambio de precio son libres, pero quedan A LA VISTA.
    const am = v.a_mano
    if (am && (Number(am.venta) > 0 || Number(am.prendas) > 0 || Number(am.precios) > 0)) {
      aMano.ventas++
      aMano.venta = centavos(aMano.venta + (Number(am.venta) || 0))
      aMano.prendas = centavos(aMano.prendas + (Number(am.prendas) || 0))
      aMano.precios = centavos(aMano.precios + (Number(am.precios) || 0))
    }
    for (const r of v.renglones || []) if (r && r.gift) {
      gift.vendidas++
      gift.cargado = centavos(gift.cargado + Number(r.precio))
    }
    for (const p of v.pagos || []) {
      const cuenta = Number(p.cuenta)
      const monto = Number(p.monto)
      if (!(cuenta > 0) || !Number.isFinite(monto)) continue
      if (cuenta === CUENTA_GIFT) {
        gift.usadas++
        gift.usado = centavos(gift.usado + monto)
        continue
      }
      if (cuenta === CUENTA_SALDO) {
        saldoFavor.usos++
        saldoFavor.usado = centavos(saldoFavor.usado + monto)
        continue
      }
      const regla = reglas.cuentas[cuenta]
      const efectivo = !!(regla && regla.efectivo)
      // El nombre de ADENTRO del local (`nombreEnCaja`, Bruno 13-oct: «Feria - Efectivo» ⛔ existe en el
      // monitor); el de GN sólo para una cuenta sin forma de pago (una venta vieja).
      const nombre = medioDeCuenta(cuenta, reglas) ? nombreEnCaja(cuenta, reglas) : nombres[cuenta] || (regla && regla.nombre) || (cuenta >= CUENTA_DE_AFUERA && p.nombre) || `Cuenta ${cuenta}`
      const fila = por.get(cuenta) || { cuenta, nombre, efectivo, monto: 0, cobros: 0 }
      fila.monto = centavos(fila.monto + monto)
      fila.cobros++
      por.set(cuenta, fila)
      total = centavos(total + monto)
      if (efectivo) cobradoEfectivo = centavos(cobradoEfectivo + monto)
    }
  }
  const fondo = centavos(Number(turno.fondo))
  const vivos = movs.filter((m) => !m.anulado_en)
  const suma = (tipo) => centavos(vivos.filter((m) => (m.tipo || 'salida') === tipo).reduce((s, m) => s + Number(m.monto), 0))
  const sal = suma('salida')
  const apo = suma('aporte')
  const deGN = centavos((cobrosGN || []).reduce((s, c) => s + Number(c.monto), 0))
  const deERP = centavos((cobrosERP || []).filter((c) => !c.cambio).reduce((s, c) => s + Number(c.monto), 0))
  const deCambios = centavos((cobrosERP || []).filter((c) => c.cambio).reduce((s, c) => s + Number(c.monto), 0))
  const porCuenta = [...por.values()].sort((a, b) => Number(b.efectivo) - Number(a.efectivo) || b.monto - a.monto || a.cuenta - b.cuenta)
  const porHora = (a, b) => Date.parse(a.creada_en) - Date.parse(b.creada_en)
  return {
    // `porForma`: lo mismo sumado por forma de pago (Bruno, 13-oct): lo usan la pestaña y el ticket del cierre.
    porCuenta, porForma: porFormaDePago(porCuenta, reglas), total, ventas: n,
    efectivo: { fondo, cobrado: cobradoEfectivo, deEspera, cobradoGN: deGN, cobradoERP: deERP, cobradoCambios: deCambios, aportes: apo, salidas: sal, esperado: centavos(fondo + cobradoEfectivo + deEspera + deGN + deERP + deCambios + apo - sal) },
    cobrosGN: cobrosGN ? [...cobrosGN].sort((a, b) => Date.parse(a.en) - Date.parse(b.en)) : null,
    cobrosERP: cobrosERP ? [...cobrosERP].sort((a, b) => Date.parse(a.en) - Date.parse(b.en)) : null,
    anuladasGN: anuladasGN === null ? null : enGNAnuladas.sort(porHora),
    aMano,
    ...(gift.usadas || gift.vendidas ? { gift } : {}),
    ...(saldoFavor.usos ? { saldoFavor } : {}),
    esperando: esperando.sort(porHora),
    sinGN: sinGN.sort(porHora),
  }
}

/**
 * Las ventas de la Caja que GN ya ⛔ tiene (A12, 11-oct): GN ⛔ anula por API y una venta anulada a mano
 * desaparece de `ventas/obtener` —⛔ viene con un estado—. Se comparan las `en_gn` del turno contra las
 * de GN de SUS días. 🔴 Sólo con los días leídos ENTEROS: leído a medias, una venta que ⛔ vino ⛔ es una
 * anulada (quien llama devuelve `null` y el cierre frena, como con los cobros).
 * @param {{ ventas: Array<{ id: string, estado: string, gn_sale_id?: number | null }>, idsGN: Iterable<number> }} args
 * @returns {string[]}
 */
export function anuladasEnGN({ ventas, idsGN }) {
  exigir(Array.isArray(ventas), 'Faltan las ventas de la caja')
  const hay = new Set([...(idsGN || [])].map(Number))
  return ventas.filter((v) => v.estado === 'en_gn' && Number(v.gn_sale_id) > 0 && !hay.has(Number(v.gn_sale_id))).map((v) => String(v.id))
}

/** Lo creado (o llegado a GN) en los 15 min antes de leer GN puede ⛔ haber venido: ⛔ se anota. */
export const MARGEN_ANULADA_MS = 15 * 60e3
/** Más de esto de golpe es una respuesta rara de GN, ⛔ anulaciones: ⛔ se anota ninguna. */
export const TOPE_ANULADAS = 20

/**
 * Cuáles de las que GN ya ⛔ devuelve se ANOTAN en `caja_venta.anulada_en_gn` (libro de stock, 12-oct):
 * el modelo de `scripts/lib/registro-anuladas.mjs`. Sólo las `en_gn` sin anotar y anteriores al margen.
 * @param {Array<{ id: string, estado?: string, creada_en: string, en_gn_en?: string | null, anulada_en_gn?: object | null }>} faltan
 * @param {Date} corte  cuándo empezó la lectura de GN
 * @returns {{ ids: string[], frenado?: string }}
 */
export function anuladasAMarcar(faltan, corte, { tope = TOPE_ANULADAS } = {}) {
  exigir(Array.isArray(faltan), 'Faltan las ventas que GN ya no tiene')
  exigir(corte instanceof Date && !Number.isNaN(corte.getTime()), 'Falta cuándo se leyó GN')
  const limite = corte.getTime() - MARGEN_ANULADA_MS
  const ids = faltan
    .filter((v) => (v.estado ?? 'en_gn') === 'en_gn' && !v.anulada_en_gn && Date.parse(v.en_gn_en || v.creada_en) < limite)
    .map((v) => String(v.id))
  if (ids.length > tope) return { ids: [], frenado: `${ids.length} ventas de la Caja no vinieron de GN (tope ${tope}): parece una respuesta incompleta, no se anotó ninguna` }
  return { ids }
}

/**
 * La hora de un cobro de GN. GN la da SIN zona (`2026-10-03 13:52:40`) y es la de Argentina (UTC−3,
 * sin horario de verano): el cobro de la #29981 se cargó a las 13:52 en el local (Bruno, 4-oct).
 */
export function horaDeGN(s) {
  const t = String(s || '').trim()
  if (!t) return NaN
  if (/[zZ]|[+-]\d\d:?\d\d$/.test(t)) return Date.parse(t)
  return Date.parse(t.replace(' ', 'T') + '-03:00')
}

/**
 * El efectivo cargado en GN dentro del turno que ⛔ pasó por la Caja: cobros de pedidos web y, desde el
 * 13-oct, las ventas del POS de GN (`pos: true`).
 * @param {{ ventas: any[], desde: string, hasta: string, cuentas: number[], deCaja: number[] }} args
 *   `ventas`: filas de `GET /ventas?include_payments=1`. `desde`/`hasta`: el turno (ISO).
 *   `cuentas`: las de efectivo (`efectivo: true` en las reglas).
 *   `deCaja`: los `gn_sale_id` de las ventas de la Caja de esos días (ya suman por `caja_venta`).
 */
export function cobrosDeGN({ ventas, desde, hasta, cuentas, deCaja }) {
  exigir(Array.isArray(ventas), 'Faltan las ventas de GN')
  const d = Date.parse(desde), h = Date.parse(hasta)
  exigir(Number.isFinite(d) && Number.isFinite(h), 'Falta el horario de la caja')
  exigir(Array.isArray(cuentas), 'Faltan las cuentas de efectivo')
  exigir(Array.isArray(deCaja), 'Faltan los ids de GN de las ventas de la Caja (vacío si no hay)')
  const propias = new Set(deCaja.map(Number))
  const deEfectivo = new Set(cuentas.map(Number))
  const vistos = new Set(), out = []
  for (const v of ventas) {
    if (!v || v.integration_source === FUENTE_CAJA || propias.has(Number(v.id))) continue
    for (const p of v.payments || []) {
      if (!deEfectivo.has(Number(p.account_id)) || vistos.has(p.id)) continue
      const en = horaDeGN(p.created_at)
      if (!(en >= d && en < h)) continue
      const monto = Number(p.amount)
      if (!Number.isFinite(monto)) continue
      vistos.add(p.id)
      out.push({
        id: p.id, venta: v.number ?? null, tn: v.tn_order || null, cliente: v.client_name || null,
        cuenta: Number(p.account_id), monto: centavos(monto), en: new Date(en).toISOString(),
        pos: Number(v.channel_id) === CANAL_PRESENCIAL,
      })
    }
  }
  return out
}

/**
 * El efectivo de los pedidos web de Stunned cobrados dentro del turno, de las ventas del ERP (ver «LOS COBROS DEL ERP»).
 * Sólo las `confirmada` ⛔ de prueba, de origen `tn`, y de cada una sólo los pagos a una cuenta de medio `efectivo`.
 * @param {{ ventas: any[], desde: string, hasta: string }} args
 *   `ventas`: filas de `venta` con `numero, estado, origen, prueba, ocurrida_en, detalle, venta_pago(monto, cuenta(medio))`.
 */
// 🔑 LOS CAMBIOS (Bruno 7-dic: «verificar si los cambios con pago en efectivo suman a la caja»): un cambio de la Caja (POS o
// ERP › Caja › Cambio) se guarda SÓLO en el ERP (`venta.tipo = 'cambio'`, `origen = 'caja'`, ⛔ `caja_venta`), y la diferencia en
// efectivo está en el cajón. Antes ⛔ sumaba: cada cambio salía como SOBRANTE de su mismo monto (medido 7-dic: 28-nov,
// cambios 20.100 + 9.700 ⇒ sobra 29.800). Va con `cambio: true` y suma aparte (`efectivo.cobradoCambios`).
export function cobrosDeERP({ ventas, desde, hasta }) {
  exigir(Array.isArray(ventas), 'Faltan las ventas de Areben Gestión')
  const d = Date.parse(desde), h = Date.parse(hasta)
  exigir(Number.isFinite(d) && Number.isFinite(h), 'Falta el horario de la caja')
  const out = []
  for (const v of ventas) {
    const esCambio = !!v && v.origen === 'caja' && v.tipo === 'cambio'
    if (!v || v.estado !== 'confirmada' || v.prueba !== false || !(v.origen === 'tn' || esCambio)) continue
    // 🔑 Bruno 12-dic: lo que cobró el CADETE (Envíos, cuenta «Cadete») ⛔ está en el cajón: se rinde por su cuenta en Envíos.
    if (v.detalle && v.detalle.tn && v.detalle.tn.cobro_en === 'envios') continue
    const en = Date.parse(v.ocurrida_en)
    if (!(en >= d && en < h)) continue
    const monto = centavos((v.venta_pago || []).filter((p) => p && p.cuenta && p.cuenta.medio === 'efectivo').reduce((s, p) => s + Number(p.monto), 0))
    if (!(monto > 0)) continue
    const tn = v.detalle && v.detalle.tn && v.detalle.tn.numero
    out.push({ id: `erp-${v.numero}`, venta: Number(v.numero), tn: tn ? String(tn) : null, cliente: null, monto, en: new Date(en).toISOString(), ...(esCambio ? { cambio: true } : {}) })
  }
  return out
}

/**
 * La diferencia de un «Cambiar producto» cobrada en EFECTIVO (Bruno 14-dic, Tablero 2556: «si retira, la paga al retirar»), o devuelta
 * (resta). Va con `cambio: true`: suma en «Cambios en efectivo».
 * @param {{ diferencias: any[], pagos: any[], cuentas: any[] }} x filas de `venta_diferencia` (con su venta), `venta_pago_vigente` y `cuenta_cobro`
 */
export function diferenciasEnEfectivo({ diferencias, pagos, cuentas }) {
  const efectivo = new Set(cuentas.filter((c) => c.medio === 'efectivo').map((c) => c.id))
  const porId = new Map(pagos.map((p) => [p.id, p]))
  return diferencias.flatMap((d) => {
    const p = porId.get(d.venta_pago_id)
    // Lo que cobró Logística al entregar ⛔ está en el cajón: se rinde en Envíos (como `cobro_en: 'envios'`).
    if (d.detalle?.entrega) return []
    if (!p || !efectivo.has(p.cuenta_cobro_id) || !centavos(Number(p.monto))) return []
    const tn = d.venta?.detalle?.tn?.numero
    return [{ id: `erp-dif-${p.id}`, venta: Number(d.venta?.numero), tn: tn ? String(tn) : null, cliente: null, monto: centavos(Number(p.monto)), en: new Date(d.en).toISOString(), cambio: true }]
  })
}

/** La diferencia del cierre: positiva = sobra, negativa = falta. */
export function diferencia(contado, esperado) {
  exigir(Number.isFinite(contado) && contado >= 0, 'El efectivo contado tiene que ser un número (0 o más)')
  exigir(Number.isFinite(esperado), 'Falta el efectivo esperado')
  return centavos(contado - esperado)
}

/** Quién es una cuenta para el turno: el mail del padrón (⛔ cambia), si ⛔ tiene, el nombre. El perfil ⛔ trae el usuario de login. */
export function usuarioDe(perfil) {
  const u = perfil && (perfil.email || perfil.name)
  return u ? String(u).trim().toLowerCase() : null
}

/**
 * ¿Esta cuenta puede usar el POS del turno? 🔑 Sólo la que abrió la caja (Bruno, 5-oct), ⛔ ni un admin.
 * Lo preguntan la pantalla (`/pos`) y el servidor (`confirmar`, `contar`): sin el servidor, la regla
 * se salta con `curl`. Un turno abierto antes de la fase C (sin `abierto_por_usuario`) se compara por el nombre.
 * @param {{ abierto_por?: string | null, abierto_por_usuario?: string | null } | null} turno
 * @param {{ name?: string, email?: string | null } | null} perfil
 */
export function puedeUsarPOS(turno, perfil) {
  if (!turno || !perfil) return false
  if (turno.abierto_por_usuario) return usuarioDe(perfil) === String(turno.abierto_por_usuario).trim().toLowerCase()
  return !!perfil.name && turno.abierto_por === perfil.name
}

/**
 * 🔑 A8 (Bruno, 11-oct): ¿quién carga una salida o un aporte de efectivo? **La cuenta que abrió el turno y
 * los admins** — antes, cualquiera con permiso de Caja: otra cuenta podía tapar un faltante. Lo preguntan
 * la pantalla y el servidor.
 * @param {any} turno @param {any} perfil @param {boolean} admin
 */
export function puedeMoverEfectivo(turno, perfil, admin) {
  return !!turno && (admin === true || puedeUsarPOS(turno, perfil))
}

/**
 * ¿Quién anula un movimiento (B4)? Un admin, o la MISMA cuenta que lo cargó si es la dueña del turno.
 * Anular un aporte baja lo esperado: si cualquiera pudiera, tapaba un faltante igual que una salida.
 * @param {{ usuario_cuenta?: string | null, usuario?: string | null }} mov @param {any} turno @param {any} perfil @param {boolean} admin
 */
export function puedeAnularMov(mov, turno, perfil, admin) {
  if (admin === true) return true
  if (!mov || !puedeUsarPOS(turno, perfil)) return false
  if (mov.usuario_cuenta) return usuarioDe(perfil) === String(mov.usuario_cuenta).trim().toLowerCase()
  return !!perfil.name && mov.usuario === perfil.name
}

/**
 * Lo cobrado POR FORMA DE PAGO (Bruno, 13-oct: «crédito siempre es crédito»): las filas de `porCuenta` se
 * suman por `nombreEnCaja` —Efectivo y su cuenta de oferta son una fila, crédito con promo y de lista otra—.
 * Así coincide con el cierre de lote del posnet. Un resumen viejo sin reglas para una cuenta deja su nombre.
 * @param {{ cuenta: number, nombre: string, efectivo?: boolean, monto: number, cobros: number }[]} porCuenta
 * @param {any} reglas
 * @returns {{ nombre: string, efectivo: boolean, monto: number, cobros: number }[]}
 */
export function porFormaDePago(porCuenta, reglas) {
  exigir(Array.isArray(porCuenta), 'Faltan las cuentas del resumen')
  const por = new Map()
  for (const c of porCuenta) {
    const nombre = medioDeCuenta(c.cuenta, reglas) ? nombreEnCaja(c.cuenta, reglas) : c.nombre
    const f = por.get(nombre) || { nombre, efectivo: !!c.efectivo, monto: 0, cobros: 0 }
    f.monto = centavos(f.monto + Number(c.monto))
    f.cobros += Number(c.cobros) || 0
    por.set(nombre, f)
  }
  return [...por.values()].sort((a, b) => Number(b.efectivo) - Number(a.efectivo) || b.monto - a.monto)
}

/**
 * A quiénes les llega el aviso del cierre (Bruno, 22-oct: «a los admins»). `AVISOS_CAJA_A` en Vercel lo cambia.
 * @param {Record<string, string | undefined>} [env]
 */
export function quienesSeEnteranDelCierre(env = process.env) {
  return String(env.AVISOS_CAJA_A || 'Bruno Arevalo,Dario Arevalo').split(',').map((x) => x.trim()).filter(Boolean)
}

/**
 * 🧾 El aviso al celular de cada cierre (Bruno, 30-oct: «para nosotros nos sirve para saber cómo fue el día»):
 * lo vendido en el turno, por forma de pago, y si el efectivo cuadró. Reemplaza al de «falta cambio» (22-oct),
 * que ⛔ miraba nadie. Sale de la FOTO del cierre: lo mismo que queda guardado en `caja_turno`.
 * @param {{ abierto_en: string, cerrado_en: string, abierto_por?: string | null, contado: number, resumen: any }} turno
 * @param {string} nombreMarca  «Zattia», «BDI»
 * @param {{ sinGN?: boolean }} [extra]  se cerró sin lo de GN: la diferencia puede estar mal
 */
export function avisoDeCierre(turno, nombreMarca, { sinGN = false } = {}) {
  exigir(turno && turno.resumen, 'Falta la foto del cierre')
  const r = turno.resumen
  const pesos = (n) => `$${Math.round(Math.abs(n)).toLocaleString('es-AR')}`
  const hora = (s) => new Date(s).toLocaleTimeString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit', hour12: false })
  const ventas = Number(r.ventas) || 0
  const titulo = ventas
    ? `🧾 ${nombreMarca}: ${pesos(r.total)} en ${ventas} ${ventas === 1 ? 'venta' : 'ventas'}`
    : `🧾 ${nombreMarca}: caja cerrada sin ventas`
  const formas = (r.porForma || []).filter((f) => Number(f.monto)).map((f) => `${f.nombre} ${pesos(f.monto)}`).join(' · ')
  const dif = Number.isFinite(Number(r.diferencia)) ? Number(r.diferencia) : centavos(Number(turno.contado) - Number(r.efectivo?.esperado))
  const caja = Math.abs(dif) < 1 ? 'El efectivo cuadró ✓' : `${dif > 0 ? 'Sobran' : 'Faltan'} ${pesos(dif)} de efectivo`
  const quien = [turno.abierto_por, `${hora(turno.abierto_en)} a ${hora(turno.cerrado_en)}`].filter(Boolean).join(' · ')
  const cuerpo = [formas, `${caja}${sinGN ? ' (cerrada sin lo de GN: puede no ser exacto)' : ''}`, quien].filter(Boolean).join('\n')
  return { titulo, cuerpo, url: '/caja' }
}

/**
 * 🔑 La FOTO del cierre (lo que queda guardado en `caja_turno`): el esperado, el resumen con sus movimientos y la
 * diferencia, y el conteo del cierre con su esperado. La usan el cierre y el RECÁLCULO, para que sean la misma cuenta.
 * @param {{ con: { resumen: any, salidas: any[] }, contado: number, conteos: any, conteoCierre?: any }} p
 *   `conteos`: los de la fila (`caja_turno.conteos`). `conteoCierre`: el conteo de billetes del cierre; sin él se toma el
 *   que ya está guardado en `conteos.cierre` (el recálculo), y si ⛔ hay, ⛔ se escribe `conteos`.
 * @returns {{ esperado: number, resumen: any, conteos?: any }}
 */
export function fotoDelCierre({ con, contado, conteos, conteoCierre }) {
  exigir(con && con.resumen && con.resumen.efectivo, 'Falta el resumen de la caja')
  const esperado = con.resumen.efectivo.esperado
  const dif = diferencia(Number(contado), esperado)
  /** @type {{ esperado: number, resumen: any, conteos?: any }} */
  const f = { esperado, resumen: { ...con.resumen, salidas: con.salidas, diferencia: dif } }
  const c = conteoCierre || (conteos && conteos.cierre)
  if (c) f.conteos = { ...(conteos || {}), cierre: { ...c, esperado, diferencia: dif } }
  return f
}

/** Cuántos recálculos de un cierre quedan anotados (los más nuevos). */
export const MAX_RECALCULOS = 20

/** Una forma de pago que la Caja ⛔ tiene (Mercado Pago, Pago Nube): sólo aparece al corregir un cobro. */
export const CUENTA_DE_AFUERA = 99000010

/** La cuenta de la Caja para un cobro corregido: la suya si está en las reglas, si no la de siempre de esa forma de pago, si no la de afuera. */
function cuentaDelCobro({ gn, medio, nombre }, reglas) {
  if (gn && (reglas.cuentas[gn] || medioDeCuenta(gn, reglas))) return gn
  const m = reglas.medios
  const de = m && { efectivo: m.efectivo.normal, transferencia: m.transferencia.opciones[0], debito: m.debito.normal, credito: m.credito.normal }[String(medio)]
  return de || CUENTA_DE_AFUERA + (/pago nube/i.test(nombre || '') ? 2 : /mercado pago/i.test(nombre || '') ? 1 : 0)
}

/**
 * Las ventas de la Caja con los cobros como valen HOY. «Corregir forma de pago» y «Corregir monto» ⛔ editan `caja_venta.pagos` (24-dic, la
 * 33423: el cierre seguía contando los $10.200 en efectivo). Cada cobro corregido reemplaza al SUYO (misma plata y misma forma de pago); si
 * ⛔ se encuentra, la venta queda como estaba y se dice en `sin`.
 * @param {{ ventas: any[], cambios: Array<{ ventaCaja: string, antes: { gn: number|null, medio: string|null, monto: number }, ahora: { gn: number|null, medio: string|null, nombre: string|null, monto: number } }>, reglas: any }} x
 * @returns {{ ventas: any[], sin: string[] }}
 */
export function conCobrosVigentes({ ventas, cambios, reglas }) {
  const sin = []
  const porVenta = new Map()
  for (const c of cambios) porVenta.set(c.ventaCaja, [...(porVenta.get(c.ventaCaja) || []), c])
  return {
    ventas: ventas.map((v) => {
      const suyos = porVenta.get(String(v.id))
      if (!suyos) return v
      const pagos = [...(v.pagos || [])]
      for (const { antes, ahora } of suyos) {
        const mismo = (p) => p && !p.corregido && centavos(Number(p.monto)) === centavos(antes.monto)
        let i = pagos.findIndex((p) => mismo(p) && Number(p.cuenta) === antes.gn)
        if (i < 0) i = pagos.findIndex((p) => mismo(p) && medioDeCuenta(Number(p.cuenta), reglas) === antes.medio)
        if (i < 0) { sin.push(String(v.id)); return v }
        pagos[i] = { ...pagos[i], cuenta: cuentaDelCobro(ahora, reglas), nombre: ahora.nombre, monto: centavos(ahora.monto), corregido: true }
      }
      return { ...v, pagos: pagos.filter((p) => !(p.corregido && !p.monto)) }
    }),
    sin,
  }
}

/**
 * Las cajas cerradas que quedaron SIN AJUSTAR: el efectivo que un cobro ponía cuando se hizo el cierre (o su último recálculo) ⛔ es el que
 * pone hoy. Se vuelve para atrás por las correcciones posteriores; corregir y volver a como estaba ⛔ cuenta.
 * @param {{ turnos: Array<{ id: string, cerrado_en: string, resumen?: any }>, cobros: Array<{ turno: string|null, venta: number, deCaja?: boolean, medio: string|null, monto: number, anulada: string|null, correcciones: Array<{ en: string, medio_antes: string|null, monto_antes: number|string|null }> }> }} x
 * @returns {Map<string, number[]>} caja → números de venta
 */
export function ventasSinAjustar({ turnos, cobros }) {
  const out = new Map()
  for (const t of turnos) {
    const r = t.resumen && Array.isArray(t.resumen.recalculos) ? t.resumen.recalculos : []
    const corteAnulada = Date.parse(r.length ? r[r.length - 1].en : t.cerrado_en)
    // 🔴 Hasta el 24-dic la cuenta ⛔ veía un cobro corregido de una venta de la Caja, NI SIQUIERA corregido con la caja abierta (la 33423,
    // 2 min antes de cerrar) ⇒ sin `vigentes` en la foto, para ésas vale CUALQUIER corrección.
    const corteCobro = (c) => (c.deCaja && !t.resumen?.vigentes ? -Infinity : corteAnulada)
    const mueve = new Map()
    for (const c of cobros.filter((x) => x.turno === t.id)) {
      let medio = c.medio, monto = c.monto
      const hoy = !c.anulada && medio === 'efectivo' ? monto : 0
      for (const k of [...c.correcciones].filter((x) => Date.parse(x.en) > corteCobro(c)).sort((a, b) => Date.parse(b.en) - Date.parse(a.en))) {
        medio = k.medio_antes ?? medio
        if (k.monto_antes != null) monto = Number(k.monto_antes)
      }
      const entonces = !(c.anulada && Date.parse(c.anulada) <= corteAnulada) && medio === 'efectivo' ? monto : 0
      mueve.set(c.venta, centavos((mueve.get(c.venta) || 0) + hoy - entonces))
    }
    const ventas = [...mueve].filter(([, n]) => n).map(([v]) => v)
    if (ventas.length) out.set(t.id, ventas)
  }
  return out
}

/**
 * 🔄 RECALCULAR UN CIERRE (Bruno, 31-oct: «que se pueda actualizar los cierres de caja con los cambios actuales»): una
 * venta corregida DESPUÉS de cerrar (el medio de un pedido web de Stunned, una anulada en GN) deja la foto vieja con una
 * diferencia que ya ⛔ es. El cierre se rearma con la MISMA cuenta (`fotoDelCierre`) y lo que valía antes queda anotado
 * en `resumen.recalculos` (quién, cuándo, de qué esperado a cuál).
 * 🔑 Lo CONTADO ⛔ cambia —es lo que había en el cajón— ⇒ el sobre y su arqueo tampoco: cambia sólo lo esperado.
 * @param {{ turno: { contado: number | string | null, esperado: number | string | null, resumen?: any, conteos?: any }, con: { resumen: any, salidas: any[] }, por: string | null, porUsuario: string | null, en: string }} p
 * @returns {{ foto: ReturnType<typeof fotoDelCierre>, antes: { esperado: number, diferencia: number }, despues: { esperado: number, diferencia: number }, cambia: boolean }}
 */
export function recalcularCierre({ turno, con, por, porUsuario, en }) {
  exigir(turno && turno.contado != null, 'Esa caja todavía está abierta: se recalcula al cerrarla.')
  const contado = Number(turno.contado)
  const viejo = Number(turno.esperado)
  const antes = { esperado: viejo, diferencia: diferencia(contado, viejo) }
  const foto = fotoDelCierre({ con, contado, conteos: turno.conteos })
  const despues = { esperado: foto.esperado, diferencia: foto.resumen.diferencia }
  // ¿Cambia algo de lo que se ve? Lo esperado, o lo que lo arma (efectivo, formas de pago, cobros, anuladas).
  const clave = (r) => JSON.stringify(r && { e: r.efectivo, f: r.porForma, gn: r.cobrosGN, erp: r.cobrosERP, a: r.anuladasGN, t: r.total, v: r.ventas })
  const cambia = antes.esperado !== despues.esperado || clave(turno.resumen) !== clave(foto.resumen)
  const previos = Array.isArray(turno.resumen && turno.resumen.recalculos) ? turno.resumen.recalculos : []
  foto.resumen.recalculos = [...previos, { en, por, por_usuario: porUsuario, antes, despues }].slice(-MAX_RECALCULOS)
  return { foto, antes, despues, cambia }
}
