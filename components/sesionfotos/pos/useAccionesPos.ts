'use client'

import { useCallback } from 'react'
import { destinosDe, type HistorialSolicitudes } from '@/components/solicitudes/useHistorialSolicitudes'
import { DEPOSITO_DE, refSalida } from '@/lib/erp/salida-solicitud.core.js'
import { cerrarPreparacion, ladoDe, pedidoDeLado, type SolicitudPos } from '@/lib/sesionfotos/pos'
import { salidaDeLado } from '@/lib/sesionfotos/ventas'
import type { ItemSolicitud, Origen, Solicitud } from '@/lib/sesionfotos/tipos'
import type { Linea } from '@/lib/lineas'

export type ResultadoCierre = { sol: SolicitudPos; noEncontrados: ItemSolicitud[]; docs: Array<{ linea: string; numero?: number; ref: string }> } | { error: string }

/**
 * Las acciones de la pantalla sobre UNA solicitud, siempre sobre la versión FRESCA de la base (`persistir` re-lee y escribe
 * sólo el diff): así dos personas trabajando a la vez ⛔ se pisan. Devuelven cómo quedó la solicitud (o `null` si ⛔ se guardó).
 */
export function useAccionesPos(sf: HistorialSolicitudes<Solicitud>, linea: Linea) {
  const { persistir } = sf

  /** Aplica `fn` a la solicitud `id` re-leída y devuelve el resultado guardado. */
  const aplicar = useCallback(
    async (id: string, fn: (s: SolicitudPos) => SolicitudPos): Promise<SolicitudPos | null> => {
      let out: SolicitudPos | null = null
      // `persistir` aplica `fn` dos veces (lo de pantalla y lo re-leído): vale lo que quedó GUARDADO.
      const ok = await persistir((l) => l.map((x) => (x.id === id ? fn(x as SolicitudPos) : x)), {
        alGuardar: (g) => {
          out = (g.find((x) => x.id === id) as SolicitudPos | undefined) ?? null
        },
      })
      return ok ? out : null
    },
    [persistir],
  )

  /**
   * «Cerrar preparación» de un lado: su salida en Areben Gestión (sólo lo escaneado que ⛔ salió) y, con lo que contestó,
   * el lado cerrado. Si la salida se anotó pero la solicitud ⛔ se guardó, volver a apretar ⛔ duplica: la salida se reconoce
   * por su referencia (`id:depósito:tanda`) y vuelve la misma.
   */
  const cerrarLado = useCallback(
    async (fresca: SolicitudPos, o: Origen, por: string): Promise<ResultadoCierre> => {
      if (ladoDe(fresca, o).cerrada) return { sol: fresca, noEncontrados: [], docs: [] }
      const pedido = pedidoDeLado(fresca, o)
      const deps = (DEPOSITO_DE as Record<string, Record<Origen, string>>)[linea] || DEPOSITO_DE.zattia
      const r = await salidaDeLado(fresca, o, pedido, { store: destinosDe(linea).gn, refFallback: refSalida(fresca.id, deps[o], pedido.tanda) })
      if ('error' in r) return { error: r.error }
      let noEncontrados: ItemSolicitud[] = []
      const sol = await aplicar(fresca.id, (x) => {
        const c = cerrarPreparacion(x, o, { por, ts: Date.now(), docs: r.docs })
        noEncontrados = c.noEncontrados
        return c.sol
      })
      if (!sol) return { error: 'La salida quedó en Areben Gestión pero la solicitud no se guardó. Volvé a cerrar la preparación: no se duplica.' }
      return { sol, noEncontrados, docs: r.docs }
    },
    [aplicar, linea],
  )

  return { aplicar, cerrarLado }
}

export type AccionesPos = ReturnType<typeof useAccionesPos>
