'use client'

/**
 * El grupo **Exhibición** en la lista de Reposición de BDI (Bruno, 23-dic-2026): lo que la pantalla Exhibición mandó más lo que se
 * busca y se carga acá, cada funda con su lugar en la pared. Las reglas están en `lib/reposicion/exhibicion.ts`.
 */

import { useEffect, useState } from 'react'
import { leerExhibicion, sacarDeExhibicion, type CambioEnReposicion, type LineaPedido } from '@/lib/reposicion/armado'
import { buscarFundas, lineaNuevaExhib, lineasDelGrupo, type LineaExhib } from '@/lib/reposicion/exhibicion'
import { celularDe } from '@/lib/exhibicion-bdi/reglas.core.js'
import type { RepoItem } from '@/lib/reposicion/tipos'
import { Button, color, font, space, useToast } from '@/components/ui'
import { FotoProducto } from './partes'

/** `activo`: BDI y quien arma la lista. `clave` cambia con cada lectura del stock: se vuelve a leer a la par. */
export function useExhibicionRepo({ activo, clave, enviadas, ubicDe }: { activo: boolean; clave: string | number; enviadas: LineaPedido[]; ubicDe: Record<string, string> }) {
  const toast = useToast()
  const [leido, setLeido] = useState<{ activa: boolean; cambios: CambioEnReposicion[] } | null>(null)
  const [error, setError] = useState(false)
  const [nuevas, setNuevas] = useState<LineaExhib[]>([])
  const [lugares, setLugares] = useState<Record<string, string>>({})
  const [sacadas, setSacadas] = useState<string[]>([])
  useEffect(() => {
    if (!activo) return
    let vivo = true
    leerExhibicion()
      .then((d) => { if (vivo) { setLeido({ activa: d.activa === true, cambios: d.cambios ?? [] }); setError(false) } })
      .catch(() => vivo && setError(true))
    return () => { vivo = false }
  }, [activo, clave])

  const lineas = activo ? lineasDelGrupo({ cambios: leido?.cambios ?? [], enviadas, nuevas, lugares, sacadas, ubicDe }) : []
  return {
    lineas,
    disponible: activo && leido?.activa === true,
    error: activo && error,
    tocado: nuevas.length > 0 || Object.keys(lugares).length > 0,
    agregar: (it: RepoItem) => setNuevas((x) => [...x, lineaNuevaExhib(it, crypto.randomUUID())]),
    ponerLugar: (ref: string, texto: string) => setLugares((x) => ({ ...x, [ref]: texto.toUpperCase().trim() })),
    sacar: async (ref: string) => {
      if (leido?.cambios.some((c) => c.id === ref)) {
        try {
          await sacarDeExhibicion(ref)
          setLeido((x) => x && { ...x, cambios: x.cambios.filter((c) => c.id !== ref) })
          toast.ok('Volvió a Pendientes en Exhibición.')
        } catch (e) {
          return toast.error((e as Error).message)
        }
      }
      setNuevas((x) => x.filter((l) => l.exhib.ref !== ref))
      setSacadas((x) => [...x, ref])
    },
    limpiar: () => { setNuevas([]); setLugares({}) },
  }
}

export function BuscadorFundas({ inv, lineas, fotoDe, onAgregar }: { inv: RepoItem[]; lineas: LineaExhib[]; fotoDe: (it: { sku?: string; name: string }) => string | null; onAgregar: (it: RepoItem) => void }) {
  const [q, setQ] = useState('')
  const usadas: Record<string, number> = {}
  for (const l of lineas) usadas[`${l.pid}_${l.sid}`] = (usadas[`${l.pid}_${l.sid}`] || 0) + 1
  const res = buscarFundas(inv, q, usadas)
  return (
    <div style={{ padding: `${space[3]}px ${space[4]}px`, borderTop: `1px solid ${color.bg2}`, display: 'flex', flexDirection: 'column', gap: space[2] }}>
      <input className="mo-input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar funda…" aria-label="Buscar funda para exhibir" style={{ maxWidth: 420 }} />
      {q.trim().length >= 2 && !res.length && <div style={{ fontSize: font.sm, color: color.mut }}>Ninguna funda coincide con «{q.trim()}».</div>}
      {res.map((p) => (
        <div key={p.pid} style={{ display: 'flex', gap: space[3], alignItems: 'center', flexWrap: 'wrap' }}>
          <FotoProducto src={fotoDe(p)} nombre={p.name} size={30} />
          <b style={{ flex: '0 1 220px', fontSize: font.base }}>{p.name}</b>
          {p.celulares.map(({ it, hay }) => (
            <Button key={it.vid} size="sm" variant="outline" title="Celular · unidades en Depósito" aria-label={`Agregar ${p.name} ${it.size}, ${hay} en Depósito`} onClick={() => { onAgregar(it); setQ('') }}>
              {celularDe(it.size)} · {hay}
            </Button>
          ))}
        </div>
      ))}
    </div>
  )
}
