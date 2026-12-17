'use client'

import { useCallback, useState } from 'react'
import { useSesion } from '@/components/SesionProvider'
import { useMonitorStore } from '@/store/useMonitorStore'
import { veVentasHistoricas } from '@/lib/permisos'
import { color, useToast } from '@/components/ui'

/**
 * Releer el espejo de Supabase salteando el caché de IndexedDB (TTL 6 h, `lib/cache.ts`).
 * ⛔ Trae los productos y precios cambiados hoy — para eso está `BotonActualizarInventario`, que
 * primero los copia de Areben Gestión (`lib/actualizar-inventario.ts`).
 *
 * Existe porque las dos cosas vivían en un solo botón: el caso más común es "ya sincronicé,
 * mostrámelo", y ahí esperar el sync entero es tiempo tirado. Es la mitad barata de
 * `BotonActualizarInventario.tsx:27-29` (el `cargar(..., true)` sin la copia).
 *
 * El hook va aparte del botón porque cada sección usa su propio molde visual: Etiquetas monta
 * el `<BotonRecargar/>` (clase `btn-sm`, igual que su vecino) y Reposición lo cablea a un
 * `<Button>` del kit.
 */
export function useRecargarDatos(): { recargar: () => Promise<void>; cargando: boolean } {
  const toast = useToast()
  const { marca, perfil } = useSesion()
  const cargar = useMonitorStore((s) => s.cargar)
  const [cargando, setCargando] = useState(false)

  const recargar = useCallback(async () => {
    if (cargando) return
    setCargando(true)
    try {
      await cargar(marca, veVentasHistoricas(perfil, marca), true)
      toast.ok('Datos recargados (' + marca.toUpperCase() + ')')
    } catch (e) {
      toast.error('No se pudo recargar: ' + (e as Error).message)
    } finally {
      setCargando(false)
    }
  }, [cargando, cargar, marca, perfil, toast])

  return { recargar, cargando }
}

export function BotonRecargar() {
  const { recargar, cargando } = useRecargarDatos()
  return (
    <button
      className="btn-sm"
      onClick={() => void recargar()}
      disabled={cargando}
      title="Vuelve a cargar los datos de esta pantalla"
      style={{ background: '#fff', border: `1px solid ${color.line2}`, whiteSpace: 'nowrap' }}
    >
      {cargando ? '↻ Recargando…' : '↻ Recargar'}
    </button>
  )
}
