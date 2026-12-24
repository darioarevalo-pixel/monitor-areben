// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { armarFila } from '@/lib/erp/ventas-lista.core.js'
import type { FichaDeVenta, FilaVentaLista } from '@/lib/erp/cliente'

/**
 * Con factura se corrige SÓLO la cuenta donde entró la plata (Bruno 17-dic, Stunned #150). La pantalla manda el cobro como está
 * (forma de pago y cuenta de cobro) y cambia la cuenta real: con cualquier otra cosa el motor contesta `FACTURADA`.
 */
const corregirMedioDeVenta = vi.fn(async (..._a: unknown[]) => ({ ok: true, correccion: {}, avisos: [] }))
const COBRO = { id: 'p1', monto: 44100, medio: 'transferencia', cuenta: 'cc-transf', cuentaReal: 'r-areben' }
let cobros: Array<typeof COBRO> | undefined
const ficha = {
  venta: { id: 'v1', numero: 150, marca: 'stunned', tipo: 'venta', estado: 'confirmada', origen: 'caja', canal: 'local', deposito: 'local', total: 44100, prueba: false, ocurridaEn: '2026-12-17T15:44:00Z', cliente: null, subtotal: 44100, usuario: 'camila', registradaEn: '2026-12-17T15:44:00Z', origenRef: 'caja:1', gnSaleId: null, ventaOriginalId: null },
  cliente: null, lineas: [], pagos: [{ id: 'p1', cuenta: 'Transferencia', medio: 'transferencia', monto: 44100, base: null, porcentaje: null }], anulacion: null, facturas: [],
  facturada: true, conNotaDeCredito: false, acreditadaEntera: false, cambios: [], original: null, puedeAnular: null, devolucion: null,
} as unknown as FichaDeVenta
vi.mock('@/lib/erp/cliente', () => ({
  leerPermisos: async () => ({ permisos: {} }),
  leerFichaDeVenta: async () => ficha,
  leerTicketDeVenta: async () => ({ cajaVenta: null }),
  leerExtraDeVenta: async () => ({
    clienteGn: null, gnNumero: null, gnEstado: null, clienteId: null, vendedor: null, entrega: null, facturar: null, tn: null, facturas: [], cuentas: [], ediciones: [], notas: [], nota: null, motor: null, cobros,
    rutas: [], cuentasReales: [{ id: 'r-areben', titular: 'areben', nombre: 'Cuenta Corriente', banco: 'Mercado Pago' }, { id: 'r-bruno', titular: 'bruno', nombre: 'Caja de Ahorro', banco: 'Naranja X' }],
  }),
  corregirMedioDeVenta: (...a: unknown[]) => corregirMedioDeVenta(...a),
}))
vi.mock('@/components/SesionProvider', () => ({ useSesion: () => ({ marca: 'zattia', perfil: { name: 'bruno', admin: true } }) }))

let root: Root | null = null
let host: HTMLDivElement
const onCambio = vi.fn()
beforeAll(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true })
beforeEach(() => { cobros = [COBRO] })
afterEach(() => { act(() => root?.unmount()); root = null; host?.remove(); document.body.innerHTML = ''; vi.clearAllMocks() })

const todo = () => document.body.textContent ?? ''
const boton = (t: RegExp) => [...document.querySelectorAll('button, [role="menuitem"]')].find((b) => t.test(b.textContent ?? '') || t.test(b.getAttribute('aria-label') ?? '')) as HTMLButtonElement | undefined
const clic = async (el: Element | undefined) => { expect(el).toBeTruthy(); await act(async () => { (el as HTMLElement).click() }); await act(async () => {}) }
const poner = async (el: Element, v: string) => {
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLTextAreaElement.prototype
  await act(async () => { Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, v); el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true })) })
}
async function abrirMenu(facturada: boolean, estado = 'confirmada') {
  const fila = armarFila({ kind: 'venta', id: 'v1', numero: 150, linea: 'stunned', tipo: 'venta', estado, origen: 'caja', canal: 'local', total: 44100, prueba: false, usuario: 'camila', ocurridaEn: '2026-12-17T15:44:00Z', pagos: [{ medio: 'transferencia', monto: 44100 }] }) as FilaVentaLista
  const { FichaVenta } = await import('@/components/erp/ventas/FichaVenta')
  const { ConfirmProvider } = await import('@/components/ui')
  const props = { marca: 'zattia', fila: { ...fila, facturada }, puede: { editar: true, notas: true, cobrar: true, corregir: true, corregirProductos: true, corregirMedio: true }, onCerrar: () => {}, onCambio, abrirVentana: () => {}, irACaja: () => {} } as unknown as React.ComponentProps<typeof FichaVenta>
  host = document.createElement('div'); document.body.appendChild(host)
  await act(async () => { root = createRoot(host); root.render(<ConfirmProvider><FichaVenta {...props} /></ConfirmProvider>) })
  await act(async () => {}); await act(async () => {})
  // «Cobros» (Bruno 21-dic): las correcciones del cobro pasaron del «⋯» a esa ventana.
  const cobrosB = [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Cobros')
  if (cobrosB) await clic(cobrosB)
}

describe('Corregir la cuenta del cobro de una venta facturada', () => {
  it('con factura ofrece SÓLO la cuenta: ⛔ forma de pago, monto, precio ni productos', async () => {
    await abrirMenu(true)
    expect(todo()).toContain('Cambiar cuenta')
    expect(todo()).not.toMatch(/Corregir forma de pago|Corregir monto/)
  })
  it('sin factura, lo de siempre y ⛔ la nueva', async () => {
    await abrirMenu(false)
    expect(todo()).toContain('Corregir forma de pago')
    expect(todo()).not.toContain('Cambiar cuenta')
  })
  it('un servidor viejo (sin los cobros) o una anulada ⛔ la ofrecen', async () => {
    cobros = undefined
    await abrirMenu(true)
    expect(todo()).not.toContain('Cambiar cuenta')
  })
  it('anulada ⇒ ⛔', async () => {
    await abrirMenu(true, 'anulada')
    expect(todo()).not.toContain('Cambiar cuenta')
  })
  it('manda el cobro como está y cambia sólo la cuenta donde entró la plata', async () => {
    await abrirMenu(true)
    await clic(boton(/^Cambiar cuenta$/))
    expect(todo()).toMatch(/Cobrado: Mercado Pago · Cuenta Corriente \$\s?44\.100/)
    const sel = [...document.querySelectorAll('select')].at(-1)!
    expect([...sel.options].map((o) => o.textContent)).toEqual(['Elegí la cuenta…', 'Naranja X · Caja de Ahorro · de Bruno'])
    expect(boton(/^Cambiar cuenta$/)!.disabled).toBe(true)
    await poner(sel, 'r-bruno')
    await poner([...document.querySelectorAll('textarea')].at(-1)!, 'entró a Naranja X')
    await clic(boton(/^Cambiar cuenta$/))
    expect(corregirMedioDeVenta.mock.calls).toEqual([['zattia', 'v1', { pagoId: 'p1', medio: 'transferencia', cuenta: 'cc-transf', cuentaReal: 'r-bruno', motivo: 'entró a Naranja X' }]])
    expect(onCambio.mock.calls[0][0]).toMatch(/pasó a Naranja X · Caja de Ahorro · de Bruno\.$/)
  })
  it('con varios cobros hay que decir cuál', async () => {
    cobros = [COBRO, { ...COBRO, id: 'p2', monto: 1000 }]
    await abrirMenu(true)
    await clic(boton(/^Cambiar cuenta$/))
    expect(todo()).toContain('Elegí el cobro…')
    expect([...document.querySelectorAll('select')].at(-1)!.disabled).toBe(true)
  })
})
