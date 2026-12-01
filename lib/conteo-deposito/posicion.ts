/**
 * La POSICIÓN (el lugar en la estantería, sección «Posiciones») de cada producto, para el Conteo de depósito (Darío 1-dic:
 * «como en depósito todo tiene posición»). Sale del ERP (`api/_ubicaciones-erp.js`), ⛔ se carga acá. Por producto: las
 * posiciones distintas de sus talles en ESE depósito, ordenadas.
 */

export type FilaPosicion = { deposito: string; product_id: number | string; size_id: number | string; texto: string }

export function posicionesPorProducto(filas: FilaPosicion[], deposito: string | null): Record<string, string[]> {
  const out: Record<string, Set<string>> = {}
  for (const f of filas || []) {
    const t = String(f?.texto || '').trim()
    if (!t || (deposito && f.deposito !== deposito)) continue
    ;(out[String(f.product_id)] ||= new Set()).add(t)
  }
  return Object.fromEntries(Object.entries(out).map(([pid, s]) => [pid, [...s].sort(ordenarPosicion)]))
}

/** «12-3» antes que «12-10» antes que «13-1»: compara los números de adentro, ⛔ el texto. Sin posición, al final. */
export function ordenarPosicion(a: string | null | undefined, b: string | null | undefined): number {
  if (!a) return b ? 1 : 0
  if (!b) return -1
  return a.localeCompare(b, 'es', { numeric: true, sensitivity: 'base' })
}
