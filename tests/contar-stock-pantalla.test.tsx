// @vitest-environment jsdom
// «Verificar stock» en la Agenda: ⛔ círculo, se cuenta (Bruno 17-dic-2026, Tablero 1134).
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { PendientesHoy } from '@/components/agenda/PendientesHoy'
import { SesionProvider } from '@/components/SesionProvider'
import { ToastProvider } from '@/components/ui/Toast'
import type { ItemAgenda } from '@/lib/agenda'
import { useAgenda } from '@/store/useAgenda'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }) }))
const HOY = '2026-12-17'
const tarea = {
  id: 'v1', clase: 'pendiente', titulo: 'Verificar stock: VESTIDO BRONX · Rojo · Zattia', cuerpo: 'No se encontró en la preparación.\n\nContá cuántos hay.',
  regla: { tipo: 'unica', fecha: HOY }, destino: { tipo: 'todos' }, marcas: [], manualId: null, activo: true, arrastra: true, autor: null, creado: '2026-12-17T10:00:00Z', paraMi: true,
  verificarStock: { producto: 'VESTIDO BRONX · Rojo', lugares: [{ deposito: 'deposito', nombre: 'Depósito' }] },
} as unknown as ItemAgenda
const enviados: Record<string, unknown>[] = []
let el: HTMLElement
const boton = (t: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === t) as HTMLButtonElement

beforeAll(() => { (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true })
beforeEach(async () => {
  enviados.length = 0
  document.body.innerHTML = '<div id="r"></div>'
  el = document.getElementById('r')!
  vi.stubGlobal('fetch', vi.fn(async (_u: string, o?: { body?: string }) => {
    const b = o?.body ? JSON.parse(o.body) : null
    if (b?.action === 'contar-stock') enviados.push(b)
    const r = b?.action === 'contar-stock' && !b.confirmadas ? { ok: true, mensaje: '', diferencias: [{ deposito: 'deposito', sistema: 2, contado: 0 }] } : { ok: true, mensaje: 'Stock ajustado: 2 → 0', items: [], hechos: [], promos: [] }
    return new Response(JSON.stringify(r), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }))
  await act(async () => {
    useAgenda.setState({ items: [tarea], hechos: [] })
    createRoot(el).render(<SesionProvider><ToastProvider><PendientesHoy fecha={HOY} /></ToastProvider></SesionProvider>)
  })
})

describe('contar en vez de tildar', () => {
  it('⛔ hay círculo, ⛔ dice el stock, y sin número no se guarda', () => {
    expect(el.querySelectorAll('button')).toHaveLength(1)
    expect(boton('Guardar conteo').disabled).toBe(true)
    expect(el.textContent).toContain('Contado en Depósito')
  })

  it('no coincide: muestra la diferencia y recién «Ajustar stock» la confirma', async () => {
    const input = el.querySelector('input')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '0')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => { boton('Guardar conteo').click(); await new Promise((r) => setTimeout(r, 20)) })
    expect(enviados).toEqual([expect.objectContaining({ id: 'v1', contado: { deposito: 0 } })])
    expect(enviados[0].confirmadas).toBeUndefined()
    expect(document.body.textContent).toContain('−2')
    await act(async () => { boton('Ajustar stock').click(); await new Promise((r) => setTimeout(r, 20)) })
    expect(enviados[1].confirmadas).toEqual([{ deposito: 'deposito', sistema: 2, contado: 0 }])
  })
})
