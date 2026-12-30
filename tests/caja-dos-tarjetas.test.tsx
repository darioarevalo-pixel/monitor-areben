// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

/**
 * Las DOS tarjetas de crédito (Darío, 29-dic): Visa / Mastercard lleva la promo del día; Cabal, Amex y Naranja X, ⛔.
 * Oráculo a mano (Zattia): $10.000 de lista ⇒ $9.000 a la 25172 con promo, $10.000 a la 25188 sin ella.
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
let promos: unknown[] = []
let turno: typeof TURNO | null = TURNO

vi.mock('@/components/SesionProvider', () => ({ useSesion: () => sesion }))
const push = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }))
vi.mock('@/components/fundas/useDatosMonitor', () => ({ useDatosMonitor: () => ({ datos: null }) }))
vi.mock('@/components/productos/useTnImages', () => ({ useTnPromo: () => null }))
vi.mock('@/store/useAgenda', () => {
  const st = { get promos() { return promos }, cargar: async () => {} }
  return { useAgenda: Object.assign((sel: (s: unknown) => unknown) => sel(st), { getState: () => st }) }
})
vi.mock('@/components/layout/acciones', () => ({ HeaderAcciones: ({ children }: { children: React.ReactNode }) => children }))
// Las encargadas de la marca (los botoncitos con la inicial de la ventana nueva, Bruno 10-dic).
vi.mock('@/lib/erp/cliente', async (orig) => ({ ...(await orig<object>()), leerEncargadas: vi.fn(async () => ({ encargadas: [{ usuario: 'josefina', nombre: 'Josefina' }, { usuario: 'cami', nombre: 'Cami' }] })) }))
vi.mock('@/lib/caja/cliente', async (orig) => ({
  ...(await orig<typeof import('@/lib/caja/cliente')>()),
  leerConfig: vi.fn(async () => ({ reglas: { redondeo: 100, cuentas: {} }, politica_cambio: null })),
  leerTurno: vi.fn(async () => ({ turno, ultimos: [] })),
  leerPendientes: vi.fn(async () => ({ ventas: [] })),
  leerPedidosWeb: vi.fn(async () => ({ pedidos: [], porSku: {}, noLeidas: 0, leidoEn: new Date().toISOString() })),
  reintentarPendientes: vi.fn(async () => ({ intentadas: 0, llegaron: 0 })),
  cerrarTurno: vi.fn(async () => ({ turno: { ...TURNO, cerrado_en: '2026-10-05T20:00:00.000Z' } })),
  cruzarVenta: vi.fn(async () => ({ venta: null, cruce: { estado: 'esperando' }, recientes: [{ id: '998812', monto: 12300, cuando: new Date().toISOString(), origen: 'banco', coincide: false }], cuentaMp: 'Areben Comercial' })),
  confirmarVarios: vi.fn(),
  confirmarOtraCuenta: vi.fn(),
  confirmarComprobante: vi.fn(),
  cancelarVenta: vi.fn(),
  elegirVariante: vi.fn(),
  leerVentasTurno: vi.fn(),
  confirmarVenta: vi.fn(async () => {
    throw Object.assign(new Error('Recargá la Caja: cambió una forma de pago (las transferencias van a otra cuenta).'), { status: 400, datos: {} })
  }),
}))

const imprimirTicket = vi.fn(async () => {})
const imprimirSegun = vi.fn(async () => {})
vi.mock('@/lib/caja/ticket', async (orig) => ({ ...(await orig<object>()), imprimirTicket, imprimirSegun }))

const { CajaPOS } = await import('@/components/caja/CajaPOS')

let raiz: Root
beforeEach(() => {
  disco.clear()
  turno = TURNO
  sesion.perfil = { ...sesion.perfil, name: 'Sofi', email: 'sofi@zattia.com', admin: false }
  const caja = document.createElement('div')
  document.body.appendChild(caja)
  raiz = createRoot(caja)
})
afterEach(() => {
  act(() => raiz.unmount())
  document.body.innerHTML = ''
})

async function montar(el: React.ReactElement) {
  await act(async () => raiz.render(el))
  await act(async () => {})
  return document.body.textContent || ''
}

const PRENDA = { variante: { product_id: 1, size_id: 1, product_name: 'PRENDA 1', size_name: 'M', sku: null, barcode: null }, stock: { local: 3, deposito: 0, fuente: 'vivo' }, cantidad: 1, precio: 10000, fueraDeTn: false, foto: null, rebaja: null }
const boton = (texto: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === texto) as HTMLButtonElement

const PROMO = { id: 'p', banco: 'Payway', medio: 'credito', beneficio: { tipo: 'descuento', pct: 10 }, regla: { tipo: 'rango', desde: '2020-01-01', hasta: '2099-12-31' }, desde: '2020-01-01', hasta: null, canales: ['mostrador'], marcas: ['bdi', 'zattia'], activa: true }
const escribir = (el: HTMLInputElement | HTMLSelectElement, v: string) => {
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, v)
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
}
const creditos = () => [...document.querySelectorAll('.caja-fila-credito > button')] as HTMLButtonElement[]
const abrirCobro = async (precio = 10000, extra: object = {}) => {
  const { leerConfig, confirmarVenta } = await import('@/lib/caja/cliente')
  const { REGLAS_INICIALES } = await import('@/lib/caja/core.core.js')
  vi.mocked(leerConfig).mockResolvedValue({ reglas: { ...REGLAS_INICIALES, transferenciaA: REGLAS_INICIALES.medios.transferencia.opciones[0], ...extra }, politica_cambio: null } as never)
  vi.mocked(confirmarVenta).mockClear()
  disco.set('caja:borrador:zattia', JSON.stringify({ id: 'b-dos', renglones: [{ ...PRENDA, precio, precioLista: precio }], email: '' }))
  await montar(<CajaPOS />)
  await act(async () => boton('Continuar al cobro Alt+C').click())
}
const finalizar = async () => {
  const { confirmarVenta } = await import('@/lib/caja/cliente')
  const fin = [...document.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Finalizar venta')) as HTMLButtonElement
  expect(fin.disabled).toBe(false)
  await act(async () => fin.click())
  await act(async () => {})
  return (vi.mocked(confirmarVenta).mock.calls[0][0] as unknown as { pagos: { cuenta: number; base?: number }[] }).pagos
}

describe('POS · las dos tarjetas de crédito', () => {
  it('🔑 con promo: Visa / Mastercard baja el 10 % y la otra va a lista, a la cuenta normal', async () => {
    promos = [PROMO]
    await abrirCobro()
    const [visa, otra] = creditos()
    expect(visa.textContent).toContain('10% de descuento')
    expect(visa.textContent).toContain('$9.000')
    expect(otra.textContent).toContain('Sin descuento')
    expect(otra.textContent).toContain('$10.000')
    await act(async () => otra.click())
    expect(await finalizar()).toEqual([{ cuenta: 25188 }])
  })

  it('con promo, Visa / Mastercard sigue yendo a la cuenta de la promo', async () => {
    promos = [PROMO]
    await abrirCobro()
    await act(async () => creditos()[0].click())
    expect(await finalizar()).toEqual([{ cuenta: 25172 }])
  })

  it('sin promo están las dos igual, al mismo precio', async () => {
    promos = []
    await abrirCobro()
    expect(creditos().map((b) => b.textContent!.includes('$10.000'))).toEqual([true, true])
    expect(creditos().some((b) => b.textContent!.includes('escuento'))).toBe(false)
  })

  it('las 6 cuotas se preguntan sólo con Visa / Mastercard', async () => {
    promos = []
    await abrirCobro(300000)
    await act(async () => creditos()[1].click())
    expect(document.body.textContent).not.toContain('¿En 6 cuotas?')
    await act(async () => creditos()[0].click())
    expect(document.body.textContent).toContain('¿En 6 cuotas?')
  })

  it('🔑 «Varios pagos» con las dos: el 10 % va sólo en la parte de Visa / Mastercard', async () => {
    promos = [PROMO]
    await abrirCobro()
    await act(async () => boton('Varios pagos').click())
    const sel = () => [...document.querySelectorAll('select')].filter((s) => /Forma de pago \d/.test(s.getAttribute('aria-label') ?? '')) as HTMLSelectElement[]
    await act(async () => escribir(sel()[0], 'credito'))
    await act(async () => escribir(document.querySelector('input[aria-label="Lo que paga con el pago 1"]') as HTMLInputElement, '4500'))
    await act(async () => escribir(sel()[1], 'credito_otra'))
    expect(document.body.textContent).toContain('Finalizar venta $9.500')
    expect(await finalizar()).toEqual([{ cuenta: 25172, base: 5000 }, { cuenta: 25188 }])
  })

  it('🔑 con oferta aparte, el resto pagado con la otra tarjeta ⛔ lleva el 10 %', async () => {
    promos = [PROMO]
    const { REGLAS_INICIALES } = await import('@/lib/caja/core.core.js')
    const { pagosDeVarios } = await import('@/lib/caja/core.core.js')
    const { respuestasDe } = await import('@/lib/caja/formas')
    const q = { promoCreditoHoy: true, seisCuotas: false }
    const reglas = { ...REGLAS_INICIALES, transferenciaA: 14701, feriaProductos: [{ id: 1, nombre: 'P' }] }
    const filas = [{ product_id: 1, size_id: 1, cantidad: 1, precio: 5000, importe: 5000 }, { product_id: 2, size_id: 1, cantidad: 1, precio: 10000, importe: 10000 }]
    const con = (f: 'credito' | 'credito_otra') => pagosDeVarios({ oferta: [{ medio: 'efectivo' }], resto: [{ medio: 'credito', respuestas: respuestasDe(f, q) }], filas, reglas, total: 15000, ...respuestasDe('credito', q) } as never)[1].cuenta
    expect(con('credito')).toBe(25172)
    expect(con('credito_otra')).toBe(25188)
  })

  it('«Tarjetas y cuotas» se abre y dice cuál va en cada una', async () => {
    promos = [PROMO]
    await abrirCobro()
    expect(document.querySelector('.caja-tarjetas-info')).toBeNull()
    await act(async () => ([...document.querySelectorAll('button')].find((b) => b.textContent?.includes('Tarjetas y cuotas')) as HTMLButtonElement).click())
    expect([...document.querySelectorAll('.caja-tarjetas-info tr')].map((r) => r.textContent)).toEqual([
      expect.stringContaining('Todas, menos Naranja X3 cuotas10% de descuento'), expect.stringContaining('Todas3 cuotasSin descuento'), expect.stringContaining('Todas1 pagoSin descuento'),
    ])
  })
})
