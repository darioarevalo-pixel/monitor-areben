/**
 * La CUENTA CORRIENTE contra la base (paso 8, BDI; sql/025, contrato §15): lo que usan la pantalla (Clientes › Cuenta
 * corriente, de B) y `bin/cuenta.mjs`. La regla es `cuenta.core.mjs`; la venta a cuenta la anota `registrarVenta`.
 *
 * 🔑 La cuenta es la del ERP (Bruno, 18-oct: «no venimos a verificar lo que hacemos, sino a construir algo mejor»): la
 * compra es la parte de una venta propia pagada con «Cuenta corriente», el pago es `registrarPagoACuenta`. Por
 * (cliente, marca, prueba).
 *
 * Devuelven `{ ok: true, … }` o `{ ok: false, error: { codigo, mensaje, campo? } }`, como la venta. Las que escriben
 * abren su transacción (`db` conectado y sin transacción, como `registrarVenta`).
 */
import { estado, frena, mayor, movimientosDeLibro } from './cuenta.core.mjs'
import { creditoDe, creditosDe, creditosDeClientes, cuentaBloqueada, filasDe, filasDeClientes, filasDeMarca, hoyAR, insertarFila } from './libro.mjs'
import { cuentaDe as cuentaDeCobro } from '../venta/armar.mjs'
import { leerConf } from '../venta/registrar.mjs'
import { cobroReal } from '../cuentas/cuentas.mjs'
import { anotarCheque, validarCheque } from './cheque.mjs'

const fallo = (codigo, mensaje, campo) => ({ ok: false, error: campo ? { codigo, mensaje, campo } : { codigo, mensaje } })
const q = async (db, sql, p = []) => (await db.query(sql, p)).rows
const pesos = (x) => Math.round(Number(x) * 100) / 100
const FECHA = /^\d{4}-\d{2}-\d{2}$/
const UUID = /^[0-9a-f-]{36}$/i
const AR_SQL = `at time zone 'America/Argentina/Buenos_Aires'`

async function enTransaccion(db, fn) {
  await db.query('begin')
  try {
    const r = await fn()
    await db.query(r && r.ok ? 'commit' : 'rollback')
    return r
  } catch (e) {
    await db.query('rollback').catch(() => {})
    throw e
  }
}

const sinPendientes = ({ pendientes, ...e }) => e
const creditoPublico = (k) => (k ? { credito: k.credito, tope: k.tope, dias: k.dias, puesto_por: k.puesto_por, puesto_en: k.puesto_en } : null)
const saldoDe = async (db, clienteId, marca, prueba) =>
  (await q(db, 'select coalesce(sum(monto), 0)::float as s from cuenta_movimiento where cliente_id = $1 and marca = $2 and prueba = $3', [clienteId, marca, prueba]))[0].s

/**
 * La lista: cada cliente de la marca que debe, tiene a favor, o tiene crédito marcado. Los atrasados primero, después
 * el que más debe. Cada cuenta trae además `ventas_con_saldo` (cuántas compras debe) y `ultimo_cobro` (`{ fecha, monto }`
 * del último pago que sigue en pie, o null). Tres consultas en total, ⛔ por cliente.
 * @param {{ empresa_id: string, marca: string, prueba?: boolean, hoy?: string }} e
 */
export async function cuentasCorrientes(db, { empresa_id, marca, prueba = false, hoy = null }) {
  const dia = hoy ?? await hoyAR(db)
  const filasPor = new Map()
  for (const f of await filasDeMarca(db, { empresa_id, marca, prueba })) {
    if (!filasPor.has(f.cliente_id)) filasPor.set(f.cliente_id, [])
    filasPor.get(f.cliente_id).push(f)
  }
  const creditos = await creditosDe(db, empresa_id)
  const ids = [...new Set([...filasPor.keys(), ...[...creditos].filter(([, k]) => k.credito).map(([id]) => id)])]
  const clientes = ids.length ? await q(db, 'select id::text, nombre, doc from cliente where id = any($1::uuid[])', [ids]) : []
  const filas = []
  for (const c of clientes) {
    const credito = creditos.get(c.id) ?? null
    const movs = movimientosDeLibro(filasPor.get(c.id) ?? [])
    const e = estado({ movs, credito, hoy: dia })
    if (e.saldo === 0 && !credito?.credito) continue
    const pago = movs.filter((m) => m.tipo === 'pago').at(-1)
    filas.push({
      cliente_id: c.id, nombre: c.nombre, doc: c.doc, credito: creditoPublico(credito), ...sinPendientes(e),
      ventas_con_saldo: e.pendientes.length, ultimo_cobro: pago ? { fecha: pago.fecha, monto: pago.monto } : null,
    })
  }
  filas.sort((a, b) => b.vencido - a.vencido || b.debe - a.debe || a.nombre.localeCompare(b.nombre))
  return { ok: true, hoy: dia, cuentas: filas }
}

/**
 * La cuenta de UN cliente: estado, lo que debe compra por compra, y el MAYOR entre `desde` y `hasta` (para exportar:
 * `mayorCSV` del núcleo).
 * @param {{ cliente_id: string, marca: string, prueba?: boolean, hoy?: string, desde?: string, hasta?: string }} e
 */
export async function cuentaDe(db, { cliente_id, marca, prueba = false, hoy = null, desde = null, hasta = null }) {
  if (!UUID.test(String(cliente_id ?? ''))) return fallo('ENTRADA_INVALIDA', 'Falta el cliente', 'cliente_id')
  for (const [k, v] of [['desde', desde], ['hasta', hasta]]) if (v != null && !FECHA.test(v)) return fallo('ENTRADA_INVALIDA', `${k} es una fecha AAAA-MM-DD`, k)
  const [c] = await q(db, 'select id::text, nombre, doc from cliente where id = $1', [cliente_id])
  if (!c) return fallo('NO_ENCONTRADO', 'No está ese cliente', 'cliente_id')
  const dia = hoy ?? await hoyAR(db)
  const credito = await creditoDe(db, c.id)
  const movs = movimientosDeLibro(await filasDe(db, { cliente_id: c.id, marca, prueba }))
  return { ok: true, hoy: dia, cliente: c, credito: creditoPublico(credito), estado: estado({ movs, credito, hoy: dia }), mayor: mayor({ movs, desde, hasta }) }
}

/**
 * Marcar (o sacar) el crédito: tope y plazo opcionales. Quién puede (admin) lo decide la puerta; acá queda QUIÉN fue.
 * Cada cambio es una fila nueva (⛔ se pisa).
 * @param {{ empresa_id: string, cliente_id: string, credito: boolean, tope?: number|null, dias?: number|null, usuario: string }} e
 */
export async function ponerCredito(db, e) {
  if (!UUID.test(String(e?.cliente_id ?? ''))) return fallo('ENTRADA_INVALIDA', 'Falta el cliente', 'cliente_id')
  if (typeof e.credito !== 'boolean') return fallo('ENTRADA_INVALIDA', 'credito es sí o no', 'credito')
  const usuario = typeof e.usuario === 'string' ? e.usuario.trim() : ''
  if (!usuario) return fallo('ENTRADA_INVALIDA', 'Falta quién lo marca', 'usuario')
  const tope = e.tope == null || e.tope === '' ? null : Number(e.tope)
  const dias = e.dias == null || e.dias === '' ? null : Number(e.dias)
  if (tope != null && !(tope > 0)) return fallo('ENTRADA_INVALIDA', 'El tope es un monto mayor a 0, o vacío (sin tope)', 'tope')
  if (dias != null && !(Number.isInteger(dias) && dias >= 1 && dias <= 365)) return fallo('ENTRADA_INVALIDA', 'El plazo es de 1 a 365 días, o vacío (sin plazo)', 'dias')
  if (!e.credito && (tope != null || dias != null)) return fallo('ENTRADA_INVALIDA', 'Sin crédito no lleva tope ni plazo', 'credito')
  const [c] = await q(db, 'select id::text, empresa_id from cliente where id = $1 and empresa_id = $2', [e.cliente_id, e.empresa_id])
  if (!c) return fallo('NO_ENCONTRADO', 'No está ese cliente en esa empresa', 'cliente_id')
  await q(db, 'insert into cliente_credito (empresa_id, cliente_id, credito, tope, dias, usuario) values ($1, $2, $3, $4, $5, $6)', [c.empresa_id, c.id, e.credito, tope, dias, usuario])
  return { ok: true, cliente_id: c.id, credito: creditoPublico(await creditoDe(db, c.id)) }
}

/**
 * ¿Se le puede vender a cuenta `monto`? `{ ok: true, frena: null | { codigo, mensaje } }` — para que la pantalla avise
 * ANTES de mandar la venta (la venta lo vuelve a mirar, con la cuenta bloqueada).
 * @param {{ cliente_id: string, marca: string, prueba?: boolean, monto: number, hoy?: string }} e
 */
export async function frenoACuenta(db, { cliente_id, marca, prueba = false, monto, hoy = null }) {
  if (!(Number(monto) > 0)) return fallo('ENTRADA_INVALIDA', 'El monto es mayor a 0', 'monto')
  const r = await cuentaDe(db, { cliente_id, marca, prueba, hoy })
  if (!r.ok) return r
  return { ok: true, frena: frena({ cuenta: r.estado, credito: r.credito, monto: Number(monto) }), estado: sinPendientes(r.estado) }
}

/**
 * Lo que DEBE cada venta en la cuenta corriente (la lista de Ventas, contrato §16): `{ ok, pendientes: { [venta_id]: $ } }`.
 * Una venta sin parte a cuenta, o ya pagada, da 0.
 * @param {{ venta_ids: string[], hoy?: string }} e
 */
export async function pendienteDeVentas(db, { venta_ids, hoy = null }) {
  if (!Array.isArray(venta_ids) || venta_ids.some((v) => !UUID.test(String(v)))) return fallo('ENTRADA_INVALIDA', 'venta_ids es una lista de ventas', 'venta_ids')
  const pendientes = Object.fromEntries(venta_ids.map((v) => [v, 0]))
  if (!venta_ids.length) return { ok: true, pendientes }
  const cuentas = await q(db, `select distinct cliente_id::text, marca, prueba from cuenta_movimiento where venta_id = any($1::uuid[])`, [venta_ids])
  if (!cuentas.length) return { ok: true, pendientes }
  const dia = hoy ?? await hoyAR(db)
  // Todas las cuentas en 2 consultas (⛔ 2 por cliente: la base de BDI está lejos de la función y cada viaje cuesta ~70 ms).
  const clientes = [...new Set(cuentas.map((k) => k.cliente_id))]
  const creditos = await creditosDeClientes(db, clientes)
  const clave = (f) => `${f.cliente_id}|${f.marca}|${f.prueba}`
  const filasPor = new Map(cuentas.map((k) => [clave(k), []]))
  for (const f of await filasDeClientes(db, clientes)) filasPor.get(clave(f))?.push(f)
  for (const k of cuentas) {
    const credito = creditos.get(k.cliente_id) ?? null
    const { pendientes: p } = estado({ movs: movimientosDeLibro(filasPor.get(clave(k))), credito, hoy: dia })
    for (const x of p) {
      const id = x.ref.replace(/^venta:/, '')
      if (id in pendientes) pendientes[id] = x.pendiente
    }
  }
  return { ok: true, pendientes }
}

/**
 * Un PAGO A CUENTA: el cliente paga un monto que baja su deuda (se aplica a la compra más vieja). Entra por una cuenta
 * de cobro de la marca (⛔ «Saldo a favor» ni «Cuenta corriente»), con su medio y la cuenta real de la ruta vigente
 * (sql/020), como el cobro de una venta. Repetir con el mismo `origen_ref` devuelve el mismo.
 * `imputar` («cobrar esta venta», contrato §16): `[{ venta_id, monto }]` — esa parte va a esas ventas (⛔ más que lo que
 * cada una debe); lo que sobra va a la más VIEJA que debe, y sólo queda a favor si ⛔ debe nada (Bruno y Darío, 18-oct).
 * `operacion` (Darío §4): el número de operación del comprobante, en `detalle.operacion`. Si ya lo lleva OTRO pago vivo
 * (⛔ anulado, mismo `prueba`) ⇒ `OPERACION_REPETIDA` con cuál; `operacion_repetida: true` lo carga igual (lo decidió una persona).
 * @param {{ cliente_id: string, marca: string, monto: number, cuenta: string|number, cuenta_real?: string, canal?: string,
 *   origen_ref: string, usuario: string, prueba: boolean, ocurrida_en?: string, imputar?: Array<{ venta_id: string, monto: number }>,
 *   operacion?: string, operacion_repetida?: boolean }} e
 */
/** El número de operación como se compara: sin espacios ni guiones, en mayúsculas («0012-3456 » = «00123456»). Vacío ⇒ null. */
export function operacionDe(x) {
  const t = String(x ?? '').replace(/[\s.\-_/]/g, '').toUpperCase()
  return t || null
}

export async function registrarPagoACuenta(db, e) {
  if (!UUID.test(String(e?.cliente_id ?? ''))) return fallo('ENTRADA_INVALIDA', 'Falta el cliente', 'cliente_id')
  const monto = pesos(e.monto)
  if (!(monto > 0)) return fallo('ENTRADA_INVALIDA', 'El pago es un monto mayor a 0', 'monto')
  const ref = typeof e.origen_ref === 'string' ? e.origen_ref.trim() : ''
  if (!ref || ref.startsWith('venta:') || ref.endsWith(':anulacion')) return fallo('ENTRADA_INVALIDA', 'Falta origen_ref (la clave que evita duplicar)', 'origen_ref')
  const usuario = typeof e.usuario === 'string' ? e.usuario.trim() : ''
  if (!usuario) return fallo('ENTRADA_INVALIDA', 'Falta quién lo registra', 'usuario')
  if (typeof e.prueba !== 'boolean') return fallo('ENTRADA_INVALIDA', 'Falta decir si es de prueba', 'prueba')
  if (e.ocurrida_en != null && Number.isNaN(Date.parse(e.ocurrida_en))) return fallo('ENTRADA_INVALIDA', 'Fecha inválida', 'ocurrida_en')
  const imputar = e.imputar ?? []
  if (!Array.isArray(imputar)) return fallo('ENTRADA_INVALIDA', 'imputar es una lista de { venta_id, monto }', 'imputar')
  for (const [i, x] of imputar.entries()) {
    if (!UUID.test(String(x?.venta_id ?? '')) || !(pesos(x.monto) > 0)) return fallo('ENTRADA_INVALIDA', 'Cada imputación lleva la venta y un monto mayor a 0', `imputar[${i}]`)
  }
  if (new Set(imputar.map((x) => x.venta_id)).size !== imputar.length) return fallo('ENTRADA_INVALIDA', 'Una venta aparece dos veces', 'imputar')
  if (pesos(imputar.reduce((s, x) => s + pesos(x.monto), 0)) > monto) return fallo('IMPUTA_DE_MAS', 'Lo imputado a las ventas suma más que el pago', 'imputar')
  if (e.operacion != null && typeof e.operacion !== 'string') return fallo('ENTRADA_INVALIDA', 'El número de operación es un texto', 'operacion')
  const operacion = operacionDe(e.operacion)
  if (operacion && operacion.length > 60) return fallo('ENTRADA_INVALIDA', 'El número de operación es demasiado largo', 'operacion')
  return enTransaccion(db, async () => {
    const [c] = await q(db, 'select id::text, empresa_id from cliente where id = $1', [e.cliente_id])
    if (!c) return fallo('NO_ENCONTRADO', 'No está ese cliente', 'cliente_id')
    // Primero el candado: dos reintentos del mismo pago a la vez ⇒ el segundo ve el primero (⛔ choca con el unique).
    const { estado: antes } = await cuentaBloqueada(db, { cliente_id: c.id, marca: e.marca, prueba: e.prueba })
    const [y] = await q(db, 'select cliente_id::text, marca, monto::float, prueba from cuenta_movimiento where empresa_id = $1 and ref = $2', [c.empresa_id, ref])
    if (y) {
      if (y.cliente_id === c.id && y.marca === e.marca && y.monto === -monto && y.prueba === e.prueba) return { ok: true, pago: { ref, monto }, ya_existia: true, cuenta: await saldoDe(db, c.id, e.marca, e.prueba) }
      return fallo('CONFLICTO_IDEMPOTENCIA', `Ya entró otro movimiento con ${ref} y es distinto: no se pisa`, 'origen_ref')
    }
    const conf = await leerConf(db, e.marca)
    if (!conf.marcas[e.marca]) return fallo('MARCA_DESCONOCIDA', `Marca desconocida: ${e.marca}`, 'marca')
    const cuenta = cuentaDeCobro(conf, e.marca, e.cuenta)
    if (!cuenta) return fallo('CUENTA_DESCONOCIDA', `La cuenta de cobro ${e.cuenta} no es de ${e.marca}`, 'cuenta')
    if (cuenta.medio === 'saldo' || cuenta.medio === 'cuenta' || cuenta.medio === 'gift') return fallo('CUENTA_DESCONOCIDA', `Un pago a cuenta entra con plata, no con «${cuenta.nombre}»`, 'cuenta')
    // El CHEQUE (sql/079, Bruno 10-nov): baja la deuda al recibirlo y queda en cartera, ⛔ cuenta real (se elige al depositarlo).
    const esCheque = cuenta.medio === 'cheque'
    let cheque = null
    if (esCheque) {
      const v = validarCheque(e.cheque)
      if (!v.ok) return v
      cheque = v.cheque
      if (e.cuenta_real != null) return fallo('CUENTA_REAL_NO_SE_ELIGE', 'La cuenta del cheque se elige al depositarlo', 'cuenta_real')
    } else if (e.cheque != null) return fallo('ENTRADA_INVALIDA', 'Los datos del cheque van con la cuenta «Cheque»', 'cheque')
    if (operacion && e.operacion_repetida !== true) {
      const [otro] = await q(db, `select m.ref, m.monto::float as monto, m.ocurrida_en, c.nombre as cliente from cuenta_movimiento m join cliente c on c.id = m.cliente_id
        where m.empresa_id = $1 and m.tipo = 'pago' and m.prueba = $2 and m.detalle->>'operacion' = $3
          and not exists (select 1 from cuenta_movimiento a where a.empresa_id = m.empresa_id and a.ref = m.ref || ':anulacion')
        order by m.ocurrida_en limit 1`, [c.empresa_id, e.prueba, operacion])
      if (otro) {
        return { ok: false, error: { codigo: 'OPERACION_REPETIDA', campo: 'operacion',
          mensaje: `La operación ${operacion} ya se usó: pago de ${otro.cliente ?? 'otro cliente'} del ${String(new Date(otro.ocurrida_en).toISOString()).slice(0, 10)} por $${-otro.monto}`,
          otro: { ref: otro.ref, cliente: otro.cliente ?? null, monto: -otro.monto, ocurrida_en: otro.ocurrida_en } } }
      }
    }
    const en = new Date(e.ocurrida_en ?? Date.now()).toISOString()
    const real = cobroReal({ monto, elegida: e.cuenta_real ?? null }, cuenta, { marca: e.marca, canal: e.canal ?? 'mayorista', en }, conf)
    if (!real.ok) return fallo(real.codigo, real.mensaje, 'cuenta_real')
    const debe = new Map(antes.pendientes.map((p) => [p.ref, p.pendiente]))
    for (const [i, x] of imputar.entries()) {
      const pend = debe.get(`venta:${x.venta_id}`) ?? 0
      if (!pend) return fallo('VENTA_SIN_SALDO', 'Esa venta no debe nada en la cuenta de este cliente', `imputar[${i}].venta_id`)
      if (pesos(x.monto) > pend + 0.005) return fallo('IMPUTA_DE_MAS', `Esa venta debe ${pend}`, `imputar[${i}].monto`)
    }
    let cheque_id = null
    if (esCheque) {
      const ch = await anotarCheque(db, { empresa_id: c.empresa_id, marca: e.marca, cliente_id: c.id, pago_ref: ref, monto, prueba: e.prueba, usuario, cheque })
      if (!ch.ok) return ch
      cheque_id = ch.id
    }
    await insertarFila(db, {
      empresa_id: c.empresa_id, marca: e.marca, cliente_id: c.id, tipo: 'pago', ref, monto: -monto, cuenta_cobro_id: cuenta.id,
      medio: real.cobro.medio ?? null, cuenta_real_id: real.cobro.cuenta_real_id ?? null,
      detalle: {
        ...(imputar.length ? { imputar: imputar.map((x) => ({ venta_id: x.venta_id, monto: pesos(x.monto) })) } : {}),
        ...(operacion ? { operacion } : {}), ...(operacion && e.operacion_repetida === true ? { operacion_repetida: true } : {}),
        ...(cheque_id ? { cheque_id } : {}),
      }, prueba: e.prueba, usuario, ocurrida_en: en,
    })
    return { ok: true, pago: { ref, monto, cuenta: cuenta.nombre, medio: real.cobro.medio ?? null, ...(cheque_id ? { cheque_id } : {}) }, ya_existia: false, cuenta: await saldoDe(db, c.id, e.marca, e.prueba) }
  })
}

/**
 * Anular un pago a cuenta (se cargó mal): la fila contraria, con el motivo. La deuda vuelve.
 * @param {{ empresa_id: string, origen_ref: string, motivo: string, usuario: string }} e
 */
export async function anularPagoACuenta(db, e) {
  const ref = typeof e?.origen_ref === 'string' ? e.origen_ref.trim() : ''
  if (!ref) return fallo('ENTRADA_INVALIDA', 'Falta el pago', 'origen_ref')
  if (!(typeof e.motivo === 'string' && e.motivo.trim())) return fallo('FALTA_MOTIVO', 'Falta el motivo', 'motivo')
  if (!(typeof e.usuario === 'string' && e.usuario.trim())) return fallo('ENTRADA_INVALIDA', 'Falta quién lo anula', 'usuario')
  return enTransaccion(db, async () => {
    const [p] = await q(db, `select * from cuenta_movimiento where empresa_id = $1 and ref = $2 and tipo = 'pago'`, [e.empresa_id, ref])
    if (!p) return fallo('NO_ENCONTRADO', 'No está ese pago a cuenta', 'origen_ref')
    await cuentaBloqueada(db, { cliente_id: p.cliente_id, marca: p.marca, prueba: p.prueba })
    const [ya] = await q(db, 'select 1 from cuenta_movimiento where empresa_id = $1 and ref = $2', [e.empresa_id, `${ref}:anulacion`])
    if (ya) return fallo('YA_ANULADO', 'Ese pago ya está anulado')
    // El pago de un cheque que ya salió de cartera ⛔ se anula: si rebotó, se marca Rechazado (y la deuda vuelve igual).
    if ((await q(db, `select to_regclass('cheque') is not null as hay`))[0].hay) {
      const [ch] = await q(db, `select estado from cheque_estado where empresa_id = $1 and pago_ref = $2`, [e.empresa_id, ref])
      if (ch && ch.estado !== 'en_cartera') return fallo('CHEQUE_DEPOSITADO', 'Ese cheque ya se depositó: si rebotó, se marca como rechazado', 'origen_ref')
    }
    await insertarFila(db, {
      empresa_id: p.empresa_id, marca: p.marca, cliente_id: p.cliente_id, tipo: 'anulacion', ref: `${ref}:anulacion`, monto: -Number(p.monto),
      detalle: { motivo: e.motivo.trim() }, prueba: p.prueba, usuario: e.usuario.trim(), ocurrida_en: new Date().toISOString(),
    })
    return { ok: true, anulado: ref, cuenta: await saldoDe(db, p.cliente_id, p.marca, p.prueba) }
  })
}

/**
 * El SALDO DE APERTURA de un cliente al cortar GN (sql/081; Bruno 11-nov: lo pasa Darío de su Excel). `monto` con signo:
 * + debe · − a favor. `fecha` (AAAA-MM-DD) = la de la deuda más vieja si se sabe, si no la del corte: es lo que mide
 * «Atrasadas» desde el día 1. Una sola VIVA por (cliente, marca, prueba):
 *   - repetir la misma (mismo monto y fecha) = la misma (`ya_existia`), para correr la carga dos veces sin miedo;
 *   - otra distinta FRENA (`YA_TIENE_APERTURA`) salvo `reemplazar: true`: anula la viva y carga la nueva (Darío se equivocó).
 * La clave lleva el número de carga (`apertura:<marca>:[prueba:]<cliente>:<n>`): la anulada ⛔ se vuelve a usar.
 * @param {{ cliente_id: string, marca: string, monto: number, fecha: string, usuario: string, prueba: boolean,
 *   detalle?: object, reemplazar?: boolean }} e
 */
export async function registrarApertura(db, e) {
  if (!UUID.test(String(e?.cliente_id ?? ''))) return fallo('ENTRADA_INVALIDA', 'Falta el cliente', 'cliente_id')
  const monto = pesos(e.monto)
  if (!Number.isFinite(monto) || monto === 0) return fallo('ENTRADA_INVALIDA', 'El saldo de apertura es un monto distinto de 0 (+ debe, − a favor)', 'monto')
  if (!FECHA.test(String(e.fecha ?? '')) || Number.isNaN(Date.parse(e.fecha))) return fallo('ENTRADA_INVALIDA', 'Fecha inválida (AAAA-MM-DD)', 'fecha')
  const usuario = typeof e.usuario === 'string' ? e.usuario.trim() : ''
  if (!usuario) return fallo('ENTRADA_INVALIDA', 'Falta quién lo carga', 'usuario')
  if (typeof e.prueba !== 'boolean') return fallo('ENTRADA_INVALIDA', 'Falta decir si es de prueba', 'prueba')
  if (typeof e.marca !== 'string' || !e.marca) return fallo('ENTRADA_INVALIDA', 'Falta la marca', 'marca')
  return enTransaccion(db, async () => {
    if (e.fecha > await hoyAR(db)) return fallo('ENTRADA_INVALIDA', 'La fecha de la deuda no puede ser futura', 'fecha')
    const [c] = await q(db, 'select id::text, empresa_id from cliente where id = $1', [e.cliente_id])
    if (!c) return fallo('NO_ENCONTRADO', 'No está ese cliente', 'cliente_id')
    const conf = await leerConf(db, e.marca)
    if (!conf.marcas[e.marca]) return fallo('MARCA_DESCONOCIDA', `Marca desconocida: ${e.marca}`, 'marca')
    await cuentaBloqueada(db, { cliente_id: c.id, marca: e.marca, prueba: e.prueba })
    const todas = await q(db, `select m.ref, m.monto::float as monto, to_char(m.ocurrida_en ${AR_SQL}, 'YYYY-MM-DD') as fecha,
        exists (select 1 from cuenta_movimiento a where a.empresa_id = m.empresa_id and a.ref = m.ref || ':anulacion') as anulada
      from cuenta_movimiento m where m.empresa_id = $1 and m.cliente_id = $2 and m.marca = $3 and m.prueba = $4 and m.tipo = 'apertura'`,
    [c.empresa_id, c.id, e.marca, e.prueba])
    const viva = todas.find((x) => !x.anulada)
    if (viva && viva.monto === monto && viva.fecha === e.fecha) return { ok: true, apertura: { ref: viva.ref, monto, fecha: e.fecha }, ya_existia: true, cuenta: await saldoDe(db, c.id, e.marca, e.prueba) }
    if (viva && e.reemplazar !== true) {
      return fallo('YA_TIENE_APERTURA', `Ya tiene un saldo de apertura de ${viva.monto} (${viva.fecha}): para cambiarlo, cargalo de nuevo reemplazando`, 'monto')
    }
    const ahora = new Date().toISOString()
    if (viva) {
      await insertarFila(db, {
        empresa_id: c.empresa_id, marca: e.marca, cliente_id: c.id, tipo: 'anulacion', ref: `${viva.ref}:anulacion`, monto: -viva.monto,
        detalle: { motivo: `Saldo de apertura reemplazado: ${viva.monto} ⇒ ${monto}` }, prueba: e.prueba, usuario, ocurrida_en: ahora,
      })
    }
    const ref = `apertura:${e.marca}:${e.prueba ? 'prueba:' : ''}${c.id}:${todas.length + 1}`
    await insertarFila(db, {
      // A la medianoche de Argentina de ese día: es lo primero del día (la compra del día va después).
      empresa_id: c.empresa_id, marca: e.marca, cliente_id: c.id, tipo: 'apertura', ref, monto,
      detalle: { ...(e.detalle && typeof e.detalle === 'object' ? e.detalle : {}) }, prueba: e.prueba, usuario,
      ocurrida_en: `${e.fecha}T03:00:00.000Z`,
    })
    return { ok: true, apertura: { ref, monto, fecha: e.fecha }, ya_existia: false, reemplazo: viva?.ref ?? null, cuenta: await saldoDe(db, c.id, e.marca, e.prueba) }
  })
}

/**
 * CORREGIR el saldo de apertura de UN cliente desde su cuenta (Darío 24-nov: anuló la venta 33280 de antes del corte y la
 * deuda ⛔ bajó, porque vino en la apertura y ⛔ en la venta). Sólo admin (lo mira el que llama) y SIEMPRE con motivo.
 * `monto` con signo, como la apertura: 0 = la anula y no deja otra; distinto = la reemplaza CON LA MISMA FECHA (la de la
 * deuda más vieja ⛔ cambia por corregir el monto). Sin apertura viva FRENA (`SIN_APERTURA`): la carga inicial es otra cosa.
 * @param {{ cliente_id: string, marca: string, monto: number, motivo: string, usuario: string, prueba: boolean }} e
 */
export async function corregirApertura(db, e) {
  if (!UUID.test(String(e?.cliente_id ?? ''))) return fallo('ENTRADA_INVALIDA', 'Falta el cliente', 'cliente_id')
  const monto = pesos(e.monto)
  if (e.monto == null || e.monto === '' || !Number.isFinite(monto)) return fallo('ENTRADA_INVALIDA', 'El saldo nuevo es un monto (+ debe, − a favor, 0 = sin saldo inicial)', 'monto')
  const motivo = typeof e.motivo === 'string' ? e.motivo.trim() : ''
  if (motivo.length < 5) return fallo('ENTRADA_INVALIDA', 'Falta el motivo de la corrección', 'motivo')
  const usuario = typeof e.usuario === 'string' ? e.usuario.trim() : ''
  if (!usuario) return fallo('ENTRADA_INVALIDA', 'Falta quién lo corrige', 'usuario')
  if (typeof e.prueba !== 'boolean') return fallo('ENTRADA_INVALIDA', 'Falta decir si es de prueba', 'prueba')
  if (typeof e.marca !== 'string' || !e.marca) return fallo('ENTRADA_INVALIDA', 'Falta la marca', 'marca')
  return enTransaccion(db, async () => {
    const [c] = await q(db, 'select id::text, empresa_id from cliente where id = $1', [e.cliente_id])
    if (!c) return fallo('NO_ENCONTRADO', 'No está ese cliente', 'cliente_id')
    await cuentaBloqueada(db, { cliente_id: c.id, marca: e.marca, prueba: e.prueba })
    const todas = await q(db, `select m.ref, m.monto::float as monto, to_char(m.ocurrida_en ${AR_SQL}, 'YYYY-MM-DD') as fecha, m.detalle,
        exists (select 1 from cuenta_movimiento a where a.empresa_id = m.empresa_id and a.ref = m.ref || ':anulacion') as anulada
      from cuenta_movimiento m where m.empresa_id = $1 and m.cliente_id = $2 and m.marca = $3 and m.prueba = $4 and m.tipo = 'apertura'`,
    [c.empresa_id, c.id, e.marca, e.prueba])
    const viva = todas.find((x) => !x.anulada)
    if (!viva) return fallo('SIN_APERTURA', 'Este cliente no tiene saldo inicial para corregir', 'cliente_id')
    if (viva.monto === monto) return fallo('SIN_CAMBIO', `El saldo inicial ya es ${monto}`, 'monto')
    const ahora = new Date().toISOString()
    await insertarFila(db, {
      empresa_id: c.empresa_id, marca: e.marca, cliente_id: c.id, tipo: 'anulacion', ref: `${viva.ref}:anulacion`, monto: -viva.monto,
      detalle: { motivo: `Saldo inicial corregido: ${viva.monto} ⇒ ${monto}. ${motivo}`, correccion: true }, prueba: e.prueba, usuario, ocurrida_en: ahora,
    })
    let nueva = null
    if (monto !== 0) {
      nueva = `apertura:${e.marca}:${e.prueba ? 'prueba:' : ''}${c.id}:${todas.length + 1}`
      await insertarFila(db, {
        empresa_id: c.empresa_id, marca: e.marca, cliente_id: c.id, tipo: 'apertura', ref: nueva, monto,
        detalle: { ...(viva.detalle && typeof viva.detalle === 'object' ? viva.detalle : {}), correccion: { de: viva.ref, motivo, usuario, en: ahora } },
        prueba: e.prueba, usuario, ocurrida_en: `${viva.fecha}T03:00:00.000Z`,
      })
    }
    return { ok: true, anulada: viva.ref, apertura: nueva ? { ref: nueva, monto, fecha: viva.fecha } : null, cuenta: await saldoDe(db, c.id, e.marca, e.prueba) }
  })
}
