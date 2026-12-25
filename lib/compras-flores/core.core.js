/**
 * Compras en Flores: las reglas. JS plano porque lo importa `api/_compras-flores.js`, que corre en Node sin
 * pasar por el compilador de Next. `core.ts` lo re-exporta tipado para la pantalla.
 *
 * 🔑 El servidor y la pantalla validan con la MISMA función (`errorDeCompra`).
 * 🔑 La factura se carga en pesos o en porcentaje, y el porcentaje es siempre sobre el TOTAL QUE SE PAGA (Bruno, 25-dic-2026).
 */

export const MEDIOS = ['Efectivo', 'Transferencia', 'Cheque']
export const MODOS = ['porcentaje', 'pesos']
export const ESTADOS = ['entregada', 'pendiente', 'sin']

/** Desde qué descuento una venta es sale y ⛔ cuenta como demanda (la regla de Bruno para comprar y reponer). */
export const DESCUENTO_SALE = 0.25

const DIA = /^\d{4}-\d{2}-\d{2}$/
const suma = (a, f) => a.reduce((s, x) => s + f(x), 0)

/** Dos nombres son el mismo sin mayúsculas, acentos ni espacios de más. */
export const normal = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim()

/** `AAAA-MM-DD` + n días. */
export function masDias(dia, n) {
  const d = new Date(`${dia}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** El día de hoy en Argentina. ⛔ `toISOString()` da UTC y a las 21 cambia de día. */
export const hoyEnArgentina = (ahora = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(ahora)

/** Lo que factura el proveedor, en pesos. */
export function montoFactura(c) {
  const v = Number(c.factura_valor) || 0
  return Math.round(c.factura_modo === 'pesos' ? v : (Number(c.total) || 0) * v / 100)
}

/** Lo que factura el proveedor, en porcentaje del total que se paga. */
export const porcentajeFactura = (c) => (c.total ? Math.round(montoFactura(c) / c.total * 100) : 0)

/** El total comprado, partido en factura entregada, pendiente y sin factura. Los porcentajes suman 100. */
export function repartoDe(compras) {
  const total = suma(compras, (c) => c.total)
  const entregada = suma(compras.filter((c) => c.factura_estado === 'entregada'), montoFactura)
  const pendiente = suma(compras.filter((c) => c.factura_estado === 'pendiente'), montoFactura)
  const pct = (x) => (total ? Math.round(x / total * 100) : 0)
  const e = pct(entregada)
  const p = Math.min(pct(pendiente), 100 - e)
  return {
    total,
    entregada: { monto: entregada, pct: e },
    pendiente: { monto: pendiente, pct: p },
    sin: { monto: total - entregada - pendiente, pct: total ? 100 - e - p : 0 },
  }
}

/**
 * Pago dividido: al cambiar un monto (o el total), otro toma lo que resta. `fijo` es el que se está escribiendo.
 * Con una sola forma de pago, el monto es el total.
 */
export function repartirPago(pagos, total, fijo = -1) {
  if (!pagos.length) return []
  if (pagos.length === 1) return [{ ...pagos[0], monto: total }]
  const n = pagos.length
  const j = fijo === n - 1 ? n - 2 : n - 1
  const otros = suma(pagos.filter((_, i) => i !== j), (p) => p.monto || 0)
  return pagos.map((p, i) => (i === j ? { ...p, monto: Math.max(0, total - otros) } : p))
}

/** Cambiar entre pesos y porcentaje ⛔ cambia lo que factura: el porcentaje queda con sus decimales. */
export function cambiarModo(c, modo) {
  if (c.factura_modo === modo) return c
  let v = c.factura_valor
  if (v) v = c.total ? (modo === 'pesos' ? montoFactura(c) : v / c.total * 100) : null
  return { ...c, factura_modo: modo, factura_valor: v }
}

const positivo = (n) => typeof n === 'number' && Number.isFinite(n) && n > 0

/** El primer motivo por el que la compra ⛔ se puede guardar, o `''`. */
export function errorDeCompra(c) {
  if (!String(c?.proveedor || '').trim()) return 'Falta el proveedor.'
  if (!DIA.test(String(c.fecha || ''))) return 'Falta la fecha de la compra.'
  if (!positivo(c.total)) return 'Falta el total de la compra.'
  const pagos = Array.isArray(c.pagos) ? c.pagos : []
  if (!pagos.length || pagos.some((p) => !MEDIOS.includes(p?.medio)) || new Set(pagos.map((p) => p.medio)).size !== pagos.length) return 'Falta la forma de pago.'
  const pagado = suma(pagos, (p) => Number(p.monto) || 0)
  if (pagado > c.total) return 'Los pagos superan el total de la compra.'
  if (pagos.some((p) => !positivo(p.monto))) return 'Falta el monto de una forma de pago.'
  if (pagado !== c.total) return 'Los pagos no coinciden con el total de la compra.'
  const v = c.factura_valor
  if (v == null || typeof v !== 'number' || !Number.isFinite(v) || v < 0 || !MODOS.includes(c.factura_modo)) return 'Falta la factura.'
  if (montoFactura(c) > c.total) return 'La factura supera el total de la compra.'
  if (v > 0 && !['entregada', 'pendiente'].includes(c.factura_estado)) return 'Falta el estado de la factura: entregada o pendiente.'
  if (c.factura_para && !DIA.test(String(c.factura_para))) return 'La fecha comprometida no es válida.'
  return ''
}

/** Lo que se guarda: sin factura ⛔ hay estado que reclamar, y la fecha comprometida es sólo de una pendiente. */
export function prepararCompra(c) {
  const estado = c.factura_valor ? c.factura_estado : 'sin'
  return { ...c, proveedor: String(c.proveedor).trim(), factura_estado: estado, factura_para: estado === 'pendiente' ? c.factura_para || null : null }
}

/** Las facturas por reclamar: primero la más vencida; sin fecha comprometida, al final y por antigüedad. */
export function facturasPendientes(compras) {
  const clave = (c) => `${c.factura_para || '9999-99-99'}|${c.fecha}`
  return compras.filter((c) => c.factura_estado === 'pendiente').sort((a, b) => (clave(a) < clave(b) ? -1 : 1))
}

/** `25/12`. */
export const diaCorto = (dia) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`

/** Cuándo vence la factura comprometida. */
export function vencimientoDe(para, hoy) {
  if (!para) return { tono: 'warning', texto: 'Sin fecha comprometida' }
  const n = Math.round((Date.parse(`${para}T12:00:00Z`) - Date.parse(`${hoy}T12:00:00Z`)) / 86_400_000)
  if (n < 0) return { tono: 'danger', texto: `Vencida hace ${-n} ${n === -1 ? 'día' : 'días'}` }
  return { tono: 'warning', texto: n === 0 ? 'Vence hoy' : `Vence el ${diaCorto(para)}` }
}

export const pesos = (n) => `$ ${Math.round(Number(n) || 0).toLocaleString('es-AR')}`

/** El mensaje para reclamar la factura. Se edita antes de mandarlo. */
export const mensajeDeReclamo = (c) =>
  `Hola, ¿cómo estás? Te escribo por la compra del ${diaCorto(c.fecha)} de ${pesos(c.total)}. Me quedó pendiente la factura por ${pesos(montoFactura(c))}. ¿Me la podés mandar por acá? ¡Gracias!`

/** El link a WhatsApp. Sin número, WhatsApp deja elegir el contacto. */
export function linkDeWhatsapp(numero, texto) {
  let n = String(numero || '').replace(/\D/g, '').replace(/^0+/, '')
  if (n.length === 10) n = `549${n}`
  return `https://wa.me/${n}?text=${encodeURIComponent(texto)}`
}

/**
 * Las vendidas de cada variante en 7 y 30 días, ⛔ sin sale: el descuento se mide contra el precio de lista DE ESE DÍA
 * (online; si no hay, local). Un regalo (precio 0) ⛔ cuenta. Sin precio de lista ⛔ se puede decir que fue sale: cuenta.
 * @returns {Map<string, { v7: number, v30: number }>} por `producto|variante`
 */
export function contarVendidas(ventas, precios, hoy) {
  const historia = new Map()
  for (const p of [...precios].sort((a, b) => (a.dia < b.dia ? -1 : a.dia > b.dia ? 1 : 0))) {
    let h = historia.get(p.producto)
    if (!h) historia.set(p.producto, (h = { online: [], local: [] }))
    if (h[p.lista]) h[p.lista].push(p)
  }
  const listaDe = (producto, dia) => {
    const h = historia.get(producto)
    for (const k of ['online', 'local']) {
      const a = h?.[k]
      if (!a?.length) continue
      let r = a[0]
      for (const x of a) if (x.dia <= dia) r = x
      return Number(r.precio)
    }
    return 0
  }
  const desde7 = masDias(hoy, -6)
  const desde30 = masDias(hoy, -29)
  const m = new Map()
  for (const v of ventas) {
    const precio = Number(v.precio)
    if (!(precio > 0) || v.dia < desde30 || v.dia > hoy) continue
    const lista = listaDe(v.producto, v.dia)
    if (lista && 1 - precio / lista >= DESCUENTO_SALE) continue
    const k = `${v.producto}|${v.variante}`
    const o = m.get(k) || { v7: 0, v30: 0 }
    o.v30 += v.cantidad
    if (v.dia >= desde7) o.v7 += v.cantidad
    m.set(k, o)
  }
  return m
}

/** Lo propio ⛔ es un proveedor al que se le compra en Flores. */
const PROPIOS = new Set(['ZATTIA', 'AREBEN', 'STUNNED'])

/**
 * Los proveedores con sus productos. Une la ficha del ERP con la del PRM (por `prm_id`, por el id de Ingresos o por el
 * nombre) para tener su WhatsApp; uno que está sólo en el PRM viene sin ventas.
 */
export function armarProveedores({ proveedores, locales, productos, variantes, vendidas, stock, costos }) {
  const porPrm = new Map(locales.map((l) => [String(l.id), l]))
  const porIngresos = new Map(locales.filter((l) => l.proveedor_id_ingresos != null).map((l) => [String(l.proveedor_id_ingresos), l]))
  const porNombre = new Map(locales.map((l) => [normal(l.nombre), l]))
  const usados = new Set()

  const talles = new Map()
  for (const v of variantes) {
    if (!talles.has(v.producto)) talles.set(v.producto, [])
    talles.get(v.producto).push(v)
  }
  const susProductos = new Map()
  for (const p of productos) {
    const vs = (talles.get(p.id) || []).map((v) => {
      const k = `${p.id}|${v.variante}`
      const n = vendidas.get(k) || { v7: 0, v30: 0 }
      return { nombre: v.nombre, v7: n.v7, v30: n.v30, stock: Math.max(0, stock.get(k) || 0), activa: v.activa }
    }).filter((v) => v.stock || v.v30 || v.activa)
    const v30 = suma(vs, (v) => v.v30)
    const total = suma(vs, (v) => v.stock)
    if (!v30 && !total) continue
    const sku = (talles.get(p.id) || []).find((v) => v.sku)?.sku || null
    if (!susProductos.has(p.proveedor)) susProductos.set(p.proveedor, [])
    susProductos.get(p.proveedor).push({
      id: p.id, nombre: p.nombre, codigo: p.codigo || null, sku, v30, stock: total,
      ...(costos ? { costo: costos.get(p.id) ?? null } : {}),
      variantes: vs.map(({ nombre, v7, v30: v, stock: s }) => ({ nombre, v7, v30: v, stock: s })),
    })
  }

  const lista = []
  for (const p of proveedores) {
    const l = porPrm.get(String(p.prm_id)) || porIngresos.get(String(p.ingresos_id)) || porNombre.get(normal(p.nombre)) || null
    if (l) usados.add(l.id)
    if (PROPIOS.has(normal(p.nombre))) continue
    const suyos = (susProductos.get(String(p.id)) || []).sort((a, b) => b.v30 - a.v30 || b.stock - a.stock)
    lista.push({
      clave: `erp:${p.id}`, nombre: p.nombre, erp_id: String(p.id), local_id: l?.id ?? null, whatsapp: l?.telefono ?? null,
      v30: suma(suyos, (x) => x.v30), stock: suma(suyos, (x) => x.stock), productos: suyos,
    })
  }
  for (const l of locales) {
    if (usados.has(l.id) || l.estado === 'descartado' || PROPIOS.has(normal(l.nombre))) continue
    lista.push({ clave: `prm:${l.id}`, nombre: l.nombre, erp_id: null, local_id: l.id, whatsapp: l.telefono ?? null, v30: 0, stock: 0, productos: [] })
  }
  return lista.sort((a, b) => b.v30 - a.v30 || a.nombre.localeCompare(b.nombre, 'es'))
}

/** ¿Esta compra es de este proveedor? Uno recién cargado cambia de clave cuando entra al ERP: por eso también por nombre. */
export const esDelProveedor = (c, p) =>
  (!!c.proveedor_erp_id && c.proveedor_erp_id === p.erp_id) || (!!c.proveedor_local_id && c.proveedor_local_id === p.local_id) || normal(c.proveedor) === normal(p.nombre)
