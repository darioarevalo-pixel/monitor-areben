// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { useAutosave, unaSola } from '@/components/sesionfotos/autosave'
import type { Solicitud } from '@/lib/sesionfotos/tipos'

/**
 * 14-dic-2026: el guardado «al salir» corría en cada redibujo (dependía de `persistUno`, que cambia cada vez que se relee
 * la lista). Con un guardado sin confirmar: guardar → releer → redibujar → guardar otra vez, 111 lecturas en un segundo.
 */
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const sol = (n: number): Solicitud => ({ id: 's1', fecha: '2026-12-14', creado: 1, creadoPor: 'X', descripcion: 'D', estado: 'preparada', items: [], verif: {}, devuelto: { a: n } }) as unknown as Solicitud

function Prueba({ work, inicial, persist }: { work: Solicitud; inicial: Solicitud; persist: (w: Solicitud) => Promise<boolean> }) {
  useAutosave(work, inicial, persist, unaSola)
  return null
}

describe('autoguardado: el guardado al salir corre una sola vez', () => {
  it('cambiar la función de guardar (relectura) ⛔ dispara un guardado por redibujo', async () => {
    vi.useFakeTimers()
    const llamadas: number[] = []
    const persist = () => async (w: Solicitud) => {
      llamadas.push(Number((w as unknown as { devuelto: Record<string, number> }).devuelto.a))
      return false // el guardado ⛔ se confirma (la respuesta se pierde)
    }
    const div = document.createElement('div')
    const root = createRoot(div)
    const inicial = sol(0)
    const work = sol(1)
    await act(async () => root.render(<Prueba work={work} inicial={inicial} persist={persist()} />))
    // La relectura de la lista trae una función nueva, varias veces, con lo escaneado sin guardar.
    for (let i = 0; i < 10; i++) await act(async () => root.render(<Prueba work={work} inicial={inicial} persist={persist()} />))
    expect(llamadas.length).toBe(0) // todavía nada: espera los 500 ms
    await act(async () => void vi.advanceTimersByTime(600))
    expect(llamadas.length).toBe(1)
    // Al salir de verdad, uno más (⛔ uno por cada redibujo de antes).
    await act(async () => root.unmount())
    expect(llamadas.length).toBe(2)
    vi.useRealTimers()
  })
})
