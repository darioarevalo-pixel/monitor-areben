/**
 * ¿Lo escribió el LECTOR o una persona? (Darío, 13-dic) El lector escribe los 13 símbolos de la gift card de corrido, en menos de 1 s; una
 * persona tarda segundos y lo pegado entra de una vez. Lo usan el buscador del POS y «Gift card o DNI» del cobro: el número TIPEADO pide el
 * PIN de la encargada.
 */
import { useRef } from 'react'

export function useLector() {
  const teclas = useRef({ desde: 0, hasta: 0, n: 0 })
  /** En cada `onChange` del campo, con el texto entero. */
  const anotarTecla = (texto: string) => {
    const ahora = performance.now(), t = teclas.current
    teclas.current = texto.length <= 1 ? { desde: ahora, hasta: ahora, n: 1 } : { desde: t.n ? t.desde : ahora, hasta: ahora, n: t.n + 1 }
  }
  /** Al buscar: ¿entró tecla por tecla y rápido? Vuelve a cero. */
  const fueElLector = (texto: string) => {
    const { desde, hasta, n } = teclas.current
    teclas.current = { desde: 0, hasta: 0, n: 0 }
    return n >= texto.length && hasta - desde < 1000
  }
  return { anotarTecla, fueElLector }
}
