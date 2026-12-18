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
import { hayCambioEnvio } from '../pedido/apartado.mjs'
import { cargarEnBolsas, reservadoOnlineDe } from '../tn/armado.mjs'
import { DEPOSITO_ONLINE } from '../tn/venta.mjs'
import { soltarPlata } from './cambio-envio-plata.mjs'
import { leerDestino, plataDelCambio, pctDeLaCompra } from './cambio-envio.core.mjs'

/** Por marca, los caminos habilitados. BDI: ⛔ vuelve (Bruno 14-dic). Zattia entra en la parte 5. */
export const CAMINOS_DE = { bdi: ['novuelve'] }
export const TRANSPORTES = ['Correo Argentino', 'Andreani']
/** «Falla» entra con su propia parte (la 6). */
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
 * Lo que se puede prometer desde la ubicación que prepara los pedidos de la tienda, por 'pid:sid': el Físico de ahí + lo que está en
 * bolsas − lo apartado (Tienda Nube, mayoristas y otros cambios con envío). Es lo que muestra el buscador y lo que controla `crear`.
 */
export async function disponibleParaEnviar(db, marca) {
  const deposito = DEPOSITO_ONLINE[marca]
  const niveles = await q(db, 'select product_id, size_id, sum(cantidad)::int as n from stock_movimiento where linea = $1 and deposito = $2 group by 1, 2', [marca, deposito])
  const apartado = await reservadoOnlineDe(db, marca, deposito)
  const [{ hay }] = await q(db, `select to_regclass('tn_orden') is not null as hay`)
  const bolsas = hay ? await cargarEnBolsas(db, marca) : new Map()
  const out = new Map(niveles.map((r) => [`${Number(r.product_id)}:${Number(r.size_id)}`, r.n]))
  for (const [k, n] of bolsas) out.set(k, (out.get(k) ?? 0) + n)
  for (const [k, n] of apartado) out.set(k, (out.get(k) ?? 0) - n)
  return out
}

/**
 * Guarda la precarga y separa la unidad. `e`: `{ ref, marca, venta_id, motivo, camino, transporte, envio?, destino?, usuario, detalle?,
 * sale: [{ linea_id, cantidad, nombre }], entra: [{ product_id, size_id, cantidad, precio, nombre }] }`. El plazo de 30 días lo controla
 * el monitor (la fecha de entrega sale de Tienda Nube en vivo) y queda en `detalle`.
 * @param {import('pg').ClientBase} db
 */
export async function crearCambioEnvio(db, e) {
  const ref = texto(e?.ref), usuario = texto(e?.usuario), marca = texto(e?.marca)
  if (!ref) return falla('ENTRADA_INVALIDA', 'Falta la referencia del cambio', 'ref')
  if (!usuario) return falla('ENTRADA_INVALIDA', 'Falta quién lo hace', 'usuario')
  if (!UUID.test(texto(e?.venta_id))) return falla('ENTRADA_INVALIDA', 'Falta la venta', 'venta_id')
  if (!CAMINOS_DE[marca]) return falla('ENTRADA_INVALIDA', 'El cambio con envío es de BDI por ahora', 'marca')
  if (!MOTIVOS.includes(e.motivo)) return falla('ENTRADA_INVALIDA', 'Falta el motivo', 'motivo')
  if (!CAMINOS_DE[marca].includes(e.camino)) return falla('ENTRADA_INVALIDA', 'Ese retorno no corresponde', 'camino')
  if (!TRANSPORTES.includes(e.transporte)) return falla('ENTRADA_INVALIDA', 'Falta el transporte', 'transporte')
  const envio = e.envio == null || e.envio === '' ? null : pesos(e.envio)
  if (envio != null && !(envio > 0 && envio < 10_000_000)) return falla('ENTRADA_INVALIDA', 'El envío no es un monto válido', 'envio')
  const d = e.destino == null ? null : leerDestino(e.destino)
  if (d?.ok === false) return falla('ENTRADA_INVALIDA', `Falta ${d.falta}`, `destino.${d.campo}`)
  const sale = Array.isArray(e.sale) ? e.sale : [], entra = Array.isArray(e.entra) ? e.entra : []
  if (!sale.length || !entra.length || sale.length > MAX_LINEAS || entra.length > MAX_LINEAS) return falla('ENTRADA_INVALIDA', 'Faltan los productos', 'sale')
  if (!sale.every((s) => UUID.test(texto(s?.linea_id)) && entero(s.cantidad) && texto(s.nombre))) return falla('ENTRADA_INVALIDA', 'Un producto que cambia está incompleto', 'sale')
  if (!entra.every((x) => entero(x?.product_id) && entero(x.size_id) && entero(x.cantidad) && Number(x.precio) >= 0 && x.precio != null && texto(x.nombre))) return falla('ENTRADA_INVALIDA', 'Un producto nuevo está incompleto', 'entra')
  const unidades = (l) => l.reduce((s, x) => s + Number(x.cantidad), 0)
  if (unidades(sale) !== unidades(entra)) return falla('ENTRADA_INVALIDA', 'Tienen que entrar tantas unidades como las que cambian', 'entra')
  if (!(await hayCambioEnvio(db))) return falla('FALTA_LA_TABLA', 'Todavía no disponible.')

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

    // Dos cambios de la misma marca a la vez ⛔ pueden separar la misma última unidad.
    await q(db, 'select pg_advisory_xact_lock(hashtext($1))', [`cambio-envio:${marca}`])
    const variantes = await q(db, `select va.product_id::text, va.size_id::text, va.sku, va.barcode from variante va join producto p on p.empresa_id = va.empresa_id and p.id = va.product_id
      where va.empresa_id = $1 and p.marca = $2 and (va.product_id, va.size_id) in (select * from unnest($3::bigint[], $4::bigint[]))`,
    [v.empresa_id, marca, entra.map((x) => x.product_id), entra.map((x) => x.size_id)])
    const hay = await disponibleParaEnviar(db, marca)
    for (const [i, x] of entra.entries()) {
      const va = variantes.find((y) => y.product_id === String(x.product_id) && y.size_id === String(x.size_id))
      if (!va) return falla('NO_ENCONTRADA', `${texto(x.nombre)} no es de esta marca`, `entra[${i}]`)
      const k = `${Number(x.product_id)}:${Number(x.size_id)}`, queda = (hay.get(k) ?? 0) - Number(x.cantidad)
      if (queda < 0) return falla('SIN_STOCK', `${texto(x.nombre)} se quedó sin stock`, `entra[${i}]`)
      hay.set(k, queda)
      filas.push({ lado: 'entra', n: i + 1, venta_linea_id: null, product_id: va.product_id, size_id: va.size_id, sku: va.sku, barcode: va.barcode, nombre: texto(x.nombre), cantidad: Number(x.cantidad), precio: pesos(x.precio) })
    }

    const id = randomUUID()
    await q(db, `insert into cambio_envio (id, empresa_id, marca, venta_id, motivo, camino, transporte, envio, direccion, deposito, detalle, ref, prueba, usuario)
      values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12, $13, $14)`,
    [id, v.empresa_id, marca, v.id, e.motivo, e.camino, e.transporte, envio, d?.texto ?? (texto(e.direccion) || null), DEPOSITO_ONLINE[marca], e.detalle ? JSON.stringify(e.detalle) : null, ref, v.prueba, usuario])
    // `destino` es de la 108: sin ella queda la dirección escrita en `direccion`.
    if (d && await tieneDestino(db)) await q(db, 'update cambio_envio set destino = $2::jsonb where id = $1', [id, JSON.stringify(d.destino)])
    await q(db, `insert into cambio_envio_linea (cambio_id, n, lado, venta_linea_id, product_id, size_id, sku, barcode, nombre, cantidad, precio)
      select $1, n, lado, venta_linea_id, product_id, size_id, sku, barcode, nombre, cantidad, precio
      from jsonb_to_recordset($2::jsonb) as x(n int, lado text, venta_linea_id uuid, product_id bigint, size_id bigint, sku text, barcode text, nombre text, cantidad int, precio numeric)`, [id, JSON.stringify(filas)])
    return { ok: true, cambio: await unCambio(db, id) }
  })
}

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
    const [c] = await q(db, `select id::text, estado, to_jsonb(c)->>'enviado_en' as enviado_en from cambio_envio c where id = $1 and marca = $2 for update`, [id, marca])
    if (!c) return falla('NO_ENCONTRADA', 'Ese cambio no existe')
    if (c.estado === 'cerrado') return falla('CERRADO', 'El cambio ya se cerró')
    if (c.estado === 'cancelado') return { ok: true, ya_existia: true, cambio: await unCambio(db, c.id) }
    if (c.enviado_en) return falla('ENVIADO', 'El pedido ya se envió a preparar')
    const plata = await soltarPlata(db, { cambio_id: c.id, usuario: quien })
    if (!plata.ok) return plata
    await q(db, `update cambio_envio set estado = 'cancelado', cancelado_por = $2, cancelado_en = now(), actualizado_en = now() where id = $1`, [c.id, quien])
    return { ok: true, cambio: await unCambio(db, c.id) }
  })
}

// `forma` y lo de la 108 salen por `to_jsonb`: en una base sin la 107 o la 108 la columna ⛔ está y da null (el código llega antes que la migración).
const SQL_CAMBIOS = `select c.id::text, c.venta_id::text, c.marca, c.estado, c.motivo, c.camino, c.transporte, c.envio::float, c.direccion, c.deposito, c.detalle, c.usuario,
    c.creado_en, c.cancelado_por, c.cancelado_en, to_jsonb(c)->>'forma' as forma,
    (to_jsonb(c)->>'numero')::int as numero, to_jsonb(c)->>'seguimiento' as seguimiento, nullif(to_jsonb(c)->'destino', 'null') as destino, to_jsonb(c)->>'enviado_por' as enviado_por,
    (to_jsonb(c)->>'enviado_en')::timestamptz as enviado_en, (to_jsonb(c)->>'preparado_en')::timestamptz as preparado_en, (to_jsonb(c)->>'cerrado_en')::timestamptz as cerrado_en,
    to_jsonb(c)->>'venta_cambio_id' as venta_cambio_id,
    (select coalesce(jsonb_agg(jsonb_build_object('lado', l.lado, 'linea_id', l.venta_linea_id, 'product_id', l.product_id::text, 'size_id', l.size_id::text, 'sku', l.sku,
      'nombre', l.nombre, 'cantidad', l.cantidad, 'precio', l.precio::float) order by l.lado desc, l.n), '[]') from cambio_envio_linea l where l.cambio_id = c.id) as lineas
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
  const medios = hay_tn ? await q(db, `select v.id::text, o.medio from venta v join tn_orden o on v.origen_ref = o.tienda || ':' || o.tn_id where v.id = any($1::uuid[])`, [filas.map((c) => c.venta_id)]) : []
  return filas.map(({ lineas, ...c }) => {
    const sinLado = (lado) => lineas.filter((l) => l.lado === lado).map(({ lado: _, ...l }) => l)
    const diferencia = diferenciaDeLineas(lineas), suyos = eventos.filter((x) => x.cambio_id === c.id)
    const medio_pct = pctDeLaCompra(medios.find((m) => m.id === c.venta_id)?.medio)
    return { ...c, sale: sinLado('sale'), entra: sinLado('entra'), diferencia, plata: plataDelCambio({ ...c, diferencia, medio_pct, eventos: suyos }), eventos: suyos }
  })
}
/** Uno, completo (dentro de la transacción del que llama, si hay). */
export const unCambio = async (db, id) => (await completos(db, await q(db, `${SQL_CAMBIOS} where c.id = $1`, [id])))[0]

/** Todos los de una venta, el más viejo primero (para la ficha y su historial). */
export async function cambiosEnvioDeVenta(db, ventaId) {
  if (!UUID.test(texto(ventaId)) || !(await hayCambioEnvio(db))) return []
  return completos(db, await q(db, `${SQL_CAMBIOS} where c.venta_id = $1 order by c.creado_en`, [ventaId]))
}
