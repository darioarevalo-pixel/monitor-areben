// @vitest-environment jsdom
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import type { ReclamoRow } from '@/lib/reclamos/tipos'

/**
 * Posventa › el panel monta la pantalla de Reclamos con UN reclamo (Bruno 21-dic: «ver y resolver ahi … las opciones tienen que ser
 * casi identicas»). Lo que se fija: pide ése solo, muestra su fila con sus botones y el detalle abierto, y ⛔ lo de la sección (alta,
 * link para el cliente, KPI, pestañas). ⛔ Hay lógica copiada que probar: es `ReclamosInner`.
 */
const pedidos: Array<{ id?: number } | undefined> = []
const RESPUESTA: { filas: ReclamoRow[]; hayMas: boolean } = { filas: [], hayMas: false }
vi.mock('@/lib/reclamos/cliente', async (orig) => {
  const real = await orig<typeof import('@/lib/reclamos/cliente')>()
  return { ...real, leerReclamos: vi.fn(async (_m: string, o?: { id?: number }) => { pedidos.push(o); return RESPUESTA }) }
})
vi.mock('@/components/reclamos/QueSeLeDijo', () => ({ QueSeLeDijo: () => null }))
vi.mock('@/components/reclamos/Medidor', () => ({ Medidor: () => <div>MEDIDOR</div> }))

const { ReclamoEnPanel, Devoluciones } = await import('@/components/reclamos/Reclamos')
const { ToastProvider } = await import('@/components/ui/Toast')
const { SesionProvider } = await import('@/components/SesionProvider')

const fila = (id: number) => ({
  id, store: 'bdi', estado: 'en_revision', motivo: 'falla', cliente: `Clienta ${id}`, historial: [{ at: '2026-12-21T12:00:00Z', estado: 'en_revision', usuario: 'karenf', nota: null }],
  items: [{ sku: 'X', producto: 'P', cantidad: 1, precio: '1000.00' }],
  reintegro_estado: 'no_aplica', stock_estado: 'no_aplica', tn_stock_estado: 'no_aplica',
  cupon_estado: 'no_aplica', envio_nuevo_estado: 'no_aplica', reingreso_estado: 'no_aplica',
  reclamo_correo_estado: 'no_aplica', cobro_estado: 'no_aplica',
}) as unknown as ReclamoRow

const pintar = async (el: React.ReactElement): Promise<string> => {
  window.history.replaceState(null, '', '/erp')
  const div = document.createElement('div')
  document.body.appendChild(div)
  const root = createRoot(div)
  await act(async () => { root.render(<SesionProvider><ToastProvider>{el}</ToastProvider></SesionProvider>) })
  const txt = div.textContent || ''
  await act(async () => { root.unmount() })
  div.remove()
  return txt
}
beforeAll(() => { (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true })

describe('el reclamo dentro del panel de Posventa', () => {
  it('pide ESE reclamo y muestra su fila con el detalle abierto, sin lo de la sección', async () => {
    pedidos.length = 0
    RESPUESTA.filas = [fila(42)]
    const t = await pintar(<ReclamoEnPanel id={42} />)
    expect(pedidos).toContainEqual({ id: 42 })
    expect(t).toContain('CB-0042')
    expect(t).toContain('Lo decidido') // el detalle, abierto
    expect(t).toContain('karenf')
    for (const no of ['Nuevo reclamo', 'El cliente lo carga solo', 'Reclamos abiertos', 'Durmiendo', 'MEDIDOR']) expect(t).not.toContain(no)
  })

  it('si el servidor trae otro (o ninguno), ⛔ lo muestra: dice que no lo encontró', async () => {
    RESPUESTA.filas = [fila(7)]
    const t = await pintar(<ReclamoEnPanel id={42} />)
    expect(t).not.toContain('CB-0007')
    expect(t).toContain('No se encontró el reclamo CB-0042')
  })

  it('⛔ cambia la pantalla de Reclamos: lista entera, alta y KPI', async () => {
    pedidos.length = 0
    RESPUESTA.filas = [fila(1), fila(2)]
    const t = await pintar(<Devoluciones />)
    expect(pedidos.every((o) => o?.id == null)).toBe(true)
    for (const si of ['CB-0001', 'CB-0002', 'Nuevo reclamo', 'Reclamos abiertos']) expect(t).toContain(si)
  })
})
