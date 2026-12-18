// @vitest-environment jsdom
// Reposición espera los pedidos web antes de dibujar la lista (Bruno, 14-dic-2026: «los pedidos aparecen tarde»).
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})
type Leidos = { prendas: { sku: string; nombre: string; cantidad: number }[]; noLeidas: number }
const ctl: { stock: (() => void) | null; pedidos: { ok: (d: Leidos) => void; mal: (e: Error) => void } | null } = { stock: null, pedidos: null }
const leerPedidos = vi.fn(() => new Promise<Leidos>((ok, mal) => { ctl.pedidos = { ok, mal } }))
const FILA = (store: string, n: number) => ({ product_id: 1, product_name: 'TOP FUSION', size_id: 1, size_name: 'S', sku: 'RTO-0001-S', barcode: '779001', available_quantity: n, store_name: store })

vi.mock('@/components/SesionProvider', () => ({ useSesion: () => ({ marca: 'zattia', perfil: { name: 'bruno', admin: true }, setMarca: () => {} }) }))
vi.mock('@/lib/api-fetch', () => ({ apiFetch: async () => new Response(JSON.stringify({ ok: true, armados: [], vivos: {} })) }))
vi.mock('@/lib/alertas/cliente', () => ({ leerNoEncontrados: async () => ({}) }))
vi.mock('@/components/productos/useTnImages', () => ({ useTnPromo: () => null }))
vi.mock('@/components/productos/BotonRecargar', () => ({ useRecargarDatos: () => ({ recargar: async () => {}, cargando: false }) }))
vi.mock('@/lib/reposicion/cfg', async (orig) => ({ ...(await orig<object>()), leerRepoConfig: async () => (await import('@/lib/reposicion/tipos')).repoCfgDefault() }))
vi.mock('@/lib/reposicion/cliente', async (orig) => ({
  ...(await orig<object>()),
  leerReposicionErp: () => new Promise((ok) => { ctl.stock = () => ok({ inventario: [FILA('Local', 0), FILA('Deposito', 5)], ventas: {}, leidoEn: new Date() }) }),
}))
vi.mock('@/lib/reposicion/armado', async (orig) => ({ ...(await orig<object>()), leerPedidosSinArmar: leerPedidos, leerHoy: async () => ({ llevar: null, devolver: null }) }))

const { ReposicionZattia } = await import('@/components/reposicion/ReposicionZattia')
const { ToastProvider } = await import('@/components/ui/Toast')
const { ConfirmProvider } = await import('@/components/ui')

const texto = () => document.body.textContent ?? ''
const vuelta = () => act(async () => { await new Promise((r) => setTimeout(r, 5)) })
const LISTA = /\d+ productos? ·/

describe('Reposición espera los pedidos web', () => {
  beforeEach(async () => {
    document.body.innerHTML = ''
    ctl.stock = null
    ctl.pedidos = null
    leerPedidos.mockClear()
    const host = document.createElement('div')
    document.body.appendChild(host)
    await act(async () => createRoot(host).render(<ToastProvider><ConfirmProvider><ReposicionZattia allProductos={[]} /></ConfirmProvider></ToastProvider>))
    await vuelta()
  })

  it('🔑 los pide a la par del stock, y con el stock solo ⛔ dibuja la lista', async () => {
    expect(ctl.stock).not.toBeNull()
    expect(leerPedidos).toHaveBeenCalledTimes(1) // el stock todavía no llegó
    await act(async () => ctl.stock!())
    await vuelta()
    expect(texto()).not.toMatch(LISTA)
    await act(async () => ctl.pedidos!.ok({ prendas: [], noLeidas: 0 }))
    await vuelta()
    expect(texto()).toMatch(LISTA)
    expect(leerPedidos).toHaveBeenCalledTimes(1)
  })

  it('si no se pueden leer, muestra la lista igual, con el aviso', async () => {
    await act(async () => ctl.stock!())
    await act(async () => ctl.pedidos!.mal(new Error('Tienda Nube no contesta')))
    await vuelta()
    expect(texto()).toContain('No se pudieron leer los pedidos web')
    expect(texto()).toMatch(LISTA)
  })
})
