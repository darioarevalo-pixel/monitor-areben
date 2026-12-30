// Reposición — lo que cambió desde que se armó la lista (Lorena, 30-dic-2026, #c9009452 y #762ebbb7). Puro. Lo que lee la base: `api/_repo-al-dia.js`.

const entero = (n) => Math.max(0, Math.floor(Number(n) || 0))

/** El número de un cambio con envío: «CB-1001 · Retira en el local» ⇒ 1001. De un pedido web, null. */
export const numeroCB = (nro) => Number(/^CB-(\d+)/.exec(String(nro))?.[1]) || null

/**
 * Qué unidades de cada pedido YA se llevaron al Local en una preparación anterior: `[{ vid, numero, n, erp }]`, una fila por transferencia.
 * Las primeras que se escanean son de los pedidos, en el orden de `nros`. `erp` = el número de la transferencia (T-n), para saber cómo
 * estaba el Local justo antes.
 * @param {Array<{ pedido?: any[], transfer?: any }>} armados @param {Array<number | string>} numeros los pedidos que siguen sin preparar
 */
export function llevadoDePedidos(armados, numeros) {
  const quiero = new Set(numeros.map(String))
  const out = []
  for (const a of armados || []) {
    const nrosDe = new Map((a.pedido || []).filter((l) => Array.isArray(l.nros) && l.nros.length).map((l) => [l.vid, l.nros]))
    if (!nrosDe.size) continue
    const van = new Map()
    for (const t of a.transfer?.tandas || []) {
      if (!t?.erp) continue
      for (const [vid, cuantas] of Object.entries(t.prendas || {})) {
        const nros = nrosDe.get(vid)
        if (!nros) continue
        const desde = van.get(vid) || 0
        van.set(vid, desde + entero(cuantas))
        const por = new Map()
        for (const x of nros.slice(desde, desde + entero(cuantas))) if (quiero.has(String(x))) por.set(x, (por.get(x) || 0) + 1)
        for (const [numero, n] of por) out.push({ vid, numero, n, erp: Number(t.erp) })
      }
    }
  }
  return out
}

/**
 * La lista enviada, puesta al día al prepararla: puede haberse enviado ayer. Sale lo de un pedido que ya se escaneó en Logística o se
 * canceló DESPUÉS de enviarla, y lo que ya ⛔ hay en el Depósito. ⛔ Suma nada: lo nuevo va en la próxima lista.
 * @param {any[]} pedido
 * @param {{ salieron: Record<string, Record<string, number>>, cerrados: Array<number | string>, deposito: Record<string, number> }} hoy
 *   `salieron[numero][vid]` = unidades escaneadas desde que se envió · `cerrados` = pedidos y cambios que ya ⛔ van · `deposito[vid]` = físico.
 * @returns {{ pedido: any[], menos: number }} `menos` = unidades que salieron de la lista.
 */
export function pedidoAlDia(pedido, { salieron, cerrados, deposito }) {
  const fuera = new Set(cerrados.map(String))
  const usadas = new Map()
  let menos = 0
  const out = []
  for (const l of pedido) {
    // La funda para la pared (BDI) tiene su propio recorrido.
    if (l.exhib) { out.push(l); continue }
    const quedan = (l.nros || []).filter((nro) => {
      if (fuera.has(String(nro))) return false
      const k = `${nro}|${l.vid}`
      const ya = usadas.get(k) || 0
      if (ya >= entero(salieron[nro]?.[l.vid])) return true
      usadas.set(k, ya + 1)
      return false
    })
    const sacadas = (l.nros || []).length - quedan.length
    // Sin el dato del Depósito ⛔ se toca: la variante puede faltar en la lectura.
    const tope = l.vid in deposito ? entero(deposito[l.vid]) : l.cant
    const cant = Math.min(l.cant - sacadas, tope)
    menos += l.cant - cant
    if (cant < 1) continue
    if (cant === l.cant) { out.push(l); continue }
    const { nros, paraPedido, ...resto } = l
    const van = Math.min(cant, entero(paraPedido) - sacadas)
    const suyos = quedan.slice(0, van)
    out.push({ ...resto, cant, ...(van > 0 ? { paraPedido: van } : {}), ...(van > 0 && suyos.length === van ? { nros: suyos } : {}) })
  }
  return { pedido: out, menos }
}
