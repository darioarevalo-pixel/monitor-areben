/**
 * PEDIDOS CANCELADOS QUE QUEDARON EMPAQUETADOS — ERP › Stock › «Pedidos cancelados» (Bruno, 11-dic: diseño aprobado
 * https://claude.ai/artifact/YKagzjHydC5L26Nqws8yPt; palabras con aprobación inicial, a confirmar con Darío).
 *
 * Un pedido de Tienda Nube cancelado DESPUÉS de empaquetarse deja la prenda en el paquete (`esEnBolsasTN`): ⛔ está en el
 * Físico pero suma al Disponible. Hasta hoy sólo salía de ahí si Logística lo desarmaba; si el paquete se empaquetó en TN sin
 * pasar por Logística (o nadie lo desarmó), quedaba para siempre. Acá, por producto del pedido:
 *   · **Desempaquetar** (`desempaquetado`): vuelve al Físico del depósito elegido («Vuelve a»; por defecto de donde salió,
 *     `DEPOSITO_ONLINE`). El disponible ⛔ cambia.
 *   · **No encontrado** (`no_encontrado`): deja de contarse en el paquete y ⛔ vuelve al Físico ⇒ baja el disponible.
 * Lo guarda `tn_paquete_resuelto` (sql/098) con quién y cuándo, y el conciliador del armado (`lib/tn/armado.mjs`) escribe el
 * libro en la MISMA transacción. 🔴 Bruno 9-dic: lo que está en un paquete ⛔ se cuenta en los conteos.
 */
import { DEPOSITO_ONLINE } from './venta.mjs'
import { leerCortes } from '../llave-corte.mjs'
import { enPaqueteTN, esEnBolsasTN } from '../venta/pago-tn.mjs'
import { cargarLogistica, cargarNetos, cargarPost, cargarResueltos, comoMotor, conciliarArmadoTN } from './armado.mjs'

/** 🏁 Bruno 11-dic: el aviso salta cuando un pedido cancelado sigue empaquetado MÁS DE 1 DÍA (pestaña, Alertas y mail diario). */
export const DIAS_AVISO_PAQUETE = 1

export const ACCIONES_PAQUETE = ['desempaquetado', 'no_encontrado']

const fallo = (codigo, mensaje) => ({ ok: false, error: { codigo, mensaje } })

/**
 * Los pedidos de la tienda con algo todavía en el paquete. Puro.
 * @param {{ ordenes: any[], netos: Map<string, Map<string, number>>, resueltos: Map<string, Map<string, any>>,
 *   escaneados: Map<string, unknown>, corte: string | null, tienda: string, ahora: Date | number, clientes?: Map<string, string> }} x
 * @returns {Array<{ tn_id: string, numero: number, cliente: string | null, cancelado_en: string | null, dias: number | null,
 *   atrasado: boolean, empaquetado_en: 'logistica' | 'tienda_nube', deposito: string, lineas: Array<{ product_id: number, size_id: number, sku: string | null, unidades: number }> }>}
 */
export function pedidosEnPaquete({ ordenes, netos, resueltos, escaneados, corte, tienda, ahora, clientes = new Map() }) {
  const out = []
  for (const o of ordenes) {
    if (!esEnBolsasTN(o, { corte })) continue
    const id = String(o.tn_id)
    const res = resueltos.get(id)
    const lineas = []
    for (const [k, n] of netos.get(id) ?? []) {
      const unidades = enPaqueteTN(n, res?.get(k))
      if (!unidades) continue
      const [product_id, size_id] = k.split(':').map(Number)
      lineas.push({ product_id, size_id, sku: null, unidades })
    }
    if (!lineas.length) continue
    const cancelado = o.cancelada_en ?? o.actualizada_en ?? null
    const hace = cancelado ? Number(new Date(ahora)) - Date.parse(cancelado) : null
    out.push({
      tn_id: id, numero: Number(o.numero), cliente: clientes.get(id) ?? null,
      cancelado_en: cancelado ? new Date(cancelado).toISOString() : null,
      dias: hace == null ? null : Math.floor(hace / 86400000), atrasado: hace != null && hace > DIAS_AVISO_PAQUETE * 86400000,
      // Se escaneó en Logística ⇒ el paquete se hizo ahí; si no, se marcó empaquetado en Tienda Nube (puede ⛔ existir).
      empaquetado_en: escaneados.has(id) ? 'logistica' : 'tienda_nube',
      deposito: DEPOSITO_ONLINE[tienda], lineas,
    })
  }
  return out.sort((a, b) => String(a.cancelado_en ?? '').localeCompare(String(b.cancelado_en ?? '')))
}

/**
 * Lee de la base los pedidos con algo en el paquete (`pedidosEnPaquete`). Sin corte, vacío. Los SKU salen de la variante
 * del ERP (el monitor les pone el nombre).
 */
export async function pedidosCanceladosEnPaquete(db, tienda, { ahora = new Date() } = {}) {
  if (!DEPOSITO_ONLINE[tienda]) throw new Error(`tienda desconocida: ${tienda}`)
  const { q } = comoMotor(db)
  const corte = (await leerCortes(db))[tienda] ?? null
  if (!corte) return []
  const ordenes = await cargarPost(q, tienda, corte, null, true)
  const ids = ordenes.map((o) => String(o.tn_id))
  const { netos } = await cargarNetos(q, tienda, ids)
  const { escaneados } = await cargarLogistica(q, tienda, ids)
  const resueltos = await cargarResueltos(db, tienda, ids)
  const conCliente = ordenes.filter((o) => o.cliente_id)
  const clientes = new Map()
  if (conCliente.length) {
    for (const c of await q('select o.tn_id::text as tn_id, c.nombre from tn_orden o join cliente c on c.id = o.cliente_id where o.tienda = $1 and o.tn_id = any($2::bigint[])', [tienda, conCliente.map((o) => o.tn_id)])) clientes.set(c.tn_id, c.nombre)
  }
  const pedidos = pedidosEnPaquete({ ordenes, netos, resueltos, escaneados, corte, tienda, ahora, clientes })
  const variantes = [...new Set(pedidos.flatMap((p) => p.lineas.map((l) => `${l.product_id}:${l.size_id}`)))]
  if (variantes.length) {
    const sku = new Map((await q('select product_id, size_id, sku from variante where (product_id, size_id) in (select * from unnest($1::bigint[], $2::bigint[]))',
      [variantes.map((k) => Number(k.split(':')[0])), variantes.map((k) => Number(k.split(':')[1]))])).map((v) => [`${v.product_id}:${v.size_id}`, v.sku]))
    for (const p of pedidos) for (const l of p.lineas) l.sku = sku.get(`${l.product_id}:${l.size_id}`) ?? null
  }
  return pedidos
}

/**
 * Lee la entrada del verbo. Puro. Sin `cantidad`, la fila resuelve TODO lo que queda de esa variante en el paquete. Con
 * `cantidad` (desempaquetar ESCANEANDO, Bruno 11-dic): una variante puede venir dos veces, una por acción —lo escaneado
 * vuelve, lo que faltó es No encontrado— y entre las dos cubren lo que queda (lo controla `resolver`).
 * @returns {{ error: string } | { lineas: Array<{ product_id: number, size_id: number, accion: string, deposito: string | null, cantidad: number | null }> }}
 */
export function leerResolucion(lineas) {
  if (!Array.isArray(lineas) || !lineas.length) return { error: 'Falta elegir qué pasó con cada producto.' }
  const out = []
  const vistos = new Map()
  for (const l of lineas) {
    const product_id = Number(l?.product_id)
    const size_id = Number(l?.size_id)
    if (!Number.isInteger(product_id) || !Number.isInteger(size_id)) return { error: 'Producto inválido.' }
    if (!ACCIONES_PAQUETE.includes(l?.accion)) return { error: 'Acción inválida.' }
    const cantidad = l?.cantidad == null ? null : Number(l.cantidad)
    if (cantidad != null && !(Number.isInteger(cantidad) && cantidad > 0)) return { error: 'Cantidad inválida.' }
    const k = `${product_id}:${size_id}`
    const antes = vistos.get(k)
    // Dos veces la misma variante: sólo partida (una por acción) y las dos con cantidad.
    if (antes && (antes.accion === l.accion || antes.cantidad == null || cantidad == null)) return { error: 'Hay un producto repetido.' }
    const deposito = l.accion === 'desempaquetado' ? String(l.deposito || '') : null
    if (l.accion === 'desempaquetado' && !deposito) return { error: 'Falta a qué depósito vuelve.' }
    const x = { product_id, size_id, accion: l.accion, deposito, cantidad }
    vistos.set(k, x)
    out.push(x)
  }
  return { lineas: out }
}

/**
 * Resuelve el paquete de UN pedido cancelado: guarda lo elegido por producto y concilia el libro, en UNA transacción.
 * `db` es un cliente pg (el de `conMotor`): la transacción vive en esa conexión.
 * @param {{ tienda: string, tn_id: string | number, lineas: any[], usuario: string, ahora?: Date }} p
 * @returns {Promise<{ ok: true, numero: number, desempaquetadas: number, no_encontradas: number, movimientos: number } | { ok: false, error: { codigo: string, mensaje: string } }>}
 */
export async function resolverPaqueteTN(db, { tienda, tn_id, lineas, usuario, ahora = new Date() }) {
  if (typeof db?.query !== 'function') throw new Error('resolverPaqueteTN: hace falta un cliente pg (la transacción)')
  if (!DEPOSITO_ONLINE[tienda]) return fallo('ENTRADA_INVALIDA', `Tienda desconocida: ${tienda}`)
  if (!usuario) return fallo('ENTRADA_INVALIDA', 'Falta quién lo hace.')
  if (!/^\d+$/.test(String(tn_id ?? ''))) return fallo('ENTRADA_INVALIDA', 'Pedido inválido.')
  const e = leerResolucion(lineas)
  if (e.error) return fallo('ENTRADA_INVALIDA', e.error)
  const q = async (s, p = []) => (await db.query(s, p)).rows
  await db.query('begin')
  try {
    const r = await resolver(db, q, { tienda, id: String(tn_id), lineas: e.lineas, usuario, ahora })
    await db.query(r.ok ? 'commit' : 'rollback')
    return r
  } catch (err) {
    await db.query('rollback').catch(() => {})
    if (err?.code === '42P01') return fallo('SIN_TABLA', 'Falta la migración 098 en la base del motor.')
    // Partido (una variante con las dos acciones) en una base con la clave vieja de la 098: falta la 099.
    if (err?.code === '23505' && err?.constraint === 'tn_paquete_resuelto_pkey') return fallo('SIN_TABLA', 'Falta la migración 099 en la base del motor.')
    throw err
  }
}

async function resolver(db, q, { tienda, id, lineas, usuario, ahora }) {
  const [{ hay }] = await q(`select to_regclass('public.tn_paquete_resuelto') is not null as hay`)
  if (!hay) return fallo('SIN_TABLA', 'Falta la migración 098 en la base del motor.')
  // El pedido se traba: dos personas resolviendo el mismo paquete a la vez ⛔ lo resuelven dos veces.
  const [o] = await q('select * from tn_orden where tienda = $1 and tn_id = $2 for update', [tienda, id])
  if (!o) return fallo('NO_ENCONTRADO', 'Ese pedido no existe.')
  const corte = (await leerCortes(db))[tienda] ?? null
  if (!esEnBolsasTN(o, { corte })) return fallo('NO_EMPAQUETADO', `Tienda Nube ${o.numero} no es un pedido cancelado empaquetado.`)
  const { netos } = await cargarNetos(q, tienda, [id])
  const res = (await cargarResueltos(db, tienda, [id])).get(id)
  const neto = netos.get(id) ?? new Map()
  const pedidas = new Map()
  for (const l of lineas) {
    const k = `${l.product_id}:${l.size_id}`
    const queda = enPaqueteTN(neto.get(k), res?.get(k))
    if (!queda) return fallo('YA_RESUELTO', `Tienda Nube ${o.numero}: ese producto ya no está en el paquete. Actualizá.`)
    if (l.cantidad == null) l.cantidad = queda
    pedidas.set(k, { queda, n: (pedidas.get(k)?.n ?? 0) + l.cantidad })
    if (l.deposito) {
      const [d] = await q('select 1 from deposito where marca = $1 and id = $2 and activo and vende', [tienda, l.deposito])
      if (!d) return fallo('ENTRADA_INVALIDA', 'Ese depósito no existe o está desactivado.')
    }
  }
  // Con cantidades, entre lo que vuelve y lo No encontrado se cubre EXACTO lo que queda en el paquete (⛔ a medias ni de más).
  for (const { queda, n } of pedidas.values()) {
    if (n !== queda) return fallo('YA_RESUELTO', `Tienda Nube ${o.numero}: las cantidades no coinciden con lo que queda en el paquete. Actualizá.`)
  }
  const [m] = await q('select empresa_id from marca where id = $1', [tienda])
  if (!m) return fallo('ENTRADA_INVALIDA', `Falta la marca ${tienda} en la base.`)
  await q(`insert into tn_paquete_resuelto (empresa_id, tienda, tn_id, product_id, size_id, cantidad, accion, deposito, usuario, en)
    select $1, $2, $3, x.product_id, x.size_id, x.cantidad, x.accion, x.deposito, $5, $6
      from jsonb_to_recordset($4::jsonb) as x(product_id bigint, size_id bigint, cantidad int, accion text, deposito text)`,
  [m.empresa_id, tienda, id, JSON.stringify(lineas), usuario, new Date(ahora).toISOString()])
  const a = await conciliarArmadoTN(db, tienda, { tnIds: [id], ahora })
  const desempaquetadas = lineas.filter((l) => l.accion === 'desempaquetado').reduce((s, l) => s + l.cantidad, 0)
  const vueltas = a.movimientos.filter((x) => x.detalle?.motivo === 'desempaquetado').reduce((s, x) => s + x.cantidad, 0)
  // 🔴 Lo desempaquetado TIENE que volver al libro ahora: si el conciliador ⛔ lo escribió, ⛔ se guarda nada.
  if (vueltas !== desempaquetadas || a.escritos !== a.movimientos.length) return fallo('NO_CONCILIO', `Tienda Nube ${o.numero}: el stock no se pudo devolver. No se guardó nada.`)
  return { ok: true, numero: Number(o.numero), desempaquetadas, no_encontradas: lineas.filter((l) => l.accion === 'no_encontrado').reduce((s, l) => s + l.cantidad, 0), movimientos: a.escritos }
}
