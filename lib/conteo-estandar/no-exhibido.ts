/**
 * «No exhibido» del Conteo Stunned (Darío, 5-dic-2026): el chequeo de exhibición de Stunned, que
 * ⛔ entra en el Chequeo de exhibición de Zattia. Del conteo EN CURSO (lo escaneado como exhibido),
 * cada talle con stock en el Local que ⛔ se escaneó. 1 por talle alcanza. Solo mira: ⛔ toca el
 * stock ni el estado del conteo, y ⛔ pide terminar ni cargar el depósito (eso es «Para colgar»).
 */

import { ordenarModelo } from '../conteo-deposito/core'
import type { CeProducto, CeState, Linea } from './tipos'

export type FaltaExhibir = { pid: string; producto: string; talles: string[]; todos: boolean }
export type NoExhibido = { faltan: FaltaExhibir[]; talles: number; conStock: number }

export function noExhibido(products: CeProducto[], state: CeState, linea: Linea): NoExhibido {
  const faltan: FaltaExhibir[] = []
  let conStock = 0
  products
    .filter((p) => p.linea === linea)
    .forEach((p) => {
      const ex = state[String(p.pid)]?.exhibido || {}
      const talles = p.variants.filter((v) => (Number(v.esperado) || 0) > 0)
      conStock += talles.length
      const sin = talles.filter((v) => !((ex[v.vid] || 0) > 0)).sort((a, b) => ordenarModelo(a.size, b.size))
      if (sin.length) faltan.push({ pid: String(p.pid), producto: p.name, talles: sin.map((v) => v.size), todos: sin.length === talles.length })
    })
  faltan.sort((a, b) => a.producto.localeCompare(b.producto, 'es'))
  return { faltan, talles: faltan.reduce((n, f) => n + f.talles.length, 0), conStock }
}
