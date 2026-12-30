/**
 * LA ENTREGA DE UN PEDIDO DE TIENDA NUBE (paso 4; pedido a Ger, punto 5, 20-oct; tablas: sql/039). Logística entrega y, si
 * el pedido no está pagado, aprieta EFECTIVO o TRANSFERENCIA: eso es el COBRO. Se registra ACÁ, ⛔ en Tienda Nube; el
 * «marcar entregado» en Tienda Nube lo hace Logística por su cuenta.
 *
 *   - Logística dice CÓMO se pagó (`efectivo` | `transferencia` | `ya_pagado`), ⛔ a qué cuenta: la cuenta sale de
 *     `cuentaDeGateway` (la del medio de la marca) y, con rutas puestas, `registrarVenta` le suma la cuenta real.
 *   - El MONTO es el del pedido (Bruno, 20-oct: ⛔ se tipea). Si Logística manda otro, se anota el aviso y vale el del pedido.
 *   - La venta nace AL COBRO (opción A, Darío 26-oct) con la MISMA regla que el pedido pagado en TN (`planVentasTN`), así
 *     que una venta con esa clave ⛔ se duplica: si después alguien marca «pagado» en TN, `planDe` la encuentra (`ya`).
 *   - 🔑 La entrega ⛔ se frena NUNCA por el cobro: ya se hizo en el mostrador. Si la venta ⛔ se puede crear (la marca no
 *     tiene la cuenta de ese medio, falta una variante…) la entrega queda registrada con el cobro PENDIENTE y su motivo, y
 *     `reintentarEntregas` lo vuelve a intentar cuando alguien lo arregla.
 *   - Lo que sí se rechaza: un aviso mal armado, un pedido cancelado o devuelto, y un pedido que el ERP todavía ⛔ tiene
 *     (Logística reintenta: el aviso de TN lo trae en segundos).
 *
 * Todo en PRUEBA (`prueba: true`, como el resto de las ventas de TN) hasta que Bruno pida otra cosa.
 *
 * 🔑 PAGO EN DOS PARTES (Bruno 26-nov: «seria de una entrega recibir dos cobros distintos con montos a seleccionar [...] seria lo
 *    mismo que hoy seleccionar transferencia o efectivo, pero que sea parcial de cada uno»; Logística lo publica desde el 26-nov
 *    10:53 como `split` + `payments[]`): forma `partido` con `pagos` = [{ forma: efectivo, monto }, { forma: transferencia, monto }]
 *    ⇒ UNA venta con DOS cobros. Si los montos ⛔ suman lo que faltaba (el total del pedido), la entrega se anota igual y el cobro
 *    queda PENDIENTE con su motivo (⛔ se inventa cuál de los dos está mal).
 *
 * 🔑 LA DIFERENCIA DE UN «CAMBIAR PRODUCTO» (sql/105; Bruno 14/16-dic): el pedido ya tiene su venta, pagada en TN, y falta plata. Logística
 *    la ve en `amount-due` (`lib/ext/cobro.mjs`) y la cobra al entregar ⇒ se registra SÓLO la diferencia en esa venta, ⛔ el total ni otra
 *    venta. El monto es el que falta (como siempre, ⛔ el que tipeen). Envíos (el cadete) avisa «entregado» también de pedidos ya pagados ⇒ con
 *    él sólo cuenta si el monto a cobrar ES la diferencia. Con `ya_pagado` y plata pendiente queda el aviso, ⛔ se cobra nada.
 */
import { cobrarDiferenciaEntrega, diferenciaDe } from '../venta/diferencia.mjs'
import { DEVUELTA, PAGADA } from './cruce.mjs'
import { ANULA_VENTA, devueltoEnParte } from '../venta/pago-tn.mjs'
import { TIENDAS } from './orden.mjs'
import { cargarOrdenesPorId } from './guardar.mjs'
import { planDe } from './aplicar.mjs'
import { registrarVenta } from '../venta/registrar.mjs'
import { cuentaDeGateway } from './venta.mjs'

export const FORMAS = ['efectivo', 'transferencia', 'ya_pagado', 'partido']
/**
 * 🔑 ENVÍOS (monitor, el cadete) entra por la MISMA puerta que Logística, con el id `envios:<id del envío>` (Bruno 12-dic, punto 1 del
 * doc de Darío: tildar «cobrado» en Envíos crea la venta; hasta hoy sólo la creaba Logística). La diferencia es la CUENTA: el
 * efectivo que cobra el cadete va a la cuenta de cobro «Cadete» (sql/100), ⛔ a «Efectivo», y ⛔ entra al cierre de la caja del
 * local (`detalle.tn.cobro_en = 'envios'`): la plata la tiene el cadete y se rinde por su cuenta en Envíos (Bruno 12-dic).
 * El prefijo lo pone SÓLO el monitor: `leerEntrega` (la puerta de Logística) lo rechaza.
 */
export const PREFIJO_ENVIOS = 'envios:'
export const CUENTA_CADETE = 'Cadete'
export const esDeEnvios = (id) => String(id ?? '').startsWith(PREFIJO_ENVIOS)
const GATEWAY = { efectivo: 'Efectivo', transferencia: 'Transferencia' }
const DIA_MS = 24 * 3600 * 1000
const pesos = (x) => Math.round(Number(x) * 100) / 100
const falla = (codigo, mensaje, campo) => ({ ok: false, error: { codigo, mensaje, ...(campo ? { campo } : {}) } })

/**
 * Lee el aviso de Logística (⛔ se confía en él). Puro.
 * @returns {{ ok: true, entrega: { id, tienda, pedido, forma_pago, monto: number|null, entrego, fecha: string } } | { ok: false, error: object }}
 */
export function leerEntrega(c, ahoraMs = Date.now()) {
  if (!c || typeof c !== 'object' || Array.isArray(c)) return falla('ENTRADA_INVALIDA', 'El aviso viene mal armado')
  const id = typeof c.id === 'string' ? c.id.trim() : typeof c.id === 'number' ? String(c.id) : ''
  if (!id || id.length > 100) return falla('ENTRADA_INVALIDA', 'Falta el id de la entrega', 'id')
  if (esDeEnvios(id)) return falla('ENTRADA_INVALIDA', `El id de la entrega no puede empezar con «${PREFIJO_ENVIOS}»`, 'id')
  if (!TIENDAS[c.tienda]) return falla('ENTRADA_INVALIDA', 'Tienda inválida', 'tienda')
  const pedido = Number(c.pedido)
  if (!Number.isSafeInteger(pedido) || pedido <= 0) return falla('ENTRADA_INVALIDA', 'Falta el número de pedido', 'pedido')
  if (!FORMAS.includes(c.forma_pago)) return falla('ENTRADA_INVALIDA', 'La forma de pago es efectivo, transferencia, ya_pagado o partido', 'forma_pago')
  let monto = null
  let pagos = null
  if (c.forma_pago === 'partido') {
    const ps = Array.isArray(c.pagos) ? c.pagos : []
    const formas = ps.map((p) => p?.forma).sort().join(',')
    if (ps.length !== 2 || formas !== 'efectivo,transferencia') return falla('ENTRADA_INVALIDA', 'El pago en dos partes es un efectivo y una transferencia', 'pagos')
    pagos = ps.map((p) => ({ forma: p.forma, monto: Number(p.monto) }))
    if (pagos.some((p) => !Number.isFinite(p.monto) || !(p.monto > 0))) return falla('ENTRADA_INVALIDA', 'Cada parte lleva su monto, mayor a 0', 'pagos')
    pagos = pagos.map((p) => ({ ...p, monto: pesos(p.monto) }))
    monto = pesos(pagos.reduce((a, p) => a + p.monto, 0))
  } else if (c.monto != null && c.monto !== '') {
    monto = Number(c.monto)
    if (!Number.isFinite(monto) || monto < 0) return falla('ENTRADA_INVALIDA', 'El monto no es un número', 'monto')
  }
  const entrego = typeof c.entrego === 'string' ? c.entrego.trim() : ''
  if (!entrego || entrego.length > 100) return falla('ENTRADA_INVALIDA', 'Falta quién entregó', 'entrego')
  const t = Date.parse(c.fecha)
  if (!Number.isFinite(t)) return falla('ENTRADA_INVALIDA', 'La fecha no es válida', 'fecha')
  if (t > ahoraMs + DIA_MS) return falla('ENTRADA_INVALIDA', 'La fecha es del futuro', 'fecha')
  return { ok: true, entrega: { id, tienda: c.tienda, pedido, forma_pago: c.forma_pago, monto, ...(pagos ? { pagos } : {}), entrego, fecha: new Date(t).toISOString() } }
}

/**
 * La entrega que arma ENVÍOS (monitor) cuando el cadete deja el pedido: el mismo objeto que da `leerEntrega`, con id `envios:<id>`.
 * `cobrado` es el de `envios_reparto`: `false` = le transfirieron al local; `true` o `null` (nadie dijo nada) = cobró el cadete
 * (regla de Envíos, 17-ago). Puro. @returns {{ ok: true, entrega: object } | { ok: false, error: object }}
 */
export function entregaDeEnvios({ id, tienda, pedido, cobrado, monto, cadete, fecha }) {
  const envio = String(id ?? '').trim()
  if (!envio || envio.length > 90) return falla('ENTRADA_INVALIDA', 'Falta el id del envío', 'id')
  if (!TIENDAS[tienda]) return falla('ENTRADA_INVALIDA', 'Tienda inválida', 'tienda')
  const n = Number(String(pedido ?? '').replace(/^#/, ''))
  if (!Number.isSafeInteger(n) || n <= 0) return falla('ENTRADA_INVALIDA', 'Falta el número de pedido', 'pedido')
  const m = monto == null || monto === '' ? null : Number(monto)
  if (m != null && !(Number.isFinite(m) && m >= 0)) return falla('ENTRADA_INVALIDA', 'El monto no es un número', 'monto')
  const t = Date.parse(fecha)
  if (!Number.isFinite(t)) return falla('ENTRADA_INVALIDA', 'La fecha no es válida', 'fecha')
  const quien = typeof cadete === 'string' && cadete.trim() ? cadete.trim().slice(0, 100) : 'cadete'
  return { ok: true, entrega: { id: `${PREFIJO_ENVIOS}${envio}`, tienda, pedido: n, forma_pago: cobrado === false ? 'transferencia' : 'efectivo', monto: m == null ? null : pesos(m), entrego: quien, fecha: new Date(t).toISOString() } }
}

/**
 * Qué hacer con la entrega de ESTE pedido. Puro.
 * @param {{ orden: object|null, entrega: ReturnType<typeof leerEntrega> extends infer R ? any : never, venta: { id: string, estado: string }|null, pendiente?: number }} p
 *   `pendiente`: lo que falta de la diferencia de un cambio de producto (0 = nada).
 * @returns {{ rechazo: { codigo: string, mensaje: string } } | { cobrar: boolean, diferencia?: boolean, motivo?: string, ordenCobrada?: object, resultado: string, avisos: string[] }}
 */
export function planEntrega({ orden, entrega, venta, pendiente = 0 }) {
  if (!orden) return { rechazo: { codigo: 'PEDIDO_DESCONOCIDO', mensaje: `El ERP todavía no tiene el pedido #${entrega.pedido}` } }
  if (orden.status === 'cancelled' || ANULA_VENTA.has(orden.payment_status)) return { rechazo: { codigo: 'PEDIDO_CANCELADO', mensaje: `El pedido #${entrega.pedido} está cancelado o devuelto` } }
  if (venta && pendiente > 0) return planDiferencia(entrega, pendiente)
  const avisos = []
  if (entrega.monto != null && Math.abs(pesos(entrega.monto) - pesos(orden.total)) > 1 && entrega.forma_pago !== 'ya_pagado') avisos.push('MONTO_DISTINTO')
  const pagaTN = (PAGADA.has(orden.payment_status) || devueltoEnParte(orden)) && !!orden.pagada_en
  if (venta) {
    if (entrega.forma_pago !== 'ya_pagado') avisos.push('YA_TENIA_COBRO')
    return { cobrar: false, resultado: 'ya_tenia', avisos }
  }
  if (entrega.forma_pago === 'ya_pagado') {
    if (!pagaTN) avisos.push('YA_PAGADO_SIN_PAGO_EN_TN')
    return { cobrar: false, resultado: 'no_corresponde', avisos }
  }
  if (pagaTN) return { cobrar: false, resultado: 'no_corresponde', avisos: [...avisos, 'PAGADO_EN_TN'] } // la venta la crea el camino de TN, con el medio de TN
  // En dos partes, la suma TIENE que ser el pedido: ⛔ se sabe cuál de las dos está mal ⇒ queda pendiente y se dice.
  if (entrega.forma_pago === 'partido' && Math.abs(pesos(entrega.monto) - pesos(orden.total)) > 1) {
    return { cobrar: false, resultado: 'pendiente', motivo: `partido_no_suma: ${pesos(entrega.monto)} de ${pesos(orden.total)}`, avisos }
  }
  // Sin pagar y cobrado al entregar: la venta nace AHORA, con el medio que apretaron.
  // En dos partes, la venta nace con el efectivo y `cobrar` le pone las dos partes.
  const forma = entrega.forma_pago === 'partido' ? 'efectivo' : entrega.forma_pago
  const ordenCobrada = { ...orden, payment_status: 'paid', pagada_en: entrega.fecha, gateway: GATEWAY[forma], medio: forma }
  return { cobrar: true, ordenCobrada, resultado: 'registrada', avisos }
}

/** La entrega de un pedido que ya tiene su venta pero debe la diferencia de un cambio. Puro. */
function planDiferencia(entrega, pendiente) {
  if (entrega.forma_pago === 'ya_pagado') return { cobrar: false, resultado: 'ya_tenia', avisos: ['DIFERENCIA_SIN_COBRAR'] }
  const otro = entrega.monto != null && Math.abs(pesos(entrega.monto) - pesos(pendiente)) > 1
  if (esDeEnvios(entrega.id) && (entrega.monto == null || otro)) return { cobrar: false, resultado: 'ya_tenia', avisos: ['YA_TENIA_COBRO', 'DIFERENCIA_SIN_COBRAR'] }
  if (entrega.forma_pago === 'partido' && otro) return { cobrar: false, resultado: 'pendiente', motivo: `partido_no_suma: ${pesos(entrega.monto)} de ${pesos(pendiente)}`, avisos: ['MONTO_DISTINTO'] }
  return { cobrar: false, diferencia: true, resultado: 'registrada', avisos: otro ? ['MONTO_DISTINTO'] : [] }
}

const q = async (conexion, sql, p = []) => (await conexion.query(sql, p)).rows
const dbDe = (conexion) => ({ q: (s, p = []) => q(conexion, s, p), run: async (s, p = []) => (await conexion.query(s, p)).rowCount })

async function cargarOrden(conexion, tienda, numero) {
  const db = dbDe(conexion)
  const [f] = await db.q('select tn_id from tn_orden where tienda = $1 and numero = $2', [tienda, numero])
  if (!f) return null
  return (await cargarOrdenesPorId(db, tienda, [Number(f.tn_id)]))[0] ?? null
}

async function ventaDe(conexion, tienda, tnId) {
  const [v] = await q(conexion, `select id, estado from venta where origen = 'tn' and origen_ref = $1`, [`${tienda}:${tnId}`])
  return v && v.estado !== 'anulada' ? v : null
}

/** Crea la venta del cobro. @returns {Promise<{ resultado: 'registrada'|'pendiente', venta_id?: string, motivo?: string }>} */
async function cobrar(conexion, entrega, ordenCobrada) {
  const plan = await planDe(dbDe(conexion), entrega.tienda, [ordenCobrada])
  const salto = Object.keys(plan.saltadas).find((k) => plan.saltadas[k].length)
  if (salto) return { resultado: 'pendiente', motivo: salto }
  const e = plan.registrar[0]
  if (!e) return { resultado: 'pendiente', motivo: 'sin_venta' } // otra con esa clave ya está: ⛔ se duplica
  const deEnvios = esDeEnvios(entrega.id)
  e.usuario = `${deEnvios ? 'envios' : 'logistica'}:${entrega.entrego}`
  if (deEnvios && entrega.forma_pago === 'efectivo') {
    const [c] = await q(conexion, 'select id from cuenta_cobro where marca = $1 and nombre = $2 and activa is not false', [entrega.tienda, CUENTA_CADETE])
    if (!c) return { resultado: 'pendiente', motivo: 'sin_cuenta_cadete' }
    e.pagos = [{ cuenta: c.id, monto: e.total, tipo_pago: null }]
  }
  if (entrega.forma_pago === 'partido') {
    const cuentas = await q(conexion, 'select id, nombre, medio, activa from cuenta_cobro where marca = $1', [entrega.tienda])
    const partes = []
    for (const p of entrega.pagos) {
      const cuenta = cuentaDeGateway(entrega.tienda, GATEWAY[p.forma], cuentas)
      if (!cuenta) return { resultado: 'pendiente', motivo: 'cuenta_desconocida' }
      partes.push({ cuenta: cuenta.id, monto: p.monto, tipo_pago: null })
    }
    // Lo que Logística cobró suma el pedido (`planEntrega` lo frena si no): el centavo de redondeo va a la transferencia.
    const dif = pesos(e.total - partes.reduce((a, p) => a + p.monto, 0))
    partes[partes.length - 1].monto = pesos(partes[partes.length - 1].monto + dif)
    e.pagos = partes
  }
  const porVerificar = entrega.forma_pago === 'transferencia' || entrega.forma_pago === 'partido'
  e.detalle = { ...e.detalle, tn: { ...e.detalle.tn, cobro_en: deEnvios ? 'envios' : 'logistica' }, entrega: { id: entrega.id, forma_pago: entrega.forma_pago, entrego: entrega.entrego, fecha: entrega.fecha, ...(entrega.pagos ? { pagos: entrega.pagos } : {}), ...(porVerificar ? { por_verificar: true } : {}) } }
  const r = await registrarVenta(conexion, e)
  if (!r.ok) return { resultado: 'pendiente', motivo: `${r.error.codigo}: ${r.error.mensaje}`.slice(0, 300) }
  return { resultado: 'registrada', venta_id: r.venta?.id ?? r.venta_id ?? null }
}

const FORMA_DIFERENCIA = { efectivo: 'Efectivo', transferencia: 'Transferencia' }

/** Registra la diferencia de un cambio que se cobró al entregar, en la venta que ya está. `ref` = la entrega ⇒ ⛔ se duplica. */
async function cobrarLaDiferencia(conexion, entrega, venta, pendiente) {
  const deEnvios = esDeEnvios(entrega.id)
  const partes = (entrega.forma_pago === 'partido' ? entrega.pagos : [{ forma: entrega.forma_pago, monto: pendiente }]).map((p) => ({ forma: FORMA_DIFERENCIA[p.forma], monto: p.monto }))
  if (deEnvios && entrega.forma_pago === 'efectivo') {
    const [c] = await q(conexion, 'select id::text from cuenta_cobro where marca = $1 and nombre = $2 and activa is not false', [entrega.tienda, CUENTA_CADETE])
    if (!c) return { resultado: 'pendiente', venta_id: venta.id, motivo: 'sin_cuenta_cadete' }
    partes[0].cuenta = c.id
  }
  const r = await cobrarDiferenciaEntrega(conexion, { venta_id: venta.id, partes, en: entrega.fecha, entrega: entrega.id, usuario: `${deEnvios ? 'envios' : 'logistica'}:${entrega.entrego}`.slice(0, 100), ref: `entrega:${entrega.id}`.slice(0, 115) })
  if (!r.ok) return { resultado: 'pendiente', venta_id: venta.id, motivo: `${r.error.codigo}: ${r.error.mensaje}`.slice(0, 300) }
  return { resultado: 'registrada', venta_id: venta.id, motivo: null }
}

const pendienteDe = async (conexion, venta) => (venta ? Math.max((await diferenciaDe(conexion, { venta_id: venta.id }))?.pendiente ?? 0, 0) : 0)

/**
 * Una entrega de Logística: la anota y, si corresponde, crea la venta del cobro. Idempotente por `id`.
 * @param {{ conexion: import('pg').Client, entrega: any }} p  `conexion` SIN transacción abierta; `entrega` ya pasó por `leerEntrega`
 * @returns {Promise<{ ok: true, ya: boolean, resultado: string, venta_id: string|null, motivo: string|null, avisos: string[] } | { ok: false, error: object }>}
 */
export async function procesarEntrega({ conexion, entrega }) {
  const [m] = await q(conexion, 'select empresa_id from marca where id = $1', [entrega.tienda])
  if (!m) return falla('ENTRADA_INVALIDA', 'Tienda sin marca en esta base', 'tienda')
  const [prev] = await q(conexion, 'select avisos from entrega where empresa_id = $1 and id = $2', [m.empresa_id, entrega.id])
  if (prev) {
    const [c] = await q(conexion, 'select resultado, venta_id, motivo from entrega_cobro where empresa_id = $1 and entrega_id = $2 order by creada_en desc limit 1', [m.empresa_id, entrega.id])
    return { ok: true, ya: true, resultado: c?.resultado ?? 'no_corresponde', venta_id: c?.venta_id ?? null, motivo: c?.motivo ?? null, avisos: prev.avisos ?? [] }
  }
  const orden = await cargarOrden(conexion, entrega.tienda, entrega.pedido)
  const venta = orden ? await ventaDe(conexion, entrega.tienda, orden.tn_id) : null
  const pendiente = await pendienteDe(conexion, venta)
  const plan = planEntrega({ orden, entrega, venta, pendiente })
  if (plan.rechazo) return { ok: false, error: plan.rechazo }
  let cobro = { resultado: plan.resultado, venta_id: venta?.id ?? null, motivo: plan.motivo ?? null }
  if (plan.cobrar) cobro = { motivo: null, venta_id: null, ...(await cobrar(conexion, entrega, plan.ordenCobrada)) }
  else if (plan.diferencia) cobro = await cobrarLaDiferencia(conexion, entrega, venta, pendiente)
  const insertada = (await conexion.query(
    `insert into entrega (empresa_id, id, marca, tn_id, numero, forma_pago, monto, entrego, entregada_en, avisos, pagos)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) on conflict (empresa_id, id) do nothing`,
    [m.empresa_id, entrega.id, entrega.tienda, orden.tn_id, entrega.pedido, entrega.forma_pago, entrega.monto, entrega.entrego, entrega.fecha, JSON.stringify(plan.avisos), entrega.pagos ? JSON.stringify(entrega.pagos) : null],
  )).rowCount
  if (insertada) {
    await conexion.query(
      `insert into entrega_cobro (empresa_id, entrega_id, venta_id, resultado, motivo) values ($1, $2, $3, $4, $5)`,
      [m.empresa_id, entrega.id, cobro.venta_id, cobro.resultado, cobro.motivo],
    )
  }
  return { ok: true, ya: !insertada, resultado: cobro.resultado, venta_id: cobro.venta_id, motivo: cobro.motivo, avisos: plan.avisos }
}

/**
 * Vuelve a intentar el cobro de las entregas que quedaron PENDIENTES (se arregló la cuenta, la rutas, la variante…).
 * @returns {Promise<{ revisadas: number, registradas: number, siguen: Array<{ id: string, motivo: string|null }> }>}
 */
export async function reintentarEntregas({ conexion, tienda }) {
  const pend = await q(
    conexion,
    `select e.empresa_id, e.id, e.marca as tienda, e.numero, e.forma_pago, e.monto::float as monto, e.pagos, e.entrego, e.entregada_en
       from entrega e join marca m on m.id = e.marca
      where e.marca = $1 and e.forma_pago <> 'ya_pagado'
        and (select resultado from entrega_cobro c where c.empresa_id = e.empresa_id and c.entrega_id = e.id order by creada_en desc limit 1) = 'pendiente'
      order by e.entregada_en`,
    [tienda],
  )
  let registradas = 0
  const siguen = []
  for (const p of pend) {
    const entrega = { id: p.id, tienda: p.tienda, pedido: Number(p.numero), forma_pago: p.forma_pago, monto: p.monto, ...(p.pagos ? { pagos: p.pagos } : {}), entrego: p.entrego, fecha: new Date(p.entregada_en).toISOString() }
    const orden = await cargarOrden(conexion, tienda, entrega.pedido)
    const venta = orden ? await ventaDe(conexion, tienda, orden.tn_id) : null
    const pendiente = await pendienteDe(conexion, venta)
    const plan = planEntrega({ orden, entrega, venta, pendiente })
    if (plan.rechazo) { siguen.push({ id: p.id, motivo: plan.rechazo.codigo }); continue }
    const cobro = plan.cobrar ? await cobrar(conexion, entrega, plan.ordenCobrada) : plan.diferencia ? await cobrarLaDiferencia(conexion, entrega, venta, pendiente) : { resultado: plan.resultado, venta_id: venta?.id ?? null, motivo: plan.motivo ?? null }
    if (cobro.resultado === 'pendiente') { siguen.push({ id: p.id, motivo: cobro.motivo ?? null }); continue }
    await conexion.query(
      `insert into entrega_cobro (empresa_id, entrega_id, venta_id, resultado, motivo) values ($1, $2, $3, $4, $5)`,
      [p.empresa_id, p.id, cobro.venta_id ?? null, cobro.resultado, null],
    )
    if (cobro.resultado === 'registrada') registradas++
  }
  return { revisadas: pend.length, registradas, siguen }
}

/** Las cuentas con las que se cobra un pedido desde Areben Gestión: plata que entra (⛔ saldo, cuenta corriente, contraentrega ni cheque). */
export const MEDIOS_COBRO_PEDIDO = ['efectivo', 'transferencia', 'debito', 'credito', 'otro']

/**
 * COBRAR UN PEDIDO SIN PAGAR DESDE AREBEN GESTIÓN (Bruno 2-dic, Ventas › el $ de la fila abre «Cobros»: «que se pueda cobrar
 * y aplique el cobro en la venta y se seleccione la cuenta»). Caso que lo pidió: Stunned #168, retira en el local y paga en
 * efectivo sin el envío.
 *   - La venta nace AHORA (el instante del cobro), con la MISMA regla que el pedido pagado en TN (`planDe`): con esa clave
 *     ⛔ se duplica si después alguien marca «pagado» en TN, y Logística lo ve pagado (`lib/ext/cobro.mjs`).
 *   - La CUENTA la elige quien cobra (⛔ se deduce del medio de TN). El MONTO es el del pedido (como la entrega, ⛔ se tipea);
 *     con `sinEnvio` («Retira en el local · sin envío») es el del pedido MENOS su envío, y el envío sacado queda en `detalle`.
 *   - Nace en el instante del cobro ⇒ el efectivo entra al cierre de la caja del local (`cobrosERPDelTurno` del monitor;
 *     Bruno 2-dic: «sí, entra al cierre»).
 *   - Lo que se rechaza: pedido desconocido, cancelado o devuelto, ya pagado en TN, ya con venta, y una cuenta que no es de la
 *     marca o no es plata que entra. Reintentar con el MISMO `ref` devuelve la venta que ya nació (⛔ otra).
 * @param {{ conexion: import('pg').Client, tienda: string, pedido: number, cuenta: string, sinEnvio?: boolean, usuario: string, ref: string, ahora?: Date }} p
 *   `conexion` SIN transacción abierta: `registrarVenta` maneja la suya.
 * @returns {Promise<{ ok: true, ya: boolean, venta_id: string, numero: number|null, total: number } | { ok: false, error: object }>}
 */
export async function cobrarPedidoTN({ conexion, tienda, pedido, cuenta, sinEnvio = false, usuario, ref, ahora = new Date() }) {
  if (!TIENDAS[tienda]) return falla('ENTRADA_INVALIDA', 'Tienda inválida', 'tienda')
  const numero = Number(pedido)
  if (!Number.isSafeInteger(numero) || numero <= 0) return falla('ENTRADA_INVALIDA', 'Falta el número de pedido', 'pedido')
  if (typeof cuenta !== 'string' || !cuenta.trim()) return falla('ENTRADA_INVALIDA', 'Falta la cuenta', 'cuenta')
  const quien = typeof usuario === 'string' ? usuario.trim() : ''
  if (!quien || quien.length > 100) return falla('ENTRADA_INVALIDA', 'Falta quién cobra', 'usuario')
  const clave = typeof ref === 'string' ? ref.trim() : ''
  if (!clave || clave.length > 100) return falla('ENTRADA_INVALIDA', 'Falta la clave del cobro', 'ref')

  const orden = await cargarOrden(conexion, tienda, numero)
  if (!orden) return falla('PEDIDO_DESCONOCIDO', `El ERP todavía no tiene el pedido #${numero}`)
  if (orden.status === 'cancelled' || DEVUELTA.has(orden.payment_status)) return falla('PEDIDO_CANCELADO', `El pedido #${numero} está cancelado o devuelto`)
  const [ya] = await q(conexion, `select id, numero, total::float as total, estado, detalle from venta where origen = 'tn' and origen_ref = $1 and estado <> 'anulada'`, [`${tienda}:${orden.tn_id}`])
  if (ya) {
    if (ya.detalle?.cobro_erp?.ref === clave) return { ok: true, ya: true, venta_id: ya.id, numero: ya.numero == null ? null : Number(ya.numero), total: ya.total }
    return falla('YA_COBRADO', `El pedido #${numero} ya tiene su venta`)
  }
  if (PAGADA.has(orden.payment_status)) return falla('PAGADO_EN_TN', `El pedido #${numero} ya está pagado en Tienda Nube`)
  const [c] = await q(conexion, 'select id, medio, activa from cuenta_cobro where id::text = $1 and marca = $2', [cuenta.trim(), tienda])
  if (!c || c.activa === false || !MEDIOS_COBRO_PEDIDO.includes(c.medio)) return falla('CUENTA_DESCONOCIDA', 'Esa cuenta no cobra pedidos de esta marca', 'cuenta')

  const cuando = ahora.toISOString()
  const plan = await planDe(dbDe(conexion), tienda, [{ ...orden, payment_status: 'paid', pagada_en: cuando, cuenta_cobro_id: c.id }])
  const salto = Object.keys(plan.saltadas).find((k) => plan.saltadas[k].length)
  if (salto) return falla('NO_SE_PUEDE_REGISTRAR', `El pedido #${numero} no se puede registrar: ${salto}`)
  const e = plan.registrar[0]
  if (!e) return falla('YA_COBRADO', `El pedido #${numero} ya tiene su venta`)
  const envio = pesos(orden.envio || 0)
  const saca = !!sinEnvio && envio > 0
  if (saca) {
    e.total = pesos(e.total - envio)
    e.pagos = e.pagos.map((p) => ({ ...p, monto: e.total }))
  }
  e.usuario = quien
  e.ocurrida_en = cuando
  e.detalle = {
    ...e.detalle,
    tn: { ...e.detalle.tn, cobro_en: 'erp', ...(saca ? { envio: 0, envio_sacado: envio } : {}) },
    cobro_erp: { ref: clave, usuario: quien, ...(sinEnvio ? { retira_local: true } : {}) },
  }
  const r = await registrarVenta(conexion, e)
  if (!r.ok) return r
  const id = r.venta?.id ?? r.venta_id
  const [v] = await q(conexion, 'select numero from venta where id = $1', [id])
  return { ok: true, ya: false, venta_id: id, numero: v?.numero == null ? null : Number(v.numero), total: e.total }
}
