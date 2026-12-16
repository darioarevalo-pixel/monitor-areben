// @vitest-environment jsdom
// «Cobrar» de la ficha de un pedido sin pagar abre la ventana de cobro ahí mismo (Bruno, 14-dic-2026; antes iba a /cobranzas).
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { armarFila } from '@/lib/erp/ventas-lista.core.js'
import type { FilaVentaLista } from '@/lib/erp/cliente'

const PEDIDO = armarFila({ kind: 'pedido', tienda: 'bdi', tnId: '777', tnNumero: 4818, creadaEn: '2026-12-10T10:00:00Z', total: 15490, link: 'https://x/orders/777', unidades: 1 }) as FilaVentaLista
let puedeCobrar = true
let filas: FilaVentaLista[] = [PEDIDO]
const cobrarPedidoTn = vi.fn(async (..._a: unknown[]) => { filas = []; return { ok: true, ventaId: 'v1', numero: 90, total: 15490, yaExistia: false } })
vi.mock('@/lib/erp/cliente', async (orig) => ({
  ...(await orig<object>()),
  leerListaDeVentas: async () => ({ filas, desde: '2026-12-01', hasta: '2026-12-15', puede: { editar: true, notas: true, cobrar: true } }),
  ultimaListaDeVentas: () => null,
  leerVentasAnteriores: async () => ({ filas: [], hayMas: false }),
  buscarEnVentas: async () => ({ ids: [], filas: [], cortado: false }),
  leerCobrosDeVenta: async () => ({ pedido: { numero: 4818, subtotal: 15490, descuento: 0, envio: 0, total: 15490, retira: false }, cuentas: [{ id: 'k', nombre: 'Efectivo', medio: 'efectivo' }] }),
  cobrarPedidoTn: (...a: unknown[]) => cobrarPedidoTn(...a),
}))
vi.mock('@/lib/erp/usePuedeErp', () => ({ usePuedeErp: () => (a: string) => a !== 'cobrar' || puedeCobrar, olvidarPermisosErp: () => {} }))
vi.mock('@/lib/api-fetch', () => ({ apiFetch: async () => new Response(JSON.stringify({ ok: true })) }))
vi.mock('@/components/SesionProvider', () => ({ useSesion: () => ({ marca: 'bdi', perfil: { name: 'bruno', admin: true } }) }))
const guardado = new Map<string, string>()
vi.stubGlobal('localStorage', { getItem: (k: string) => guardado.get(k) ?? null, setItem: (k: string, v: string) => { guardado.set(k, v) }, removeItem: (k: string) => { guardado.delete(k) }, clear: () => guardado.clear() })

let root: Root | null = null
let host: HTMLDivElement
beforeAll(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true })
afterEach(() => { act(() => root?.unmount()); root = null; host?.remove(); document.body.innerHTML = ''; puedeCobrar = true; filas = [PEDIDO]; vi.clearAllMocks() })

const clic = async (el: Element) => { await act(async () => { (el as HTMLElement).click() }); await act(async () => {}); await act(async () => {}) }
const botones = (t: RegExp) => [...document.querySelectorAll('button')].filter((b) => t.test(b.textContent?.trim() ?? ''))
async function abrirFicha() {
  const { VentasErp } = await import('@/components/erp/ventas/VentasErp')
  const { ConfirmProvider } = await import('@/components/ui')
  host = document.createElement('div'); document.body.appendChild(host)
  await act(async () => { root = createRoot(host); root.render(<ConfirmProvider><VentasErp irACaja={() => {}} /></ConfirmProvider>) })
  await act(async () => {})
  await clic([...host.querySelectorAll('[role="row"]')].find((r) => r.textContent?.includes('4818'))!)
}

describe('ficha de un pedido sin pagar › Cobrar', () => {
  it('🔑 abre la ventana de cobro ahí mismo (⛔ otra pestaña) y, al cobrar, la ficha del pedido se cierra', async () => {
    const abrir = vi.spyOn(window, 'open').mockImplementation(() => null)
    await abrirFicha()
    await clic(botones(/^Cobrar$/)[0])
    expect(abrir).not.toHaveBeenCalled()
    expect(document.body.textContent).toContain('Cobros · Pedido #4818')
    const cuenta = [...document.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.value === 'k'))!
    await act(async () => { cuenta.value = 'k'; cuenta.dispatchEvent(new Event('change', { bubbles: true })) })
    await clic(botones(/^Cobrar \$/)[0])
    expect(cobrarPedidoTn).toHaveBeenCalledWith('bdi', expect.objectContaining({ pedido: 'tn:bdi:777', cuenta: 'k' }))
    expect(document.body.textContent).toContain('Venta #90')
    expect(botones(/^Cobrar/)).toHaveLength(0)
  })

  it('sin permiso para cobrar, el botón ⛔ está', async () => {
    puedeCobrar = false
    await abrirFicha()
    expect(document.body.textContent).toContain('4818')
    expect(botones(/^Cobrar/)).toHaveLength(0)
  })
})
