/**
 * La bikini en UNA línea (Bruno 22-nov: «es un solo producto con dos partes adentro»; el ticket y la factura la muestran así). Puro.
 * Vive en `lib/venta` porque el monitor copia esta carpeta (`npm run traer-motor`): el ticket de la Caja, la factura y la pantalla
 * del cambio usan ESTA regla.
 *
 * La venta guarda un renglón por pieza (el libro y el costo son por prenda) y, en su detalle, qué renglones forman cada conjunto
 * (`detalle.tn.conjuntos` de la venta de TN, `detalle.conjuntos` de la Caja). Esto los vuelve a juntar: lo que suman sus piezas es
 * el precio de la bikini.
 */

const pesos = (x) => Math.round(Number(x) * 100) / 100
const clave = (pid, sid) => `${Number(pid)}:${Number(sid)}`

/** Los conjuntos de una venta, vengan de TN o de la Caja. */
export const conjuntosDe = (venta) => [...(venta?.detalle?.tn?.conjuntos ?? []), ...(venta?.detalle?.conjuntos ?? [])]

/**
 * Las líneas para MOSTRAR: cada conjunto en una, el resto como está.
 * @param {Array<{ product_id, size_id, cantidad, importe, nombre?, talle? }>} lineas  los renglones de la venta (en positivo o negativo)
 * @param {Array<{ nombre?: string, cantidad: number, piezas: Array<{ product_id, size_id, cantidad }> }>} conjuntos
 * @returns {Array<{ conjunto: boolean, nombre: string|null, cantidad: number, importe: number, unitario: number, partes?: any[], linea?: any }>}
 *   `partes` (del conjunto): las líneas de sus piezas, para el detalle «corpiño S / bombacha M».
 */
export function lineasParaMostrar(lineas, conjuntos) {
  const quedan = lineas.map((l) => ({ l, resto: Number(l.cantidad) }))
  const out = []
  for (const c of conjuntos) {
    const n = Number(c.cantidad) || 0
    if (!n || !(c.piezas || []).length) continue
    // Cada pieza: n × su cantidad, tomada de los renglones de esa prenda que todavía tienen unidades.
    const partes = []
    let ok = true
    for (const pz of c.piezas) {
      const quiere = n * (Number(pz.cantidad) || 1)
      const r = quedan.find((q) => clave(q.l.product_id, q.l.size_id) === clave(pz.product_id, pz.size_id) && Math.abs(q.resto) >= quiere)
      if (!r) { ok = false; break }
      partes.push({ r, quiere })
    }
    if (!ok) continue // ⛔ se inventa: si las piezas ⛔ están (cambio parcial, venta corregida), se muestran sueltas
    const signo = Math.sign(Number(partes[0].r.l.cantidad)) || 1
    let importe = 0
    for (const { r, quiere } of partes) {
      importe += (Number(r.l.importe) / Number(r.l.cantidad)) * quiere * signo
      r.resto -= quiere * signo
    }
    out.push({ conjunto: true, nombre: c.nombre ?? null, cantidad: n * signo, importe: pesos(importe), unitario: pesos(importe / (n * signo)), partes: partes.map((p) => p.r.l) })
  }
  for (const q of quedan) {
    if (!q.resto) continue
    const importe = pesos((Number(q.l.importe) / Number(q.l.cantidad)) * q.resto)
    out.push({ conjunto: false, nombre: q.l.nombre ?? null, cantidad: q.resto, importe, unitario: pesos(importe / q.resto), linea: q.l })
  }
  return out
}

/** «Bikini MADDIE · Camo — corpiño S / bombacha M»: el detalle de las partes, con el nombre de talle que traiga cada línea. */
export function textoDePartes(fila, nombreDeParte = (l) => [l.parte, l.talle].filter(Boolean).join(' ')) {
  if (!fila.conjunto) return fila.nombre
  const partes = fila.partes.map(nombreDeParte).filter(Boolean).join(' / ')
  return partes ? `${fila.nombre ?? 'Conjunto'} — ${partes}` : fila.nombre
}

const num = (x) => (x === null || x === undefined || x === '' ? NaN : Number(x))

/**
 * 🔑 Bruno 21/22-nov: un CONJUNTO (la bikini) se vende completo pero con el talle de cada parte elegido ⇒ en un cambio, una pieza
 * sola vuelve SÓLO si sale la MISMA pieza en OTRO talle (corpiño S ⇒ corpiño M: mismo producto, misma cantidad); cualquier otro
 * cambio es de la bikini COMPLETA (vuelven todas sus piezas, en la misma proporción). Los conjuntos de la venta están en su detalle
 * (`detalle.tn.conjuntos` los pone la venta de TN, `lib/tn/kit.mjs`; `detalle.conjuntos` la Caja). Devuelve el texto del problema, o null.
 * 🔑 Bruno 19-dic: de una bikini puede volver OTRO talle que el del ticket («libertades en tema de talles»). Qué bikini se completa lo
 * dice la línea vendida; el «otro talle» se cuenta contra el que VOLVIÓ. `talles` = línea ⇒ `[{ size_id, cantidad }]` que volvió (sin él, el
 * de la línea).
 * Vive acá (puro) porque la pantalla del cambio del monitor la corre ANTES del cobro, con la misma regla.
 */
export function conjuntoIncompleto(venta, lineas, devueltasPorLinea, nuevas = [], talles = new Map()) {
  const conjuntos = conjuntosDe(venta)
  if (!conjuntos.length) return null
  const devuelto = new Map()
  // Cada parte vendida (producto:talle de la línea) ⇒ en qué talles volvió.
  const volvio = new Map()
  for (const l of lineas) {
    const n = devueltasPorLinea.get(l.id) || 0
    if (!n) continue
    const k = `${l.product_id}:${l.size_id}`
    devuelto.set(k, (devuelto.get(k) || 0) + n)
    const m = volvio.get(k) || new Map()
    for (const t of talles.get(l.id) ?? [{ size_id: l.size_id, cantidad: n }]) m.set(Number(t.size_id), (m.get(Number(t.size_id)) || 0) + Number(t.cantidad))
    volvio.set(k, m)
  }
  // Lo que sale, por producto y talle (para «la misma pieza en otro talle»).
  const sale = new Map()
  for (const l of nuevas) sale.set(`${Number(l.product_id)}:${Number(l.size_id)}`, (sale.get(`${Number(l.product_id)}:${Number(l.size_id)}`) || 0) + (num(l.cantidad) || 0))
  const otroTalle = (pz, n) => {
    const salen = new Map()
    for (const [k, q] of sale) { const [pid, sid] = k.split(':').map(Number); if (pid === Number(pz.product_id)) salen.set(sid, q) }
    const hay = [...salen.values()].reduce((s, q) => s + q, 0)
    // Cada unidad que volvió, contra una que sale en otro talle.
    return hay >= n && [...(volvio.get(`${pz.product_id}:${pz.size_id}`) ?? [])].every(([sid, q]) => hay - (salen.get(sid) || 0) >= q)
  }
  for (const c of conjuntos) {
    const piezas = c.piezas || []
    const kits = piezas.map((pz) => (devuelto.get(`${pz.product_id}:${pz.size_id}`) || 0) / (pz.cantidad || 1))
    if (!kits.some((k) => k > 0)) continue
    if (kits.every((k) => k === kits[0] && Number.isInteger(k))) continue // la bikini completa
    // Piezas sueltas: cada una tiene que salir en otro talle.
    const sueltas = piezas.filter((pz, i) => kits[i] > 0 && kits[i] !== Math.min(...kits))
    const todas = piezas.filter((pz, i) => kits[i] > 0)
    if ((sueltas.length ? sueltas : todas).every((pz) => otroTalle(pz, devuelto.get(`${pz.product_id}:${pz.size_id}`) || 0))) continue
    return `${c.nombre || 'El conjunto'}: una parte sola se cambia sólo por otro talle de la misma parte; si no, vuelve la bikini completa`
  }
  return null
}

/**
 * 🔑 Bruno 22-dic: en una DEVOLUCIÓN la bikini vuelve COMPLETA («si se quiere cambiar por modelo, se cambia todo completo, lo mismo en el caso de la
 * devolucion»). ⛔ Es `conjuntoIncompleto`: allá una parte sola puede volver si sale en otro talle; acá ⛔ sale nada. Lo que la venta trae de más
 * de una pieza (una bombacha suelta, aparte del conjunto) se devuelve solo.
 * @param {{ detalle?: any }} venta  @param {Array<{ id, product_id, size_id, cantidad }>} lineas  @param {Map<any, number>} devueltas  línea ⇒ unidades
 * @returns {string|null} el nombre del conjunto que quedaría partido
 */
export function conjuntoPartido(venta, lineas, devueltas) {
  const vendido = new Map(), vuelve = new Map()
  for (const l of lineas) {
    const k = clave(l.product_id, l.size_id)
    vendido.set(k, (vendido.get(k) || 0) + Number(l.cantidad)); vuelve.set(k, (vuelve.get(k) || 0) + (Number(devueltas.get(l.id)) || 0))
  }
  for (const c of conjuntosDe(venta)) {
    const n = Number(c.cantidad) || 0
    const pz = (c.piezas || []).map((p) => { const k = clave(p.product_id, p.size_id), de = Number(p.cantidad) || 1; return { de, vuelve: vuelve.get(k) || 0, sueltas: (vendido.get(k) || 0) - n * de } })
    // Una venta corregida: las piezas ya ⛔ están ⇒ ⛔ se inventa un conjunto.
    if (!n || !pz.length || pz.some((p) => p.sueltas < 0)) continue
    // Con `s` conjuntos enteros se explica lo que vuelve, y lo que sobra entra en lo que se vendió suelto.
    const cierra = Array.from({ length: n + 1 }, (_, s) => s).some((s) => pz.every((p) => p.vuelve >= s * p.de && p.vuelve - s * p.de <= p.sueltas))
    if (!cierra) return c.nombre || 'El conjunto'
  }
  return null
}
