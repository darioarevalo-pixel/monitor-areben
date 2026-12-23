/**
 * RECIBIR ESCANEANDO, producto por producto (sql/133; Bruno 23-dic-2026, maqueta v6 del panel de Posventa): las reglas, puras. Es la misma para
 * lo que vuelve de una devolución, de un cambio con envío, de un redespacho y de una incidencia cargada a mano. Las usan el motor
 * (`recepcion.mjs` y cada caso) y la ventana del monitor.
 *
 * Un caso tiene productos (`{ n, cantidad }`) y recepciones (`{ n, cantidad, estado }`): lo que ⛔ se escaneó sigue «A recibir».
 */

/** Cómo llegó cada producto. «usado» (usado o dañado) sólo en la devolución: ahí se decide qué se hace con la plata. */
export const ESTADOS_RECIBIDO = ['vender', 'usado', 'falla']

/** Cuánto falta recibir de cada producto: `[{ ...producto, quedan }]`. */
export function faltaRecibir(productos, recepciones = []) {
  return (productos ?? []).map((p) => ({
    ...p,
    quedan: Math.max(0, Number(p.cantidad) - (recepciones ?? []).filter((r) => Number(r.n) === Number(p.n)).reduce((s, r) => s + Number(r.cantidad), 0)),
  }))
}
export const unidades = (xs) => (xs ?? []).reduce((s, x) => s + Number(x.cantidad), 0)

/**
 * Lo que se recibe ahora, controlado: `renglones` = `[{ n, cantidad?, estado }]` (el mismo producto puede venir dos veces, una para vender y otra
 * con falla). `usado`: si vale ese estado. `conFalla`: el caso es una falla ⇒ al terminar de recibir, alguno tiene que ser el de la falla.
 * @returns {{ ok: true, nuevas: { n: number, cantidad: number, estado: string }[], completa: boolean } | { ok: false, campo: string, mensaje: string }}
 */
export function leerRenglones(renglones, productos, recepciones = [], { usado = false, conFalla = false } = {}) {
  const no = (mensaje, campo = 'renglones') => ({ ok: false, campo, mensaje })
  if (!Array.isArray(renglones) || !renglones.length || renglones.length > 60) return no('Falta escanear los productos.')
  const falta = new Map(faltaRecibir(productos, recepciones).map((p) => [Number(p.n), p.quedan]))
  const nuevas = []
  for (const r of renglones) {
    const n = Number(r?.n), cantidad = Number(r?.cantidad ?? 1)
    if (!falta.has(n)) return no('Ese producto no es de este pedido.')
    if (!Number.isSafeInteger(cantidad) || cantidad < 1) return no('La cantidad no es válida.')
    if (!ESTADOS_RECIBIDO.includes(r?.estado) || (r.estado === 'usado' && !usado)) return no('Falta el estado del producto.', 'estado')
    if (cantidad > falta.get(n)) return no('Ese producto ya está recibido.')
    falta.set(n, falta.get(n) - cantidad)
    const ya = nuevas.find((x) => x.n === n && x.estado === r.estado)
    if (ya) ya.cantidad += cantidad
    else nuevas.push({ n, cantidad, estado: r.estado })
  }
  const completa = [...falta.values()].every((q) => q === 0)
  if (conFalla && completa && ![...(recepciones ?? []), ...nuevas].some((x) => x.estado === 'falla')) return no('Falta marcar cuál es el de la falla.', 'estado')
  return { ok: true, nuevas, completa }
}

/** El estado del caso entero: el peor de sus productos. */
export const peorEstado = (recepciones) => (['falla', 'usado'].find((k) => (recepciones ?? []).some((r) => r.estado === k)) ?? 'vender')
