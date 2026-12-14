/**
 * Dónde se hizo un reporte (Bruno, 13-dic-2026: «en el ERP no identifica el lugar donde se genera el reporte, lo resume
 * como erp»). El botón «Reportar un problema» vive AFUERA de las pantallas (es hermano del ERP en la página), así que no sabe
 * en qué pestaña ni en qué venta está la persona: la pantalla lo anota acá y el botón lo lee al guardar.
 *
 * Son dos partes: el LUGAR (la pestaña, que fija el ERP) y el DETALLE (lo abierto encima, p. ej. la ficha de una venta).
 * Cada una se limpia sola al desmontarse quien la fijó (`useLugarReporte`), para que un reporte ⛔ cargue una venta ya cerrada.
 */
import { useEffect } from 'react'

let lugar: string | null = null
let detalle: string | null = null

const SEP = ' › '

/** Junta las partes con «›», sin vacías y sin repetir la de al lado («Ventas › Ventas › Por venta» ⇒ «Ventas › Por venta»). */
export function unirLugar(partes: Array<string | null | undefined>): string {
  const limpias = partes.map((p) => (p ?? '').trim()).filter(Boolean)
  return limpias.filter((p, i) => i === 0 || p.toLowerCase() !== limpias[i - 1].toLowerCase()).join(SEP)
}

/** Lo que se guarda en el reporte: el lugar y el detalle, o `respaldo` (la sección del monitor) si ninguna pantalla dijo nada. */
export function lugarDelReporte(respaldo: string | null): string | null {
  const t = unirLugar([lugar, detalle])
  return t || respaldo
}

/** La pantalla dice dónde está la persona mientras está montada. `parte`: 'lugar' (la pestaña) o 'detalle' (lo abierto encima). */
export function useLugarReporte(texto: string | null, parte: 'lugar' | 'detalle' = 'lugar') {
  useEffect(() => {
    if (parte === 'lugar') lugar = texto
    else detalle = texto
    return () => {
      if (parte === 'lugar' && lugar === texto) lugar = null
      if (parte === 'detalle' && detalle === texto) detalle = null
    }
  }, [texto, parte])
}

/**
 * Para la lista: los reportes de antes del 13-dic dicen sólo «erp», pero guardaron la dirección (`/erp/ventas`). Si la sección
 * es la clave pelada, se le suma lo que dice la dirección, para que ⛔ quede «erp» a secas.
 */
export function lugarParaMostrar(seccion: string | null, url: string | null): string | null {
  if (seccion !== 'erp' || !url) return seccion
  const partes = url.split('?')[0].split('/').filter(Boolean).slice(1)
  const titulo = (k: string) => (k.charAt(0).toUpperCase() + k.slice(1)).replace(/-/g, ' ')
  return unirLugar(['Areben Gestión', ...partes.map(titulo)])
}
