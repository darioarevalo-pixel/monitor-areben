/**
 * El proveedor de cada producto según Areben Gestión, para completar el que la copia de GN trae vacío (ver
 * `api/_proveedor-erp.js`: lo que entró por Ingresos quedaba fuera de «Ventas por proveedor», Darío 1-dic).
 *
 * 🔴 **Nunca lanza**, como `traerCostos`: es un enriquecimiento. Si la puerta falla, el análisis queda como antes.
 */
import { apiFetch } from './api-fetch'
import type { Marca } from './nav.datos'

export type MapaProveedores = Record<string, string>

export async function traerProveedoresErp(marca: Marca): Promise<MapaProveedores> {
  try {
    const r = await apiFetch('/api/datos?recurso=proveedor-erp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ store: marca }),
    })
    const d = (await r.json().catch(() => ({}))) as { ok?: boolean; proveedores?: MapaProveedores }
    if (!r.ok || !d || !d.ok || !d.proveedores || typeof d.proveedores !== 'object') return {}
    return d.proveedores
  } catch {
    return {}
  }
}

/** Completa `proveedor` donde viene vacío. El texto que ya está ⛔ se pisa. Muta y devuelve cuántos completó. */
export function completarProveedor(productos: { id: number | string; proveedor?: string | null }[], mapa: MapaProveedores): number {
  let n = 0
  for (const p of productos) {
    if (p.proveedor && String(p.proveedor).trim()) continue
    const nombre = mapa[String(p.id)]
    if (nombre) {
      p.proveedor = nombre
      n++
    }
  }
  return n
}
