/**
 * LA FALLA DE UNA CLIENTA, CON ENVÍO (sql/122; Bruno 18/19/20-dic-2026, Tablero 2557 parte 6). Las reglas: `falla-envio.core.mjs`.
 *
 *   registrarFalla   el Local la carga: la venta, los productos con falla, la FOTO si ya la tiene y una nota. Queda «Por revisar».
 *   fotoDeFalla      la foto que llega después (Bruno 20-dic: «si se registra la falla, iniciamos ese reclamo de falla y se pide la imagen»).
 *   revisarFalla     Administración la acepta (y dice si se puede usar) o la rechaza con motivo. Al aceptar se guarda la OFERTA con sus números.
 *   ofrecerFalla     se le envió la propuesta (el mensaje lo copia y lo manda quien atiende).
 *   responderFalla   se anota qué eligió la clienta. «No contesta» la deja en pausa (se retoma); lo demás la resuelve.
 *   cancelarFalla    se cargó de más.
 *   devolverFalla    Administración completa la devolución de la plata (sql/125; se devuelve por afuera, acá queda asentado).
 *
 * ⛔ Mueve stock ni plata: «Enviar otro» y «Cambiar en el local» salen de su CAMBIO (`falla-salida.mjs`, parte 6c); el cupón de Resorty y la
 * devolución de la plata llegan después. El plazo de 6 meses lo
 * controla el monitor (la fecha de entrega sale de Tienda Nube en vivo) y queda en `detalle`.
 */
import { randomUUID } from 'node:crypto'
import { enTransaccion } from './cambio-envio.mjs'
import { fuentePagos } from './pagos-fuente.mjs'
import { entregaDe, frenoDevolucion, frenoPropuesta, frenoRespuesta, frenoRevisar, ofertaDe, pideVuelve, REGLA_FALLA } from './falla-envio.core.mjs'

const q = async (db, sql, p = []) => (await db.query(sql, p)).rows
const falla = (codigo, mensaje, campo) => ({ ok: false, error: campo ? { codigo, mensaje, campo } : { codigo, mensaje } })
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const texto = (v, max = 500) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)
const r2 = (n) => Math.round(Number(n) * 100) / 100
const FOTO = /^https:\/\/[^\s]+$/i
const MAX_FOTOS = 6, MAX_LINEAS = 20

/** ¿Está la 122? El motor se publica antes que la migración: sin ella, «Todavía no disponible.». */
export const hayFallaEnvio = async (db) => (await q(db, `select to_regclass('falla_envio') is not null as hay`))[0].hay

const SQL_FALLAS = `select f.id::text, f.marca, f.venta_id::text, f.estado, f.entrega, f.uso, f.fotos, f.nota, f.motivo_rechazo, f.respuesta, f.numeros, f.detalle,
    f.ref, f.prueba, f.usuario, f.creado_en, f.revisado_por, f.revisado_en, f.ofrecida_en, f.actualizado_en, v.numero::int as venta_numero
  from falla_envio f join venta v on v.id = f.venta_id`

async function completas(db, filas) {
  if (!filas.length) return []
  const ids = filas.map((f) => f.id)
  // `lista`: el precio de la línea de la venta, antes del descuento del pedido (Bruno 21-dic: el cupón sale de la lista).
  const lineas = await q(db, `select l.falla_id::text, l.n, l.venta_linea_id::text as linea_id, l.product_id::text, l.size_id::text, l.sku, l.nombre, l.cantidad, l.pagado::float, l.costo::float,
      vl.importe::float / nullif(vl.cantidad, 0) as lista
    from falla_envio_linea l left join venta_linea vl on vl.id = l.venta_linea_id where l.falla_id = any($1::uuid[]) order by l.n`, [ids])
  const eventos = await q(db, `select falla_id::text, que, detalle, usuario, en from falla_envio_evento where falla_id = any($1::uuid[]) order by en, id`, [ids])
  return filas.map((f) => ({ ...f, lineas: lineas.filter((l) => l.falla_id === f.id), eventos: eventos.filter((e) => e.falla_id === f.id) }))
}
export const unaFalla = async (db, id) => (await completas(db, await q(db, `${SQL_FALLAS} where f.id = $1`, [id])))[0] ?? null
/** Las fallas de una venta, la más nueva primero. Sin la 122, ninguna. */
export async function fallasDeVenta(db, ventaId) {
  if (!(await hayFallaEnvio(db))) return []
  return completas(db, await q(db, `${SQL_FALLAS} where f.venta_id = $1 order by f.creado_en desc`, [ventaId]))
}
/** Las abiertas de una tienda (a revisar o aceptadas), para la tarea de Administración. */
export async function fallasAbiertas(db, marcas) {
  if (!(await hayFallaEnvio(db))) return []
  return completas(db, await q(db, `${SQL_FALLAS} where f.marca = any($1) and f.estado in ('revisar', 'aceptada') and not f.prueba order by f.creado_en`, [marcas]))
}

/**
 * Las que esperan la devolución de la plata (Bruno 21-dic: «si faltan devolucion tienen que aparecer ahi»): resueltas con plata y sin el
 * evento `devuelta`. Para el panel de Posventa.
 */
export async function fallasPorDevolver(db, marcas) {
  if (!(await hayFallaEnvio(db))) return []
  return completas(db, await q(db, `${SQL_FALLAS} where f.marca = any($1) and f.estado = 'resuelta' and f.respuesta in ('dinero', 'todo') and not f.prueba
    and not exists (select 1 from falla_envio_evento e where e.falla_id = f.id and e.que = 'devuelta') order by f.creado_en`, [marcas]))
}
/**
 * Las cerradas de los últimos `dias` (Bruno 21-dic: «si estan cerradas tambien esta bueno el historial, que va a servir para el futuro
 * panel de estadisticas»): resueltas (sin plata pendiente), rechazadas y canceladas, la más nueva primero.
 */
export async function fallasCerradas(db, marcas, { dias = 120, limite = 300 } = {}) {
  if (!(await hayFallaEnvio(db))) return []
  return completas(db, await q(db, `${SQL_FALLAS} where f.marca = any($1) and f.estado in ('resuelta', 'rechazada', 'cancelada') and not f.prueba
    and f.actualizado_en >= now() - make_interval(days => $2::int)
    and not (f.estado = 'resuelta' and f.respuesta in ('dinero', 'todo') and not exists (select 1 from falla_envio_evento e where e.falla_id = f.id and e.que = 'devuelta'))
    order by f.actualizado_en desc limit $3`, [marcas, dias, limite]))
}

async function evento(db, f, { que, detalle = null, ref, usuario }) {
  await q(db, `insert into falla_envio_evento (falla_id, que, detalle, ref, usuario, prueba) values ($1, $2, $3::jsonb, $4, $5, $6)`,
    [f.id, que, detalle ? JSON.stringify(detalle) : null, ref, usuario, f.prueba])
}

/** Las líneas que ya están en una falla abierta. */
async function lineasEnFalla(db, ids) {
  const r = await q(db, `select l.venta_linea_id::text as id, coalesce(sum(l.cantidad), 0)::int as n from falla_envio_linea l join falla_envio f on f.id = l.falla_id
    where l.venta_linea_id = any($1::uuid[]) and f.estado in ('revisar', 'aceptada') group by 1`, [ids])
  return new Map(r.map((x) => [x.id, x.n]))
}

/**
 * La carga el Local. `e`: `{ ref, marca, venta_id, usuario, fotos?: [url], nota?, envio_nombre?, detalle?: { entregada, vence }, lineas: [{ linea_id, cantidad, nombre }] }`.
 * La entrega (local · Santa Fe · otra provincia) sale del pedido de Tienda Nube; `envio_nombre` (el de Tienda Nube, en vivo) separa el local de la sucursal. Lo pagado, con el descuento de la compra repartido.
 */
export async function registrarFalla(db, e) {
  const ref = texto(e?.ref, 120), usuario = texto(e?.usuario, 100), marca = texto(e?.marca, 20)
  if (!ref) return falla('ENTRADA_INVALIDA', 'Falta la referencia', 'ref')
  if (!usuario) return falla('ENTRADA_INVALIDA', 'Falta quién lo carga', 'usuario')
  if (!REGLA_FALLA[marca]) return falla('ENTRADA_INVALIDA', 'Falta la marca', 'marca')
  if (!UUID.test(String(e?.venta_id ?? ''))) return falla('ENTRADA_INVALIDA', 'Falta la venta', 'venta_id')
  const fotos = (Array.isArray(e?.fotos) ? e.fotos : []).filter((x) => typeof x === 'string' && FOTO.test(x)).slice(0, MAX_FOTOS)
  const pide = Array.isArray(e?.lineas) ? e.lineas : []
  if (!pide.length || pide.length > MAX_LINEAS || !pide.every((l) => UUID.test(String(l?.linea_id ?? '')) && Number.isSafeInteger(Number(l.cantidad)) && Number(l.cantidad) > 0 && texto(l.nombre, 200)))
    return falla('ENTRADA_INVALIDA', 'Falta el producto con falla', 'lineas')
  if (!(await hayFallaEnvio(db))) return falla('FALTA_LA_TABLA', 'Todavía no disponible.')

  return enTransaccion(db, async () => {
    const [v] = await q(db, `select v.id::text, v.empresa_id, v.marca, v.numero::int, v.tipo, v.estado, v.origen, v.prueba, v.subtotal::float, v.total::float,
        o.envio_tipo, o.envio::float, o.envio_costo::float, o.envio_provincia
      from venta v left join tn_orden o on v.origen = 'tn' and v.origen_ref = o.tienda || ':' || o.tn_id::text where v.id = $1 for update of v`, [e.venta_id])
    if (!v || (v.marca !== marca && !(marca === 'zattia' && v.marca === 'stunned'))) return falla('NO_ENCONTRADA', 'Esa venta no existe')
    const [ya] = await q(db, 'select id::text, venta_id::text from falla_envio where ref = $1', [ref])
    if (ya) return ya.venta_id === v.id ? { ok: true, ya_existia: true, falla: await unaFalla(db, ya.id) } : falla('CONFLICTO', 'Esa referencia es de otra venta', 'ref')
    if (v.estado !== 'confirmada') return falla('ANULADA', `La venta ${v.numero} está anulada`)
    if (v.origen !== 'tn' || v.tipo !== 'venta') return falla('NO_ES_DE_LA_TIENDA', `La venta ${v.numero} no es de Tienda Nube`)

    const lineas = await q(db, `select id::text, product_id::text, size_id::text, sku, cantidad, importe::float, costo_unitario::float from venta_linea where venta_id = $1 and cantidad > 0`, [v.id])
    const abiertas = await lineasEnFalla(db, pide.map((l) => l.linea_id.toLowerCase()))
    // Lo pagado por unidad: el importe de la línea con el descuento del pedido repartido. 🔴 El total trae el ENVÍO adentro: sin restarlo, en un
    // pedido con envío pago la cuenta daba más de 1 y quedaba el precio de lista (📏 21-dic, BDI #34481: pagó $ 12.997, se guardó $ 16.990).
    const factor = v.subtotal > 0 ? Math.max(0, Math.min(1, (v.total - (Number(v.envio) || 0)) / v.subtotal)) : 1
    const filas = []
    for (const [i, p] of pide.entries()) {
      const l = lineas.find((x) => x.id === p.linea_id.toLowerCase())
      if (!l) return falla('NO_ENCONTRADA', 'Ese producto no es de la venta', `lineas[${i}].linea_id`)
      const usadas = (abiertas.get(l.id) ?? 0) + filas.filter((x) => x.venta_linea_id === l.id).reduce((s, x) => s + x.cantidad, 0)
      if (usadas + Number(p.cantidad) > l.cantidad) return falla('YA_EN_FALLA', `${texto(p.nombre, 200)} ya tiene una falla abierta`, `lineas[${i}]`)
      filas.push({ venta_linea_id: l.id, product_id: l.product_id, size_id: l.size_id, sku: l.sku, nombre: texto(p.nombre, 200), cantidad: Number(p.cantidad),
        pagado: r2((l.importe / l.cantidad) * factor), costo: l.costo_unitario })
    }
    // Lo cobrado en la venta, con su comisión real y lo que se quedó Tienda Nube (sql/061), para la ganancia (Bruno 20-dic).
    const fuente = await fuentePagos(db)
    const [{ hay_plataforma }] = await q(db, `select exists (select 1 from information_schema.columns where table_schema = current_schema() and table_name = $1 and column_name = 'costo_plataforma') as hay_plataforma`, [fuente])
    const [c] = await q(db, `select coalesce(sum(monto), 0)::float as total, coalesce(sum(comision), 0)::float as comision, ${hay_plataforma ? 'coalesce(sum(costo_plataforma), 0)::float' : '0::float'} as plataforma,
        coalesce(sum(monto) filter (where comision is null and monto > 0 and medio in ('debito', 'credito', 'mp', 'pagonube')), 0)::float as sin_comision from ${fuente} where venta_id = $1`, [v.id])
    const entrega = entregaDe({ envio_tipo: v.envio_tipo, envio: v.envio, envio_costo: v.envio_costo, envio_nombre: texto(e.envio_nombre, 200), provincia: v.envio_provincia })
    const id = randomUUID()
    const detalle = { entregada: texto(e.detalle?.entregada, 40), vence: texto(e.detalle?.vence, 40), envio: v.envio ?? 0, envio_costo: v.envio_costo ?? 0, provincia: v.envio_provincia ?? null,
      cobro: { total: r2(c.total), comision: r2(c.comision), plataforma: r2(c.plataforma), sin_comision: r2(c.sin_comision) } }
    await q(db, `insert into falla_envio (id, empresa_id, marca, venta_id, entrega, fotos, nota, detalle, ref, prueba, usuario)
      values ($1, $2, $3, $4, $5, $6::jsonb, $7, $8::jsonb, $9, $10, $11)`,
    [id, v.empresa_id, v.marca, v.id, entrega, JSON.stringify(fotos), texto(e.nota, 1000), JSON.stringify(detalle), ref, v.prueba, usuario])
    for (const [i, f] of filas.entries()) {
      await q(db, `insert into falla_envio_linea (falla_id, n, venta_linea_id, product_id, size_id, sku, nombre, cantidad, pagado, costo) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [id, i + 1, f.venta_linea_id, f.product_id, f.size_id, f.sku, f.nombre, f.cantidad, f.pagado, f.costo])
    }
    await evento(db, { id, prueba: v.prueba }, { que: 'registrada', detalle: { fotos: fotos.length }, ref, usuario })
    return { ok: true, ya_existia: false, falla: await unaFalla(db, id) }
  })
}

/** Una transacción con la falla bloqueada; la `ref` repetida devuelve lo que ya quedó. */
async function sobreFalla(db, e, fn) {
  const usuario = texto(e?.usuario, 100), ref = texto(e?.ref, 120)
  if (!usuario) return falla('ENTRADA_INVALIDA', 'Falta quién lo hace', 'usuario')
  if (!ref) return falla('ENTRADA_INVALIDA', 'Falta la referencia', 'ref')
  if (!UUID.test(String(e?.id ?? ''))) return falla('ENTRADA_INVALIDA', 'Falta la falla', 'id')
  if (!(await hayFallaEnvio(db))) return falla('FALTA_LA_TABLA', 'Todavía no disponible.')
  return enTransaccion(db, async () => {
    const [f0] = await q(db, `select id::text from falla_envio where id = $1 and (marca = $2 or ($2 = 'zattia' and marca = 'stunned')) for update`, [e.id, e.marca])
    if (!f0) return falla('NO_ENCONTRADA', 'Esa falla no existe')
    const f = await unaFalla(db, f0.id)
    const [ya] = await q(db, 'select 1 from falla_envio_evento where falla_id = $1 and ref = $2', [f.id, ref])
    if (ya) return { ok: true, ya_existia: true, falla: f }
    const r = await fn(f, { usuario, ref })
    return r.ok ? { ok: true, ya_existia: false, falla: await unaFalla(db, f.id) } : r
  })
}

/**
 * Administración: `{ id, marca, usuario, ref, decision: 'aceptar' | 'rechazar', uso?: 'se_usa' | 'no_se_usa', motivo_falla?, motivo_texto?, motivo?, vuelve? }`.
 * `vuelve` (Zattia y Stunned): si el producto vuelve cuando se manda otro (en `numeros.vuelve`); BDI ⛔ vuelve.
 * Al aceptar se calcula la oferta con la regla de HOY y queda guardada con sus números y el MOTIVO de la falla (en `numeros`: ⛔ migración).
 * `motivo` es el del rechazo.
 */
export const revisarFalla = (db, e) => sobreFalla(db, e, async (f, x) => {
  const freno = frenoRevisar(f, e)
  if (freno) return falla(f.estado !== 'revisar' ? 'YA_REVISADA' : 'ENTRADA_INVALIDA', freno, /motivo de la falla|cuál es el motivo/.test(freno) ? 'motivo_falla' : e.decision === 'aceptar' ? 'uso' : e.decision === 'rechazar' ? 'motivo' : 'decision')
  if (e.decision === 'rechazar') {
    const motivo = texto(e.motivo, 500)
    await q(db, `update falla_envio set estado = 'rechazada', motivo_rechazo = $2, revisado_por = $3, revisado_en = now(), actualizado_en = now() where id = $1`, [f.id, motivo, x.usuario])
    await evento(db, f, { que: 'rechazada', detalle: { motivo }, ...x })
    return { ok: true }
  }
  const regla = REGLA_FALLA[f.marca] ?? REGLA_FALLA.bdi
  const oferta = ofertaDe({ lineas: f.lineas, envio: f.detalle?.envio ?? 0, envioCosto: f.detalle?.envio_costo ?? 0, entrega: f.entrega, uso: e.uso, regla, cobro: f.detalle?.cobro ?? null })
  const motivo = { k: e.motivo_falla, ...(e.motivo_falla === 'otro' ? { texto: texto(e.motivo_texto, 120) } : {}) }
  const numeros = { regla: { cupon: regla.cupon, plata: regla.plata, costoLista: regla.costoLista, propuesta: !!regla.propuesta }, oferta, motivo,
    ...(pideVuelve(f.marca) ? { vuelve: e.vuelve === true } : {}) }
  await q(db, `update falla_envio set estado = 'aceptada', uso = $2, numeros = $3::jsonb, revisado_por = $4, revisado_en = now(), actualizado_en = now() where id = $1`,
    [f.id, e.uso, JSON.stringify(numeros), x.usuario])
  await evento(db, f, { que: 'aceptada', detalle: { uso: e.uso, motivo, ...(pideVuelve(f.marca) ? { vuelve: e.vuelve === true } : {}) }, ...x })
  return { ok: true }
})

/**
 * Se le envió la propuesta: `{ id, marca, usuario, ref, cupon?, plata?, admin? }`. Sólo aceptada y una vez. `cupon`/`plata`: los montos que se le
 * ofrecieron (Bruno 21-dic: «eso caso por caso»); sin ellos, los de la regla. Cambiarlos lo hace Administración (`admin`, lo dice el servidor).
 * Quedan en `numeros.ofrecido`: de ahí salen la respuesta y el mensaje.
 */
export const ofrecerFalla = (db, e) => sobreFalla(db, e, async (f, x) => {
  if (f.ofrecida_en) return falla('YA_OFRECIDA', 'La propuesta ya se envió')
  const freno = frenoPropuesta(f, { cupon: e.cupon ?? null, plata: e.plata ?? null }, { admin: e.admin === true })
  if (freno) return falla('ENTRADA_INVALIDA', freno, /cupón/.test(freno) ? 'cupon' : /devoluci|devolver/.test(freno) ? 'plata' : null)
  const o = f.numeros.oferta
  const ofrecido = { cupon: e.cupon == null ? o.cupon.monto : Number(e.cupon), plata: f.uso === 'se_usa' ? (e.plata == null ? o.dinero?.primera ?? null : Number(e.plata)) : null }
  await q(db, `update falla_envio set ofrecida_en = now(), numeros = numeros || jsonb_build_object('ofrecido', $2::jsonb), actualizado_en = now() where id = $1`,
    [f.id, JSON.stringify(ofrecido)])
  await evento(db, f, { que: 'ofrecida', detalle: ofrecido, ...x })
  return { ok: true }
})

/**
 * Lo que eligió la clienta: `{ id, marca, usuario, ref, respuesta, monto?, codigo?, nota?, admin? }`. `admin`: lo dice el servidor según el
 * permiso (Administración puede pasar la primera oferta en dinero, hasta el techo).
 *
 * `io.crearCupon({ falla_id, marca, monto })` (parte 6d, Bruno 21-dic): el CUPÓN lo crea Resorty (`lib/venta/falla-cupon.mjs`) y el código
 * ⛔ se escribe a mano. Se llama recién pasado el freno, con la falla tomada. Si Resorty ⛔ lo crea, ⛔ se anota nada y se reintenta
 * (Bruno: «reintentar, sin código a mano»); Resorty es idempotente por falla, así que el reintento trae el MISMO código.
 * Sin `io.crearCupon`, el código viene escrito como antes.
 */
export const responderFalla = (db, e, io = {}) => sobreFalla(db, e, async (f, x) => {
  const resorty = e.respuesta === 'cupon' && typeof io.crearCupon === 'function'
  const freno = frenoRespuesta(f, e, { admin: !!e.admin, resorty })
  if (freno) return falla('ENTRADA_INVALIDA', freno, /monto|máximo|cupón llega/i.test(freno) ? 'monto' : /código/.test(freno) ? 'codigo' : 'respuesta')
  const monto = e.monto != null && e.monto !== '' ? r2(e.monto) : null
  let codigo = texto(e.codigo, 60), vence = null
  if (resorty) {
    let c
    try { c = await io.crearCupon({ falla_id: f.id, marca: f.marca, monto }) } catch (err) { c = { ok: false, mensaje: String(err?.message ?? err) } }
    if (!c?.ok || !c.codigo) return falla('SIN_RESORTY', c?.repetido_otro ? c.mensaje : 'No se pudo crear el cupón. Probá de nuevo.', c?.repetido_otro ? 'monto' : undefined)
    codigo = texto(c.codigo, 60)
    vence = c.vence ?? null
  }
  const detalle = { respuesta: e.respuesta, monto, codigo, ...(resorty ? { vence, por: 'resorty' } : {}), nota: texto(e.nota, 500) }
  await q(db, `update falla_envio set respuesta = $2, estado = $3, actualizado_en = now() where id = $1`, [f.id, e.respuesta, e.respuesta === 'no_contesta' ? 'aceptada' : 'resuelta'])
  await evento(db, f, { que: 'respuesta', detalle, ...x })
  return { ok: true }
})

/** La foto que llega después: `{ id, marca, usuario, ref, fotos: [url] }`. Sólo mientras está por revisar. */
export const fotoDeFalla = (db, e) => sobreFalla(db, e, async (f, x) => {
  const fotos = (Array.isArray(e?.fotos) ? e.fotos : []).filter((u) => typeof u === 'string' && FOTO.test(u))
  if (!fotos.length) return falla('ENTRADA_INVALIDA', 'Falta la foto de la falla', 'fotos')
  if (f.estado !== 'revisar') return falla('YA_REVISADA', 'Ya está revisada')
  const todas = [...(f.fotos ?? []), ...fotos].slice(0, MAX_FOTOS)
  await q(db, `update falla_envio set fotos = $2::jsonb, actualizado_en = now() where id = $1`, [f.id, JSON.stringify(todas)])
  await evento(db, f, { que: 'foto', detalle: { fotos: fotos.length }, ...x })
  return { ok: true }
})

/** Se cargó y en el camino no pasa nada (Bruno 20-dic: «se tiene que poder cancelar»): mientras está abierta. */
export const cancelarFalla = (db, e) => sobreFalla(db, e, async (f, x) => {
  if (!['revisar', 'aceptada'].includes(f.estado)) return falla('CERRADA', 'La falla ya no está abierta')
  await q(db, `update falla_envio set estado = 'cancelada', respuesta = null, actualizado_en = now() where id = $1`, [f.id])
  await evento(db, f, { que: 'cancelada', detalle: { nota: texto(e.nota, 500) }, ...x })
  return { ok: true }
})

/**
 * Administración completa la devolución de la plata: `{ id, marca, usuario, ref, tipo: 'completa' | 'parcial', monto, forma, nota? }`.
 * Queda el evento `devuelta` (sql/125). ⛔ Cambia el estado (sigue «resuelta») ni mueve plata: la plata sale por afuera.
 */
export const devolverFalla = (db, e) => sobreFalla(db, e, async (f, x) => {
  const freno = frenoDevolucion(f, e ?? {})
  if (freno) return falla('ENTRADA_INVALIDA', freno, /monto/.test(freno) ? 'monto' : /forma/.test(freno) ? 'forma' : /completa o parcial/.test(freno) ? 'tipo' : undefined)
  await evento(db, f, { que: 'devuelta', detalle: { tipo: e.tipo, monto: r2(e.monto), forma: e.forma, nota: texto(e.nota, 500) }, ...x })
  await q(db, 'update falla_envio set actualizado_en = now() where id = $1', [f.id])
  return { ok: true }
})
