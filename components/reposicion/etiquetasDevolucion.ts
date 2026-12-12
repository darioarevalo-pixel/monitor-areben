/**
 * Las etiquetas de 10 × 15 de la Devolución: una por producto empaquetado, para imprimir ANTES de juntar (Darío 15-oct-2026;
 * desde el 12-dic-2026 salen de «Imprimir», ⛔ de la solicitud, que se sacó). Zattia: el código de producto con sus barras (el
 * de «Ubicaciones depósito»). BDI: los SKU.
 */

import { buildSkuGrandePdf, imprimirPdf, type BolsaSku } from '@/lib/etiquetas/pdf'
import { porProducto } from '@/lib/reposicion/solicitud'
import type { LineaPedido } from '@/lib/reposicion/armado'
import type { LineaZ } from '@/lib/reposicion/porVentas'

export async function imprimirEtiquetasDevolucion(pedido: LineaPedido[], linea: LineaZ): Promise<boolean> {
  const bolsas: BolsaSku[] = porProducto(pedido)
    .filter((p) => p.bolsa)
    .map((p) => ({ producto: p.name, variantes: p.lineas.map((l) => ({ id: l.vid, pid: l.pid, name: l.name, size: l.size, sku: l.sku, barcode: l.barcode, stock: 0 })) }))
  const pdf = await buildSkuGrandePdf(bolsas, { conClave: linea !== 'bdi' })
  if (!pdf) return false
  imprimirPdf(pdf)
  return true
}

/** Cuántos productos van empaquetados (una etiqueta cada uno). */
export const empaquetados = (pedido: LineaPedido[]) => porProducto(pedido).filter((p) => p.bolsa).length
