// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

/**
 * «Publicidad» en el POS (16-dic): el botón de cobrar quedaba fuera de la vista, porque el alto del pedido se calculaba con una cabecera
 * fija de 56 px y la franja de Publicidad ⛔ entraba en la cuenta. Las cuentas de la plata las cubre `caja-publicidad.test.ts`.
 * 🔑 Todo lo de acá vale SÓLO con Publicidad: la venta común queda como estaba.
 */
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
const disco = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (k: string) => disco.get(k) ?? null,
  setItem: (k: string, v: string) => void disco.set(k, v),
  removeItem: (k: string) => void disco.delete(k),
  clear: () => disco.clear(),
})
const sesion = { perfil: { name: 'Sofi', email: 'sofi@zattia.com', admin: false, acceso: { zattia: { caja: true } } } as Record<string, unknown>, marca: 'zattia', setMarca: vi.fn() }
const TURNO = { id: 't1', abierto_en: '2026-10-05T12:00:00.000Z', abierto_por: 'Sofi', abierto_por_usuario: 'sofi@zattia.com', fondo: 50000, cerrado_en: null, cerrado_por: null, contado: null, esperado: null, nota: null }

vi.mock('@/components/SesionProvider', () => ({ useSesion: () => sesion }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/components/fundas/useDatosMonitor', () => ({ useDatosMonitor: () => ({ datos: { allProductos: [] } }) }))
vi.mock('@/components/productos/useTnImages', () => ({ useTnPromo: () => null }))
vi.mock('@/store/useAgenda', () => {
  const st = { promos: [], cargar: async () => {} }
  return { useAgenda: Object.assign((sel: (s: unknown) => unknown) => sel(st), { getState: () => st }) }
})
vi.mock('@/components/layout/acciones', () => ({ HeaderAcciones: ({ children }: { children: React.ReactNode }) => children }))
vi.mock('@/lib/caja/cliente', async (orig) => ({
  ...(await orig<typeof import('@/lib/caja/cliente')>()),
  leerConfig: vi.fn(async () => ({ erp_lineas: ['zattia'], reglas: { redondeo: 100, cuentas: {} }, politica_cambio: null })),
  leerTurno: vi.fn(async () => ({ turno: TURNO, ultimos: [] })),
  leerPendientes: vi.fn(async () => ({ ventas: [] })),
  leerPedidosWeb: vi.fn(async () => ({ pedidos: [], porSku: {}, noLeidas: 0, leidoEn: new Date().toISOString() })),
  leerCanjesPos: vi.fn(async () => ({ canjes: [] })),
  reintentarPendientes: vi.fn(async () => ({ intentadas: 0, llegaron: 0 })),
}))

const { CajaPOS } = await import('@/components/caja/CajaPOS')

/** Lo que mide de verdad lo de arriba del pedido: jsdom ⛔ dibuja, así que se dice acá. */
let arriba = 97
const rectDeAntes = Element.prototype.getBoundingClientRect
let raiz: Root
beforeEach(() => {
  disco.clear()
  arriba = 97
  Element.prototype.getBoundingClientRect = function (this: Element) {
    const r = rectDeAntes.call(this)
    return this.classList.contains('pos-grid') ? ({ ...r, top: arriba } as DOMRect) : r
  }
  const el = document.createElement('div')
  document.body.appendChild(el)
  raiz = createRoot(el)
})
afterEach(() => {
  act(() => raiz.unmount())
  document.body.innerHTML = ''
  Element.prototype.getBoundingClientRect = rectDeAntes
})

const texto = () => document.body.textContent || ''
const boton = (t: string) => [...document.querySelectorAll('button')].find((b) => (b.textContent || '').trim().startsWith(t)) as HTMLButtonElement | undefined
const grilla = () => document.querySelector<HTMLElement>('.pos-grid')!
async function montar() {
  await act(async () => raiz.render(<CajaPOS />))
  await act(async () => {})
}
async function escribir(input: HTMLInputElement, v: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, v)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
const persona = () => document.querySelector<HTMLInputElement>('input[placeholder="Nombre, DNI o @instagram"]')!
const aFavor = () => document.querySelector<HTMLInputElement>('input[placeholder="$ 0"]')!

describe('POS · Publicidad: el botón de cobrar a la vista', () => {
  it('🔑 el alto del pedido descuenta lo que mide de verdad lo de arriba, y al salir vuelve a lo de siempre', async () => {
    await montar()
    const css = [...document.querySelectorAll('style')].map((s) => s.textContent).join('')
    expect(css).toMatch(/\.pos-der \{[^}]*max-height: calc\(100vh - var\(--pos-arriba, 56px\)/)
    expect(grilla().style.getPropertyValue('--pos-arriba')).toBe('')
    await act(async () => boton('Publicidad')!.click())
    expect(grilla().style.getPropertyValue('--pos-arriba')).toBe('97px')
    arriba = 137 // la ventana se angosta y la cabecera pasa a dos renglones
    await act(async () => void window.dispatchEvent(new Event('resize')))
    expect(grilla().style.getPropertyValue('--pos-arriba')).toBe('137px')
    await act(async () => boton('Salir de publicidad')!.click())
    expect(grilla().style.getPropertyValue('--pos-arriba')).toBe('')
  })

  it('🔴 con la Caja recargada y Publicidad ya puesta, también vuelve a medir', async () => {
    disco.set('caja:borrador:zattia', JSON.stringify({ id: 'x1', renglones: [], email: '', publicidad: { persona: 'Modelo', aFavor: '75000' } }))
    await montar()
    expect(grilla().style.getPropertyValue('--pos-arriba')).toBe('97px')
    arriba = 137
    await act(async () => void window.dispatchEvent(new Event('resize')))
    expect(grilla().style.getPropertyValue('--pos-arriba')).toBe('137px')
  })

  it('dice qué falta: la persona, el monto o los dos', async () => {
    await montar()
    await act(async () => boton('Publicidad')!.click())
    expect(texto()).toContain('Falta la persona y cuánto tiene a favor.')
    await escribir(aFavor(), '75000')
    expect(texto()).toContain('Falta la persona.')
    await escribir(aFavor(), '')
    await escribir(persona(), 'Modelo')
    expect(texto()).toContain('Falta cuánto tiene a favor.')
    await escribir(aFavor(), '75000')
    expect(texto()).not.toMatch(/Falta (la persona|cuánto)/)
  })

  it('cuando lo a favor cubre todo, dice que la diferencia se cobra; si ya hay diferencia o es una venta común, lo de siempre', async () => {
    const remera = { variante: { product_id: 7, size_id: 3, product_name: 'Remera', size_name: 'M', sku: 'REM-M', barcode: null }, stock: { local: 3, deposito: 0, fuente: 'vivo' }, cantidad: 1, precio: 20000, precioLista: 20000, fueraDeTn: false, foto: null, rebaja: null }
    disco.set('caja:borrador:zattia', JSON.stringify({ id: 'x2', renglones: [remera], email: '', publicidad: { persona: 'Modelo', aFavor: '75000' } }))
    await montar()
    expect(boton('Registrar publicidad')).toBeTruthy()
    expect(texto()).toContain('Si se lleva más, se cobra la diferencia.')
    expect(texto()).not.toContain('El descuento de la forma de pago se ve al cobrar.')
    await escribir(aFavor(), '5000')
    expect(boton('Continuar al cobro')).toBeTruthy()
    expect(texto()).not.toContain('Si se lleva más')
    expect(texto()).toContain('El descuento de la forma de pago se ve al cobrar.')
    await act(async () => boton('Salir de publicidad')!.click())
    expect(texto()).not.toContain('Si se lleva más')
  })
})
