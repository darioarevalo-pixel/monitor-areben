/**
 * ERP › Stock › Stock (el molde del diseño, `~/Documents/erp-monitor/diseno.md` §3 y §7): la LISTA con cada prenda y lo
 * que hay de ella por depósito. Sólo LEE; la ficha de una prenda sigue por `vista=stock&producto=…` de `api/_erp.js`.
 * Lo arma `lib/erp/stock-lista.core.js`; lo llama `api/_erp.js` (`vista=stock-lista`).
 *
 *   GET ?recurso=erp&vista=stock-lista&marca=bdi|zattia     una fila por variante (Zattia trae también Stunned)
 *   GET ?recurso=erp&vista=movimientos&…                  cada fila del libro de un período (abajo, `listaDeMovimientos`)
 *   GET ?recurso=erp&vista=transferencias&marca=…           cada transferencia con su paso (abajo, `listaDeTransferencias`)
 *   GET ?recurso=erp&vista=comparacion&marca=…              el ERP contra lo publicado en Tienda Nube (abajo, `comparacionConTiendas`)
 *   POST {recurso:'erp', accion:'resolver-paquete', marca, tienda, tnId, lineas}   «Pedidos cancelados»: Desempaquetar / No encontrado
 *
 * 🔑 El libro se SUMA en la base, por pg con la conexión del motor (`conMotor`): supabase-js ⛔ agrupa y el libro tiene
 * una fila por movimiento. Sin la conexión contesta 409 y la pantalla lo dice (⛔ una lista vacía que parece «sin stock»).
 * Los nombres y el SKU salen del espejo de GN (`inventario`, paginado: una fila por talle y depósito pasa las 1000).
 */
import { createClient } from '@supabase/supabase-js'
import { cfgDeMarca } from './_recepciones-base.js'
import { leerOnline } from './_erp-retiro-local.js'
import { leerTodo } from '../lib/supabase/paginar.core.js'
import { armarFilasStock, conApartadoMayorista, depositosALaVista, reservaDePedidos } from '../lib/erp/stock-lista.core.js'
import { depositosDe } from '../motor/stock/deposito.mjs'
import { apartadoFueraDeTN } from '../motor/pedido/apartado.mjs'
// Se carga al usarse: el motor de armado toca `pg.types` al importarse y los tests del resto del ERP simulan `pg` sin eso.
const paquete = () => import('../motor/tn/paquete.mjs')
import { armarComparacion } from '../lib/erp/comparacion.core.js'
import { SQL_CORTES, cortesDeFilas } from '../lib/erp/corte.core.js'
import { armarMovimiento } from '../lib/erp/movimientos.core.js'
import { deArmado, deLibro } from '../lib/erp/transferencias.core.js'
import { rangoDeDias } from '../lib/erp/venta.core.js'
import { atrasada, diasDesde } from '../lib/erp/a-recibir.core.js'

const MARCAS = ['bdi', 'zattia']
/** Las líneas de cada base (la de Zattia trae también Stunned, dueña del Evento). */
const LINEAS_DE = { bdi: ['bdi'], zattia: ['zattia', 'stunned'] }

/** Lo que dice el libro hoy: el nivel por variante y depósito, el último movimiento de cada variante y hasta cuándo llega. */
async function libroSumado(pg, marca) {
  const niveles = (await pg.query(`select linea, product_id, size_id, deposito, sum(cantidad)::int as nivel
    from stock_movimiento group by 1, 2, 3, 4`)).rows
  const ultimos = (await pg.query(`select distinct on (product_id, size_id) product_id, size_id, tipo, origen, origen_ref, ocurrido_en
    from stock_movimiento order by product_id, size_id, ocurrido_en desc, id desc`)).rows
  const [{ hasta } = {}] = (await pg.query('select max(ocurrido_en) as hasta from stock_movimiento')).rows
  // Bruno 25-nov: «si se desactiva deja de aparecer». La regla es la del motor (`depositosDe`, sql/058), la misma de Mover y recibir.
  const ubicaciones = (await Promise.all(LINEAS_DE[marca].map((linea) => depositosDe(pg, { linea })))).flat()
  // 🔑 Darío/Bruno 9-dic (ítem 847): el pedido mayorista APARTA hasta quedar preparado (la regla es la del motor).
  // 17-dic (Tablero 2557): y la unidad separada por un cambio con envío.
  const mayorista = await apartadoFueraDeTN(pg, marca, null)
  // 🔑 Bruno 11-dic: «Pedidos cancelados». Lo resuelto (Desempaquetar / No encontrado) deja de contarse en el paquete, y la
  // lista por pedido sale del motor (la misma regla que el empuje a TN y Logística).
  const { resueltos, pedidosCancelados } = await paquetesDe(pg, marca)
  // 🔑 Bruno 12-dic (punto 6 del doc de Darío): las ventas anuladas «a recibir», en Pedidos cancelados › A recibir.
  const aRecibir = await ventasARecibir(pg)
  return { niveles, ultimos, hasta: hasta ? new Date(hasta).toISOString() : null, ubicaciones, mayorista, resueltos, pedidosCancelados, aRecibir }
}

/** Lo resuelto (motor sql/098) y los pedidos cancelados con algo en el paquete, de las tiendas de la base. Sin la 098, como antes. */
async function paquetesDe(pg, marca) {
  let resueltos = []
  try {
    resueltos = (await pg.query('select tienda, tn_id::text as tn_id, product_id, size_id, cantidad from tn_paquete_resuelto')).rows
  } catch (e) {
    if (e?.code !== '42P01') throw e
  }
  const pedidosCancelados = []
  for (const tienda of LINEAS_DE[marca]) for (const p of await (await paquete()).pedidosCanceladosEnPaquete(pg, tienda)) pedidosCancelados.push({ ...p, tienda })
  return { resueltos, pedidosCancelados }
}

/**
 * Las ventas anuladas que esperan que el producto vuelva («a recibir», motor sql/028), ⛔ las de prueba: con el pedido de TN,
 * la clienta, el motivo y cada producto con su costo de la venta (el gasto si ⛔ vuelve). `atrasada` = más de 7 días (Bruno 12-dic).
 * + (22-dic, Darío) `sacadosARecibir`: UN producto cancelado de un carrito de Mercado Libre; la venta sigue en pie.
 */
export async function ventasARecibir(pg, ahora = Date.now()) {
  const ventas = (await pg.query(`select v.id::text as id, v.numero::int as numero, v.marca, v.deposito, a.motivo, a.anulada_en,
      c.nombre as cliente, o.numero::int as pedido
    from venta_vuelta_pendiente p join venta v on v.id = p.venta_id join venta_anulacion a on a.venta_id = v.id
    left join cliente c on c.id = v.cliente_id
    left join tn_orden o on v.origen = 'tn' and o.tienda = split_part(v.origen_ref, ':', 1) and o.tn_id::text = split_part(v.origen_ref, ':', 2)
    where p.vuelta = 'a_recibir' and not v.prueba order by a.anulada_en`)).rows
  const sacados = await sacadosARecibir(pg, ahora)
  if (!ventas.length) return sacados
  const lineas = (await pg.query(`select id::text as id, venta_id::text as venta_id, product_id::text as product_id, size_id::text as size_id, sku, barcode,
      quedan::int as cantidad, coalesce(costo_unitario, 0)::float as costo
    from (select l.*, l.cantidad + coalesce((select sum(d.cantidad) from venta_linea d where d.linea_origen_id = l.id and d.venta_id = l.venta_id), 0) as quedan
      from venta_linea l where l.venta_id = any($1::uuid[]) and l.cantidad > 0) l
    where quedan > 0 order by venta_id, n`, [ventas.map((v) => v.id)])).rows
  return [...sacados, ...ventas.map((v) => {
    const anulada = v.anulada_en ? new Date(v.anulada_en).toISOString() : null
    const dias = diasDesde(anulada, ahora)
    return { ...v, anulada_en: anulada, dias, atrasada: atrasada(dias), lineas: lineas.filter((l) => l.venta_id === v.id) }
  })]
}

/**
 * Lo que se SACÓ de una venta y todavía no volvió (motor sql/130): el producto cancelado de un carrito de Mercado Libre. `id` es el de la
 * corrección (`correccionId`), ⛔ el de la venta; `empaquetado`: el paquete no salió, se saca de ahí. Sin la 130, ninguno.
 */
async function sacadosARecibir(pg, ahora) {
  const [t] = (await pg.query(`select to_regclass('venta_correccion_vuelta') is not null as hay`)).rows
  if (!t?.hay) return []
  const filas = (await pg.query(`select w.correccion_id::text as id, w.vuelta, v.numero::int as numero, v.marca, v.deposito, k.motivo, w.creada_en, c.nombre as cliente,
      (select jsonb_agg(jsonb_build_object('id', l.id::text, 'product_id', l.product_id::text, 'size_id', l.size_id::text, 'sku', l.sku, 'barcode', l.barcode,
          'cantidad', -l.cantidad, 'costo', coalesce(l.costo_unitario, 0)) order by l.n)
        from venta_correccion_renglon r join venta_linea l on l.id = r.venta_linea_id where r.correccion_id = w.correccion_id and l.cantidad < 0) as lineas
    from venta_correccion_vuelta w join venta v on v.id = w.venta_id join venta_correccion k on k.id = w.correccion_id
    left join cliente c on c.id = v.cliente_id
    where w.resuelta_en is null and not v.prueba order by w.creada_en`)).rows
  return filas.map(({ vuelta, creada_en, lineas, ...f }) => {
    const desde = new Date(creada_en).toISOString()
    const dias = diasDesde(desde, ahora)
    return { ...f, pedido: null, correccionId: f.id, empaquetado: vuelta === 'a_desarmar', anulada_en: desde, dias, atrasada: atrasada(dias), lineas: lineas || [] }
  })
}

/** Los productos de cada venta a recibir, con el nombre y la variante del espejo de GN. */
function ventasConNombres(ventas, inventario) {
  const nombre = new Map()
  for (const r of inventario) {
    const k = `${r.product_id}/${r.size_id}`
    if (!nombre.has(k)) nombre.set(k, { nombre: r.product_name ?? null, talleNombre: r.size_name ?? null })
  }
  return (ventas || []).map((v) => ({
    ...v,
    lineas: v.lineas.map((l) => {
      const n = nombre.get(`${l.product_id}/${l.size_id}`)
      return { ...l, variante: `${l.product_id}/${l.size_id}`, nombre: n?.nombre ?? l.sku ?? `Producto ${l.product_id}`, talleNombre: n?.talleNombre ?? `Variante ${l.size_id}` }
    }),
  }))
}

/** El espejo de GN de la marca: nombre, SKU, código y lo que dice GN por depósito. */
function leerInventario(marca) {
  const { url, key } = cfgDeMarca(marca)
  return leerTodo(createClient(url, key), 'inventario', (x) => x.select('product_id, size_id, product_name, size_name, sku, barcode, store_name, available_quantity')
    .order('product_id').order('size_id').order('store_name'))
}

/**
 * Lo que el Stock necesita de los pedidos de TN para el Reservado y lo En bolsas (Bruno 16-nov): los ABIERTOS (cualquier pago:
 * después del corte el pagado sin preparar también reserva), los CANCELADOS de después del corte, sus renglones, el libro de
 * cada pedido cancelado (`tn_pedido_libro`, motor sql/086) y los cortes. La regla la aplica `reservaDePedidos` (la del motor).
 * Sin la vista (base sin la 086) ⇒ en bolsas vacío, dicho en `sinBolsas`.
 * @returns {Promise<{ ordenes: any[], lineas: any[], netos: any[], cortes: Record<string, string>, kits: any[], leidaEn: string | null, sinBolsas?: true }>}
 */
export async function pedidosParaStock({ marca }) {
  const { url, key } = cfgDeMarca(marca)
  const b = createClient(url, key)
  const COLS = 'tienda, tn_id, numero, status, payment_status, pagada_en, creada_en, envio_estado'
  const { data: filasCorte, error: eCorte } = await b.from('erp_corte').select('linea, instante')
  if (eCorte) throw new Error(`erp_corte: ${eCorte.message}`)
  const cortes = Object.fromEntries((filasCorte || []).map((c) => [c.linea, new Date(c.instante).toISOString()]))
  const desde = Object.values(cortes).sort()[0] ?? null
  const [abiertas, canceladas, lecturas] = await Promise.all([
    leerTodo(b, 'tn_orden', (x) => x.select(COLS).eq('status', 'open').order('tn_id')),
    desde ? leerTodo(b, 'tn_orden', (x) => x.select(COLS).eq('status', 'cancelled').gt('creada_en', desde).order('tn_id')) : [],
    b.from('tn_lectura').select('tienda, leida_en').order('leida_en', { ascending: false }).limit(1),
  ])
  const ordenes = [...abiertas, ...canceladas]
  const ids = ordenes.map((o) => o.tn_id)
  const lineas = []
  for (let i = 0; i < ids.length; i += 200) {
    lineas.push(...await leerTodo(b, 'tn_orden_linea', (x) => x.select('tienda, tn_id, variant_id, sku, cantidad').in('tn_id', ids.slice(i, i + 200)).order('tn_id').order('linea_id')))
  }
  // 🩱 Los conjuntos de TN (motor sql/093): la bikini aparta cada pieza. Sin poder leerlos ⛔ se sigue callado: contaría «sin variante».
  const kits = await leerTodo(b, 'tn_kit_pieza', (x) => x.select('variant_id, n, product_id, size_id, cantidad').order('variant_id').order('n'))
  // El libro de los CANCELADOS (en bolsas) y de los ABIERTOS de después del corte (Bruno 9-dic: lo escaneado en Logística ya
  // salió del estante y deja de reservarse).
  let netos = [], sinBolsas
  const post = (o) => cortes[o.tienda] && Date.parse(o.creada_en) > Date.parse(cortes[o.tienda])
  const idsCanc = [...canceladas, ...abiertas.filter(post)].map((o) => String(o.tn_id))
  for (let i = 0; i < idsCanc.length; i += 200) {
    const { data, error } = await b.from('tn_pedido_libro').select('tienda, tn_id, product_id, size_id, neto').in('tn_id', idsCanc.slice(i, i + 200))
    if (error) { sinBolsas = true; netos = []; break }
    netos.push(...(data || []))
  }
  const [lectura] = lecturas.data || []
  return { ordenes, lineas, netos, cortes, kits, leidaEn: lectura?.leida_en ?? null, ...(sinBolsas ? { sinBolsas } : {}) }
}

/**
 * @param {{ marca: string }} p
 * @param {{ conMotor: Function, pedidosParaStock: Function, leerInventario?: Function, leerOnline?: Function }} deps
 */
export async function listaDeStock({ marca }, deps) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Todavía no disponible.' }
  const leido = deps.conMotor(marca, 'El stock de Areben Gestión', (pg) => libroSumado(pg, marca))
  const [libro, inventario, pedidos, online] = await Promise.all([
    leido,
    (deps.leerInventario ?? leerInventario)(marca),
    deps.pedidosParaStock({ marca }),
    // «Exclusivo online» (Zattia), sólo si hay pedidos cancelados. Es un aviso: si ⛔ se puede leer, ninguno.
    leido.then((l) => (marca === 'zattia' && l.pedidosCancelados?.length ? (deps.leerOnline ?? leerOnline)() : null)).catch(() => null),
  ])
  if (libro.status) return libro
  const tn = reservaDePedidos({ ...pedidos, inventario, resueltos: libro.resueltos })
  const { enBolsas, sinVariante, sinVariantePorTienda } = tn
  const reservado = conApartadoMayorista(tn.reservado, libro.mayorista)
  const depositos = depositosALaVista(marca, libro.ubicaciones)
  return {
    filas: armarFilasStock({ marca, depositos, niveles: libro.niveles, ultimos: libro.ultimos, inventario, reservado, enBolsas }),
    pedidosCancelados: conNombres(libro.pedidosCancelados, inventario, online),
    aRecibir: ventasConNombres(libro.aRecibir, inventario),
    depositos,
    libroHasta: libro.hasta,
    pedidosLeidosEn: pedidos.leidaEn ?? null,
    pedidos: pedidos.ordenes.length,
    sinVariante,
    // El aviso es de la tienda que se mira (30-oct): cada pedido sabe de qué tienda es.
    sinVariantePorTienda,
    ...(pedidos.sinBolsas ? { sinBolsas: true } : {}),
  }
}

/** Los productos de cada pedido cancelado, con el nombre y la variante del espejo de GN (como la lista). */
export function conNombres(pedidos, inventario, online = null) {
  const nombre = new Map()
  for (const r of inventario) {
    const k = `${r.product_id}/${r.size_id}`
    if (!nombre.has(k)) nombre.set(k, { nombre: r.product_name ?? null, talleNombre: r.size_name ?? null })
  }
  return (pedidos || []).map((p) => ({
    ...p,
    lineas: p.lineas.map((l) => {
      const id = `${l.product_id}/${l.size_id}`
      const n = nombre.get(id)
      return { ...l, id, nombre: n?.nombre ?? l.sku ?? `Producto ${l.product_id}`, talleNombre: n?.talleNombre ?? `Variante ${l.size_id}`, online: !!online?.has(String(l.product_id)) }
    }),
  }))
}

const AL_RESOLVER = {
  YA_RESUELTO: 409, NO_EMPAQUETADO: 409, NO_ENCONTRADO: 404, ENTRADA_INVALIDA: 400, NO_CONCILIO: 409, SIN_TABLA: 409,
}

/**
 * «Pedidos cancelados» (Bruno 11-dic): Desempaquetar / No encontrado, por producto de UN pedido cancelado empaquetado. Lo hace
 * el motor (`resolverPaqueteTN`) en una transacción y queda quién y cuándo. El permiso (`desarmar`: Local y Depósito) lo frena `api/_erp.js`.
 * @param {{ body: any, usuario: string | null }} p @param {{ conMotor: Function }} deps
 */
export async function resolverPaqueteErp({ body, usuario }, deps) {
  const marca = String(body?.marca || '')
  const tienda = String(body?.tienda || '')
  if (!MARCAS.includes(marca) || !LINEAS_DE[marca].includes(tienda)) return { status: 400, error: 'Tienda inválida.' }
  if (!usuario) return { status: 400, error: 'Falta quién lo hace.' }
  return deps.conMotor(marca, 'Pedidos cancelados', async (pg) => {
    const r = await (await paquete()).resolverPaqueteTN(pg, { tienda, tn_id: String(body?.tnId ?? ''), lineas: body?.lineas, usuario })
    if (!r.ok) return { status: AL_RESOLVER[r.error.codigo] ?? 409, error: r.error.codigo === 'SIN_TABLA' ? 'Todavía no disponible.' : r.error.mensaje }
    return r
  })
}

/**
 * ERP › Stock › Movimientos: cada fila del libro del período (días argentinos, `desde`..`hasta` inclusive), con lo que
 * quedó de la prenda en ese depósito después de ella (`queda`, la suma corrida: mismo orden que la ficha) y el número y
 * quién de la venta del ERP o del ajuste que la escribió. 🔴 `detalle.caja` es el id de la CAJA, ⛔ el de la venta: se
 * cruza con `venta.origen_ref` (medido en prod 19-oct: por `venta.id` no pegaba ninguna). 🔴 Más de `TOPE_MOVS` ⇒ se cortan los más viejos y se dice.
 *
 *   GET ?recurso=erp&vista=movimientos&marca=bdi|zattia&desde=YYYY-MM-DD&hasta=YYYY-MM-DD
 */
export const TOPE_MOVS = 20000
const DIA = /^\d{4}-\d{2}-\d{2}$/

async function movimientosDelLibro(pg, r) {
  const filas = (await pg.query(`with q as (
      select m.id, m.linea, m.product_id, m.size_id, m.sku, m.barcode, m.deposito, m.cantidad, m.tipo, m.origen, m.origen_ref,
             m.ocurrido_en, m.hora_exacta, m.detalle,
             sum(m.cantidad) over (partition by m.product_id, m.size_id, m.deposito order by m.ocurrido_en, m.id)::int as queda
        from stock_movimiento m)
    select q.*, v.numero as venta_numero, v.usuario as venta_usuario, a.numero as ajuste_numero, a.creado_por as ajuste_usuario
      from q
      left join venta v on q.origen = 'caja' and v.origen = 'caja' and v.origen_ref = q.detalle->>'caja'
      left join stock_ajuste a on q.origen = 'ajuste' and a.id::text = split_part(q.origen_ref, ':', 1)
     where q.ocurrido_en >= $1 and q.ocurrido_en < $2
     order by q.ocurrido_en desc, q.id desc
     limit ${TOPE_MOVS + 1}`, [r.desde, r.hasta])).rows
  const [{ hasta } = {}] = (await pg.query('select max(ocurrido_en) as hasta from stock_movimiento')).rows
  return { filas, hasta: hasta ? new Date(hasta).toISOString() : null }
}

/**
 * @param {{ marca: string, desde: string, hasta: string }} p
 * @param {{ conMotor: Function, leerInventario?: Function }} deps
 */
export async function listaDeMovimientos({ marca, desde, hasta }, deps) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Todavía no disponible.' }
  if (!DIA.test(String(desde || '')) || !DIA.test(String(hasta || '')) || desde > hasta) return { status: 400, error: 'No se pudo: volvé a intentar.' }
  const r = rangoDeDias(desde, hasta)
  const [libro, inventario] = await Promise.all([
    deps.conMotor(marca, 'Los movimientos de Areben Gestión', (pg) => movimientosDelLibro(pg, r)),
    (deps.leerInventario ?? leerInventario)(marca),
  ])
  if (libro.status) return libro
  const nombres = new Map()
  for (const i of inventario) {
    const k = `${i.product_id}/${i.size_id}`
    if (!nombres.has(k)) nombres.set(k, { nombre: i.product_name, talleNombre: i.size_name, sku: i.sku, barcode: i.barcode })
  }
  const cortado = libro.filas.length > TOPE_MOVS
  return { filas: libro.filas.slice(0, TOPE_MOVS).map((m) => armarMovimiento(m, nombres)), desde, hasta, cortado, libroHasta: libro.hasta }
}

/**
 * ERP › Stock › Transferencias (`lib/erp/transferencias.core.js`): los armados de Reposición del monitor (`repo_armado`,
 * con su estado; por supabase-js con la clave de la marca, como `api/_repo-armado.js`) + las hechas a mano en GN que trajo
 * el libro (`origen = 'gn_foto'`). De cada armado, cuánto anotó el libro del ERP (la pata que entra), para ver si lo tiene.
 *
 *   GET ?recurso=erp&vista=transferencias&marca=bdi|zattia
 */
export const TOPE_TRANSFERENCIAS = 500

async function transferenciasDelLibro(pg) {
  const enLibro = (await pg.query(`select detalle->>'armado' as armado, sum(cantidad)::int as u from stock_movimiento
     where tipo = 'transferencia' and origen = 'repo' and cantidad > 0 group by 1`)).rows
  const aMano = (await pg.query(`select id, grupo, linea, product_id, size_id, sku, deposito, cantidad, ocurrido_en, detalle from stock_movimiento
     where tipo = 'transferencia' and origen = 'gn_foto' order by ocurrido_en desc, id desc limit 5000`)).rows
  const [{ desde } = {}] = (await pg.query('select min(ocurrido_en) as desde from stock_movimiento')).rows
  return { enLibro, aMano, desde: desde ? new Date(desde).toISOString() : null }
}

export function leerArmados(marca) {
  const { url, key } = cfgDeMarca(marca)
  return createClient(url, key).from('repo_armado')
    .select('id, store, linea, sentido, fecha, persona, estado, pedido, escaneos, faltantes, transfer, error, creado_en, cerrado_en')
    .eq('store', marca).order('creado_en', { ascending: false }).limit(TOPE_TRANSFERENCIAS)
    .then(({ data, error }) => { if (error) throw new Error(error.message); return data || [] })
}

/**
 * @param {{ marca: string }} p
 * @param {{ conMotor: Function, leerArmados?: Function }} deps
 */
export async function listaDeTransferencias({ marca }, deps) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Todavía no disponible.' }
  const [libro, armados] = await Promise.all([
    deps.conMotor(marca, 'Las transferencias de Areben Gestión', (pg) => transferenciasDelLibro(pg)),
    (deps.leerArmados ?? leerArmados)(marca),
  ])
  if (libro.status) return libro
  const enLibro = new Map(libro.enLibro.map((r) => [r.armado, r.u]))
  const grupos = new Map()
  for (const m of libro.aMano) grupos.set(m.grupo, [...(grupos.get(m.grupo) || []), m])
  const filas = [
    ...armados.map((a) => deArmado(a, marca, enLibro.get(a.id) ?? 0)),
    ...[...grupos].map(([g, movs]) => deLibro(g, movs, marca)),
  ]
  // `libroDesde`: lo transferido antes de que arrancara el libro ⛔ está en el ERP, y está bien (medido 20-oct: T-7745 del 12).
  return { filas, cortado: armados.length >= TOPE_TRANSFERENCIAS, libroDesde: libro.desde }
}

/**
 * ERP › Stock › Comparación con TN y ML (`lib/erp/comparacion.core.js`): cada variante con lo que la tienda tendría que
 * mostrar según el ERP contra `tn_variante` del motor (el stock lo pisa cada envío, que lee TN en vivo: sql/070) y GN. Mercado Libre ⛔ (ver el
 * núcleo): de ML sólo se cuenta cuántas ⛔ cerraron en la última conciliación, para mandar a Conciliación.
 *
 *   GET ?recurso=erp&vista=comparacion&marca=bdi|zattia
 */
async function tiendaNube(pg) {
  const tn = (await pg.query(`select v.tienda, v.variant_id, v.sku, v.barcode, v.stock, v.valores, p.nombre, p.publicado
    from tn_variante v left join tn_producto p on p.tienda = v.tienda and p.tn_id = v.tn_product_id
    order by v.tienda, v.tn_product_id, v.variant_id`)).rows
  const lecturas = (await pg.query('select tienda, coalesce(stock_leido_en, leida_en) as leida_en from tn_catalogo_lectura')).rows
  const [ml = {}] = (await pg.query(`select max(fecha) as fecha, count(*) filter (where fecha = (select max(fecha) from conciliacion_fila where tipo = 'stock_ml'))::int as n
    from conciliacion_fila where tipo = 'stock_ml'`)).rows
  const nombreTN = (n) => (n && typeof n === 'object' ? n.es ?? Object.values(n)[0] : n) ?? null
  const cortes = cortesDeFilas((await pg.query(SQL_CORTES)).rows)
  return {
    cortes,
    tn: tn.map((v) => ({ ...v, nombre: nombreTN(v.nombre) })),
    leidas: Object.fromEntries(lecturas.map((l) => [l.tienda, new Date(l.leida_en).toISOString()])),
    ml: ml.fecha ? { fecha: new Date(ml.fecha).toISOString().slice(0, 10), noCierran: ml.n } : null,
  }
}

/**
 * @param {{ marca: string }} p
 * @param {{ conMotor: Function, pedidosParaStock: Function, leerInventario?: Function }} deps
 */
export async function comparacionConTiendas({ marca }, deps) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Todavía no disponible.' }
  const [libro, tienda, inventario, pedidos] = await Promise.all([
    deps.conMotor(marca, 'El stock de Areben Gestión', (pg) => libroSumado(pg, marca)),
    deps.conMotor(marca, 'Lo publicado en Tienda Nube', (pg) => tiendaNube(pg)),
    (deps.leerInventario ?? leerInventario)(marca),
    deps.pedidosParaStock({ marca }),
  ])
  if (libro.status) return libro
  if (tienda.status) return tienda
  const tn = reservaDePedidos({ ...pedidos, inventario })
  const { enBolsas } = tn
  const reservado = conApartadoMayorista(tn.reservado, libro.mayorista)
  const filas = armarFilasStock({ marca, depositos: depositosALaVista(marca, libro.ubicaciones), niveles: libro.niveles, ultimos: libro.ultimos, inventario, reservado, enBolsas })
  const r = armarComparacion({ marca, filas, inventario, tn: tienda.tn, cortes: tienda.cortes })
  return { filas: r.filas, sinLimite: r.sinLimite, tnLeidas: tienda.leidas, ml: tienda.ml, libroHasta: libro.hasta, pedidosLeidosEn: pedidos.leidaEn ?? null }
}
