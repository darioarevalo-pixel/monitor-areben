/** Lo que el MCP contesta de stock y ventas. Puro. LISTA CERRADA de campos: ⛔ salen precios, costos, clientes ni números de venta. */
import { normTexto } from '../caja/buscar.core.js'

export const TOPE = 80

/** De a `TOPE`. `quedaron_afuera`: lo que falta DESPUÉS de esta página. El orden tiene que ser total, o una variante se repite o se pierde entre páginas.
 * @param {any[]} todas @param {number} [pagina] */
const tanda = (todas, pagina = 1) => {
  const fin = pagina * TOPE, faltan = Math.max(0, todas.length - fin)
  return {
    variantes: todas.slice(fin - TOPE, fin), total_variantes: todas.length, pagina, quedaron_afuera: faltan,
    ...(faltan ? { sigue: `Faltan ${faltan}: pedí lo mismo con pagina ${pagina + 1}.` } : {}),
  }
}
const porNombre = (a, b) => a.producto.localeCompare(b.producto, 'es') || a.talle.localeCompare(b.talle, 'es', { numeric: true })

/** Todas las palabras, en cualquier orden, sin tildes, en el nombre, el talle o el SKU. «bikini» trae sus dos partes. */
export function coincideTexto(q, { nombre, talle, sku }) {
  const n = normTexto(nombre)
  const texto = `${n} ${/^(bombacha|corpino)\b/.test(n) ? 'bikini ' : ''}${normTexto(talle)} ${normTexto(sku)}`
  const palabras = normTexto(q).split(' ').filter(Boolean)
  return palabras.length > 0 && palabras.every((p) => texto.includes(p) || (p.length >= 4 && p.endsWith('s') && texto.includes(p.slice(0, -1))))
}

const deposito = (deps) => Object.entries(deps || {}).reduce((a, [d, n]) => a + (/^deposito/.test(d) && !/mayorista/.test(d) ? Number(n) || 0 : 0), 0)

/** Una fila de la lista de Stock del ERP (`armarFilasStock`), para afuera. */
export const filaDeStock = (f) => ({
  id: f.id, producto: f.nombre, talle: f.talleNombre, sku: f.sku ?? null, marca: f.linea,
  disponible: f.disponible, local: Number(f.deps?.local) || 0, deposito: deposito(f.deps), en_pedidos: f.enPedidos || 0,
})

/** @param {any[]} filas @param {{ marca: string, buscar?: string, pagina?: number }} p */
export function stockPara(filas, { marca, buscar, pagina }) {
  const todas = filas.filter((f) => f.linea === marca && (!buscar || coincideTexto(buscar, { nombre: f.nombre, talle: f.talleNombre, sku: f.sku })))
    .map(filaDeStock)
    // Lo que hay, primero: si la lista se corta, que quede afuera lo agotado.
    .sort((a, b) => Number(b.disponible > 0) - Number(a.disponible > 0) || porNombre(a, b) || String(a.id).localeCompare(String(b.id)))
  return tanda(todas, pagina)
}

/** Las unidades netas por variante. Lo que salió sin cobrarse (canje, regalo: total 0) ⛔ es una venta. Lo devuelto en un cambio resta. */
export function vendidoPorVariante(renglones, { marca, buscar }) {
  const m = new Map()
  for (const r of renglones) {
    if (r.linea !== marca || !r.total) continue
    if (buscar && !coincideTexto(buscar, { nombre: r.nombre, talle: r.talle, sku: r.sku })) continue
    const k = `${r.producto}|${r.talle}`
    const v = m.get(k) ?? { pid: r.producto, producto: r.nombre, talle: r.talle, sku: r.sku ?? null, unidades: 0 }
    v.unidades += r.cantidad
    m.set(k, v)
  }
  return m
}

export function ventasPara(renglones, p) {
  const todas = [...vendidoPorVariante(renglones, p).values()].filter((v) => v.unidades !== 0)
    .sort((a, b) => b.unidades - a.unidades || porNombre(a, b))
  return {
    total_unidades: todas.reduce((a, v) => a + v.unidades, 0),
    ...tanda(todas.map(({ producto, talle, sku, unidades }) => ({ producto, talle, sku, unidades })), p.pagina),
  }
}

/** Para cuántos días alcanza lo disponible al ritmo del período. Sólo lo que se vendió: sin ventas ⛔ hay ritmo.
 * @param {any[]} filas @param {any[]} renglones @param {{ marca: string, buscar?: string, dias: number, pagina?: number }} p */
export function queSeAgota(filas, renglones, { marca, buscar, dias, pagina }) {
  const stock = new Map(filas.map((f) => [`${f.producto}|${f.talleNombre}`, f]))
  const todas = [...vendidoPorVariante(renglones, { marca, buscar }).values()].filter((v) => v.unidades > 0).map((v) => {
    const f = stock.get(`${v.pid}|${v.talle}`)
    const disponible = f ? f.disponible : null
    return { producto: v.producto, talle: v.talle, sku: v.sku, vendidas: v.unidades, disponible, alcanza_dias: disponible == null ? null : Math.max(0, Math.round(disponible / (v.unidades / dias))) }
  }).sort((a, b) => (a.alcanza_dias ?? Infinity) - (b.alcanza_dias ?? Infinity) || b.vendidas - a.vendidas || porNombre(a, b))
  return tanda(todas, pagina)
}
