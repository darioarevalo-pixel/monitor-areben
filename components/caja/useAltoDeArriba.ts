'use client'

import { useEffect, useLayoutEffect } from 'react'

/**
 * Mientras `activo`, deja en la grilla del POS la variable `--pos-arriba`: los px que ocupa de verdad todo lo que va arriba (la cabecera,
 * que en una ventana angosta pasa a dos renglones, y la franja de Publicidad). El alto del pedido la descuenta: con los 56 px fijos, el
 * botón de cobrar quedaba debajo del borde de la pantalla (16-dic). Apagado, la variable ⛔ está y el alto es el de siempre.
 * `grilla` es el elemento (estado, ⛔ un ref): la Caja arranca sin la grilla («Abriendo…»), a veces ya con Publicidad guardada.
 */
export function useAltoDeArriba(grilla: HTMLElement | null, activo: boolean) {
  // Sin dependencias a propósito: lo de arriba también cambia con cada dibujo de la Caja.
  useLayoutEffect(() => {
    if (grilla) medir(grilla, activo)
  })
  useEffect(() => {
    if (!activo || !grilla) return
    const de = () => medir(grilla, true)
    window.addEventListener('resize', de)
    // Lo que se agranda solo: los canjes sugeridos al escribir la persona.
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(de)
    for (let e = grilla.previousElementSibling; ro && e; e = e.previousElementSibling) ro.observe(e)
    return () => {
      window.removeEventListener('resize', de)
      ro?.disconnect()
    }
  }, [grilla, activo])
}

function medir(g: HTMLElement, activo: boolean) {
  if (activo) g.style.setProperty('--pos-arriba', `${Math.round(g.getBoundingClientRect().top + window.scrollY)}px`)
  else g.style.removeProperty('--pos-arriba')
}
