'use client'

/**
 * El autoguardado de una solicitud (debounce + copia en la compu + reintento) y sus dos avisos. Era de `SesionFotos.tsx`; vive
 * aparte desde el 13-dic-2026 porque lo usan las DOS pantallas: la de siempre (`SolicitudesInner`, también Solicitudes
 * internas) y la de la forma del POS (`components/sesionfotos/pos/`). Movido sin cambios.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { eliminarRespaldoSiIgual, guardarRespaldo, type Respaldo } from '@/lib/sesionfotos/respaldo'
import type { Solicitud } from '@/lib/sesionfotos/tipos'
import { color } from '@/components/ui'

/** Cada cuánto se reintenta solo un guardado que falló. */
const REINTENTO_MS = 20_000
export const unaSola = (w: Solicitud): Solicitud[] => [w]
export const lasTodas = (ws: Solicitud[]): Solicitud[] => ws

/**
 * Autoguardado con debounce (500 ms, como el legacy) + flush al desmontar para no
 * perder el último escaneo si se toca "Volver" antes de que dispare. `persistUno`
 * tiene que ser estable (useCallback) o el debounce se reinicia en cada render.
 *
 * 🔴 **16-oct-2026: un guardado que falla ya no se pierde callado.** Antes se daba por guardado
 * apenas se mandaba: si la base contestaba que no (a Lorena se le cortó la sesión a mitad de una
 * devolución de una hora), lo escaneado quedaba sólo en la pestaña y ella seguía escaneando sin
 * saberlo. Ahora:
 *  - `guardado` es lo último que la base **confirmó**, no lo último que se mandó;
 *  - cada cambio sin confirmar queda copiado en la compu (`lib/sesionfotos/respaldo.ts`) hasta que
 *    la base lo confirma;
 *  - si falla, `sinGuardar` frena el escaneo en pantalla y se reintenta solo cada 20 s, al volver a
 *    la pestaña y al volver la conexión — así, volver a entrar en otra pestaña alcanza.
 */
export function useAutosave<T>(
  work: T,
  inicial: T,
  persistUno: (w: T, opts?: { silencioso?: boolean }) => Promise<boolean>,
  aLista: (w: T) => Solicitud[],
  /** Hay en la compu una copia igual a lo abierto: se vuelve a mandar al abrir (ver `clasificarRespaldos`). */
  confirmarAlAbrir = false,
): { sinGuardar: boolean; guardando: boolean; reintentar: () => void } {
  const guardado = useRef<T | null>(confirmarAlAbrir ? null : inicial)
  const actual = useRef(inicial)
  const enVuelo = useRef(false)
  const [sinGuardar, setSinGuardar] = useState(false)
  const [guardando, setGuardando] = useState(false)

  const intentar = useCallback(
    async (silencioso: boolean): Promise<void> => {
      if (enVuelo.current) return
      enVuelo.current = true
      try {
        // En vuelta: lo escaneado mientras volvía la respuesta todavía no se guardó.
        let callado = silencioso
        while (actual.current !== guardado.current) {
          const w = actual.current
          let ok = false
          try {
            ok = await persistUno(w, { silencioso: callado })
          } catch {
            ok = false
          }
          if (!ok) {
            setSinGuardar(true)
            return
          }
          guardado.current = w
          for (const s of aLista(w)) eliminarRespaldoSiIgual(s)
          callado = false
        }
        setSinGuardar(false)
      } finally {
        enVuelo.current = false
      }
    },
    [persistUno, aLista],
  )

  useEffect(() => {
    actual.current = work
    if (work === guardado.current) return
    for (const s of aLista(work)) guardarRespaldo(s)
    const t = setTimeout(() => void intentar(false), 500)
    return () => clearTimeout(t)
  }, [work, intentar, aLista])

  useEffect(() => {
    if (!sinGuardar) return
    const otraVez = () => void intentar(true)
    const t = setInterval(otraVez, REINTENTO_MS)
    window.addEventListener('focus', otraVez)
    window.addEventListener('online', otraVez)
    return () => {
      clearInterval(t)
      window.removeEventListener('focus', otraVez)
      window.removeEventListener('online', otraVez)
    }
  }, [sinGuardar, intentar])

  // 🔴 14-dic-2026: el guardado al SALIR corría en cada redibujo. Dependía de `persistUno`, que cambia cada vez que se relee
  // la lista (la solicitud llega como un objeto nuevo): guardar → releer → redibujar → guardar otra vez. Con un guardado sin
  // confirmar eran 111 lecturas de la lista en un segundo y el navegador cortaba todo con «Failed to fetch». Ahora corre una
  // sola vez, al salir de verdad, con lo último de `persistUno`; y si ya hay un guardado en vuelo, ése termina el trabajo.
  const persistRef = useRef(persistUno)
  const aListaRef = useRef(aLista)
  useEffect(() => {
    persistRef.current = persistUno
    aListaRef.current = aLista
  }, [persistUno, aLista])
  useEffect(() => {
    return () => {
      const w = actual.current
      if (w === guardado.current || enVuelo.current) return
      void persistRef.current(w).then((ok) => {
        if (!ok) return
        guardado.current = w
        for (const s of aListaRef.current(w)) eliminarRespaldoSiIgual(s)
      })
    }
  }, [])

  const reintentar = useCallback(() => {
    setGuardando(true)
    void intentar(false).finally(() => setGuardando(false))
  }, [intentar])

  return { sinGuardar, guardando, reintentar }
}

/**
 * Los dos avisos del guardado, arriba de los escaneos: que lo escaneado **no se está guardando**
 * (frena el escaneo), y que quedaron escaneos de una vez anterior **sin guardar** en esta compu.
 */
export function AvisoGuardado({
  sinGuardar,
  guardando,
  onReintentar,
  pendientes,
  onRecuperar,
  onEliminar,
}: {
  sinGuardar: boolean
  guardando: boolean
  onReintentar: () => void
  pendientes: Respaldo[]
  onRecuperar: () => void
  onEliminar: () => void
}) {
  const caja = { borderRadius: 9, padding: '10px 12px', marginBottom: 10, fontSize: 13, position: 'sticky' as const, top: 0, zIndex: 5 }
  const boton = { height: 'auto', borderRadius: 8, padding: '6px 12px', fontSize: 12, fontWeight: 600, cursor: 'pointer' }
  if (sinGuardar) {
    return (
      <div role="alert" style={{ ...caja, background: color.dangerBg, border: `2px solid ${color.dangerBorder}`, color: color.dangerInk }}>
        <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 4 }}>⚠ Lo que escaneás no se está guardando</div>
        <div style={{ marginBottom: 8 }}>
          Pará de escanear. Abrí el Monitor en otra pestaña y volvé a entrar con tu usuario, sin cerrar esta. Lo escaneado está a salvo
          en esta compu y se guarda solo apenas se pueda.
        </div>
        <button onClick={onReintentar} disabled={guardando} style={{ ...boton, border: 'none', background: color.dangerInk, color: '#fff' }}>
          {guardando ? 'Guardando…' : 'Guardar ahora'}
        </button>
      </div>
    )
  }
  if (!pendientes.length) return null
  const ts = Math.max(...pendientes.map((r) => r.ts))
  const hora = new Date(ts).toLocaleString('es-AR', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' })
  return (
    <div role="alert" style={{ ...caja, background: color.warningBg, border: `2px solid ${color.warningBorder}`, color: color.warningInk }}>
      <div style={{ fontWeight: 700, marginBottom: 4 }}>Quedaron escaneos sin guardar ({hora})</div>
      <div style={{ marginBottom: 8 }}>Se guardaron en esta compu cuando se cortó. Recuperalos antes de seguir escaneando.</div>
      <button onClick={onRecuperar} style={{ ...boton, border: 'none', background: color.brandSolid, color: '#fff', marginRight: 8 }}>
        Recuperar
      </button>
      <button
        onClick={() => {
          if (window.confirm(`¿Eliminar los escaneos sin guardar (${hora})? No se pueden recuperar después.`)) onEliminar()
        }}
        style={{ ...boton, border: `1px solid ${color.warningBorder}`, background: '#fff', color: color.warningInk }}
      >
        Eliminar
      </button>
    </div>
  )
}
