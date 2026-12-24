/**
 * CORREGIR EL MEDIO DE UN COBRO YA HECHO (sql/042). La red para cuando alguien marca «pagado» en Tienda Nube antes de cargar
 * el cobro en Logística: la venta nació con el medio de TN y la plata entró por otro. El pago ⛔ se edita (`venta_pago` es
 * inmutable): la corrección es una fila con el medio, la cuenta de cobro, la cuenta real, la comisión y la acreditación
 * ANTES y DESPUÉS, el motivo y quién. Lo vigente es el DESPUÉS de la última (`venta_pago_vigente`).
 *
 * Cambia lo que cuelga del medio: la CUENTA (la que tiene el medio en la marca), la cuenta REAL y la comisión (la ruta de
 * cobro vigente al día del cobro), y con eso el IVA (`pendiente_facturar`) y el resultado. El MONTO ⛔ cambia: si la forma de
 * pago nueva traía otro descuento, el precio se corrige aparte (`corregirPrecio`).
 *
 * Con factura (`venta_factura`) ⇒ `FACTURADA`: cambiar de medio puede cambiar si se factura, y eso se resuelve con una nota
 * de crédito. 🔑 Salvo que cambie SÓLO la cuenta real (Bruno 17-dic, Stunned #150: «por un lado es la venta y por otro lado es
 * cobro»): mismo medio y misma cuenta de cobro ⇒ la factura queda y el cobro dice dónde entró la plata.
 * 🔑 Un CAMBIO DE LA CAJA se corrige acá igual que una venta (Bruno 23-dic, la 33395 de Zattia: la diferencia se cobró EN EL CAMBIO, la venta
 * original ⛔ tiene ese cobro). El MONTO de un cambio va por `corregirCobroCambio`. Un cambio que ⛔ es de la Caja ⇒ `ES_CAMBIO`.
 * Quién puede lo decide el monitor, ⛔ el motor.
 * 🔑 EL PAGO DE MERCADO PAGO (sql/134, Bruno 23-dic): a Transferencia se elige el pago que entró (`mp_pago`) o se dice que ⛔ está (`sin_pago`),
 * que se completa después con `conectarPagoCorreccion`. El pago elegido queda tomado mientras el cobro valga así (`venta_pago_mp`).
 *
 * `db` conectado y sin transacción. Devuelven `{ ok: true, … }` o `{ ok: false, error: { codigo, mensaje, campo? } }`.
 */
import { cobroReal, medioDeCuenta, rutaVigente } from '../cuentas/cuentas.mjs'
import { leerConf } from './registrar.mjs'

const q = async (db, sql, p = []) => (await db.query(sql, p)).rows
const falla = (codigo, mensaje, campo) => ({ ok: false, error: campo ? { codigo, mensaje, campo } : { codigo, mensaje } })
const UUID = /^[0-9a-f-]{36}$/i
const texto = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null)
/** Los medios en que entra plata. `saldo`, `cuenta` y `entrega` ⛔ son un cobro que se corrige acá: tienen su propio libro. */
export const MEDIOS_COBRO = ['efectivo', 'transferencia', 'debito', 'credito', 'mp', 'pagonube']
const NO_ES_PLATA = ['saldo', 'cuenta', 'entrega', 'gift']

/** Los pagos de la venta tal como VALEN hoy (con su última corrección), con el medio de su cuenta de cobro. */
export async function pagosVigentes(db, ventaId) {
  return q(db, `select p.id::text, p.monto::float, p.medio, p.cuenta_real_id::text, p.comision::float, p.acredita_el::text, p.cobrado_en,
      p.cuenta_cobro_id::text, c.nombre as cuenta, c.medio as cuenta_medio, c.gn_cuenta_id
    from venta_pago_vigente p join cuenta_cobro c on c.id = p.cuenta_cobro_id where p.venta_id = $1 order by p.monto desc, p.id`, [ventaId])
}

/**
 * @param {{ venta_id: string, pago_id?: string, medio: string, cuenta?: string|number, cuenta_real?: string, motivo: string, usuario: string }} e
 *   `pago_id`: hace falta si la venta tiene más de un cobro en plata. `cuenta`: id o número de GN de la cuenta de cobro; sin
 *   ella, la de la marca con ese medio (`cuentaDelMedio`). `cuenta_real`: adónde fue la plata, si ⛔ es la de la ruta. Con una
 *   ruta «se elige en cada cobro» es la elegida; con una ruta que YA dice la cuenta es una EXCEPCIÓN (Bruno 29-oct: TN #135
 *   eligió efectivo y transfirió al alias del local) ⇒ sin comisión ni acreditación de la ruta y aviso `FUERA_DE_RUTA`.
 *   `mp_pago`: { id, monto, cuando, origen } del pago elegido, ya releído de Mercado Pago por el monitor. `sin_pago`: true si ⛔ apareció.
 */
export async function corregirMedioCobro(db, e) {
  if (!UUID.test(String(e?.venta_id ?? ''))) return falla('NO_ENCONTRADA', 'No está esa venta', 'venta_id')
  if (e.pago_id != null && !UUID.test(String(e.pago_id))) return falla('ENTRADA_INVALIDA', 'El pago no es un id', 'pago_id')
  if (!MEDIOS_COBRO.includes(e.medio)) return falla('ENTRADA_INVALIDA', `El medio es ${MEDIOS_COBRO.join(', ')}`, 'medio')
  const motivo = texto(e.motivo)
  if (!motivo) return falla('ENTRADA_INVALIDA', 'Falta el motivo', 'motivo')
  const usuario = texto(e.usuario)
  if (!usuario) return falla('ENTRADA_INVALIDA', 'Falta quién corrige', 'usuario')
  if (e.mp_pago != null || e.sin_pago) {
    if (e.medio !== 'transferencia' || (e.mp_pago != null && e.sin_pago)) return falla('ENTRADA_INVALIDA', 'El pago de Mercado Pago es de una Transferencia', 'mp_pago')
    if (e.mp_pago != null && !pagoValido(e.mp_pago)) return falla('ENTRADA_INVALIDA', 'El pago no es un pago de Mercado Pago', 'mp_pago')
  }
  await db.query('begin')
  try {
    const r = await dentro(db, e, motivo, usuario)
    await db.query(r.ok ? 'commit' : 'rollback')
    return r
  } catch (x) {
    await db.query('rollback').catch(() => {})
    throw x
  }
}

const NOMBRE_DEL_MEDIO = { efectivo: 'efectivo', transferencia: 'transferencia', debito: 'debito', credito: 'credito', mp: 'mercado pago', pagonube: 'pago nube' }
const llano = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase()

/**
 * La cuenta de cobro del medio nuevo: la que dice la pantalla, o la de la marca con ese medio. Con varias (las de GN mezclan
 * medio y regla: «Transferencia CG», «Feria - Efectivo», «Crédito 10% OFF») ⇒ la que se llama como el medio, y si ⛔ hay, la
 * más vieja de GN. ⛔ Se le pregunta a nadie (Bruno 29-oct): adónde fue la plata lo dice la CUENTA REAL (ruta o excepción),
 * y el monto ⛔ cambia ⇒ la regla de la cuenta de GN ⛔ juega en una corrección.
 */
function cuentaDelMedio(conf, marca, medio, cuenta) {
  const deLaMarca = conf.cuentas.filter((c) => c.marca === marca && c.activa !== false)
  if (cuenta != null && cuenta !== '') {
    const c = typeof cuenta === 'string' && !/^\d+$/.test(cuenta) ? deLaMarca.find((x) => x.id === cuenta) : deLaMarca.find((x) => Number(x.gn_cuenta_id) === Number(cuenta))
    if (!c) return falla('CUENTA_DESCONOCIDA', `La cuenta de cobro ${cuenta} no es de ${marca}`, 'cuenta')
    if (medioDeCuenta(c) !== medio) return falla('CUENTA_NO_ES_DEL_MEDIO', `«${c.nombre}» no es una cuenta de ${medio}`, 'cuenta')
    return { cuenta: c }
  }
  const hay = deLaMarca.filter((c) => medioDeCuenta(c) === medio)
  if (!hay.length) return falla('CUENTA_DESCONOCIDA', `${marca} no tiene una cuenta de ${medio}: hay que crearla o elegir otro medio`, 'medio')
  const igual = hay.find((c) => llano(c.nombre) === NOMBRE_DEL_MEDIO[medio])
  const gn = (c) => (c.gn_cuenta_id == null ? Infinity : Number(c.gn_cuenta_id))
  return { cuenta: igual ?? [...hay].sort((a, b) => gn(a) - gn(b) || String(a.nombre).localeCompare(String(b.nombre)))[0] }
}

const pagoValido = (p) => !!texto(String(p?.id ?? '')) && Number(p?.monto) > 0 && !Number.isNaN(Date.parse(p?.cuando))
const hayPagoMp = async (db) => (await q(db, `select to_regclass('venta_pago_mp') is not null as hay`))[0].hay === true
const SIN_134 = () => falla('SIN_MIGRACION', 'Todavía no disponible: falta la migración 134')

/**
 * ¿Puede quedar ese pago en ese cobro? null, o la falla. 🔑 El candado va por el id del pago: dos que lo eligen a la vez pasan de a uno.
 * Mira TODO lo que toma un pago en esta base; la otra marca y Mercado Pago los mira el monitor. `caja_venta` es del monitor: puede ⛔ estar.
 */
async function pagoTomado(db, pago, p, venta) {
  if (Math.abs(Number(pago.monto) - p.monto) >= 1) return falla('MONTO_DISTINTO', 'Ese pago es de otro monto', 'mp_pago')
  const id = String(pago.id)
  await q(db, `select pg_advisory_xact_lock(hashtextextended('mp_pago:' || $1, 0))`, [id])
  const [hay] = await q(db, `select to_regclass('venta_diferencia') is not null as dif, to_regclass('cambio_envio_pago') is not null as envio,
    to_regclass('caja_venta') is not null as caja, to_regclass('caja_venta_mp') is not null as varios`)
  const donde = [
    [`select 1 from venta_pago_mp where mp_pago_id = $1 and venta_pago_id <> $2`, [id, p.id]],
    [`select 1 from venta where estado = 'confirmada' and id <> $2 and (detalle->'mp'->>'pago_id' = $1 or detalle->'mp'->'pagos' @> jsonb_build_array($1::text))`, [id, venta.id]],
    hay.dif && [`select 1 from venta_diferencia where mp_pago_id = $1 and que in ('cobro', 'pago_conectado')`, [id]],
    hay.envio && [`select 1 from cambio_envio_pago where mp_pago_id = $1 and que in ('cobro', 'pago_conectado')`, [id]],
    // El de la MISMA venta de la Caja sí: se pasó a otra forma y vuelve a Transferencia.
    hay.caja && [`select 1 from caja_venta where mp_pago_id = $1 and id::text <> $2`, [id, String(venta.origen_ref ?? '')]],
    hay.varios && [`select 1 from caja_venta_mp where mp_pago_id = $1 and venta_id::text <> $2`, [id, String(venta.origen_ref ?? '')]],
  ].filter(Boolean)
  for (const [sql, args] of donde) if ((await q(db, `${sql} limit 1`, args)).length) return falla('PAGO_TOMADO', 'Ese pago ya está en otra venta', 'mp_pago')
  return null
}
const datoDelPago = (p) => JSON.stringify({ monto: Number(p.monto), cuando: p.cuando, origen: p.origen ?? null })

/** El pago de Mercado Pago de cada cobro corregido a Transferencia: `[{ pago_id, mp_pago_id, mp_pago, sin_pago }]`. Sin la 134, ninguno. */
export async function pagosMpDe(db, ventaId) {
  if (!await hayPagoMp(db)) return []
  return q(db, 'select venta_pago_id::text as pago_id, mp_pago_id, mp_pago, sin_pago from venta_pago_mp where venta_id = $1', [ventaId])
}

/**
 * CONECTAR EL PAGO a un cobro que ya se corrigió a Transferencia sin él (Bruno 23-dic: «1 si»): una fila que copia cómo vale el cobro y suma el
 * pago. ⛔ Cambia la forma de pago, la cuenta ni el monto ⇒ vale también con factura.
 * @param {{ venta_id: string, pago_id?: string, mp_pago: { id: string, monto: number, cuando: string, origen?: string }, usuario: string }} e
 */
export async function conectarPagoCorreccion(db, e) {
  if (!UUID.test(String(e?.venta_id ?? ''))) return falla('NO_ENCONTRADA', 'No está esa venta', 'venta_id')
  if (e.pago_id != null && !UUID.test(String(e.pago_id))) return falla('ENTRADA_INVALIDA', 'El pago no es un id', 'pago_id')
  if (!pagoValido(e.mp_pago)) return falla('ENTRADA_INVALIDA', 'El pago no es un pago de Mercado Pago', 'mp_pago')
  const usuario = texto(e.usuario)
  if (!usuario) return falla('ENTRADA_INVALIDA', 'Falta quién conecta', 'usuario')
  await db.query('begin')
  try {
    const r = await dentroConectar(db, e, usuario)
    await db.query(r.ok ? 'commit' : 'rollback')
    return r
  } catch (x) {
    await db.query('rollback').catch(() => {})
    throw x
  }
}

async function dentroConectar(db, e, usuario) {
  if (!await hayPagoMp(db)) return SIN_134()
  const [v] = await q(db, 'select id, empresa_id, marca, numero, estado, origen_ref, prueba from venta where id = $1 for update', [e.venta_id])
  if (!v) return falla('NO_ENCONTRADA', 'No está esa venta', 'venta_id')
  if (v.estado === 'anulada') return falla('ANULADA', `La venta ${v.numero} está anulada`)
  // Sólo un cobro CORREGIDO a Transferencia: el que nació así lo conecta la Caja.
  const corregidos = new Set((await q(db, 'select distinct venta_pago_id::text as id from venta_pago_correccion where venta_id = $1', [v.id])).map((x) => x.id))
  const cobros = (await pagosVigentes(db, v.id)).filter((x) => x.monto > 0 && x.medio === 'transferencia' && corregidos.has(x.id) && (e.pago_id == null || x.id === String(e.pago_id).toLowerCase()))
  if (!cobros.length) return falla('SIN_COBRO', `La venta ${v.numero} no tiene un cobro corregido a Transferencia`)
  if (cobros.length > 1) return falla('PAGO_AMBIGUO', `La venta ${v.numero} tiene ${cobros.length} cobros: decí cuál (pago_id)`, 'pago_id')
  const p = cobros[0]
  if ((await pagosMpDe(db, v.id)).some((x) => x.pago_id === p.id && x.mp_pago_id)) return falla('YA_CONECTADO', 'Ese cobro ya tiene su pago')
  const t = await pagoTomado(db, e.mp_pago, p, v)
  if (t) return t
  const [k] = await q(db, `insert into venta_pago_correccion (empresa_id, marca, venta_id, venta_pago_id, medio_antes, medio_despues,
      cuenta_cobro_antes, cuenta_cobro_despues, cuenta_real_antes, cuenta_real_despues, comision_antes, comision_despues,
      acredita_el_antes, acredita_el_despues, motivo, usuario, prueba, mp_pago_id, mp_pago)
    values ($1, $2, $3, $4, 'transferencia', 'transferencia', $5, $5, $6, $6, $7, $7, $8, $8, 'Pago conectado', $9, $10, $11, $12::jsonb) returning id::text, creada_en`,
  [v.empresa_id, v.marca, v.id, p.id, p.cuenta_cobro_id, p.cuenta_real_id ?? null, p.comision ?? null, p.acredita_el ?? null, usuario, v.prueba, String(e.mp_pago.id), datoDelPago(e.mp_pago)])
  return { ok: true, correccion: { id: k.id, venta_id: v.id, numero: Number(v.numero), pago_id: p.id, monto: p.monto, mp_pago_id: String(e.mp_pago.id), usuario, creada_en: k.creada_en } }
}

async function dentro(db, e, motivo, usuario) {
  const [v] = await q(db, 'select id, empresa_id, marca, canal, numero, tipo, origen, origen_ref, estado, ocurrida_en, prueba from venta where id = $1 for update', [e.venta_id])
  if (!v) return falla('NO_ENCONTRADA', 'No está esa venta', 'venta_id')
  if (v.estado === 'anulada') return falla('ANULADA', `La venta ${v.numero} está anulada`)
  if (v.tipo !== 'venta' && !(v.tipo === 'cambio' && v.origen === 'caja')) return falla('ES_CAMBIO', `La ${v.numero} es un cambio que no se cobró en la Caja: su forma de pago no se corrige acá`)
  const [f] = await q(db, 'select 1 from venta_factura where venta_id = $1 limit 1', [v.id])
  const facturada = () => falla('FACTURADA', `La venta ${v.numero} ya tiene factura: sólo se puede corregir la cuenta donde entró la plata`)
  const pagos = await pagosVigentes(db, v.id)
  const cobros = pagos.filter((p) => p.monto > 0 && !NO_ES_PLATA.includes(p.cuenta_medio))
  let p
  if (e.pago_id != null) {
    p = pagos.find((x) => x.id === String(e.pago_id).toLowerCase())
    if (!p) return falla('NO_ENCONTRADA', 'Ese pago no es de la venta', 'pago_id')
    if (p.monto <= 0 || NO_ES_PLATA.includes(p.cuenta_medio)) return falla('NO_ES_COBRO', 'Ese pago no es plata que entró: saldo a favor, cuenta corriente, contraentrega y gift card tienen su propio libro', 'pago_id')
  } else {
    if (!cobros.length) return falla('SIN_COBRO', `La venta ${v.numero} no tiene un cobro en plata que corregir`)
    if (cobros.length > 1) return falla('PAGO_AMBIGUO', `La venta ${v.numero} tiene ${cobros.length} cobros: decí cuál (pago_id)`, 'pago_id')
    p = cobros[0]
  }
  const medioAntes = p.medio ?? medioDeCuenta({ medio: p.cuenta_medio, nombre: p.cuenta })
  if (f && e.medio !== medioAntes) return facturada()
  const conf = await leerConf(db, v.marca)
  // Con factura la cuenta de cobro ⛔ cambia: sin decirla, es la del pago (⛔ la que elige `cuentaDelMedio`).
  const c = cuentaDelMedio(conf, v.marca, e.medio, f && (e.cuenta == null || e.cuenta === '') ? p.cuenta_cobro_id : e.cuenta)
  if (!c.cuenta) return c
  if (f && c.cuenta.id !== p.cuenta_cobro_id) return facturada()
  const en = new Date(p.cobrado_en ?? v.ocurrida_en).toISOString()
  const pide = texto(e.cuenta_real)
  const ruta = rutaVigente(conf.rutas ?? [], { marca: v.marca, canal: v.canal, medio: e.medio, en })
  const seElige = ruta != null && ruta.cuenta_real_id == null
  const real = cobroReal({ monto: p.monto, elegida: seElige ? pide : null }, c.cuenta, { marca: v.marca, canal: v.canal, en }, conf)
  if (!real.ok) return falla(real.codigo, real.mensaje, 'cuenta_real')
  let nuevo = real.cobro
  const avisos = []
  if (pide && !seElige && pide !== nuevo.cuenta_real_id) {
    // La EXCEPCIÓN: la plata fue a otra cuenta que la de la ruta. La tasa y el plazo son de la ruta ⇒ ⛔ se aplican.
    const cr = (conf.cuentasReales ?? []).find((x) => x.id === pide)
    if (!cr || !cr.activa) return falla('CUENTA_REAL_DESCONOCIDA', `La cuenta ${pide} no está o está inactiva`, 'cuenta_real')
    nuevo = { ...nuevo, cuenta_real_id: pide, comision: null, acredita_el: null }
    avisos.push('FUERA_DE_RUTA')
  }
  if (p.cuenta_cobro_id === c.cuenta.id && medioAntes === nuevo.medio && (p.cuenta_real_id ?? null) === (nuevo.cuenta_real_id ?? null)) {
    return falla('SIN_CAMBIO', 'El cobro ya es de ese medio y esa cuenta')
  }
  if (f && nuevo.medio !== medioAntes) return facturada()
  if (f && nuevo.cuenta_real_id == null) return falla('ENTRADA_INVALIDA', 'Falta la cuenta donde entró la plata', 'cuenta_real')
  const conMp = e.mp_pago != null || e.sin_pago === true
  if (conMp) {
    if (!await hayPagoMp(db)) return SIN_134()
    const t = e.mp_pago != null ? await pagoTomado(db, e.mp_pago, p, v) : null
    if (t) return t
  }
  const [k] = await q(db, `insert into venta_pago_correccion (empresa_id, marca, venta_id, venta_pago_id, medio_antes, medio_despues,
      cuenta_cobro_antes, cuenta_cobro_despues, cuenta_real_antes, cuenta_real_despues, comision_antes, comision_despues,
      acredita_el_antes, acredita_el_despues, motivo, usuario, prueba${conMp ? ', mp_pago_id, mp_pago, sin_pago' : ''})
    values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17${conMp ? ', $18, $19::jsonb, $20' : ''}) returning id::text, creada_en`,
  [v.empresa_id, v.marca, v.id, p.id, medioAntes ?? 'sin_medio', nuevo.medio, p.cuenta_cobro_id, c.cuenta.id, p.cuenta_real_id ?? null, nuevo.cuenta_real_id ?? null,
    p.comision ?? null, nuevo.comision ?? null, p.acredita_el ?? null, nuevo.acredita_el ?? null, motivo, usuario, v.prueba,
    ...(conMp ? [e.mp_pago != null ? String(e.mp_pago.id) : null, e.mp_pago != null ? datoDelPago(e.mp_pago) : null, e.sin_pago === true] : [])])
  if (nuevo.cuenta_real_id == null) avisos.push('SIN_CUENTA_REAL')
  return { ok: true, correccion: { id: k.id, venta_id: v.id, numero: Number(v.numero), pago_id: p.id, monto: p.monto,
    medio_antes: medioAntes, medio_despues: nuevo.medio, cuenta_antes: p.cuenta, cuenta_despues: c.cuenta.nombre,
    cuenta_real_antes: p.cuenta_real_id ?? null, cuenta_real_despues: nuevo.cuenta_real_id ?? null,
    comision_antes: p.comision ?? null, comision_despues: nuevo.comision ?? null, motivo, usuario, creada_en: k.creada_en }, avisos }
}

/**
 * CORREGIR EL MONTO DE UN COBRO (sql/102; Bruno 13-dic, «Bajar y corregir el cobro» de la #32623: se cobró $45.000 con
 * «Comprobante verificado» y entraron $42.500). Una fila de `venta_pago_correccion` con el monto antes y después, el motivo y
 * quién; el medio, la cuenta de cobro, la cuenta real y el día de acreditación quedan COMO VALEN (la fila los copia) y la
 * comisión acompaña al monto (misma proporción). El precio de la venta se corrige aparte (`corregirPrecio`): con los dos,
 * ⛔ queda diferencia. Mismos frenos que el medio: anulada, cambio (`ES_CAMBIO`), facturada, lo que ⛔ es plata.
 * Quién puede lo decide el monitor, ⛔ el motor.
 * @param {{ venta_id: string, pago_id?: string, monto: number, motivo: string, usuario: string }} e
 */
export async function corregirMontoCobro(db, e) {
  if (!UUID.test(String(e?.venta_id ?? ''))) return falla('NO_ENCONTRADA', 'No está esa venta', 'venta_id')
  if (e.pago_id != null && !UUID.test(String(e.pago_id))) return falla('ENTRADA_INVALIDA', 'El pago no es un id', 'pago_id')
  const monto = Math.round(Number(e.monto) * 100) / 100
  if (!(Number.isFinite(monto) && monto > 0)) return falla('ENTRADA_INVALIDA', 'El monto es un número mayor que 0', 'monto')
  const motivo = texto(e.motivo)
  if (!motivo) return falla('ENTRADA_INVALIDA', 'Falta el motivo', 'motivo')
  const usuario = texto(e.usuario)
  if (!usuario) return falla('ENTRADA_INVALIDA', 'Falta quién corrige', 'usuario')
  await db.query('begin')
  try {
    const r = await dentroMonto(db, e, monto, motivo, usuario)
    await db.query(r.ok ? 'commit' : 'rollback')
    return r
  } catch (x) {
    await db.query('rollback').catch(() => {})
    throw x
  }
}

async function dentroMonto(db, e, monto, motivo, usuario) {
  const [col] = await q(db, `select 1 from information_schema.columns where table_name = 'venta_pago_correccion' and column_name = 'monto_despues'`)
  if (!col) return falla('SIN_MIGRACION', 'Todavía no disponible: falta la migración 102')
  const [v] = await q(db, 'select id, empresa_id, marca, numero, tipo, estado, prueba from venta where id = $1 for update', [e.venta_id])
  if (!v) return falla('NO_ENCONTRADA', 'No está esa venta', 'venta_id')
  if (v.estado === 'anulada') return falla('ANULADA', `La venta ${v.numero} está anulada`)
  if (v.tipo !== 'venta') return falla('ES_CAMBIO', `La ${v.numero} es un cambio: el cobro se corrige en la venta original`)
  const [f] = await q(db, 'select 1 from venta_factura where venta_id = $1 limit 1', [v.id])
  if (f) return falla('FACTURADA', `La venta ${v.numero} ya tiene factura: el monto se corrige con una nota de crédito`)
  const pagos = await pagosVigentes(db, v.id)
  const cobros = pagos.filter((p) => p.monto > 0 && !NO_ES_PLATA.includes(p.cuenta_medio))
  let p
  if (e.pago_id != null) {
    p = pagos.find((x) => x.id === String(e.pago_id).toLowerCase())
    if (!p) return falla('NO_ENCONTRADA', 'Ese pago no es de la venta', 'pago_id')
    if (p.monto <= 0 || NO_ES_PLATA.includes(p.cuenta_medio)) return falla('NO_ES_COBRO', 'Ese pago no es plata que entró: saldo a favor, cuenta corriente y contraentrega tienen su propio libro', 'pago_id')
  } else {
    if (!cobros.length) return falla('SIN_COBRO', `La venta ${v.numero} no tiene un cobro en plata que corregir`)
    if (cobros.length > 1) return falla('PAGO_AMBIGUO', `La venta ${v.numero} tiene ${cobros.length} cobros: decí cuál (pago_id)`, 'pago_id')
    p = cobros[0]
  }
  if (Math.round(p.monto * 100) === Math.round(monto * 100)) return falla('SIN_CAMBIO', 'El cobro ya es de ese monto')
  const medio = p.medio ?? medioDeCuenta({ medio: p.cuenta_medio, nombre: p.cuenta })
  if (!MEDIOS_COBRO.includes(medio)) return falla('NO_ES_COBRO', 'Ese cobro no tiene un medio de plata', 'pago_id')
  const comision = p.comision == null ? null : Math.round((p.comision * monto / p.monto) * 100) / 100
  const [k] = await q(db, `insert into venta_pago_correccion (empresa_id, marca, venta_id, venta_pago_id, medio_antes, medio_despues,
      cuenta_cobro_antes, cuenta_cobro_despues, cuenta_real_antes, cuenta_real_despues, comision_antes, comision_despues,
      acredita_el_antes, acredita_el_despues, monto_antes, monto_despues, motivo, usuario, prueba)
    values ($1, $2, $3, $4, $5, $5, $6, $6, $7, $7, $8, $9, $10, $10, $11, $12, $13, $14, $15) returning id::text, creada_en`,
  [v.empresa_id, v.marca, v.id, p.id, medio, p.cuenta_cobro_id, p.cuenta_real_id ?? null, p.comision ?? null, comision, p.acredita_el ?? null,
    p.monto, monto, motivo, usuario, v.prueba])
  return { ok: true, correccion: { id: k.id, venta_id: v.id, numero: Number(v.numero), pago_id: p.id, medio, cuenta: p.cuenta,
    monto_antes: p.monto, monto_despues: monto, comision_antes: p.comision ?? null, comision_despues: comision, motivo, usuario, creada_en: k.creada_en } }
}

/** Las correcciones de medio de una venta (de la más vieja a la más nueva) y cómo valen hoy sus pagos. */
export async function correccionesDeMedio(db, { venta_id }) {
  if (!UUID.test(String(venta_id ?? ''))) return falla('NO_ENCONTRADA', 'No está esa venta', 'venta_id')
  const [v] = await q(db, 'select id from venta where id = $1', [venta_id])
  if (!v) return falla('NO_ENCONTRADA', 'No está esa venta', 'venta_id')
  const correcciones = await q(db, `select k.id::text, k.venta_pago_id::text as pago_id, k.motivo, k.usuario, k.creada_en, k.medio_antes, k.medio_despues,
      ca.nombre as cuenta_antes, cd.nombre as cuenta_despues, k.comision_antes::float, k.comision_despues::float,
      (to_jsonb(k)->>'monto_antes')::float as monto_antes, (to_jsonb(k)->>'monto_despues')::float as monto_despues,
      to_jsonb(k)->>'mp_pago_id' as mp_pago_id, coalesce((to_jsonb(k)->>'sin_pago')::boolean, false) as sin_pago
    from venta_pago_correccion k join cuenta_cobro ca on ca.id = k.cuenta_cobro_antes join cuenta_cobro cd on cd.id = k.cuenta_cobro_despues
    where k.venta_id = $1 order by k.creada_en, k.id`, [venta_id])
  return { ok: true, correcciones, pagos: await pagosVigentes(db, venta_id) }
}
