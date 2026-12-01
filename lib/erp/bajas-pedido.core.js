/**
 * Lo que BAJA en un cambio de pedido mayorista, renglón por renglón (Darío 1-dic, caso M-144).
 *
 * Con el depósito armando, el motor toma todo lo que baja como FALTANTE (ajuste «Faltante o robo») salvo lo que venga en
 * `vuelven` (`motor/pedido/venta.mjs` › `cambiarPedidoMayorista`). El panel tiene que preguntar, por cada renglón que baja,
 * si no estaba o si vuelve al estante: si no, un cliente que saca algo deja el stock de menos.
 *
 * Cuenta los sueltos (cantidad guardada − cantidad nueva) y los packs (packs que bajan × lo que lleva el pack de cada modelo).
 * @param {{
 *   lineas: Array<{ product_id: number, size_id: number|null, cantidad: number, nombre: string|null, talle: string|null }>,
 *   cantidades: Record<string, number>,
 *   enPack: Set<string>,
 *   packsAntes: Record<string, number>,
 *   packsAhora: Record<string, number>,
 *   modelosDe: (id: string) => Array<{ size_id: number, talle: string, cantidad: number }>|null,
 *   nombreDe: (id: string) => string|null,
 * }} e
 * @returns {Array<{ k: string, product_id: number, size_id: number, nombre: string, talle: string|null, cantidad: number }>}
 */
export function bajasDelCambio(e) {
  /** @type {Map<string, { k: string, product_id: number, size_id: number, nombre: string, talle: string|null, cantidad: number }>} */
  const out = new Map()
  const sumar = (product_id, size_id, nombre, talle, n) => {
    if (!(n > 0)) return
    const k = `${product_id}:${size_id}`
    const ya = out.get(k)
    if (ya) ya.cantidad += n
    else out.set(k, { k, product_id, size_id, nombre: nombre || `Producto ${product_id}`, talle: talle ?? null, cantidad: n })
  }
  for (const l of e.lineas) {
    if (l.size_id == null || e.enPack.has(String(l.product_id))) continue
    const ahora = e.cantidades[`${l.product_id}:${l.size_id}`] ?? l.cantidad
    sumar(l.product_id, l.size_id, l.nombre, l.talle, l.cantidad - ahora)
  }
  for (const [id, antes] of Object.entries(e.packsAntes)) {
    const menos = antes - (e.packsAhora[id] ?? 0)
    if (!(menos > 0)) continue
    for (const m of e.modelosDe(id) ?? []) sumar(Number(id), m.size_id, e.nombreDe(id), m.talle, menos * m.cantidad)
  }
  return [...out.values()]
}

/** ¿El depósito ya empezó? Desde ahí lo que baja es faltante salvo lo que vuelve al estante. */
export const depositoArmando = (etapa) => etapa === 'en_preparacion' || etapa === 'preparado'
