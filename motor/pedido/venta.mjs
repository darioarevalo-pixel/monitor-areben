/**
 * El PEDIDO MAYORISTA dentro del ERP (plan «BDI directo al ERP», paso 3; pedido de Darío §2-§3; sql/064).
 *
 * 🔑 Bruno (30-oct): el pedido mayorista funciona como un pedido de TN — entra y RESERVA stock. En el motor eso es una
 * VENTA `origen 'mayorista'`, `origen_ref 'pedido:<clave>'` (⛔ choca con `gn:<id>` de la copia de GN) con TODO A CUENTA
 * («Cuenta corriente», `autoriza: { motivo: 'pedido' }`): la venta mueve el libro (la reserva) y lo que debe vive en la
 * cuenta corriente del cliente, donde los pagos se IMPUTAN al pedido (`registrarPagoACuenta`). Así el estado del pago
 * sale de lo que ya existe: Pagado / Pagó una parte (falta $X) / Sin pagar = lo pendiente de esa compra.
 * 🔄 (Bruno 30-oct, pedido de Darío §3) «Mandar a preparar» lo decide Darío A MANO, esté pago o no; el FRENO va en el
 * DESPACHO: sin pagar + cliente sin cuenta corriente ⇒ Logística lo manda a «Pendiente de pago» (`zonaDeDespacho`).
 * Se cambia hasta que se DESPACHA (Bruno 18-nov; antes, hasta que el depósito empezaba a escanear): cambiar = CORREGIR la venta
 * con el MISMO número (`corregirPedidoDentro`, sql/090; antes `reemplazarVenta`, que la anulaba y hacía otra). Con el depósito ya
 * armando, lo que baja es un FALTANTE (ajuste «Faltante o robo» aplicado en el acto) salvo lo que vuelve al estante (`vuelven`).
 * El que se cae ⇒ `anularVenta` (suelta la reserva; lo que ya pagó queda a favor en su cuenta).
 * ❓ (plan 1b) la reserva del mayorista ⛔ vence sola (la de TN, 15 días): se suelta A MANO, anulando.
 *
 * Interruptor: el corte de la marca o `VENTA_MAYORISTA_REAL` (`ventaMayoristaReal`, `lib/llave-corte.mjs`): apagado ⇒ PRUEBA (⛔ mueve el libro). Mientras GN
 * viva, el monitor ⛔ llama nada de esto (409): la venta mayorista la sigue registrando la copia de GN (`bin/mayorista.mjs`).
 *
 * Las funciones con `db` reciben un cliente pg CONECTADO y sin transacción (como `registrarVenta`, que abre la suya).
 * Devuelven `{ ok: true, … }` o `{ ok: false, error }`.
 */
import { anularVenta, registrarVenta } from '../venta/registrar.mjs'
import { corregirPedidoDentro } from '../venta/correccion.mjs'
import { redondear } from '../venta/redondeo.mjs'
import { redondeoDe } from '../venta/redondeo-db.mjs'
import { pendienteDeVentas } from '../cuenta/cuenta.mjs'
import { cambiarClienteDeCompra, creditoDe, cuentaBloqueada } from '../cuenta/libro.mjs'
import { leerCortes, ventaMayoristaReal } from '../llave-corte.mjs'
import { reservadoOnlineDe } from '../tn/armado.mjs'
import { faltaBajar } from './apartado.mjs'
import { publicarSiEstaCompleto, estaCompleto } from './camino.mjs'
import { bajasDeReparto, compensar, DEPOSITO_PREPARA, DEPOSITOS_REPARTO, EN_CAMINO, moverEnReparto, porVariante, repartir, reparte } from './reparto.mjs'
import { guardarAjuste } from '../stock/ajuste.mjs'
import { clientePorWhatsapp, esFichaSinCliente, FICHA_SIN_CLIENTE, fichaSinCliente, NOMBRE_FICHA_SIN_CLIENTE } from '../venta/cliente.mjs'

const q = async (db, sql, p = []) => (await db.query(sql, p)).rows
const pesos = (x) => Math.round(Number(x) * 100) / 100
const falla = (codigo, mensaje, campo) => ({ ok: false, error: campo ? { codigo, mensaje, campo } : { codigo, mensaje } })
const texto = (x) => (typeof x === 'string' && x.trim() ? x.trim() : null)
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Medido 15-oct (GN, 60 d): la mayorista sale del Depósito Minorista (216/217). El pedido trae el suyo si el catálogo lo mandó. */
/** 🔑 Stunned sale de las DOS (Bruno 28-dic): el `local` es sólo el de la cabecera de la venta; de dónde sale cada unidad lo dice `pedido_mayorista.reparto`. */
export const DEPOSITO_MAYORISTA = { bdi: 'deposito_minorista', stunned: 'local' }

/** 🔑 La llave «el pedido mayorista del ERP es venta REAL»: el corte de la marca (`erp_corte`) o `VENTA_MAYORISTA_REAL` a mano
 * (`lib/llave-corte.mjs`, Bruno 1-nov). La variable sola se re-exporta por compatibilidad (tests y puertas viejas). */
export { ventaMayoristaRealEn } from '../llave-corte.mjs'

/** `pedido:<clave>` (o `pedido:<id>` si entró sin clave, el de antes de la 033); la versión `n` > 1 de un pedido cambiado lleva `:<n>`. */
export function origenRefPedido(p, n = 1) {
  const base = `pedido:${p.clave ?? p.id}`
  return n > 1 ? `${base}:${n}` : base
}

/** Darío §4 (Bruno 31-oct): si le faltan $1.000 o menos, el pedido se ve «Pagado» — ⛔ se perdona, sigue debiéndose en la cuenta. */
export const TOLERANCIA_PAGO = 1000

/**
 * El estado del pago del pedido (Darío §3-§4), de lo que su compra DEBE en la cuenta corriente.
 * Con `falta` ≤ `TOLERANCIA_PAGO` (y algo pagado) es «pagado» con `tolerado: true` y la `falta` REAL: lo que falta queda
 * en la cuenta («es como una cuenta», Bruno 31-oct) y la pantalla lo puede decir.
 * @param {{ total: number, pendiente: number }} p
 * @returns {{ estado: 'pagado'|'parcial'|'sin_pagar', falta: number, pagado: number, tolerado?: true }}
 */
export function estadoDePago({ total, pendiente }) {
  const t = pesos(total), falta = Math.max(0, pesos(pendiente))
  const pagado = pesos(t - falta)
  if (falta < 0.5) return { estado: 'pagado', falta: 0, pagado: t }
  if (pagado < 0.5) return { estado: 'sin_pagar', falta, pagado: 0 }
  if (falta <= TOLERANCIA_PAGO) return { estado: 'pagado', falta, pagado, tolerado: true }
  return { estado: 'parcial', falta, pagado }
}

/**
 * A qué zona lo manda Logística al terminar de armarlo (Darío §3): sin pagar del todo y SIN cuenta corriente ⇒
 * «Pendiente de pago»; el resto ⇒ «Despacho». Son los dos datos que el ERP le pasa a Logística (con Ger).
 * @param {{ pago: { estado: string }, cuentaHabilitada: boolean }} p @returns {'despacho'|'pendiente_pago'}
 */
export function zonaDeDespacho({ pago, cuentaHabilitada }) {
  return pago.estado === 'pagado' || cuentaHabilitada ? 'despacho' : 'pendiente_pago'
}

const claveVar = (l) => `${Number(l.product_id)}:${Number(l.size_id)}`

/**
 * Los renglones CAMBIADOS (Darío §2: cambiar cantidades, sacar y agregar). Puro.
 * El precio: el que ya tenía ese renglón en el pedido (lo que se le prometió); el AGREGADO, el de la lista `mayorista`
 * vigente (`precios`: Map product_id → precio). Cantidad 0 = se saca. Sin renglones ⇒ ⛔ (eso es anular).
 * 🔑 `precio` en el renglón pedido (Darío 18-nov) MANDA, en uno nuevo o en uno que ya estaba: el precio de la tienda
 * (pack, oferta, descuento por monto que aparece o se va) o el precio a mano. Lo decide la PUERTA (el monitor, del lado del
 * servidor), ⛔ el navegador: este motor no conoce las reglas de la tienda ni quién puede poner precio a mano.
 * @param {Array<{product_id, size_id, cantidad, precio}>} actuales  @param {Array<{product_id, size_id, cantidad, precio?}>} pedidas
 * @param {Map<number, number>} precios
 */
export function lineasCambiadas(actuales, pedidas, precios) {
  if (!Array.isArray(pedidas)) return falla('ENTRADA_INVALIDA', 'Faltan los renglones', 'lineas')
  const previo = new Map(actuales.map((l) => [claveVar(l), pesos(l.precio)]))
  const vistas = new Set()
  const lineas = []
  for (const [i, l] of pedidas.entries()) {
    const product_id = Number(l?.product_id), size_id = Number(l?.size_id), cantidad = Number(l?.cantidad)
    if (!Number.isSafeInteger(product_id) || product_id <= 0 || !Number.isSafeInteger(size_id) || size_id <= 0) return falla('ENTRADA_INVALIDA', 'Un renglón sin producto o sin talle', `lineas[${i}]`)
    if (!Number.isInteger(cantidad) || cantidad < 0) return falla('ENTRADA_INVALIDA', 'La cantidad es un número entero', `lineas[${i}].cantidad`)
    const k = claveVar({ product_id, size_id })
    if (vistas.has(k)) return falla('ENTRADA_INVALIDA', 'Un talle aparece dos veces', `lineas[${i}]`)
    vistas.add(k)
    if (cantidad === 0) continue
    const dado = l?.precio == null || l.precio === '' ? null : Number(l.precio)
    if (dado != null && !(Number.isFinite(dado) && dado > 0)) return falla('ENTRADA_INVALIDA', 'El precio es un monto mayor a 0', `lineas[${i}].precio`)
    const precio = dado != null ? pesos(dado) : previo.get(k) ?? (precios.has(product_id) ? pesos(precios.get(product_id)) : null)
    if (precio == null) return falla('SIN_PRECIO', `El producto ${product_id} no tiene precio mayorista cargado`, `lineas[${i}]`)
    lineas.push({ product_id, size_id, cantidad, precio })
  }
  if (!lineas.length) return falla('SIN_RENGLONES', 'El pedido quedaría vacío: para eso se anula', 'lineas')
  return { ok: true, lineas }
}

/** Los mismos renglones (producto, talle, cantidad y precio), sin importar el orden. */
export const mismasLineas = (a, b) => {
  const f = (ls) => ls.map((l) => `${claveVar(l)}:${Number(l.cantidad)}:${pesos(l.precio).toFixed(2)}`).sort().join('|')
  return f(a) === f(b)
}

/** El envío que paga el cliente (sql/084): un monto > 0 o 0. */
export const envioDe = (p) => (p?.envio != null && Number(p.envio) > 0 ? pesos(p.envio) : 0)

/**
 * La venta del pedido para `registrarVenta`. Puro.
 * @param {{ pedido: object, lineas: any[], total: number, cliente_id: string, cuenta: string, usuario: string, real: boolean, n?: number }} p
 */
export function ventaDePedido({ pedido, lineas, total, cliente_id, cuenta, usuario, real, n = 1 }) {
  const ls = lineas.map((l) => ({ product_id: Number(l.product_id), size_id: Number(l.size_id), cantidad: Number(l.cantidad), precio: pesos(l.precio),
    descuento: 0, rebaja: 0, importe: pesos(Number(l.precio) * Number(l.cantidad)) }))
  const subtotal = pesos(ls.reduce((s, l) => s + l.importe, 0))
  const t = pesos(total)
  // El envío (sql/084) va DENTRO del total, como en la venta de TN (`detalle.envio`); el ajuste es sólo el del redondeo.
  const envio = envioDe(pedido)
  const conEnvio = envio ? { envio, ...(texto(pedido.transporte) ? { transporte: texto(pedido.transporte) } : {}) } : {}
  return {
    origen: 'mayorista', origen_ref: origenRefPedido(pedido, n), marca: pedido.marca, canal: 'mayorista',
    deposito: pedido.deposito ?? DEPOSITO_MAYORISTA[pedido.marca], usuario, prueba: !real,
    ocurrida_en: new Date(pedido.recibido_en).toISOString(), cliente_id, lineas: ls, subtotal, total: t,
    pagos: [{ cuenta, monto: t }], autoriza: { motivo: 'pedido', usuario },
    // 🔑 Darío/Bruno 9-dic (ítem 847): la venta del pedido APARTA y ⛔ baja el libro; el Físico baja cuando el pedido queda PREPARADO
    // (`bajarAlPreparar`), como la de TN con el armado. Lo apartado lo cuenta `lib/pedido/apartado.mjs`.
    detalle: { pedido_mayorista: pedido.id, pedido_numero: Number(pedido.numero), ajuste: pesos(t - envio - subtotal), ...conEnvio, stock_por_armado: true },
  }
}

// ── Contra la base ───────────────────────────────────────────────────────────────────────────────

async function leerPedido(db, id, { bloquear = false } = {}) {
  if (!UUID.test(String(id ?? ''))) return null
  const [p] = await q(db, `select * from pedido_mayorista where id = $1${bloquear ? ' for update' : ''}`, [id])
  return p ? { ...p, lineas: p.lineas ?? [], numero: Number(p.numero), total: Number(p.total) } : null
}

async function cuentaCorrienteDe(db, marca) {
  const [c] = await q(db, `select id::text from cuenta_cobro where marca = $1 and medio = 'cuenta' and activa`, [marca])
  return c?.id ?? null
}

/** En una transacción: `fn` devuelve el resultado. */
async function enTransaccion(db, fn) {
  await db.query('begin')
  try {
    const r = await fn()
    await db.query('commit')
    return r
  } catch (e) {
    await db.query('rollback').catch(() => {})
    throw e
  }
}

const cambio = (db, p, motivo, usuario, antes, despues = null) => q(db,
  `insert into pedido_mayorista_cambio (empresa_id, pedido_id, motivo, antes, despues, usuario) values ($1, $2, $3, $4::jsonb, $5::jsonb, $6)`,
  [p.empresa_id, p.id, motivo, JSON.stringify(antes), despues == null ? null : JSON.stringify(despues), usuario])

const foto = (p) => ({ total: Number(p.total), unidades: Number(p.unidades), lineas: p.lineas })

/**
 * El pedido ENTRA al ERP: su venta (reserva, todo a cuenta) con el cliente —la empresa— y QUIÉN lo pidió. Idempotente: el
 * pedido que ya tiene venta devuelve esa (`ya`).
 * @param {import('pg').ClientBase} db
 * @param {{ pedido_id: string, cliente_id: string, persona_id?: string|null, usuario: string }} e  @param {{ env?: object }} [op]
 */
export async function entrarPedidoMayorista(db, e, { env = process.env, sinCliente = false } = {}) {
  const usuario = texto(e?.usuario)
  if (!usuario) return falla('ENTRADA_INVALIDA', 'Falta quién lo hace', 'usuario')
  const p = await leerPedido(db, e?.pedido_id)
  if (!p) return falla('NO_ENCONTRADO', 'No está ese pedido', 'pedido_id')
  // 15-nov (Darío): el que entró a «Pedido mayorista» se PASA a su cliente con el mismo verbo («Entrar» desde el chat).
  if (p.venta_id && esFichaSinCliente(p.cliente_id) && !p.anulado_en && UUID.test(String(e.cliente_id ?? '')) && !esFichaSinCliente(e.cliente_id)) {
    return pasarACliente(db, p, e, usuario)
  }
  if (p.venta_id) return { ok: true, ya: true, pedido: { id: p.id, numero: p.numero }, venta_id: p.venta_id }
  if (p.anulado_en) return falla('ANULADO', `El pedido ${p.numero} está anulado`)
  // 16-nov (Darío): el pedido que ya se vendió POR GN (antes del corte) ⛔ entra: sería la misma venta dos veces (pedido 91 = GN 33311).
  if (p.gn_sale_id != null) return falla('VENDIDO_EN_GN', `El pedido ${p.numero} ya se vendió por Gestión Nube (venta ${p.gn_number ?? p.gn_sale_id}): no se entra de nuevo`)
  if (!UUID.test(String(e.cliente_id ?? ''))) return falla('FALTA_CLIENTE', 'Falta el cliente', 'cliente_id')
  if (esFichaSinCliente(e.cliente_id) && !sinCliente) return falla('ENTRADA_INVALIDA', `«${NOMBRE_FICHA_SIN_CLIENTE}» ⛔ se elige a mano: elegí el cliente del pedido`, 'cliente_id')
  const [cli] = await q(db, 'select id::text from cliente where id = $1 and empresa_id = $2', [e.cliente_id, p.empresa_id])
  if (!cli) return falla('FALTA_CLIENTE', 'No está ese cliente', 'cliente_id')
  if (e.persona_id != null) {
    const [w] = UUID.test(String(e.persona_id)) ? await q(db, 'select cliente_id::text from cliente_whatsapp where id = $1', [e.persona_id]) : []
    if (!w || w.cliente_id !== cli.id) return falla('ENTRADA_INVALIDA', 'Esa persona no es de ese cliente', 'persona_id')
  }
  if (p.lineas.some((l) => l.size_id == null)) return falla('SIN_TALLE', `El pedido ${p.numero} tiene un renglón sin talle: hay que cambiarlo antes`, 'lineas')
  const cuenta = await cuentaCorrienteDe(db, p.marca)
  if (!cuenta) return falla('SIN_CUENTA_CORRIENTE', `${p.marca} no tiene la cuenta «Cuenta corriente» (sql/025)`)
  const nueva = ventaDePedido({ pedido: p, lineas: p.lineas, total: p.total, cliente_id: cli.id, cuenta, usuario, real: ventaMayoristaReal(p.marca, await leerCortes(db), env) })
  const r = await registrarVenta(db, nueva)
  if (!r.ok) return r
  // La venta ya quedó (idempotente por `origen_ref`): si esto falla, repetir la toma igual.
  let faltan = []
  const quedo = await enTransaccion(db, async () => {
    const [u] = await q(db, `update pedido_mayorista set venta_id = $2, cliente_id = $3, persona_id = $4 where id = $1 and venta_id is null returning id`,
      [p.id, r.venta.id, cli.id, e.persona_id ?? null])
    if (u && reparte(p.marca)) faltan = (await ponerReparto(db, p, p.lineas)).faltan
    return !!u
  })
  // El aviso de la venta mira UNA ubicación: con reparto, lo que falta es lo que ⛔ hay en ninguna.
  if (reparte(p.marca)) r.avisos = [...(r.avisos ?? []).filter((a) => a.codigo !== 'SIN_STOCK_EN_LIBRO'), ...faltan.map((f) => ({ codigo: 'SIN_STOCK_EN_LIBRO', ...f }))]
  return { ok: true, ya: !quedo, pedido: { id: p.id, numero: p.numero }, venta_id: r.venta.id, venta: r.venta, avisos: r.avisos ?? [] }
}

/**
 * Pasar a su cliente un pedido que entró a la ficha general «Pedido mayorista» (Darío 15-nov). 🔑 Bruno, 16-dic: «se tiene que poder
 * cambiar el cliente sin poder anular venta» (pedido 190) ⇒ es la MISMA venta con el mismo número (era `reemplazarVenta`: anulaba y
 * creaba otra): cambia su cliente, queda en `venta_edicion` y la deuda pasa de una cuenta a la otra. El stock ⛔ se toca.
 * ⛔ si el depósito ya empezó, ni si ya tiene pagos cargados a la ficha general (le quedarían a favor a ella).
 */
async function pasarACliente(db, p0, e, usuario) {
  const [cli] = await q(db, 'select id::text, nombre from cliente where id = $1 and empresa_id = $2', [e.cliente_id, p0.empresa_id])
  if (!cli) return falla('FALTA_CLIENTE', 'No está ese cliente', 'cliente_id')
  if (e.persona_id != null) {
    const [w] = UUID.test(String(e.persona_id)) ? await q(db, 'select cliente_id::text from cliente_whatsapp where id = $1', [e.persona_id]) : []
    if (!w || w.cliente_id !== cli.id) return falla('ENTRADA_INVALIDA', 'Esa persona no es de ese cliente', 'persona_id')
  }
  return enTransaccion(db, async () => {
    const p = await leerPedido(db, p0.id, { bloquear: true })
    if (p.anulado_en) return falla('ANULADO', `El pedido ${p.numero} está anulado`)
    if (!esFichaSinCliente(p.cliente_id)) return { ok: true, ya: true, pedido: { id: p.id, numero: p.numero }, venta_id: p.venta_id }
    if (p.preparacion_en) return falla('EN_PREPARACION', `El depósito ya empezó a armar el pedido ${p.numero}: no se cambia`)
    const [v] = await q(db, 'select id::text, empresa_id, numero, marca, prueba, estado, cliente_id::text from venta where id = $1 for update', [p.venta_id])
    if (v.estado === 'anulada') return falla('ANULADA', `La venta ${Number(v.numero)} está anulada`)
    const [fac] = await q(db, 'select 1 from venta_factura where venta_id = $1 limit 1', [v.id])
    if (fac) return falla('FACTURADA', `La venta ${Number(v.numero)} ya tiene factura: se corrige con una nota de crédito`)
    // Las dos cuentas bloqueadas (siempre en el mismo orden) ANTES de mirar si tiene pagos: un pago a la vez ⛔ se cuela.
    for (const cliente_id of [v.cliente_id, cli.id].sort()) await cuentaBloqueada(db, { cliente_id, marca: v.marca, prueba: v.prueba })
    const { pendientes } = await pendienteDeVentas(db, { venta_ids: [v.id] })
    if (Math.abs(Number(pendientes?.[v.id] ?? 0) - p.total) > 0.01) {
      return falla('TIENE_PAGOS', `El pedido ${p.numero} ya tiene pagos cargados en «${NOMBRE_FICHA_SIN_CLIENTE}»: no se pasa de cliente`)
    }
    const motivo = `Pedido ${p.numero}: pasa de «${NOMBRE_FICHA_SIN_CLIENTE}» a ${cli.nombre}`
    await cambiarClienteDeCompra(db, { venta_id: v.id, de: v.cliente_id, a: cli.id, pedido_id: p.id, motivo, usuario })
    await q(db, 'update venta set cliente_id = $2 where id = $1', [v.id, cli.id])
    await q(db, `insert into venta_edicion (empresa_id, venta_id, campo, antes, despues, usuario) values ($1, $2, 'cliente', $3, $4, $5)`,
      [v.empresa_id, v.id, JSON.stringify({ id: v.cliente_id, nombre: NOMBRE_FICHA_SIN_CLIENTE }), JSON.stringify(cli), usuario])
    await q(db, 'update pedido_mayorista set cliente_id = $2, persona_id = $3, editado_en = now() where id = $1', [p.id, cli.id, e.persona_id ?? null])
    // El motivo `cambio` (la check de la 064): lo que cambió es el CLIENTE, el resto queda igual.
    await cambio(db, p, 'cambio', usuario, { ...foto(p), cliente: NOMBRE_FICHA_SIN_CLIENTE }, { ...foto(p), cliente: cli.nombre, cliente_id: cli.id })
    const [venta] = await q(db, 'select * from venta where id = $1', [v.id])
    return { ok: true, ya: false, paso_de_cliente: true, pedido: { id: p.id, numero: p.numero }, venta_id: v.id, venta: { ...venta, numero: Number(venta.numero) }, avisos: [] }
  })
}

/**
 * El pedido del catálogo ENTRA SOLO cuando se sabe de quién es (Darío §1: «todos los pedidos con ese número entran solos a ese
 * cliente»; Bruno 30-oct: «entra y RESERVA»). Sólo desde el corte: antes la venta la registra la copia de GN. 🔄 15-nov (Darío/
 * Bruno): un número que ⛔ se conoce, con dos fichas o mal escrito ENTRA IGUAL a la ficha general «Pedido mayorista» y aparta
 * (`sin_cliente: true`, con el `motivo`); Darío lo pasa a su cliente en el panel (⛔ se adivina a quién le pertenece) y hasta
 * entonces ⛔ va a preparar. Nunca tira por el dato del cliente: el pedido ya está guardado.
 * @param {import('pg').ClientBase} db  @param {{ pedido_id: string, telefono?: string|null }} e  @param {{ env?: object }} [op]
 * @returns {Promise<{ entro: boolean, sin_cliente?: boolean, motivo?: string, venta_id?: string }>}
 */
export async function entrarSiSeConoce(db, e, { env = process.env } = {}) {
  const [p] = await q(db, 'select empresa_id, marca from pedido_mayorista where id = $1', [e?.pedido_id])
  if (!p) return { entro: false, motivo: 'no_encontrado' }
  if (!ventaMayoristaReal(p.marca, await leerCortes(db), env)) return { entro: false, motivo: 'sin_corte' }
  const r = await clientePorWhatsapp(db, { empresa_id: p.empresa_id, whatsapp: e.telefono })
  if (!r.ok || r.clientes.length !== 1) {
    // 15-nov (Darío/Bruno): ⛔ se queda afuera: entra a «Pedido mayorista» y aparta; el cliente se elige después en el panel.
    const motivo = !r.ok ? 'numero_invalido' : r.clientes.length ? 'varias_fichas' : 'numero_desconocido'
    const general = await entrarPedidoMayorista(db, { pedido_id: e.pedido_id, cliente_id: await fichaSinCliente(db, p.empresa_id), persona_id: null, usuario: 'catálogo' }, { env, sinCliente: true })
    return general.ok ? { entro: true, sin_cliente: true, motivo, venta_id: general.venta_id } : { entro: false, motivo: general.error?.codigo ?? 'no_entro' }
  }
  const entro = await entrarPedidoMayorista(db, { pedido_id: e.pedido_id, cliente_id: r.clientes[0].id, persona_id: r.persona?.id ?? null, usuario: 'catálogo' }, { env })
  return entro.ok ? { entro: true, venta_id: entro.venta_id } : { entro: false, motivo: entro.error?.codigo ?? 'no_entro' }
}

/** El precio de la lista `mayorista` vigente de cada producto. */
export async function preciosMayoristas(db, marca, ids) {
  if (!ids.length) return new Map()
  const filas = await q(db, `select product_id, precio from precio_lista where marca = $1 and lista = 'mayorista' and product_id = any($2::bigint[]) and precio is not null`, [marca, ids])
  return new Map(filas.map((f) => [Number(f.product_id), Number(f.precio)]))
}

/**
 * CAMBIAR el pedido (Darío §2): cantidades, sacar y agregar. El total se recalcula (redondeo del canal mayorista) y el stock
 * se acomoda solo (la corrección saca lo que baja y descuenta lo que sube, en la MISMA venta). Queda quién cambió qué. ⛔ se toca si el depósito
 * ya empezó a escanear. Si ya estaba «a preparar», devuelve `avisar_deposito` (el aviso lo da Logística).
 * Repetir el mismo cambio ⇒ `sin_cambios`. `precio` en un renglón ⇒ ese precio (ver `lineasCambiadas`: lo decide la puerta).
 * @param {import('pg').ClientBase} db  @param {{ pedido_id: string, lineas: Array<{product_id, size_id, cantidad, precio?}>, usuario: string }} e
 */
export async function cambiarPedidoMayorista(db, e, { env = process.env } = {}) {
  const usuario = texto(e?.usuario)
  if (!usuario) return falla('ENTRADA_INVALIDA', 'Falta quién lo cambia', 'usuario')
  // 🔑 MISMO NÚMERO (sql/090; Bruno 18-nov: «son más las ventas mayoristas que se editan que otra cosa»): la venta del pedido
  // ⛔ se anula ni nace otra (era `reemplazarVenta`); se CORRIGE (`corregirPedidoDentro`) y la diferencia va a la cuenta.
  // Todo en UNA transacción con el pedido bloqueado: ⛔ queda la venta cambiada con el pedido viejo (o al revés).
  // 🔑 Con el depósito ARMANDO también (Bruno 18-nov: «sí, podría editarse obvio … falta un producto, esa venta se tiene que editar
  // y descontar ese producto»): hasta que se DESPACHA. Desde que el depósito lo tocó, lo que baja es un FALTANTE (⛔ vuelve al
  // estante: ⛔ está) salvo lo que venga en `vuelven` (el depósito lo devolvió al estante).
  return conFalla(() => enTransaccion(db, async () => {
    const p = await leerPedido(db, e?.pedido_id, { bloquear: true })
    if (!p) return falla('NO_ENCONTRADO', 'No está ese pedido', 'pedido_id')
    if (p.anulado_en) return falla('ANULADO', `El pedido ${p.numero} está anulado`)
    if (!p.venta_id) return falla('SIN_ENTRAR', `El pedido ${p.numero} todavía no entró al ERP`)
    if (p.despachado_en) return falla('DESPACHADO', `El pedido ${p.numero} ya se despachó: no se cambia`)
    const pedidasIds = [...new Set((Array.isArray(e.lineas) ? e.lineas : []).map((l) => Number(l?.product_id)).filter((x) => Number.isSafeInteger(x) && x > 0))]
    const c = lineasCambiadas(p.lineas, e.lineas, await preciosMayoristas(db, p.marca, pedidasIds))
    if (!c.ok) return c
    if (mismasLineas(c.lineas, p.lineas)) return { ok: true, sin_cambios: true, pedido: { id: p.id, numero: p.numero }, venta_id: p.venta_id }
    if (reparte(p.marca)) await candadoReparto(db, p.marca)
    const sinStock = await faltaStock(db, p, c.lineas)
    if (sinStock) return sinStock
    const totalCatalogo = pesos(c.lineas.reduce((s, l) => s + l.precio * l.cantidad, 0))
    // El envío (sql/084) ⛔ se redondea: va aparte, sumado.
    const total = pesos(redondear(totalCatalogo, await redondeoDe(db, { marca: p.marca, canal: 'mayorista' })) + envioDe(p))
    const unidades = c.lineas.reduce((s, l) => s + l.cantidad, 0)
    const llave = await llaveSigue(db, p, env)
    if (!llave.ok) return llave
    const r = await corregirPedidoDentro(db, { venta_id: p.venta_id, lineas: c.lineas, total, detalle: { ajuste: pesos(total - envioDe(p) - totalCatalogo) },
      motivo: `Pedido ${p.numero}: cambiado por ${usuario}`, usuario, pedido_id: p.id, pedido_numero: p.numero,
      faltante: !!p.preparacion_en, vuelven: e.vuelven, preparado: !!p.preparado_en, reparto: reparte(p.marca) })
    if (!r.ok) return r
    if (reparte(p.marca)) r.faltante = await cambiarReparto(db, p, c.lineas, { correccion: r.correccion?.id, vuelven: e.vuelven, usuario })
    const despues = { total, unidades, lineas: c.lineas }
    await q(db, `update pedido_mayorista set lineas = $2::jsonb, total = $3, unidades = $4, total_catalogo = $5, editado_en = now() where id = $1`,
      [p.id, JSON.stringify(c.lineas), total, unidades, totalCatalogo])
    if (reparte(p.marca)) await publicarSiEstaCompleto(db, p.id)
    await cambio(db, p, 'cambio', usuario, foto(p), despues)
    return { ok: true, sin_cambios: false, pedido: { id: p.id, numero: p.numero, total, unidades }, venta_id: p.venta_id, avisar_deposito: !!(p.a_preparar_en || p.preparacion_en),
      avisos: r.avisos ?? [], ...(r.faltante ? { faltante: r.faltante } : {}) }
  }))
}

/**
 * 🔑 Darío 1-dic: «no me tiene que permitir agregar productos si no tienen stock». Lo que SUBE (renglón nuevo o más cantidad) ⛔ puede
 * pasar lo disponible del depósito (`nivelesDe`: libro menos lo apartado por la tienda online; lo de ESTE pedido ya está descontado,
 * así que la cuenta es contra lo que sube, ⛔ contra la cantidad entera). Bajar, sacar o dejar igual ⛔ se frena nunca.
 * @returns {Promise<null | ReturnType<typeof falla>>}
 */
export async function faltaStock(db, p, nuevas) {
  const suma = (ls) => ls.filter((l) => l.size_id != null).reduce((m, l) => m.set(claveVar(l), (m.get(claveVar(l)) ?? 0) + Number(l.cantidad)), new Map())
  const antes = suma(p.lineas)
  const suben = [...suma(nuevas)].map(([k, n]) => ({ k, sube: n - (antes.get(k) ?? 0) })).filter((x) => x.sube > 0)
  if (!suben.length) return null
  const deposito = p.deposito ?? DEPOSITO_MAYORISTA[p.marca]
  const vars = suben.map(({ k }) => { const [product_id, size_id] = k.split(':'); return { product_id, size_id } })
  const niveles = await nivelesDe(db, p.marca, deposito, vars)
  const faltan = suben.map((x) => ({ ...x, hay: Math.max(0, niveles.get(x.k) ?? 0) })).filter((x) => x.sube > x.hay)
  if (!faltan.length) return null
  const nombres = await q(db, `select v.product_id, v.size_id, p.nombre, v.talle from variante v join producto p on p.id = v.product_id
    where (v.product_id, v.size_id) in (select * from unnest($1::bigint[], $2::bigint[]))`, [faltan.map((f) => Number(f.k.split(':')[0])), faltan.map((f) => Number(f.k.split(':')[1]))])
  const nombre = new Map(nombres.map((n) => [claveVar(n), `${n.nombre}${n.talle ? ` ${n.talle}` : ''}`]))
  const cuales = faltan.map((f) => `${nombre.get(f.k) ?? f.k}: ${f.hay ? `quedan ${f.hay}` : 'no hay'}`).join(' · ')
  return { ...falla('SIN_STOCK', `Sin stock en el depósito — ${cuales}`), sin_stock: faltan.map((f) => ({ product_id: Number(f.k.split(':')[0]), size_id: Number(f.k.split(':')[1]), pide: f.sube, hay: f.hay })) }
}

/**
 * El pedido que llega de un catálogo ABIERTO (Stunned, 28-dic), contra el ERP y ANTES de guardarlo: cada talle existe, es de la marca y está
 * activo; el PRECIO es el de la lista `mayorista` (⛔ el que mandó la página: se pisa en `fila`) y hay STOCK. El mismo pedido reintentado
 * (su clave ya está) pasa derecho con lo guardado: su propia reserva ⛔ lo puede rechazar.
 * @param {import('pg').ClientBase} db @param {object} fila la de `pedidoMayoristaDe`; se le corrigen `lineas`, `total_catalogo` y `total`
 */
export async function controlarPedidoCatalogo(db, fila) {
  const precios = await preciosMayoristas(db, fila.marca, [...new Set(fila.lineas.map((l) => Number(l.product_id)))])
  const [ya] = await q(db, 'select lineas from pedido_mayorista where marca = $1 and clave = $2', [fila.marca, fila.clave])
  const guardado = new Map((ya?.lineas ?? []).map((l) => [claveVar(l), Number(l.precio)]))
  const vistas = new Set()
  for (const l of fila.lineas) {
    if (l.size_id == null) return falla('SIN_TALLE', 'Falta el talle de un producto')
    if (vistas.has(claveVar(l))) return falla('ENTRADA_INVALIDA', 'Un talle aparece dos veces')
    vistas.add(claveVar(l))
  }
  if (!ya) {
    const hay = new Set((await q(db, `select v.product_id, v.size_id from variante v join producto p on p.empresa_id = v.empresa_id and p.id = v.product_id
      where p.marca = $1 and p.activo and v.activa and (v.product_id, v.size_id) in (select * from unnest($2::bigint[], $3::bigint[]))`,
    [fila.marca, fila.lineas.map((l) => l.product_id), fila.lineas.map((l) => l.size_id)])).map(claveVar))
    if (fila.lineas.some((l) => !hay.has(claveVar(l)))) return falla('NO_ENCONTRADO', 'Un producto del pedido ya no está en el catálogo')
    if (fila.lineas.some((l) => !(precios.get(Number(l.product_id)) > 0))) return falla('SIN_PRECIO', 'Un producto del pedido no tiene precio mayorista')
    const sinStock = await faltaStock(db, { marca: fila.marca, lineas: [] }, fila.lineas)
    if (sinStock) return sinStock
  }
  fila.lineas = fila.lineas.map((l) => ({ ...l, precio: pesos(guardado.get(claveVar(l)) ?? precios.get(Number(l.product_id)) ?? l.precio) }))
  fila.total_catalogo = fila.total = pesos(fila.lineas.reduce((s, l) => s + l.precio * l.cantidad, 0))
  return { ok: true }
}

/** Un `throw` con `falla` adentro (lo que frena DESPUÉS de escribir, p. ej. el ajuste del faltante) ⇒ rollback y la falla, ⛔ un 500. */
async function conFalla(fn) {
  try {
    return await fn()
  } catch (x) {
    if (x?.falla) return x.falla
    throw x
  }
}

/** La venta del pedido entró de prueba o real: si la llave cambió desde entonces, ⛔ se corrige (se anula y se vuelve a entrar). */
async function llaveSigue(db, p, env) {
  const [vieja] = await q(db, 'select prueba from venta where id = $1', [p.venta_id])
  const real = ventaMayoristaReal(p.marca, await leerCortes(db), env)
  if (real === vieja.prueba) return falla('CAMBIO_DE_LLAVE', `El pedido ${p.numero} entró ${vieja.prueba ? 'de prueba' : 'real'} y la llave cambió: se anula y se vuelve a entrar`)
  return { ok: true }
}

/**
 * El ENVÍO del pedido (Darío 15-nov, sql/084): lo que paga el cliente por el envío en ORIGEN (sale por EM) y con qué transporte.
 * Se suma al total del pedido y de su venta ⇒ el pago de pedido + envío en UNA transferencia cierra justo (⛔ queda a favor).
 * `envio` null o 0 ⇒ se saca. 🔑 Se puede con el depósito armando o ya despachado: ⛔ toca los productos (`reemplazarVenta` con las
 * MISMAS líneas: el stock vuelve y sale igual, y el pago imputado sigue al pedido). ⛔ con el pedido FACTURADO: eso lo frena el monitor,
 * que es el que ve las facturas. Queda quién lo puso (`envio`). Lo mismo otra vez ⇒ `sin_cambios`.
 * @param {import('pg').ClientBase} db @param {{ pedido_id: string, envio: number|null, transporte?: string|null, usuario: string }} e
 */
export async function ponerEnvioPedido(db, e, { env = process.env } = {}) {
  const usuario = texto(e?.usuario)
  if (!usuario) return falla('ENTRADA_INVALIDA', 'Falta quién lo pone', 'usuario')
  const crudo = e?.envio == null || e.envio === '' ? 0 : Number(e.envio)
  if (!Number.isFinite(crudo) || crudo < 0) return falla('ENTRADA_INVALIDA', 'El envío es un monto en pesos', 'envio')
  const envio = pesos(crudo)
  const transporte = envio > 0 ? texto(e?.transporte) : null
  if (transporte && transporte.length > 80) return falla('ENTRADA_INVALIDA', 'El transporte va en pocas palabras', 'transporte')
  // MISMO NÚMERO (sql/090): ⛔ `reemplazarVenta`; una corrección SIN renglones (las mismas líneas) con el total y el envío nuevos.
  return enTransaccion(db, async () => {
    const p = await leerPedido(db, e?.pedido_id, { bloquear: true })
    if (!p) return falla('NO_ENCONTRADO', 'No está ese pedido', 'pedido_id')
    if (p.anulado_en) return falla('ANULADO', `El pedido ${p.numero} está anulado`)
    if (!p.venta_id) return falla('SIN_ENTRAR', `El pedido ${p.numero} todavía no entró al ERP`)
    const antes = envioDe(p)
    if (antes === envio && (texto(p.transporte) ?? null) === transporte) return { ok: true, sin_cambios: true, pedido: { id: p.id, numero: p.numero, total: p.total }, venta_id: p.venta_id }
    const total = pesos(p.total - antes + envio)
    const llave = await llaveSigue(db, p, env)
    if (!llave.ok) return llave
    const r = await corregirPedidoDentro(db, { venta_id: p.venta_id, lineas: p.lineas, total, detalle: { envio: envio || null, transporte },
      motivo: `Pedido ${p.numero}: envío puesto por ${usuario}`, usuario, pedido_id: p.id, preparado: !!p.preparado_en })
    if (!r.ok) return r
    await q(db, `update pedido_mayorista set envio = $2, transporte = $3, total = $4, editado_en = now() where id = $1`, [p.id, envio || null, transporte, total])
    await cambio(db, p, 'envio', usuario, { total: p.total, envio: antes || null, transporte: texto(p.transporte) }, { total, envio: envio || null, transporte })
    return { ok: true, sin_cambios: false, pedido: { id: p.id, numero: p.numero, total, envio: envio || null, transporte }, venta_id: p.venta_id }
  })
}

/**
 * «Mandar a preparar» (Darío §3): lo decide Darío A MANO, esté pago o no. Idempotente (`ya`).
 * @param {import('pg').ClientBase} db @param {{ pedido_id: string, usuario: string }} e
 */
export async function mandarAPreparar(db, e) {
  const usuario = texto(e?.usuario)
  if (!usuario) return falla('ENTRADA_INVALIDA', 'Falta quién lo manda', 'usuario')
  return enTransaccion(db, async () => {
    const p = await leerPedido(db, e?.pedido_id, { bloquear: true })
    if (!p) return falla('NO_ENCONTRADO', 'No está ese pedido', 'pedido_id')
    if (p.anulado_en) return falla('ANULADO', `El pedido ${p.numero} está anulado`)
    if (!p.venta_id) return falla('SIN_ENTRAR', `El pedido ${p.numero} todavía no entró al ERP`)
    if (p.a_preparar_en) return { ok: true, ya: true, pedido: { id: p.id, numero: p.numero }, a_preparar_en: p.a_preparar_en }
    if (esFichaSinCliente(p.cliente_id)) return falla('FALTA_CLIENTE', `Falta el cliente: el pedido ${p.numero} está en «${NOMBRE_FICHA_SIN_CLIENTE}». Pasalo a su cliente antes de mandarlo a preparar`)
    const [u] = await q(db, `update pedido_mayorista set a_preparar_en = now(), a_preparar_por = $2 where id = $1 returning a_preparar_en`, [p.id, usuario])
    if (reparte(p.marca)) await publicarSiEstaCompleto(db, p.id)
    await cambio(db, p, 'a_preparar', usuario, foto(p))
    return { ok: true, ya: false, pedido: { id: p.id, numero: p.numero }, a_preparar_en: u.a_preparar_en }
  })
}

/**
 * El pedido SE CAE: se anula su venta (vuelve el stock; lo que ya pagó le queda a favor en su cuenta) y el pedido queda
 * anulado, con quién y por qué. ⛔ si el depósito ya empezó a armarlo. Idempotente (`ya`).
 * @param {import('pg').ClientBase} db @param {{ pedido_id: string, motivo: string, usuario: string }} e
 */
export async function anularPedidoDelErp(db, e) {
  const usuario = texto(e?.usuario), motivo = texto(e?.motivo)
  if (!usuario) return falla('ENTRADA_INVALIDA', 'Falta quién lo anula', 'usuario')
  if (!motivo) return falla('FALTA_MOTIVO', 'Falta el motivo', 'motivo')
  const p = await leerPedido(db, e?.pedido_id)
  if (!p) return falla('NO_ENCONTRADO', 'No está ese pedido', 'pedido_id')
  if (p.anulado_en) return { ok: true, ya: true, pedido: { id: p.id, numero: p.numero } }
  if (p.preparacion_en) return falla('EN_PREPARACION', `El depósito ya empezó a armar el pedido ${p.numero}: no se anula desde acá`)
  if (p.venta_id) {
    const [v] = await q(db, 'select estado from venta where id = $1', [p.venta_id])
    if (v?.estado !== 'anulada') {
      const r = await anularVenta(db, { venta_id: p.venta_id, motivo: `Pedido ${p.numero}: ${motivo}`, usuario, desde_pedido: true })
      if (!r.ok) return r
    }
  }
  await enTransaccion(db, async () => {
    const [u] = await q(db, 'update pedido_mayorista set anulado_en = now() where id = $1 and anulado_en is null returning id', [p.id])
    if (u) await cambio(db, p, 'anulado', usuario, foto(p), { motivo })
  })
  return { ok: true, ya: false, pedido: { id: p.id, numero: p.numero } }
}

/**
 * Lo que se puede vender de un depósito, por variante: el libro MENOS lo apartado por la tienda online (pagado o no, sin armar).
 * 🔑 Darío 1-dic (M-138): sin la resta, el panel ofrecía la funda que TN ya tenía vendida.
 */
async function nivelesDe(db, marca, deposito, lineas) {
  if (reparte(marca)) {
    const por = await nivelesPorUbicacion(db, marca, lineas)
    return new Map([...por].map(([k, n]) => [k, Object.values(n).reduce((s, x) => s + x, 0)]))
  }
  if (!lineas.length || !deposito) return new Map()
  const filas = await q(db, `select product_id, size_id, coalesce(sum(cantidad), 0)::int as nivel from stock_movimiento
    where deposito = $1 and (product_id, size_id) in (select * from unnest($2::bigint[], $3::bigint[])) group by 1, 2`,
  [deposito, lineas.map((l) => Number(l.product_id)), lineas.map((l) => Number(l.size_id))])
  const niveles = new Map(filas.map((f) => [claveVar(f), f.nivel]))
  const reservado = await reservadoOnlineDe(db, marca, deposito)
  for (const l of lineas) {
    const k = claveVar(l)
    const n = reservado.get(`${Number(l.product_id)}:${Number(l.size_id)}`)
    if (n) niveles.set(k, (niveles.get(k) ?? 0) - n)
  }
  return niveles
}

// ── El REPARTO: la marca que sale de más de una ubicación (`reparto.mjs`, sql/136). BDI ⛔ pasa por acá. ──────────────────────

/** De a uno por marca hasta el commit: dos pedidos a la vez ⛔ se quedan con la misma última unidad de una ubicación. */
export const candadoReparto = (db, marca) => q(db, 'select pg_advisory_xact_lock(hashtext($1))', [`mayorista-reparto:${marca}`])

/** Lo que se puede tomar de cada ubicación, por variante: el libro menos lo apartado, con lo que falta en una descontado de la otra. */
export async function nivelesPorUbicacion(db, marca, lineas, { suelto = new Map() } = {}) {
  const depositos = DEPOSITOS_REPARTO[marca]
  const pedidas = lineas.filter((l) => l.size_id != null)
  if (!pedidas.length) return new Map()
  const filas = await q(db, `select product_id, size_id, deposito, sum(cantidad)::int as nivel from stock_movimiento
    where linea = $1 and deposito = any($2) and (product_id, size_id) in (select * from unnest($3::bigint[], $4::bigint[])) group by 1, 2, 3`,
  [marca, depositos, pedidas.map((l) => Number(l.product_id)), pedidas.map((l) => Number(l.size_id))])
  const crudos = new Map(pedidas.map((l) => [claveVar(l), {}]))
  for (const f of filas) crudos.get(claveVar(f))[f.deposito] = f.nivel
  for (const d of depositos) {
    for (const [k, n] of await reservadoOnlineDe(db, marca, d)) if (crudos.has(k)) crudos.get(k)[d] = (crudos.get(k)[d] ?? 0) - n
  }
  // `suelto`: 'pid:sid' → { ubicación: unidades } que se cuentan como ⛔ apartadas (las del propio pedido que se está acomodando).
  for (const [k, por] of suelto) for (const [d, n] of Object.entries(por)) if (crudos.has(k)) crudos.get(k)[d] = (crudos.get(k)[d] ?? 0) + n
  return new Map([...crudos].map(([k, n]) => [k, compensar(n, depositos)]))
}

/** Lo que la venta del pedido ya sacó del libro, 'pid:sid:deposito' → unidades (neto). */
export async function salioDe(db, ventaId) {
  const filas = await q(db, `select product_id, size_id, deposito, -sum(cantidad)::int as n from stock_movimiento where grupo = $1::text group by 1, 2, 3`, [ventaId])
  return new Map(filas.map((f) => [`${claveVar(f)}:${f.deposito}`, f.n]))
}

/** Decide de dónde sale cada unidad y lo guarda. Dentro de la transacción; `lineas` = cómo QUEDA el pedido. */
async function ponerReparto(db, p, lineas) {
  await candadoReparto(db, p.marca)
  const r = repartir({ lineas, previo: p.reparto, disponible: await nivelesPorUbicacion(db, p.marca, lineas), salio: p.reparto ? await salioDe(db, p.venta_id) : new Map(),
    depositos: DEPOSITOS_REPARTO[p.marca] })
  await q(db, 'update pedido_mayorista set reparto = $2::jsonb where id = $1', [p.id, JSON.stringify(r.reparto)])
  return r
}

/** El renglón, por ubicación: `[{ deposito, cantidad }]`. */
const saleDe = (p, l) => [...(porVariante(p.reparto).get(claveVar(l)) ?? [])].map(([deposito, cantidad]) => ({ deposito, cantidad }))

/** Escribe en el libro, por ubicación, `movs` = [{ product_id, size_id, deposito, cantidad (con signo), ref }]. Idempotente por `ref`. */
async function moverReparto(db, p, v, movs, detalle, en) {
  if (!movs.length) return 0
  const vars = await q(db, `select product_id::text || ':' || size_id::text as k, sku, barcode from variante where (product_id, size_id) in (select * from unnest($1::bigint[], $2::bigint[]))`,
    [movs.map((m) => m.product_id), movs.map((m) => m.size_id)])
  const porVar = new Map(vars.map((x) => [x.k, x]))
  const ocurrido = new Date(en).toISOString()
  const filas = movs.map((m) => ({ linea: v.marca, product_id: m.product_id, size_id: m.size_id, sku: porVar.get(claveVar(m))?.sku ?? null, barcode: porVar.get(claveVar(m))?.barcode ?? null,
    deposito: m.deposito, cantidad: m.cantidad, tipo: 'venta', origen: 'motor', clave: m.ref, origen_ref: m.ref, ocurrido_en: ocurrido, hora_exacta: true, grupo: v.id,
    detalle: { venta_numero: Number(v.numero), pedido_numero: Number(p.numero), ...detalle } }))
  const r = await q(db, `insert into stock_movimiento (linea, product_id, size_id, sku, barcode, deposito, cantidad, tipo, origen, clave, origen_ref, ocurrido_en, hora_exacta, grupo, detalle)
    select linea, product_id, size_id, sku, barcode, deposito, cantidad, tipo, origen, clave, origen_ref, ocurrido_en, hora_exacta, grupo, detalle
    from jsonb_populate_recordset(null::stock_movimiento, $1::jsonb) on conflict (origen, origen_ref) do nothing returning id`, [JSON.stringify(filas)])
  return r.length
}

/** `bajarDelEstante` de la marca que reparte: lo escaneado se imputa a las ubicaciones del reparto, en su orden; ⛔ devuelve nunca. */
async function bajarConReparto(db, p, v, { objetivo, en }) {
  // Lo que figuraba en camino y ya se escanea o se prepara, llegó aunque ⛔ se haya tocado «Recibir»: sale del Depósito.
  if (p.reparto?.some((r) => r.deposito === EN_CAMINO)) {
    const reparto = p.reparto.filter((r) => r.deposito === EN_CAMINO).reduce((x, r) => moverEnReparto(x, r, EN_CAMINO, DEPOSITO_PREPARA, r.cantidad), p.reparto)
    await q(db, 'update pedido_mayorista set reparto = $2::jsonb where id = $1', [p.id, JSON.stringify(reparto)])
    p = { ...p, reparto }
  }
  const salio = await salioDe(db, v.id)
  const movs = []
  for (const [k, m] of porVariante(p.reparto)) {
    const [product_id, size_id] = k.split(':').map(Number)
    let resta = objetivo ? Math.max(0, Number(objetivo.get(k) ?? 0)) : Infinity
    for (const [deposito, n] of m) {
      const fuera = Math.min(n, resta)
      resta -= fuera
      const baja = fuera - (salio.get(`${k}:${deposito}`) ?? 0)
      if (baja > 0) movs.push({ product_id, size_id, deposito, cantidad: -baja, ref: `${v.id}:fuera:${k}:${deposito}:${fuera}` })
    }
  }
  return { movimientos: await moverReparto(db, p, v, movs, objetivo ? { escaneado: true } : { preparado: true }, en) }
}

/**
 * El pedido CAMBIÓ (ya corregida su venta, dentro de la misma transacción): se acomoda el reparto y el libro queda con lo que le toca a cada
 * ubicación — preparado, justo lo del pedido; sin preparar, ⛔ más de lo que lleva. Con el depósito armando, lo que baja y ⛔ vuelve al estante
 * es un FALTANTE de la ubicación de donde salía (un ajuste por ubicación).
 */
async function cambiarReparto(db, p, lineas, { correccion, vuelven, usuario }) {
  const { reparto } = await ponerReparto(db, p, lineas)
  const [v] = await q(db, 'select id::text, numero, marca, prueba from venta where id = $1', [p.venta_id])
  if (v.prueba) return null
  const salio = await salioDe(db, v.id)
  const quiero = porVariante(reparto)
  const movs = []
  for (const k of new Set([...quiero.keys(), ...porVariante(p.reparto).keys()])) {
    const [product_id, size_id] = k.split(':').map(Number)
    for (const deposito of DEPOSITOS_REPARTO[p.marca]) {
      const lleva = quiero.get(k)?.get(deposito) ?? 0, fuera = salio.get(`${k}:${deposito}`) ?? 0
      const objetivo = p.preparado_en ? lleva : Math.min(fuera, lleva)
      if (objetivo !== fuera) movs.push({ product_id, size_id, deposito, cantidad: fuera - objetivo, ref: `${v.id}:cambio:${correccion}:${k}:${deposito}` })
    }
  }
  await moverReparto(db, p, v, movs, { correccion }, new Date())
  if (!p.preparacion_en) return null
  const vuelve = new Map()
  for (const x of Array.isArray(vuelven) ? vuelven : []) vuelve.set(claveVar(x), (vuelve.get(claveVar(x)) ?? 0) + Math.max(0, Math.trunc(Number(x?.cantidad) || 0)))
  const porDeposito = new Map()
  for (const b of bajasDeReparto(p.reparto, reparto)) {
    const k = claveVar(b), alEstante = Math.min(b.cantidad, vuelve.get(k) ?? 0)
    vuelve.set(k, (vuelve.get(k) ?? 0) - alEstante)
    if (b.cantidad > alEstante) porDeposito.set(b.deposito, [...(porDeposito.get(b.deposito) ?? []), { product_id: b.product_id, size_id: b.size_id, cantidad: alEstante - b.cantidad }])
  }
  const ajustes = [], renglones = []
  for (const [deposito, rs] of porDeposito) {
    const a = await guardarAjuste(db, { linea: v.marca, deposito, motivo: 'faltante_robo', usuario, ref: `pedido-faltante:${correccion}:${deposito}`,
      detalle: `Faltó al armar el pedido ${p.numero} (venta ${Number(v.numero)})`, renglones: rs }, { instantaneo: true })
    if (!a.ok) throw Object.assign(new Error(a.error?.mensaje ?? 'No se pudo registrar el faltante'), { falla: a })
    ajustes.push(Number(a.ajuste.numero))
    renglones.push(...rs.map((r) => ({ ...r, deposito, cantidad: -r.cantidad })))
  }
  return ajustes.length ? { ajuste: ajustes[0], ajustes, renglones } : null
}

/** El estado del pago y la cuenta habilitada de varios pedidos con venta. */
async function pagosDe(db, pedidos) {
  const conVenta = pedidos.filter((p) => p.venta_id)
  if (!conVenta.length) return new Map()
  const { pendientes } = await pendienteDeVentas(db, { venta_ids: conVenta.map((p) => p.venta_id) })
  const creditos = new Map()
  const out = new Map()
  for (const p of conVenta) {
    if (!creditos.has(p.cliente_id)) creditos.set(p.cliente_id, (await creditoDe(db, p.cliente_id))?.credito === true)
    const pago = estadoDePago({ total: p.total, pendiente: pendientes[p.venta_id] ?? 0 })
    const cuentaHabilitada = creditos.get(p.cliente_id)
    out.set(p.id, { pago, cuenta_habilitada: cuentaHabilitada, zona: zonaDeDespacho({ pago, cuentaHabilitada }) })
  }
  return out
}

/** Los momentos que marca Logística: la columna que escribe cada uno. */
const MOMENTOS = Object.freeze({ empezo: 'preparacion_en', terminado: 'preparado_en', despachado: 'despachado_en' })

/**
 * Logística marca el pedido (Darío §2-§3). Idempotente: repetir un momento ⇒ `ya`, con la hora de la primera vez. Un momento
 * posterior completa los anteriores que ⛔ llegaron (si «terminado» llega sin «empezó», igual ya no se puede cambiar el pedido).
 * 🔴 EL FRENO del despacho vive acá (Darío §3): sin pagar y sin cuenta corriente ⛔ se despacha. `yaOcurrio` = lo LEÍDO de Logística
 * (`lib/logistica/lectura.mjs`): es un hecho, y el freno lo tiene ella, que relee la zona antes de despachar (Ger §7).
 * @param {import('pg').ClientBase} db
 * @param {{ marca: string, numero: number, evento: 'empezo'|'terminado'|'despachado', usuario: string, en?: Date, yaOcurrio?: boolean }} e
 */
export async function marcarLogistica(db, e) {
  const usuario = texto(e?.usuario)
  if (!usuario) return falla('ENTRADA_INVALIDA', 'Falta quién lo marca', 'usuario')
  const columna = MOMENTOS[e?.evento]
  if (!columna) return falla('ENTRADA_INVALIDA', 'El evento es empezo, terminado o despachado', 'evento')
  return enTransaccion(db, async () => {
    const [fila] = await q(db, 'select id from pedido_mayorista where marca = $1 and numero = $2', [e.marca, e.numero])
    const p = fila ? await leerPedido(db, fila.id, { bloquear: true }) : null
    if (!p) return falla('NO_ENCONTRADO', `No está el pedido ${e.numero}`, 'numero')
    if (p.anulado_en) return falla('ANULADO', `El pedido ${p.numero} está anulado`)
    if (!p.a_preparar_en) return falla('SIN_MANDAR', `El pedido ${p.numero} todavía no se mandó a preparar`)
    return marcarEsteMomento(db, p, e, usuario, columna)
  })
}

/** El momento, sobre el pedido ya bloqueado. Dentro de una transacción. */
async function marcarEsteMomento(db, p, e, usuario, columna) {
  if (p[columna]) return { ok: true, ya: true, pedido: { id: p.id, numero: p.numero }, etapa: etapaDe(p), en: p[columna] }
  if (e.evento === 'despachado' && !e.yaOcurrio) {
    const pago = (await pagosDe(db, [p])).get(p.id)
    if (pago?.zona !== 'despacho') return falla('SIN_PAGAR', `El pedido ${p.numero} está sin pagar y el cliente no tiene cuenta corriente: va a Pendiente de pago`)
  }
  const en = e.en ?? new Date()
  const orden = Object.values(MOMENTOS)
  const hasta = orden.slice(0, orden.indexOf(columna) + 1)
  const [u] = await q(db, `update pedido_mayorista set ${hasta.map((c) => `${c} = coalesce(${c}, $2)`).join(', ')} where id = $1 returning *`, [p.id, en])
  // 🔑 9-dic (ítem 847): PREPARADO (o despachado sin pasar por ahí) ⇒ recién ahora baja el Físico, en la misma transacción.
  if (!p.preparado_en && hasta.includes(MOMENTOS.terminado)) await bajarAlPreparar(db, p, en)
  await cambio(db, p, e.evento, usuario, foto(p))
  return { ok: true, ya: false, pedido: { id: p.id, numero: p.numero }, etapa: etapaDe(u), en: u[columna] }
}

/**
 * 🔑 Bruno 9-dic (ítem 847): el Físico del pedido mayorista baja cuando SE ESCANEA cada funda en Logística (⛔ al marcarlo listo), y al
 * quedar listo/preparado baja lo que falte. `objetivo`: 'pid:sid' → unidades que ya salieron del estante (lo escaneado), o null = el
 * pedido entero. Baja lo que su venta todavía ⛔ bajó, hasta lo que lleva el pedido; ⛔ devuelve nunca (eso es un cambio o un faltante).
 * El pedido de antes del 9-dic, que bajó todo al entrar, ⛔ mueve nada. Idempotente (`origen_ref` por talle y nivel).
 * La venta de prueba o anulada ⛔ mueve. Dentro de la transacción del que llama (o suelto: es un solo insert).
 */
export async function bajarDelEstante(db, p, { objetivo = null, en = new Date() } = {}) {
  if (!p?.venta_id) return { movimientos: 0 }
  const [v] = await q(db, 'select id::text, numero, marca, deposito, prueba, estado from venta where id = $1', [p.venta_id])
  if (!v || v.prueba || v.estado !== 'confirmada') return { movimientos: 0 }
  if (reparte(v.marca)) return bajarConReparto(db, p, v, { objetivo, en })
  const filas = await q(db, `with pedido as (
      select product_id, size_id, sum(cantidad)::int as n from venta_linea where venta_id = $1 and size_id is not null group by 1, 2
    ), libro as (
      select product_id, size_id, sum(cantidad)::int as n from stock_movimiento where grupo = $1::text and deposito = $2 group by 1, 2
    )
    select coalesce(p.product_id, b.product_id) as product_id, coalesce(p.size_id, b.size_id) as size_id, coalesce(p.n, 0) as pedido, coalesce(b.n, 0) as libro
    from pedido p full join libro b on b.product_id = p.product_id and b.size_id = p.size_id`, [v.id, v.deposito])
  const bajar = []
  for (const f of filas) {
    const k = `${Number(f.product_id)}:${Number(f.size_id)}`
    const fuera = Math.min(Number(f.pedido), objetivo ? Math.max(0, Number(objetivo.get(k) ?? 0)) : Number(f.pedido))
    const n = fuera + Number(f.libro) // libro ≤ 0: lo que ya bajó
    if (n > 0) bajar.push({ k, product_id: Number(f.product_id), size_id: Number(f.size_id), n, fuera })
  }
  if (!bajar.length) return { movimientos: 0 }
  const vars = await q(db, `select product_id::text || ':' || size_id::text as k, sku, barcode from variante where (product_id, size_id) in (select * from unnest($1::bigint[], $2::bigint[]))`,
    [bajar.map((b) => b.product_id), bajar.map((b) => b.size_id)])
  const porVar = new Map(vars.map((x) => [x.k, x]))
  const ocurrido = new Date(en).toISOString()
  const movimientos = bajar.map((b) => {
    const ref = `${v.id}:fuera:${b.k}:${b.fuera}`
    return { linea: v.marca, product_id: b.product_id, size_id: b.size_id, sku: porVar.get(b.k)?.sku ?? null, barcode: porVar.get(b.k)?.barcode ?? null, deposito: v.deposito,
      cantidad: -b.n, tipo: 'venta', origen: 'motor', clave: ref, origen_ref: ref, ocurrido_en: ocurrido, hora_exacta: true, grupo: v.id,
      detalle: { venta_numero: Number(v.numero), pedido_numero: Number(p.numero), ...(objetivo ? { escaneado: true } : { preparado: true }) } }
  })
  const r = await q(db, `insert into stock_movimiento (linea, product_id, size_id, sku, barcode, deposito, cantidad, tipo, origen, clave, origen_ref, ocurrido_en, hora_exacta, grupo, detalle)
    select linea, product_id, size_id, sku, barcode, deposito, cantidad, tipo, origen, clave, origen_ref, ocurrido_en, hora_exacta, grupo, detalle
    from jsonb_populate_recordset(null::stock_movimiento, $1::jsonb)
    on conflict (origen, origen_ref) do nothing returning id`, [JSON.stringify(movimientos)])
  return { movimientos: r.length }
}

/** El pedido quedó PREPARADO (o despachado sin pasar por ahí): baja lo que falte del pedido entero. */
export const bajarAlPreparar = (db, p, en = new Date()) => bajarDelEstante(db, p, { en })

/**
 * Lo ESCANEADO en Logística de un pedido mayorista (`lineas` de Ger: sku, barcode, quantity_scanned) sale del estante. Los renglones se
 * cruzan con los de la venta del pedido por SKU (o código de barras). Sin escanear nada ⇒ ⛔ hace nada. Lo anulado, lo despachado o
 * lo que no entró al ERP ⛔ se toca (lo despachado ya bajó todo al pasar por preparado).
 * @param {import('pg').ClientBase} db @param {{ marca: string, numero: number, lineas: any[], en?: Date }} e
 */
export async function bajarLoEscaneado(db, { marca, numero, lineas, en = new Date() }) {
  const esc = (Array.isArray(lineas) ? lineas : []).filter((l) => Number(l?.quantity_scanned) > 0)
  if (!esc.length) return { movimientos: 0 }
  const [fila] = await q(db, 'select id from pedido_mayorista where marca = $1 and numero = $2', [marca, numero])
  const p = fila ? await leerPedido(db, fila.id) : null
  if (!p || !p.venta_id || p.anulado_en || p.preparado_en || p.despachado_en) return { movimientos: 0 }
  // La línea de la venta del pedido ⛔ guarda el SKU: sale de la variante.
  const vls = await q(db, `select distinct l.product_id, l.size_id, coalesce(l.sku, va.sku) as sku, coalesce(l.barcode, va.barcode) as barcode
    from venta_linea l left join variante va on va.product_id = l.product_id and va.size_id = l.size_id where l.venta_id = $1 and l.size_id is not null`, [p.venta_id])
  const porSku = new Map(), porBarra = new Map()
  for (const l of vls) {
    const k = `${Number(l.product_id)}:${Number(l.size_id)}`
    if (l.sku) porSku.set(String(l.sku).trim().toUpperCase(), k)
    if (l.barcode) porBarra.set(String(l.barcode).trim().toUpperCase(), k)
  }
  const objetivo = new Map()
  for (const l of esc) {
    const k = porSku.get(String(l.sku ?? '').trim().toUpperCase()) ?? porBarra.get(String(l.barcode ?? '').trim().toUpperCase())
    if (k) objetivo.set(k, (objetivo.get(k) ?? 0) + Math.trunc(Number(l.quantity_scanned)))
  }
  if (!objetivo.size) return { movimientos: 0 }
  return bajarDelEstante(db, p, { objetivo, en })
}

/**
 * EMPEZAR A PREPARAR con la versión que vio el depósito (`start-picking` de la API externa, contrato de Ger §4.2). El orden importa:
 * lo despachado y lo anulado frenan siempre; lo ya empezado contesta `ya` ANTES de mirar la versión, porque empezar mueve
 * `actualizado_en` y un reintento trae la de antes. Lo no mandado a preparar ⛔ se publica ⇒ `NO_ENCONTRADO`, como otro negocio.
 * @param {import('pg').ClientBase} db
 * @param {{ marca: string, numero: number, esperado: Date, usuario: string }} e
 * @returns {Promise<{ ok: true, ya: boolean } | { ok: false, error: { codigo: 'NO_ENCONTRADO'|'ANULADO'|'DESPACHADO'|'FALTA_RECIBIR'|'VERSION', mensaje: string } }>}
 */
export async function empezarPreparacion(db, e) {
  const usuario = texto(e?.usuario)
  if (!usuario) return falla('ENTRADA_INVALIDA', 'Falta quién lo marca', 'usuario')
  return enTransaccion(db, async () => {
    const [fila] = await q(db, 'select id from pedido_mayorista where marca = $1 and numero = $2 and a_preparar_en is not null', [e.marca, e.numero])
    const p = fila ? await leerPedido(db, fila.id, { bloquear: true }) : null
    if (!p) return falla('NO_ENCONTRADO', `No está el pedido ${e.numero}`, 'numero')
    if (p.anulado_en) return falla('ANULADO', `El pedido ${p.numero} está anulado`)
    if (p.despachado_en) return falla('DESPACHADO', `El pedido ${p.numero} ya se despachó`)
    if (p.preparacion_en) return { ok: true, ya: true }
    if (reparte(p.marca) && !estaCompleto(p.reparto)) return falla('FALTA_RECIBIR', `Al pedido ${p.numero} le falta recibir productos del Local: todavía no se prepara`)
    if (new Date(p.actualizado_en).getTime() !== e.esperado.getTime()) return falla('VERSION', `El pedido ${p.numero} cambió desde que se leyó: mirá cómo quedó antes de empezar`)
    const r = await marcarEsteMomento(db, p, { evento: 'empezo' }, usuario, MOMENTOS.empezo)
    return r.ok ? { ok: true, ya: false } : r
  })
}

/**
 * LA COLA de Logística: lo mandado a preparar y sin despachar, con lo que el depósito necesita. Se lee entera cada vez: la zona
 * cambia sola cuando Darío carga un pago, sin que el pedido se toque. `cambio_en` = se cambió DESPUÉS de mandarse a preparar
 * (el aviso al depósito). `anulados`: los mandados a preparar y anulados en los últimos 7 días, para sacarlos de la app.
 * @param {import('pg').ClientBase} db  @param {{ marca: string }} e
 */
export async function colaDeLogistica(db, { marca }) {
  const filas = await q(db, `select p.*, c.nombre as cliente, w.nombre as persona from pedido_mayorista p
      left join cliente c on c.id = p.cliente_id left join cliente_whatsapp w on w.id = p.persona_id
    where p.marca = $1 and p.a_preparar_en is not null and p.despachado_en is null and p.anulado_en is null order by p.a_preparar_en`, [marca])
  const anulados = await q(db, `select numero, anulado_en from pedido_mayorista where marca = $1 and a_preparar_en is not null and anulado_en > now() - interval '7 days' order by anulado_en desc`, [marca])
  const pedidos = (await armarParaLogistica(db, filas, marca)).map(({ anulado_en: _a, actualizado_en: _v, ...p }) => p)
  return { ok: true, anulados: anulados.map((a) => ({ numero: Number(a.numero), anulado_en: a.anulado_en })), pedidos }
}

/** Las filas de `pedido_mayorista`, con lo que el depósito necesita: variante, ubicación, pago y zona. */
// Lo que el cliente escribió en el catálogo (`contacto`): respaldo del teléfono y el mail cuando la ficha no los tiene
// (Ger 19-nov: M-0112 salía sin teléfono aunque lo había escrito).
const limpioContacto = (x) => (typeof x === 'string' && x.trim() ? x.trim() : null)

/** De dónde sale para el que lo prepara: la marca que reparte junta todo en el Depósito (Bruno 28-dic). */
const preparaEn = (p, marca) => (reparte(marca) ? DEPOSITO_PREPARA : p.deposito ?? DEPOSITO_MAYORISTA[marca])

async function armarParaLogistica(db, crudas, marca, { sensibles = false } = {}) {
  const filas = crudas.map((p) => ({ ...p, lineas: p.lineas ?? [], numero: Number(p.numero), total: Number(p.total) }))
  const lineas = filas.flatMap((p) => p.lineas.filter((l) => l.size_id != null).map((l) => ({ ...l, deposito: preparaEn(p, marca) })))
  const ids = [...new Set(lineas.map((l) => Number(l.product_id)))]
  const variantes = ids.length ? await q(db, `select v.product_id, v.size_id, v.talle, v.sku, v.barcode, p.nombre from variante v join producto p on p.empresa_id = v.empresa_id and p.id = v.product_id where v.product_id = any($1::bigint[])`, [ids]) : []
  const ubicaciones = ids.length ? await q(db, 'select deposito, product_id, size_id, texto from ubicacion where linea = $1 and product_id = any($2::bigint[])', [marca, ids]) : []
  const variante = new Map(variantes.map((v) => [claveVar(v), v]))
  const ubicacion = new Map(ubicaciones.map((u) => [`${u.deposito}:${claveVar(u)}`, u.texto]))
  const pagos = await pagosDe(db, filas)
  return filas.map((p) => {
    const deposito = preparaEn(p, marca)
    const pago = pagos.get(p.id)
    return {
      numero: p.numero, venta_numero: p.venta_numero == null ? null : Number(p.venta_numero), etapa: etapaDe(p), prueba: p.venta_prueba === true, deposito, cliente: p.cliente ?? null, persona: p.persona ?? null, entrega: p.contacto?.entrega ?? null, notas: p.contacto?.obs ?? null,
      a_preparar_en: p.a_preparar_en, preparacion_en: p.preparacion_en, preparado_en: p.preparado_en, anulado_en: p.anulado_en, actualizado_en: p.actualizado_en,
      cambio_en: p.editado_en && new Date(p.editado_en) > new Date(p.a_preparar_en) ? p.editado_en : null,
      ...(sensibles ? { cliente_datos: { id: p.cliente_id ?? null, gn_id: p.cliente_gn_id ?? null, numero: p.cliente_gn_id ?? p.cliente_numero ?? null, telefono: p.persona_whatsapp ?? p.cliente_whatsapp ?? limpioContacto(p.contacto?.telefono), email: p.cliente_email ?? limpioContacto(p.contacto?.email) } } : {}),
      total: p.total, pagado: pago?.pago.estado === 'pagado', falta: pago?.pago.falta ?? p.total, cuenta_corriente: pago?.cuenta_habilitada ?? false, zona: pago?.zona ?? 'pendiente_pago',
      renglones: p.lineas.map((l) => {
        const v = variante.get(claveVar(l))
        return { product_id: Number(l.product_id), size_id: l.size_id == null ? null : Number(l.size_id), sku: v?.sku ?? null, barcode: v?.barcode ?? null, nombre: v?.nombre ?? null, talle: v?.talle ?? null, cantidad: Number(l.cantidad), ubicacion: ubicacion.get(`${deposito}:${claveVar(l)}`) ?? null,
          ...(p.reparto ? { sale_de: saleDe(p, l).map((s) => ({ ...s, ubicacion: ubicacion.get(`${s.deposito}:${claveVar(l)}`) ?? null })) } : {}), ...(sensibles ? { precio: l.precio ?? null } : {}) }
      }),
    }
  })
}

const ETAPA_SQL = `case when p.anulado_en is not null then 'anulado' when p.despachado_en is not null then 'despachado' when p.preparado_en is not null then 'preparado'
  when p.preparacion_en is not null then 'en_preparacion' else 'a_preparar' end`

/**
 * Lo que Logística puede leer por la API externa: TODO lo mandado a preparar, también lo despachado y lo anulado, porque un consumidor
 * que se atrasó tiene que poder enterarse (Ger §4.1). Lo no mandado ⛔ sale: el pedido todavía es de Darío. La marca que reparte (Stunned)
 * sale recién cuando está todo en el Depósito (`a_logistica_en`, sql/137): nadie prepara un pedido por la mitad.
 * @param {import('pg').ClientBase} db
 * @param {{ marca: string, numero?: number, etapa?: string|null, desde?: Date|null, limit: number, offset: number }} e
 * @returns {Promise<{ total: number, pedidos: any[] }>}
 */
export async function pedidosDeLogistica(db, { marca, numero = null, etapa = null, desde = null, limit, offset, sensibles = false }) {
  const where = `p.marca = $1 and p.a_preparar_en is not null and ($2::bigint is null or p.numero = $2) and ($3::text is null or (${ETAPA_SQL}) = $3) and ($4::timestamptz is null or p.actualizado_en >= $4)${reparte(marca) ? ' and p.a_logistica_en is not null' : ''}`
  const filtros = [marca, numero, etapa, desde]
  const [{ total }] = await q(db, `select count(*)::int as total from pedido_mayorista p where ${where}`, filtros)
  const filas = await q(db, `select p.*, c.nombre as cliente, w.nombre as persona, vta.prueba as venta_prueba, vta.numero as venta_numero, c.gn_client_id as cliente_gn_id, c.id_espejo as cliente_numero, c.whatsapp as cliente_whatsapp, c.email as cliente_email, w.whatsapp as persona_whatsapp from pedido_mayorista p
      left join cliente c on c.id = p.cliente_id left join cliente_whatsapp w on w.id = p.persona_id left join venta vta on vta.id = p.venta_id
    where ${where} order by p.numero desc limit $5 offset $6`, [...filtros, limit, offset])
  return { total, pedidos: await armarParaLogistica(db, filas, marca, { sensibles }) }
}

/** El estado que se ve del pedido. */
export function etapaDe(p) {
  if (p.anulado_en) return 'anulado'
  if (p.despachado_en) return 'despachado'
  if (p.preparado_en) return 'preparado'
  if (p.preparacion_en) return 'en_preparacion'
  if (p.a_preparar_en) return 'a_preparar'
  return p.venta_id ? 'pedido' : 'sin_entrar'
}

/**
 * La FICHA del pedido para el panel (Darío §2-§3): renglones con el STOCK al lado (el libro del depósito menos lo apartado por
 * la tienda online; la reserva del propio pedido ya está descontada), quién lo pidió, el estado del pago, la zona de despacho y quién cambió qué.
 * @param {import('pg').ClientBase} db @param {{ pedido_id: string }} e
 */
export async function fichaDePedidoMayorista(db, e) {
  const p = await leerPedido(db, e?.pedido_id)
  if (!p) return falla('NO_ENCONTRADO', 'No está ese pedido', 'pedido_id')
  const deposito = p.deposito ?? DEPOSITO_MAYORISTA[p.marca]
  const niveles = await nivelesDe(db, p.marca, deposito, p.lineas.filter((l) => l.size_id != null))
  const [persona] = p.persona_id ? await q(db, 'select id::text, nombre, whatsapp, activo from cliente_whatsapp where id = $1', [p.persona_id]) : []
  const cambios = await q(db, `select motivo, antes, despues, usuario, cuando from pedido_mayorista_cambio where pedido_id = $1 order by cuando desc, id desc`, [p.id])
  const pago = (await pagosDe(db, [p])).get(p.id) ?? null
  return {
    ok: true,
    pedido: {
      id: p.id, numero: p.numero, marca: p.marca, origen: p.origen, recibido_en: p.recibido_en, etapa: etapaDe(p), editable: !p.anulado_en && !p.despachado_en,
      total: p.total, unidades: Number(p.unidades), deposito, cliente_id: p.cliente_id, venta_id: p.venta_id, contacto: p.contacto ?? null,
      envio: envioDe(p) || null, transporte: texto(p.transporte),
      persona: persona ?? null, a_preparar_en: p.a_preparar_en, a_preparar_por: p.a_preparar_por,
      preparacion_en: p.preparacion_en, preparado_en: p.preparado_en, despachado_en: p.despachado_en, anulado_en: p.anulado_en,
      ...(pago ?? {}),
    },
    lineas: p.lineas.map((l) => ({ ...l, stock: l.size_id == null ? null : niveles.get(claveVar(l)) ?? 0, ...(p.reparto ? { sale_de: saleDe(p, l) } : {}) })),
    cambios,
  }
}

/**
 * Los pedidos de un cliente (la ficha del panel), el más nuevo primero, con su etapa y su pago.
 * @param {import('pg').ClientBase} db @param {{ cliente_id: string, limite?: number }} e
 */
export async function pedidosMayoristasDe(db, e) {
  if (!UUID.test(String(e?.cliente_id ?? ''))) return falla('FALTA_CLIENTE', 'Falta el cliente', 'cliente_id')
  const limite = Math.min(Math.max(Number(e.limite) || 30, 1), 200)
  const filas = (await q(db, `select p.*, w.nombre as persona from pedido_mayorista p left join cliente_whatsapp w on w.id = p.persona_id
    where p.cliente_id = $1 order by p.recibido_en desc limit $2`, [e.cliente_id, limite])).map((p) => ({ ...p, numero: Number(p.numero), total: Number(p.total) }))
  const pagos = await pagosDe(db, filas)
  return {
    ok: true,
    pedidos: filas.map((p) => ({ id: p.id, numero: p.numero, recibido_en: p.recibido_en, etapa: etapaDe(p), total: p.total, unidades: Number(p.unidades),
      persona: p.persona ?? null, venta_id: p.venta_id, ...(pagos.get(p.id) ?? {}) })),
  }
}

/**
 * «Preparados sin pagar» (Hoy del panel, Darío §3): los pedidos LISTOS (Logística puso `preparado_en`), sin despachar, de
 * clientes SIN cuenta corriente, que deben algo — con cuánto deben y hace cuánto están listos. El más viejo primero.
 * @param {import('pg').ClientBase} db @param {{ empresa_id: string, marca: string }} e
 */
export async function preparadosSinPagar(db, e) {
  const filas = (await q(db, `select p.*, c.nombre as cliente from pedido_mayorista p join cliente c on c.id = p.cliente_id
    where p.empresa_id = $1 and p.marca = $2 and p.preparado_en is not null and p.despachado_en is null and p.anulado_en is null and p.venta_id is not null
    order by p.preparado_en`, [e.empresa_id, e.marca])).map((p) => ({ ...p, numero: Number(p.numero), total: Number(p.total) }))
  const pagos = await pagosDe(db, filas)
  return {
    ok: true,
    pedidos: filas.filter((p) => pagos.get(p.id)?.zona === 'pendiente_pago').map((p) => ({
      id: p.id, numero: p.numero, cliente_id: p.cliente_id, cliente: p.cliente, preparado_en: p.preparado_en, total: p.total, debe: pagos.get(p.id).pago.falta,
    })),
  }
}

/**
 * Los pedidos que entraron a «Pedido mayorista» y esperan su cliente (Darío 15-nov, «Falta el cliente» en el panel), con el
 * nombre y el teléfono que escribió el cliente en el catálogo. Los anulados ⛔.
 * @param {import('pg').ClientBase} db @param {{ marca: string }} e
 */
export async function pedidosSinCliente(db, e) {
  const filas = await q(db, `select id::text, numero, recibido_en, total, unidades, contacto from pedido_mayorista
    where marca = $1 and cliente_id = $2 and venta_id is not null and anulado_en is null order by recibido_en desc limit 200`, [e?.marca, FICHA_SIN_CLIENTE])
  return { ok: true, pedidos: filas.map((p) => ({ id: p.id, numero: Number(p.numero), recibido_en: p.recibido_en, total: Number(p.total), unidades: Number(p.unidades),
    nombre: p.contacto?.nombre ?? null, telefono: p.contacto?.telefono ?? null })) }
}

/** Las palabras de una búsqueda, sin tildes ni comodines de `ilike` (⛔ más de 5). */
export function palabrasDeBusqueda(texto) {
  return String(texto ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[%_\\]/g, ' ')
    .split(/\s+/).filter((w) => w.length >= 2).slice(0, 5)
}
const SIN_TILDE = `translate(lower(%s), 'áéíóúüñ', 'aeiouun')`

/**
 * AGREGAR un producto al pedido (Darío §2): el catálogo de la MARCA del pedido por nombre o SKU (cada palabra tiene que
 * estar), o el código de barras exacto; cada variante con su talle, el STOCK del depósito del pedido y el precio de la
 * lista `mayorista` — el MISMO que va a tomar `cambiarPedidoMayorista` (`preciosMayoristas`). Sin precio cargado ⇒
 * `precio: null`: la pantalla lo muestra y ⛔ deja agregarlo (el cambio contestaría SIN_PRECIO).
 * @param {import('pg').ClientBase} db @param {{ pedido_id: string, q: string, limite?: number }} e
 */
export async function productosParaPedido(db, e) {
  const p = await leerPedido(db, e?.pedido_id)
  if (!p) return falla('NO_ENCONTRADO', 'No está ese pedido', 'pedido_id')
  const palabras = palabrasDeBusqueda(e?.q)
  const codigo = String(e?.q ?? '').trim()
  if (!palabras.length && !/^\d{6,}$/.test(codigo)) return { ok: true, productos: [] }
  const limite = Math.min(Math.max(Number(e.limite) || 12, 1), 40)
  const filas = await q(db, `with prod as (
      select distinct p.id from producto p join variante v on v.empresa_id = p.empresa_id and v.product_id = p.id
      where p.empresa_id = $1 and p.marca = $2 and p.activo and v.activa
        and (v.barcode = $4 or (cardinality($3::text[]) > 0 and (select bool_and(${SIN_TILDE.replace('%s', 'p.nombre')} like '%' || w || '%'
          or lower(coalesce(v.sku, '')) like '%' || w || '%') from unnest($3::text[]) w)))
      order by p.id desc limit $5)
    select p.id::text as product_id, p.nombre, v.size_id::text as size_id, v.talle, v.sku
    from prod join producto p on p.empresa_id = $1 and p.id = prod.id join variante v on v.empresa_id = $1 and v.product_id = p.id and v.activa
    order by p.nombre, p.id, v.size_id`, [p.empresa_id, p.marca, palabras, codigo, limite])
  const deposito = p.deposito ?? DEPOSITO_MAYORISTA[p.marca]
  const niveles = await nivelesDe(db, p.marca, deposito, filas)
  const precios = await preciosMayoristas(db, p.marca, [...new Set(filas.map((f) => Number(f.product_id)))])
  const en = new Set(p.lineas.map(claveVar))
  const porProducto = new Map()
  for (const f of filas) {
    const id = Number(f.product_id)
    if (!porProducto.has(id)) porProducto.set(id, { product_id: id, nombre: f.nombre, precio: precios.has(id) ? pesos(precios.get(id)) : null, variantes: [] })
    porProducto.get(id).variantes.push({ size_id: Number(f.size_id), talle: f.talle, sku: f.sku, stock: niveles.get(claveVar(f)) ?? 0, en_pedido: en.has(claveVar(f)) })
  }
  return { ok: true, deposito, productos: [...porProducto.values()] }
}
