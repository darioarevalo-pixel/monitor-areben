// @vitest-environment jsdom
// La etiqueta del pedido al escanear (Darío, 15-dic-2026: «se confunden de bolsas»): cada unidad con SU número.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})
const pdf = { buildEtiquetasPdf: vi.fn(), buildLibrePdf: vi.fn(), buildPedidoPdf: vi.fn(async (p: unknown) => ({ p })), imprimirPdf: vi.fn() }
vi.mock('@/lib/etiquetas/pdf', () => pdf)
vi.mock('@/lib/api-fetch', () => ({ apiFetch: async () => new Response(JSON.stringify({ ok: true })) }))
vi.mock('@/lib/sonido', () => ({ avisar: () => {}, prepararSonido: () => {} }))
vi.mock('@/components/etiquetas/useEtiquetasTn', () => ({ useEtiquetasTn: () => ({ tnProducts: [], tnIdx: {}, cargando: false, leidoEn: 0, refrescar: async () => {} }) }))
const { ArmadoLector } = await import('@/components/reposicion/ArmadoLector')
const { ToastProvider } = await import('@/components/ui/Toast')

const cira = { vid: '2_1', pid: '2', sid: '1', sku: 'TCI-U', barcode: '779002', name: 'TOP CIRA', size: 'U', cant: 3, exhibir: false, paraPedido: 2 }
const base = { id: 'ra1_nro', linea: 'zattia', sentido: 'llevar', fecha: '2026-12-16', persona: 'Lorena', estado: 'en_curso', escaneos: {}, faltantes: {}, transfer: null, error: null, creado_en: '2026-12-16T10:00:00Z', actualizado_en: '2026-12-16T10:00:00Z', cerrado_en: null }
let host: HTMLDivElement
async function montar(linea: object) {
  document.body.innerHTML = ''
  localStorage.clear()
  vi.clearAllMocks()
  host = document.createElement('div')
  document.body.appendChild(host)
  await act(async () => {
    createRoot(host).render(<ToastProvider><ArmadoLector armado={{ ...base, pedido: [linea] } as never} inv={[]} allProductos={[]} campaniaEtiqueta={null} escaneo="origen" orden="grupo" onOrden={() => {}} fotoDe={() => null} onSalir={() => {}} onTerminado={() => {}} /></ToastProvider>)
  })
}
const escanear = async () => {
  const input = host.querySelector<HTMLInputElement>('input[name="codigo-prenda"]')!
  await act(async () => {
    input.value = '779002'
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  })
}
const cartel = () => host.querySelector('[role="status"]')!.textContent

describe('preparación › etiqueta del pedido', () => {
  beforeEach(() => montar({ ...cira, nros: [7758, 7764] }))

  it('cada unidad imprime la de su pedido; la que va al local, ninguna', async () => {
    expect(host.querySelector('[data-renglon]')!.textContent).toContain('#7758 · #7764')
    await escanear()
    expect(cartel()).toContain('Pedido #7758: a la bolsa')
    await escanear()
    expect(cartel()).toContain('Pedido #7764: a la bolsa')
    await escanear()
    expect(cartel()).not.toContain('a la bolsa')
    expect(pdf.buildPedidoPdf.mock.calls.map((c) => c[0])).toEqual([{ numero: 7758, name: 'TOP CIRA', size: 'U' }, { numero: 7764, name: 'TOP CIRA', size: 'U' }])
    expect(pdf.imprimirPdf).toHaveBeenCalledTimes(2)
  })

  it('«Imprimir de nuevo» repite la misma', async () => {
    await escanear()
    await act(async () => [...host.querySelectorAll('button')].find((b) => b.textContent === 'Imprimir de nuevo')!.click())
    expect(pdf.buildPedidoPdf.mock.calls.map((c) => (c[0] as { numero: number }).numero)).toEqual([7758, 7758])
  })

  it('una preparación de antes, sin números, sigue como siempre', async () => {
    await montar(cira)
    await escanear()
    expect(cartel()).toContain('Pedido: a la bolsa')
    expect(pdf.buildPedidoPdf).not.toHaveBeenCalled()
  })
})
