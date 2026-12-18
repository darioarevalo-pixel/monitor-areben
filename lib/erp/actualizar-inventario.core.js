/**
 * **Qué falta copiar de Areben Gestión a `productos` e `inventario`**, para el botón «Actualizar inventario» (Tablero 1014,
 * Bruno 17-dic-2026). Puro: la base vive en `api/_actualizar-inventario.js`.
 *
 * 🔑 Las filas salen de las MISMAS reglas que la copia de la noche (`planProductosErp`, `planInventarioErp`); acá sólo se
 *    deja lo DISTINTO. Medido 17-dic: casi siempre 0 filas de stock (el disparador sql/094 ya lo corrige con cada venta) y
 *    pocas de productos ⇒ ⛔ se reescriben 3.200 + 3.400 filas en cada clic.
 * 🔴 Y por eso ⛔ pisa una venta: una fila de stock igual ⛔ se toca, y la que sólo cambió de nombre o código se escribe SIN
 *    la cantidad. Reescribir todo con lo leído segundos antes le devolvería al espejo una unidad recién vendida.
 * ⛔ Saca filas: limpiar es de la copia de la noche.
 */
import { planInventarioErp } from './inventario-espejo.core.js'
import { planProductosErp } from './productos-espejo.core.js'

export const SQL_PRODUCTOS_ESPEJO = `select p.id, p.name, p.category, p.retailer_price, p.wholesaler_price, p.unit_cost, p.active,
       to_jsonb(p)->>'proveedor' as proveedor
  from productos p`

export const SQL_INVENTARIO_ESPEJO = `select product_id, size_id, store_name, product_name, size_name, available_quantity, sku, barcode
  from inventario`

const NUMEROS = ['retailer_price', 'wholesaler_price', 'unit_cost']
const claveStock = (r) => `${r.product_id}|${r.size_id}|${r.store_name}`
/** `null` y `''` son lo mismo; los precios vienen como texto de pg. */
const igual = (campo, a, b) => (NUMEROS.includes(campo) ? a != null && b != null && Number(a) === Number(b) : (a ?? '') === (b ?? ''))

/**
 * @param {{ base: 'bdi'|'zattia', lineas: string[], productosErp: any[], productosEspejo: any[], libro: any[], inventarioEspejo: any[] }} d
 * @returns {{ freno: string|null, productosCambiados: any[], productosNuevos: any[], stockDistinto: any[], soloDatos: any[] }}
 */
export function planActualizar({ base, lineas, productosErp, productosEspejo, libro, inventarioEspejo }) {
  const prod = planProductosErp(lineas, productosErp, productosEspejo, { conProveedor: base === 'zattia' })
  if (prod.freno) return { freno: prod.freno, productosCambiados: [], productosNuevos: [], stockDistinto: [], soloDatos: [] }

  const antesProd = new Map(productosEspejo.map((r) => [Number(r.id), r]))
  // `updated_at` viaja pero ⛔ decide: sola, ⛔ es un cambio que alguien vea.
  const productosCambiados = prod.existentes.filter((r) => {
    const a = antesProd.get(r.id)
    return Object.keys(r).some((c) => c !== 'id' && c !== 'updated_at' && !igual(c, r[c], a[c]))
  })

  const antesInv = new Map(inventarioEspejo.map((r) => [claveStock(r), r]))
  const stockDistinto = []
  const soloDatos = []
  for (const r of planInventarioErp(base, lineas, libro, []).upserts) {
    const a = antesInv.get(claveStock(r))
    if (!a || Number(a.available_quantity ?? 0) !== r.available_quantity) stockDistinto.push(r)
    else if (['product_name', 'size_name', 'sku', 'barcode'].some((c) => !igual(c, r[c], a[c]))) {
      const { available_quantity: _cantidad, ...datos } = r
      soloDatos.push(datos)
    }
  }
  return { freno: null, productosCambiados, productosNuevos: prod.nuevos, stockDistinto, soloDatos }
}
