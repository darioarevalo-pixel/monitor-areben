// Reposición › Pedir (Bruno, 30-dic-2026): lo que el Local pide a mano para la próxima reposición. Puro: lo usan la pantalla y
// el servidor (`api/_repo-pide-local.js`).
//
// - El motivo es OBLIGATORIO en los productos. Si es de Tienda Nube, también el N° de orden. En los insumos es opcional.
// - Mismo producto y MISMA orden que ya sale ⇒ ⛔ se repite. OTRA orden ⇒ se mandan los dos: «tapa algún problema de stock».
// - Sin stock en el Depósito se puede pedir igual: queda esperando y sale cuando entra.

import { transferidoDe } from './armado.core.js'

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

/** Los pedidos que van con esta reposición: los insumos, y los productos que la lista lleva (sumados por ellos o porque ya salían). */
export function losQueVan(pedidos, reparto, calculado, numeros = {}) {
  const lineas = new Map(calculado.map((l) => [l.vid, l]))
  return pedidos.filter((p) => ACTIVOS.includes(p.estado) && (p.tipo === 'insumo' || (reparto[p.id]?.va || 0) > 0 || yaSale(p, lineas.get(p.vid), numeros[p.vid]) > 0)).map((p) => p.id)
}

/** ¿Ya está pedido? La misma orden, o el mismo insumo. Devuelve el cartel, o `null`. `vid` vacío = un insumo que ⛔ está cargado: va por nombre. */
export function yaPedido(pedidos, x) {
  const nombre = (s) => String(s || '').trim().toLowerCase()
  const hay = pedidos.some((p) => ACTIVOS.includes(p.estado) && p.tipo === x.tipo && p.vid === x.vid
    && (x.tipo === 'insumo' ? x.vid || nombre(p.name) === nombre(x.name) : x.nro != null && Number(p.nro) === Number(x.nro)))
  return !hay ? null : x.tipo === 'producto' ? `Ya está pedido para la #${x.nro}` : 'Ya está pedido'
}

const recorte = (v, n) => String(v ?? '').trim().slice(0, n)
/** Un renglón que manda la pantalla, saneado. `error` = por qué ⛔ se puede pedir. */
export function sanearRenglon(x) {
  const tipo = x?.tipo === 'insumo' ? 'insumo' : 'producto'
  const conNro = tipo === 'producto' && x?.nro != null && x.nro !== ''
  const nro = conNro ? Number(x.nro) : null
  const r = { tipo, vid: recorte(x?.vid, 60), name: recorte(x?.name, 120), size: recorte(x?.size, 60), sku: recorte(x?.sku, 60), cant: Number(x?.cant), nro, texto: conNro ? '' : recorte(x?.texto, 80) }
  if (!r.name || (tipo === 'producto' && !/^\d+_\d+$/.test(r.vid))) return { error: 'Falta el producto' }
  if (!Number.isInteger(r.cant) || r.cant < 1 || r.cant > 99) return { error: 'La cantidad va de 1 a 99' }
  if (conNro && !(Number.isInteger(nro) && nro > 0 && nro < 1e12)) return { error: 'Falta el N° de orden' }
  const error = faltaMotivo({ ...r, motivo: conNro ? MOTIVO_TN : 'otro' })
  return error ? { error } : { renglon: r }
}

/** Los insumos de una preparación con lo que marcó el Depósito (`{ id: true }`). ⛔ Marca nada que ⛔ esté en la lista. */
export function conInsumos(insumos, marcados) {
  if (!Array.isArray(insumos) || !marcados || typeof marcados !== 'object') return insumos ?? null
  return insumos.map(({ listo: _, ...i }) => (marcados[i.id] === true ? { ...i, listo: true } : i))
}

/**
 * Cómo quedó lo pedido cuando su reposición se transfirió: `{ id: { entregada, estado } }`.
 * - Lo escaneado va primero a las órdenes, como en la bolsa; después a lo que el Local pidió sin orden, por llegada.
 * - «No encontrada» ⇒ `no_encontrado`. Lo demás que ⛔ salió sigue `pendiente` y va en la próxima.
 * - El insumo, según lo que marcó el Depósito.
 * @param {any[]} pedidos los que iban con ESTA reposición, por orden de llegada @param {any} armado
 * @returns {Record<string, { entregada: number, estado: 'pendiente' | 'preparado' | 'no_encontrado' }>}
 */
export function comoQuedo(pedidos, armado) {
  /** @type {Record<string, any>} */
  const out = {}
  const listos = new Set((armado.insumos || []).filter((i) => i.listo).map((i) => i.id))
  const salio = transferidoDe(armado.transfer)
  const lineas = new Map((armado.pedido || []).map((l) => [l.vid, l]))
  const libres = new Map(), sueltas = new Map(), da = new Map()
  for (const p of pedidos) {
    if (p.tipo === 'insumo') { out[p.id] = listos.has(p.id) ? { entregada: p.cant, estado: 'preparado' } : { entregada: p.entregada, estado: 'pendiente' }; continue }
    da.set(p.id, 0)
    if (libres.has(p.vid)) continue
    const n = salio[p.vid] || 0
    const nros = (lineas.get(p.vid)?.nros || []).slice(0, n)
    libres.set(p.vid, nros.map(String))
    sueltas.set(p.vid, n - nros.length)
  }
  const prods = pedidos.filter((p) => p.tipo === 'producto')
  const falta = (p) => p.cant - p.entregada - da.get(p.id)
  for (const p of prods) {
    if (!p.nro) continue
    const suyas = libres.get(p.vid)
    for (let i = suyas.indexOf(String(p.nro)); i >= 0 && falta(p) > 0; i = suyas.indexOf(String(p.nro))) {
      suyas.splice(i, 1)
      da.set(p.id, da.get(p.id) + 1)
    }
  }
  for (const p of [...prods.filter((x) => x.nro), ...prods.filter((x) => !x.nro)]) {
    const n = Math.min(falta(p), sueltas.get(p.vid))
    sueltas.set(p.vid, sueltas.get(p.vid) - n)
    da.set(p.id, da.get(p.id) + n)
  }
  for (const p of prods) {
    const noEstaba = ['no-estaba', 'rechazada'].includes(armado.faltantes?.[p.vid])
    out[p.id] = { entregada: p.entregada + da.get(p.id), estado: falta(p) <= 0 ? 'preparado' : noEstaba ? 'no_encontrado' : 'pendiente' }
  }
  return out
}
