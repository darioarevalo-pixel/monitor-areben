/**
 * La etiqueta de código de una prenda que vuelve de la sesión SIN etiqueta (reporte de Lorena #7a889c11: «un botón
 * secundario … que permita imprimir la etiqueta de la prenda en el momento, para poder colocarla y continuar con el
 * escaneo sin tener que interrumpir el proceso»).
 *
 * 🔑 Es la MISMA etiqueta de depósito que imprime Reposición al escanear una funda (`buildEtiquetasPdf` modo `dep`:
 * nombre, talle, código de barras y SKU, sin precio): lo que hace falta es poder escanearla.
 * 🔑 El código sale del CATÁLOGO (la variante por `vid`), y si no está, del propio renglón (un «nuevo» escaneado
 * guarda su `barcode`). ⛔ Sin código no hay etiqueta: una prenda «a mano» no tiene nada que imprimir.
 */
import type { Variante } from '@/lib/etl/tipos'
import type { VarianteEti } from '@/lib/etiquetas/tipos'
import type { ItemSolicitud } from './tipos'

export function etiquetaDeItem(i: Pick<ItemSolicitud, 'vid' | 'pid' | 'nombre' | 'variante' | 'sku' | 'barcode' | 'manual'>, variantes: Pick<Variante, 'id' | 'pid' | 'name' | 'size' | 'sku' | 'barcode' | 'stock'>[]): VarianteEti | null {
  if (i.manual) return null
  const v = variantes.find((x) => x.id === i.vid)
  const barcode = String(v?.barcode || i.barcode || '').trim()
  if (!barcode) return null
  return {
    id: i.vid,
    pid: String(v?.pid ?? i.pid ?? ''),
    name: v?.name || i.nombre,
    size: v?.size || i.variante,
    sku: v?.sku || i.sku || '',
    barcode,
    stock: v?.stock ?? 0,
  }
}
