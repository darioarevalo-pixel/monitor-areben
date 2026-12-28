/**
 * DE DÓNDE SALE cada unidad de un pedido mayorista cuando la marca vende de MÁS DE UNA ubicación (sql/136).
 *
 * 🔑 Bruno, 28-dic (Stunned): el pedido sale de las dos, cada prenda de donde está, y uno solo puede mezclar el Drop 3 (en el Local) con
 * lo anterior (en el Depósito). BDI sale de un único depósito: ⛔ está en `DEPOSITOS_REPARTO` y ⛔ pasa por acá.
 *
 * `pedido_mayorista.reparto` = [{ product_id, size_id, deposito, cantidad }]. Se decide al ENTRAR y se acomoda al cambiar; lo apartado, lo
 * que baja al escanear o al preparar, y lo que falta salen de ahí. Lo de este archivo es puro.
 */

/** Las ubicaciones de cada marca que reparte, en orden: primero el Depósito, así el Local ⛔ queda sin exhibir lo que hay en los dos. */
export const DEPOSITOS_REPARTO = Object.freeze({ stunned: Object.freeze(['deposito', 'local']) })

export const reparte = (marca) => Object.hasOwn(DEPOSITOS_REPARTO, marca)

const claveDe = (l) => `${Number(l.product_id)}:${Number(l.size_id)}`

/** El reparto como Map 'pid:sid' → Map deposito → unidades. */
export function porVariante(reparto) {
  const out = new Map()
  for (const r of Array.isArray(reparto) ? reparto : []) {
    const k = claveDe(r)
    if (!out.has(k)) out.set(k, new Map())
    out.get(k).set(r.deposito, (out.get(k).get(r.deposito) ?? 0) + Number(r.cantidad))
  }
  return out
}

/**
 * Lo que se puede tomar de cada ubicación. 🔑 Lo que falta en una se resta de las otras: la tienda online aparta siempre del Local, así que
 * con la prenda en el Depósito el Local da −1 y en el Depósito queda una menos de verdad.
 * @param {Record<string, number>} niveles @param {readonly string[]} depositos @returns {Record<string, number>} todos ≥ 0
 */
export function compensar(niveles, depositos) {
  let debe = depositos.reduce((s, d) => s + Math.max(0, -(niveles[d] ?? 0)), 0)
  const out = {}
  for (const d of depositos) {
    const hay = Math.max(0, niveles[d] ?? 0), usa = Math.min(hay, debe)
    out[d] = hay - usa
    debe -= usa
  }
  return out
}

/**
 * Cómo queda repartido el pedido. Lo que ya estaba asignado se queda donde estaba; lo que SUBE se toma de donde hay, en orden; lo que BAJA
 * se saca primero de lo que todavía ⛔ salió del estante. Lo que ⛔ alcanza va a la última ubicación (el Local) y se devuelve en `faltan`.
 * @param {{ lineas: any[], previo?: any[]|null, disponible: Map<string, Record<string, number>>, salio?: Map<string, number>, depositos: readonly string[] }} p
 *   `disponible`: 'pid:sid' → ubicación → unidades (ya sin lo de este pedido). `salio`: 'pid:sid:deposito' → unidades que ya bajaron del libro.
 * @returns {{ reparto: any[], faltan: { product_id: number, size_id: number, cantidad: number }[] }}
 */
export function repartir({ lineas, previo = null, disponible, salio = new Map(), depositos }) {
  const antes = porVariante(previo)
  const reparto = [], faltan = []
  const quiero = new Map()
  for (const l of lineas) if (l.size_id != null) quiero.set(claveDe(l), (quiero.get(claveDe(l)) ?? 0) + Number(l.cantidad))
  for (const [k, n] of quiero) {
    const [product_id, size_id] = k.split(':').map(Number)
    const tiene = new Map(antes.get(k) ?? [])
    let dif = n - [...tiene.values()].reduce((s, x) => s + x, 0)
    if (dif > 0) {
      const hay = disponible.get(k) ?? {}
      for (const d of depositos) {
        const toma = Math.min(dif, Math.max(0, hay[d] ?? 0))
        if (toma) { tiene.set(d, (tiene.get(d) ?? 0) + toma); dif -= toma }
      }
      if (dif) {
        const ultima = depositos[depositos.length - 1]
        tiene.set(ultima, (tiene.get(ultima) ?? 0) + dif)
        faltan.push({ product_id, size_id, cantidad: dif })
      }
    } else if (dif < 0) {
      for (const enElEstante of [true, false]) {
        for (const d of [...depositos].reverse()) {
          const tope = enElEstante ? Math.max(0, (tiene.get(d) ?? 0) - (salio.get(`${k}:${d}`) ?? 0)) : tiene.get(d) ?? 0
          const saca = Math.min(-dif, tope)
          if (saca) { tiene.set(d, tiene.get(d) - saca); dif += saca }
        }
      }
    }
    for (const d of depositos) if (tiene.get(d)) reparto.push({ product_id, size_id, deposito: d, cantidad: tiene.get(d) })
  }
  return { reparto, faltan }
}

/** Lo que BAJÓ de cada talle y ubicación entre dos repartos (para el faltante: se saca del libro donde estaba). */
export function bajasDeReparto(antes, despues) {
  const b = porVariante(despues), out = []
  for (const [k, m] of porVariante(antes)) {
    const [product_id, size_id] = k.split(':').map(Number)
    for (const [deposito, n] of m) {
      const baja = n - (b.get(k)?.get(deposito) ?? 0)
      if (baja > 0) out.push({ product_id, size_id, deposito, cantidad: baja })
    }
  }
  return out
}
