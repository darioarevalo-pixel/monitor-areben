// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'

/**
 * El cambio del 26-dic (#33798, sin ticket): la Caja recargó tres veces antes de poder registrarlo.
 *  - Sin el producto en la lista de precios, el cambio lo dejaba sin precio aunque el escaneo lo trajera (la venta ya lo usaba).
 *  - La ventana del PIN perdía el cursor cuando llegaba la lista de encargadas.
 */
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let llegaLista: (r: unknown) => void = () => {}
const verificarPin = vi.fn(async (..._a: unknown[]) => ({ ok: true, persona: 'ana' }))
vi.mock('@/lib/erp/cliente', async (orig) => ({
  ...(await orig<typeof import('@/lib/erp/cliente')>()),
  verificarPin: (...a: unknown[]) => verificarPin(...a),
  leerEncargadas: () => new Promise((ok) => { llegaLista = ok }),
}))

const { useCambio } = await import('@/components/caja/useCambio')
const { ModalEncargada } = await import('@/components/caja/partesCambio')
type Cambio = ReturnType<typeof useCambio>

const TOKYO = { product_id: 1, size_id: 36, product_name: 'MINI TOKYO', size_name: '36', sku: 'RMI-0108-36', barcode: null }
const PEONY = { product_id: 2, size_id: 40, product_name: 'MINI PEONY', size_name: '40', sku: 'RMI-0129-40', barcode: null }
const stock = (precio?: number) => ({ local: 3, deposito: 0, fuente: 'erp' as const, precio })

let h: Cambio
function Harness({ lista = {}, modal = false }: { lista?: Record<number, number>; modal?: boolean }) {
  const c = useCambio({ store: 'zattia', config: { erp_lineas: ['zattia'], reglas: null, politica_cambio: null } as never, precioDe: (v) => lista[v.product_id] ?? null, esStunned: () => false })
  useEffect(() => { h = c })
  return modal ? <ModalEncargada c={c} onCerrar={() => {}} onListo={() => {}} /> : null
}

let raiz: Root
beforeEach(() => {
  const el = document.createElement('div')
  document.body.appendChild(el)
  raiz = createRoot(el)
})
afterEach(() => {
  act(() => raiz.unmount())
  document.body.innerHTML = ''
})
/** El efecto corre al salir del primer `act`: el precio se completa en el segundo. */
const asentar = () => act(async () => { await new Promise((ok) => setTimeout(ok, 5)) })
const pintar = async (p: { lista?: Record<number, number>; modal?: boolean } = {}) => { await act(async () => raiz.render(<Harness {...p} />)); await asentar() }
const hacer = async (fn: () => void) => { await act(async () => fn()); await asentar() }

describe('cambio · el precio que trae el escaneo', () => {
  it('🔴 sin el producto en la lista, lo que devuelve y lo que se lleva toman el del escaneo', async () => {
    await pintar()
    await hacer(() => h.devolverPrenda(TOKYO, true, stock(42490)))
    await hacer(() => h.sumarNueva(PEONY, stock(47490)))
    expect(h.sinPrecioDevuelta).toBe(false)
    expect(h.sinPrecio).toBe(false)
    expect(h.diferencia).toBe(5000)
  })

  it('🔑 la lista manda cuando llega: una oferta ⛔ se cobra a precio de lista', async () => {
    await pintar()
    await hacer(() => h.devolverPrenda(TOKYO, true, stock(42490)))
    await hacer(() => h.sumarNueva(PEONY, stock(47490)))
    await pintar({ lista: { 1: 40000, 2: 45000 } })
    expect(h.devueltas[0].precio).toBe(40000)
    expect(h.nuevas[0].precio).toBe(45000)
  })

  it('🔴 sin precio en ningún lado queda vacío, y se completa cuando llega la lista', async () => {
    await pintar()
    await hacer(() => h.devolverPrenda(TOKYO, true, stock()))
    await hacer(() => h.sumarNueva(PEONY, stock()))
    expect(h.sinPrecio).toBe(true)
    await pintar({ lista: { 1: 40000, 2: 45000 } })
    expect(h.sinPrecio).toBe(false)
    expect(h.diferencia).toBe(5000)
  })

  it('🔑 lo que escribió la cajera ⛔ se pisa, tampoco si lo borró', async () => {
    await pintar()
    await hacer(() => h.devolverPrenda(TOKYO, true, stock(42490)))
    await hacer(() => h.sumarNueva(PEONY, stock(47490)))
    await hacer(() => { h.ponerPrecioDevuelta(h.devueltas[0].clave, 39000); h.cambiarNueva(0, { precio: '' }) })
    await pintar({ lista: { 1: 40000, 2: 45000 } })
    expect(h.devueltas[0].precio).toBe(39000)
    expect(h.nuevas[0].precio).toBe('')
  })
})

describe('cambio · la ventana del PIN', () => {
  it('🔴 cuando llega la lista de encargadas el cursor ⛔ se pierde', async () => {
    await pintar({ modal: true })
    const antes = document.activeElement
    expect(antes).not.toBe(document.body)
    await act(async () => { llegaLista({ encargadas: [{ usuario: 'ana', nombre: 'Ana' }] }) })
    expect(document.querySelector('select')!.textContent).toContain('Ana')
    expect(document.activeElement).toBe(document.querySelector('select'))
  })

  it('si la lista ⛔ llega, el cursor queda en el campo para escribir su usuario', async () => {
    await pintar({ modal: true })
    await act(async () => { llegaLista({ encargadas: [] }) })
    expect(document.activeElement).toBe(document.querySelector('input[placeholder="Su usuario del monitor"]'))
  })
})
