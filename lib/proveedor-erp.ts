/**
 * El proveedor de cada producto según Areben Gestión, para completar el que la copia de GN trae vacío (ver
 * `api/_proveedor-erp.js`: lo que entró por Ingresos quedaba fuera de «Ventas por proveedor», Darío 1-dic).
 *
 * 🔴 **Nunca lanza**, como `traerCostos`: es un enriquecimiento. Si la puerta falla, el análisis queda como antes.
 */
import { apiFetch } from './api-fetch'
import type { Marca } from './nav.datos'

export type MapaProveedores = Record<string, string>
/** Lo que trae la puerta: el nombre del proveedor y el código del proveedor (Darío 1-dic), por id de producto. */
export type DatosErp = { proveedores: MapaProveedores; codigos: MapaProveedores }

export async function traerProveedoresErp(marca: Marca): Promise<DatosErp> {
  const vacio: DatosErp = { proveedores: {}, codigos: {} }
  try {
    const r = await apiFetch('/api/datos?recurso=proveedor-erp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ store: marca }),
    })
    const d = (await r.json().catch(() => ({}))) as { ok?: boolean; proveedores?: MapaProveedores; codigos?: MapaProveedores }
    if (!r.ok || !d || !d.ok || !d.proveedores || typeof d.proveedores !== 'object') return vacio
    return { proveedores: d.proveedores, codigos: d.codigos && typeof d.codigos === 'object' ? d.codigos : {} }
  } catch {
    return vacio
  }
}

const clave = (s: string) => s.trim().toLowerCase()

/**
 * Completa `proveedor` donde viene vacío. El texto que ya está ⛔ se pisa. Muta y devuelve cuántos completó.
 * 🔑 Si el nombre del ERP ya aparece escrito de otra forma («PSYCHIC» vs «Psychic»), se usa la forma que ya está: si no,
 * el filtro de proveedor muestra dos y al elegir uno se pierden los del otro (Darío 1-dic, Psychic del 12/11 no salía).
 */
export function completarProveedor(productos: { id: number | string; proveedor?: string | null }[], mapa: MapaProveedores): number {
  const escrito = new Map<string, string>()
  for (const p of productos) {
    const t = p.proveedor ? String(p.proveedor).trim() : ''
    if (t && !escrito.has(clave(t))) escrito.set(clave(t), t)
  }
  let n = 0
  for (const p of productos) {
    if (p.proveedor && String(p.proveedor).trim()) continue
    const nombre = mapa[String(p.id)]
    if (nombre && nombre.trim()) {
      p.proveedor = escrito.get(clave(nombre)) ?? nombre.trim()
      n++
    }
  }
  return n
}

/** Pone el código del proveedor del ERP en cada producto que lo tiene, para el buscador (Darío 1-dic). Muta. */
export function completarCodigo(productos: { id: number | string; codigo_proveedor?: string | null }[], codigos: MapaProveedores): void {
  for (const p of productos) {
    const c = codigos[String(p.id)]
    if (c) p.codigo_proveedor = c
  }
}
