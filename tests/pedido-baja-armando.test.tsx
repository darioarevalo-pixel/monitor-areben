// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { bajasDelCambio, depositoArmando } from '@/lib/erp/bajas-pedido.core.js'

/**
 * Sacar productos de un pedido con el depósito ARMANDO (Darío 1-dic, M-144): el motor toma lo que baja como faltante
 * (ajuste negativo) salvo lo que venga en `vuelven`. La hoja pregunta por renglón «No estaba» / «Vuelve al estante»; sin
 * eso, un cliente que saca algo dejaba el stock de menos. Antes de que el depósito empiece, ⛔ pregunta nada.
 */

const cliente = vi.hoisted(() => ({
  leerPedidoPanel: vi.fn(), leerAgendaDePagos: vi.fn(async () => ({ nota: null })), agendarPagos: vi.fn(),
  buscarProductosPedido: vi.fn(), cambiarPedidoPanel: vi.fn(), mandarAPrepararPanel: vi.fn(), anularPedidoPanel: vi.fn(),
  entrarPedidoPanel: vi.fn(), leerPedidosPanel: vi.fn(), leerPreparadosSinPagar: vi.fn(),
}))
vi.mock('@/lib/erp/cliente', () => cliente)
vi.mock('@/components/panel/CuentaCorriente', () => ({ useCuentaPrendida: () => true }))

import { HojaPedido } from '@/components/panel/PedidosMayoristas'

const P = '11111111-1111-4111-8111-111111111111'
const fichaEn = (etapa: string) => ({
  prendido: true, escribir: true,
  pedido: { id: P, numero: 144, recibido_en: '2026-11-30T15:00:00Z', etapa, total: 5970, unidades: 3, persona: null, venta_id: 'v', editable: true, a_preparar_por: null },
  lineas: [
    { product_id: 1, size_id: 10, cantidad: 2, precio: 1990, stock: 0, nombre: 'Ocean Case', talle: 'iPhone 14 Pro' },
    { product_id: 2, size_id: 20, cantidad: 1, precio: 1990, stock: 3, nombre: 'Melted Case', talle: 'iPhone 15' },
  ],
  cambios: [],
})

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
let root: Root
let caja: HTMLDivElement
const botones = () => [...document.querySelectorAll('button')]
const boton = (txt: string) => {
  const b = botones().filter((x) => x.textContent?.trim() === txt).pop()
  if (!b) throw new Error(`No está el botón «${txt}»: ${botones().map((x) => x.textContent).join(' | ')}`)
  return b
}
const clic = async (b: HTMLElement) => { await act(async () => { b.click() }) }
const menos = (nombre: string) => document.querySelector<HTMLButtonElement>(`button[aria-label="Uno menos de ${nombre}"]`)!
const fila = (txt: string) => [...document.querySelectorAll('div')].filter((d) => d.textContent?.includes(txt) && d.querySelectorAll('button').length === 2).pop()!

const montar = async (etapa: string) => {
  cliente.leerPedidoPanel.mockResolvedValue(fichaEn(etapa))
  await act(async () => { root.render(<HojaPedido pedidoId={P} onCerrar={() => {}} onHecho={() => {}} />) })
  await act(async () => { await new Promise((r) => setTimeout(r, 0)) })
  await clic(botones().find((b) => /^Productos/.test(b.textContent ?? ''))!)
}

beforeEach(() => {
  for (const f of Object.values(cliente)) f.mockReset()
  cliente.cambiarPedidoPanel.mockResolvedValue({ ok: true, ya: false, sinCambios: false, avisarDeposito: true, ventaId: 'v' })
  caja = document.createElement('div')
  document.body.appendChild(caja)
  root = createRoot(caja)
})
afterEach(() => { act(() => root.unmount()); caja.remove() })

describe('sacar productos con el depósito armando', () => {
  it('pregunta por renglón y manda lo que vuelve al estante', async () => {
    await montar('en_preparacion')
    await clic(menos('Ocean Case iPhone 14 Pro'))
    await clic(menos('Melted Case iPhone 15'))
    await clic(boton('Guardar'))
    expect(cliente.cambiarPedidoPanel).not.toHaveBeenCalled()
    expect(document.body.textContent).toContain('Lo que sacás del pedido')
    // Hasta elegir los dos, ⛔ guarda.
    await clic(fila('Ocean Case · iPhone 14 Pro').querySelectorAll('button')[0] as HTMLElement)
    expect(boton('Guardar').disabled).toBe(true)
    await clic(fila('Melted Case · iPhone 15').querySelectorAll('button')[1] as HTMLElement)
    await clic(boton('Guardar'))
    await act(async () => { await new Promise((r) => setTimeout(r, 0)) })
    expect(cliente.cambiarPedidoPanel).toHaveBeenCalledWith(P, [
      { productId: 1, sizeId: 10, cantidad: 1 },
      { productId: 2, sizeId: 20, cantidad: 0 },
    ], [], [{ productId: 2, sizeId: 20, cantidad: 1 }])
  })

  it('todo «No estaba»: guarda sin `vuelven` (faltante, como antes)', async () => {
    await montar('en_preparacion')
    await clic(menos('Ocean Case iPhone 14 Pro'))
    await clic(boton('Guardar'))
    await clic(boton('No estaba'))
    await clic(boton('Guardar'))
    await act(async () => { await new Promise((r) => setTimeout(r, 0)) })
    expect(cliente.cambiarPedidoPanel).toHaveBeenCalledWith(P, [
      { productId: 1, sizeId: 10, cantidad: 1 },
      { productId: 2, sizeId: 20, cantidad: 1 },
    ], [])
  })

  it('preparado: ⛔ pregunta y lo que baja vuelve al estante (completo, no pudo faltar)', async () => {
    await montar('preparado')
    await clic(menos('Ocean Case iPhone 14 Pro'))
    await clic(boton('Guardar'))
    await act(async () => { await new Promise((r) => setTimeout(r, 0)) })
    expect(document.body.textContent).not.toContain('Lo que sacás del pedido')
    expect(cliente.cambiarPedidoPanel).toHaveBeenCalledWith(P, [
      { productId: 1, sizeId: 10, cantidad: 1 },
      { productId: 2, sizeId: 20, cantidad: 1 },
    ], [], [{ productId: 1, sizeId: 10, cantidad: 1 }])
  })

  it('antes de que el depósito empiece, ⛔ pregunta', async () => {
    await montar('a_preparar')
    await clic(menos('Ocean Case iPhone 14 Pro'))
    await clic(boton('Guardar'))
    await act(async () => { await new Promise((r) => setTimeout(r, 0)) })
    expect(document.body.textContent).not.toContain('Lo que sacás del pedido')
    expect(cliente.cambiarPedidoPanel).toHaveBeenCalledTimes(1)
  })
})

describe('bajasDelCambio', () => {
  it('suma sueltos y packs que bajan, y ⛔ cuenta lo que sube', () => {
    const b = bajasDelCambio({
      lineas: [
        { product_id: 1, size_id: 10, cantidad: 2, nombre: 'Ocean', talle: '14 Pro' },
        { product_id: 2, size_id: 20, cantidad: 1, nombre: 'Melted', talle: '15' },
        { product_id: 9, size_id: 90, cantidad: 4, nombre: 'Zebra', talle: '13' },
      ],
      cantidades: { '1:10': 1, '2:20': 3 },
      enPack: new Set(['9']),
      packsAntes: { 9: 2 }, packsAhora: { 9: 1 },
      modelosDe: () => [{ size_id: 90, talle: '13', cantidad: 2 }, { size_id: 91, talle: '11', cantidad: 1 }],
      nombreDe: () => 'Zebra',
    })
    expect(b).toEqual([
      { k: '1:10', product_id: 1, size_id: 10, nombre: 'Ocean', talle: '14 Pro', cantidad: 1 },
      { k: '9:90', product_id: 9, size_id: 90, nombre: 'Zebra', talle: '13', cantidad: 2 },
      { k: '9:91', product_id: 9, size_id: 91, nombre: 'Zebra', talle: '11', cantidad: 1 },
    ])
  })
  it('armando = en preparación o preparado', () => {
    expect(['a_preparar', 'en_preparacion', 'preparado', 'despachado'].map(depositoArmando)).toEqual([false, true, true, false])
  })
})
