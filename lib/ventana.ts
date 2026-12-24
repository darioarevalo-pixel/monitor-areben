import { useEffect } from 'react'

/**
 * El nombre y el ícono de la VENTANA del navegador (Bruno 24-dic, #fafddd11): con la Caja de Zattia, la de BDI, el monitor y
 * Areben Gestión abiertas a la vez, las cuatro decían «Monitor AREBEN SRL» con el mismo ícono.
 *   «Caja Zattia» · «Reposición · Monitor» · «Stock · Areben Gestión»
 */
export const TITULO_BASE = 'Monitor AREBEN SRL'

export type IconoVentana = 'caja' | 'gestion' | 'monitor'

const letra = (l: string, fondo: string) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="96" fill="${fondo}"/><text x="256" y="376" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="800" font-size="340" fill="#fff">${l}</text></svg>`,
  )}`

/** El del monitor es `app/icon.png`, que ya pone Next: acá van sólo los otros dos. */
const ICONOS: Record<Exclude<IconoVentana, 'monitor'>, string> = { caja: letra('C', '#067647'), gestion: letra('G', '#b54708') }

/** `titulo: null` ⇒ ⛔ toca nada (los portales públicos, el login, y la página cuando manda la Caja o Areben Gestión). */
export function useVentana(titulo: string | null, icono: IconoVentana = 'monitor') {
  useEffect(() => {
    if (!titulo) return
    const href = icono === 'monitor' ? null : ICONOS[icono]
    const antes = new Map<HTMLLinkElement, { href: string | null; type: string | null }>()
    const poner = () => {
      if (document.title !== titulo) document.title = titulo
      if (!href) return
      document.head.querySelectorAll<HTMLLinkElement>('link[rel="icon"]').forEach((l) => {
        if (l.getAttribute('href') === href) return
        antes.set(l, { href: l.getAttribute('href'), type: l.getAttribute('type') })
        l.setAttribute('type', 'image/svg+xml')
        l.setAttribute('href', href)
      })
    }
    poner()
    // Next vuelve a escribir el <head> al navegar, después de este efecto: se repone.
    const mira = new MutationObserver(poner)
    mira.observe(document.head, { childList: true, subtree: true, characterData: true })
    return () => {
      mira.disconnect()
      document.title = TITULO_BASE
      antes.forEach((v, l) => {
        if (v.href != null) l.setAttribute('href', v.href)
        if (v.type != null) l.setAttribute('type', v.type)
        else l.removeAttribute('type')
      })
    }
  }, [titulo, icono])
}
