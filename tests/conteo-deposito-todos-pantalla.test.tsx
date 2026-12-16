// @vitest-environment jsdom
// Conteo de depósito › Por estante: «Con stock | Todos» (Bruno, 15-dic-2026; reporte de Lorena: los buzos en 0 no aparecían).
import { beforeAll, describe, expect, it } from 'vitest'
import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Estante } from '@/components/conteo-deposito/Estante'
import { cargarContado } from '@/lib/conteo-deposito/core'
import type { CdepProducto, CdepState } from '@/lib/conteo-deposito/tipos'

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})
const prod = (pid: string, name: string, sku: string, esperado: number): CdepProducto =>
  ({ pid, name, variants: [{ vid: `${pid}_1`, sid: '1', size: 'M', sku, barcode: '', inventory_id: null, esperado }] }) as unknown as CdepProducto
const PRODS = [prod('1', 'BUZO Y2K', 'STU-BUZ-0001-M', 1), prod('2', 'BUZO WORLDWIDE', 'STU-BUZ-0002-M', 0), prod('3', 'GORRA', 'STU-GOR-0001-M', 0)]

let host: HTMLDivElement
function Pantalla() {
  const [todos, setTodos] = useState(false)
  const [state, setState] = useState<CdepState>({})
  return <Estante products={PRODS} state={state} todos={todos} onTodos={setTodos} onSet={(p, vid, v) => setState((s) => cargarContado(s, p, vid, v))} onTerminarGrupo={async () => null} onAbrir={() => {}} />
}
const boton = (t: string) => [...host.querySelectorAll('button')].find((b) => b.textContent === t)!
const texto = () => host.textContent ?? ''

describe('Por estante › Con stock | Todos', () => {
  it('arranca en «Con stock»; «Todos» suma los que están en 0, y lo cargado sigue al volver', async () => {
    document.body.innerHTML = ''
    host = document.createElement('div')
    document.body.appendChild(host)
    await act(async () => createRoot(host).render(<Pantalla />))
    expect(boton('Con stock').getAttribute('aria-pressed')).toBe('true')
    expect(texto()).not.toContain('BUZO WORLDWIDE')
    expect(host.querySelectorAll('option')).toHaveLength(1)

    await act(async () => boton('Todos').click())
    expect(texto()).toContain('BUZO WORLDWIDE')
    // Una categoría entera en 0 también aparece.
    expect(host.querySelectorAll('option')).toHaveLength(2)

    const input = host.querySelector<HTMLInputElement>('input[data-vid="2_1"]')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '2')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => boton('Con stock').click())
    expect(host.querySelector<HTMLInputElement>('input[data-vid="2_1"]')!.value).toBe('2')
  })
})
