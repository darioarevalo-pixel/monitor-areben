// @vitest-environment jsdom
// La ventana «Recibir» manejada como en el mostrador: el lector escribe el código y manda Enter (Bruno 23-dic, maqueta v6).
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

const m = vi.hoisted(() => ({ leer: vi.fn(), recibir: vi.fn(), productos: vi.fn(), accion: vi.fn(), lista: vi.fn(), perfil: { name: 'Sofi', admin: false, funcion: ['local'] } as { name: string; admin: boolean; funcion: string[] }, permisos: {} as Record<string, boolean> }))
vi.mock('@/lib/erp/cliente', () => ({
  leerRecibir: (...a: unknown[]) => m.leer(...a), recibirEscaneado: (...a: unknown[]) => m.recibir(...a), leerProductosDelPedido: (...a: unknown[]) => m.productos(...a), accionPosventa: (...a: unknown[]) => m.accion(...a),
  leerPosventa: () => m.lista(), leerPosventaCerradas: async () => ({ cerradas: [] }), leerCodigoCorreo: async () => ({ lectura: null }), leerVentaDeLista: async () => ({ filas: [], puede: {} }), leerFichaDeVenta: async () => ({}), leerExtraDeVenta: async () => ({}),
}))
vi.mock('@/components/SesionProvider', () => ({ useSesion: () => ({ marca: 'zattia', perfil: m.perfil }) }))
vi.mock('@/lib/erp/usePuedeErp', () => ({ usePuedeErp: () => (p: string) => m.permisos[p] !== false, usePuedeErpListo: () => true }))
vi.mock('@/components/erp/ventas/FichaVenta', () => ({ FichaVenta: () => null }))
vi.mock('@/components/reclamos/Reclamos', () => ({ ReclamoEnPanel: () => null }))
vi.mock('@/components/erp/stock/ARecibir', () => ({ VentanaARecibir: () => null }))

const caso = { origen: 'incidencia', id: 'i1', venta_id: 'v1', titulo: 'Pedido #7632', motivo: null, conFalla: false, yaConFalla: false, pagado: null, donde: null,
  productos: [{ n: 1, nombre: 'CORPIÑO · M', quedan: 1, codigos: ['111'], online: true }, { n: 2, nombre: 'BOMBACHA · M', quedan: 1, codigos: ['222'], online: false }] }
let root: Root | null = null
const onHecho = vi.fn()
beforeAll(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true })
beforeEach(() => { m.perfil = { name: 'Sofi', admin: false, funcion: ['local'] }; m.permisos = { posventa: false }; m.leer.mockResolvedValue(caso); m.recibir.mockResolvedValue({ ok: true }) })
afterEach(() => { act(() => root?.unmount()); root = null; document.body.innerHTML = ''; vi.clearAllMocks() })
const pintar = async (el: React.ReactNode) => {
  const host = document.createElement('div'); document.body.appendChild(host)
  await act(async () => { root = createRoot(host); root.render(el) }); await act(async () => {})
}
const ventana = async (origen: 'incidencia' | 'devolucion' = 'incidencia') => {
  const { RecibirEscaneando } = await import('@/components/erp/posventa/RecibirEscaneando')
  await pintar(<RecibirEscaneando marca="zattia" origen={origen} id="i1" onCerrar={() => {}} onHecho={onHecho} />)
}
const todo = () => document.body.textContent ?? ''
const botones = (t: string) => [...document.querySelectorAll('button')].filter((b) => b.textContent?.trim() === t)
const clic = async (t: string, k = 0) => { expect(botones(t).length, `botón «${t}»`).toBeGreaterThan(k); await act(async () => { botones(t).at(k)!.click() }); await act(async () => {}) }
const poner = (i: HTMLInputElement, v: string) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(i, v); i.dispatchEvent(new Event('input', { bubbles: true })) }
const lector = async (c: string) => {
  const i = document.querySelector<HTMLInputElement>('input[aria-label="Código de barras"]')!
  await act(async () => { poner(i, c) })
  await act(async () => { i.form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) })
}

it('Local: ya dice Local y el lector tiene el cursor; escanea los dos, uno con falla, y recibe', async () => {
  await ventana()
  expect(todo()).toContain('Recibir · Pedido #7632'); expect(todo()).toContain('0 de 2 escaneados')
  expect(botones('Local')[0].getAttribute('aria-pressed')).toBe('true')
  expect(document.activeElement?.getAttribute('aria-label')).toBe('Código de barras')
  expect(botones('Recibir')[0].disabled).toBe(true)
  await lector('999'); expect(todo()).toContain('Ese producto no es de este pedido. No se suma.')
  await lector('111'); expect(todo()).not.toContain('No se suma'); expect(todo()).toContain('Exclusivo online → Depósito')
  await lector('111'); expect(todo()).toContain('Ese producto ya está escaneado.')
  await lector('222'); await clic('Con falla', 1)
  expect(todo()).toContain('Físico + 1 · Disponible'); expect(todo()).toContain('1 con falla · Ajuste de stock')
  await clic('Recibir')
  expect(m.recibir.mock.calls[0][1]).toMatchObject({ origen: 'incidencia', id: 'i1', donde: 'local', renglones: [{ n: 1, cantidad: 1, estado: 'vender' }, { n: 2, cantidad: 1, estado: 'falla' }] })
  expect(onHecho.mock.calls[0][0]).toBe('Pedido #7632: recibido en Local · 1 para vender · 1 con falla.')
})
it('si falta uno, pregunta: seguir escaneando ⛔ pierde lo escaneado; recibir deja el resto en A recibir', async () => {
  await ventana(); await lector('111'); await clic('Recibir')
  expect(todo()).toContain('¿Recibir con 1 sin escanear?'); expect(todo()).toContain('BOMBACHA · M → A recibir'); expect(m.recibir).not.toHaveBeenCalled()
  await clic('Seguir escaneando'); expect(todo()).toContain('1 de 2 escaneados')
  await clic('Recibir'); await clic('Recibir')
  expect(m.recibir.mock.calls[0][1].renglones).toEqual([{ n: 1, cantidad: 1, estado: 'vender' }])
  expect(onHecho.mock.calls[0][0]).toContain('1 sigue en A recibir.')
})
it('un error ⛔ pierde lo escaneado y el reintento va con la MISMA referencia', async () => {
  m.recibir.mockRejectedValueOnce(new Error('No se pudo guardar.'))
  await ventana(); await lector('111'); await lector('222'); await clic('Recibir')
  expect(todo()).toContain('No se pudo guardar.'); expect(todo()).toContain('2 de 2 escaneados'); expect(onHecho).not.toHaveBeenCalled()
  await clic('Recibir')
  expect(m.recibir.mock.calls[1][1].ref).toBe(m.recibir.mock.calls[0][1].ref)
})
it('Administración elige a dónde llegó; la devolución usada pide qué se hace y qué tiene', async () => {
  m.perfil = { name: 'Adm', admin: false, funcion: ['administracion'] }
  m.leer.mockResolvedValue({ ...caso, origen: 'devolucion', pagado: 50000 })
  await ventana('devolucion'); await lector('111'); await lector('222'); await clic('Usado o dañado')
  expect(todo()).toContain('Qué se hace'); expect(botones('Recibir')[0].disabled).toBe(true)
  await clic('Devolver todo'); await clic('Depósito')
  await act(async () => { poner(document.querySelector<HTMLInputElement>('input[aria-label="Qué tiene"]')!, 'manchada') })
  await clic('Recibir')
  expect(m.recibir.mock.calls[0][1]).toMatchObject({ donde: 'deposito', decision: 'todo', nota: 'manchada' })
})

const inc = { id: 'i1', marca: 'zattia', tipo: 'retorno', envio: 'recibir', estado: 'abierta', pedido: '#7632', cliente: 'Ana', proveedor: null, producto: 'CORPIÑO · M', motivo: null, nota: null, responsable: 'local', transporte: 'cadete', codigo: null,
  sin_codigo: false, correo: null, correo_leido_en: null, ultimo_movimiento_en: null, usuario: 'x', creado_en: '2026-12-20T12:00:00Z', andreani: null, lineas: [{ n: 1, linea_id: 'l1', nombre: 'CORPIÑO · M', cantidad: 1 }], recepciones: [] }
const panel = async (i: object, puedeCerrar: boolean, puedeCargar = puedeCerrar) => {
  m.lista.mockResolvedValue({ incidencias: [i] })
  const { default: PosventaErp } = await import('@/components/erp/posventa/PosventaErp')
  await pintar(<PosventaErp marca="zattia" linea="" puedeCargar={puedeCargar} puedeCerrar={puedeCerrar} />)
  await act(async () => { document.querySelector<HTMLElement>('[role=button]')!.click() }); await act(async () => {})
}
it('Local y Depósito cargan, corrigen el código y reciben; ⛔ cierran a mano (Bruno 30-dic)', async () => {
  await panel({ ...inc, transporte: 'correo', codigo: 'HC-582849934-AR' }, false, true)
  for (const b of ['Nueva incidencia', 'Editar', 'Recibir']) expect(botones(b), b).toHaveLength(1)
  for (const b of ['Cerrar incidencia', 'No volvió']) expect(botones(b), b).toHaveLength(0)
  await clic('Editar'); m.accion.mockResolvedValue({ ok: true, incidencia: inc })
  await clic('Guardar'); expect(m.accion.mock.calls[0][0]).toBe('posventa-codigo')
})
it('sin permiso de cargar: ve el caso y recibe; ⛔ carga, edita ni cierra', async () => {
  await panel(inc, false)
  for (const b of ['Nueva incidencia', 'Editar', 'Cerrar incidencia', 'No volvió']) expect(botones(b), b).toHaveLength(0)
  await clic('Recibir')
  expect(m.leer).toHaveBeenCalledWith('zattia', 'incidencia', 'i1'); expect(todo()).toContain('Recibir · Pedido #7632')
})
it('sin productos cargados el Local ⛔ recibe; Administración se los pone', async () => {
  await panel({ ...inc, lineas: [] }, false)
  expect(botones('Recibir')).toHaveLength(0)
  await act(async () => { root!.unmount() }); root = null; document.body.innerHTML = ''
  m.permisos = { desarmar: false }
  m.productos.mockResolvedValue({ venta: { id: 'v1', numero: 34000, marca: 'zattia', cliente: 'Ana' }, productos: [{ linea_id: 'l1', nombre: 'CORPIÑO · M', quedan: 1 }] })
  m.accion.mockResolvedValue({ ok: true, incidencia: inc })
  vi.useFakeTimers({ shouldAdvanceTime: true })
  await panel({ ...inc, lineas: [] }, true)
  await act(async () => { await vi.advanceTimersByTimeAsync(600) }); vi.useRealTimers()
  expect(todo()).toContain('Productos a recibir')
  await act(async () => { document.querySelector<HTMLInputElement>('input[type=checkbox]')!.click() })
  await clic('Guardar')
  expect(m.accion.mock.calls[0][0]).toBe('posventa-productos'); expect(m.accion.mock.calls[0][2]).toMatchObject({ id: 'i1', venta_id: 'v1', productos: [{ linea_id: 'l1' }] })
  expect(botones('Recibir')).toHaveLength(1)
})
it('lo de otra pantalla: «Recibir» directo y «Abrir la venta»', async () => {
  await panel({ ...inc, lineas: undefined, origen: 'devolucion', ref: 'Venta 34000', etapa: 'A recibir', abrir: { a: 'venta', id: 'v1', numero: 34000, cuando: null }, recibir: { origen: 'devolucion', id: 'd1' } }, false)
  expect(botones('Abrir la venta')).toHaveLength(1); await clic('Recibir')
  expect(m.leer).toHaveBeenCalledWith('zattia', 'devolucion', 'd1')
})
it('un reclamo: a quien ⛔ tiene Post-venta ⛔ se le ofrece abrirlo', async () => {
  await panel({ ...inc, lineas: undefined, origen: 'reclamo', ref: 'CB-0007', envio: 'revisar', transporte: null, abrir: { a: 'reclamos', id: 7 } }, false)
  expect(botones('Cerrar')).toHaveLength(1); expect(todo()).not.toContain('Abrir el reclamo')
})
