/**
 * **Escaneo: Origen / Destino** (Bruno 12-dic-2026), en Configurar, por línea y por sentido. Puro.
 *
 * - **Origen**: se escanea al preparar (como siempre: Lorena en el depósito para la Reposición, el local para la Devolución).
 * - **Destino**: se prepara con el papel de 80 mm y se escanea al recibir.
 *
 * Por defecto todo es Origen, salvo la Devolución de BDI, que va en Destino: hoy la escanea Lorena en el depósito, un modelo
 * por vez (Darío 10-nov-2026). La preparación con el lector es la misma pantalla; cambia sólo dónde se usa y el botón:
 * **Preparar / Seguir preparando** en Origen, **Recibir / Seguir recibiendo** en Destino, como en Transferencias.
 */

import type { SentidoArmado } from './armado'
import type { LineaZ } from './porVentas'
import type { RepoCfg } from './tipos'

export type Escaneo = 'origen' | 'destino'
export type SentidoEscaneo = 'llevar' | 'devolver'
/** Lo que se guarda en la config: `{ [línea]: { llevar?, devolver? } }`. Lo que no está, va por defecto. */
export type CfgEscaneo = Partial<Record<LineaZ, Partial<Record<SentidoEscaneo, Escaneo>>>>

export const escaneoPorDefecto = (linea: LineaZ, sentido: SentidoArmado): Escaneo => (linea === 'bdi' && sentido === 'devolver' ? 'destino' : 'origen')

export function escaneoDe(cfg: Pick<RepoCfg, 'escaneo'>, linea: LineaZ, sentido: SentidoArmado): Escaneo {
  // Lo de un pedido mayorista lo escanea siempre el Local, que es quien lo junta (Bruno 28-dic-2026).
  if (sentido !== 'llevar' && sentido !== 'devolver') return 'origen'
  const v = cfg.escaneo?.[linea]?.[sentido]
  return v === 'origen' || v === 'destino' ? v : escaneoPorDefecto(linea, sentido)
}

/** Cambia el ajuste de una línea y un sentido, sin tocar lo demás. */
export function conEscaneo<T extends Pick<RepoCfg, 'escaneo'>>(cfg: T, linea: LineaZ, sentido: SentidoEscaneo, v: Escaneo): T {
  return { ...cfg, escaneo: { ...(cfg.escaneo || {}), [linea]: { ...(cfg.escaneo?.[linea] || {}), [sentido]: v } } }
}

/** El botón que arranca la preparación, y el que la retoma (§5: Preparar · Recibir, como Transferencias). */
export function botonEscaneo(e: Escaneo, empezado: boolean): string {
  if (e === 'destino') return empezado ? 'Seguir recibiendo' : 'Recibir'
  return empezado ? 'Seguir preparando' : 'Preparar'
}

/** Sanea lo leído de la config: sólo líneas y sentidos conocidos con un valor válido. */
export function leerEscaneo(x: unknown): CfgEscaneo | undefined {
  if (!x || typeof x !== 'object') return undefined
  const out: CfgEscaneo = {}
  for (const l of ['zattia', 'stunned', 'bdi'] as LineaZ[]) {
    const v = (x as Record<string, unknown>)[l]
    if (!v || typeof v !== 'object') continue
    for (const s of ['llevar', 'devolver'] as SentidoEscaneo[]) {
      const e = (v as Record<string, unknown>)[s]
      if (e === 'origen' || e === 'destino') out[l] = { ...(out[l] || {}), [s]: e }
    }
  }
  return Object.keys(out).length ? out : undefined
}
