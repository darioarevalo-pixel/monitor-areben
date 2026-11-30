// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

/**
 * 📅 Las fechas de pago en la hoja del pedido (Darío 30-nov): «+ Fecha de pago» arranca con lo que falta; se agregan partes y se
 * guardan con lo pagado de hoy como base; lo pagado después marca las partes como pagas, sin tildar nada.
 */
const cliente = vi.hoisted(() => ({
  leerPedidoPanel: vi.fn(), leerAgendaDePagos: vi.fn(async () => ({ nota: null })), agendarPagos: vi.fn(), leerFacturasClientePanel: vi.fn(), facturarPedidoPanel: vi.fn(), ponerEnvioPedidoPanel: vi.fn(),
  buscarProductosPedido: vi.fn(), cambiarPedidoPanel: vi.fn(), mandarAPrepararPanel: vi.fn(), anularPedidoPanel: vi.fn(),
  entrarPedidoPanel: vi.fn(), leerPedidosPanel: vi.fn(), leerPreparadosSinPagar: vi.fn(),
}))
vi.mock('@/lib/erp/cliente', () => cliente)
vi.mock('@/components/panel/CuentaCorriente', () => ({ useCuentaPrendida: () => true }))
vi.mock('@/lib/arca/factura-pdf', () => ({ descargarFactura: vi.fn(async () => {}) }))

import { HojaPedido } from '@/components/panel/PedidosMayoristas'

const P = '11111111-1111-4111-8111-111111111111'
const base = {
  prendido: true, escribir: true,
  pedido: { id: P, numero: 12, recibido_en: '2026-11-15T15:00:00Z', etapa: 'pedido', total: 84000, unidades: 2, persona: null, venta_id: 'v', cliente_id: 'c', editable: true, a_preparar_por: null },
  lineas: [{ product_id: 1, size_id: 10, cantidad: 2, precio: 42000, stock: 8, nombre: 'Funda Mom', talle: 'iPhone 13' }],
  cambios: [],
  facturacion: { entera: null, partes: 0, total: 84000, facturado: 0, queda: 84000 },
}

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
let root: Root | null = null
let caja: HTMLDivElement
const boton = (txt: string) => [...document.querySelectorAll('button')].find((x) => x.textContent?.trim() === txt)
const esperar = async () => { await act(async () => { await new Promise((r) => setTimeout(r, 0)) }) }
async function montar(ficha: object) {
  for (const f of Object.values(cliente)) f.mockReset()
  cliente.leerPedidoPanel.mockResolvedValue(ficha)
  cliente.ponerEnvioPedidoPanel.mockResolvedValue({ ok: true, ya: false, sinCambios: false, avisarDeposito: false, ventaId: 'v' })
  caja = document.createElement('div')
  document.body.appendChild(caja)
  root = createRoot(caja)
  await act(async () => { root!.render(<HojaPedido pedidoId={P} onCerrar={() => {}} onHecho={() => {}} />) })
  await esperar()
}
const escribir = async (el: HTMLInputElement, v: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, v)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
afterEach(() => { act(() => root?.unmount()); root = null; caja?.remove(); document.body.innerHTML = '' })

describe('Fechas de pago en la hoja del pedido', () => {
  it('sin fechas: «+ Fecha de pago» con lo que falta, «+ Otra fecha» y guardar con lo pagado como base', async () => {
    const conPago = { ...base, pedido: { ...base.pedido, pago: { estado: 'parcial', pagado: 4000, falta: 80000 } } }
    for (const f of Object.values(cliente)) f.mockReset()
    await montar(conPago)
    cliente.agendarPagos.mockResolvedValue({ nota: { numero: 12, base: 4000, cuotas: [], por: null, en: '' } })
    await act(async () => { boton('+ Fecha de pago')!.click() })
    const montos = () => [...document.querySelectorAll('input[aria-label="Monto"]')] as HTMLInputElement[]
    const fechas = () => [...document.querySelectorAll('input[aria-label="Fecha"]')] as HTMLInputElement[]
    expect(montos()[0].value).toBe('$ 80.000')
    expect(boton('Guardar')!.disabled).toBe(true)
    await escribir(montos()[0], '50.000')
    await escribir(fechas()[0], '2099-12-15')
    await act(async () => { boton('+ Otra fecha')!.click() })
    expect(montos()[1].value).toBe('$ 30.000')
    await escribir(fechas()[1], '2099-12-30')
    await act(async () => { boton('Guardar')!.click() })
    await esperar()
    expect(cliente.agendarPagos).toHaveBeenCalledWith(12, [{ fecha: '2099-12-15', monto: 50000 }, { fecha: '2099-12-30', monto: 30000 }], 4000)
  })
  it('con fechas: lo pagado después de anotarlas marca la primera como paga', async () => {
    const conPago = { ...base, pedido: { ...base.pedido, pago: { estado: 'parcial', pagado: 54000, falta: 30000 } } }
    for (const f of Object.values(cliente)) f.mockReset()
    cliente.leerPedidoPanel.mockResolvedValue(conPago)
    cliente.leerAgendaDePagos.mockResolvedValue({ nota: { numero: 12, base: 4000, cuotas: [{ fecha: '2020-12-15', monto: 50000 }, { fecha: '2099-12-30', monto: 30000 }], por: null, en: '' } } as never)
    caja = document.createElement('div')
    document.body.appendChild(caja)
    root = createRoot(caja)
    await act(async () => { root!.render(<HojaPedido pedidoId={P} onCerrar={() => {}} onHecho={() => {}} />) })
    await esperar()
    expect(document.body.textContent).toContain('Fechas de pago')
    expect(document.body.textContent).toContain('15/12 · $50.000✓ Pagada')
    expect(document.body.textContent).toContain('30/12 · $30.000')
  })
})
