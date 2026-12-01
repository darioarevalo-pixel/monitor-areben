// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * «Agregar producto» en la hoja del pedido mayorista (Darío §2, plan «BDI directo al ERP» paso 3): el verbo ENTERO desde la
 * pantalla — abrir el buscador, buscar, elegir una variante, «Guardar» — y lo que viaja al servidor: los renglones de
 * antes con su cantidad Y el agregado. Un producto sin precio mayorista se ve pero ⛔ se agrega; elegir una variante que
 * ya está suma uno (⛔ un renglón repetido, que el motor rechaza).
 *
 * Monta de verdad (`createRoot` + `act`): lo que se prueba vive en efectos y cambios de estado.
 */

const cliente = vi.hoisted(() => ({
  leerPedidoPanel: vi.fn(), leerAgendaDePagos: vi.fn(async () => ({ nota: null })), agendarPagos: vi.fn(),
  buscarProductosPedido: vi.fn(),
  cambiarPedidoPanel: vi.fn(),
  mandarAPrepararPanel: vi.fn(),
  anularPedidoPanel: vi.fn(),
  entrarPedidoPanel: vi.fn(),
  leerPedidosPanel: vi.fn(),
  leerPreparadosSinPagar: vi.fn(),
}))
vi.mock('@/lib/erp/cliente', () => cliente)
vi.mock('@/components/panel/CuentaCorriente', () => ({ useCuentaPrendida: () => true }))

import { HojaPedido } from '@/components/panel/PedidosMayoristas'

const P = '11111111-1111-4111-8111-111111111111'
const ficha = {
  prendido: true, escribir: true,
  pedido: { id: P, numero: 12, recibido_en: '2026-10-30T15:00:00Z', etapa: 'pedido', total: 1000, unidades: 2, persona: null, venta_id: 'v', editable: true, a_preparar_por: null },
  lineas: [{ product_id: 1, size_id: 10, cantidad: 2, precio: 500, stock: 8, nombre: 'Funda Mom', talle: 'iPhone 13' }],
  cambios: [],
}
const productos = [
  { product_id: 3, nombre: 'Funda Cargo', precio: 1250, variantes: [{ size_id: 30, talle: 'iPhone 15', sku: 'CA-15', stock: 4, en_pedido: false }] },
  { product_id: 4, nombre: 'Funda sin precio', precio: null, variantes: [{ size_id: 40, talle: 'iPhone 15', sku: null, stock: 9, en_pedido: false }] },
  { product_id: 1, nombre: 'Funda Mom', precio: 900, variantes: [{ size_id: 10, talle: 'iPhone 13', sku: null, stock: 8, en_pedido: true }] },
]

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
let root: Root
let caja: HTMLDivElement
const botones = () => [...document.querySelectorAll('button')]
const boton = (txt: string | RegExp) => {
  const b = botones().find((x) => (typeof txt === 'string' ? x.textContent?.trim() === txt : txt.test(x.textContent ?? '')))
  if (!b) throw new Error(`No está el botón «${txt}»: ${botones().map((x) => x.textContent).join(' | ')}`)
  return b
}
/** La fila del buscador (talle · stock) cuyo texto coincide: sus botones − / + y su casillero. */
const fila = (txt: RegExp) => {
  // En orden del documento el padre va antes que el hijo: la última que coincide es la fila misma.
  const f = [...document.querySelectorAll<HTMLDivElement>('div')].filter((d) => d.querySelectorAll('input[aria-label^="Cantidad de"]').length === 1 && txt.test(d.textContent ?? ''))
  if (!f.length) throw new Error(`No está la fila ${txt}`)
  return f[f.length - 1]
}
const sumar = async (txt: RegExp, veces = 1) => {
  for (let i = 0; i < veces; i++) await act(async () => { fila(txt).querySelector<HTMLButtonElement>('button[aria-label^="Uno más de"]')!.click() })
}
const confirmarAgregar = async () => { await act(async () => { boton(/^Agregar \d+ u\.$/).click() }) }
const esperar = async (ms = 0) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)) }) }
const escribir = async (input: HTMLInputElement, valor: string) => {
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    set.call(input, valor)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

beforeEach(async () => {
  for (const f of Object.values(cliente)) f.mockReset()
  cliente.leerPedidoPanel.mockResolvedValue(ficha)
  cliente.buscarProductosPedido.mockResolvedValue({ prendido: true, productos })
  cliente.cambiarPedidoPanel.mockResolvedValue({ ok: true, ya: false, sinCambios: false, avisarDeposito: false, ventaId: 'v' })
  caja = document.createElement('div')
  document.body.appendChild(caja)
  root = createRoot(caja)
  await act(async () => { root.render(<HojaPedido pedidoId={P} onCerrar={() => {}} onHecho={() => {}} />) })
  await esperar()
  // Los productos vienen plegados (Darío 25-nov): se abren para cambiarlos.
  await act(async () => { boton(/^Productos/).click() })
})
afterEach(() => { act(() => root.unmount()); caja.remove() })

describe('«Agregar producto» en la hoja del pedido', () => {
  it('buscar, elegir y guardar: viajan los renglones de antes y el agregado', async () => {
    await act(async () => { boton('+ Agregar').click() })
    const input = document.querySelector<HTMLInputElement>('input[aria-label="Buscar el producto"]')!
    await escribir(input, 'f')
    await esperar(350)
    expect(cliente.buscarProductosPedido).not.toHaveBeenCalled()
    await escribir(input, 'funda')
    await esperar(350)
    expect(cliente.buscarProductosPedido).toHaveBeenCalledWith(P, 'funda')
    expect(document.body.textContent).toContain('sin precio mayorista')
    expect(fila(/stock 9/).querySelector<HTMLButtonElement>('button[aria-label^="Uno más de"]')!.disabled).toBe(true)
    await sumar(/stock 4/)
    await confirmarAgregar()
    expect(document.body.textContent).toContain('Funda Cargo')
    expect(document.body.textContent).toContain('nuevo')
    await act(async () => { boton('Guardar').click() })
    await esperar()
    expect(cliente.cambiarPedidoPanel).toHaveBeenCalledWith(P, [
      { productId: 1, sizeId: 10, cantidad: 2 },
      { productId: 3, sizeId: 30, cantidad: 1 },
    ], [])
  })

  it('elegir una variante que ya está en el pedido suma uno (⛔ un renglón repetido)', async () => {
    await act(async () => { boton('+ Agregar').click() })
    await escribir(document.querySelector<HTMLInputElement>('input[aria-label="Buscar el producto"]')!, 'mom')
    await esperar(350)
    await sumar(/ya está/)
    await confirmarAgregar()
    await act(async () => { boton('Guardar').click() })
    await esperar()
    expect(cliente.cambiarPedidoPanel).toHaveBeenCalledWith(P, [{ productId: 1, sizeId: 10, cantidad: 3 }], [])
  })

  it('un agregado que vuelve a 0 ⛔ viaja, y sin otro cambio «Guardar» queda apagado', async () => {
    await act(async () => { boton('+ Agregar').click() })
    await escribir(document.querySelector<HTMLInputElement>('input[aria-label="Buscar el producto"]')!, 'cargo')
    await esperar(350)
    await sumar(/stock 4/)
    await confirmarAgregar()
    await act(async () => { document.querySelector<HTMLButtonElement>('button[aria-label^="Uno menos de Funda Cargo"]')!.click() })
    expect(document.body.textContent).not.toContain('nuevo')
    expect(botones().find((b) => b.textContent?.trim() === 'Guardar')?.disabled).toBe(true)
  })

  it('el total cambia en el momento, con el redondeo mayorista (Darío 18-nov)', async () => {
    act(() => root.unmount())
    cliente.leerPedidoPanel.mockResolvedValue({ ...ficha, redondeo: { paso: 100, modo: 'cercano' } })
    root = createRoot(caja)
    await act(async () => { root.render(<HojaPedido pedidoId={P} onCerrar={() => {}} onHecho={() => {}} />) })
    await esperar()
    await act(async () => { boton(/^Productos/).click() })
    await act(async () => { document.querySelector<HTMLButtonElement>('button[aria-label^="Uno más de Funda Mom"]')!.click() })
    expect(document.body.textContent).toMatch(/Total \(sin guardar\).*1\.500/)
    await act(async () => { boton('+ Agregar').click() })
    await escribir(document.querySelector<HTMLInputElement>('input[aria-label="Buscar el producto"]')!, 'funda')
    await esperar(350)
    await sumar(/stock 4/)
    await confirmarAgregar()
    expect(document.body.textContent).toMatch(/2\.800/) // 1.500 + 1.250 = 2.750 → al $100 más cercano
  })

  it('filas con cantidad (Darío 18-nov): varios talles y varias unidades de una, escribiendo o con +', async () => {
    await act(async () => { boton('+ Agregar').click() })
    await escribir(document.querySelector<HTMLInputElement>('input[aria-label="Buscar el producto"]')!, 'funda')
    await esperar(350)
    // 🔑 Darío 1-dic: ⛔ se pide más de lo que hay ⇒ 12 con stock 4 queda en 4 y el «+» se apaga.
    await escribir(fila(/stock 4/).querySelector<HTMLInputElement>('input')!, '12')
    expect(fila(/stock 4/).querySelector<HTMLInputElement>('input')!.value).toBe('4')
    expect(fila(/stock 4/).querySelector<HTMLButtonElement>('button[aria-label^="Uno más de"]')!.disabled).toBe(true)
    await sumar(/ya está/, 3)
    await confirmarAgregar()
    await act(async () => { boton('Guardar').click() })
    await esperar()
    expect(cliente.cambiarPedidoPanel).toHaveBeenCalledWith(P, [{ productId: 1, sizeId: 10, cantidad: 5 }, { productId: 3, sizeId: 30, cantidad: 4 }], [])
  })
  it('packs, ofertas y el descuento por monto como en la tienda; precio a mano sólo para Darío (Darío 18-nov)', async () => {
    act(() => root.unmount())
    const pack = { precio: 3990, fundas: 5, modelos: [{ size_id: 51, talle: 'iPhone 15', cantidad: 2, stock: 20 }, { size_id: 52, talle: 'iPhone 16', cantidad: 3, stock: 30 }], quedan: 4, alcanza: 6, soloPack: false, sinSueltas: false }
    cliente.leerPedidoPanel.mockResolvedValue({
      ...ficha, precioManual: true, pedido: { ...ficha.pedido, total: 990000 },
      lineas: [{ product_id: 1, size_id: 10, cantidad: 200, precio: 4950, base: 4950, tipo: 'lista', stock: 300, nombre: 'Funda Mom', talle: 'iPhone 13' }],
      tienda: { escala: [{ desde: 1000000, pct: 5 }, { desde: 2000000, pct: 10 }], packs: {} },
    })
    cliente.buscarProductosPedido.mockResolvedValue({ prendido: true, tienda: true, productos: [
      { product_id: 5, nombre: 'Twinkle Case', precio: 4990, pack, soloPack: false, variantes: [{ size_id: 51, talle: 'iPhone 15', sku: null, stock: 20, en_pedido: false, precio: 4990, tipo: 'lista' }, { size_id: 52, talle: 'iPhone 16', sku: null, stock: 30, en_pedido: false, precio: 4990, tipo: 'lista' }] },
      { product_id: 6, nombre: 'Gum Case', precio: 3330, pack: null, soloPack: false, variantes: [{ size_id: 61, talle: 'iPhone 15', sku: null, stock: 7, en_pedido: false, precio: 2490, tipo: 'oferta' }] },
    ] })
    root = createRoot(caja)
    await act(async () => { root.render(<HojaPedido pedidoId={P} onCerrar={() => {}} onHecho={() => {}} />) })
    await esperar()
    await act(async () => { boton(/^Productos/).click() })
    expect(document.body.textContent).toContain('para el 5%')
    await act(async () => { boton('+ Agregar').click() })
    await escribir(document.querySelector<HTMLInputElement>('input[aria-label="Buscar el producto"]')!, 'case')
    await esperar(350)
    expect(document.body.textContent).toContain('quedan 4')
    // Twinkle arranca en Pack: dos packs
    await act(async () => { document.querySelector<HTMLButtonElement>('button[aria-label="Un pack más"]')!.click() })
    await act(async () => { document.querySelector<HTMLButtonElement>('button[aria-label="Un pack más"]')!.click() })
    // Gum (oferta) suelta, a mano
    await escribir(document.querySelector<HTMLInputElement>('input[aria-label="Precio a mano de Gum Case"]')!, '2000')
    await sumar(/Gum|2\.000 · stock 7/)
    await confirmarAgregar()
    expect(document.body.textContent).toContain('Pack')
    expect(document.body.textContent).toMatch(/Descuento 5%/) // 990.000 + 39.900 + 2.000 pasa el millón
    await act(async () => { boton('Guardar').click() })
    await esperar()
    expect(cliente.cambiarPedidoPanel).toHaveBeenCalledWith(P, [
      { productId: 1, sizeId: 10, cantidad: 200 },
      { productId: 6, sizeId: 61, cantidad: 1, precio: 2000 },
    ], [{ productId: 5, packs: 2 }])
  })
})
