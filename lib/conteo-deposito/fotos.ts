/**
 * La foto de cada producto del Conteo de depósito (reporte de Lorena #42386f50: «agregar imágenes de los
 * productos puede facilitar el conteo, la identificación de los productos y detectar alguna falla de
 * etiquetado»).
 *
 * 🔑 La foto sale del catálogo de Tienda Nube (los índices de `lib/tn-audit.ts` vía `useTnImages`, sólo los
 * productos CON foto), cruzado por SKU y nombre con `imagenDe`: lo mismo que Sesión de fotos (`fotoDe` de
 * `SesionFotosPos.tsx`). ⛔ No hay foto en el ERP ni en el inventario.
 * 🔴 Stunned tiene su PROPIA Tienda Nube y sus productos se cuentan en el depósito de Zattia ⇒ se busca primero en
 * la tienda de su línea (`lineaDe` por el SKU) y después en la otra.
 * 🔴 Índice `soloConImagenes`: un producto que ESTÁ en la tienda sin foto ⛔ toma la foto de otro con palabras
 * parecidas. En un conteo, una foto equivocada es peor que ninguna.
 */
import { imagenDe, type IndiceTn } from '@/lib/tn'
import { lineaDe } from '@/lib/lineas'
import type { Marca } from '@/lib/nav.datos'
import type { CdepProducto } from './tipos'

export function fotosPorProducto(products: CdepProducto[], marca: Marca, propia: IndiceTn | null, hermana: IndiceTn | null): Record<string, string | null> {
  const fotos: Record<string, string | null> = {}
  for (const p of products) {
    const sku = p.variants.find((v) => v.sku)?.sku || null
    const clave = { sku, name: p.name }
    const esHermana = marca === 'zattia' && lineaDe('zattia', sku) === 'stunned'
    const [a, b] = esHermana ? [hermana, propia] : [propia, hermana]
    fotos[p.pid] = (a && imagenDe(clave, a)) || (b && b !== a ? imagenDe(clave, b) : null) || null
  }
  return fotos
}
