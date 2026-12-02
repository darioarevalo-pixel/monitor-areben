// @vitest-environment jsdom
/**
 * Las pantallas del diseño aprobado el 2-dic (https://claude.ai/artifact/8T5ZqiB4ivD4XJjgF2vgsr): el modal «Cobros» de un
 * PEDIDO sin pagar (con «Retira en el local · sin envío»), el modal «Imprimir» (PDF · Ticket · Ticket de regalo con tilde
 * por prenda) y el recuadro «Ajustar» con «+ Positivo / − Negativo» y, en el Local, Responsable + PIN.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { FilaVentaLista } from '@/lib/erp/cliente'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let permisos: Record<string, boolean> = { cobrar: true }
const cobrarPedidoTn = vi.fn(async () => ({ ok: true, ventaId: 'v9', numero: 51, total: 74664, yaExistia: false }))
const ajustarDesdeElLocal = vi.fn(async () => ({ ok: true, numero: 12, id: 'a', pendiente: false, responsable: 'lucia' }))
vi.mock('@/lib/erp/cliente', () => ({
  leerPermisos: async () => ({ permisos: { zattia: permisos, bdi: permisos } }),
  leerCobrosDeVenta: async () => ({
    pedido: { numero: 168, subtotal: 82960, descuento: 8296, envio: 8842, total: 83506, retira: true },
    cuentas: [{ id: 'k-ef', nombre: 'Efectivo', medio: 'efectivo' }, { id: 'k-tr', nombre: 'Transferencia', medio: 'transferencia' }],
  }),
  cobrarPedidoTn,
  ajustarDesdeElLocal,
  leerHistorialDePrenda: async () => ({ filas: [], depositos: [{ deposito: 'local', nombre: 'Local', saldo: 3, movimientos: 1 }, { deposito: 'deposito', nombre: 'Depósito', saldo: 5, movimientos: 1 }], total: 8, prenda: { nombre: 'Remera', talleNombre: 'M', sku: 'Z-REM-M', barcode: null } }),
  crearAjuste: vi.fn(), aprobarAjuste: vi.fn(), crearTransferenciaDoc: vi.fn(), armarTransferenciaDoc: vi.fn(), enviarTransferenciaDoc: vi.fn(),
}))
const imprimirTicket = vi.fn(async () => {})
const bajarTicketPdf = vi.fn(async () => {})
vi.mock('@/lib/caja/ticket', () => ({ imprimirTicket, bajarTicketPdf }))
vi.mock('@/lib/erp/ticket-erp', () => ({
  datosDeVentaErp: async () => ({ numero: 51, id: 'v9', renglones: [
    { nombre: 'REMERA S-MAIL BLACK', talle: 'XL', cantidad: 1, precio: 20740, importe: 20740 },
    { nombre: 'REMERA GRAPH', talle: 'XL', cantidad: 1, precio: 20740, importe: 20740 },
  ], subtotal: 41480, pagos: [], total: 41480, pagaCon: null }),
}))
let perfil: Record<string, unknown> = { name: 'zattialocal', email: null, admin: false }
vi.mock('@/components/SesionProvider', () => ({ useSesion: () => ({ marca: 'zattia', perfil }) }))

let root: Root | null = null
let host: HTMLDivElement
afterEach(async () => {
  act(() => root?.unmount()); root = null; host?.remove()
  ;(await import('@/lib/erp/usePuedeErp')).olvidarPermisosErp()
  vi.clearAllMocks()
})
async function montar(el: React.ReactElement) {
  host = document.createElement('div'); document.body.appendChild(host)
  await act(async () => { root = createRoot(host); root.render(el) })
  await act(async () => {}); await act(async () => {})
}
const todo = () => document.body.textContent ?? ''
const boton = (t: RegExp) => [...document.querySelectorAll('button')].find((b) => t.test(b.textContent ?? ''))!
const clic = async (el: Element) => { await act(async () => { (el as HTMLElement).click() }); await act(async () => {}) }
const elegir = async (sel: HTMLSelectElement, v: string) => { await act(async () => { sel.value = v; sel.dispatchEvent(new Event('change', { bubbles: true })) }) }
const tipear = async (inp: HTMLInputElement, v: string) => {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  await act(async () => { set.call(inp, v); inp.dispatchEvent(new Event('input', { bubbles: true })) })
}

const pedido = { kind: 'pedido', id: 'tn:stunned:1840000168', numero: null, ref: 'Tienda Nube 168', linea: 'stunned', cliente: 'Lara', total: 83506, saldo: 83506, medio: 'Efectivo', unidades: 4, cobroKey: 'sinpagar' } as unknown as FilaVentaLista

describe('Cobros de un pedido sin pagar', () => {
  it('🔑 #168: retira en el local ⇒ arranca SIN envío, en la cuenta del medio, y cobra el total menos el envío', async () => {
    const { VentanaCobroPedido } = await import('@/components/erp/ventas/VentanasVenta')
    const hecho = vi.fn()
    await montar(<VentanaCobroPedido marca="zattia" fila={pedido} onCerrar={() => {}} onHecho={hecho} />)
    expect(todo()).toContain('Cobros · Pedido #168')
    expect(todo()).toContain('4 productos$ 82.960')
    expect(todo()).toContain('Pendiente$ 74.664')
    expect((document.querySelector('input[type="checkbox"]') as HTMLInputElement).checked).toBe(true)
    expect((document.querySelector('select') as HTMLSelectElement).value).toBe('k-ef')
    await clic(boton(/^Cobrar \$ 74\.664$/))
    expect(cobrarPedidoTn).toHaveBeenCalledWith('zattia', expect.objectContaining({ pedido: 'tn:stunned:1840000168', cuenta: 'k-ef', sinEnvio: true }))
    expect(hecho).toHaveBeenCalledWith('Cobro de $ 74.664 registrado. Venta #51.')
  })

  it('sin el tilde vuelve el envío; otra cuenta', async () => {
    const { VentanaCobroPedido } = await import('@/components/erp/ventas/VentanasVenta')
    await montar(<VentanaCobroPedido marca="zattia" fila={pedido} onCerrar={() => {}} onHecho={() => {}} />)
    await clic(document.querySelector('input[type="checkbox"]')!)
    expect(todo()).toContain('Pendiente$ 83.506')
    await elegir(document.querySelector('select') as HTMLSelectElement, 'k-tr')
    await clic(boton(/^Cobrar \$ 83\.506$/))
    expect(cobrarPedidoTn).toHaveBeenCalledWith('zattia', expect.objectContaining({ cuenta: 'k-tr', sinEnvio: false }))
  })
})

describe('Imprimir', () => {
  const venta = { kind: 'venta', id: 'v9', numero: 51, ref: '#51', tipo: 'venta' } as unknown as FilaVentaLista
  it('Ticket de regalo: va SÓLO lo tildado, como ticket de cambio', async () => {
    const { ModalImprimir } = await import('@/components/erp/ventas/ModalImprimir')
    await montar(<ModalImprimir marca="zattia" fila={venta} onCerrar={() => {}} />)
    expect(todo()).toContain('Imprimir · Venta #51')
    const radios = [...document.querySelectorAll('input[type="radio"]')] as HTMLInputElement[]
    await clic(radios[2])
    const tildes = [...document.querySelectorAll('input[type="checkbox"]')] as HTMLInputElement[]
    expect(tildes.map((t) => t.checked)).toEqual([true, true])
    await clic(tildes[1])
    await clic(boton(/^Imprimir$/))
    expect(imprimirTicket).toHaveBeenCalledWith(expect.objectContaining({ renglones: [expect.objectContaining({ nombre: 'REMERA S-MAIL BLACK' })] }), expect.any(Number), 'cambio')
  })

  it('PDF baja el MISMO ticket como archivo; Ticket va a la térmica', async () => {
    const { ModalImprimir } = await import('@/components/erp/ventas/ModalImprimir')
    await montar(<ModalImprimir marca="zattia" fila={venta} onCerrar={() => {}} />)
    await clic(boton(/^Imprimir$/))
    expect(imprimirTicket).toHaveBeenCalledWith(expect.objectContaining({ numero: 51 }), expect.any(Number))
    await clic((document.querySelectorAll('input[type="radio"]')[0]))
    await clic(boton(/^Bajar PDF$/))
    expect(bajarTicketPdf).toHaveBeenCalledWith(expect.objectContaining({ numero: 51 }), expect.any(Number), 'venta-51.pdf')
  })
})

describe('Ajustar desde el local', () => {
  it('🔑 con `ajustar-local` (⛔ `ajustar`): sólo el Local, «− Negativo», Responsable + PIN, y «Ajustar −1 en el Local»', async () => {
    permisos = { ajustar: false, 'ajustar-local': true }
    perfil = { name: 'zattialocal', email: null, admin: false }
    const { HistorialPrenda } = await import('@/components/erp/stock/HistorialPrenda')
    await montar(<HistorialPrenda marca="zattia" producto="1" talle="10" datos={{ linea: 'zattia', sku: 'Z-REM-M', nombre: 'Remera', talleNombre: 'M' }} onCerrar={() => {}} />)
    expect(boton(/^Transferir$/)).toBeUndefined()
    await clic(boton(/^Ajustar$/))
    expect(todo()).toContain('+ Positivo')
    expect(todo()).not.toContain('Ingreso')
    const ubic = [...document.querySelectorAll('select')][0] as HTMLSelectElement
    expect([...ubic.options].map((o) => o.value)).toEqual(['local'])
    await clic(boton(/^− Negativo$/))
    await elegir([...document.querySelectorAll('select')][1] as HTMLSelectElement, 'fallado')
    const cant = document.querySelector('input[type="number"]') as HTMLInputElement
    await tipear(cant, '1')
    // Cuenta de PUESTO (sin mail): el responsable arranca vacío, lo escribe ella.
    const resp = document.querySelector('input[placeholder="Tu usuario del monitor"]') as HTMLInputElement
    expect(resp.value).toBe('')
    expect((boton(/^Ajustar −1 en el Local$/) as HTMLButtonElement).disabled).toBe(true)
    await tipear(resp, 'Lucia')
    await tipear(document.querySelector('input[type="password"]') as HTMLInputElement, '1234')
    await clic(boton(/^Ajustar −1 en el Local$/))
    expect(ajustarDesdeElLocal).toHaveBeenCalledWith(expect.objectContaining({ linea: 'zattia', persona: 'Lucia', pin: '1234', motivo: 'fallado', renglones: [expect.objectContaining({ cantidad: 1 })] }))
    expect(todo()).toContain('A-12 guardado.')
  })

  it('una PERSONA (con mail) arranca con su usuario; en el Local también Depósito y Admin (`ajustar`) piden PIN (Bruno 2-dic)', async () => {
    permisos = { ajustar: false, 'ajustar-local': true }
    perfil = { name: 'Lucia', email: 'lucia@x.com', admin: false }
    const { HistorialPrenda } = await import('@/components/erp/stock/HistorialPrenda')
    await montar(<HistorialPrenda marca="zattia" producto="1" talle="10" datos={{ linea: 'zattia', sku: 'Z-REM-M' }} onCerrar={() => {}} />)
    await clic(boton(/^Ajustar$/))
    expect((document.querySelector('input[placeholder="Tu usuario del monitor"]') as HTMLInputElement).value).toBe('lucia')
    act(() => root?.unmount()); root = null; host.remove()
    ;(await import('@/lib/erp/usePuedeErp')).olvidarPermisosErp()
    permisos = { ajustar: true, 'ajustar-local': true }
    await montar(<HistorialPrenda marca="zattia" producto="1" talle="10" datos={{ linea: 'zattia', sku: 'Z-REM-M' }} onCerrar={() => {}} />)
    await clic(boton(/^Ajustar$/))
    expect(document.querySelector('input[type="password"]')).not.toBeNull()
    // En el Depósito, como siempre: sin PIN.
    await elegir([...document.querySelectorAll('select')][0] as HTMLSelectElement, 'deposito')
    expect(document.querySelector('input[type="password"]')).toBeNull()
  })
})
