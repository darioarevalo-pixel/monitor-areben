/**
 * LA PLATA DEL CAMBIO CON ENVÍO (sql/107; Bruno 14/17-dic-2026, Tablero 2557 parte 3). La cuenta es `cambio-envio.core.mjs`; acá se lee y
 * se escribe. La plata queda EN EL CAMBIO (`cambio_envio_pago`), ⛔ en la venta original: al cerrarse (parte 4) pasa a la venta del cambio.
 *
 *   ponerEnvio           el envío que faltaba, o el nuevo monto (pagado, sólo sube)
 *   ponerForma           Transferencia (−10% sobre la diferencia) o Mercado Pago (a lista), hasta el primer cobro
 *   cobrarCambio         por transferencia UN pago (envío + diferencia); por Mercado Pago, sólo la diferencia
 *   conectarPagoCambio   el pago que apareció después de cobrar con comprobante
 *   descartarPagoCambio  «No es este»: ese pago ⛔ se vuelve a ofrecer en este cambio
 *   pedirDevolucionCambio · dejarSaldoCambio      qué se hace con la diferencia a favor
 *   registrarDevolucionCambio  Administración ya devolvió: la diferencia a favor, o TODO lo de un cambio cancelado
 *
 * Todas con `{ id, marca, usuario, ref }`: repetir la misma ref en el mismo cambio devuelve lo mismo. `db` conectado y SIN transacción: cada
 * una abre la suya con la venta y el cambio bloqueados. Devuelven `{ ok: true, cambio, … }` o `{ ok: false, error: { codigo, mensaje, campo? } }`.
 *
 * 🔑 La transferencia entra por la ruta del LOCAL (la cuenta que miran la Caja y Pagos recibidos, como la diferencia del 16-dic); el enlace
 * de Mercado Pago, por la ONLINE. ⛔ `costo_plataforma`: Tienda Nube ⛔ ve este cobro.
 */
import { cobroReal, medioDeCuenta } from '../cuentas/cuentas.mjs'
import { hayCambioEnvio } from '../pedido/apartado.mjs'
import { cuentaDe } from './armar.mjs'
import { unCambio } from './cambio-envio.mjs'
import { diferenciaConForma, FORMAS_CAMBIO } from './cambio-envio.core.mjs'
import { pesos } from './diferencia.core.mjs'
import { cuandoEntro, cuentaDeForma, leerPago } from './diferencia.mjs'
import { fuentePagos, hayPlataDeCambios } from './pagos-fuente.mjs'
import { leerConf } from './registrar.mjs'

const q = async (db, sql, p = []) => (db.q ? db.q(sql, p) : (await db.query(sql, p)).rows)
const falla = (codigo, mensaje, campo) => ({ ok: false, error: campo ? { codigo, mensaje, campo } : { codigo, mensaje } })
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const texto = (v, max = 300) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)
const plata = (n) => `$${Number(n).toLocaleString('es-AR', { maximumFractionDigits: 2 })}`
const distinto = (a, b) => Math.abs(pesos(a) - pesos(b)) >= 1
const RUTA = { Transferencia: 'local', 'Mercado Pago': 'online' }

/**
 * Una transacción con la venta y el cambio bloqueados; la `ref` repetida devuelve lo que ya quedó. Por defecto sólo el que está en curso y
 * todavía ⛔ se envió a preparar; `cancelado`, `enviado` y `cerrado` dicen en qué otros momentos vale esa acción.
 */
export async function sobre(db, e, { cancelado = false, enviado = false, cerrado = false } = {}, fn) {
  const usuario = texto(e?.usuario, 100), ref = texto(e?.ref, 120)
  if (!usuario) return falla('ENTRADA_INVALIDA', 'Falta quién lo hace', 'usuario')
  if (!ref) return falla('ENTRADA_INVALIDA', 'Falta la referencia', 'ref')
  if (!UUID.test(String(e?.id ?? ''))) return falla('ENTRADA_INVALIDA', 'Falta el cambio', 'id')
  if (!(await hayCambioEnvio(db)) || !(await hayPlataDeCambios(db))) return falla('FALTA_LA_TABLA', 'Todavía no disponible.')
  await db.query('begin')
  try {
    const r = await (async () => {
      const [v] = await q(db, `select id::text, empresa_id, marca, numero::int, estado, ocurrida_en, cliente_id::text, origen_ref, prueba, detalle from venta
        where id = (select venta_id from cambio_envio where id = $1 and marca = $2) for update`, [e.id, e.marca])
      if (!v) return falla('NO_ENCONTRADA', 'Ese cambio no existe')
      await q(db, 'select 1 from cambio_envio where id = $1 for update', [e.id])
      const c = await unCambio(db, e.id)
      const [ya] = await q(db, 'select 1 from cambio_envio_pago where cambio_id = $1 and ref = $2', [c.id, ref])
      if (ya) return { ok: true, ya_existia: true, cambio: c }
      if (c.estado === 'cancelado' && !cancelado) return falla('CANCELADO', 'El cambio está cancelado')
      if (c.estado === 'cerrado' && !cerrado) return falla('CERRADO', 'El cambio ya se cerró')
      if (c.estado === 'en_curso' && c.enviado_en && !enviado) return falla('ENVIADO', 'El pedido ya se envió a preparar')
      const h = await fn({ v, c }, { usuario, ref })
      return h.ok ? { ya_existia: false, ...h, cambio: await unCambio(db, c.id) } : h
    })()
    await db.query(r.ok ? 'commit' : 'rollback')
    return r
  } catch (x) {
    await db.query('rollback').catch(() => {})
    const cual = `${x?.constraint ?? ''} ${x?.message ?? ''}`
    if (x?.code === '23505' && /cambio_envio_pago_mp_uq/.test(cual)) return falla('PAGO_TOMADO', 'Ese pago ya está en otra venta', 'pago')
    if (x?.code === '23505' && /cambio_envio_pago_conectado_uq/.test(cual)) return falla('YA_CONECTADO', 'Ese cobro ya tiene su pago')
    throw x
  }
}

export async function anotar(db, { v, c }, { usuario, ref }, f) {
  const m = f.cobro ?? {}
  await q(db, `insert into cambio_envio_pago (cambio_id, que, monto, monto_envio, monto_diferencia, monto_lista, cuenta_cobro_id, medio, cuenta_real_id, comision, acredita_el,
      cobrado_en, cobro_id, mp_pago_id, pago, encargada, nota, detalle, ref, usuario, prueba)
    values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15::jsonb, $16, $17, $18::jsonb, $19, $20, $21)`,
  [c.id, f.que, f.monto ?? null, f.monto_envio ?? 0, f.monto_diferencia ?? 0, f.monto_lista ?? null, f.cuenta ?? null, m.medio ?? null, m.cuenta_real_id ?? null, m.comision ?? null, m.acredita_el ?? null,
    f.en ?? null, f.cobro_id ?? null, f.pago?.id ?? null, f.pago ? JSON.stringify({ monto: f.pago.monto, cuando: f.pago.cuando, origen: f.pago.origen, cuenta_id: f.pago.cuenta_id }) : null,
    f.encargada ?? null, f.nota ?? null, f.detalle ? JSON.stringify(f.detalle) : null, ref, usuario, v.prueba])
}

/** Un pago de Mercado Pago que ya confirmó la diferencia de un pedido de esta base ⛔ vale (el índice de acá ⛔ la ve). */
async function tomadoPorUnaDiferencia(db, pago) {
  const [{ hay }] = await q(db, `select to_regclass('venta_diferencia') is not null as hay`)
  return hay && (await q(db, `select 1 from venta_diferencia where mp_pago_id = $1 and que in ('cobro', 'pago_conectado')`, [pago.id])).length > 0
}

/** La cuenta de cobro de esa forma en la marca, con su cuenta real, comisión y acreditación. */
function cuentaPara(conf, marca, forma, monto, en) {
  const cuenta = forma === 'Mercado Pago' ? conf.cuentas.find((c) => c.marca === marca && c.activa !== false && medioDeCuenta(c) === 'mp') : cuentaDeForma(marca, forma, conf.cuentas)
  if (!cuenta) return falla('CUENTA_DESCONOCIDA', `${marca} no tiene la cuenta de ${forma}`, 'cuenta')
  const real = cobroReal({ monto }, cuenta, { marca, canal: RUTA[forma], en }, conf)
  return real.ok ? { ok: true, cuenta: cuenta.id, cobro: real.cobro } : falla(real.codigo, real.mensaje, 'cuenta')
}

/** El envío: el que faltaba o su nuevo monto. Ya pagado ⛔ baja de lo pagado; si sube, se cobra lo que falta. */
export const ponerEnvio = (db, e) => sobre(db, e, {}, async (l, x) => {
  const envio = pesos(e.envio)
  if (!(envio > 0 && envio < 10_000_000)) return falla('ENTRADA_INVALIDA', 'El envío no es un monto válido', 'envio')
  if (envio === l.c.envio) return falla('SIN_CAMBIO', 'Ya está así')
  const pagado = l.c.plata.pagado.envio
  if (envio < pagado) return falla('ENVIO_PAGADO', `Ya pagado: el envío no baja de ${plata(pagado)}.`, 'envio')
  await q(db, 'update cambio_envio set envio = $2 where id = $1', [l.c.id, envio])
  await anotar(db, l, x, { que: 'envio', detalle: { antes: l.c.envio, despues: envio } })
  return { ok: true }
})

async function cambiarForma(db, l, x, forma) {
  await q(db, 'update cambio_envio set forma = $2 where id = $1', [l.c.id, forma])
  await anotar(db, l, x, { que: 'forma', detalle: { antes: l.c.forma, despues: forma, monto: diferenciaConForma(l.c.diferencia, forma).monto } })
}

/** Cómo paga la diferencia, hasta el primer cobro. */
export const ponerForma = (db, e) => sobre(db, e, {}, async (l, x) => {
  if (!FORMAS_CAMBIO.includes(e.forma)) return falla('ENTRADA_INVALIDA', 'La forma de pago es Transferencia o Mercado Pago', 'forma')
  if (!l.c.plata.diferencia) return falla('NADA_QUE_COBRAR', 'El cambio no tiene diferencia por cobrar')
  if (e.forma === l.c.forma) return falla('SIN_CAMBIO', 'Ya está así')
  if (!l.c.plata.forma_editable) return falla('YA_COBRADO', 'Ya se cobró: la forma de pago no se corrige')
  await cambiarForma(db, l, x, e.forma)
  return { ok: true }
})

/**
 * COBRAR. `por`: 'Transferencia' (el envío + la diferencia, si va por ahí: UN pago) o 'Mercado Pago' (sólo la diferencia). `forma`: la de la
 * diferencia, si se cambió en la misma ventana. `monto`: lo que vio quien cobra; si ahora da otra cosa ⇒ `CAMBIO_EL_MONTO`.
 * La transferencia lleva `pago` (el elegido, del mismo monto) o `comprobante` (la encargada, que el monitor ya validó con su PIN). El enlace
 * de Mercado Pago ⛔ está en Pagos recibidos: siempre con comprobante.
 * @param {import('pg').ClientBase} db
 * @param {{ id: string, marca: string, por: string, forma?: string|null, monto: number, pago?: any, comprobante?: { encargada: string, nota?: string }, usuario: string, ref: string, ahora?: Date }} e
 */
export const cobrarCambio = (db, e) => sobre(db, e, {}, async (l, x) => {
  if (!FORMAS_CAMBIO.includes(e.por)) return falla('ENTRADA_INVALIDA', 'Se cobra por Transferencia o Mercado Pago', 'por')
  if (l.c.envio == null) return falla('FALTA_ENVIO', 'Falta el envío', 'envio')
  const forma = l.c.plata.diferencia ? e.forma ?? l.c.forma : null
  if (l.c.plata.diferencia) {
    if (!FORMAS_CAMBIO.includes(forma)) return falla('FALTA_FORMA', 'Falta la forma de pago de la diferencia', 'forma')
    if (forma !== l.c.forma) {
      if (!l.c.plata.forma_editable) return falla('YA_COBRADO', 'Ya se cobró: la forma de pago no se corrige', 'forma')
      await cambiarForma(db, l, { usuario: x.usuario, ref: `${x.ref}:forma`.slice(0, 120) }, forma)
      l.c = await unCambio(db, l.c.id)
    }
  }
  const p = l.c.plata, t = p.transferencia
  const aCobrar = e.por === 'Transferencia' ? t.monto : p.mercado_pago
  if (!(aCobrar > 0)) return falla('NADA_QUE_COBRAR', `No falta cobrar nada por ${e.por}`)
  if (distinto(aCobrar, e.monto)) return falla('CAMBIO_EL_MONTO', `Ahora son ${plata(aCobrar)}: volvé a abrir la ventana`, 'monto')
  const pago = e.pago ? leerPago(e.pago) : null, encargada = texto(e.comprobante?.encargada, 100)
  if (e.pago && !pago) return falla('ENTRADA_INVALIDA', 'El pago viene incompleto', 'pago')
  if (pago && e.por !== 'Transferencia') return falla('ENTRADA_INVALIDA', 'Mercado Pago se cobra con el comprobante verificado', 'pago')
  if (!pago && !encargada) return falla('FALTA_PAGO', 'Falta el pago recibido o el comprobante verificado', 'pago')
  if (pago && distinto(pago.monto, aCobrar)) return falla('MONTO_DISTINTO', `El pago es de ${plata(pago.monto)} y faltan ${plata(aCobrar)}`, 'pago')
  if (pago && await tomadoPorUnaDiferencia(db, pago)) return falla('PAGO_TOMADO', 'Ese pago ya está en otra venta', 'pago')
  const en = pago ? cuandoEntro(l.v, pago.cuando) : (e.ahora ?? new Date()).toISOString()
  const cuenta = cuentaPara(await leerConf(db, l.v.marca), l.v.marca, e.por, aCobrar, en)
  if (!cuenta.ok) return cuenta
  await anotar(db, l, x, { que: 'cobro', monto: aCobrar, monto_envio: e.por === 'Transferencia' ? t.envio : 0, monto_diferencia: e.por === 'Transferencia' ? t.diferencia : aCobrar,
    cuenta: cuenta.cuenta, cobro: cuenta.cobro, en, pago, encargada: pago ? null : encargada, nota: texto(e.comprobante?.nota), detalle: { forma: e.por } })
  return { ok: true, cobrado: aCobrar }
})

/** El pago que apareció después de cobrar la transferencia con comprobante. */
export const conectarPagoCambio = (db, e) => sobre(db, e, { cancelado: true, enviado: true, cerrado: true }, async (l, x) => {
  const pago = leerPago(e.pago)
  if (!pago) return falla('ENTRADA_INVALIDA', 'El pago viene incompleto', 'pago')
  const sin = l.c.plata.cobros.filter((k) => k.que === 'cobro' && !k.mp_pago_id && k.forma === 'Transferencia' && (!e.cobro_id || k.id === e.cobro_id))
  if (!sin.length) return falla('YA_CONECTADO', 'Ese cobro ya tiene su pago')
  const cobro = sin.findLast((k) => !distinto(k.monto, pago.monto))
  if (!cobro) return falla('MONTO_DISTINTO', `El pago es de ${plata(pago.monto)} y se cobraron ${plata(sin.at(-1).monto)}`, 'pago')
  if (await tomadoPorUnaDiferencia(db, pago)) return falla('PAGO_TOMADO', 'Ese pago ya está en otra venta', 'pago')
  await anotar(db, l, x, { que: 'pago_conectado', monto: cobro.monto, cobro_id: cobro.id, pago })
  return { ok: true }
})

/** «No es este»: ⛔ se vuelve a ofrecer en este cambio (para otra venta sigue libre). */
export const descartarPagoCambio = (db, e) => sobre(db, e, { enviado: true, cerrado: true }, async (l, x) => {
  const pago = leerPago(e.pago)
  if (!pago) return falla('ENTRADA_INVALIDA', 'El pago viene incompleto', 'pago')
  if (!l.c.plata.descartados.includes(pago.id)) await anotar(db, l, x, { que: 'descarte', pago })
  return { ok: true }
})

const frenoDelFavor = (favor) => (!favor ? falla('NADA_QUE_DEVOLVER', 'El cambio no tiene diferencia a favor')
  : favor.estado === 'pendiente_devolucion' ? falla('YA_PEDIDA', 'La devolución ya está pendiente')
    : favor.estado !== 'a_decidir' ? falla('NADA_QUE_DEVOLVER', 'La diferencia a favor ya se resolvió') : null)

/** «Devolver la plata»: queda «Pendiente de devolución» hasta que Administración la devuelve de verdad. ⛔ frena el envío. */
export const pedirDevolucionCambio = (db, e) => sobre(db, e, { enviado: true, cerrado: true }, async (l, x) => {
  const f = l.c.plata.favor, freno = frenoDelFavor(f)
  if (freno) return freno
  await anotar(db, l, x, { que: 'pide_plata', monto: f.plata })
  return { ok: true, monto: f.plata }
})

/** Saldo a favor de la clienta, a precio de LISTA. */
export const dejarSaldoCambio = (db, e) => sobre(db, e, { enviado: true, cerrado: true }, async (l, x) => {
  const f = l.c.plata.favor, freno = frenoDelFavor(f)
  if (freno) return freno
  if (!l.v.cliente_id) return falla('FALTA_CLIENTE', 'La venta no tiene cliente: para dejar saldo a favor hace falta', 'cliente')
  await moverSaldo(db, l.v, f.lista, 'cambio', x.usuario)
  await anotar(db, l, x, { que: 'saldo', monto: f.plata, monto_lista: f.lista })
  return { ok: true, monto: f.lista }
})
const moverSaldo = (db, v, monto, tipo, usuario) => q(db, `insert into saldo_favor_movimiento (empresa_id, marca, cliente_id, venta_id, monto, tipo, prueba, usuario) values ($1, $2, $3, $4, $5, $6, $7, $8)`,
  [v.empresa_id, v.marca, v.cliente_id, v.id, monto, tipo, v.prueba, usuario])

/**
 * Administración ya devolvió. La diferencia a favor sale por donde pagó la COMPRA; lo de un cambio cancelado, por donde entró cada cobro (una
 * salida por cuenta). `cuenta`: si se devolvió por otra, TODO sale de ésa.
 * Ya cerrado, la salida se escribe también en la venta del cambio: `cambio_envio_plata` ⛔ lo mira más.
 */
export const registrarDevolucionCambio = (db, e) => sobre(db, e, { cancelado: true, enviado: true, cerrado: true }, async (l, x) => {
  const monto = l.c.plata.pendiente_devolucion
  if (!(monto > 0)) return falla('NADA_QUE_DEVOLVER', 'El cambio no tiene una devolución pendiente')
  if (e.monto != null && distinto(e.monto, monto)) return falla('CAMBIO_EL_MONTO', `Ahora son ${plata(monto)}: volvé a abrir la ventana`, 'monto')
  const pagadas = l.c.estado === 'cancelado'
    ? await q(db, `select cuenta_cobro_id::text as id, medio, cuenta_real_id::text, sum(monto)::float as monto from cambio_envio_plata where cambio_id = $1 group by 1, 2, 3 having sum(monto) > 0 order by 4 desc, 1`, [l.c.id])
    : await q(db, `select p.cuenta_cobro_id::text as id, p.medio, p.cuenta_real_id::text, sum(p.monto)::float as monto from ${await fuentePagos(db)} p join cuenta_cobro c on c.id = p.cuenta_cobro_id
        where p.venta_id = $1 and c.medio not in ('saldo', 'cuenta', 'entrega') group by 1, 2, 3 having sum(p.monto) > 0 order by 4 desc, 1`, [l.v.id])
  const en = (e.ahora ?? new Date()).toISOString()
  let salidas
  if (!e.cuenta && l.c.estado === 'cancelado') salidas = pagadas
  else {
    const igual = e.cuenta ? pagadas.find((p) => p.id === String(e.cuenta)) : pagadas[0]
    if (igual) salidas = [{ ...igual, monto }]
    else {
      const conf = await leerConf(db, l.v.marca), cuenta = e.cuenta ? cuentaDe(conf, l.v.marca, String(e.cuenta)) : null
      if (!cuenta || ['saldo', 'cuenta', 'entrega'].includes(cuenta.medio)) return falla('CUENTA_DESCONOCIDA', 'Falta por dónde se devolvió', 'cuenta')
      const real = cobroReal({ monto: -monto }, cuenta, { marca: l.v.marca, canal: 'local', en }, conf)
      if (!real.ok) return falla(real.codigo, real.mensaje, 'cuenta')
      salidas = [{ id: cuenta.id, monto, medio: real.cobro.medio, cuenta_real_id: real.cobro.cuenta_real_id }]
    }
  }
  for (const [n, s] of salidas.entries()) {
    await anotar(db, l, { usuario: x.usuario, ref: n ? `${x.ref}:${n + 1}`.slice(0, 120) : x.ref }, { que: 'devolucion', monto: pesos(s.monto), cuenta: s.id, cobro: { medio: s.medio, cuenta_real_id: s.cuenta_real_id }, en, nota: texto(e.nota) })
  }
  if (l.c.estado === 'cerrado') await q(db, `insert into venta_devolucion (empresa_id, marca, venta_id, forma, cuenta_cobro_id, medio, cuenta_real_id, monto, prueba, usuario, ocurrida_en)
    select $1, $2, $3, 'plata', x.id, x.medio, x.cuenta_real_id, x.monto, $4, $5, $6 from jsonb_to_recordset($7::jsonb) as x(id uuid, medio text, cuenta_real_id uuid, monto numeric)`,
  [l.v.empresa_id, l.v.marca, l.c.venta_cambio_id, l.v.prueba, x.usuario, en, JSON.stringify(salidas)])
  return { ok: true, monto }
})

/**
 * Al CANCELAR (dentro de la transacción del que cancela): lo cobrado queda para devolver solo, por la cuenta. ⛔ deja si la diferencia a
 * favor ya se devolvió o si ya se usó el saldo: eso se arregla con «Pasar a devolución» (parte 7). El saldo sin usar se da vuelta.
 */
export async function soltarPlata(db, { cambio_id, usuario }) {
  if (!(await hayPlataDeCambios(db))) return { ok: true }
  const eventos = await q(db, `select p.que, p.monto_lista::float from cambio_envio_pago p where p.cambio_id = $1 and p.que in ('devolucion', 'saldo')`, [cambio_id])
  if (eventos.some((x) => x.que === 'devolucion')) return falla('FAVOR_DEVUELTO', 'Ya se devolvió la diferencia: no se puede cancelar')
  const saldo = eventos.find((x) => x.que === 'saldo')
  if (!saldo) return { ok: true }
  const [v] = await q(db, 'select id::text, empresa_id, marca, cliente_id::text, prueba from venta where id = (select venta_id from cambio_envio where id = $1)', [cambio_id])
  await q(db, 'select 1 from cliente where id = $1 for update', [v.cliente_id])
  const [{ queda }] = await q(db, 'select coalesce(sum(monto), 0)::float as queda from saldo_favor_movimiento where cliente_id = $1 and marca = $2 and prueba = $3', [v.cliente_id, v.marca, v.prueba])
  if (queda < saldo.monto_lista - 0.01) return falla('SALDO_USADO', 'Ya se usó el saldo a favor: no se puede cancelar')
  await moverSaldo(db, v, -saldo.monto_lista, 'anulacion', usuario)
  return { ok: true }
}
