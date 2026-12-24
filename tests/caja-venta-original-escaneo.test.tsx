// @vitest-environment jsdom
/** Lo que devuelve se ESCANEA; elegirlo a mano es un paso más (Bruno 24-dic). */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({ buscarVentasDelCambio: vi.fn() }))
vi.mock('@/components/caja/useCambio', async (o) => ({ ...(await o<Record<string, unknown>>()), ...api }))
import { ModalVentaOriginal } from '@/components/caja/partesCambio'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
let raiz: Root
const boton = (t: string) => [...document.querySelectorAll('button')].find((b) => (b.textContent || '').trim().startsWith(t))
const campo = () => document.querySelector<HTMLInputElement>('[data-parte]')
const venta = { origen: { tipo: 'erp', ventaId: 'v', numero: 33006, cliente: null, prueba: false, marca: 'zattia' }, vendidas: [{ clave: 'l', productId: 1, sizeId: 1, sku: 'A', nombre: 'REMERA', talle: 'M', cantidad: 1, precio: 100, cambiado: 0, lineaId: 'l' }], total: 100 }

async function abrir() {
  api.buscarVentasDelCambio.mockResolvedValue({ filas: [{ clave: 'x', numero: 33006, cliente: null, fecha: null, total: 100, rotulo: 'Areben Gestión', prueba: false, abrir: async () => venta }], aviso: null })
  const orden: string[] = []
  const c = { devueltas: [], origen: null, erpLineas: ['zattia'], error: null, setError: vi.fn(), tomarVenta: vi.fn(() => orden.push('venta')), devolverDeVenta: vi.fn() }
  const e = { codigo: 'A', escribir: vi.fn(), entrar: vi.fn(() => orden.push('lector')), buscando: false, error: null }
  const caja = document.body.appendChild(document.createElement('div'))
  raiz = createRoot(caja)
  await act(async () => raiz.render(<ModalVentaOriginal store="zattia" c={c as never} e={e} onCerrar={vi.fn()} />))
  await act(async () => boton('Buscar')!.click())
  await act(async () => boton('#33006')!.click())
  return { c, e, orden }
}
afterEach(async () => { await act(async () => raiz.unmount()); document.body.innerHTML = '' })

describe('Cambio · la venta original', () => {
  it('abierta la venta, el lector ya escribe en ella y ⛔ hay cantidades a la vista', async () => {
    const { orden } = await abrir()
    expect(document.activeElement).toBe(campo())
    expect(boton('Agregar a la devolución')).toBeUndefined()
    expect(document.querySelector('[aria-label*="producto devuelto"]')).toBeNull()
    await act(async () => campo()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
    expect(orden).toEqual(['venta', 'lector'])
  })
  it('«Elegir a mano» muestra las cantidades', async () => {
    await abrir()
    await act(async () => boton('Elegir a mano')!.click())
    expect(campo()).toBeNull()
    expect(boton('Agregar a la devolución')!.disabled).toBe(true)
    expect(document.querySelector('[aria-label*="producto devuelto"]')).not.toBeNull()
  })
})
