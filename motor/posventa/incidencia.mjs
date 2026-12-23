/**
 * LAS INCIDENCIAS DE POSVENTA, CARGADAS A MANO (sql/123; Bruno 21-dic-2026). Las reglas: `incidencia.core.mjs`.
 *
 *   cargarIncidencia      un paquete que esperamos (vuelve de un cliente, salió a un cliente, llega de un proveedor) o una gestión.
 *   codigoDeIncidencia    el código de seguimiento que llega después (o se corrige).
 *   leidaDelCorreo        la última lectura de la consulta pública del Correo (la hace el monitor; acá sólo se guarda).
 *   productosDeVenta      los productos de una venta que se pueden esperar en una incidencia (sql/133).
 *   ponerProductos        le pone los productos a una que se cargó sin ellos.
 *   recibirIncidencia     lo que llegó, escaneado: para vender entra al stock; con falla, a «Fallado». Con todo recibido se cierra.
 *   cerrarIncidencia      recibido · entregado · no volvió · cerrada. ⛔ Mueve stock ni plata: la que tiene productos se recibe arriba.
 *   incidenciasAbiertas   las abiertas de una tienda, para la pantalla Posventa.
 */
import { randomUUID } from 'node:crypto'
import { enTransaccion } from '../venta/cambio-envio.mjs'
import { guardarAjuste } from '../stock/ajuste.mjs'
import { depositoDe, DONDES } from '../venta/devolucion-compra.core.mjs'
import { leerRenglones, peorEstado, unidades } from './recepcion.core.mjs'
import { entraRecibido, guardarRecepcion, hayRecepcion, recepcionesDe, vezDe } from './recepcion.mjs'
import { CIERRES_DE, codigoGuardado, entradaIncidencia, frenoCodigo } from './incidencia.core.mjs'

const q = async (db, sql, p = []) => (await db.query(sql, p)).rows
const falla = (codigo, mensaje, campo) => ({ ok: false, error: campo ? { codigo, mensaje, campo } : { codigo, mensaje } })
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const texto = (v, max = 500) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)
/** Las líneas que viven en cada base: Stunned está adentro de la de Zattia. */
const MARCAS_DE = { bdi: ['bdi'], zattia: ['zattia', 'stunned'], stunned: ['stunned'] }

/** ¿Está la 123? El motor se publica antes que la migración: sin ella, «Todavía no disponible.». */
export const hayIncidencias = async (db) => (await q(db, `select to_regclass('incidencia') is not null as hay`))[0].hay

const SQL = `select i.id::text, i.marca, i.tipo, i.envio, i.estado, i.cierre, i.venta_id::text, i.pedido, i.cliente, i.proveedor, i.producto, i.motivo, i.nota,
    i.responsable, i.transporte, i.codigo, i.sin_codigo, i.correo, i.correo_leido_en, i.ultimo_movimiento_en, i.ref, i.prueba, i.usuario, i.creado_en,
    i.actualizado_en, i.cerrado_por, i.cerrado_en
  from incidencia i`

/** El grupo de los movimientos de lo que se recibe: lo mira `invariantes.mjs` (`incidencia_recibida_sin_stock`). */
export const GRUPO_INCIDENCIA = 'incidencia:'

/** Cada incidencia con sus productos (⛔ el costo: lo ve todo el equipo) y lo ya recibido. Sin la 133, ninguno. */
async function completas(db, filas) {
  if (!filas.length || !(await hayRecepcion(db))) return filas.map((i) => ({ ...i, lineas: [], recepciones: [] }))
  const ids = filas.map((i) => i.id)
  const lineas = await q(db, `select incidencia_id::text, n, venta_linea_id::text as linea_id, product_id::text, size_id::text, sku, barcode, nombre, cantidad
    from incidencia_linea where incidencia_id = any($1::uuid[]) order by n`, [ids])
  const recibido = await recepcionesDe(db, 'incidencia', ids)
  return filas.map((i) => ({ ...i, lineas: lineas.filter((l) => l.incidencia_id === i.id).map(({ incidencia_id: _, ...l }) => l), recepciones: recibido.get(i.id) ?? [] }))
}

export const unaIncidencia = async (db, id) => (await completas(db, await q(db, `${SQL} where i.id = $1`, [id])))[0] ?? null

/** Las abiertas de una tienda (`marca`: bdi · zattia, que trae Stunned · stunned), la más vieja primero. Sin la 123, ninguna. */
export async function incidenciasAbiertas(db, marca, { prueba = false } = {}) {
  if (!(await hayIncidencias(db))) return []
  return completas(db, await q(db, `${SQL} where i.marca = any($1) and i.estado = 'abierta' and ($2 or not i.prueba) order by i.creado_en`, [MARCAS_DE[marca] ?? [marca], prueba]))
}

/** Los eventos de una incidencia, en orden. */
export const eventosDe = async (db, id) => q(db, `select que, detalle, usuario, en from incidencia_evento where incidencia_id = $1 order by en, id`, [id])

async function evento(db, inc, { que, detalle = null, ref, usuario }) {
  await q(db, `insert into incidencia_evento (incidencia_id, que, detalle, ref, usuario, prueba) values ($1, $2, $3::jsonb, $4, $5, $6) on conflict (incidencia_id, ref) do nothing`,
    [inc.id, que, detalle ? JSON.stringify(detalle) : null, ref, usuario, inc.prueba])
}

/** Las unidades de cada línea de la venta que ya se esperan (o ya volvieron) por otro lado: incidencia, devolución o cambio con envío. */
async function enOtroCaso(db, lineaIds) {
  const filas = await q(db, `select id, sum(n)::int as n from (
      select l.venta_linea_id::text as id, case when i.estado = 'abierta' or i.cierre = 'recibido' then l.cantidad
          else (select coalesce(sum(r.cantidad), 0) from posventa_recepcion r where r.origen = 'incidencia' and r.caso_id = i.id and r.n = l.n) end as n
        from incidencia_linea l join incidencia i on i.id = l.incidencia_id where l.venta_linea_id = any($1::uuid[])
      union all select l.venta_linea_id::text, l.cantidad from devolucion_compra_linea l join devolucion_compra d on d.id = l.devolucion_id
        where l.venta_linea_id = any($1::uuid[]) and d.estado not in ('cancelada', 'cupon') and coalesce(d.vuelve, true)
      union all select l.venta_linea_id::text, l.cantidad from cambio_envio_linea l join cambio_envio c on c.id = l.cambio_id
        where l.venta_linea_id = any($1::uuid[]) and l.lado = 'sale' and c.estado <> 'cancelado' and c.camino in ('inversa', 'primero') and c.no_volvio_en is null
    ) x group by id`, [lineaIds])
  return new Map(filas.map((x) => [x.id, x.n]))
}

/**
 * Los productos de una venta para «Productos a recibir»: `[{ linea_id, nombre, sku, cantidad, quedan }]` (`quedan`: lo que ⛔ está en otro caso).
 * Una venta anulada ⛔ tiene: lo suyo se recibe en Stock › Pedidos cancelados.
 */
export async function productosDeVenta(db, ventaId) {
  if (!UUID.test(String(ventaId ?? '')) || !(await hayRecepcion(db))) return []
  const filas = await q(db, `select l.id::text as linea_id, l.n, l.product_id::text, l.size_id::text, coalesce(nullif(l.sku, ''), va.sku) as sku, coalesce(nullif(l.barcode, ''), va.barcode) as barcode,
      concat_ws(' · ', coalesce(p.nombre, l.sku, 'Producto'), va.talle) as nombre, l.cantidad, l.costo_unitario::float as costo
    from venta_linea l join venta v on v.id = l.venta_id left join producto p on p.empresa_id = v.empresa_id and p.id = l.product_id
      left join variante va on va.empresa_id = v.empresa_id and va.product_id = l.product_id and va.size_id = l.size_id
    where l.venta_id = $1 and v.estado = 'confirmada' and l.cantidad > 0 and l.size_id is not null and coalesce(to_jsonb(p)->>'clase', '') <> 'gift_card' order by l.n`, [ventaId])
  const otros = await enOtroCaso(db, filas.map((f) => f.linea_id))
  return filas.map((f) => ({ ...f, quedan: Math.max(0, f.cantidad - (otros.get(f.linea_id) ?? 0)) }))
}

/** Controla los productos pedidos (`[{ linea_id, cantidad? }]`) contra la venta. */
async function leerProductos(db, ventaId, pide) {
  const vistos = new Set(), lineas = []
  const hay = await productosDeVenta(db, ventaId)
  for (const p of pide) {
    const l = hay.find((x) => x.linea_id === String(p?.linea_id ?? '').toLowerCase())
    if (!l || vistos.has(l.linea_id)) return falla('NO_ENCONTRADA', 'Ese producto no es de la venta', 'productos')
    vistos.add(l.linea_id)
    const cantidad = Number(p.cantidad ?? l.quedan)
    if (!l.quedan || cantidad > l.quedan) return falla('YA_ESPERADO', `${l.nombre} ya está en otro caso de Posventa`, 'productos')
    if (!Number.isSafeInteger(cantidad) || cantidad < 1) return falla('ENTRADA_INVALIDA', 'La cantidad no es válida', 'productos')
    lineas.push({ ...l, n: lineas.length + 1, cantidad })
  }
  return { ok: true, lineas }
}
const guardarLineas = (db, id, lineas) => db.query(`insert into incidencia_linea (incidencia_id, n, venta_linea_id, product_id, size_id, sku, barcode, nombre, cantidad, costo)
  select $1, n, linea_id, product_id, size_id, sku, barcode, nombre, cantidad, costo
  from jsonb_to_recordset($2::jsonb) as x(n int, linea_id uuid, product_id bigint, size_id bigint, sku text, barcode text, nombre text, cantidad int, costo numeric)`, [id, JSON.stringify(lineas)])
const nombresDe = (lineas) => lineas.map((l) => (l.cantidad > 1 ? `${l.nombre} × ${l.cantidad}` : l.nombre)).join(', ').slice(0, 200)

/**
 * Carga una incidencia. `e`: `{ ref, marca, usuario, envio, tipo, transporte, responsable, codigo?, sin_codigo?, pedido?, cliente?, proveedor?,
 * producto?, motivo?, nota?, venta_id?, productos?: [{ linea_id, cantidad? }], prueba? }`. `productos` (sql/133): los de la venta que vuelven; con ellos se
 * recibe escaneando y el stock entra solo. Con la misma `ref` devuelve la que ya existe.
 */
export async function cargarIncidencia(db, e) {
  const ref = texto(e?.ref, 120), usuario = texto(e?.usuario, 100), marca = texto(e?.marca, 20)
  if (!ref) return falla('ENTRADA_INVALIDA', 'Falta la referencia', 'ref')
  if (!usuario) return falla('ENTRADA_INVALIDA', 'Falta quién la carga', 'usuario')
  if (!['bdi', 'zattia', 'stunned'].includes(marca)) return falla('ENTRADA_INVALIDA', 'Falta la marca', 'marca')
  if (e?.venta_id != null && !UUID.test(String(e.venta_id))) return falla('ENTRADA_INVALIDA', 'Venta inválida', 'venta_id')
  const ent = entradaIncidencia(e)
  if (!ent.ok) return falla('ENTRADA_INVALIDA', ent.mensaje, ent.campo)
  if (!(await hayIncidencias(db))) return falla('FALTA_LA_TABLA', 'Todavía no disponible.')
  const pide = Array.isArray(e.productos) ? e.productos : []
  if (pide.length && (ent.inc.envio !== 'recibir' || !e.venta_id)) return falla('ENTRADA_INVALIDA', 'Falta la venta de los productos', 'productos')
  if (pide.length && !(await hayRecepcion(db))) return falla('FALTA_LA_TABLA', 'Todavía no disponible.')

  return enTransaccion(db, async () => {
    const [ya] = await q(db, 'select id::text, marca from incidencia where ref = $1', [ref])
    if (ya) return ya.marca === marca ? { ok: true, ya_existia: true, incidencia: await unaIncidencia(db, ya.id) } : falla('CONFLICTO', 'Esa referencia es de otra marca', 'ref')
    const [m] = await q(db, 'select empresa_id from marca where id = $1', [marca])
    if (!m) return falla('NO_ENCONTRADA', 'Esa marca no está en esta base')
    if (e.venta_id) {
      const [v] = await q(db, 'select marca from venta where id = $1 for update', [e.venta_id])
      if (!v || v.marca !== marca) return falla('NO_ENCONTRADA', 'Esa venta no existe')
    }
    const prods = pide.length ? await leerProductos(db, e.venta_id, pide) : { ok: true, lineas: [] }
    if (!prods.ok) return prods
    const i = ent.inc, id = randomUUID()
    await q(db, `insert into incidencia (id, empresa_id, marca, tipo, envio, venta_id, pedido, cliente, proveedor, producto, motivo, nota, responsable, transporte, codigo,
        sin_codigo, ref, prueba, usuario)
      values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)`,
    [id, m.empresa_id, marca, i.tipo, i.envio, e.venta_id ?? null, i.pedido, i.cliente, i.proveedor, i.producto ?? (nombresDe(prods.lineas) || null), i.motivo, i.nota, i.responsable, i.transporte, i.codigo,
      i.sin_codigo, ref, e.prueba === true, usuario])
    if (prods.lineas.length) await guardarLineas(db, id, prods.lineas)
    const inc = await unaIncidencia(db, id)
    await evento(db, inc, { que: 'cargada', ref, usuario, detalle: { envio: i.envio, tipo: i.tipo, transporte: i.transporte, codigo: i.codigo } })
    return { ok: true, incidencia: inc }
  })
}

/** El código que llega después, o se corrige. Cambiarlo borra la lectura del Correo (era de otro paquete). */
export async function codigoDeIncidencia(db, { id, ref, usuario, codigo }) {
  if (!UUID.test(String(id ?? ''))) return falla('ENTRADA_INVALIDA', 'Incidencia inválida', 'id')
  if (!texto(ref, 120) || !texto(usuario, 100)) return falla('ENTRADA_INVALIDA', 'Falta la referencia', 'ref')
  if (!(await hayIncidencias(db))) return falla('FALTA_LA_TABLA', 'Todavía no disponible.')
  return enTransaccion(db, async () => {
    const [inc] = await q(db, `${SQL} where i.id = $1 for update`, [id])
    if (!inc) return falla('NO_ENCONTRADA', 'Esa incidencia no existe')
    if (inc.estado !== 'abierta') return falla('CERRADA', 'La incidencia está cerrada')
    const freno = frenoCodigo(inc.transporte, codigo, true)  // vaciarlo vale: con Correo queda «sin código» (en rojo)
    if (freno) return falla('ENTRADA_INVALIDA', freno, 'codigo')
    const nuevo = codigoGuardado(inc.transporte, codigo)
    if (nuevo === inc.codigo) return { ok: true, incidencia: inc }
    await q(db, `update incidencia set codigo = $2, sin_codigo = $3, correo = null, correo_leido_en = null, ultimo_movimiento_en = null, actualizado_en = now() where id = $1`,
      [id, nuevo, nuevo ? false : inc.transporte === 'correo'])
    await evento(db, inc, { que: 'codigo', ref, usuario, detalle: { antes: inc.codigo, despues: nuevo } })
    return { ok: true, incidencia: await unaIncidencia(db, id) }
  })
}

/**
 * Guarda la lectura del Correo: `lectura` = `{ pieza, estado, entregado, historia: [{ fecha (ISO), planta, historia, estado }] }`, del monitor.
 * Sólo si el código ⛔ cambió en el medio (`codigo` tiene que ser el que se leyó). ⛔ Deja evento: es una lectura, ⛔ algo que hizo alguien.
 */
export async function leidaDelCorreo(db, { id, codigo, lectura, leida_en = new Date() }) {
  if (!UUID.test(String(id ?? '')) || !lectura || !Array.isArray(lectura.historia)) return falla('ENTRADA_INVALIDA', 'Lectura inválida')
  if (!(await hayIncidencias(db))) return falla('FALTA_LA_TABLA', 'Todavía no disponible.')
  const ultimo = lectura.historia.map((h) => Date.parse(h?.fecha)).filter(Number.isFinite).sort((a, b) => b - a)[0]
  const r = await q(db, `update incidencia set correo = $3::jsonb, correo_leido_en = $4, ultimo_movimiento_en = $5, actualizado_en = now()
    where id = $1 and codigo = $2 and estado = 'abierta' returning id`, [id, codigo, JSON.stringify(lectura), leida_en, ultimo ? new Date(ultimo) : null])
  return r.length ? { ok: true } : falla('CAMBIO', 'El código cambió o la incidencia se cerró')
}

/** Cierra: `cierre` ∈ CIERRES_DE[envio]. «No volvió» y «Cerrada» piden una nota. */
export async function cerrarIncidencia(db, { id, ref, usuario, cierre, nota }) {
  if (!UUID.test(String(id ?? ''))) return falla('ENTRADA_INVALIDA', 'Incidencia inválida', 'id')
  if (!texto(ref, 120) || !texto(usuario, 100)) return falla('ENTRADA_INVALIDA', 'Falta la referencia', 'ref')
  if (!(await hayIncidencias(db))) return falla('FALTA_LA_TABLA', 'Todavía no disponible.')
  return enTransaccion(db, async () => {
    const [inc] = await completas(db, await q(db, `${SQL} where i.id = $1 for update`, [id]))
    if (!inc) return falla('NO_ENCONTRADA', 'Esa incidencia no existe')
    if (inc.estado !== 'abierta') return inc.cierre === cierre ? { ok: true, ya_existia: true, incidencia: inc } : falla('CERRADA', 'La incidencia ya está cerrada')
    if (!CIERRES_DE[inc.envio].includes(cierre)) return falla('ENTRADA_INVALIDA', 'Así ⛔ se cierra esta incidencia', 'cierre')
    // Con productos, «Recibir» es escaneando (`recibirIncidencia`): cerrarla así dejaría el stock sin sumar (#7632).
    if (cierre === 'recibido' && inc.lineas.length) return falla('FALTA_ESCANEAR', 'Falta escanear los productos')
    const n = texto(nota, 1000)
    if ((cierre === 'no_volvio' || cierre === 'cerrada') && !n) return falla('ENTRADA_INVALIDA', 'Falta el motivo', 'nota')
    await q(db, `update incidencia set estado = 'cerrada', cierre = $2, cerrado_por = $3, cerrado_en = now(), actualizado_en = now() where id = $1`, [id, cierre, texto(usuario, 100)])
    await evento(db, inc, { que: 'cerrada', ref, usuario, detalle: { cierre, nota: n } })
    return { ok: true, incidencia: await unaIncidencia(db, id) }
  })
}

/** Los productos de una incidencia que se cargó sin ellos: `{ id, ref, usuario, venta_id, productos: [{ linea_id, cantidad? }] }`. Una sola vez. */
export async function ponerProductos(db, { id, ref, usuario, venta_id, productos }) {
  if (!UUID.test(String(id ?? '')) || !UUID.test(String(venta_id ?? ''))) return falla('ENTRADA_INVALIDA', 'Incidencia inválida', 'id')
  if (!texto(ref, 120) || !texto(usuario, 100)) return falla('ENTRADA_INVALIDA', 'Falta la referencia', 'ref')
  if (!Array.isArray(productos) || !productos.length) return falla('ENTRADA_INVALIDA', 'Falta qué productos vuelven', 'productos')
  if (!(await hayIncidencias(db)) || !(await hayRecepcion(db))) return falla('FALTA_LA_TABLA', 'Todavía no disponible.')
  return enTransaccion(db, async () => {
    const [v] = await q(db, 'select marca from venta where id = $1 for update', [venta_id])
    const [inc] = await completas(db, await q(db, `${SQL} where i.id = $1 for update`, [id]))
    if (!inc) return falla('NO_ENCONTRADA', 'Esa incidencia no existe')
    if (!v || v.marca !== inc.marca) return falla('NO_ENCONTRADA', 'Esa venta no existe')
    if ((await q(db, 'select 1 from incidencia_evento where incidencia_id = $1 and ref = $2', [id, ref])).length) return { ok: true, ya_existia: true, incidencia: inc }
    if (inc.estado !== 'abierta' || inc.envio !== 'recibir') return falla('CERRADA', 'Esta incidencia no espera productos')
    if (inc.lineas.length) return falla('YA_TIENE', 'La incidencia ya tiene sus productos')
    const p = await leerProductos(db, venta_id, productos)
    if (!p.ok) return p
    await guardarLineas(db, id, p.lineas)
    await q(db, 'update incidencia set venta_id = $2, producto = $3, actualizado_en = now() where id = $1', [id, venta_id, nombresDe(p.lineas)])
    await evento(db, inc, { que: 'editada', ref, usuario, detalle: { productos: p.lineas.map((l) => ({ nombre: l.nombre, cantidad: l.cantidad })), antes: inc.producto } })
    return { ok: true, incidencia: await unaIncidencia(db, id) }
  })
}

/**
 * RECIBIR escaneando (Bruno 23-dic): `{ id, marca, ref, usuario, donde: 'local' | 'deposito', renglones: [{ n, cantidad?, estado: 'vender' | 'falla' }] }`.
 * Para vender entra al stock de donde llegó; con falla, a un ajuste «Fallado» al costo de la venta, sin movimiento. Lo que ⛔ se escaneó sigue
 * «A recibir»; con todo recibido, la incidencia se cierra. Si es por una falla, alguno tiene que ser el de la falla.
 */
export async function recibirIncidencia(db, { id, marca, ref, usuario, donde, renglones }) {
  if (!UUID.test(String(id ?? ''))) return falla('ENTRADA_INVALIDA', 'Incidencia inválida', 'id')
  if (!texto(ref, 120) || !texto(usuario, 100)) return falla('ENTRADA_INVALIDA', 'Falta la referencia', 'ref')
  if (!(await hayIncidencias(db)) || !(await hayRecepcion(db))) return falla('FALTA_LA_TABLA', 'Todavía no disponible.')
  return enTransaccion(db, async () => {
    const [inc] = await completas(db, await q(db, `${SQL} where i.id = $1 and i.marca = any($2) for update`, [id, MARCAS_DE[marca] ?? [marca]]))
    if (!inc) return falla('NO_ENCONTRADA', 'Esa incidencia no existe')
    if ((await q(db, 'select 1 from incidencia_evento where incidencia_id = $1 and ref = $2', [id, ref])).length) return { ok: true, ya_existia: true, incidencia: inc }
    if (inc.estado !== 'abierta') return falla('CERRADA', 'La incidencia ya está cerrada')
    if (inc.envio !== 'recibir' || !inc.lineas.length) return falla('SIN_PRODUCTOS', 'Esta incidencia no tiene los productos cargados')
    if (!DONDES.includes(donde)) return falla('ENTRADA_INVALIDA', 'Falta a dónde llegó', 'donde')
    const antes = inc.recepciones
    const r = leerRenglones(renglones, inc.lineas, antes, { conFalla: inc.tipo === 'falla' })
    if (!r.ok) return falla('ENTRADA_INVALIDA', r.mensaje, r.campo)
    const deposito = depositoDe(inc.marca, donde), en = new Date().toISOString(), vez = vezDe(antes), quien = texto(usuario, 100)
    const de = (estado) => r.nuevas.filter((n) => n.estado === estado).map((n) => ({ ...inc.lineas.find((l) => Number(l.n) === n.n), cantidad: n.cantidad }))
    const [v] = await q(db, `select v.numero::int, v.estado from venta v where v.id = $1 for update`, [inc.venta_id])
    // Anulada después de cargarla: su producto ya volvió (o se recibe) por Pedidos cancelados.
    if (v?.estado !== 'confirmada') return falla('ANULADA', 'La venta está cancelada: se recibe en Pedidos cancelados')
    const bien = de('vender'), malas = de('falla')
    let ajuste = null
    if (malas.length && !inc.prueba) {
      const costos = new Map((await q(db, 'select product_id::text, costo::float from incidencia_linea where incidencia_id = $1 and costo is not null', [id])).map((c) => [Number(c.product_id), { costo: c.costo, fuente: 'costo' }]))
      const porVariante = new Map()
      for (const l of malas) {
        const k = `${l.product_id}:${l.size_id}`, p = porVariante.get(k)
        if (p) p.cantidad -= l.cantidad
        else porVariante.set(k, { product_id: Number(l.product_id), size_id: Number(l.size_id), sku: l.sku, barcode: l.barcode, cantidad: -l.cantidad })
      }
      const a = await guardarAjuste(db, { linea: inc.marca, deposito, motivo: 'fallado', fuente: 'vuelta', sin_movimiento: true, usuario: quien, detalle: `Venta ${v.numero}: volvió con falla`,
        ref: `${GRUPO_INCIDENCIA}${id}:${vez}`, renglones: [...porVariante.values()] }, { instantaneo: true, costos })
      if (!a.ok) return a
      ajuste = Number(a.ajuste.numero)
    }
    if (bien.length && !inc.prueba) await entraRecibido(db, { linea: inc.marca, grupo: GRUPO_INCIDENCIA + id, vez, deposito, renglones: bien, en, detalle: { venta_numero: v.numero, incidencia: true } })
    await guardarRecepcion(db, { origen: 'incidencia', caso_id: id, vez, deposito, nuevas: r.nuevas, usuario: quien, prueba: inc.prueba })
    const quedan = unidades(inc.lineas) - unidades(antes) - unidades(r.nuevas)
    await q(db, `update incidencia set actualizado_en = now()${r.completa ? `, estado = 'cerrada', cierre = 'recibido', cerrado_por = $2, cerrado_en = now()` : ''} where id = $1`, r.completa ? [id, quien] : [id])
    await evento(db, inc, { que: r.completa ? 'cerrada' : 'recibida', ref, usuario, detalle: { ...(r.completa ? { cierre: 'recibido' } : { quedan }), donde, estado: peorEstado(r.nuevas),
      productos: r.nuevas.map((n) => ({ nombre: inc.lineas.find((l) => Number(l.n) === n.n)?.nombre, cantidad: n.cantidad, estado: n.estado })), ...(ajuste ? { ajuste } : {}) } })
    return { ok: true, quedan, incidencia: await unaIncidencia(db, id) }
  })
}
