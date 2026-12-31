/**
 * LA DEVOLUCIÓN DE UNA COMPRA YA RECIBIDA (sql/127; Bruno 21-dic-2026). Las reglas: `devolucion-compra.core.mjs`. El molde es la FALLA
 * (`falla-envio.mjs`): cada paso en una transacción con la devolución tomada, un evento inmutable por paso y la `ref` repetida devuelve lo que ya quedó.
 *
 *   crearDevolucion      el Local la carga: la venta, los productos y el motivo. Se calculan las opciones con sus números. Queda «Solicitada».
 *                        `no_recibida` (Bruno 31-dic): el paquete que salió vuelve entero ⇒ nace «A recibir», por el total con el envío.
 *   propuestaDevolucion  se le envió la propuesta (el cupón para que se quede; Administración cambia el monto).
 *   responderDevolucion  lo que eligió: el CUPÓN (lo crea Resorty, como la falla: ⛔ código a mano) o la plata (vuelve o ⛔, según la regla).
 *   etiquetaDevolucion   el Local emite y paga la etiqueta (o la trae al local). Desde acá cuentan los 20 días.
 *   recibirDevolucion    llegó al Local o al Depósito: bien ⇒ entra al stock de ahí; usado o dañado ⇒ quien recibe decide; con falla ⇒ Administración.
 *   revisarDevolucion    Administración decide la que llegó con falla.
 *   reenviarDevolucion   «Reenviar sin devolver»: salió (código y costo) o la retira en el local. Recién ahí se cierra (sql/131).
 *   devueltaDevolucion   Administración ya devolvió la plata (por afuera) y la registra.
 *   cancelarDevolucion   se cargó de más, o ⛔ quiere seguir. Hasta que se recibe.
 *   cancelarVencidas     la que espera el producto más de 20 días desde la etiqueta se cancela sola (Bruno 21-dic).
 *
 * STOCK: lo que llega BIEN entra al depósito de donde llegó (`cambio_entra`, grupo `devolucion-compra:<id>`, como lo que vuelve de un cambio con
 * envío); usado o con falla y con la plata devuelta, a un ajuste «Fallado» al costo de la venta, sin movimiento. «Reenviar sin devolver» ⛔ toca el
 * stock: el producto vuelve a la clienta. ⛔ Mueve plata: la devuelve Administración por afuera.
 */
import { randomUUID } from 'node:crypto'
import { enTransaccion } from './cambio-envio.mjs'
import { hayCambioEnvio } from '../pedido/apartado.mjs'
import { conjuntoPartido } from './conjuntos.mjs'
import { fuentePagos } from './pagos-fuente.mjs'
import { insertarMovimientos } from './registrar.mjs'
import { guardarAjuste } from '../stock/ajuste.mjs'
import { faltaRecibir, leerRenglones, peorEstado, unidades } from '../posventa/recepcion.core.mjs'
import { entraRecibido, guardarRecepcion, hayRecepcion, recepcionesDe, vezDe } from '../posventa/recepcion.mjs'
import {
  CERRADAS, DECISIONES, DONDES, cancelaDevolucion, conPromocional, depositoDe, frenoDevueltaDev, frenoEtiquetaDev, frenoPropuestaDev, frenoRecibirDev, frenoReenviarDev, frenoRespuestaDev, frenoRevisarDev,
  opcionesDe, pagadoDeLineas, totalSinRecibir, vencidaDev, DIAS_CANCELA,
} from './devolucion-compra.core.mjs'

const q = async (db, sql, p = []) => (await db.query(sql, p)).rows
const falla = (codigo, mensaje, campo) => ({ ok: false, error: campo ? { codigo, mensaje, campo } : { codigo, mensaje } })
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const texto = (v, max = 500) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)
const r2 = (n) => Math.round(Number(n) * 100) / 100
const MARCAS = ['bdi', 'zattia', 'stunned']
const MAX_LINEAS = 20
/** El grupo de los movimientos de lo que vuelve: lo mira `invariantes.mjs` (`devolucion_recibida_sin_stock`). */
export const GRUPO_DEVOLUCION = 'devolucion-compra:'

/** ¿Está la 127? El motor se publica antes que la migración: sin ella, «Todavía no disponible.». */
export const hayDevolucionCompra = async (db) => (await q(db, `select to_regclass('devolucion_compra') is not null as hay`))[0].hay

const SQL_DEV = `select d.id::text, d.marca, d.venta_id::text, d.estado, d.nota, d.medio, d.numeros, d.detalle, d.respuesta, d.vuelve, d.via, d.seguimiento,
    d.etiqueta_costo::float, d.etiqueta_en, d.recibido, d.cupon, d.devuelto, d.ref, d.prueba, d.usuario, d.creado_en, d.actualizado_en,
    coalesce((d.detalle->>'no_recibida')::boolean, false) as no_recibida, v.numero::int as venta_numero, v.ocurrida_en as venta_cuando, o.numero::text as pedido, cl.nombre as cliente
  from devolucion_compra d join venta v on v.id = d.venta_id
    left join tn_orden o on v.origen = 'tn' and v.origen_ref = o.tienda || ':' || o.tn_id::text left join cliente cl on cl.id = v.cliente_id`

async function completas(db, filas) {
  if (!filas.length) return []
  const ids = filas.map((d) => d.id)
  const lineas = await q(db, `select devolucion_id::text, n, venta_linea_id::text as linea_id, product_id::text, size_id::text, sku, nombre, cantidad, pagado::float, lista::float, costo::float, sale
    from devolucion_compra_linea where devolucion_id = any($1::uuid[]) order by n`, [ids])
  const eventos = await q(db, `select devolucion_id::text, que, detalle, usuario, en from devolucion_compra_evento where devolucion_id = any($1::uuid[]) order by en, id`, [ids])
  const recibido = await recepcionesDe(db, 'devolucion', ids)
  return filas.map((d) => ({ ...d, recepciones: recibido.get(d.id) ?? [], lineas: lineas.filter((l) => l.devolucion_id === d.id), eventos: eventos.filter((e) => e.devolucion_id === d.id) }))
}
export const unaDevolucion = async (db, id) => (await completas(db, await q(db, `${SQL_DEV} where d.id = $1`, [id])))[0] ?? null
/** Las devoluciones de una venta, la más nueva primero. Sin la 127, ninguna. */
export async function devolucionesDeVenta(db, ventaId) {
  if (!(await hayDevolucionCompra(db))) return []
  return completas(db, await q(db, `${SQL_DEV} where d.venta_id = $1 order by d.creado_en desc`, [ventaId]))
}
/** Las abiertas de una tienda, para el panel de Posventa (lo pendiente de devolver incluido: «faltan trabajar en esas ordenes»). */
export async function devolucionesAbiertas(db, marcas) {
  if (!(await hayDevolucionCompra(db))) return []
  return completas(db, await q(db, `${SQL_DEV} where d.marca = any($1) and d.estado <> all($2) and not d.prueba order by d.creado_en`, [marcas, CERRADAS]))
}
/** Las cerradas de los últimos `dias`, la más nueva primero (el historial del panel). */
export async function devolucionesCerradas(db, marcas, { dias = 120, limite = 300 } = {}) {
  if (!(await hayDevolucionCompra(db))) return []
  return completas(db, await q(db, `${SQL_DEV} where d.marca = any($1) and d.estado = any($2) and not d.prueba
    and d.actualizado_en >= now() - make_interval(days => $3::int) order by d.actualizado_en desc limit $4`, [marcas, CERRADAS, dias, limite]))
}

async function evento(db, d, { que, detalle = null, ref, usuario }) {
  await q(db, `insert into devolucion_compra_evento (devolucion_id, que, detalle, ref, usuario, prueba) values ($1, $2, $3::jsonb, $4, $5, $6)`,
    [d.id, que, detalle ? JSON.stringify(detalle) : null, ref, usuario, d.prueba])
}

/** Las unidades de cada línea que ya están en una devolución viva (⛔ cancelada). */
async function lineasEnDevolucion(db, ids) {
  const r = await q(db, `select l.venta_linea_id::text as id, coalesce(sum(l.cantidad), 0)::int as n from devolucion_compra_linea l join devolucion_compra d on d.id = l.devolucion_id
    where l.venta_linea_id = any($1::uuid[]) and d.estado <> 'cancelada' group by 1`, [ids])
  return new Map(r.map((x) => [x.id, x.n]))
}

/**
 * La carga el Local. `e`: `{ ref, marca, venta_id, usuario, nota?, medio?, detalle?: { recibida, vence }, lineas: [{ linea_id, cantidad?, nombre }] }`.
 * El monitor controla antes el plazo de 30 días (la fecha de entrega sale de Tienda Nube) y lo deja en `detalle`. Lo pagado, con el descuento de la
 * compra repartido y SIN el envío; la lista y el promocional, los vigentes cuando se vendió. Un conjunto va entero.
 * `no_recibida: { via: 'correo' | 'andreani', seguimiento? }`: la clienta ⛔ la recibió. Todos los productos, el envío de IDA como el de vuelta y el
 * total en `numeros.pagado`. `etiqueta_en` = cuándo se cargó (la tabla lo pide para «A recibir»): desde ahí se cuenta la espera, ⛔ la cancelación.
 */
export async function crearDevolucion(db, e) {
  const ref = texto(e?.ref, 120), usuario = texto(e?.usuario, 100), marca = texto(e?.marca, 20)
  if (!ref) return falla('ENTRADA_INVALIDA', 'Falta la referencia', 'ref')
  if (!usuario) return falla('ENTRADA_INVALIDA', 'Falta quién lo carga', 'usuario')
  if (!MARCAS.includes(marca)) return falla('ENTRADA_INVALIDA', 'Falta la marca', 'marca')
  if (!UUID.test(String(e?.venta_id ?? ''))) return falla('ENTRADA_INVALIDA', 'Falta la venta', 'venta_id')
  const pide = Array.isArray(e?.lineas) ? e.lineas : []
  if (!pide.length || pide.length > MAX_LINEAS || !pide.every((l) => UUID.test(String(l?.linea_id ?? '')) && (l.cantidad == null || (Number.isSafeInteger(Number(l.cantidad)) && Number(l.cantidad) > 0)) && texto(l.nombre, 200)))
    return falla('ENTRADA_INVALIDA', 'Falta qué devuelve', 'lineas')
  const sin = e?.no_recibida ?? null
  if (sin && !['correo', 'andreani'].includes(sin.via)) return falla('ENTRADA_INVALIDA', 'Falta por dónde vuelve', 'no_recibida')
  if (!(await hayDevolucionCompra(db))) return falla('FALTA_LA_TABLA', 'Todavía no disponible.')

  return enTransaccion(db, async () => {
    const [v] = await q(db, `select v.id::text, v.empresa_id, v.marca, v.numero::int, v.tipo, v.estado, v.origen, v.prueba, v.ocurrida_en, v.subtotal::float, v.total::float, v.detalle,
        o.envio::float, o.envio_costo::float, o.envio_tipo, o.estado as estado_tn
      from venta v left join tn_orden o on v.origen = 'tn' and v.origen_ref = o.tienda || ':' || o.tn_id::text where v.id = $1 for update of v`, [e.venta_id])
    if (!v || (v.marca !== marca && !(marca === 'zattia' && v.marca === 'stunned'))) return falla('NO_ENCONTRADA', 'Esa venta no existe')
    const [ya] = await q(db, 'select id::text, venta_id::text from devolucion_compra where ref = $1', [ref])
    if (ya) return ya.venta_id === v.id ? { ok: true, ya_existia: true, devolucion: await unaDevolucion(db, ya.id) } : falla('CONFLICTO', 'Esa referencia es de otra venta', 'ref')
    if (v.estado !== 'confirmada') return falla('ANULADA', `La venta ${v.numero} está anulada`)
    if (v.origen !== 'tn' || v.tipo !== 'venta') return falla('NO_ES_DE_LA_TIENDA', `La venta ${v.numero} no es de Tienda Nube`)
    const [abierta] = await q(db, `select 1 from devolucion_compra where venta_id = $1 and estado <> all($2) limit 1`, [v.id, CERRADAS])
    if (abierta) return falla('YA_ABIERTA', `La venta ${v.numero} ya tiene una devolución abierta`)
    if (sin) {
      if (v.estado_tn !== 'despachado') return falla('NO_SALIO', 'El pedido no está enviado')
      if ((await hayCambioEnvio(db)) && (await q(db, `select 1 from cambio_envio where venta_id = $1 and estado = 'en_curso' limit 1`, [v.id])).length) return falla('CON_CAMBIO', `La venta ${v.numero} tiene un cambio o un redespacho en curso`)
    }

    const lineas = await q(db, `select l.id::text, l.product_id::text, l.size_id::text, l.sku, l.cantidad, l.precio::float, l.importe::float, l.costo_unitario::float,
        (select p.precio::float from producto_precio p where p.marca = $2 and p.product_id = l.product_id and p.lista = 'online' and p.vigente_desde <= $3
          order by p.vigente_desde desc, p.creada_en desc limit 1) as online,
        (select p.precio::float from producto_precio p where p.marca = $2 and p.product_id = l.product_id and p.lista = 'oferta' and p.vigente_desde <= $3
          order by p.vigente_desde desc, p.creada_en desc limit 1) as promocional
      from venta_linea l where l.venta_id = $1 and l.cantidad > 0`, [v.id, v.marca, v.ocurrida_en])
    const ya2 = await lineasEnDevolucion(db, pide.map((l) => l.linea_id.toLowerCase()))
    const pagados = pagadoDeLineas(lineas, { subtotal: v.subtotal, total: v.total, envio: Number(v.envio) || 0 })
    const filas = []
    for (const [i, p] of pide.entries()) {
      const k = lineas.findIndex((x) => x.id === p.linea_id.toLowerCase())
      if (k < 0) return falla('NO_ENCONTRADA', 'Ese producto no es de la venta', `lineas[${i}].linea_id`)
      const l = lineas[k], cantidad = Number(p.cantidad ?? l.cantidad)
      const usadas = (ya2.get(l.id) ?? 0) + filas.filter((x) => x.venta_linea_id === l.id).reduce((s, x) => s + x.cantidad, 0)
      if (usadas + cantidad > l.cantidad) return falla('YA_DEVUELTO', `${texto(p.nombre, 200)} ya está en otra devolución`, `lineas[${i}]`)
      const unidad = Number(l.precio) || Number(l.importe) / l.cantidad
      const lista = Number(l.online) > 0 ? Number(l.online) : unidad
      filas.push({ venta_linea_id: l.id, product_id: l.product_id, size_id: l.size_id, sku: l.sku, nombre: texto(p.nombre, 200), cantidad,
        pagado: r2(pagados[k] / l.cantidad), precio: r2(unidad), lista: r2(lista), costo: l.costo_unitario, sale: conPromocional({ lista: l.online, promocional: l.promocional }) })
    }
    const partido = conjuntoPartido(v, lineas, new Map(lineas.map((l) => [l.id, filas.filter((f) => f.venta_linea_id === l.id).reduce((s, f) => s + f.cantidad, 0)])))
    if (partido) return falla('CONJUNTO_PARTIDO', `${partido}: el conjunto se devuelve completo`, 'lineas')
    // El paquete vuelve entero. Sobre lo que le QUEDA a la venta: lo cambiado en la Caja ya ⛔ está ahí.
    if (sin) {
      const cambiado = await q(db, `select 1 from venta_linea l join venta c on c.id = l.venta_id where l.linea_origen_id = any($1::uuid[]) and c.estado = 'confirmada' limit 1`, [lineas.map((l) => l.id)])
      if (cambiado.length || lineas.some((l) => filas.filter((f) => f.venta_linea_id === l.id).reduce((s, f) => s + f.cantidad, 0) !== l.cantidad)) return falla('PAQUETE_PARTIDO', 'El paquete vuelve entero: van todos los productos', 'lineas')
    }
    // Lo cobrado en la venta, con su comisión real y lo que se quedó Tienda Nube (sql/061), para la ganancia (como la falla).
    const fuente = await fuentePagos(db)
    const [{ hay_plataforma }] = await q(db, `select exists (select 1 from information_schema.columns where table_schema = current_schema() and table_name = $1 and column_name = 'costo_plataforma') as hay_plataforma`, [fuente])
    const [c] = await q(db, `select coalesce(sum(monto), 0)::float as total, coalesce(sum(comision), 0)::float as comision, ${hay_plataforma ? 'coalesce(sum(costo_plataforma), 0)::float' : '0::float'} as plataforma,
        coalesce(sum(monto) filter (where comision is null and monto > 0 and medio in ('debito', 'credito', 'mp', 'pagonube')), 0)::float as sin_comision from ${fuente} where venta_id = $1`, [v.id])
    const cobro = { total: r2(c.total), comision: r2(c.comision), plataforma: r2(c.plataforma), sin_comision: r2(c.sin_comision) }
    const local = v.envio_tipo === 'pickup' && !(Number(v.envio) > 0)
    const calculado = opcionesDe({ marca: v.marca, lineas: filas, envio: Number(v.envio) || 0, envioCosto: Number(v.envio_costo) || 0, local, cobro })
    const t = sin ? totalSinRecibir({ total: v.total, cobrado: cobro.total, envio: v.envio }) : null
    if (t && !(t.total > 0)) return falla('SIN_COBRO', `La venta ${v.numero} no tiene plata para devolver`)
    const numeros = t ? { ...calculado, pagado: t.total, productos: t.productos, envio: t.envio, vuelve: true, por: 'No la recibió.', ofrece: [], opciones: [] } : calculado
    const id = randomUUID()
    const detalle = { recibida: texto(e.detalle?.recibida, 40), vence: texto(e.detalle?.vence, 40), envio: Number(v.envio) || 0, envio_costo: Number(v.envio_costo) || 0, local, cobro, ...(sin ? { no_recibida: true } : {}) }
    await q(db, `insert into devolucion_compra (id, empresa_id, marca, venta_id, nota, medio, numeros, detalle, ref, prueba, usuario)
      values ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9, $10, $11)`,
    [id, v.empresa_id, v.marca, v.id, texto(e.nota, 500), texto(e.medio, 100), JSON.stringify(numeros), JSON.stringify(detalle), ref, v.prueba, usuario])
    const seguimiento = sin ? texto(sin.seguimiento, 60)?.toUpperCase() ?? null : null
    if (sin) await q(db, `update devolucion_compra set estado = 'vuelve', respuesta = 'plata', vuelve = true, via = $2, seguimiento = $3, etiqueta_en = now() where id = $1`, [id, sin.via, seguimiento])
    for (const [i, f] of filas.entries()) {
      await q(db, `insert into devolucion_compra_linea (devolucion_id, n, venta_linea_id, product_id, size_id, sku, nombre, cantidad, pagado, lista, costo, sale)
        values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [id, i + 1, f.venta_linea_id, f.product_id, f.size_id, f.sku, f.nombre, f.cantidad, f.pagado, f.lista, f.costo, f.sale])
    }
    await evento(db, { id, prueba: v.prueba }, { que: 'solicitud', detalle: { nota: texto(e.nota, 500), ...(sin ? { no_recibida: true, via: sin.via, codigo: seguimiento } : {}) }, ref, usuario })
    return { ok: true, ya_existia: false, devolucion: await unaDevolucion(db, id) }
  })
}

/** Una transacción con la devolución tomada; la `ref` repetida devuelve lo que ya quedó. */
async function sobreDevolucion(db, e, fn) {
  const usuario = texto(e?.usuario, 100), ref = texto(e?.ref, 120)
  if (!usuario) return falla('ENTRADA_INVALIDA', 'Falta quién lo hace', 'usuario')
  if (!ref) return falla('ENTRADA_INVALIDA', 'Falta la referencia', 'ref')
  if (!UUID.test(String(e?.id ?? ''))) return falla('ENTRADA_INVALIDA', 'Falta la devolución', 'id')
  if (!(await hayDevolucionCompra(db))) return falla('FALTA_LA_TABLA', 'Todavía no disponible.')
  return enTransaccion(db, async () => {
    const [d0] = await q(db, `select id::text from devolucion_compra where id = $1 and (marca = $2 or ($2 = 'zattia' and marca = 'stunned')) for update`, [e.id, e.marca])
    if (!d0) return falla('NO_ENCONTRADA', 'Esa devolución no existe')
    const d = await unaDevolucion(db, d0.id)
    const [ya] = await q(db, 'select 1 from devolucion_compra_evento where devolucion_id = $1 and ref = $2', [d.id, ref])
    if (ya) return { ok: true, ya_existia: true, devolucion: d }
    const r = await fn(d, { usuario, ref })
    return r.ok ? { ok: true, ya_existia: false, devolucion: await unaDevolucion(db, d.id), ...(r.pasa ? { pasa: r.pasa } : {}) } : r
  })
}
const enCampo = (freno, campos) => Object.entries(campos).find(([, re]) => re.test(freno))?.[0]

/** Se le envió la propuesta: `{ id, marca, usuario, ref, cupon?, admin? }`. Sin `cupon`, el de la regla. */
export const propuestaDevolucion = (db, e) => sobreDevolucion(db, e, async (d, x) => {
  const freno = frenoPropuestaDev(d, { cupon: e.cupon ?? null }, { admin: e.admin === true })
  if (freno) return falla(d.estado !== 'solicitada' ? 'YA_OFRECIDA' : 'ENTRADA_INVALIDA', freno, enCampo(freno, { cupon: /cupón/ }))
  const cupon = e.cupon == null || e.cupon === '' ? d.numeros.cupon.monto : r2(e.cupon)
  await q(db, `update devolucion_compra set estado = 'propuesta', actualizado_en = now() where id = $1`, [d.id])
  await evento(db, d, { que: 'propuesta', detalle: { cupon }, ...x })
  return { ok: true }
})

/**
 * Lo que eligió la clienta: `{ id, marca, usuario, ref, respuesta: 'cupon' | 'plata', monto?, vuelve?, admin? }`.
 * `io.crearCupon({ falla_id, marca, monto })`: el CUPÓN lo crea Resorty con la MISMA puerta de la falla (`falla-cupon.mjs`); la llave de la
 * idempotencia es el id de la devolución. Si ⛔ lo crea, ⛔ se anota nada y se reintenta (el reintento trae el mismo código).
 * Plata: si el sistema ⛔ pudo calcular si vuelve (sin costo), lo dice Administración (`vuelve`).
 */
export const responderDevolucion = (db, e, io = {}) => sobreDevolucion(db, e, async (d, x) => {
  const admin = e.admin === true
  const freno = frenoRespuestaDev(d, { respuesta: e.respuesta, monto: e.monto, vuelve: e.vuelve ?? null }, { admin })
  if (freno) return falla(d.estado === 'propuesta' ? 'ENTRADA_INVALIDA' : 'FUERA_DE_ORDEN', freno, enCampo(freno, { monto: /monto|cupón llega/, vuelve: /vuelve/ }))
  if (e.respuesta === 'cupon') {
    if (typeof io.crearCupon !== 'function') return falla('SIN_RESORTY', 'No se pudo crear el cupón. Probá de nuevo.')
    const monto = r2(e.monto)
    let c
    try { c = await io.crearCupon({ falla_id: d.id, marca: d.marca, monto }) } catch (err) { c = { ok: false, mensaje: String(err?.message ?? err) } }
    if (!c?.ok || !c.codigo) return falla('SIN_RESORTY', c?.repetido_otro ? 'Ya hay un cupón de otro monto para esta devolución.' : 'No se pudo crear el cupón. Probá de nuevo.', c?.repetido_otro ? 'monto' : undefined)
    const cupon = { codigo: texto(c.codigo, 60), monto, vence: c.vence ?? null }
    await q(db, `update devolucion_compra set respuesta = 'cupon', estado = 'cupon', cupon = $2::jsonb, actualizado_en = now() where id = $1`, [d.id, JSON.stringify(cupon)])
    await evento(db, d, { que: 'respuesta', detalle: { respuesta: 'cupon', ...cupon, por: 'resorty' }, ...x })
    return { ok: true }
  }
  const vuelve = typeof d.numeros?.vuelve === 'boolean' ? d.numeros.vuelve : e.vuelve === true
  await q(db, `update devolucion_compra set respuesta = 'plata', vuelve = $2, estado = $3, actualizado_en = now() where id = $1`, [d.id, vuelve, vuelve ? 'etiqueta' : 'pendiente'])
  await evento(db, d, { que: 'respuesta', detalle: { respuesta: 'plata', vuelve, ...(d.numeros?.vuelve == null ? { decide: 'administracion' } : {}) }, ...x })
  return { ok: true, pasa: vuelve ? 'etiqueta' : 'pendiente' }
})

/** La etiqueta: `{ id, marca, usuario, ref, via: 'correo' | 'andreani' | 'local', codigo?, costo? }`. Queda «A recibir». */
export const etiquetaDevolucion = (db, e) => sobreDevolucion(db, e, async (d, x) => {
  const freno = frenoEtiquetaDev(d, { via: e.via, codigo: e.codigo, costo: e.costo })
  if (freno) return falla('ENTRADA_INVALIDA', freno, enCampo(freno, { via: /dónde vuelve/, codigo: /código/, costo: /costo/ }))
  const conEtiqueta = e.via !== 'local'
  const codigo = conEtiqueta ? String(e.codigo).trim().toUpperCase().slice(0, 60) : null, costo = conEtiqueta ? r2(e.costo) : null
  await q(db, `update devolucion_compra set via = $2, seguimiento = $3, etiqueta_costo = $4, etiqueta_en = now(), estado = 'vuelve', actualizado_en = now() where id = $1`,
    [d.id, e.via, codigo, costo])
  await evento(db, d, { que: 'etiqueta', detalle: { via: e.via, codigo, costo }, ...x })
  return { ok: true }
})

/** Lo que entra (o se da por perdido) de una devolución, una fila por variante, con el costo con que se VENDIÓ. */
function renglonesDe(d, signo, solo = null) {
  const porVariante = new Map(), costos = new Map()
  const lineas = solo ? d.lineas.map((l) => ({ ...l, cantidad: unidades(solo.filter((x) => Number(x.n) === Number(l.n))) })).filter((l) => l.cantidad > 0) : d.lineas
  for (const l of lineas) {
    const k = `${l.product_id}:${l.size_id}`, p = porVariante.get(k)
    if (p) p.cantidad += signo * l.cantidad
    else porVariante.set(k, { product_id: Number(l.product_id), size_id: Number(l.size_id), sku: l.sku, cantidad: signo * l.cantidad })
    if (l.costo != null) costos.set(Number(l.product_id), { costo: l.costo, fuente: 'costo' })
  }
  return { renglones: [...porVariante.values()], costos }
}

/** Usado o con falla y con plata devuelta: un «Fallado» al costo de la venta, sin movimiento (⛔ se vende). */
async function aFallado(db, d, deposito, { usuario, porque, recepciones = d.recepciones }) {
  // Recibida por renglones (sql/133): sólo lo que ⛔ llegó para vender.
  const { renglones, costos } = renglonesDe(d, -1, recepciones?.length ? recepciones.filter((r) => r.estado !== 'vender') : null)
  const r = await guardarAjuste(db, { linea: d.marca, deposito, motivo: 'fallado', fuente: 'vuelta', sin_movimiento: true, usuario,
    detalle: `Venta ${d.venta_numero}: devolución, ${porque}`, ref: `${GRUPO_DEVOLUCION}${d.id}`, renglones }, { instantaneo: true, costos })
  return r.ok ? { ok: true, ajuste: Number(r.ajuste.numero) } : r
}

/**
 * Recibir: `{ id, marca, usuario, ref, donde: 'local' | 'deposito', como: 'bien' | 'usado' | 'falla', decision?, monto?, nota? }`.
 * Bien ⇒ entra al stock de donde llegó, para vender, y queda «Pendiente de devolución de dinero». Usado o dañado ⇒ lo decide quien recibe
 * (reenviar sin devolver · una parte · todo); con plata, a «Fallado». Con falla ⇒ Administración (`revisarDevolucion`).
 */
export const recibirDevolucion = (db, e) => sobreDevolucion(db, e, async (d, x) => {
  if (e.renglones || (d.recepciones.length && !d.recibido)) return recibirEscaneada(db, d, x, e)
  const freno = frenoRecibirDev(d, e)
  if (freno) return falla(d.recibido ? 'YA_RECIBIDA' : d.estado !== 'vuelve' ? 'FUERA_DE_ORDEN' : 'ENTRADA_INVALIDA', freno, enCampo(freno, { donde: /dónde llegó/, como: /cómo llegó/, decision: /qué se hace/, monto: /monto/, nota: /qué tiene/ }))
  const deposito = depositoDe(d.marca, e.donde), en = new Date().toISOString()
  const decision = e.como === 'usado' ? e.decision : null, monto = decision === 'parte' ? r2(e.monto) : null
  let ajuste = null, movimientos = 0
  if (e.como === 'bien' && !d.prueba) {
    const grupo = GRUPO_DEVOLUCION + d.id
    const [lv] = await q(db, `select coalesce(jsonb_object_agg(id::text, barcode), '{}'::jsonb) as b from venta_linea where id = any($1::uuid[])`, [d.lineas.map((l) => l.linea_id)])
    const filas = d.lineas.map((l, i) => ({ linea: d.marca, product_id: Number(l.product_id), size_id: Number(l.size_id), sku: l.sku, barcode: lv.b?.[l.linea_id] ?? null, deposito, cantidad: l.cantidad,
      tipo: 'cambio_entra', origen: 'motor', clave: `${grupo}:${i + 1}`, origen_ref: `${grupo}:${i + 1}`, ocurrido_en: en, hora_exacta: true, grupo, detalle: { venta_numero: d.venta_numero, devolucion: true } }))
    movimientos = (await insertarMovimientos(db, filas)).length
  } else if (decision === 'parte' || decision === 'todo') {
    const r = await aFallado(db, d, deposito, { usuario: x.usuario, porque: 'llegó usado o dañado' })
    if (!r.ok) return r
    ajuste = r.ajuste
  }
  const recibido = { donde: e.donde, deposito, como: e.como, decision, monto, nota: texto(e.nota, 500), en, por: x.usuario, ...(ajuste ? { ajuste } : {}) }
  const estado = e.como === 'falla' ? 'revisar' : decision === 'reenviar' ? 'reenviar' : 'pendiente'
  await q(db, `update devolucion_compra set recibido = $2::jsonb, estado = $3, actualizado_en = now() where id = $1`, [d.id, JSON.stringify(recibido), estado])
  await evento(db, d, { que: 'recibida', detalle: { donde: e.donde, como: e.como, decision, monto, nota: recibido.nota, ...(ajuste ? { ajuste } : {}), ...(movimientos ? { movimientos } : {}) }, ...x })
  return { ok: true, pasa: estado }
})

/**
 * Lo escaneado, producto por producto (sql/133; Bruno 23-dic): `{ …, donde, renglones: [{ n, cantidad?, estado: 'vender' | 'usado' | 'falla' }],
 * decision?, monto?, nota? }`. Lo que está para vender entra al stock en el momento; lo que ⛔ se escaneó sigue «A recibir». Con todo recibido
 * manda el peor: alguno con falla ⇒ Administración · alguno usado o dañado ⇒ lo que decidió quien recibió · si no, pendiente de la plata.
 */
async function recibirEscaneada(db, d, x, e) {
  if (!(await hayRecepcion(db))) return falla('FALTA_LA_TABLA', 'Todavía no disponible.')
  if (d.estado !== 'vuelve') return falla('FUERA_DE_ORDEN', 'Todavía no se espera el producto.')
  if (!DONDES.includes(e.donde)) return falla('ENTRADA_INVALIDA', 'Falta dónde llegó.', 'donde')
  const antes = d.recepciones, COMO = { bien: 'vender', usado: 'usado', falla: 'falla' }
  const pide = e.renglones ?? faltaRecibir(d.lineas, antes).filter((p) => p.quedan).map((p) => ({ n: p.n, cantidad: p.quedan, estado: COMO[e.como] }))
  const r = leerRenglones(pide, d.lineas, antes, { usado: true })
  if (!r.ok) return falla('ENTRADA_INVALIDA', r.mensaje, r.campo)
  const todas = [...antes, ...r.nuevas], peor = peorEstado(todas), nota = texto(e.nota, 500)
  if (r.nuevas.some((n) => n.estado !== 'vender') && !nota) return falla('ENTRADA_INVALIDA', 'Falta qué tiene.', 'nota')
  // Con algo con falla decide Administración: a quien recibe ⛔ se le pide.
  let detalle = null
  if (peor === 'usado' && r.nuevas.some((n) => n.estado === 'usado')) {
    if (!DECISIONES.includes(e.decision)) return falla('ENTRADA_INVALIDA', 'Falta qué se hace.', 'decision')
    if (e.decision === 'parte' && !(Number(e.monto) > 0 && Number(e.monto) < Number(d.numeros?.pagado))) return falla('ENTRADA_INVALIDA', 'El monto tiene que ser menos de lo que pagó.', 'monto')
    detalle = { decision: e.decision, monto: e.decision === 'parte' ? r2(e.monto) : null }
  }
  const deposito = depositoDe(d.marca, e.donde), en = new Date().toISOString(), vez = vezDe(antes)
  const bien = r.nuevas.filter((n) => n.estado === 'vender')
  let movimientos = 0
  if (bien.length && !d.prueba) {
    const [lv] = await q(db, `select coalesce(jsonb_object_agg(id::text, barcode), '{}'::jsonb) as b from venta_linea where id = any($1::uuid[])`, [d.lineas.map((l) => l.linea_id)])
    const renglones = bien.map((n) => { const l = d.lineas.find((y) => Number(y.n) === n.n); return { ...l, barcode: lv.b?.[l.linea_id] ?? null, cantidad: n.cantidad } })
    movimientos = (await entraRecibido(db, { linea: d.marca, grupo: GRUPO_DEVOLUCION + d.id, vez, deposito, renglones, en, detalle: { venta_numero: d.venta_numero, devolucion: true } })).length
  }
  await guardarRecepcion(db, { origen: 'devolucion', caso_id: d.id, vez, deposito, nuevas: r.nuevas, detalle: detalle || nota ? { ...detalle, nota } : null, usuario: x.usuario, prueba: d.prueba })
  const quedan = unidades(d.lineas) - unidades(todas)
  const productos = r.nuevas.map((n) => ({ nombre: d.lineas.find((l) => Number(l.n) === n.n)?.nombre, cantidad: n.cantidad, estado: n.estado }))
  const como = (k) => ({ vender: 'bien', usado: 'usado', falla: 'falla' }[k])
  let estado = 'vuelve', ajuste = null
  if (r.completa) {
    const anterior = [...antes].reverse().find((y) => y.detalle?.decision)?.detalle
    const { decision = null, monto = null } = peor === 'usado' ? detalle ?? anterior ?? {} : {}
    if (decision === 'parte' || decision === 'todo') {
      const a = await aFallado(db, d, deposito, { usuario: x.usuario, porque: 'llegó usado o dañado', recepciones: todas })
      if (!a.ok) return a
      ajuste = a.ajuste
    }
    // Lo pagado por lo que llegó bien, si otro ⛔: si ése se reenvía, esto igual se devuelve.
    const pagadoBien = peor === 'vender' ? 0 : r2(todas.filter((y) => y.estado === 'vender').reduce((s, y) => s + Number(d.lineas.find((l) => Number(l.n) === Number(y.n))?.pagado || 0) * Number(y.cantidad), 0))
    const notas = [...new Set([...antes.map((y) => y.detalle?.nota), nota].filter(Boolean))].join(' · ') || null
    const recibido = { donde: e.donde, deposito, como: como(peor), decision, monto, nota: notas, en, por: x.usuario, ...(pagadoBien ? { bien: pagadoBien } : {}), ...(ajuste ? { ajuste } : {}) }
    estado = peor === 'falla' ? 'revisar' : decision === 'reenviar' ? 'reenviar' : 'pendiente'
    await q(db, `update devolucion_compra set recibido = $2::jsonb, estado = $3, actualizado_en = now() where id = $1`, [d.id, JSON.stringify(recibido), estado])
  } else await q(db, 'update devolucion_compra set actualizado_en = now() where id = $1', [d.id])
  await evento(db, d, { que: 'recibida', detalle: { donde: e.donde, como: como(peorEstado(r.nuevas)), productos, decision: detalle?.decision ?? null, monto: detalle?.monto ?? null, nota, ...(quedan ? { quedan } : {}), ...(ajuste ? { ajuste } : {}), ...(movimientos ? { movimientos } : {}) }, ...x })
  return { ok: true, pasa: estado }
}

/** Con falla, Administración: `{ id, marca, usuario, ref, decision: 'reenviar' | 'parte' | 'todo', monto? }`. Con plata, a «Fallado». */
export const revisarDevolucion = (db, e) => sobreDevolucion(db, e, async (d, x) => {
  const freno = frenoRevisarDev(d, e)
  if (freno) return falla(d.estado !== 'revisar' ? 'FUERA_DE_ORDEN' : 'ENTRADA_INVALIDA', freno, enCampo(freno, { decision: /qué se hace/, monto: /monto/ }))
  const monto = e.decision === 'parte' ? r2(e.monto) : null
  let ajuste = null
  if (e.decision !== 'reenviar') {
    const r = await aFallado(db, d, d.recibido.deposito ?? depositoDe(d.marca, d.recibido.donde), { usuario: x.usuario, porque: 'llegó con falla' })
    if (!r.ok) return r
    ajuste = r.ajuste
  }
  const recibido = { ...d.recibido, decision: e.decision, monto, ...(ajuste ? { ajuste } : {}) }
  const estado = e.decision === 'reenviar' ? 'reenviar' : 'pendiente'
  await q(db, `update devolucion_compra set recibido = $2::jsonb, estado = $3, actualizado_en = now() where id = $1`, [d.id, JSON.stringify(recibido), estado])
  await evento(db, d, { que: 'revisada', detalle: { decision: e.decision, monto, ...(ajuste ? { ajuste } : {}) }, ...x })
  return { ok: true, pasa: estado }
})

/**
 * «Reenviar sin devolver»: el producto salió para la clienta (`via` correo | andreani, con código y costo) o lo retira en el local. ⛔ Toca stock
 * (nunca entró) ni plata. `{ id, marca, usuario, ref, via, codigo?, costo? }`.
 */
export const reenviarDevolucion = (db, e) => sobreDevolucion(db, e, async (d, x) => {
  const freno = frenoReenviarDev(d, { via: e.via, codigo: e.codigo, costo: e.costo })
  if (freno) return falla(d.estado === 'reenviar' ? 'ENTRADA_INVALIDA' : 'FUERA_DE_ORDEN', freno, enCampo(freno, { via: /cómo se le envía/, codigo: /código/, costo: /costo/ }))
  const conEnvio = e.via !== 'local'
  const reenvio = { via: e.via, codigo: conEnvio ? String(e.codigo).trim().toUpperCase().slice(0, 60) : null, costo: conEnvio ? r2(e.costo) : null }
  // Otro producto de la misma devolución llegó bien (sql/133): falta devolver lo de ése.
  const estado = Number(d.recibido?.bien) > 0 ? 'pendiente' : 'reenviada'
  await q(db, `update devolucion_compra set recibido = $2::jsonb, estado = $3, actualizado_en = now() where id = $1`,
    [d.id, JSON.stringify({ ...d.recibido, reenvio: { ...reenvio, en: new Date().toISOString(), por: x.usuario } }), estado])
  await evento(db, d, { que: 'reenviada', detalle: reenvio, ...x })
  return { ok: true, pasa: estado }
})

/** Administración ya devolvió la plata: `{ id, marca, usuario, ref, tipo: 'completa' | 'parcial', monto, forma, nota? }`. ⛔ Mueve plata. */
export const devueltaDevolucion = (db, e) => sobreDevolucion(db, e, async (d, x) => {
  const freno = frenoDevueltaDev(d, e)
  if (freno) return falla(d.estado === 'devuelta' ? 'YA_DEVUELTA' : d.estado !== 'pendiente' ? 'FUERA_DE_ORDEN' : 'ENTRADA_INVALIDA', freno, enCampo(freno, { monto: /monto|más de lo que/, forma: /forma/, tipo: /completa o parcial/ }))
  const devuelto = { tipo: e.tipo, monto: r2(e.monto), forma: e.forma, en: new Date().toISOString() }
  await q(db, `update devolucion_compra set devuelto = $2::jsonb, estado = 'devuelta', actualizado_en = now() where id = $1`, [d.id, JSON.stringify(devuelto)])
  await evento(db, d, { que: 'devuelta', detalle: { tipo: e.tipo, monto: devuelto.monto, forma: e.forma, nota: texto(e.nota, 500) }, ...x })
  return { ok: true }
})

/** Se cancela hasta que se recibe: `{ id, marca, usuario, ref, nota?, sola? }`. `sola`: la canceló el reloj de los 20 días. */
export const cancelarDevolucion = (db, e) => sobreDevolucion(db, e, async (d, x) => {
  if (!cancelaDevolucion(d)) return falla('CERRADA', d.recibido ? 'Ya se recibió: no se cancela.' : d.estado === 'pendiente' ? 'Falta devolver la plata: no se cancela.' : 'La devolución ya está cerrada.')
  await q(db, `update devolucion_compra set estado = 'cancelada', actualizado_en = now() where id = $1`, [d.id])
  await evento(db, d, { que: 'cancelada', detalle: { nota: texto(e.nota, 500), ...(e.sola ? { sola: true, dias: DIAS_CANCELA } : {}) }, ...x })
  return { ok: true, pasa: 'cancelada' }
})

/**
 * Las que esperan el producto hace más de 20 días desde la etiqueta, canceladas (Bruno 21-dic: «sin producto ⛔ hay devolución»). Una por una,
 * cada una en su transacción; la `ref` es fija por devolución ⇒ correrlo dos veces ⛔ duplica. Devuelve las que canceló.
 */
export async function cancelarVencidas(db, marcas, { ahora = Date.now() } = {}) {
  if (!(await hayDevolucionCompra(db))) return []
  const filas = await q(db, `select id::text, marca, estado, etiqueta_en, recibido, coalesce((detalle->>'no_recibida')::boolean, false) as no_recibida from devolucion_compra where marca = any($1) and estado = 'vuelve' and recibido is null`, [marcas])
  const hechas = []
  for (const d of filas.filter((x) => vencidaDev(x, ahora))) {
    const r = await cancelarDevolucion(db, { id: d.id, marca: d.marca, usuario: 'Areben Gestión', ref: `vencida:${d.id}`, sola: true,
      nota: `Pasaron ${DIAS_CANCELA} días desde la etiqueta y el producto no llegó.` })
    if (r.ok && !r.ya_existia) hechas.push(r.devolucion)
  }
  return hechas
}
