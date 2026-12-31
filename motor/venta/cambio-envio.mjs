/**
 * EL CAMBIO CON ENVÍO (Bruno 14/17-dic, Tablero 2557; sql/106): la clienta ya tiene el producto y se le manda otro.
 *
 * Esta es la PRECARGA (parte 2 de 8): separa la unidad nueva y deja dicho qué se cambia. La plata la lleva `cambio-envio-plata.mjs` (parte 3,
 * sql/107); la etiqueta, el envío a Logística y el cierre —ahí se mueve el libro y se escribe el gasto—, `cambio-envio-cierre.mjs` (parte 4, sql/108).
 *
 * 🔑 La unidad se APARTA como la del pedido mayorista: `apartadoPorCambiosDe` la resta del Disponible, de lo que se publica en Tienda Nube
 * y de lo que ve el catálogo mayorista. Cancelar la suelta sin escribir nada en el libro.
 * 🔑 El mismo producto ⛔ se cambia dos veces: con uno en curso la Caja lo rechaza (`registrarCambio`, `CAMBIO_EN_CURSO`) y acá se rechaza lo
 * que la Caja ya cambió. Los dos bloquean la fila de la venta ⇒ dos a la vez se ordenan.
 */
import { randomUUID } from 'node:crypto'
import { apartadoMayoristaDe, hayCambioEnvio } from '../pedido/apartado.mjs'
import { cargarEnBolsas, otrasDelReparto, reservadoOnlineDe } from '../tn/armado.mjs'
import { DEPOSITOS_TN } from '../tn/stock.mjs'
import { DEPOSITO_ONLINE } from '../tn/venta.mjs'
import { anotar, sobre, soltarPlata } from './cambio-envio-plata.mjs'
import { fallaParaSalir, reabrirFalla, resolverFalla } from './falla-salida.mjs'
import { esFalla, frenoRetorno, leerDestino, leerPrecarga, leerSeguimiento, MARCAS_RETIRO, MOTIVO_FALLA, MOTIVO_REDESPACHO, MOTIVOS_DE_REDESPACHO, plataDelCambio, pctDeLaCompra } from './cambio-envio.core.mjs'
import { abrirReclamo } from './reclamo-tercero.mjs'
import { RETIRA } from './cambio-retiro.mjs'
import { recepcionesDe } from '../posventa/recepcion.mjs'

/** Por marca, los retornos, el más común primero. BDI abre los tres (Bruno 18-dic: si la funda vuelve, se recibe igual). Cuándo va cada uno: `frenoRetorno`. */
export const CAMINOS_DE = { bdi: ['novuelve', 'inversa', 'primero'], zattia: ['inversa', 'primero', 'novuelve'], stunned: ['inversa', 'primero', 'novuelve'] }
export const TRANSPORTES = ['Correo Argentino', 'Andreani']
/** «Falla» entra sólo desde una falla aceptada (parte 6c, `falla_id`): ⛔ se elige en la ventana común. */
export const MOTIVOS = ['Variante', 'No le gustó', 'Otro']
const MAX_LINEAS = 30
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const q = async (db, sql, p = []) => (db.q ? db.q(sql, p) : (await db.query(sql, p)).rows)
const falla = (codigo, mensaje, campo) => ({ ok: false, error: { codigo, mensaje, ...(campo ? { campo } : {}) } })
const pesos = (x) => Math.round(Number(x) * 100) / 100
const texto = (x) => String(x ?? '').trim()
const entero = (x) => Number.isSafeInteger(Number(x)) && Number(x) > 0

export async function enTransaccion(db, fn) {
  await db.query('begin')
  try {
    const r = await fn()
    await db.query(r?.ok ? 'commit' : 'rollback')
    return r
  } catch (e) {
    await db.query('rollback').catch(() => {})
    throw e
  }
}

/**
 * Lo que se puede prometer, por 'pid:sid': el Físico de las ubicaciones que venden en la tienda + lo que está en bolsas − lo apartado (Tienda
 * Nube, mayoristas y otros cambios con envío). Es lo que muestra el buscador y lo que controla `crear`. En Zattia y Stunned cuentan el Local y
 * el Depósito (Bruno 18-dic: «tiene que poder elegirse todo»): sale del Local, y lo que ahí falta lo pide Reposición.
 */
export async function disponibleParaEnviar(db, marca) {
  const deposito = DEPOSITO_ONLINE[marca]
  const niveles = await q(db, 'select product_id, size_id, sum(cantidad)::int as n from stock_movimiento where linea = $1 and deposito = any($2) group by 1, 2', [marca, DEPOSITOS_TN[marca]])
  const apartado = await reservadoOnlineDe(db, marca, deposito)
  const [{ hay }] = await q(db, `select to_regclass('tn_orden') is not null as hay`)
  const bolsas = hay ? await cargarEnBolsas(db, marca) : new Map()
  const out = new Map(niveles.map((r) => [`${Number(r.product_id)}:${Number(r.size_id)}`, r.n]))
  for (const [k, n] of bolsas) out.set(k, (out.get(k) ?? 0) + n)
  for (const [k, n] of apartado) out.set(k, (out.get(k) ?? 0) - n)
  for (const d of otrasDelReparto(marca)) for (const [k, n] of await apartadoMayoristaDe(db, marca, d)) out.set(k, (out.get(k) ?? 0) - n)
  return out
}

/**
 * Guarda la precarga y separa la unidad. `e`: `{ ref, marca, venta_id, motivo, camino, transporte, envio?, destino?, usuario, detalle?,
 * precarga?, precarga_vuelta?, sale: [{ linea_id, cantidad, nombre }], entra: [{ product_id, size_id, cantidad, precio, nombre, agregado? }] }`.
 * Entra una unidad por cada una que cambia; lo de más va con `agregado`. El plazo de 30 días lo controla
 * el monitor (la fecha de entrega sale de Tienda Nube en vivo) y queda en `detalle`.
 * El REDESPACHO (motivo «Redespacho»): `redespacho: { motivo: 'no_retiro' | 'perdido' }`, camino `inversa` (Con retorno, con
 * `seguimiento_vuelta`: el código del paquete que vuelve) o `novuelve` (Sin retorno), `envio` (nuestro) y `reclamo_monto`. ⛔ lleva `entra`:
 * entra lo MISMO que sale, al precio con que se vendió (la diferencia da 0). Que el pedido ⛔ se haya entregado lo controla el monitor.
 * @param {import('pg').ClientBase} db
 */
export async function crearCambioEnvio(db, e) {
  const ref = texto(e?.ref), usuario = texto(e?.usuario), marca = texto(e?.marca)
  if (!ref) return falla('ENTRADA_INVALIDA', 'Falta la referencia del cambio', 'ref')
  if (!usuario) return falla('ENTRADA_INVALIDA', 'Falta quién lo hace', 'usuario')
  if (!UUID.test(texto(e?.venta_id))) return falla('ENTRADA_INVALIDA', 'Falta la venta', 'venta_id')
  if (!CAMINOS_DE[marca]) return falla('ENTRADA_INVALIDA', 'Falta la marca', 'marca')
  const deFalla = e.motivo === MOTIVO_FALLA, deRed = e.motivo === MOTIVO_REDESPACHO
  if (!MOTIVOS.includes(e.motivo) && !deFalla && !deRed) return falla('ENTRADA_INVALIDA', 'Falta el motivo', 'motivo')
  const red = deRed ? leerRedespacho(e) : null
  if (red?.ok === false) return red
  if (deFalla && !UUID.test(texto(e.falla_id))) return falla('ENTRADA_INVALIDA', 'Falta la falla', 'falla_id')
  // Lo que se retira en el local es una solicitud: ⛔ transporte, envío, dirección ni productos de más (la plata la cobra la Caja).
  const retira = e.camino === RETIRA
  if (retira && (!MARCAS_RETIRO.includes(marca) || deFalla || deRed)) return falla('ENTRADA_INVALIDA', 'Todavía no se puede retirar en el local', 'camino')
  if (!retira && !CAMINOS_DE[marca].includes(e.camino)) return falla('ENTRADA_INVALIDA', 'Ese retorno no corresponde', 'camino')
  if (!retira && !TRANSPORTES.includes(e.transporte)) return falla('ENTRADA_INVALIDA', 'Falta el transporte', 'transporte')
  const envio = retira || e.envio == null || e.envio === '' ? null : pesos(e.envio)
  if (envio != null && !(envio > 0 && envio < 10_000_000)) return falla('ENTRADA_INVALIDA', 'El envío no es un monto válido', 'envio')
  const d = retira || e.destino == null ? null : leerDestino(e.destino)
  if (d?.ok === false) return falla('ENTRADA_INVALIDA', `Falta ${d.falta}`, `destino.${d.campo}`)
  const sale = Array.isArray(e.sale) ? e.sale : []
  // El redespacho manda lo mismo: `entra` sale de `sale` (con el producto y el precio de la venta, más abajo).
  let entra = deRed ? [] : Array.isArray(e.entra) ? e.entra : []
  if (!sale.length || (!deRed && !entra.length) || sale.length > MAX_LINEAS || entra.length > MAX_LINEAS) return falla('ENTRADA_INVALIDA', 'Faltan los productos', 'sale')
  if (!sale.every((s) => UUID.test(texto(s?.linea_id)) && entero(s.cantidad) && texto(s.nombre))) return falla('ENTRADA_INVALIDA', 'Un producto que cambia está incompleto', 'sale')
  if (!deRed && !entra.every(lineaNuevaValida)) return falla('ENTRADA_INVALIDA', ENTRA_MAL, 'entra')
  const unidades = (l) => l.reduce((s, x) => s + Number(x.cantidad), 0)
  if (!deRed && unidades(sale) !== unidades(entra.filter((x) => !x.agregado))) return falla('ENTRADA_INVALIDA', 'Tienen que entrar tantas unidades como las que cambian', 'entra')
  if (retira && entra.some((x) => x.agregado)) return falla('ENTRADA_INVALIDA', 'Lo de más se suma en la Caja', 'entra')
  const precarga = retira ? null : leerPrecarga(e.precarga), precarga_vuelta = e.camino === 'primero' ? leerPrecarga(e.precarga_vuelta) : null
  if (!retira && texto(e.precarga) && !precarga || texto(e.precarga_vuelta) && e.camino === 'primero' && !precarga_vuelta) return falla('ENTRADA_INVALIDA', 'El código de precarga no es válido', 'precarga')
  if (!(await hayCambioEnvio(db))) return falla('FALTA_LA_TABLA', 'Todavía no disponible.')
  // Todo lo que ⛔ es «No vuelve» en BDI necesita la 121.
  const con121 = await hayVuelta(db)
  if (!con121 && (deRed || marca !== 'bdi' || e.camino !== 'novuelve' || entra.some((x) => x.agregado) || precarga)) return falla('FALTA_LA_TABLA', 'Todavía no disponible.')

  if (retira && !(await hayRetiro(db))) return falla('FALTA_LA_TABLA', 'Todavía no disponible.')

  return enTransaccion(db, async () => {
    const [v] = await q(db, 'select id::text, empresa_id, marca, numero::int, tipo, estado, origen, prueba from venta where id = $1 for update', [e.venta_id])
    if (!v || v.marca !== marca) return falla('NO_ENCONTRADA', 'Esa venta no existe')
    const [ya] = await q(db, 'select id::text, venta_id::text from cambio_envio where ref = $1', [ref])
    if (ya) return ya.venta_id === v.id ? { ok: true, ya_existia: true, cambio: await unCambio(db, ya.id) } : falla('CONFLICTO', 'Esa referencia es de otra venta', 'ref')
    if (v.estado !== 'confirmada') return falla('ANULADA', `La venta ${v.numero} está anulada`)
    if (v.origen !== 'tn' || v.tipo !== 'venta') return falla('NO_ES_DE_LA_TIENDA', `La venta ${v.numero} no es de Tienda Nube`)
    if (v.prueba) return falla('ES_DE_PRUEBA', `La venta ${v.numero} es de prueba`)
    const [otro] = await q(db, `select 1 from cambio_envio where venta_id = $1 and estado = 'en_curso'`, [v.id])
    if (otro) return falla('CAMBIO_EN_CURSO', `La venta ${v.numero} ya tiene un cambio con envío en curso`)

    // Lo que vuelve a contar: lo vendido menos lo ya cambiado o corregido (la MISMA cuenta que `registrarCambio`).
    const lineas = await q(db, `select l.id::text, l.product_id::text, l.size_id::text, l.sku, l.barcode, l.cantidad, l.importe::float,
        coalesce((select -sum(d.cantidad) from venta_linea d join venta c on c.id = d.venta_id where d.linea_origen_id = l.id and c.estado = 'confirmada'), 0)::int as cambiado
      from venta_linea l where l.venta_id = $1 and l.cantidad > 0`, [v.id])
    const pedido = new Map()
    const filas = []
    for (const [i, s] of sale.entries()) {
      const l = lineas.find((x) => x.id === s.linea_id.toLowerCase())
      if (!l) return falla('NO_ENCONTRADA', 'Ese producto no es de la venta', `sale[${i}].linea_id`)
      const van = (pedido.get(l.id) ?? 0) + Number(s.cantidad)
      if (van + l.cambiado > l.cantidad) return falla('DEVUELVE_DE_MAS', `${texto(s.nombre)} ya se cambió`, `sale[${i}]`)
      pedido.set(l.id, van)
      filas.push({ lado: 'sale', n: i + 1, venta_linea_id: l.id, product_id: l.product_id, size_id: l.size_id, sku: l.sku, barcode: l.barcode, nombre: texto(s.nombre), cantidad: Number(s.cantidad), precio: pesos(l.importe / l.cantidad) })
    }

    // Enviar otro de una FALLA (parte 6c): la falla aceptada, de esta venta, y lo que cambia es lo que tiene la falla.
    let deLaFalla = null
    if (deFalla) {
      const r = await fallaParaSalir(db, { falla_id: e.falla_id, venta_id: v.id, sale: filas.map((x) => ({ linea_id: x.venta_linea_id, cantidad: x.cantidad })) })
      if (!r.ok) return r
      const vuelve = marca === 'bdi' ? false : r.vuelve
      if (vuelve === false && e.camino !== 'novuelve') return falla('RETORNO', 'En esta falla el producto no vuelve.', 'camino')
      if (vuelve === true && e.camino === 'novuelve') return falla('RETORNO', 'En esta falla el producto vuelve.', 'camino')
      if (!r.ok) return r
      deLaFalla = r
    }
    if (deRed) entra = filas.map((f) => ({ product_id: f.product_id, size_id: f.size_id, cantidad: f.cantidad, precio: f.precio, nombre: f.nombre }))
    const detalle = deFalla ? { ...(e.detalle ?? {}), falla: { id: deLaFalla.id, bonifica: !!e.bonifica } } : deRed ? { ...(e.detalle ?? {}), redespacho: { motivo: red.motivo } } : e.detalle
    const freno = retira ? null : frenoRetorno({ marca, camino: e.camino, transporte: e.transporte, envio, sale: filas, motivo: e.motivo, detalle })
    if (freno) return falla('RETORNO', freno, 'camino')
    const nuevas = await separar(db, v, entra)
    if (!nuevas.ok) return nuevas
    filas.push(...nuevas.filas)

    const id = randomUUID()
    // El que se retira lleva su número desde ya: con ése lo pide Reposición y lo abre la Caja.
    await q(db, `insert into cambio_envio (id, empresa_id, marca, venta_id, motivo, camino, transporte, envio, direccion, deposito, detalle, ref, prueba, usuario${retira ? ', numero' : ''})
      values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12, $13, $14${retira ? `, nextval('cambio_envio_numero_seq')` : ''})`,
    [id, v.empresa_id, marca, v.id, e.motivo, e.camino, retira ? null : e.transporte, envio, d?.texto ?? (retira ? null : texto(e.direccion) || null), DEPOSITO_ONLINE[marca], detalle ? JSON.stringify(detalle) : null, ref, v.prueba, usuario])
    if (deLaFalla) await resolverFalla(db, deLaFalla, { respuesta: 'enviar', detalle: { cambio_id: id, bonifica: !!e.bonifica }, ref: `cambio:${ref}`, usuario })
    // `destino` es de la 108: sin ella queda la dirección escrita en `direccion`.
    if (d && await tieneDestino(db)) await q(db, 'update cambio_envio set destino = $2::jsonb where id = $1', [id, JSON.stringify(d.destino)])
    if (precarga || precarga_vuelta) await q(db, 'update cambio_envio set precarga = $2, precarga_vuelta = $3 where id = $1', [id, precarga, precarga_vuelta])
    await guardarLineas(db, id, filas)
    // Si ya hay libre en el local ⛔ lo trae nadie: está desde ahora.
    if (retira) await marcarEnLocal(db, { marca, usuario })
    if (deRed) {
      if (red.seguimiento_vuelta) await q(db, 'update cambio_envio set seguimiento_vuelta = $2 where id = $1', [id, red.seguimiento_vuelta])
      // El reclamo se abre SIEMPRE (Bruno 21-dic) y lo sigue Administración.
      await abrirReclamo(db, { empresa_id: v.empresa_id, marca, venta_id: v.id, cambio_id: id, monto: red.reclamo_monto, ref: `redespacho:${ref}`, prueba: v.prueba, usuario })
    }
    return { ok: true, cambio: await unCambio(db, id) }
  })
}

const ENTRA_MAL = 'Un producto nuevo está incompleto'

/** Lo propio del redespacho, controlado. */
function leerRedespacho(e) {
  const motivo = texto(e.redespacho?.motivo)
  if (!MOTIVOS_DE_REDESPACHO[motivo]) return falla('ENTRADA_INVALIDA', 'Falta el motivo del redespacho', 'redespacho.motivo')
  if (!['inversa', 'novuelve'].includes(e.camino)) return falla('ENTRADA_INVALIDA', 'Falta si vuelve', 'camino')
  if (e.envio == null || e.envio === '') return falla('ENTRADA_INVALIDA', 'Falta el envío', 'envio')
  const seguimiento_vuelta = e.camino === 'inversa' ? leerSeguimiento(e.seguimiento_vuelta) : null
  if (e.camino === 'inversa' && !seguimiento_vuelta) return falla('ENTRADA_INVALIDA', 'Falta el código de seguimiento del que vuelve', 'seguimiento_vuelta')
  const m = e.reclamo_monto
  if (m == null || m === '' || !(Number(m) >= 0 && Number(m) < 100_000_000)) return falla('ENTRADA_INVALIDA', 'Falta el monto del reclamo', 'reclamo_monto')
  return { ok: true, motivo, seguimiento_vuelta, reclamo_monto: pesos(m) }
}
const lineaNuevaValida = (x) => entero(x?.product_id) && entero(x.size_id) && entero(x.cantidad) && Number(x.precio) >= 0 && x.precio != null && !!texto(x.nombre)

/** Controla que lo nuevo sea de la marca y que haya, y arma sus renglones. Adentro de la transacción: dos a la vez ⛔ separan la misma última unidad. */
async function separar(db, v, entra, desde = 0) {
  await q(db, 'select pg_advisory_xact_lock(hashtext($1))', [`cambio-envio:${v.marca}`])
  const variantes = await q(db, `select va.product_id::text, va.size_id::text, va.sku, va.barcode from variante va join producto p on p.empresa_id = va.empresa_id and p.id = va.product_id
    where va.empresa_id = $1 and p.marca = $2 and coalesce(to_jsonb(p)->>'clase', '') <> 'gift_card' and (va.product_id, va.size_id) in (select * from unnest($3::bigint[], $4::bigint[]))`,
  [v.empresa_id, v.marca, entra.map((x) => x.product_id), entra.map((x) => x.size_id)])
  const hay = await disponibleParaEnviar(db, v.marca), filas = []
  for (const [i, x] of entra.entries()) {
    const va = variantes.find((y) => y.product_id === String(x.product_id) && y.size_id === String(x.size_id))
    if (!va) return falla('NO_ENCONTRADA', `${texto(x.nombre)} no es de esta marca`, `entra[${i}]`)
    const k = `${Number(x.product_id)}:${Number(x.size_id)}`, queda = (hay.get(k) ?? 0) - Number(x.cantidad)
    if (queda < 0) return falla('SIN_STOCK', `${texto(x.nombre)} se quedó sin stock`, `entra[${i}]`)
    hay.set(k, queda)
    filas.push({ lado: 'entra', n: desde + i + 1, venta_linea_id: null, product_id: va.product_id, size_id: va.size_id, sku: va.sku, barcode: va.barcode, nombre: texto(x.nombre), cantidad: Number(x.cantidad), precio: pesos(x.precio), ...(x.agregado ? { agregado: true } : {}) })
  }
  return { ok: true, filas }
}
async function guardarLineas(db, id, filas) {
  await q(db, `insert into cambio_envio_linea (cambio_id, n, lado, venta_linea_id, product_id, size_id, sku, barcode, nombre, cantidad, precio)
    select $1, n, lado, venta_linea_id, product_id, size_id, sku, barcode, nombre, cantidad, precio
    from jsonb_to_recordset($2::jsonb) as x(n int, lado text, venta_linea_id uuid, product_id bigint, size_id bigint, sku text, barcode text, nombre text, cantidad int, precio numeric)`, [id, JSON.stringify(filas)])
  const deMas = filas.filter((f) => f.agregado).map((f) => f.n)
  if (deMas.length) await q(db, `update cambio_envio_linea set agregado = true where cambio_id = $1 and lado = 'entra' and n = any($2::int[])`, [id, deMas])
}

/** ¿La base tiene la 132 («Retira en el local»)? */
export const hayRetiro = async (db) => (await q(db, `select exists (select 1 from information_schema.columns where table_schema = current_schema() and table_name = 'cambio_envio' and column_name = 'en_local_en') as hay`))[0].hay

/**
 * «RETIRA EN EL LOCAL»: marca las solicitudes que YA están en el local; desde ahí corren los 7 días. Se llama al pedirla y cada vez que entra stock al
 * local (la transferencia de Reposición). Repetible: la que quedó sin marcar la toma la vuelta siguiente.
 * Está cuando el local cubre TODO lo reservado de esa variante (pedidos de Tienda Nube y solicitudes); si falta alguna unidad, esperan las últimas en
 * pedirse. `llegaron` ('pid:sid' → unidades de esta transferencia): si cubre todo lo reservado, llegó aunque el libro del local viniera en negativo.
 * @returns {Promise<{ ok: true, marcados: Array<{ id: string, numero: number }> }>}
 */
export async function marcarEnLocal(db, { marca, usuario, llegaron = new Map() }) {
  if (!MARCAS_RETIRO.includes(marca) || !(await hayCambioEnvio(db)) || !(await hayRetiro(db))) return { ok: true, marcados: [] }
  const esperan = await q(db, `select c.id::text, c.numero::int, c.prueba, (select jsonb_agg(jsonb_build_object('k', l.product_id || ':' || l.size_id, 'n', l.cantidad)) from cambio_envio_linea l where l.cambio_id = c.id and l.lado = 'entra') as lineas
    from cambio_envio c join venta v on v.id = c.venta_id
    where c.marca = $1 and c.camino = 'retira' and c.estado = 'en_curso' and c.en_local_en is null and not c.prueba and v.estado = 'confirmada' order by c.numero desc`, [marca])
  if (!esperan.length) return { ok: true, marcados: [] }
  const LOCAL = 'local', fisico = new Map((await q(db, 'select product_id, size_id, sum(cantidad)::int as n from stock_movimiento where linea = $1 and deposito = $2 group by 1, 2', [marca, LOCAL])).map((r) => [`${Number(r.product_id)}:${Number(r.size_id)}`, r.n]))
  const reservado = await reservadoOnlineDe(db, marca, LOCAL), falta = new Map(), marcados = []
  const faltan = (k) => { if (!falta.has(k)) { const r = reservado.get(k) ?? 0; falta.set(k, (llegaron.get(k) ?? 0) >= r && r > 0 ? 0 : Math.max(0, r - (fisico.get(k) ?? 0))) } return falta.get(k) }
  // De la última a la primera: la que falta se le descuenta a la más nueva.
  for (const c of esperan) {
    const sinCubrir = c.lineas.filter((l) => faltan(l.k) > 0)
    for (const l of sinCubrir) falta.set(l.k, Math.max(0, falta.get(l.k) - Number(l.n)))
    if (!sinCubrir.length) marcados.unshift(c)
  }
  const hechos = []
  for (const c of marcados) {
    const [u] = await q(db, `update cambio_envio set en_local_en = now(), actualizado_en = now() where id = $1 and en_local_en is null and estado = 'en_curso' returning id`, [c.id])
    if (!u) continue
    await q(db, `insert into cambio_envio_pago (cambio_id, que, ref, usuario, prueba) values ($1, 'en_local', 'en_local', $2, $3)`, [c.id, texto(usuario) || 'reposicion', c.prueba])
    hechos.push({ id: c.id, numero: c.numero })
  }
  return { ok: true, marcados: hechos }
}

/** ¿La base tiene la 121 (Zattia, lo que vuelve, los productos agregados)? */
export const hayVuelta = async (db) => (await q(db, `select exists (select 1 from information_schema.columns where table_schema = current_schema() and table_name = 'cambio_envio' and column_name = 'salio_en') as hay`))[0].hay

/**
 * AGREGAR productos a un cambio en curso (Bruno 18-dic): a precio de lista, en la misma cuenta, hasta «Enviar a preparar».
 * `{ id, marca, usuario, ref, entra: [{ product_id, size_id, cantidad, precio, nombre }] }`
 */
export const agregarAlCambio = (db, e) => con121(db, () => sobre(db, e, {}, async (l, x) => {
  const entra = Array.isArray(e.entra) ? e.entra : []
  if (!entra.length || !entra.every(lineaNuevaValida)) return falla('ENTRADA_INVALIDA', ENTRA_MAL, 'entra')
  if (l.c.entra.length + entra.length > MAX_LINEAS) return falla('ENTRADA_INVALIDA', `Hasta ${MAX_LINEAS} productos por cambio`, 'entra')
  const r = await separar(db, l.v, entra.map((y) => ({ ...y, agregado: true })), Math.max(...l.c.entra.map((y) => y.n)))
  if (!r.ok) return r
  await guardarLineas(db, l.c.id, r.filas)
  await tocado(db, l.c.id)
  await anotar(db, l, x, { que: 'agregado', detalle: { productos: r.filas.map(({ nombre, cantidad, precio }) => ({ nombre, cantidad, precio })) } })
  return { ok: true }
}))

/** Sacar uno agregado (`n`, su renglón), mientras ⛔ se haya cobrado. Lo que se cambia por otro ⛔ se saca: se cancela el cambio. */
export const sacarDelCambio = (db, e) => con121(db, () => sobre(db, e, {}, async (l, x) => {
  const linea = l.c.entra.find((y) => y.n === Number(e.n))
  if (!linea) return falla('NO_ENCONTRADA', 'Ese producto no está en el cambio', 'n')
  if (!linea.agregado) return falla('NO_ES_AGREGADO', 'Ese producto es el del cambio: no se saca')
  await q(db, `delete from cambio_envio_linea where cambio_id = $1 and lado = 'entra' and n = $2`, [l.c.id, linea.n])
  // ¿Lo pagado pasa lo que quedaría por pagar? Entonces ya se cobró.
  const p = (await unCambio(db, l.c.id)).plata, debe = p.diferencia?.lista ?? 0
  if (p.cubierto > debe + 0.5 || p.pagado.diferencia > (p.diferencia?.monto ?? 0) + 0.5) return falla('YA_COBRADO', 'Ya se cobró: no se puede sacar')
  await tocado(db, l.c.id)
  await anotar(db, l, x, { que: 'sacado', detalle: { productos: [{ product_id: Number(linea.product_id), size_id: Number(linea.size_id), nombre: linea.nombre, cantidad: linea.cantidad, precio: linea.precio }] } })
  return { ok: true }
}))
const con121 = async (db, fn) => ((await hayVuelta(db)) ? fn() : falla('FALTA_LA_TABLA', 'Todavía no disponible.'))
/** Tienda Nube se entera por acá: el envío puntual de stock mira `actualizado_en`. */
const tocado = (db, id) => q(db, 'update cambio_envio set actualizado_en = now() where id = $1', [id])

const tieneDestino = async (db) => (await q(db, `select exists (select 1 from information_schema.columns where table_schema = current_schema() and table_name = 'cambio_envio' and column_name = 'destino') as hay`))[0].hay

/**
 * Cancela el que está en curso: la unidad vuelve a Disponible y el producto se puede cambiar de nuevo. Cancelar dos veces da lo mismo.
 * 🔑 Con plata adentro (Bruno 17-dic) queda «Pendiente de devolución» por TODO (`cambio.plata.a_devolver`); si la diferencia a favor ya se
 * devolvió o ya se usó el saldo ⛔ se cancela. Enviado a preparar, tampoco: ⛔ vuelve atrás.
 */
export async function cancelarCambioEnvio(db, { id, marca, usuario }) {
  const quien = texto(usuario)
  if (!UUID.test(texto(id))) return falla('ENTRADA_INVALIDA', 'Falta el cambio', 'id')
  if (!quien) return falla('ENTRADA_INVALIDA', 'Falta quién lo cancela', 'usuario')
  if (!(await hayCambioEnvio(db))) return falla('FALTA_LA_TABLA', 'Todavía no disponible.')
  return enTransaccion(db, async () => {
    // Primero la VENTA y después el cambio: el mismo orden que crear, cobrar y anular (⛔ se traban entre sí).
    await q(db, 'select 1 from venta where id = (select venta_id from cambio_envio where id = $1) for update', [id])
    const [c] = await q(db, `select id::text, estado, to_jsonb(c)->>'enviado_en' as enviado_en, to_jsonb(c)->>'recibido_en' as recibido_en from cambio_envio c where id = $1 and marca = $2 for update`, [id, marca])
    const llego = c ? (await recepcionesDe(db, 'cambio', [c.id])).get(c.id).length > 0 : false
    if (!c) return falla('NO_ENCONTRADA', 'Ese cambio no existe')
    if (c.estado === 'cerrado') return falla('CERRADO', 'El cambio ya se cerró')
    if (c.estado === 'cancelado') return { ok: true, ya_existia: true, cambio: await unCambio(db, c.id) }
    if (c.enviado_en) return falla('ENVIADO', 'El pedido ya se envió a preparar')
    if (c.recibido_en || llego) return falla('YA_VOLVIO', 'El producto ya volvió')
    const plata = await soltarPlata(db, { cambio_id: c.id, usuario: quien })
    if (!plata.ok) return plata
    await q(db, `update cambio_envio set estado = 'cancelado', cancelado_por = $2, cancelado_en = now(), actualizado_en = now() where id = $1`, [c.id, quien])
    const cancelado = await unCambio(db, c.id)
    // El «Enviar otro» de una falla: la falla vuelve a esperar la respuesta (se puede elegir otra salida).
    if (esFalla(cancelado)) await reabrirFalla(db, cancelado.detalle.falla.id, { respuesta: 'enviar', detalle: { cambio_cancelado: c.id }, ref: `cambio-cancelado:${c.id}`, usuario: quien })
    return { ok: true, cambio: cancelado }
  })
}

// `forma` y lo de la 108 y la 121 salen por `to_jsonb`: en una base sin ellas la columna ⛔ está y da null (el código llega antes que la migración).
const SQL_CAMBIOS = `select c.id::text, c.venta_id::text, c.marca, c.estado, c.motivo, c.camino, c.transporte, c.envio::float, c.direccion, c.deposito, c.detalle, c.usuario,
    c.creado_en, c.cancelado_por, c.cancelado_en, to_jsonb(c)->>'forma' as forma,
    (to_jsonb(c)->>'numero')::int as numero, to_jsonb(c)->>'seguimiento' as seguimiento, nullif(to_jsonb(c)->'destino', 'null') as destino, to_jsonb(c)->>'enviado_por' as enviado_por,
    (to_jsonb(c)->>'enviado_en')::timestamptz as enviado_en, (to_jsonb(c)->>'preparado_en')::timestamptz as preparado_en, (to_jsonb(c)->>'cerrado_en')::timestamptz as cerrado_en,
    to_jsonb(c)->>'venta_cambio_id' as venta_cambio_id, (to_jsonb(c)->>'salio_en')::timestamptz as salio_en,
    (to_jsonb(c)->>'en_local_en')::timestamptz as en_local_en, to_jsonb(c)->>'precarga' as precarga, to_jsonb(c)->>'precarga_vuelta' as precarga_vuelta, to_jsonb(c)->>'etiqueta_url' as etiqueta_url,
    to_jsonb(c)->>'seguimiento_vuelta' as seguimiento_vuelta, to_jsonb(c)->>'etiqueta_vuelta_url' as etiqueta_vuelta_url, (to_jsonb(c)->>'vuelta_desde')::timestamptz as vuelta_desde,
    (to_jsonb(c)->>'recibido_en')::timestamptz as recibido_en, to_jsonb(c)->>'recibido_por' as recibido_por, to_jsonb(c)->>'recibido_deposito' as recibido_deposito, to_jsonb(c)->>'recibido_estado' as recibido_estado,
    (to_jsonb(c)->>'no_volvio_en')::timestamptz as no_volvio_en, to_jsonb(c)->>'no_volvio_por' as no_volvio_por,
    (select coalesce(jsonb_agg(jsonb_build_object('lado', l.lado, 'linea_id', l.venta_linea_id, 'product_id', l.product_id::text, 'size_id', l.size_id::text, 'sku', l.sku,
      'nombre', l.nombre, 'cantidad', l.cantidad, 'precio', l.precio::float, 'n', l.n, 'agregado', coalesce((to_jsonb(l)->>'agregado')::boolean, false)) order by l.lado desc, l.n), '[]') from cambio_envio_linea l where l.cambio_id = c.id) as lineas
  from cambio_envio c`
const SQL_EVENTOS = `select id::text, cambio_id::text, que, monto::float, monto_envio::float, monto_diferencia::float, monto_lista::float, cobro_id::text, mp_pago_id, pago, encargada, nota, detalle, usuario, en
  from cambio_envio_pago where cambio_id = any($1::uuid[]) order by en, id`
/** La diferencia a precio de lista: > 0 la clienta debe, < 0 le queda a favor. ⛔ lleva el envío (van separados, Bruno 14-dic). */
export function diferenciaDeLineas(lineas) {
  const suma = (lado) => lineas.filter((l) => l.lado === lado).reduce((s, l) => s + Number(l.precio) * Number(l.cantidad), 0)
  return pesos(suma('entra') - suma('sale'))
}
/** Cada cambio con sus productos, su diferencia y cómo está su plata (`plataDelCambio`). */
async function completos(db, filas) {
  if (!filas.length) return []
  const [{ hay, hay_tn }] = await q(db, `select to_regclass('cambio_envio_pago') is not null as hay, to_regclass('tn_orden') is not null as hay_tn`)
  const eventos = hay ? await q(db, SQL_EVENTOS, [filas.map((c) => c.id)]) : []
  const recibido = await recepcionesDe(db, 'cambio', filas.map((c) => c.id))
  const medios = hay_tn ? await q(db, `select v.id::text, o.medio from venta v join tn_orden o on v.origen_ref = o.tienda || ':' || o.tn_id where v.id = any($1::uuid[])`, [filas.map((c) => c.venta_id)]) : []
  return filas.map(({ lineas, ...c }) => {
    const sinLado = (lado) => lineas.filter((l) => l.lado === lado).map(({ lado: _, ...l }) => l)
    const diferencia = diferenciaDeLineas(lineas), suyos = eventos.filter((x) => x.cambio_id === c.id)
    const medio_pct = pctDeLaCompra(medios.find((m) => m.id === c.venta_id)?.medio)
    return { ...c, sale: sinLado('sale'), entra: sinLado('entra'), diferencia, plata: plataDelCambio({ ...c, diferencia, medio_pct, eventos: suyos }), eventos: suyos, recepciones: recibido.get(c.id) ?? [] }
  })
}
/** Uno, completo (dentro de la transacción del que llama, si hay). */
export const unCambio = async (db, id) => (await completos(db, await q(db, `${SQL_CAMBIOS} where c.id = $1`, [id])))[0]

/** Todos los de una venta, el más viejo primero (para la ficha y su historial). */
export async function cambiosEnvioDeVenta(db, ventaId) {
  if (!UUID.test(texto(ventaId)) || !(await hayCambioEnvio(db))) return []
  return completos(db, await q(db, `${SQL_CAMBIOS} where c.venta_id = $1 order by c.creado_en`, [ventaId]))
}

