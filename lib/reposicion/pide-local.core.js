// Reposición › Pedir (Bruno, 30-dic-2026): lo que el Local pide a mano para la próxima reposición. Puro: lo usan la pantalla y
// (cuando se programe) el servidor.
//
// - El motivo es OBLIGATORIO en los productos. Si es de Tienda Nube, también el N° de orden. En los insumos es opcional.
// - Mismo producto y MISMA orden que ya sale ⇒ ⛔ se repite. OTRA orden ⇒ se mandan los dos: «tapa algún problema de stock».
// - Sin stock en el Depósito se puede pedir igual: queda esperando y sale cuando entra.

export const MOTIVO_TN = 'tienda-nube'
const ACTIVOS = ['pendiente', 'para_preparar']

/** Qué falta para poder pedir un renglón, o `null`. @param {{ tipo?: string, motivo?: string | null, nro?: string | number | null, texto?: string | null }} x */
export function faltaMotivo(x) {
  if (x.tipo === 'insumo') return null
  if (!x.motivo) return 'Falta el motivo'
  if (x.motivo === MOTIVO_TN) return Number(x.nro) > 0 ? null : 'Falta el N° de orden'
  return String(x.texto || '').trim() ? null : 'Falta el motivo'
}

/**
 * Cuántas de lo pedido ya salen en la lista calculada: con orden, sólo las de ESA orden; sin orden, cualquiera.
 * 🔑 `numeros` son TODOS los pedidos web de la variante: el renglón sólo guarda el número en los Exclusivo online.
 */
export function yaSale(p, linea, numeros = []) {
  if (!linea) return 0
  if (!p.nro) return linea.cant
  const de = (xs) => (xs || []).filter((n) => Number(n) === Number(p.nro)).length
  return Math.min(linea.cant, Math.max(de(linea.nros), de(numeros)))
}

/**
 * Cuánto de cada pedido del Local sale ahora (`va`) y cuánto espera stock (`espera`), por orden de llegada.
 * @param {any[]} pedidos @param {any[]} calculado los renglones que la lista ya lleva @param {(vid: string) => number} deposito
 * @param {Record<string, any[]>} numeros los pedidos web de cada variante
 * @returns {Record<string, { va: number, espera: number }>}
 */
export function repartir(pedidos, calculado, deposito, numeros = {}) {
  const lineas = new Map(calculado.map((l) => [l.vid, l]))
  const libre = new Map()
  const out = {}
  const activos = pedidos.filter((p) => p.tipo === 'producto' && ACTIVOS.includes(p.estado)).sort((a, b) => String(a.creado_en).localeCompare(String(b.creado_en)))
  for (const p of activos) {
    const linea = lineas.get(p.vid)
    if (!libre.has(p.vid)) libre.set(p.vid, Math.max(0, deposito(p.vid) - (linea ? linea.cant : 0)))
    const falta = Math.max(0, p.cant - yaSale(p, linea, numeros[p.vid]))
    const va = Math.min(falta, libre.get(p.vid))
    libre.set(p.vid, libre.get(p.vid) - va)
    out[p.id] = { va, espera: falta - va }
  }
  return out
}

/** Suma al pedido que va a preparar lo del Local: el mismo renglón si el producto ya está, uno nuevo si no. ⛔ Dos renglones de una variante. */
export function sumarLoDelLocal(calculado, pedidos, reparto, lineaNueva) {
  const out = calculado.map((l) => ({ ...l }))
  for (const p of pedidos) {
    const va = reparto[p.id]?.va || 0
    if (!va) continue
    let l = out.find((x) => x.vid === p.vid && !x.exhib)
    if (l) l.cant += va
    else {
      const nueva = lineaNueva(p.vid, va)
      if (!nueva) continue
      l = { ...nueva, cant: va }
      delete l.manual
      out.push(l)
    }
    if (p.nro) {
      l.paraPedido = (l.paraPedido || 0) + va
      l.nros = [...(l.nros || []), ...Array(va).fill(Number(p.nro))]
    }
  }
  return out
}
