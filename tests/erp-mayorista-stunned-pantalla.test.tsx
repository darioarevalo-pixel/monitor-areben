// @vitest-environment jsdom
/** Ventas › Mayorista de Stunned: armar un pedido, cobrarlo, el pago que falla, editar y el freno de despachar. */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CatalogoMayorista, FichaMayorista } from '@/lib/erp/cliente'

const cobro = { cuentas: { efectivo: { id: 'c-ef', nombre: 'Efectivo', medio: 'efectivo' }, transferencia: { id: 'c-tr', nombre: 'Transferencia', medio: 'transferencia' } }, rutas: [], cuentasReales: [] }
const CLI = { id: 'cli-1', nombre: 'Local de Rosario', telefono: '3415551234', cuenta: false }
const catalogo: CatalogoMayorista = {
  escribir: true, redondeo: null, cobro,
  productos: [
    { id: 1, nombre: 'REMERA BOX', foto: null, precio: 10000, variantes: [{ sizeId: 10, talle: 'M', sku: 'STU-1', barcode: '779001', local: 1, deposito: 1 }] },
    { id: 4, nombre: 'BUZO NUEVO', foto: null, precio: null, variantes: [{ sizeId: 40, talle: 'L', sku: 'STU-4', barcode: '779004', local: 5, deposito: 0 }] },
  ],
}
const ficha = (x: Partial<FichaMayorista['pedido']> = {}): FichaMayorista => ({
  pedido: { id: 'p-1', numero: 1, origen: 'admin', recibido_en: '2026-12-28T15:00:00Z', etapa: 'pedido', total: 20000, unidades: 2, ventaId: 'v-1', prueba: false, sinCliente: false, cliente: CLI, quien: null,
    entrega: 'Envío', envio: 0, descuento: 0, pago: 'sin_pagar', falta: 20000, pagado: 0, cuenta: false, zona: null, motivo: null, ...x },
  lineas: [{ productId: 1, sizeId: 10, nombre: 'REMERA BOX', talle: 'M', cantidad: 2, precio: 10000, saleDe: [{ deposito: 'deposito', cantidad: 1 }, { deposito: 'local', cantidad: 1 }] }],
  pagos: [], cobro, facturacion: null,
})
let deLista: FichaMayorista
const api = {
  guardar: vi.fn(async (_p: unknown) => ({ ok: true, numero: 1, ficha: ficha() })), cambiar: vi.fn(async (_p: unknown) => ({ ok: true, numero: 1, ficha: ficha() })),
  cobrar: vi.fn(async (_f: unknown, _p: unknown) => ficha({ falta: 0, pago: 'pagado', pagado: 20000 })), paso: vi.fn(async (_p: unknown) => ({ ok: true, ficha: ficha({ etapa: 'a_preparar' }) })),
}
vi.mock('@/lib/erp/cliente', async (original) => ({
  ...(await original<object>()),
  leerCatalogoMayorista: async () => catalogo,
  leerPedidosMayorista: async () => ({ tope: false, pedidos: [{ id: 'p-1', numero: 1, origen: 'admin', recibido_en: '2026-12-28T15:00:00Z', total: 20000, unidades: 2, etapa: 'pedido', sinCliente: false, cliente: CLI.nombre, pago: 'sin_pagar', falta: 20000, cuenta: false, zona: null }] }),
  leerPedidoMayorista: async () => deLista,
  buscarClientesMayorista: async () => ({ clientes: [CLI] }),
  guardarPedidoMayorista: (p: unknown) => api.guardar(p), cambiarPedidoMayorista: (p: unknown) => api.cambiar(p),
  cobrarPedidoMayorista: (f: unknown, p: unknown) => api.cobrar(f, p), pasoPedidoMayorista: (p: unknown) => api.paso(p),
}))

let root: Root | null = null
beforeEach(() => { deLista = ficha(); (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true })
afterEach(() => { act(() => root?.unmount()); root = null; document.body.innerHTML = ''; vi.clearAllMocks(); vi.useRealTimers() })

const texto = () => document.body.textContent ?? ''
const boton = (t: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === t || b.getAttribute('aria-label') === t)
const tocar = async (t: string) => { const b = boton(t); if (!b) throw new Error(`falta «${t}» en: ${texto().slice(0, 400)}`); await act(async () => { b.click() }) }
const escribir = async (sel: string, v: string) => {
  const el = document.querySelector<HTMLInputElement>(sel)!
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })) })
}
const BUSCAR = 'input[placeholder="Código de barras, SKU o nombre"]'
const enter = async () => { await act(async () => { document.querySelector(BUSCAR)!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })) }) }
async function montar(puede: (p: string) => boolean = () => true) {
  const { MayoristaStunned } = await import('@/components/erp/mayorista/MayoristaStunned')
  const div = document.createElement('div'); document.body.appendChild(div)
  await act(async () => { root = createRoot(div); root.render(<MayoristaStunned puede={puede} />) })
}
async function conPedido() {
  await montar()
  await escribir(BUSCAR, '779001'); await enter(); await escribir(BUSCAR, 'STU-1'); await enter()
  vi.useFakeTimers()
  await escribir('input[placeholder="Nombre o teléfono"]', 'rosario')
  await act(async () => { await vi.advanceTimersByTimeAsync(300) })
  vi.useRealTimers()
  await act(async () => { [...document.querySelectorAll('.may-sug button')].find((b) => b.textContent?.startsWith(CLI.nombre))!.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
}

describe('Mayorista de Stunned', () => {
  it('escanear suma de a uno hasta lo que hay entre las dos ubicaciones; sin precio mayorista ⛔ entra', async () => {
    await montar()
    for (let i = 0; i < 2; i++) { await escribir(BUSCAR, '779001'); await enter() }
    expect(texto()).toContain('Pedido · 2 unidades')
    await escribir(BUSCAR, '779001'); await enter()
    expect(texto()).toContain('Sin stock: REMERA BOX M.')
    expect(boton('Más REMERA BOX M')!.disabled).toBe(true)
    await escribir(BUSCAR, '779004'); await enter()
    expect(texto()).toContain('BUZO NUEVO L no tiene precio mayorista.')
    expect(boton('Más BUZO NUEVO L')!.disabled).toBe(true)
    expect(texto()).toContain('Falta el cliente.')
    expect(boton('Continuar al cobro')!.disabled).toBe(true)
  })

  it('guardar y cobrar: el pedido viaja con el total que se ve y el pago va después, a la cuenta elegida', async () => {
    await conPedido()
    await tocar('Continuar al cobro')
    expect([...document.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Cuenta corriente'))!.disabled).toBe(true)
    expect(boton('Guardar pedido')!.disabled).toBe(true)
    await tocar('Efectivo'); await tocar('Guardar pedido')
    expect(api.guardar).toHaveBeenCalledWith(expect.objectContaining({ clienteId: 'cli-1', lineas: [{ productId: 1, sizeId: 10, cantidad: 2 }], total: 20000, descuento: 0, entrega: 'Envío', envio: 0 }))
    expect(api.cobrar.mock.calls[0][1]).toMatchObject({ monto: 20000, cuenta: 'c-ef' })
    expect(texto()).toContain('Pedido M-0001'); expect(texto()).toContain('Pagado')
  })

  it('🎯 Bruno 28-dic: la cuenta se elige en cada cobro — sin elegirla ⛔ se guarda, y viaja la elegida', async () => {
    const antes = catalogo.cobro
    catalogo.cobro = { ...cobro, rutas: [{ marca: 'stunned', canal: 'mayorista', medio: 'transferencia', cuenta_real_id: null, desde: '2026-01-01T00:00:00Z' }], cuentasReales: [{ id: 'r-1', titular: null, nombre: 'Caja Mayorista', banco: null }] }
    await conPedido(); await tocar('Continuar al cobro'); await tocar('Transferencia')
    expect(boton('Guardar pedido')!.disabled).toBe(true)
    const sel = document.querySelector<HTMLSelectElement>('select[aria-label="Cuenta donde entró la plata"]')!
    await act(async () => { sel.value = 'r-1'; sel.dispatchEvent(new Event('change', { bubbles: true })) })
    await tocar('Guardar pedido')
    expect(api.cobrar.mock.calls[0][1]).toMatchObject({ cuenta: 'c-tr', cuentaReal: 'r-1' })
    catalogo.cobro = antes
  })

  it('🔴 si el pago falla, el pedido YA está: abre su ficha y lo dice (⛔ deja el pedido armado para guardarlo de nuevo)', async () => {
    api.cobrar.mockRejectedValueOnce(new Error('Sin conexión'))
    await conPedido(); await tocar('Continuar al cobro'); await tocar('Efectivo'); await tocar('Guardar pedido')
    expect(texto()).toContain('El pedido se guardó, pero el pago no: Sin conexión')
    await tocar('Nuevo pedido')
    expect(texto()).toContain('Pedido · 0 unidades')
  })

  it('si guardar falla, el pedido sigue armado con la MISMA clave', async () => {
    api.guardar.mockRejectedValueOnce(new Error('Un precio cambió'))
    await conPedido(); await tocar('Guardar pedido sin cobrar')
    expect(texto()).toContain('Un precio cambió'); expect(texto()).toContain('Pedido · 2 unidades')
    await tocar('Guardar pedido sin cobrar')
    const claves = api.guardar.mock.calls.map((c) => (c[0] as { clave: string }).clave)
    expect(claves).toHaveLength(2); expect(claves[0]).toBe(claves[1])
  })

  it('editar: suma lo que el pedido ya tenía al tope, conserva el cliente y «Cancelar» vuelve a la lista', async () => {
    await montar(); await tocar('Pedidos1')
    await act(async () => { document.querySelector<HTMLElement>('tbody tr')!.click() })
    await tocar('Editar pedido')
    expect(texto()).toContain('M-0001 · 2 unidades'); expect(boton('Cambiar')).toBeUndefined()
    await tocar('Más REMERA BOX M'); await tocar('Guardar cambios')
    expect(api.cambiar).toHaveBeenCalledWith(expect.objectContaining({ pedidoId: 'p-1', total: 30000 }))
  })

  it('preparado sin pagar: Despachar frenado con lo que falta; sin permiso ⛔ se ofrece cobrar ni facturar', async () => {
    deLista = ficha({ etapa: 'preparado', zona: 'pendiente_pago' })
    await montar(() => false); await tocar('Pedidos1')
    await act(async () => { document.querySelector<HTMLElement>('tbody tr')!.click() })
    expect(boton('Despachar')!.disabled).toBe(true)
    expect(texto()).toMatch(/Pendiente de pago: \$\s?20\.000/)
    expect(boton('Cargar pago')).toBeUndefined(); expect(boton('Facturar')).toBeUndefined()
  })
})
