/**
 * «Impresión rápida» de la Caja (Darío, 29-dic-2026): la búsqueda. Puro.
 *
 * El escaneo ⛔ pasa por acá: lo resuelve `resolverScan` (`lib/etiquetas/core.ts`), el mismo de Etiquetas.
 */
import type { VarianteEti } from '@/lib/etiquetas/tipos'

const plano = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

/** Por nombre, talle o color, SKU o código; todas las palabras. Una o dos letras sueltas son un TALLE: palabra entera. */
export function buscarRapida(vars: VarianteEti[], q: string, tope = 12): { lista: VarianteEti[]; mas: boolean } {
  const palabras = plano(q).split(/\s+/).filter(Boolean)
  if (q.trim().length < 2) return { lista: [], mas: false }
  const lista: VarianteEti[] = []
  for (const v of vars) {
    const texto = plano(`${v.parte || ''} ${v.name} ${v.size} ${v.sku} ${v.barcode}`)
    const enteras = texto.split(/[^0-9a-z#]+/)
    if (!palabras.every((p) => (p.length <= 2 ? enteras.includes(p) : texto.includes(p)))) continue
    if (lista.length === tope) return { lista, mas: true }
    lista.push(v)
  }
  return { lista, mas: false }
}
