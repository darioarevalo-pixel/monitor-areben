/**
 * El MAYORISTA de Stunned en Areben Gestión (Ventas › Mayorista; maqueta aprobada por Bruno el 28-dic): lo puro que comparten la
 * pantalla (`components/erp/mayorista/`) y su puerta (`api/_erp-mayorista.js`).
 *
 * 🔑 El DESCUENTO del pedido ⛔ existe en el motor: baja el precio de cada renglón. Para poder mostrarlo y editarlo después se guarda en
 * `pedido_mayorista.contacto.descuento` = `{ pct, precios: { 'pid:sid': precio sin descuento } }`, y al leerlo se VERIFICA contra los
 * renglones (`descuentoDe`): si alguno ⛔ da, el precio que vale es el del renglón y el descuento ⛔ se muestra.
 */
import { redondear } from '../../motor/venta/redondeo.mjs'

export const ENTREGAS = Object.freeze(['Envío', 'Retira en el local'])
export const TOPE_DESCUENTO = 99

const pesos = (x) => Math.round(Number(x) * 100) / 100
/** @param {{ product_id: number|string, size_id: number|string|null }} l */
export const claveVariante = (l) => `${Number(l.product_id)}:${Number(l.size_id)}`

/** M-0014 @param {number|string} n */
export const codigoPedido = (n) => `M-${String(n).padStart(4, '0')}`

/** El precio de un renglón con el descuento del pedido. @param {number} precio @param {number} pct */
export const conDescuento = (precio, pct) => pesos(Number(precio) * (1 - (Number(pct) || 0) / 100))

/** El descuento como entero de 0 a 99, o null si ⛔ es válido. @param {unknown} x */
export function leerDescuento(x) {
  if (x == null || x === '') return 0
  const n = Number(x)
  return Number.isInteger(n) && n >= 0 && n <= TOPE_DESCUENTO ? n : null
}

/**
 * Subtotal (sin descuento), total y unidades, con la MISMA cuenta que guarda el motor: precio por renglón con descuento, suma, redondeo
 * del canal y el envío aparte (⛔ se redondea).
 * @param {{ lineas: Array<{ cantidad: number, precio: number }>, descuento?: number, envio?: number, redondeo?: { paso: number, modo: string }|null }} p
 */
export function cuentaDelPedido({ lineas, descuento = 0, envio = 0, redondeo = null }) {
  const subtotal = pesos(lineas.reduce((s, l) => s + pesos(l.precio) * l.cantidad, 0))
  const conDesc = pesos(lineas.reduce((s, l) => s + conDescuento(l.precio, descuento) * l.cantidad, 0))
  return { subtotal, total: pesos(redondear(conDesc, redondeo) + (Number(envio) || 0)), unidades: lineas.reduce((s, l) => s + l.cantidad, 0) }
}

/**
 * El descuento guardado, verificado contra los renglones de HOY.
 * @param {any} contacto @param {Array<{ product_id: any, size_id: any, precio: any }>} lineas
 * @returns {{ pct: number, precios: Record<string, number> }} `precios` = el de cada renglón SIN descuento
 */
export function descuentoDe(contacto, lineas) {
  const d = contacto?.descuento
  const pct = leerDescuento(d?.pct)
  const vale = !!pct && lineas.every((l) => {
    const base = Number(d?.precios?.[claveVariante(l)])
    return base > 0 && Math.abs(conDescuento(base, pct) - Number(l.precio)) < 0.005
  })
  return { pct: vale ? pct : 0, precios: Object.fromEntries(lineas.map((l) => [claveVariante(l), vale ? Number(d.precios[claveVariante(l)]) : Number(l.precio)])) }
}

const FAMILIAS = [['Remeras', /^REMERA/], ['Buzos', /^BUZO/], ['Bermudas', /^BERMUDA/], ['Camperas', /^CAMPERA/]]
/** El filtro del punto de venta: por el nombre (38 de 63 productos ⛔ tienen categoría, medido 28-dic). @param {string} nombre */
export function familiaDe(nombre) {
  const n = String(nombre ?? '').trim().toUpperCase()
  return FAMILIAS.find(([, r]) => /** @type {RegExp} */ (r).test(n))?.[0] ?? 'Otros'
}

const plano = (x) => String(x ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
/** ¿El producto responde a lo escrito? Cada palabra en el nombre o en un SKU; o el código de barras entero. */
export function coincide(producto, texto) {
  const t = plano(texto).trim()
  if (!t) return true
  if (producto.variantes.some((v) => plano(v.barcode) === t)) return true
  const donde = `${plano(producto.nombre)} ${producto.variantes.map((v) => plano(v.sku)).join(' ')}`
  return t.split(/\s+/).every((w) => donde.includes(w))
}

const soloCodigo = (x) => String(x ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
/** La variante de un código escaneado (barras o SKU entero), o null. */
export function porCodigo(productos, texto) {
  const c = soloCodigo(texto)
  if (!c) return null
  for (const p of productos) for (const v of p.variantes) if (soloCodigo(v.barcode) === c || soloCodigo(v.sku) === c) return { producto: p, variante: v }
  return null
}

/** El estado que se ve. @param {{ etapa: string, zona?: string|null }} p @returns {{ texto: string, tono: 'neutral'|'info'|'success'|'danger' }} */
export function estadoDelPedido(p) {
  if (p.etapa === 'anulado') return { texto: 'Anulado', tono: 'neutral' }
  if (p.etapa === 'despachado') return { texto: 'Despachado', tono: 'success' }
  if (p.etapa === 'preparado') return p.zona === 'despacho' ? { texto: 'Preparado', tono: 'info' } : { texto: 'Pendiente de pago', tono: 'danger' }
  if (p.etapa === 'a_preparar' || p.etapa === 'en_preparacion') return { texto: 'En preparación', tono: 'info' }
  return { texto: 'Pedido', tono: 'neutral' }
}

export const PASOS = Object.freeze(['Pedido', 'En preparación', 'Preparado', 'Despachado'])
/** Cuántos pasos lleva hechos (para la barra de la ficha). @param {string} etapa */
export const pasoDe = (etapa) => (/** @type {Record<string, number>} */ ({ a_preparar: 1, en_preparacion: 1, preparado: 2, despachado: 3 }))[etapa] ?? 0

/** Cómo se ve el pago. @param {{ etapa: string, pago: string|null, cuenta?: boolean }} p */
export function pagoDelPedido(p) {
  if (p.etapa === 'anulado' || !p.pago) return null
  if (p.pago === 'pagado') return { texto: 'Pagado', tono: 'success' }
  if (p.pago === 'parcial') return { texto: 'Pagó una parte', tono: 'warning' }
  return p.cuenta ? { texto: 'Cuenta corriente', tono: 'info' } : { texto: 'Sin pagar', tono: 'danger' }
}

const vivo = (p) => p.etapa !== 'anulado'
/** Las vistas de la lista, en orden. @type {ReadonlyArray<{ key: string, label: string, de: (p: any) => boolean }>} */
export const VISTAS_PEDIDOS = Object.freeze([
  { key: 'todos', label: 'Todos', de: () => true },
  { key: 'sin-cliente', label: 'Falta el cliente', de: (p) => vivo(p) && p.sinCliente },
  { key: 'sin-pagar', label: 'Sin pagar', de: (p) => vivo(p) && p.falta > 0 },
  { key: 'sin-preparar', label: 'Sin preparar', de: (p) => vivo(p) && pasoDe(p.etapa) < 2 },
  { key: 'para-despachar', label: 'Para despachar', de: (p) => p.etapa === 'preparado' },
  { key: 'despachados', label: 'Despachados', de: (p) => p.etapa === 'despachado' },
])
