/**
 * EL CAMBIO CON ENVÍO (Bruno 14/17-dic-2026, Tablero 2557; maqueta v13): la PRECARGA. ⛔ Archivo `_`: NO es una ruta; lo monta `api/_erp.js`,
 * que además deja pasar sólo a quien lo ve (`veCambioEnvio`) mientras está por la mitad.
 *
 *   GET  ?recurso=erp&vista=cambio-envio&marca=…&id=<venta>      lo que abre la ventana: productos que se pueden cambiar, plazo, catálogo
 *   POST { accion: 'cambio-envio-crear', marca, ventaId, motivo, camino, transporte, envio, precarga?, precarga_vuelta?, destino?: { calle, numero, … }, ref,
 *          cambios: [{ lineaId, variantId }], agregados?: [variantId], fallaId?, bonifica? }
 *          `fallaId`: el «Enviar otro» de una falla aceptada (parte 6c): motivo «Falla», el envío es nuestro y la diferencia se puede bonificar.
 *   POST { accion: 'cambio-envio-cancelar', marca, id }
 *
 * Guarda y separa la unidad el MOTOR (`motor/venta/cambio-envio.mjs`, sql/106). La plata: `api/_erp-cambio-envio-plata.js` (parte 3).
 * La etiqueta y «Enviar a preparar» van por el mismo camino que la plata (sql/108).
 * 🔑 `marca` es la BASE (bdi | zattia): la marca de verdad —Stunned vive en la de Zattia, con su tienda— la dice la venta.
 * Del navegador llegan IDs: el nombre, el precio y el plazo los vuelve a leer el servidor.
 */
import { catalogoDe, conDisponible, entranDe, nombreDeItem } from './_erp-catalogo-tn.js'
import { avisarStock, cambiosParaLaFicha, LINEAS_DE, tareaDelCambio } from './_erp-cambio-envio-plata.js'
import { favorPendiente, ofreceRetiro, plataDe, plazoDeCambio, retiroEnElLocal } from '../lib/erp/cambio-envio.core.js'
import { leerDestino } from '../motor/venta/cambio-envio.core.mjs'
import { leerHistoriaCorreo, situacionDe } from '../lib/seguimiento-envios/core.core.js'

const MOTOR = 'https://erp.arebensrl.com/api/tn-pedido-editar'
const CORREO = 'https://www.correoargentino.com.ar/sites/all/modules/custom/ca_forms/api/wsFacade.php'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ENTREGADAS = ['entregado', 'retirado']
const mal = (error, status = 400, codigo) => ({ status, error, ...(codigo ? { codigo } : {}) })

/**
 * El envío del pedido en Tienda Nube, por el MOTOR y por su id. null si ⛔ contesta: el plazo sale de lo que haya. ⛔ Por el catálogo
 * (`?orden=<número>`): busca el número página por página, y cuanto más viejo el pedido más tarda (📏 18-dic: 25 días, 4 s más).
 */
async function envioEnTN(tienda, tnId, { fetchFn = fetch, env = process.env }) {
  if (!tienda || !tnId) return null
  if (!env.ERP_LLAVE_MONITOR) { console.error('[erp] cambio-envio: falta ERP_LLAVE_MONITOR'); return null }
  try {
    const r = await fetchFn(MOTOR, { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(10_000),
      headers: { 'content-type': 'application/json', 'x-erp-llave': env.ERP_LLAVE_MONITOR }, body: JSON.stringify({ accion: 'envio', tienda, tn_id: Number(tnId) }) })
    const d = await r.json().catch(() => null)
    if (!r.ok) console.error(`[erp] cambio-envio: el pedido ${tienda} ${tnId} no se pudo leer (${r.status})`)
    return (r.ok && d?.envio) || null
  } catch (e) {
    console.error(`[erp] cambio-envio: el pedido ${tienda} ${tnId} no se pudo leer (${e?.name ?? 'error'})`)
    return null
  }
}
/** Entrega y salida según el Correo. 🔑 `situacionDe`: lo que VOLVIÓ a nosotros también dice «ENTREGADO». */
async function delCorreo(codigo, fetchFn) {
  try {
    const r = await fetchFn(CORREO, { method: 'POST', signal: AbortSignal.timeout(8000),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'X-Requested-With': 'XMLHttpRequest', 'User-Agent': 'Mozilla/5.0' }, body: `action=ecommerce&id=${encodeURIComponent(codigo)}` })
    const filas = r.ok ? leerHistoriaCorreo(await r.text()) : []
    if (!filas.length) return {}
    const sit = situacionDe(filas).situacion
    return { entregada: sit === 'entregado' ? new Date(filas[0].instante).toISOString() : null, salio: new Date(filas.at(-1).instante).toISOString(), correo: sit }
  } catch { return {} }
}

/**
 * Cuándo la recibió (📏 17-dic): en un pedido ENTREGADO, el `shipped_at` de Tienda Nube (`despachado_en`) ES la entrega. Si falta: el
 * seguimiento del Correo; si tampoco, cuándo salió (su historia, o cuándo se empaquetó).
 */
export async function fechasDe(v, deps) {
  const o = await envioEnTN(v.tienda, v.tn_id, deps)
  let entregada = o?.estado === 'delivered' || ENTREGADAS.includes(v.estado_tn) ? o?.despachado_en ?? null : null
  let salio = null, correo = null
  if (!entregada && o?.tracking && !/andreani/i.test(String(o.opcion ?? ''))) ({ entregada = null, salio = null, correo = null } = await delCorreo(o.tracking, deps.fetchFn ?? fetch))
  // `tracking` y `correo` (la situación según el Correo): los usa el REDESPACHO (`api/_erp-redespacho.js`).
  return { entregada, salio: entregada ? null : salio ?? v.empaquetada_en ?? null, envio: o?.opcion ?? null, tracking: o?.tracking ?? null, correo }
}

const SQL_VENTA = `select v.id::text, v.marca, v.numero::int, v.estado, v.total::float, v.tipo, v.origen, v.prueba, v.deposito, o.tienda, o.tn_id::text, o.numero::text as numero_tn, o.estado as estado_tn, o.envio_tipo,
    (select min(m.ocurrido_en) from stock_movimiento m where m.tipo = 'armado' and m.clave like 'tn:' || o.tienda || ':' || o.tn_id::text || ':%') as empaquetada_en
  from venta v left join tn_orden o on v.origen = 'tn' and v.origen_ref = o.tienda || ':' || o.tn_id::text where v.id = $1 and v.marca = any($2)`
const SQL_LINEAS = `select l.id::text, l.n, l.product_id::text, l.size_id::text, l.sku, (l.importe / l.cantidad)::float as precio, p.nombre as nombre_erp, va.talle,
    l.cantidad + coalesce((select sum(d.cantidad) from venta_linea d join venta c on c.id = d.venta_id where d.linea_origen_id = l.id and c.estado = 'confirmada'), 0)::int as quedan
  from venta_linea l join venta v on v.id = l.venta_id left join producto p on p.empresa_id = v.empresa_id and p.id = l.product_id
    left join variante va on va.empresa_id = v.empresa_id and va.product_id = l.product_id and va.size_id = l.size_id
  where l.venta_id = $1 and l.cantidad > 0 order by l.n`

const leerVenta = (marca, id, deps) => deps.conMotor(marca, 'Cambio con envío · venta', async (pg) => {
  const v = (await pg.query(SQL_VENTA, [id, LINEAS_DE[marca]])).rows[0]
  if (!v) return mal('La venta no existe.', 404)
  const { enCambioConEnvio } = await import('../motor/pedido/apartado.mjs')
  const lineas = (await pg.query(SQL_LINEAS, [id])).rows
  return { v, lineas, enCurso: await enCambioConEnvio(pg, lineas.map((l) => l.id)) }
})

/**
 * La venta, sus productos, el catálogo y las fechas. 🔑 TODO A LA VEZ, cada lectura con su conexión: son ~30 consultas cortas y la base de BDI
 * está lejos del servidor, así que en fila se pagaba el viaje 30 veces (📏 18-dic). `stock: false` (al guardar) ⛔ lee el disponible.
 */
export async function leerTodo(marca, id, deps, { stock }) {
  const venta = leerVenta(marca, id, deps)
  // Con una sola marca en la base ⛔ se espera a la venta para saber de qué tienda es el catálogo.
  const tienda = LINEAS_DE[marca]?.length === 1 ? Promise.resolve(LINEAS_DE[marca][0]) : venta.then((r) => r.v?.marca ?? null)
  const leer = (que, fn) => tienda.then((t) => (t ? deps.conMotor(marca, `Cambio con envío · ${que}`, async (pg) => ({ dato: await fn(pg, t) })) : {}))
  const [r, publicado, hay, fechas] = await Promise.all([
    venta,
    leer('catálogo', catalogoDe),
    stock ? leer('stock', async (pg, t) => (await import('../motor/venta/cambio-envio.mjs')).disponibleParaEnviar(pg, t)) : {},
    venta.then((x) => (x.v ? fechasDe(x.v, deps) : null)),
  ])
  const error = [r, publicado, hay].find((x) => x.status)
  if (error) return error
  const items = stock ? conDisponible(publicado.dato, hay.dato) : publicado.dato
  const porErp = new Map(items.filter((i) => i.erp).map((i) => [`${i.erp.product_id}:${i.erp.size_id}`, i]))
  // Un renglón por UNIDAD (de dos iguales puede cambiar una). El nombre, el de Tienda Nube; si ya ⛔ está publicado, el de Areben Gestión.
  const productos = r.lineas.flatMap((l) => {
    const i = porErp.get(`${l.product_id}:${l.size_id}`)
    const uno = { linea_id: l.id, sku: l.sku, precio: Number(l.precio), nombre: i?.nombre ?? l.nombre_erp ?? 'Sin nombre', valores: i?.valores ?? (l.talle ? [l.talle] : []), variant_id: i?.variant_id ?? null }
    return Array.from({ length: Math.max(0, Number(l.quedan) - (r.enCurso.get(l.id) ?? 0)) }, () => uno)
  })
  return { v: r.v, productos, items, f: fechas, ...(stock ? { hay: hay.dato } : {}) }
}

/** Por qué esta venta ⛔ se cambia con envío, o null. */
function frenoDe(v, plazo) {
  if (v.estado !== 'confirmada') return 'La venta está anulada: no se puede cambiar.'
  if (v.origen !== 'tn' || v.tipo !== 'venta' || !v.tienda) return 'La venta no es de Tienda Nube.'
  if (v.prueba) return 'Venta de prueba.'
  if (!ENTREGADAS.includes(v.estado_tn)) return 'El pedido todavía no está entregado.'
  return plazo.freno
}

/** El «Enviar otro» de una FALLA (parte 6c): su plazo es el de la falla (6 meses, se controló al registrarla), ⛔ los 30 días del cambio. */
const plazoDe = (f, deps, deFalla) => (deFalla ? { ...plazoDeCambio(f, deps.ahora?.() ?? Date.now()), freno: null } : plazoDeCambio(f, deps.ahora?.() ?? Date.now()))

export async function datosCambioEnvio({ marca, id, falla = null }, deps) {
  if (!UUID.test(String(id || ''))) return mal('Venta inválida')
  const r = await leerTodo(marca, id, deps, { stock: true })
  if (r.status) return r
  const { f } = r
  const plazo = plazoDe(f, deps, UUID.test(String(falla || '')))
  return {
    venta: { id: r.v.id, numero: r.v.numero, pedido: r.v.numero_tn, marca: r.v.marca }, entregada: f.entregada, salio: f.salio, vence: plazo.vence, freno: frenoDe(r.v, plazo),
    pideDireccion: retiroEnElLocal({ envioTipo: r.v.envio_tipo, envio: f.envio }), productos: r.productos, catalogo: r.items,
  }
}

const delMotor = (r) => mal(`${String(r.error.mensaje).replace(/\.$/, '')}.`, r.error.codigo === 'NO_ENCONTRADA' ? 404 : 409, r.error.codigo)

export async function crearCambioEnvioErp({ body, usuario }, deps) {
  const b = body ?? {}
  if (!UUID.test(String(b.ventaId || ''))) return mal('Venta inválida')
  const ref = typeof b.ref === 'string' && /^[\w:-]{8,80}$/.test(b.ref) ? b.ref : null
  if (!ref) return mal('Falta la referencia del cambio.')
  const cambios = Array.isArray(b.cambios) ? b.cambios.slice(0, 30) : []
  if (!cambios.length || !cambios.every((c) => UUID.test(String(c?.lineaId)) && /^\d{1,18}$/.test(String(c?.variantId)))) return mal('Faltan los productos.')
  const r = await leerTodo(b.marca, b.ventaId, deps, { stock: false })
  if (r.status) return r
  const { f } = r
  const deFalla = b.fallaId != null
  if (deFalla && !UUID.test(String(b.fallaId))) return mal('Falla inválida')
  const plazo = plazoDe(f, deps, deFalla)
  // Lo que se retira en el local ⛔ viaja: sin dirección, transporte, envío ni productos de más (se suman en la Caja).
  const retira = b.camino === 'retira'
  if (retira && !ofreceRetiro(r.v.marca)) return mal('Todavía no disponible.', 409)
  const pideDireccion = !retira && retiroEnElLocal({ envioTipo: r.v.envio_tipo, envio: f.envio })
  const agregados = Array.isArray(b.agregados) ? b.agregados.slice(0, 30) : []
  // Sin productos que cambiar (ya en curso, o el reintento de un pedido que sí entró) lo contesta el motor con su motivo.
  const entra = entranDe(r.items, cambios.map((c) => c.variantId)), deMas = entranDe(r.items, agregados, { agregado: true })
  if (!entra || !deMas) return mal('Ese producto no está vinculado en Areben Gestión.', 409)
  const sale = new Map()
  for (const c of cambios) {
    const p = r.productos.find((x) => x.linea_id === String(c.lineaId).toLowerCase())
    const s = sale.get(c.lineaId) ?? { linea_id: String(c.lineaId), cantidad: 0, nombre: p ? nombreDeItem(p) : 'Producto' }
    s.cantidad++; sale.set(c.lineaId, s)
  }
  const freno = frenoDe(r.v, plazo)
  if (freno) return mal(freno, 409)
  // Por campos: la etiqueta y Logística la piden así (`leerDestino`, del motor).
  const destino = pideDireccion ? leerDestino(b.destino) : null
  if (destino && !destino.ok) return mal(`Falta ${destino.falta}.`, 400, 'FALTA_DIRECCION')
  const hecho = await deps.conMotor(b.marca, 'Cambio con envío · guardar', async (pg) => {
    const { crearCambioEnvio } = await import('../motor/venta/cambio-envio.mjs')
    return crearCambioEnvio(pg, { ref, marca: r.v.marca, venta_id: b.ventaId, motivo: deFalla ? 'Falla' : b.motivo, ...(deFalla ? { falla_id: String(b.fallaId), bonifica: b.bonifica === true } : {}), camino: b.camino, transporte: retira ? null : b.transporte, envio: retira ? null : b.envio ?? null, precarga: b.precarga || null, precarga_vuelta: b.precarga_vuelta || null, destino: destino?.destino ?? null,
      usuario, detalle: { entregada: f.entregada, salio: f.salio, vence: plazo.vence }, sale: [...sale.values()], entra: [...entra, ...deMas] })
  })
  if (hecho.status) return hecho
  if (!hecho.ok) return delMotor(hecho)
  await avisarStock(r.v.marca, deps)
  return { cambio: hecho.cambio }
}

export async function cancelarCambioEnvioErp({ body, usuario }, deps) {
  const b = body ?? {}
  if (!UUID.test(String(b.id || ''))) return mal('Falta el cambio.')
  const r = await deps.conMotor(b.marca, 'Cambio con envío · cancelar', async (pg) => {
    const { cancelarCambioEnvio } = await import('../motor/venta/cambio-envio.mjs')
    const suya = (await pg.query('select marca from cambio_envio where id = $1 and marca = any($2)', [b.id, LINEAS_DE[b.marca]])).rows[0]?.marca
    const x = await cancelarCambioEnvio(pg, { id: b.id, marca: suya ?? b.marca, usuario })
    if (!x.ok) return x
    const venta = (await pg.query(`select v.numero::text as numero, v.marca, o.numero::text as pedido from venta v left join tn_orden o on v.origen_ref = o.tienda || ':' || o.tn_id where v.id = $1`, [x.cambio.venta_id])).rows[0]
    return { ...x, venta }
  })
  if (r.status) return r
  if (!r.ok) return delMotor(r)
  await avisarStock(r.venta?.marca ?? b.marca, deps)
  // Con plata adentro queda «Pendiente de devolución» por todo (Bruno 17-dic): la tarea de Administración; sin plata, se apaga la que hubiera.
  const t = r.ya_existia ? { ok: true } : await tareaDelCambio({ marca: b.marca, venta: r.venta, ventaId: r.cambio.venta_id, cambio: r.cambio, usuario }, deps)
  return { cambio: r.cambio, ...('error' in t ? { tarea: t } : {}) }
}

/** Para la ficha: los cambios con envío de la venta. Si ⛔ se pueden leer, ninguno (la ficha ⛔ se rompe). */
export async function cambiosEnvioDe({ marca, id }, deps) {
  try {
    const r = await deps.conMotor(marca, 'Cambio con envío · ficha', async (pg) => {
      return { cambios: await cambiosParaLaFicha(pg, id) }
    })
    return r.cambios ?? []
  } catch (e) {
    console.error('[erp] cambio-envio: ficha', e?.message ?? e)
    return []
  }
}

/**
 * Para la lista, por venta y sin mirar el mes: el que está en curso, el que ya salió con plata a favor sin resolver, y lo que falta devolver
 * de uno cancelado (`aDevolver`). Sin la sql/106, ninguno; sin la 107, en curso y sin plata; sin la 108, sin etiqueta ni enviados; sin la 121,
 * sin lo que vuelve.
 */
export async function cambiosEnvioEnCurso(sb) {
  const LINEAS = 'cambio_envio_linea(lado, cantidad, precio)', PLATA = 'cambio_envio_pago(que, monto, monto_envio, monto_diferencia, en)'
  const leerEstado = (estado, cols) => sb.from('cambio_envio').select(`venta_id, estado, camino, envio, ${cols}`).eq('estado', estado).eq('prueba', false).order('creado_en', { ascending: false }).limit(1000)
  // ponytail: de los que ya salieron mira los últimos 1.000; si algún día son más, filtrar por lo pendiente en la base.
  const CON_108 = `forma, seguimiento, enviado_en, preparado_en, ${LINEAS}, ${PLATA}`, VUELTA = 'numero, salio_en, recibido_en, no_volvio_en, seguimiento_vuelta, precarga, precarga_vuelta'
  let [curso, cancelados, cerrados] = await Promise.all([leerEstado('en_curso', `en_local_en, ${VUELTA}, ${CON_108}`), leerEstado('cancelado', PLATA.replace('(', '!inner(')), leerEstado('cerrado', `forma, ${LINEAS}, ${PLATA}`)])
  if (cerrados.error && !curso.error) console.error('[erp] ventas: cambios que ya salieron', cerrados.error.message)
  if (curso.error) curso = await leerEstado('en_curso', `${VUELTA}, ${CON_108}`)
  if (curso.error) curso = await leerEstado('en_curso', CON_108)
  if (curso.error) curso = await leerEstado('en_curso', `forma, ${LINEAS}, ${PLATA}`)
  if (curso.error) { curso = await leerEstado('en_curso', LINEAS); cancelados = { data: [] }; cerrados = { data: [] } }
  if (curso.error) {
    if (curso.error.code !== '42P01' && curso.error.code !== 'PGRST205') console.error('[erp] ventas: cambios con envío', curso.error.message)
    return new Map()
  }
  const eventos = (c) => [...(c.cambio_envio_pago ?? [])].sort((a, b) => Date.parse(a.en) - Date.parse(b.en))
  const armar = (c) => {
    const x = { estado: c.estado, camino: c.camino ?? 'novuelve', numero: c.numero ?? null, en_local_en: c.en_local_en ?? null, salio_en: c.salio_en ?? null, recibido_en: c.recibido_en ?? null, no_volvio_en: c.no_volvio_en ?? null,
      seguimiento_vuelta: c.seguimiento_vuelta ?? null, precarga: c.precarga ?? null, precarga_vuelta: c.precarga_vuelta ?? null, envio: c.envio == null ? null : Number(c.envio), forma: c.forma ?? null, seguimiento: c.seguimiento ?? null, enviado_en: c.enviado_en ?? null, preparado_en: c.preparado_en ?? null,
      diferencia: (c.cambio_envio_linea || []).reduce((s, l) => s + (l.lado === 'entra' ? 1 : -1) * Number(l.precio) * l.cantidad, 0) }
    // `medio_pct` (el descuento de la compra) ⛔ se lee acá: la lista mira en qué está lo que quedó a favor, ⛔ cuánto es.
    return { ...x, plata: plataDe({ ...x, eventos: eventos(c) }) }
  }
  // Si la venta tiene otro en curso, manda ése: lo del que ya salió se ve en la ficha.
  const out = new Map()
  for (const c of cerrados.data ?? []) { const x = armar(c); if (favorPendiente(x)) out.set(c.venta_id, x) }
  for (const c of curso.data) out.set(c.venta_id, armar(c))
  for (const c of cancelados.data ?? []) {
    const falta = plataDe({ estado: 'cancelado', diferencia: 0, eventos: eventos(c) }).a_devolver
    if (falta > 0) out.set(c.venta_id, { ...(out.get(c.venta_id) ?? { estado: 'cancelado' }), aDevolver: (out.get(c.venta_id)?.aDevolver ?? 0) + falta })
  }
  return out
}
