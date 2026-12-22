/**
 * CORREGIR LOS DESCUENTOS de una venta ya hecha (sql/129; Bruno 21-dic-2026, etapa 3 de «Editar una venta»: «el descuento puede tener la
 * venta completa o el producto… fijate las opciones que tiene el pos de la caja, pq eso tiene que tener todo poderse editar»). Lo que la
 * Caja deja poner al cobrar: el descuento de cada producto (% o $), las promos (se apagan), el descuento a la venta (% o $) y el % de la
 * forma de pago (se deja o se saca). La venta, sus líneas y sus pagos ⛔ se editan:
 *   · `venta_correccion` tipo `descuento`: el total antes y después, lo cobrado y la diferencia (como el precio: ⛔ mueve plata, la
 *     diferencia queda a la vista y se resuelve en «Cobros»); en `detalle`, cada producto antes/después, los pagos de la cuenta y el
 *     `estado` que manda el monitor (lo que quedó elegido, para la próxima edición);
 *   · `venta_correccion_linea` por cada producto cuyo importe cambió: el MISMO precio, el importe nuevo.
 *
 * 🔑 La cuenta (la cascada de la Caja: producto ⇒ venta ⇒ forma de pago, y el redondeo) la hace el monitor con el núcleo de la Caja y
 * llega armada en `lineas` y `pagos`; acá se controla que CIERRE: el importe de cada producto sale de su precio vigente y su descuento,
 * los pagos suman el subtotal nuevo y cada uno da su monto. Quién puede lo decide el monitor, ⛔ el motor. Con `ref`: repetirla devuelve
 * lo que ya quedó. `db` conectado y SIN transacción. Devuelve `{ ok: true, correccion }` o `{ ok: false, error: { codigo, mensaje, campo? } }`.
 */
import { fuentePagos } from './pagos-fuente.mjs'

const q = async (db, sql, p = []) => (await db.query(sql, p)).rows
const falla = (codigo, mensaje, campo) => ({ ok: false, error: campo ? { codigo, mensaje, campo } : { codigo, mensaje } })
const UUID = /^[0-9a-f-]{36}$/i
const texto = (v, max = 300) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)
const pesos = (n) => Math.round(Number(n) * 100) / 100
const igual = (a, b) => Math.abs(pesos(a) - pesos(b)) < 0.015
/** El redondeo de la Caja va al paso más cercano (`redondeo` de `lib/caja/core.core.js`): medio paso. El paso más grande que usa, $1.000. */
const REDONDEO_MAX = 500

/** ¿La base tiene la sql/129? (el código puede llegar antes que la migración). */
export async function hayDescuento(db) {
  const [c] = await q(db, `select pg_get_constraintdef(oid) as d from pg_constraint where conname = 'venta_correccion_tipo_check'`)
  return /'descuento'/.test(c?.d ?? '')
}

/** El importe de un producto como lo cuenta la Caja (`importes` de `reglas.mjs`): cantidad × precio × (1 − descuento %) − rebaja $. */
export const importeDe = ({ cantidad, precio, descuento = 0, rebaja = 0 }) => pesos(pesos(cantidad * precio * (1 - descuento / 100)) - rebaja)

/**
 * Controla los pagos de una cuenta nueva (los de la Caja: `{ base, rebaja, porcentaje, descuento, redondeo, monto }`): suman `subtotal`
 * y cada uno da su monto. Devuelve `{ pagos, total }` o el error. La usa también `corregirPrecio` (el % de la forma de pago se rehace).
 * @param {any} pedidos @param {number} subtotal
 */
export function cuentaDePagos(pedidos, subtotal) {
  if (!Array.isArray(pedidos) || !pedidos.length || pedidos.length > 20) return falla('ENTRADA_INVALIDA', 'Faltan los pagos de la cuenta', 'pagos')
  const pagos = []
  for (const [i, p] of pedidos.entries()) {
    const x = { base: pesos(p?.base), rebaja: pesos(p?.rebaja ?? 0), porcentaje: pesos(p?.porcentaje ?? 0), descuento: pesos(p?.descuento ?? 0), redondeo: pesos(p?.redondeo ?? 0), monto: pesos(p?.monto) }
    if (Object.values(x).some((n) => !Number.isFinite(n))) return falla('ENTRADA_INVALIDA', 'Un pago de la cuenta no es un número', `pagos[${i}]`)
    if (x.rebaja < 0 || x.descuento < 0 || x.monto < 0 || x.porcentaje < 0 || x.porcentaje > 100) return falla('ENTRADA_INVALIDA', 'Un pago de la cuenta tiene un número negativo', `pagos[${i}]`)
    if (x.rebaja + x.descuento > Math.max(x.base, 0) + 0.004) return falla('ENTRADA_INVALIDA', 'El descuento pasa lo que se paga con esa forma de pago', `pagos[${i}]`)
    if (Math.abs(x.redondeo) > REDONDEO_MAX) return falla('ENTRADA_INVALIDA', 'El redondeo de un pago es demasiado grande', `pagos[${i}].redondeo`)
    if (!igual(x.base - x.rebaja - x.descuento + x.redondeo, x.monto)) return falla('PAGOS_NO_CIERRAN', `El pago ${i + 1}: ${x.base} − ${x.rebaja} − ${x.descuento} + ${x.redondeo} no da ${x.monto}`, `pagos[${i}].monto`)
    pagos.push({ ...(p?.pago_id && UUID.test(String(p.pago_id)) ? { pago_id: String(p.pago_id).toLowerCase() } : {}), ...(texto(p?.medio, 40) ? { medio: texto(p.medio, 40) } : {}), ...x })
  }
  if (!igual(pagos.reduce((s, p) => s + p.base, 0), subtotal)) return falla('PAGOS_NO_CIERRAN', `Los pagos no suman el subtotal (${subtotal})`, 'pagos')
  return { ok: true, pagos, total: pesos(pagos.reduce((s, p) => s + p.monto, 0)) }
}

/** Lo COBRADO de la venta (con la corrección de monto de un cobro encima, sql/102) sin el saldo a favor de un cambio (sql/105). */
async function cobradoDe(db, ventaId) {
  const [{ cobrado }] = await q(db, `select coalesce(sum(monto), 0)::float as cobrado from ${await fuentePagos(db)} where venta_id = $1`, [ventaId])
  const [h] = await q(db, `select to_regclass('venta_diferencia') is not null as hay`)
  if (!h.hay) return pesos(cobrado)
  const [{ saldo }] = await q(db, `select coalesce(sum(monto), 0)::float as saldo from venta_diferencia where venta_id = $1 and que = 'saldo'`, [ventaId])
  return pesos(cobrado - saldo)
}

/**
 * Los productos de la venta como VALEN hoy (el precio y el importe de la última corrección, o el original), con su descuento vigente
 * (el de la última corrección de descuento, o el de la venta) y cuánto se sacó (`corregirProductos`).
 */
export async function productosVigentes(db, ventaId) {
  const filas = await q(db, `select l.id::text as id, l.n, l.cantidad, l.product_id::text, l.size_id::text, l.sku, l.linea_origen_id::text as origen,
      coalesce(c.precio_despues, l.precio)::float as precio, coalesce(c.importe_despues, l.importe)::float as importe,
      l.descuento::float as descuento0, l.rebaja::float as rebaja0,
      coalesce((select -sum(d.cantidad) from venta_linea d join venta x on x.id = d.venta_id where d.linea_origen_id = l.id and x.estado = 'confirmada'), 0)::int as sacado
    from venta_linea l
    left join lateral (select cl.precio_despues, cl.importe_despues from venta_correccion_linea cl join venta_correccion k on k.id = cl.correccion_id
      where cl.venta_linea_id = l.id order by k.creada_en desc, k.id desc limit 1) c on true
    where l.venta_id = $1 order by l.n`, [ventaId])
  // `to_jsonb`: una base sin la 088 ⛔ tiene `tipo` ni `detalle` (las pruebas viejas, y es la misma forma que `correccionesDe`).
  const [ult] = await q(db, `select to_jsonb(venta_correccion)->'detalle' as detalle from venta_correccion where venta_id = $1 and coalesce(to_jsonb(venta_correccion)->>'tipo', 'precio') = 'descuento'
    order by creada_en desc, id desc limit 1`, [ventaId])
  const ya = new Map((ult?.detalle?.lineas ?? []).map((x) => [Number(x.n), x.despues]))
  return filas.map((l) => {
    const d = ya.get(l.n)
    return { ...l, descuento: pesos(d?.descuento ?? l.descuento0), rebaja: pesos(d?.rebaja ?? l.rebaja0) }
  })
}

/**
 * @param {{ venta_id: string, ref: string, motivo: string, usuario: string,
 *   lineas: { n: number, descuento: number, rebaja: number, importe: number }[],
 *   pagos: { base: number, rebaja: number, porcentaje: number, descuento: number, redondeo: number, monto: number, pago_id?: string, medio?: string }[],
 *   estado?: object }} e
 *   `lineas`: SÓLO los productos cuyo descuento cambia (`descuento` %, `rebaja` $ y el `importe` que da). `pagos`: la cuenta entera de la
 *   venta con lo nuevo (la de la Caja). `estado`: lo que quedó elegido (el descuento a la venta, la forma de pago, las promos apagadas).
 */
export async function corregirDescuento(db, e) {
  if (!UUID.test(String(e?.venta_id ?? ''))) return falla('NO_ENCONTRADA', 'No está esa venta', 'venta_id')
  const motivo = texto(e.motivo)
  if (!motivo) return falla('ENTRADA_INVALIDA', 'Falta el motivo', 'motivo')
  const usuario = texto(e.usuario, 100)
  if (!usuario) return falla('ENTRADA_INVALIDA', 'Falta quién corrige', 'usuario')
  const ref = texto(e.ref, 120)
  if (!ref) return falla('ENTRADA_INVALIDA', 'Falta la referencia', 'ref')
  const lineas = Array.isArray(e.lineas) ? e.lineas : []
  if (lineas.length > 200) return falla('ENTRADA_INVALIDA', 'Demasiados productos', 'lineas')
  for (const [i, l] of lineas.entries()) {
    if (!Number.isInteger(l?.n)) return falla('ENTRADA_INVALIDA', 'Falta cuál producto (n)', `lineas[${i}].n`)
    const d = Number(l.descuento ?? 0), r = Number(l.rebaja ?? 0), imp = Number(l.importe)
    if (!(Number.isFinite(d) && d >= 0 && d <= 100)) return falla('ENTRADA_INVALIDA', 'El descuento en % va de 0 a 100', `lineas[${i}].descuento`)
    if (!(Number.isFinite(r) && r >= 0)) return falla('ENTRADA_INVALIDA', 'El descuento en $ es un número desde 0', `lineas[${i}].rebaja`)
    if (!Number.isFinite(imp)) return falla('ENTRADA_INVALIDA', 'Falta el importe', `lineas[${i}].importe`)
  }
  const estado = e.estado == null ? null : e.estado
  if (estado != null && (typeof estado !== 'object' || Array.isArray(estado) || JSON.stringify(estado).length > 8000)) return falla('ENTRADA_INVALIDA', 'El estado no es un objeto', 'estado')
  if (!await hayDescuento(db)) return falla('SIN_MIGRACION', 'Todavía no disponible: falta la migración 129')
  await db.query('begin')
  try {
    const r = await dentro(db, e, { motivo, usuario, ref, lineas, estado })
    await db.query(r.ok ? 'commit' : 'rollback')
    return r
  } catch (x) {
    await db.query('rollback').catch(() => {})
    throw x
  }
}

async function dentro(db, e, { motivo, usuario, ref, lineas, estado }) {
  const [v] = await q(db, 'select id, empresa_id, marca, numero, tipo, origen, estado, total::float, prueba from venta where id = $1 for update', [e.venta_id])
  if (!v) return falla('NO_ENCONTRADA', 'No está esa venta', 'venta_id')
  const [ya] = await q(db, 'select id::text, total_antes::float, total_despues::float, cobrado::float, diferencia::float, detalle, creada_en from venta_correccion where venta_id = $1 and ref = $2', [v.id, ref])
  if (ya) return { ok: true, ya_existia: true, correccion: { id: ya.id, venta_id: v.id, numero: Number(v.numero), total_antes: ya.total_antes, total_despues: ya.total_despues, cobrado: ya.cobrado, diferencia: ya.diferencia, ...ya.detalle, creada_en: ya.creada_en } }
  if (v.estado === 'anulada') return falla('ANULADA', `La venta ${v.numero} está anulada`)
  if (v.tipo !== 'venta') return falla('ES_CAMBIO', `La ${v.numero} es un cambio: el descuento se corrige en la venta original`)
  const [f] = await q(db, 'select 1 from venta_factura where venta_id = $1 limit 1', [v.id])
  if (f) return falla('FACTURADA', `La venta ${v.numero} ya tiene factura: el descuento se corrige con una nota de crédito`)
  const [c] = await q(db, `select exists (select 1 from venta where venta_original_id = $1 and estado = 'confirmada') as hay`, [v.id])
  if (c.hay) return falla('CON_CAMBIO', `La venta ${v.numero} ya tuvo un cambio: el descuento ya no se corrige acá`)
  const [cta] = await q(db, `select to_regclass('cuenta_movimiento') is not null as hay`)
  if (cta.hay) {
    const [a] = await q(db, `select 1 from cuenta_movimiento where ref = $1 limit 1`, [`venta:${v.id}`])
    if (a) return falla('A_CUENTA', `La venta ${v.numero} dejó algo a cuenta: el descuento todavía no se corrige acá`)
  }

  const vig = await productosVigentes(db, v.id)
  const vistas = new Set()
  const filas = []
  for (const [i, p] of lineas.entries()) {
    const l = vig.find((x) => x.n === p.n)
    if (!l || l.cantidad <= 0 || l.origen) return falla('NO_ENCONTRADA', 'Ese producto no es de la venta', `lineas[${i}].n`)
    if (l.sacado > 0) return falla('PRODUCTO_CORREGIDO', `A ${l.sku || 'ese producto'} ya se le sacaron unidades: su descuento no se corrige`, `lineas[${i}].n`)
    if (vistas.has(l.n)) return falla('ENTRADA_INVALIDA', 'El mismo producto dos veces', `lineas[${i}]`)
    vistas.add(l.n)
    const descuento = pesos(p.descuento ?? 0), rebaja = pesos(p.rebaja ?? 0)
    const bruto = pesos(l.cantidad * l.precio * (1 - descuento / 100))
    if (rebaja > bruto + 0.004) return falla('DESCUENTO_DE_MAS', `El descuento de ${l.sku || 'ese producto'} pasa su precio`, `lineas[${i}].rebaja`)
    const importe = importeDe({ cantidad: l.cantidad, precio: l.precio, descuento, rebaja })
    if (!igual(importe, p.importe)) return falla('NO_CIERRA', `${l.sku || 'El producto'}: con ese descuento el importe es ${importe} y no ${pesos(p.importe)}`, `lineas[${i}].importe`)
    if (igual(importe, l.importe) && descuento === l.descuento && rebaja === l.rebaja) continue
    filas.push({ id: l.id, n: l.n, sku: l.sku, precio: pesos(l.precio), antes: { descuento: l.descuento, rebaja: l.rebaja, importe: pesos(l.importe) }, despues: { descuento, rebaja, importe } })
  }
  const nuevo = new Map(filas.map((x) => [x.n, x.despues.importe]))
  const subtotal = pesos(vig.reduce((s, l) => s + (nuevo.get(l.n) ?? l.importe), 0))
  const cuenta = cuentaDePagos(e.pagos, subtotal)
  if (!cuenta.ok) return cuenta

  const [ult] = await q(db, 'select total_despues::float as t from venta_correccion where venta_id = $1 order by creada_en desc, id desc limit 1', [v.id])
  const totalAntes = pesos(ult?.t ?? v.total)
  const totalDespues = cuenta.total
  if (!filas.length && igual(totalAntes, totalDespues)) return falla('SIN_CAMBIO', 'Los descuentos ya son esos')
  const cobrado = await cobradoDe(db, v.id)
  const detalle = { lineas: filas.map(({ id, ...x }) => x), subtotal, pagos: cuenta.pagos, ...(estado ? { estado } : {}) }
  const [k] = await q(db, `insert into venta_correccion (empresa_id, marca, venta_id, motivo, total_antes, total_despues, cobrado, diferencia, prueba, usuario, tipo, ref, detalle)
    values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'descuento', $11, $12::jsonb) returning id::text, creada_en`,
  [v.empresa_id, v.marca, v.id, motivo, totalAntes, totalDespues, cobrado, pesos(totalDespues - cobrado), v.prueba, usuario, ref, JSON.stringify(detalle)])
  for (const x of filas) {
    await q(db, `insert into venta_correccion_linea (correccion_id, venta_linea_id, precio_antes, precio_despues, importe_antes, importe_despues)
      values ($1, $2, $3, $3, $4, $5)`, [k.id, x.id, x.precio, x.antes.importe, x.despues.importe])
  }
  return { ok: true, ya_existia: false, correccion: { id: k.id, venta_id: v.id, numero: Number(v.numero), total_antes: totalAntes, total_despues: totalDespues,
    cobrado, diferencia: pesos(totalDespues - cobrado), motivo, usuario, creada_en: k.creada_en, ...detalle } }
}
