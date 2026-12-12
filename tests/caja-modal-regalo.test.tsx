// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

/**
 * El aviso «Se ganó un regalo» de la Caja (Bruno, 8-dic: la tote bag). El stock es el del LOCAL ahora (`stockEnVivo`):
 * con stock dice «Quedan N»; sin stock, apagada; «Agregar al ticket» recién con una elegida, y manda ESA variante.
 */
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const STOCK: Record<number, number> = { 770: 7, 772: 0 }
/** `comoElServidor`: lo que contesta de verdad `action=stock-producto` (api/_caja.js): `{ size_id, size_name, local }`, ⛔ product_id. */
let comoElServidor = false
vi.mock('@/lib/caja/cliente', () => ({
  stockEnVivo: async (id: number) => ({
    variantes: [comoElServidor ? { size_id: id + 1, size_name: 'ROSA', local: STOCK[id] } : { product_id: id, size_id: id + 1, product_name: `TOTE BAG ${id}`, size_name: 'Único', sku: null, barcode: null, local: STOCK[id] }],
  }),
}))
const { ModalRegalo } = await import('@/components/caja/ModalRegalo')

let raiz: Root
let caja: HTMLDivElement
beforeEach(() => {
  caja = document.createElement('div')
  document.body.appendChild(caja)
  raiz = createRoot(caja)
})
afterEach(() => {
  act(() => raiz.unmount())
  caja.remove()
  comoElServidor = false
})

const REGALO = { id: 'tote', nombre: 'Tote de regalo', minimo: 139990, productos: [{ id: 770, nombre: 'STARLIGHT' }, { id: 772, nombre: 'CONTROL' }] }
const boton = (t: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.includes(t)) as HTMLButtonElement

describe('ModalRegalo', () => {
  it('muestra el stock del local, apaga la sin stock y agrega la elegida', async () => {
    const onAgregar = vi.fn(async () => null)
    const onNoQuiere = vi.fn()
    await act(async () => {
      raiz.render(<ModalRegalo regalo={REGALO} fotoDe={() => null} onAgregar={onAgregar} onNoQuiere={onNoQuiere} onCerrar={() => {}} />)
    })
    expect(document.body.textContent).toContain('Tote de regalo')
    expect(document.body.textContent).toContain('La compra pasó los $139.990. ¿Cuál le gusta?')
    expect(boton('TOTE BAG 770').textContent).toContain('Quedan 7')
    expect(boton('TOTE BAG 772').textContent).toContain('Sin stock en el local')
    expect(boton('TOTE BAG 772').disabled).toBe(true)
    expect(boton('Agregar al ticket').disabled).toBe(true)
    await act(async () => boton('TOTE BAG 770').click())
    expect(boton('Agregar al ticket').disabled).toBe(false)
    await act(async () => boton('Agregar al ticket').click())
    expect(onAgregar).toHaveBeenCalledWith(expect.objectContaining({ product_id: 770, size_id: 771 }))
    await act(async () => boton('No quiere').click())
    expect(onNoQuiere).toHaveBeenCalled()
  })

  it('🔴 11-dic: con la respuesta REAL del servidor (sin product_id) manda el producto de la promo — antes: «Falta el código.»', async () => {
    comoElServidor = true
    const onAgregar = vi.fn(async () => null)
    await act(async () => {
      raiz.render(<ModalRegalo regalo={REGALO} fotoDe={() => null} onAgregar={onAgregar} onNoQuiere={() => {}} onCerrar={() => {}} />)
    })
    expect(boton('STARLIGHT').textContent).toContain('Quedan 7')
    await act(async () => boton('STARLIGHT').click())
    await act(async () => boton('Agregar al ticket').click())
    expect(onAgregar).toHaveBeenCalledWith(expect.objectContaining({ product_id: 770, size_id: 771, product_name: 'STARLIGHT' }))
  })
})
