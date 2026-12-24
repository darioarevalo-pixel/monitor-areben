// @vitest-environment jsdom
// El ticket por mail de una venta ya cobrada, en la Caja y en la ficha de Areben Gestión (#ded54b58): la misma pieza.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'

const { leerTicketDeVenta, enviarTicketErp } = vi.hoisted(() => ({ leerTicketDeVenta: vi.fn(), enviarTicketErp: vi.fn() }))
vi.mock('@/lib/erp/cliente', () => ({ leerTicketDeVenta, enviarTicketErp }))
vi.mock('@/components/erp/ventas/CambiarProductoTN', () => ({ Cu: () => null }))

import { TicketPorMail } from '@/components/caja/TicketPorMail'
import { DatoTicketMail } from '@/components/erp/ventas/DatoTicketMail'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
let raiz: Root | null = null
beforeEach(() => { leerTicketDeVenta.mockReset(); enviarTicketErp.mockReset() })
afterEach(() => { act(() => raiz?.unmount()); raiz = null; document.body.innerHTML = '' })
const montar = async (x: ReactNode) => { const d = document.body.appendChild(document.createElement('div')); raiz = createRoot(d); await act(async () => raiz!.render(x)); return d }
const texto = () => document.body.textContent ?? ''
const boton = (n: string) => [...document.querySelectorAll('button')].filter((b) => b.textContent === n).pop() as HTMLButtonElement
const tocar = (n: string) => act(async () => boton(n).click())
const escribir = (m: string) => act(async () => {
  const i = document.querySelector('input[type=email]') as HTMLInputElement
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(i, m)
  i.dispatchEvent(new Event('input', { bubbles: true }))
})

describe('Ventas de la Caja', () => {
  it('sin mail: «Sin enviar» › Enviar; apagado hasta que el mail está bien', async () => {
    const enviar = vi.fn().mockResolvedValue({ email: 'ana@gmail.com', ticket_mail: 'encolado' }), onEnviado = vi.fn()
    await montar(<TicketPorMail venta={{ email: null }} enviar={enviar} onEnviado={onEnviado} />)
    expect(texto()).toContain('Sin enviar')
    await tocar('Enviar')
    expect(boton('Enviar').disabled).toBe(true)
    await escribir('ana@gmail.com'); await tocar('Enviar')
    expect(onEnviado).toHaveBeenCalledWith({ email: 'ana@gmail.com', ticket_mail: 'encolado' })
    expect(texto()).toContain('Ticket enviado.')
  })
  it('si falla y se vuelve a tocar es el MISMO envío; con otro mail es otro', async () => {
    const enviar = vi.fn().mockRejectedValue(new Error('No se pudo enviar: volvé a intentar.'))
    await montar(<TicketPorMail venta={{ email: 'ana@gmail.com', ticket_mail: 'encolado' }} enviar={enviar} onEnviado={() => {}} />)
    await tocar('Reenviar'); await tocar('Enviar')
    expect(texto()).toContain('No se pudo enviar: volvé a intentar.')
    await tocar('Enviar'); await escribir('otra@gmail.com'); await tocar('Enviar')
    const [a, b, c] = enviar.mock.calls.map((x) => x[1])
    expect(b).toBe(a)
    expect(c).toBeTruthy()
    expect(c).not.toBe(a)
  })
})

describe('Ficha de la venta de Areben Gestión', () => {
  const fila = { id: 'v1', ref: '#33313' } as never
  const caja = { estado: 'en_erp', destino: 'erp', store: 'zattia', renglones: [{ linea: 'zattia' }], email: 'ana@gmail.com', ticket_mail: 'encolado' }
  it('dice a qué mail salió, y «Reenviar» lo corrige', async () => {
    leerTicketDeVenta.mockResolvedValue({ cajaVenta: caja })
    enviarTicketErp.mockResolvedValue({ email: 'bien@gmail.com', ticket_mail: 'encolado' })
    await montar(<DatoTicketMail marca="zattia" fila={fila} />)
    expect(texto()).toContain('ana@gmail.com')
    await tocar('Reenviar')
    expect(texto()).toContain('Ticket por mail · Venta #33313')
    await escribir('bien@gmail.com'); await tocar('Enviar')
    expect(texto()).toContain('bien@gmail.com')
    expect(enviarTicketErp).toHaveBeenCalledWith('zattia', 'v1', 'bien@gmail.com', expect.stringMatching(/^[0-9a-f-]{36}$/))
  })
  it('una venta de Stunned ⛔ lo ofrece', async () => {
    leerTicketDeVenta.mockResolvedValue({ cajaVenta: { ...caja, renglones: [{ linea: 'stunned' }] } })
    const d = await montar(<DatoTicketMail marca="zattia" fila={fila} />)
    expect(leerTicketDeVenta).toHaveBeenCalled()
    expect(d.textContent).toBe('')
  })
})
