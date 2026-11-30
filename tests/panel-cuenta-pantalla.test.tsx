// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

/**
 * **Panel de WhatsApp › «$ Cargar pago»** (plan «BDI directo al ERP», 30-oct). El oráculo es lo que se MANDA (el mismo
 * «Cobrar a la cuenta» de ERP › Clientes: BDI, sin venta, del libro de prueba, con una clave) y lo que se DICE antes de
 * confirmar: qué compra cancela —la más vieja primero— y cómo queda el saldo.
 */

const CLIENTE = '00000000-0000-0000-0000-0000000000c1'
const cuenta = {
  prendido: true as const, prueba: true, hoy: '2026-10-30', linea: 'bdi' as const, credito: null,
  cliente: { id: CLIENTE, nombre: 'Mayorista Ejemplo', doc: null },
  estado: { saldo: 1500, debe: 1500, a_favor: 0, vencido: 0, dias_mayor: 38, atrasado: false, sin_credito: true, tramos: {}, pendientes: [
    { ref: 'venta:b', fecha: '2026-10-14', monto: 500, pendiente: 500, dias: 16, nombre: 'Venta 4930' },
    { ref: 'venta:a', fecha: '2026-09-22', monto: 1200, pendiente: 1000, dias: 38, nombre: 'Venta 4812' },
  ] },
  pagos: [{ fecha: '2026-10-01', monto: 200, detalle: 'Galicia' }],
  cuentas: [{ id: 7, nombre: 'Galicia', medio: 'transferencia' }, { id: 8, nombre: 'Mercado Pago', medio: 'mp' }],
  personas: [{ id: 'w1', whatsapp: '5493874401234', nombre: 'Rodrigo, gerente' }], delChat: null,
}
const cobrarCuentaErp = vi.fn(async () => ({ ok: true, cuenta: {} }))
const anotar = vi.fn(async () => ({ ok: true, persona: {}, yaEstaba: false }))
const sacar = vi.fn(async () => ({ ok: true, sacado: true }))
vi.mock('@/lib/erp/cliente', () => ({
  cobrarCuentaErp: (...a: unknown[]) => cobrarCuentaErp(...(a as [])), leerCuentaPanel: vi.fn(), leerCuentasCorrientes: vi.fn(),
  anotarWhatsappPanel: (...a: unknown[]) => anotar(...(a as [])), sacarWhatsappPanel: (...a: unknown[]) => sacar(...(a as [])),
  // Las facturas de la ficha (Darío §5): apagadas acá, las prueba tests/panel-facturas-pantalla.test.tsx.
  leerFacturasClientePanel: async () => ({ prendido: false }), facturaLibrePanel: vi.fn(),
}))

let root: Root | null = null
let host: HTMLDivElement
beforeAll(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true })
afterEach(() => { act(() => root?.unmount()); root = null; host?.remove(); document.body.innerHTML = ''; vi.clearAllMocks() })

const boton = (t: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.trim().startsWith(t)) as HTMLButtonElement | undefined
const poner = async (el: HTMLInputElement | HTMLSelectElement, v: string) => {
  const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!
  await act(async () => { set.call(el, v); el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true })) })
}

describe('Cargar pago desde el panel (pantalla)', () => {
  it('muestra qué compra cancela (la más vieja primero) y manda el cobro a la cuenta de BDI, de prueba', async () => {
    const { HojaCargarPago } = await import('@/components/panel/CuentaCorriente')
    const onHecho = vi.fn()
    host = document.createElement('div'); document.body.appendChild(host)
    await act(async () => { root = createRoot(host); root.render(<HojaCargarPago cuenta={cuenta} onCerrar={() => {}} onHecho={onHecho} />) })
    expect(boton('Confirmar pago')?.disabled).toBe(true)
    await poner(document.querySelector('input[inputmode="decimal"]') as HTMLInputElement, '1200')
    const texto = document.body.textContent ?? ''
    expect(texto).toContain('Venta 4812 (22/09): $1.000 · queda pagada')
    expect(texto).toContain('Venta 4930 (14/10): $200 · le quedan $300')
    expect(texto).toContain('Saldo después$300')
    expect(boton('Confirmar pago')?.disabled).toBe(true)
    await poner(document.querySelector('select') as HTMLSelectElement, '8')
    await act(async () => { boton('Confirmar pago')!.click() })
    expect(cobrarCuentaErp).toHaveBeenCalledTimes(1)
    const [marca, c] = cobrarCuentaErp.mock.calls[0] as unknown as [string, Record<string, unknown>]
    expect(marca).toBe('bdi')
    expect(c).toMatchObject({ clienteId: CLIENTE, linea: 'bdi', monto: 1200, cuenta: '8', prueba: true })
    expect(c).not.toHaveProperty('ventaId')
    expect(typeof c.ref).toBe('string')
    expect(onHecho).toHaveBeenCalledWith('Pago de $1.200 cargado. Ahora debe $300.')
  })

  it('desde un PEDIDO (Darío §4): trae lo que falta, paga primero ese pedido y manda la imputación y el n° de operación', async () => {
    const { HojaCargarPago } = await import('@/components/panel/CuentaCorriente')
    const onHecho = vi.fn()
    host = document.createElement('div'); document.body.appendChild(host)
    await act(async () => { root = createRoot(host); root.render(<HojaCargarPago cuenta={cuenta} pedido={{ ventaId: 'b', numero: 4930, falta: 500 }} onCerrar={() => {}} onHecho={onHecho} />) })
    expect(document.body.textContent).toContain('Cargar pago · pedido 4930')
    const monto = document.querySelector('input[inputmode="decimal"]') as HTMLInputElement
    expect(monto.value).toBe('$ 500')
    await poner(monto, '700')
    const texto = document.body.textContent ?? ''
    expect(texto).toContain('Pedido 4930 (14/10): $500 · queda pagada')
    expect(texto).toContain('Venta 4812 (22/09): $200 · le quedan $800')
    await poner(document.querySelector('select') as HTMLSelectElement, '7')
    await poner(document.querySelector('input[placeholder="El del comprobante"]') as HTMLInputElement, ' 0012-3456 ')
    await act(async () => { boton('Confirmar pago')!.click() })
    const [, c] = cobrarCuentaErp.mock.calls[0] as unknown as [string, Record<string, unknown>]
    expect(c).toMatchObject({ monto: 700, cuenta: '7', operacion: '0012-3456', imputar: [{ ventaId: 'b', monto: 500 }] })
    expect(c).not.toHaveProperty('operacionRepetida')
  })

  it('n° de operación ya usado: avisa con cuál, ⛔ carga, y «Cargar igual» lo manda sabiendo', async () => {
    const { HojaCargarPago } = await import('@/components/panel/CuentaCorriente')
    const onHecho = vi.fn()
    cobrarCuentaErp.mockImplementationOnce(async () => { throw new Error('La operación 00123456 ya se usó: pago de Otro del 2026-10-20 por $700 (OPERACION_REPETIDA)') })
    host = document.createElement('div'); document.body.appendChild(host)
    await act(async () => { root = createRoot(host); root.render(<HojaCargarPago cuenta={cuenta} onCerrar={() => {}} onHecho={onHecho} />) })
    await poner(document.querySelector('input[inputmode="decimal"]') as HTMLInputElement, '700')
    await poner(document.querySelector('select') as HTMLSelectElement, '7')
    await poner(document.querySelector('input[placeholder="El del comprobante"]') as HTMLInputElement, '00123456')
    await act(async () => { boton('Confirmar pago')!.click() })
    expect(onHecho).not.toHaveBeenCalled()
    expect(document.body.textContent).toContain('La operación 00123456 ya se usó: pago de Otro del 2026-10-20 por $700.')
    expect(document.body.textContent).not.toContain('(OPERACION_REPETIDA)')
    expect(boton('Confirmar pago')).toBeUndefined()
    await act(async () => { boton('Cargar igual')!.click() })
    expect(cobrarCuentaErp).toHaveBeenCalledTimes(2)
    const [, c] = cobrarCuentaErp.mock.calls[1] as unknown as [string, Record<string, unknown>]
    expect(c).toMatchObject({ operacion: '00123456', operacionRepetida: true })
    expect(c.ref).toBe((cobrarCuentaErp.mock.calls[0] as unknown as [string, Record<string, unknown>])[1].ref)
    expect(c).not.toHaveProperty('imputar')
    expect(onHecho).toHaveBeenCalledTimes(1)
  })

  it('Darío 30-nov: cuatro botones; mayorista elige entre las de Darío y terceros, Areben va sola a Galicia; «Otra» la cambia', async () => {
    const { HojaCargarPago } = await import('@/components/panel/CuentaCorriente')
    const ruta = (medio: string) => ({ marca: 'bdi', canal: 'mayorista', medio, cuenta_real_id: null, desde: '2026-11-08T00:00:00Z' })
    const conFormas = {
      ...cuenta,
      cuentas: [
        { id: 1, nombre: 'Credito 10% OFF', medio: 'credito' }, { id: 2, nombre: 'Transferencia AREBEN', medio: 'transferencia' },
        { id: 3, nombre: 'Transferencia Mayorista', medio: 'transferencia' }, { id: 4, nombre: 'Efectivo', medio: 'efectivo' },
      ],
      rutas: [ruta('transferencia'), ruta('efectivo')],
      cuentasReales: [
        { id: 'r1', titular: 'areben', banco: 'Galicia', nombre: 'Cuenta Corriente' }, { id: 'r2', titular: 'dario', banco: 'Mercado Pago', nombre: 'Caja de Ahorro' },
        { id: 'r3', titular: 'areben', banco: 'Areben', nombre: 'Efectivo' }, { id: 'r4', titular: 'bruno', banco: 'Macro', nombre: 'Caja de Ahorro' },
        { id: 'r5', titular: 'tercero', banco: 'Mercado Pago', nombre: 'Santiago Gómez' },
      ],
    }
    host = document.createElement('div'); document.body.appendChild(host)
    await act(async () => { root = createRoot(host); root.render(<HojaCargarPago cuenta={conFormas} onCerrar={() => {}} onHecho={vi.fn()} />) })
    expect(document.querySelector('select')).toBeNull()
    expect(boton('Credito')).toBeUndefined()
    await poner(document.querySelector('input[inputmode="decimal"]') as HTMLInputElement, '1000')
    await act(async () => { boton('Transf. mayorista')!.click() })
    expect(boton('Confirmar pago')?.disabled).toBe(true)
    expect(boton('Mercado Pago · Darío')).toBeDefined()
    expect(boton('Santiago Gómez')).toBeDefined()
    expect(boton('Galicia')).toBeUndefined()
    await act(async () => { boton('Santiago Gómez')!.click() })
    expect(boton('Confirmar pago')?.disabled).toBe(false)
    await act(async () => { boton('Transf. Areben')!.click() })
    expect(document.body.textContent).toContain('Entra en Galicia · Cuenta Corriente')
    await act(async () => { boton('Otra')!.click() })
    await poner(document.querySelector('select') as HTMLSelectElement, 'r4')
    await act(async () => { boton('Confirmar pago')!.click() })
    const [, c] = cobrarCuentaErp.mock.calls[0] as unknown as [string, Record<string, unknown>]
    expect(c).toMatchObject({ cuenta: '2', cuentaReal: 'r4', monto: 1000 })
  })

  it('la tarjeta: sólo cuando debe, con lo que debe y los últimos pagos (Darío 15-nov)', async () => {
    const { TarjetaCuenta } = await import('@/components/panel/CuentaCorriente')
    host = document.createElement('div'); document.body.appendChild(host)
    await act(async () => { root = createRoot(host); root.render(<TarjetaCuenta cuenta={cuenta} />) })
    expect(document.body.textContent).toContain('Cuenta corriente')
    expect(document.body.textContent).not.toContain('Un pago cancela')
    await act(async () => { root!.render(<TarjetaCuenta cuenta={{ ...cuenta, estado: { ...cuenta.estado, pendientes: [] } }} />) })
    expect(document.body.textContent).toBe('')
  })

  it('«Más del cliente»: quién compra se abre solo con un número sin anotar; anotar y sacar', async () => {
    const { MasDelCliente } = await import('@/components/panel/CuentaCorriente')
    const decir = vi.fn()
    const onCambio = vi.fn()
    host = document.createElement('div'); document.body.appendChild(host)
    await act(async () => { root = createRoot(host); root.render(<MasDelCliente cuenta={cuenta} telChat="5493415550000" decir={decir} onCambio={onCambio} />) })
    expect(document.body.textContent).toContain('Rodrigo, gerente · …1234')
    await poner(document.querySelector('input[placeholder^="¿Quién es?"]') as HTMLInputElement, 'Juan')
    await act(async () => { boton('Agregar este número')!.click() })
    expect(anotar).toHaveBeenCalledWith({ clienteId: CLIENTE, whatsapp: '5493415550000', nombre: 'Juan' })
    expect(decir).toHaveBeenCalledWith('Listo: este número entra solo a Mayorista Ejemplo.')
    expect(onCambio).toHaveBeenCalledTimes(1)
    await act(async () => { boton('Sacar')!.click() })
    expect(sacar).toHaveBeenCalledWith('w1')
  })

  it('el número del chat ya anotado: quién compra queda plegado y ⛔ se ofrece de nuevo; sin chat, tampoco', async () => {
    const { MasDelCliente } = await import('@/components/panel/CuentaCorriente')
    host = document.createElement('div'); document.body.appendChild(host)
    await act(async () => { root = createRoot(host); root.render(<MasDelCliente cuenta={{ ...cuenta, delChat: { id: 'w1', nombre: 'Rodrigo, gerente' } }} telChat="5493874401234" decir={() => {}} onCambio={() => {}} />) })
    expect(document.body.textContent).not.toContain('Rodrigo, gerente · …1234')
    await act(async () => { boton('Quién compra')!.click() })
    expect(document.body.textContent).toContain('· este chat')
    expect(boton('Agregar este número')).toBeUndefined()
  })
})
