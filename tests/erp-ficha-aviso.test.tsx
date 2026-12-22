// @vitest-environment jsdom
// El aviso de lo hecho desde la ficha sale ADENTRO de la ficha (reporte #a7ad2959 de Darío): en la lista quedaba tapado.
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
vi.mock('@/components/erp/ventas/CambiarProductoTN', async (orig) => ({
  ...(await orig<object>()),
  CambiarProductoTN: ({ onCambio }: { onCambio: (t: string) => void }) => <button type="button" onClick={() => onCambio('Pedido 4818 cambiada.')}>Guardar cambio</button>,
}))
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

describe('ficha de Ventas › el aviso de lo hecho', () => {
  it('🔑 sale adentro de la ficha, una sola vez; se cierra, y ⛔ queda para la próxima que se abra', async () => {
    await abrirFicha()
    await clic(botones(/^Cambiar producto$/)[0])
    await clic(botones(/^Guardar cambio$/)[0])
    const aviso = document.querySelector('.ficha-venta .aviso.hecho')
    expect(aviso?.textContent).toContain('Pedido 4818 cambiada.')
    expect(document.body.textContent!.split('Pedido 4818 cambiada.')).toHaveLength(2)
    await clic(document.querySelector('button[aria-label="Cerrar el aviso"]')!)
    expect(document.body.textContent).not.toContain('Pedido 4818 cambiada.')
  })
  it('al volver a abrir la ficha, el aviso anterior ⛔ está', async () => {
    await abrirFicha()
    await clic(botones(/^Cambiar producto$/)[0])
    await clic(botones(/^Guardar cambio$/)[0])
    await clic([...host.querySelectorAll('[role="row"]')].find((r) => r.textContent?.includes('4818'))!)
    expect(document.querySelector('.aviso.hecho')).toBeNull()
  })
})
