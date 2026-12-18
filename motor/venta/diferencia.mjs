/**
 * COBRAR O DEVOLVER LA DIFERENCIA DE «CAMBIAR PRODUCTO» (sql/105; Bruno 14/16-dic-2026, maqueta v11). La cuenta es
 * `diferencia.core.mjs`; acá se lee y se escribe. ⛔ Edita nada: el cobro es un `venta_pago` más, la devolución uno en negativo, la
 * bonificación y la forma de pago otra `venta_correccion` (tipo `diferencia`), y cada paso deja su fila en `venta_diferencia`.
 *
 *   cobrarDiferencia     con el pago recibido, con «Comprobante verificado» (encargada), en efectivo (si retira) o al entregar (Logística)
 *   conectarPago         el pago de Mercado Pago que apareció después de cobrar con comprobante
 *   descartarPago        «No es este»: ese pago ⛔ se vuelve a ofrecer en esta venta
 *   editarDiferencia     la bonificación (con encargada, Bruno 15-dic) y la forma de pago, hasta que se cobra
 *   editarMotivo         el motivo del cambio; a «Sin stock» hace su ajuste, y desde «Sin stock» lo deshace
 *   pedirDevolucion      «Devolver la plata» ⇒ «Pendiente de devolución» (⛔ mueve plata)
 *   registrarDevolucion  Administración ya la devolvió ⇒ el cobro queda «Cobrada», ⛔ «Devuelta» (Bruno 14-dic)
 *   dejarSaldo           saldo a favor de la clienta, a precio de LISTA (Bruno 15-dic)
 *
 * Todas con `ref`: repetir la misma en la misma venta devuelve lo mismo. `db` conectado y SIN transacción: cada una abre la suya, con la
 * venta bloqueada. Devuelven `{ ok: true, diferencia, … }` o `{ ok: false, error: { codigo, mensaje, campo? } }`.
 *
 * 🔑 LA CUENTA REAL sale de la ruta del LOCAL, ⛔ la online: la clienta transfiere a la cuenta de Mercado Pago que miran la Caja y Pagos
 * recibidos, y el efectivo entra al cajón. (La ruta online es la de lo que cobra Tienda Nube, y ⛔ tiene efectivo.)
 */
import { randomUUID } from 'node:crypto'
import { cobroReal } from '../cuentas/cuentas.mjs'
import { contrariosDe } from '../stock/ajuste.mjs'
import { ajustarSinStock } from '../stock/sin-stock.mjs'
import { cuentaDe } from './armar.mjs'
import { cuentaDiferencia, estadoDiferencia, formasDe, FORMAS, pesos } from './diferencia.core.mjs'
import { fuentePagos } from './pagos-fuente.mjs'
import { leerConf } from './registrar.mjs'
import { faltaDniParaSaldo } from './cliente.mjs'

const q = async (db, sql, p = []) => (await db.query(sql, p)).rows
const falla = (codigo, mensaje, campo) => ({ ok: false, error: campo ? { codigo, mensaje, campo } : { codigo, mensaje } })
const UUID = /^[0-9a-f-]{36}$/i
const texto = (v, max = 300) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)
const plata = (n) => `$${Number(n).toLocaleString('es-AR', { maximumFractionDigits: 2 })}`
const CANAL_RUTA = 'local'
const NO_ES_PLATA = ['saldo', 'cuenta', 'entrega']
const MEDIO_DE = { Transferencia: 'transferencia', Efectivo: 'efectivo' }
/** BDI ⛔ tiene una «Transferencia» a secas: la que usa su Caja es ésta (medido 16-dic, 117 de 117 ventas de los últimos 20 días). */
const CUENTA_DE = { Transferencia: ['Transferencia', 'Transferencia AREBEN'], Efectivo: ['Efectivo'] }

/** La cuenta de cobro de la marca para esa forma de pago, o null. */
export function cuentaDeForma(marca, forma, cuentas) {
  const hay = cuentas.filter((c) => c.marca === marca && c.activa !== false && c.medio === MEDIO_DE[forma])
  for (const nombre of CUENTA_DE[forma] ?? []) { const c = hay.find((x) => x.nombre === nombre); if (c) return c }
  return hay.length === 1 ? hay[0] : null
}

/** ¿La base tiene la sql/105? (el código puede llegar antes que la migración). */
export const hayDiferencias = async (db) => (await q(db, `select to_regclass('venta_diferencia') is not null as hay`))[0].hay === true

const SQL_EVENTOS = `select id::text, que, monto::float, monto_lista::float, venta_pago_id::text, mp_pago_id, pago, encargada, nota, detalle, usuario, en
  from venta_diferencia where venta_id = $1 order by en, id`
const SQL_CORRECCIONES = `select id::text, tipo, motivo, detalle, usuario, creada_en, total_antes::float, total_despues::float
  from venta_correccion where venta_id = $1 order by creada_en, id`

/** La venta y cómo está su diferencia (dentro de la transacción del que llama si `bloquear`). */
async function leer(db, ventaId, { bloquear = false } = {}) {
  if (!UUID.test(String(ventaId ?? ''))) return falla('NO_ENCONTRADA', 'No está esa venta', 'venta_id')
  const [v] = await q(db, `select * from venta where id = $1${bloquear ? ' for update' : ''}`, [ventaId])
  if (!v) return falla('NO_ENCONTRADA', 'No está esa venta', 'venta_id')
  const correcciones = await q(db, SQL_CORRECCIONES, [v.id])
  const eventos = await q(db, SQL_EVENTOS, [v.id])
  const [{ cobrado }] = await q(db, `select coalesce(sum(monto), 0)::float as cobrado from ${await fuentePagos(db)} where venta_id = $1`, [v.id])
  const total = pesos(correcciones.length ? correcciones.at(-1).total_despues : v.total)
  const [tienda, tnId] = v.origen === 'tn' ? String(v.origen_ref ?? '').split(':') : []
  const [orden] = tienda && /^\d+$/.test(tnId ?? '') ? await q(db, 'select envio_tipo, estado from tn_orden where tienda = $1 and tn_id = $2', [tienda, tnId]) : []
  const retira = v.detalle?.cobro_erp?.retira_local === true || orden?.envio_tipo === 'pickup'
  return { ok: true, v, total, cobrado: pesos(cobrado), correcciones, eventos, retira, estadoPedido: orden?.estado ?? null, d: estadoDiferencia({ total, cobrado, correcciones, eventos }) }
}

/**
 * La diferencia de UNA venta: `null` si ⛔ tuvo un «Cambiar producto» (o está anulada, o la base ⛔ tiene la sql/105).
 * @returns {Promise<null | (ReturnType<typeof estadoDiferencia> & { total: number, cobrado: number, retira: boolean, formas: string[], estado_pedido: string|null, eventos: any[] })>}
 */
export async function diferenciaDe(db, { venta_id }) {
  if (!await hayDiferencias(db)) return null
  const l = await leer(db, venta_id)
  if (!l.ok || !l.d || l.v.estado === 'anulada') return null
  return salida(l)
}
const salida = (l) => ({ ...l.d, total: l.total, cobrado: l.cobrado, retira: l.retira, formas: formasDe(l.retira), estado_pedido: l.estadoPedido, eventos: l.eventos })

/** Una transacción con la venta bloqueada; la `ref` repetida devuelve lo que ya quedó. */
async function sobre(db, e, fn) {
  const usuario = texto(e?.usuario, 100)
  if (!usuario) return falla('ENTRADA_INVALIDA', 'Falta quién lo hace', 'usuario')
  const ref = texto(e?.ref, 120)
  if (!ref) return falla('ENTRADA_INVALIDA', 'Falta la referencia', 'ref')
  if (!await hayDiferencias(db)) return falla('SIN_TABLA', 'Todavía no disponible')
  await db.query('begin')
  try {
    const r = await (async () => {
      const l = await leer(db, e.venta_id, { bloquear: true })
      if (!l.ok) return l
      const [ya] = await q(db, `select 1 from venta_diferencia where venta_id = $1 and ref = $2 union all select 1 from venta_correccion where venta_id = $1 and ref = $2 limit 1`, [l.v.id, ref])
      if (ya) return { ok: true, ya_existia: true, diferencia: salida(l) }
      if (l.v.estado === 'anulada') return falla('ANULADA', `La venta ${l.v.numero} está anulada`)
      if (!l.d) return falla('SIN_CAMBIO', `La venta ${l.v.numero} no tiene un cambio de producto`)
      const h = await fn(l, { usuario, ref })
      if (!h.ok) return h
      return { ya_existia: false, ...h, diferencia: salida(await leer(db, l.v.id)) }
    })()
    await db.query(r.ok ? 'commit' : 'rollback')
    return r
  } catch (x) {
    await db.query('rollback').catch(() => {})
    // Dos a la vez con el mismo pago de Mercado Pago: el índice único frena al segundo.
    if (x?.code === '23505' && /venta_diferencia_pago_uq/.test(`${x.constraint ?? ''} ${x.message ?? ''}`)) return falla('PAGO_TOMADO', 'Ese pago ya está en otra venta', 'pago')
    if (x?.code === '23505' && /venta_diferencia_conectado_uq/.test(`${x.constraint ?? ''} ${x.message ?? ''}`)) return falla('YA_CONECTADO', 'Ese cobro ya tiene su pago')
    throw x
  }
}

async function anotar(db, l, { usuario, ref }, f) {
  const [r] = await q(db, `insert into venta_diferencia (empresa_id, marca, venta_id, que, monto, monto_lista, venta_pago_id, mp_pago_id, pago, encargada, nota, detalle, ref, usuario, prueba)
    values ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11, $12::jsonb, $13, $14, $15) returning id::text`,
  [l.v.empresa_id, l.v.marca, l.v.id, f.que, f.monto ?? null, f.monto_lista ?? null, f.venta_pago_id ?? null, f.pago ? f.pago.id : null,
    f.pago ? JSON.stringify({ monto: f.pago.monto, cuando: f.pago.cuando, origen: f.pago.origen, cuenta_id: f.pago.cuenta_id }) : null,
    f.encargada ?? null, f.nota ?? null, f.detalle ? JSON.stringify(f.detalle) : null, ref, usuario, l.v.prueba])
  return r.id
}

/** La fila de `venta_correccion` que cambia la bonificación o la forma (y con ellas el total). Devuelve la cuenta nueva. */
async function corregir(db, l, { usuario, ref }, { bonificacion, forma, motivo, encargada = null }) {
  const c = cuentaDiferencia({ bruto: l.d.bruto, bonificacion, forma })
  const total = pesos(l.total - l.d.pendiente + c.aCobrar)
  await q(db, `insert into venta_correccion (empresa_id, marca, venta_id, motivo, total_antes, total_despues, cobrado, diferencia, prueba, usuario, tipo, ref, detalle)
    values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'diferencia', $11, $12::jsonb)`,
  [l.v.empresa_id, l.v.marca, l.v.id, motivo, l.total, total, l.cobrado, pesos(total - l.cobrado), l.v.prueba, usuario, ref,
    JSON.stringify({ pedido: l.d.cambio.pedido, bonificacion: c.bonificacion || null, forma: c.forma, porcentaje: c.porcentaje || null, descuento_forma: c.descuento || null,
      antes: { bonificacion: l.d.bonificacion || null, forma: l.d.forma, pendiente: l.d.pendiente }, ...(encargada ? { encargada } : {}) })])
  return c
}

export function leerPago(p) {
  const id = texto(String(p?.id ?? ''), 40)
  const monto = pesos(p?.monto)
  const t = Date.parse(p?.cuando)
  if (!id || !(monto > 0) || !Number.isFinite(t)) return null
  return { id, monto, cuando: new Date(t).toISOString(), origen: texto(p.origen, 60), cuenta_id: p.cuenta_id == null ? null : String(p.cuenta_id) }
}

/** Los pagos `venta_pago` de la diferencia (± plata) en la venta. @returns {Promise<{ ids: string[] } | { error: any }>} */
async function insertarPagos(db, l, usuario, partes) {
  const conf = await leerConf(db, l.v.marca)
  const filas = []
  for (const p of partes) {
    const cuenta = p.cuenta ? cuentaDe(conf, l.v.marca, p.cuenta) : cuentaDeForma(l.v.marca, p.forma, conf.cuentas)
    if (!cuenta || NO_ES_PLATA.includes(cuenta.medio)) return { error: falla('CUENTA_DESCONOCIDA', `${l.v.marca} no tiene la cuenta de ${p.forma ?? 'ese medio'}`, 'cuenta') }
    const real = p.real ? { ok: true, cobro: p.real } : cobroReal({ monto: p.monto }, cuenta, { marca: l.v.marca, canal: CANAL_RUTA, en: p.en }, conf)
    if (!real.ok) return { error: falla(real.codigo, real.mensaje, 'cuenta') }
    filas.push({ id: randomUUID(), venta_id: l.v.id, cuenta_cobro_id: cuenta.id, base: p.monto, porcentaje: 0, descuento: 0, redondeo: 0, monto: p.monto, cobrado_en: p.en, cerrado_por: usuario, ...real.cobro })
  }
  await db.query('insert into venta_pago select * from jsonb_populate_recordset(null::venta_pago, $1::jsonb)', [JSON.stringify(filas)])
  return { ids: filas.map((f) => f.id) }
}

/** La plata entró cuando dice el pago, pero ⛔ antes que la venta (el mes de una venta ⛔ arranca antes que ella). */
export const cuandoEntro = (v, cuando) => new Date(Math.max(Date.parse(cuando), new Date(v.ocurrida_en).getTime())).toISOString()

/**
 * COBRAR la diferencia. Si la forma ⛔ es la del cambio, primero se recalcula (queda su corrección) y después se cobra.
 * @param {import('pg').ClientBase} db
 * @param {{ venta_id: string, forma: 'Transferencia'|'Efectivo', monto: number, pago?: { id: string, monto: number, cuando: string, origen?: string, cuenta_id?: string|number },
 *   comprobante?: { encargada: string, nota?: string }, usuario: string, ref: string, ahora?: Date }} e
 *   `monto`: lo que vio quien cobra; si la cuenta de ahora da otra cosa ⇒ `CAMBIO_EL_MONTO` (⛔ se cobra un monto viejo).
 *   Transferencia lleva `pago` (el elegido, del mismo monto) o `comprobante` (la encargada, ya validada por el monitor con su PIN).
 */
export const cobrarDiferencia = (db, e) => sobre(db, e, async (l, x) => {
  if (!FORMAS.includes(e.forma)) return falla('ENTRADA_INVALIDA', 'La forma de pago es Transferencia o Efectivo', 'forma')
  if (!formasDe(l.retira).includes(e.forma)) return falla('NO_RETIRA', 'En efectivo se cobra sólo si retira en el local', 'forma')
  if (l.d.estado !== 'a_cobrar') return falla('NADA_QUE_COBRAR', `La venta ${l.v.numero} no tiene diferencia por cobrar`)
  const pago = e.pago ? leerPago(e.pago) : null
  if (e.pago && !pago) return falla('ENTRADA_INVALIDA', 'El pago viene incompleto', 'pago')
  const encargada = texto(e.comprobante?.encargada, 100)
  const nota = texto(e.comprobante?.nota)
  if (e.forma === 'Transferencia' && !pago && !encargada) return falla('FALTA_PAGO', 'Falta el pago recibido o el comprobante verificado', 'pago')
  if (e.forma === 'Efectivo' && (pago || encargada)) return falla('ENTRADA_INVALIDA', 'En efectivo no lleva pago ni comprobante', 'forma')
  const aCobrar = e.forma === l.d.forma ? l.d.pendiente : cuentaDiferencia({ bruto: l.d.bruto, bonificacion: l.d.bonificacion, forma: e.forma }).aCobrar
  if (Math.abs(aCobrar - pesos(e.monto)) >= 1) return falla('CAMBIO_EL_MONTO', `Ahora son ${plata(aCobrar)}: volvé a abrir la ventana`, 'monto')
  if (pago && Math.abs(pago.monto - aCobrar) >= 1) return falla('MONTO_DISTINTO', `El pago es de ${plata(pago.monto)} y faltan ${plata(aCobrar)}`, 'pago')
  if (e.forma !== l.d.forma) await corregir(db, l, { usuario: x.usuario, ref: `${x.ref}:forma`.slice(0, 120) }, { bonificacion: l.d.bonificacion, forma: e.forma, motivo: 'Forma de pago' })
  const en = pago ? cuandoEntro(l.v, pago.cuando) : (e.ahora ?? new Date()).toISOString()
  const i = await insertarPagos(db, l, x.usuario, [{ forma: e.forma, monto: aCobrar, en }])
  if (i.error) return i.error
  await anotar(db, l, x, { que: 'cobro', monto: aCobrar, venta_pago_id: i.ids[0], pago, encargada, nota, detalle: { forma: e.forma } })
  return { ok: true, cobrado: aCobrar, venta_pago_id: i.ids[0] }
})

/**
 * La cobró LOGÍSTICA al entregar (`lib/tn/entrega.mjs`): SÓLO la diferencia, ⛔ el total. ⛔ recalcula: Logística cobró el número que le
 * muestra `amount-due`. `partes`: `[{ forma, monto, cuenta? }]`, que suman lo pendiente.
 */
export const cobrarDiferenciaEntrega = (db, e) => sobre(db, e, async (l, x) => {
  if (l.d.estado !== 'a_cobrar') return falla('NADA_QUE_COBRAR', `La venta ${l.v.numero} no tiene diferencia por cobrar`)
  const suma = pesos(e.partes.reduce((s, p) => s + p.monto, 0))
  if (Math.abs(suma - l.d.pendiente) > 1) return falla('MONTO_DISTINTO', `Se cobraron ${plata(suma)} y faltaban ${plata(l.d.pendiente)}`)
  const partes = e.partes.map((p, i) => ({ ...p, en: cuandoEntro(l.v, e.en), monto: i === e.partes.length - 1 ? pesos(p.monto + l.d.pendiente - suma) : pesos(p.monto) }))
  const i = await insertarPagos(db, l, x.usuario, partes)
  if (i.error) return i.error
  // Un cobro por parte; la `ref` va en el primero (es la que frena el reintento).
  for (const [n, p] of partes.entries()) await anotar(db, l, { usuario: x.usuario, ref: n ? `${x.ref}:${n + 1}`.slice(0, 120) : x.ref }, { que: 'cobro', monto: p.monto, venta_pago_id: i.ids[n], detalle: { forma: p.forma, entrega: e.entrega ?? null, ...(p.forma === 'Transferencia' ? { por_verificar: true } : {}) } })
  return { ok: true, cobrado: l.d.pendiente }
})

/** El pago que apareció después de cobrar sin él (con comprobante, o la transferencia que informó Logística). */
export const conectarPago = (db, e) => sobre(db, e, async (l, x) => {
  const pago = leerPago(e.pago)
  if (!pago) return falla('ENTRADA_INVALIDA', 'El pago viene incompleto', 'pago')
  const c = l.d.cobros.filter((k) => k.que === 'cobro' && !k.mp_pago_id && k.forma === 'Transferencia' && (!e.venta_pago_id || k.venta_pago_id === e.venta_pago_id)).at(-1)
  if (!c) return falla('YA_CONECTADO', 'Ese cobro ya tiene su pago')
  if (Math.abs(pago.monto - c.monto) >= 1) return falla('MONTO_DISTINTO', `El pago es de ${plata(pago.monto)} y se cobraron ${plata(c.monto)}`, 'pago')
  await anotar(db, l, x, { que: 'pago_conectado', monto: c.monto, venta_pago_id: c.venta_pago_id, pago })
  return { ok: true }
})

/** «No es este»: ⛔ se vuelve a ofrecer en esta venta (para otra sigue libre). */
export const descartarPago = (db, e) => sobre(db, e, async (l, x) => {
  const pago = leerPago(e.pago)
  if (!pago) return falla('ENTRADA_INVALIDA', 'El pago viene incompleto', 'pago')
  if (!l.d.descartados.includes(pago.id)) await anotar(db, l, x, { que: 'descarte', pago })
  return { ok: true }
})

/**
 * La bonificación (con la encargada) y/o la forma de pago, hasta que se cobra.
 * @param {{ venta_id: string, bonificacion?: number, forma?: string, encargada?: string, usuario: string, ref: string }} e
 */
export const editarDiferencia = (db, e) => sobre(db, e, async (l, x) => {
  if (!l.d.editable) return falla('CERRADA', 'La diferencia ya está cerrada: no se corrige')
  const cambiaBon = e.bonificacion !== undefined && e.bonificacion !== null && e.bonificacion !== ''
  const bonificacion = cambiaBon ? pesos(e.bonificacion) : l.d.bonificacion
  if (!Number.isFinite(bonificacion) || bonificacion < 0 || bonificacion > l.d.bruto + 0.01) return falla('ENTRADA_INVALIDA', `La bonificación va de $0 a ${plata(l.d.bruto)}`, 'bonificacion')
  const encargada = texto(e.encargada, 100)
  const otraBon = Math.abs(bonificacion - l.d.bonificacion) > 0.009
  if (otraBon && !encargada) return falla('FALTA_PIN', 'La bonificación necesita el PIN de la encargada', 'encargada')
  const forma = e.forma ?? l.d.forma ?? 'Transferencia'
  if (!formasDe(l.retira).includes(forma)) return falla(FORMAS.includes(forma) ? 'NO_RETIRA' : 'ENTRADA_INVALIDA', FORMAS.includes(forma) ? 'En efectivo se cobra sólo si retira en el local' : 'La forma de pago es Transferencia o Efectivo', 'forma')
  if (!otraBon && forma === l.d.forma) return falla('SIN_CAMBIO', 'Ya está así')
  await corregir(db, l, x, { bonificacion, forma, motivo: otraBon ? 'Bonificación' : 'Forma de pago', encargada: otraBon ? encargada : null })
  return { ok: true }
})

/** El ajuste «Sin stock» vigente de un cambio (el que hizo el cambio o el de una corrección del motivo), o null. */
async function ajusteSinStock(db, v, correccionId) {
  const [a] = await q(db, `select * from stock_ajuste where linea = $1 and (ref = $2 or ref like $2 || ':%') and estado = 'aplicado' order by numero desc limit 1 for update`, [v.marca, `cambio-sin-stock:${correccionId}`])
  return a ?? null
}

/**
 * El motivo del último cambio. A «Sin stock»: lo que salió ⛔ existe ⇒ sale del libro (el mismo ajuste que hace el cambio). Desde «Sin
 * stock»: ese ajuste se deshace con su movimiento contrario, y queda `eliminado`. La de prueba ⛔ ajusta.
 * Devuelve `salieron` (lo que salió en el cambio): el monitor abre con eso la Alerta de stock.
 */
export const editarMotivo = (db, e) => sobre(db, e, async (l, x) => {
  const motivo = texto(e.motivo, 60)
  if (!motivo) return falla('ENTRADA_INVALIDA', 'Falta el motivo', 'motivo')
  if (motivo === l.d.motivo) return falla('SIN_CAMBIO', 'Ya está así')
  const salieron = await q(db, `select l.product_id::text, l.size_id::text, l.sku, -l.cantidad as cantidad from venta_correccion_renglon r join venta_linea l on l.id = r.venta_linea_id
    where r.correccion_id = $1 and l.cantidad < 0 order by l.n`, [l.d.cambio.id])
  const renglones = salieron.map((r) => ({ product_id: Number(r.product_id), size_id: Number(r.size_id), sku: r.sku, cantidad: Number(r.cantidad) }))
  let ajuste = null
  if (!l.v.prueba && renglones.length && (motivo === 'Sin stock') !== (l.d.motivo === 'Sin stock')) {
    const vigente = await ajusteSinStock(db, l.v, l.d.cambio.id)
    if (motivo === 'Sin stock' && !vigente) {
      const quedan = new Map((await q(db, 'select product_id, size_id, sum(cantidad)::int as n from venta_linea where venta_id = $1 group by product_id, size_id', [l.v.id])).map((r) => [`${r.product_id}:${r.size_id}`, r.n]))
      const [tienda, tnId] = String(l.v.origen_ref ?? '').split(':')
      const a = await ajustarSinStock(db, { linea: l.v.marca, deposito: l.v.deposito, usuario: x.usuario, ref: `cambio-sin-stock:${l.d.cambio.id}:${x.ref}`,
        detalle: `Sin stock: cambio del pedido ${l.d.cambio.pedido ?? ''} (venta ${l.v.numero})`.replace('  ', ' '),
        pedido: tienda && /^\d+$/.test(tnId ?? '') ? { tienda, tn_id: tnId, numero: l.d.cambio.pedido } : null,
        faltan: renglones.map((r) => ({ ...r, quedan: Math.max(0, quedan.get(`${r.product_id}:${r.size_id}`) ?? 0) })) })
      if (!a.ok) return a
      if (a.ajuste) ajuste = { numero: a.ajuste.numero, deposito: a.ajuste.deposito, deshecho: false }
    } else if (motivo !== 'Sin stock' && vigente) {
      const filas = (await q(db, 'select * from stock_ajuste_renglon where ajuste_id = $1 order by n', [vigente.id])).map((r) => ({ ...r, product_id: Number(r.product_id), size_id: Number(r.size_id) }))
      const ahora = new Date()
      await db.query(`insert into stock_movimiento (linea, product_id, size_id, sku, barcode, deposito, cantidad, tipo, origen, clave, origen_ref, ocurrido_en, hora_exacta, grupo, detalle)
        select linea, product_id, size_id, sku, barcode, deposito, cantidad, tipo, origen, clave, origen_ref, ocurrido_en, hora_exacta, grupo, detalle
        from jsonb_populate_recordset(null::stock_movimiento, $1::jsonb)`, [JSON.stringify(contrariosDe(vigente, filas, ahora))])
      await db.query(`update stock_ajuste set estado = 'eliminado', eliminado_por = $2, eliminado_en = $3 where id = $1`, [vigente.id, x.usuario, ahora.toISOString()])
      ajuste = { numero: Number(vigente.numero), deposito: vigente.deposito, deshecho: true }
    }
  }
  await anotar(db, l, x, { que: 'motivo', detalle: { antes: l.d.motivo, despues: motivo, ...(ajuste ? { ajuste } : {}) } })
  return { ok: true, ajuste, salieron: renglones, deposito: l.v.deposito, pedido: l.d.cambio.pedido, numero: Number(l.v.numero) }
})

/** «Devolver la plata»: queda «Pendiente de devolución» hasta que Administración la devuelve de verdad. ⛔ frena el envío. */
export const pedirDevolucion = (db, e) => sobre(db, e, async (l, x) => {
  if (l.d.estado === 'pendiente_devolucion') return falla('YA_PEDIDA', 'La devolución ya está pendiente')
  if (l.d.estado !== 'a_devolver') return falla('NADA_QUE_DEVOLVER', `La venta ${l.v.numero} no tiene diferencia a devolver`)
  await anotar(db, l, x, { que: 'pide_plata', monto: l.d.favor.plata })
  return { ok: true, monto: l.d.favor.plata, numero: Number(l.v.numero), pedido: l.d.cambio.pedido, marca: l.v.marca }
})

/** Las cuentas con las que pagó la venta (neto en plata), la que más pagó primero: por ahí vuelve si ⛔ se elige otra. */
async function cuentasPagadas(db, ventaId) {
  return q(db, `select p.cuenta_cobro_id::text as id, c.nombre, c.medio as cuenta_medio, p.medio, p.cuenta_real_id::text, sum(p.monto)::float as monto
    from ${await fuentePagos(db)} p join cuenta_cobro c on c.id = p.cuenta_cobro_id
    where p.venta_id = $1 and c.medio not in ('saldo', 'cuenta', 'entrega') group by 1, 2, 3, 4, 5 having sum(p.monto) > 0 order by 6 desc, 2`, [ventaId])
}

/** Administración ya devolvió la plata: un pago en NEGATIVO por `cuenta` (id), y el cobro queda «Cobrada». */
export const registrarDevolucion = (db, e) => sobre(db, e, async (l, x) => {
  if (l.d.estado !== 'pendiente_devolucion') return falla('NADA_QUE_DEVOLVER', `La venta ${l.v.numero} no tiene una devolución pendiente`)
  const monto = l.d.favor.plata
  if (e.monto != null && Math.abs(pesos(e.monto) - monto) >= 1) return falla('CAMBIO_EL_MONTO', `Ahora son ${plata(monto)}: volvé a abrir la ventana`, 'monto')
  const pagadas = await cuentasPagadas(db, l.v.id)
  const cuenta = e.cuenta ? String(e.cuenta) : pagadas[0]?.id
  if (!cuenta) return falla('CUENTA_DESCONOCIDA', 'Falta por dónde se devolvió', 'cuenta')
  // Si vuelve por donde pagó, sale de la misma cuenta real (como la devolución de una venta, §17).
  const igual = pagadas.find((p) => p.id === cuenta)
  const i = await insertarPagos(db, l, x.usuario, [{ cuenta, monto: -monto, en: (e.ahora ?? new Date()).toISOString(), ...(igual ? { real: { medio: igual.medio ?? null, cuenta_real_id: igual.cuenta_real_id ?? null } } : {}) }])
  if (i.error) return i.error
  await anotar(db, l, x, { que: 'devolucion', monto, venta_pago_id: i.ids[0], nota: texto(e.nota) })
  return { ok: true, monto }
})

/** Saldo a favor de la clienta, a precio de LISTA. Vale desde que hay plata a favor; pedida la devolución ⛔ (son una o la otra). */
export const dejarSaldo = (db, e) => sobre(db, e, async (l, x) => {
  if (l.d.estado !== 'a_devolver') return falla(l.d.estado === 'pendiente_devolucion' ? 'YA_PEDIDA' : 'NADA_QUE_DEVOLVER', l.d.estado === 'pendiente_devolucion' ? 'La devolución ya está pendiente' : `La venta ${l.v.numero} no tiene diferencia a devolver`)
  const sinDni = await faltaDniParaSaldo(db, l.v.cliente_id)
  if (sinDni) return sinDni
  const { plata: monto, lista } = l.d.favor
  await q(db, `insert into saldo_favor_movimiento (empresa_id, marca, cliente_id, venta_id, monto, tipo, prueba, usuario) values ($1, $2, $3, $4, $5, 'cambio', $6, $7)`,
    [l.v.empresa_id, l.v.marca, l.v.cliente_id, l.v.id, lista, l.v.prueba, x.usuario])
  await anotar(db, l, x, { que: 'saldo', monto, monto_lista: lista })
  return { ok: true, monto: lista }
})

/** Los pagos de Mercado Pago que ya tomó una diferencia (de ventas sin anular): la Caja y los demás cruces ⛔ los ofrecen. */
export async function pagosTomadosPorDiferencias(db) {
  if (!await hayDiferencias(db)) return []
  const [{ hay }] = await q(db, `select to_regclass('cambio_envio_pago') is not null as hay`) // los del cambio con envío (sql/107)
  const cambios = hay ? (await q(db, `select mp_pago_id from cambio_envio_pago where mp_pago_id is not null and que in ('cobro', 'pago_conectado')`)).map((r) => r.mp_pago_id) : []
  return cambios.concat(await q(db, `select d.mp_pago_id from venta_diferencia d where d.mp_pago_id is not null and d.que in ('cobro', 'pago_conectado')`).then((l) => l.map((r) => r.mp_pago_id)))
}
