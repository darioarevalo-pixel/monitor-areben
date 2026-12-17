/**
 * «Actualizar inventario»: copia de Areben Gestión los productos, precios, costos y códigos cambiados hoy, y corrige el
 * stock que no coincida (`api/_actualizar-inventario.js`). Segundos, ⛔ los 1 a 2 minutos del workflow de GitHub.
 * ⛔ Recarga la pantalla: eso lo decide cada llamador.
 *
 * 🔑 **TIRA si algo falla**, con el motivo: ⛔ hay un `false` que se pueda descartar (el incidente del 4-sep-2026,
 * `tests/reposicion-sync-reloj.test.ts`). Quien llama lo muestra en rojo y ⛔ dice «actualizado».
 */
import { apiFetch } from './api-fetch'
import type { Marca } from './nav'

export type InventarioActualizado = { productos: number; stock: number; leidoEn: string }

export async function actualizarInventario(marca: Marca): Promise<InventarioActualizado> {
  const r = await apiFetch('/api/deposito?recurso=actualizar-inventario', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ marca }),
  })
  const d = (await r.json().catch(() => null)) as (InventarioActualizado & { ok?: boolean; error?: string }) | null
  if (!r.ok || !d?.ok) throw new Error(d?.error || `Areben Gestión no contestó (${r.status}).`)
  return d
}
