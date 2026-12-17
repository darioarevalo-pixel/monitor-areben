'use client'

import { useState } from 'react'
import { useSesion } from '@/components/SesionProvider'
import { useMonitorStore } from '@/store/useMonitorStore'
import { veVentasHistoricas } from '@/lib/permisos'
import { actualizarInventario } from '@/lib/actualizar-inventario'
import { color, useToast } from '@/components/ui'

/**
 * "🔄 Actualizar inventario": copia de Areben Gestión lo cambiado hoy (`lib/actualizar-inventario.ts`) y
 * recarga el store. Hasta el 17-dic-2026 corría un workflow de GitHub de 1 a 2 minutos y decía «Pidiendo a
 * GN…» cuando ya ⛔ leía nada de Gestión Nube (Tablero 1014).
 */
export function BotonActualizarInventario() {
  const toast = useToast()
  const { marca, perfil } = useSesion()
  const cargar = useMonitorStore((s) => s.cargar)
  const [syncing, setSyncing] = useState(false)
  const [label, setLabel] = useState('🔄 Actualizar inventario')

  async function actualizar() {
    if (syncing) return
    setSyncing(true)
    try {
      setLabel('⏳ Actualizando…')
      await actualizarInventario(marca)
      setLabel('↻ Recargando…')
      await cargar(marca, veVentasHistoricas(perfil, marca), true)
      // `cargar` ⛔ tira: deja el error en el store. Sin mirarlo, el cartel verde saldría sin datos nuevos.
      const { estado, error } = useMonitorStore.getState()
      if (estado === 'error') throw new Error(error || 'no se pudieron volver a cargar los datos')
      toast.ok('Inventario actualizado (' + marca.toUpperCase() + ')')
    } catch (e) {
      toast.error('No se pudo actualizar el inventario: ' + (e as Error).message)
    } finally {
      setSyncing(false)
      setLabel('🔄 Actualizar inventario')
    }
  }

  return (
    <button
      className="btn-sm"
      onClick={actualizar}
      disabled={syncing}
      title="Trae de Areben Gestión los productos, los precios y el stock de ahora"
      style={{ background: '#fff', border: `1px solid ${color.line2}`, whiteSpace: 'nowrap' }}
    >
      {label}
    </button>
  )
}
