/**
 * Lecturas y guardado de Reposición. El inventario (Local+Depósito) y las ventas del local salen DIRECTO de Areben
 * Gestión (`leerReposicionErp`, 25-nov-2026); la config se guarda en REPO_API (compartida). Read-only sobre stock.
 */

import { apiFetch } from '../api-fetch'
import type { Marca } from '../nav.datos'
import type { IngresoZattia } from './enPreparacion'
import type { RepoCfg } from './tipos'
import type { FilaInvRepo } from './inventario'
import { conUbicacionDelErp } from '@/lib/ubicaciones/erp-cliente'

const REPO_API = 'https://bdi-catalogo.vercel.app/api/reposicion'

/** Lo que Reposición lee de Areben Gestión (`api/_reposicion-erp.js`). */
export type DatosRepoErp = {
  /** Local + Depósito por variante, con la ubicación del ERP en `observation`. */
  inventario: FilaInvRepo[]
  /** Unidades vendidas que descuentan del Local, por ventana de días y variante (`pid_sid`). */
  ventas: Record<number, Record<string, number>>
  /** Zattia: el último ingreso de compra de cada producto (`enPreparacion.ts`). Vacío en BDI. */
  ingresos: IngresoZattia[]
  /** Cuándo el servidor leyó el libro: ES la hora del stock (⛔ hay una copia de por medio). */
  leidoEn: Date
}

/**
 * El stock y las ventas del local DIRECTO de Areben Gestión (Darío, 25-nov-2026). Antes salían del espejo de GN, que desde
 * el corte se llena una vez por día y cuya hora (`sync_state`) ya ⛔ se movía: la pantalla mostraba stock de la mañana con
 * una hora vieja. Ver `lib/reposicion/erp.core.js`.
 *
 * BDI: sólo el local. Zattia: local + Tienda Nube (el online se despacha desde el local). 🔴 Si Areben Gestión ⛔ contesta,
 * TIRA: una lista vacía parecería «no hay nada que reponer».
 */
export async function leerReposicionErp(marca: Marca, dias: number[]): Promise<DatosRepoErp> {
  const r = await apiFetch(`/api/deposito?recurso=reposicion-erp&marca=${marca}&dias=${[...new Set(dias)].join(',')}`)
  const d = await r.json().catch(() => null)
  if (!r.ok || !d || !Array.isArray(d.inventario)) throw new Error(d?.error || `No se pudo leer Areben Gestión (HTTP ${r.status})`)
  // La ubicación vive SÓLO en el ERP desde el corte (motor sql/066): ordena el armado y la columna «Ubic.» del PDF.
  const inventario = await conUbicacionDelErp(marca, d.inventario as FilaInvRepo[])
  return { inventario, ventas: d.ventas || {}, ingresos: Array.isArray(d.ingresos) ? d.ingresos : [], leidoEn: new Date(d.leidoEn) }
}

/** Guarda la config compartida (mins/topes/apagados/…). Port de repoCfgSave @11314. */
export async function guardarRepoConfig(marca: Marca, config: RepoCfg): Promise<{ ok: boolean; error?: string }> {
  try {
    const r = await apiFetch(`${REPO_API}?store=${marca}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ store: marca, config }),
    })
    const d = await r.json()
    return { ok: !!d.ok, error: d.error }
  } catch {
    return { ok: false, error: 'error de conexión' }
  }
}
