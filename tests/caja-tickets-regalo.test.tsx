// @vitest-environment jsdom
/** 🎁 Un ticket de cambio por regalo (Bruno, 19-dic: «si hacen en una compra 3 regalos»). */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
const impresos: { textos: string[]; marco?: string }[] = []
vi.mock('@/lib/rollo80', async (orig) => ({
  ...(await orig<object>()),
  abrirRollo: async () => ({ medir: (t: string) => [t], documento: (p: { ops: { k: string; txt?: string }[] }[]) => p[0].ops.filter((o) => o.k === 'txt').map((o) => o.txt) }),
}))
vi.mock('@/lib/etiquetas/pdf', () => ({ imprimirPdf: (textos: string[], marco?: string) => void impresos.push({ textos, marco }) }))
const { imprimirDosTickets, imprimirSegun, imprimirTicket, ticketsDeRegalo, unidadesDeRegalo } = await import('@/lib/caja/ticket')
const { VentanaImprimir } = await import('@/components/caja/TicketsRegalo')
type T = Parameters<typeof ticketsDeRegalo>[0]

const r = (nombre: string, cantidad = 1, stunned = false) => ({ nombre, talle: 'M', cantidad, precio: 100, importe: 100 * cantidad, stunned })
const ticket = (renglones = [r('TOP'), r('REMERA', 2)]): T => ({ numero: 7, id: 'x', renglones, subtotal: 300, pagos: [], total: 300, nombreCuenta: () => '', pagaCon: null, politica: null })
const prendas = (textos: string[]) => textos.filter((x) => / x /.test(x))

let raiz: Root | null = null
afterEach(() => { act(() => raiz?.unmount()); raiz = null; document.body.innerHTML = ''; impresos.length = 0; vi.useRealTimers() })

describe('ticketsDeRegalo', () => {
  it('una fila por unidad; lo que volvió en un cambio ⛔', () => {
    expect(unidadesDeRegalo([r('TOP'), r('REMERA', 2), r('VUELVE', -1)]).map((u) => u.nombre)).toEqual(['TOP', 'REMERA', 'REMERA'])
  })
  it('🔑 tres regalos ⇒ tres tickets; las 2 iguales se separan', () => {
    const ts = ticketsDeRegalo(ticket(), [1, 2, 3])
    expect(ts.map((t) => t.renglones.map((x) => [x.nombre, x.cantidad]))).toEqual([[['TOP', 1]], [['REMERA', 1]], [['REMERA', 1]]])
    expect(ts.every((t) => t.numero === 7)).toBe(true)
  })
  it('dos en el mismo, uno sin ticket, y números salteados', () => {
    expect(ticketsDeRegalo(ticket(), [3, 3, 0]).map((t) => t.renglones.map((x) => [x.nombre, x.cantidad]))).toEqual([[['TOP', 1], ['REMERA', 1]]])
    expect(ticketsDeRegalo(ticket(), [0, 0, 0])).toEqual([])
  })
  it('🔴 sin reparto, o uno de otro pedido ⇒ todo en uno, ⛔ se pierde nada', () => {
    const t = ticket()
    expect(ticketsDeRegalo(t)).toEqual([t])
    expect(ticketsDeRegalo(t, [1, 2])).toEqual([t])
  })
})

describe('imprimirTicket', () => {
  it('🔑 el de la venta completo y después uno por regalo, cada uno en su orden de impresión', async () => {
    vi.useFakeTimers()
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    await imprimirTicket(ticket(), 0, 'regalo', [1, 2, 3])
    expect(impresos).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(4000)
    expect(impresos).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(impresos.slice(1).map((x) => prendas(x.textos))).toEqual([['1 x TOP - M'], ['1 x REMERA - M'], ['1 x REMERA - M']])
    expect(new Set(impresos.map((x) => x.marco)).size).toBe(4)
  })
  it('🔑 Zattia y Stunned juntas (Bruno, 25-dic): salen los DOS tickets, el segundo recién cuando se cerró el cuadro del primero', async () => {
    vi.useFakeTimers()
    let foco = true
    vi.spyOn(document, 'hasFocus').mockImplementation(() => foco)
    const fin = imprimirDosTickets([ticket([r('TOP')]), { ...ticket([r('BUZO', 1, true)]), numero: 8 }], 0, false)
    await vi.advanceTimersByTimeAsync(300)
    foco = false
    await vi.advanceTimersByTimeAsync(20_000)
    expect(impresos).toHaveLength(1)
    foco = true
    await vi.advanceTimersByTimeAsync(1000)
    await fin
    expect(impresos.map((x) => x.textos.some((t) => t.includes('BUZO')))).toEqual([false, true])
    expect(new Set(impresos.map((x) => x.marco)).size).toBe(2)
  })
  it('las dos con «Regalo»: ticket y ticket de cambio de cada una, cada papel en su orden de impresión', async () => {
    vi.useFakeTimers()
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    const fin = imprimirDosTickets([ticket([r('TOP')]), ticket([r('BUZO', 2, true)])], 0, true)
    await vi.advanceTimersByTimeAsync(20_000)
    await fin
    expect(impresos).toHaveLength(4)
    expect([1, 3].map((i) => prendas(impresos[i].textos))).toEqual([['1 x TOP - M'], ['2 x BUZO - M']])
    expect(new Set(impresos.map((x) => x.marco)).size).toBe(4)
  })
  it('«Ticket de cambio» solo, sin reparto: uno con todo, como siempre', async () => {
    await imprimirTicket(ticket(), 0, 'cambio')
    expect(impresos.map((x) => prendas(x.textos))).toEqual([['1 x TOP - M', '2 x REMERA - M']])
  })
})

describe('imprimirSegun', () => {
  it('Ticket ⇒ el de la venta; Ticket de regalo ⇒ el primero repartido', async () => {
    await imprimirSegun('ticket', ticket(), [1, 1, 1], 'x.pdf')
    expect(impresos.pop()!.textos).not.toContain('TICKET DE CAMBIO')
    await imprimirSegun('regalo', ticket(), [1, 0, 0], 'x.pdf')
    expect(impresos.pop()!.textos).toContain('TICKET DE CAMBIO')
  })
})

describe('VentanaImprimir, sólo el de regalo', () => {
  const boton = (t: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === t) as HTMLButtonElement
  it('arranca en uno; «Un ticket por producto» imprime 3; todos «Sin ticket» ⇒ ⛔ imprime', async () => {
    const onImprimir = vi.fn(async () => {}), onCerrar = vi.fn()
    const host = document.body.appendChild(document.createElement('div'))
    await act(async () => { raiz = createRoot(host); raiz.render(<VentanaImprimir titulo="Ticket de cambio" opciones={['regalo']} ticket={ticket()} onImprimir={onImprimir} onCerrar={onCerrar} />) })
    expect(boton('Imprimir')).toBeTruthy()
    await act(async () => boton('Un ticket por producto').click())
    await act(async () => boton('Imprimir 3 tickets').click())
    expect(onImprimir).toHaveBeenCalledWith('regalo', [1, 2, 3])
    expect(onCerrar).toHaveBeenCalled()
    for (const s of document.querySelectorAll('select')) await act(async () => { s.value = '0'; s.dispatchEvent(new Event('change', { bubbles: true })) })
    expect((document.querySelectorAll('select').length)).toBe(3)
    expect(boton('Imprimir').disabled).toBe(true)
  })
})
