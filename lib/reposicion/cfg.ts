/**
 * Lectura de la config compartida de Reposición (REPO_API). Port de repoCfgLoad
 * (index.html:11310): GET `?store=<marca>`, con defaults ante error/falta. Es la
 * MISMA config que `lib/sesionfotos/cfg.ts` lee para `prioridadRetiro`; acá se
 * expone entera (Conteo necesita `catsOff`; Reposición, todo).
 */

import { apiFetch } from '../api-fetch'
import type { Marca } from '../nav.datos'
import { leerEscaneo } from './escaneo'
import { repoCfgDefault, type RepoCfg } from './tipos'

const REPO_API = 'https://bdi-catalogo.vercel.app/api/reposicion'

/** La config guardada, o TIRA si no se pudo leer: para leer y volver a guardar (⛔ guardar los defaults encima de lo real). */
export async function leerRepoConfigOTirar(marca: Marca): Promise<RepoCfg> {
  const r = await apiFetch(`${REPO_API}?store=${marca}`)
  const d = await r.json()
  if (!d || !d.ok || !d.config) throw new Error(d?.error || 'No se pudo leer la configuración de Reposición.')
  const c = d.config
  return {
    mins: c.mins || {},
    apagados: (c.apagados || []).map(String),
    defaultMin: c.defaultMin ?? 4,
    reservaDeposito: c.reservaDeposito ?? 1,
    reservaTodos: c.reservaTodos ?? true,
    topes: c.topes || {},
    catsOff: c.catsOff || [],
    prioridadRetiro: c.prioridadRetiro === 'local' ? 'local' : 'deposito',
    // Sin esta línea, el primer guardado desde la pantalla borraba los modos y parámetros:
    // se guarda la config entera que se leyó, y lo que no se leyó no existe.
    ...(c.ventas && typeof c.ventas === 'object' ? { ventas: c.ventas } : {}),
    ...(c.ventasStunned && typeof c.ventasStunned === 'object' ? { ventasStunned: c.ventasStunned } : {}),
    ...(c.enPreparacion && typeof c.enPreparacion === 'object' ? { enPreparacion: c.enPreparacion } : {}),
    ...(c.listos && typeof c.listos === 'object' ? { listos: c.listos } : {}),
    ...(leerEscaneo(c.escaneo) ? { escaneo: leerEscaneo(c.escaneo) } : {}),
    ...(typeof c.campaniaEtiqueta === 'string' && c.campaniaEtiqueta ? { campaniaEtiqueta: c.campaniaEtiqueta } : {}),
  }
}

export async function leerRepoConfig(marca: Marca): Promise<RepoCfg> {
  try {
    return await leerRepoConfigOTirar(marca)
  } catch {
    return repoCfgDefault()
  }
}
