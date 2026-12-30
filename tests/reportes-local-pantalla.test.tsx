// @vitest-environment jsdom
/** Dos reportes del Local (30-dic-2026): la etiqueta se abre sola al cargar una falla, y «Exclusivo online → Depósito» al desempaquetar. */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { conNombres } from '../api/_erp-stock.js'
import type { FilaStock, PedidoCancelado } from '@/lib/erp/cliente'

const falla = vi.hoisted(() => ({ barcode: 'FAL-77' as string | null, gn: null as string | null }))
vi.mock('jsbarcode', () => ({ default: () => {} }))
vi.mock('@/lib/etiquetas/pdf', () => ({ buildLibrePdf: vi.fn(), imprimirPdf: vi.fn() }))
vi.mock('@/lib/sesion', async (importar) => ({ ...(await importar<object>()), credencialConPrompt: async () => ({ user: 'x', pass: 'y' }) }))
vi.mock('@/components/ui/BuscarArticuloGN', () => ({
  BuscarArticuloGN: ({ onSelect }: { onSelect: (a: object) => void }) => (
    <button onClick={() => onSelect({ product_id: 5, size_id: 6, product_name: 'TOP LEA', size_name: 'NEGRO', sku: 'LEA-1', unit_cost: 1, retailer_price: 2, stock_local: 3, stock_deposito: 0 })}>elegir</button>
  ),
}))
vi.mock('@/lib/postventa/fallas/cliente', () => ({
  leerFallas: async () => [], crearFalla: async () => ({ id: 77, barcode: falla.barcode }),
  registrarVentaGN: async () => { if (falla.gn) throw new Error(falla.gn); return { erpAjuste: 9 } },
  cambiarEstadoFalla: vi.fn(), confirmarFalla: vi.fn(), eliminarFalla: vi.fn(), recibirFalla: vi.fn(),
}))

let raiz: Root
let caja: HTMLDivElement
const espera = () => act(async () => { await new Promise((r) => setTimeout(r, 20)) })
const texto = () => document.body.textContent ?? ''
const boton = (t: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.trim().endsWith(t))
const tocar = async (t: string) => { const b = boton(t); if (!b) throw new Error(`sin botón ${t}`); await act(async () => { b.click() }); await espera() }

beforeEach(() => {
  ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  Object.assign(falla, { barcode: 'FAL-77', gn: null })
  caja = document.body.appendChild(document.createElement('div'))
  raiz = createRoot(caja)
})
afterEach(async () => { await act(async () => raiz.unmount()); caja.remove() })

describe('Post-venta del local: la etiqueta de la falla', () => {
  const cargar = async () => {
    const { PostventaLocal } = await import('@/components/postventa/Postventa')
    const { SesionProvider } = await import('@/components/SesionProvider')
    const { ToastProvider, ConfirmProvider } = await import('@/components/ui')
    await act(async () => { raiz.render(<ToastProvider><ConfirmProvider><SesionProvider><PostventaLocal /></SesionProvider></ConfirmProvider></ToastProvider>) })
    await espera()
    await tocar('elegir'); await tocar('Cargar')
  }
  it('al cargarla se abre sola, con «Imprimir»', async () => {
    await cargar()
    expect(boton('Imprimir')).toBeTruthy()
    expect(texto()).toContain('NEGRO · LEA-1')
    expect(texto()).toContain('ajuste A-9')
  })
  it('🔴 si ⛔ descontó el stock, se abre igual y el error queda a la vista', async () => {
    falla.gn = 'sin conexión'
    await cargar()
    expect(boton('Imprimir')).toBeTruthy()
    await tocar('Cerrar')
    expect(texto()).toContain('sin conexión')
  })
  it('sin código de etiqueta ⛔ se abre nada', async () => {
    falla.barcode = null
    await cargar()
    expect(boton('Imprimir')).toBeFalsy()
  })
})

describe('Pedidos cancelados: Exclusivo online', () => {
  const linea = (n: number) => ({ product_id: n, size_id: 1, sku: `SKU-${n}`, unidades: 1 })
  const crudo = { tienda: 'zattia', tn_id: '1', numero: 1, cliente: null, cancelado_en: null, dias: 0, atrasado: false, empaquetado_en: 'logistica', deposito: 'local', lineas: [linea(5), linea(6)] }
  const AVISO = 'Exclusivo online → Depósito'
  it('la lista marca el producto; sin poder leerlo, ninguno', () => {
    const marcas = (o: Set<string> | null) => conNombres([crudo], [], o as never)[0].lineas.map((l: { online: boolean }) => l.online)
    expect(marcas(new Set(['5']))).toEqual([true, false])
    expect(marcas(null)).toEqual([false, false])
  })
  it('avisa al escanearlo si vuelve al Local, y ⛔ cambia el destino', async () => {
    const { VentanaPedidoCancelado } = await import('@/components/erp/stock/PedidosCancelados')
    const { ToastProvider, ConfirmProvider } = await import('@/components/ui')
    const pedido = conNombres([crudo], [], new Set(['5']) as never)[0] as unknown as PedidoCancelado
    await act(async () => { raiz.render(<ToastProvider><ConfirmProvider><VentanaPedidoCancelado marca="zattia" pedido={pedido} accion="desempaquetado" filas={[] as FilaStock[]} depositos={['local', 'deposito']} usuario="x" onCerrar={() => {}} onHecho={() => {}} /></ConfirmProvider></ToastProvider>) })
    const escanear = async (v: string) => {
      const i = document.querySelector<HTMLInputElement>('[aria-label="Código del producto"]')!
      await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(i, v); i.dispatchEvent(new Event('input', { bubbles: true })) })
      await act(async () => { i.form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) })
    }
    const vuelve = () => document.querySelector<HTMLSelectElement>('[aria-label="Vuelve a"]')!
    await escanear('SKU-6')
    expect(texto()).not.toContain(AVISO)
    await escanear('SKU-5')
    expect(texto()).toContain(AVISO)
    expect(vuelve().value).toBe('local')
    await act(async () => { vuelve().value = 'deposito'; vuelve().dispatchEvent(new Event('change', { bubbles: true })) })
    expect(texto()).not.toContain(AVISO)
  })
})
