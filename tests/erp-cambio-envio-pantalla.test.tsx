// @vitest-environment jsdom
// El cambio con envío en la ficha (Bruno 17-dic, maqueta v13): la pregunta, la ventana hasta guardar, la tarjeta y cancelar.
// 🔒 A quien ⛔ lo ve, «Cambiar producto» le sigue abriendo la Caja.
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { armarFila } from '@/lib/erp/ventas-lista.core.js'
import { plataDelCambio } from '@/motor/venta/cambio-envio.core.mjs'
import type { CambioEnvio, DatosCambioEnvio, ExtraDeVenta, FichaDeVenta, FilaVentaLista } from '@/lib/erp/cliente'

const fila = armarFila({ kind: 'venta', id: 'v1', numero: 34390, linea: 'bdi', tipo: 'venta', estado: 'confirmada', origen: 'tn', tnEstado: 'entregado', tnNumero: 22790, total: 10000, usuario: 'tienda-nube', ocurridaEn: '2026-12-03T13:40:00Z', pagos: [{ medio: 'mp', monto: 10000 }] }) as FilaVentaLista
const ficha = {
  venta: { id: 'v1', numero: 34390, marca: 'bdi', tipo: 'venta', estado: 'confirmada', origen: 'tn', canal: 'online', deposito: 'deposito_minorista', total: 10000, prueba: false, ocurridaEn: '2026-12-03T13:40:00Z', subtotal: 10000, usuario: 'tienda-nube', registradaEn: '', origenRef: 'bdi:9001', gnSaleId: null, ventaOriginalId: null },
  cliente: null, lineas: [], pagos: [], anulacion: null, facturas: [], facturada: false, conNotaDeCredito: false, acreditadaEntera: false, cambios: [], original: null, puedeAnular: null, devolucion: null,
} as unknown as FichaDeVenta
const base = { clienteGn: null, gnNumero: null, gnEstado: null, clienteId: null, vendedor: null, entrega: null, facturar: null, tn: null, facturas: [], cuentas: [], ediciones: [], notas: [], nota: null, motor: null } as unknown as ExtraDeVenta
const cambio: CambioEnvio = { id: 'c1', venta_id: 'v1', estado: 'en_curso', motivo: 'Variante', camino: 'novuelve', transporte: 'Andreani', envio: null, direccion: null, deposito: 'deposito_minorista', usuario: 'Bruno Arevalo', creado_en: '2026-12-17T12:00:00Z', cancelado_por: null, cancelado_en: null,
  sale: [{ product_id: '1', size_id: '13', sku: null, nombre: 'STAR CASE · 13', cantidad: 1, precio: 10000 }], entra: [{ product_id: '1', size_id: '15', sku: null, nombre: 'STAR CASE · 15', cantidad: 1, precio: 12000 }], diferencia: 2000 }
const datos: DatosCambioEnvio = { venta: { id: 'v1', numero: 34390, pedido: '22790' }, entregada: '2026-12-06T18:00:00Z', salio: null, vence: null, freno: null, pideDireccion: true,
  productos: [{ linea_id: 'l1', sku: 'F-13', precio: 10000, nombre: 'STAR CASE', valores: ['iPhone 13', 'Gris'], variant_id: 501 }],
  catalogo: [{ variant_id: 502, product_id: 50, nombre: 'STAR CASE', valores: ['iPhone 15', 'Gris'], sku: 'F-15', precio: 12000, erp: { product_id: 1, size_id: 15 }, disponible: 1 }, { variant_id: 503, product_id: 50, nombre: 'STAR CASE', valores: ['iPhone 16', 'Gris'], sku: 'F-16', precio: 12000, erp: { product_id: 1, size_id: 16 }, disponible: 0 }] }
const m = vi.hoisted(() => ({ extra: null as unknown, datos: null as unknown, crear: vi.fn(), cancelar: vi.fn(), accion: vi.fn(), pagos: vi.fn(async () => ({ pagos: [] as unknown[], posibles: [] as unknown[] })) }))
vi.mock('@/lib/erp/cliente', () => ({
  leerFichaDeVenta: async () => ficha, leerExtraDeVenta: async () => m.extra, leerCambioEnvio: async () => m.datos,
  crearCambioEnvio: (...a: unknown[]) => m.crear(...a), cancelarCambioEnvio: (...a: unknown[]) => m.cancelar(...a), leerPagosDeDiferencia: async () => ({ posibles: [] }),
  accionCambioEnvio: (...a: unknown[]) => m.accion(...a), leerPagosDeCambioEnvio: () => m.pagos(), leerEncargadas: async () => ({ encargadas: [{ usuario: 'jime', nombre: 'Jimena' }] }),
}))
vi.mock('@/components/SesionProvider', () => ({ useSesion: () => ({ marca: 'bdi', perfil: { name: 'Bruno Arevalo', admin: true } }) }))
vi.mock('@/components/productos/useTnImages', () => ({ useTnImages: () => null }))

let root: Root | null = null
const irACaja = vi.fn(), onCambio = vi.fn()
beforeAll(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true })
afterEach(() => { act(() => root?.unmount()); root = null; document.body.innerHTML = ''; vi.clearAllMocks() })
async function montar(conEnvio: boolean, extra: ExtraDeVenta = { ...base, cambiosEnvio: [] }, d = datos) {
  m.extra = extra; m.datos = d
  const { FichaVenta } = await import('@/components/erp/ventas/FichaVenta')
  const { ConfirmProvider } = await import('@/components/ui')
  const host = document.createElement('div'); document.body.appendChild(host)
  await act(async () => { root = createRoot(host); root.render(<ConfirmProvider><FichaVenta marca="bdi" fila={fila} puede={{ editar: false, notas: false, cobrar: false }} conEnvio={conEnvio} onCerrar={() => {}} onCambio={onCambio} abrirVentana={() => {}} irACaja={irACaja} version={0} /></ConfirmProvider>) })
  await act(async () => {})
}
const todo = () => document.body.textContent ?? ''
const botones = (t: string) => [...document.querySelectorAll('button')].filter((b) => b.textContent?.trim() === t || b.getAttribute('aria-label') === t)
const clic = async (t: string, ultimo = false) => { const b = botones(t); expect(b.length, `botón «${t}»`).toBeGreaterThan(0); await act(async () => { (ultimo ? b.at(-1)! : b[0]).click() }); await act(async () => {}) }
const escribir = async (etiqueta: string, v: string) => { const i = document.querySelector<HTMLInputElement>(`input[aria-label="${etiqueta}"]`)!; await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(i, v); i.dispatchEvent(new Event('input', { bubbles: true })) }) }

it('🔒 quien ⛔ lo ve: directo a la Caja, sin pregunta', async () => {
  await montar(false, base)
  await clic('Cambiar producto')
  expect(irACaja).toHaveBeenCalledWith('cambio', '34390')
  expect(todo()).not.toContain('Con envío')
})
it('«En el local» abre la Caja con la venta', async () => {
  await montar(true)
  await clic('Cambiar producto')
  expect(irACaja).not.toHaveBeenCalled()
  await clic('En el localAbre la Caja')
  expect(irACaja).toHaveBeenCalledWith('cambio', '34390')
})
it('«Con envío»: producto, motivo, transporte y dirección ⇒ recién ahí se confirma y guarda', async () => {
  m.crear.mockResolvedValue({ cambio })
  await montar(true)
  await clic('Cambiar producto'); await clic('Con envío')
  expect(todo()).toContain('Retirada 06/12')
  await clic('Cambiar STAR CASE')
  const chips = [...document.querySelectorAll<HTMLButtonElement>('.vchip')]
  expect(chips.map((c) => c.disabled)).toEqual([false, true]) // sin stock ⛔ se elige
  await act(async () => { chips[0].click() })
  expect(todo()).not.toContain('Falla')
  await clic('Variante'); await clic('Andreani')
  expect(document.querySelector<HTMLButtonElement>('button.b.p.ancho')!.disabled).toBe(true) // falta la dirección
  await escribir('Dirección', 'San Luis 1500, Rosario, 2000'); await escribir('Envío', '6500')
  expect(todo()).toContain('$ 8.500') // 2.000 de diferencia + 6.500 de envío
  await act(async () => { document.querySelector<HTMLButtonElement>('button.b.p.ancho')!.click() })
  expect(m.crear).not.toHaveBeenCalled()
  expect(todo()).toContain('Reservado · Depósito minorista1 u.')
  await clic('Cambiar producto', true)
  expect(m.crear.mock.calls[0][0]).toMatchObject({ marca: 'bdi', ventaId: 'v1', motivo: 'Variante', camino: 'novuelve', transporte: 'Andreani', envio: 6500, direccion: 'San Luis 1500, Rosario, 2000', cambios: [{ lineaId: 'l1', variantId: 502 }] })
  expect(onCambio).toHaveBeenCalledWith('Venta #34390 cambiada.')
})
it('pasado el plazo lo dice y ⛔ deja elegir', async () => {
  await montar(true, undefined, { ...datos, freno: 'Pasaron más de 30 días.' })
  await clic('Cambiar producto'); await clic('Con envío')
  expect(todo()).toContain('Pasaron más de 30 días.')
  expect(botones('Cambiar STAR CASE')).toHaveLength(0)
})
it('en curso: la tarjeta con lo que falta, sin otro «Cambiar producto», y se cancela preguntando', async () => {
  m.cancelar.mockResolvedValue({ cambio })
  await montar(true, { ...base, cambiosEnvio: [cambio] })
  expect(todo()).toContain('Cambio · No vuelve'); expect(todo()).toContain('Envío pendiente'); expect(todo()).toContain('Reservado · Depósito minorista')
  expect(botones('Cambiar producto')).toHaveLength(0)
  await clic('Cancelar cambio')
  expect(m.cancelar).not.toHaveBeenCalled()
  await clic('Cancelar cambio', true)
  expect(m.cancelar).toHaveBeenCalledWith('bdi', 'c1')
})

// ── La plata (parte 3) ──
const conPlata = (x: Partial<CambioEnvio>): CambioEnvio => { const c = { ...cambio, eventos: [], ...x } as CambioEnvio; return { ...c, plata: plataDelCambio({ ...c, medio_pct: c.medio_pct ?? 0 }) as CambioEnvio['plata'] } }
const pago = { id: '194', monto: 8300, cuando: '2026-12-17T12:10:00Z', origen: 'Mercado Pago', antes: false, mismo: true, tomado: false, tomadoPor: null, descartado: false }

it('⚡ recién cambiado, la ficha ya muestra la tarjeta: ⛔ espera a releer la venta', async () => {
  m.crear.mockResolvedValue({ cambio: conPlata({}) })
  await montar(true)
  await clic('Cambiar producto'); await clic('Con envío'); await clic('Cambiar STAR CASE')
  await act(async () => { document.querySelector<HTMLButtonElement>('.vchip')!.click() })
  await clic('Variante'); await clic('Andreani'); await escribir('Dirección', 'San Luis 1500, Rosario, 2000')
  await act(async () => { document.querySelector<HTMLButtonElement>('button.b.p.ancho')!.click() })
  await clic('Cambiar producto', true)
  expect(todo()).toContain('Cambio · No vuelve'); expect(botones('Cambiar producto')).toHaveLength(0)
})
it('sin envío: el botón y el paso «A cobrar» abren Envío; guardado, la ficha sigue sola', async () => {
  m.accion.mockResolvedValue({ ok: true, cambio: conPlata({ envio: 6500 }) })
  await montar(true, { ...base, cambiosEnvio: [conPlata({})] })
  await clic('3A cobrar')
  expect(todo()).toContain('Envío · venta #34390')
  await escribir('Envío', '6500'); await clic('Guardar')
  expect(m.accion.mock.calls[0][3]).toEqual({ accion: 'envio', envio: 6500 })
  expect(botones('Elegir forma de pago')).toHaveLength(1)
})
it('el envío pagado ⛔ baja', async () => {
  await montar(true, { ...base, cambiosEnvio: [conPlata({ envio: 6500, forma: 'Transferencia', eventos: [{ id: 'p', que: 'cobro', en: '2026-12-17T13:00:00Z', monto: 8300, monto_envio: 6500, monto_diferencia: 1800, mp_pago_id: '9', detalle: { forma: 'Transferencia' } }] as unknown as CambioEnvio['eventos'] })] })
  await clic('Envío · $ 6.500')
  await escribir('Envío', '6000')
  expect(todo()).toContain('Ya pagado: el envío no baja de $ 6.500.')
  expect(botones('Guardar')[0].disabled).toBe(true)
})
it('transferencia: UN cobro con el detalle y el pago del mismo monto ya marcado', async () => {
  m.accion.mockResolvedValue({ ok: true, cambio: conPlata({ envio: 6500, forma: 'Transferencia' }) })
  m.pagos.mockResolvedValue({ pagos: [pago], posibles: [pago] })
  await montar(true, { ...base, cambiosEnvio: [conPlata({ envio: 6500, forma: 'Transferencia' })] })
  expect(todo()).toContain('A cobrar · $ 8.300'); expect(todo()).toContain('Pago posible · $ 8.300')
  await clic('Registrar cobro')
  expect(todo()).toContain('Envío del cambio$ 6.500'); expect(todo()).toContain('Transferencia −10% · diferencia− $ 200')
  await clic('Validar transferencia · $ 8.300')
  expect(m.accion.mock.calls[0][3]).toEqual({ accion: 'cobrar', por: 'Transferencia', monto: 8300, pago: '194' })
})
it('con Mercado Pago elegido en la ventana, la transferencia es sólo el envío', async () => {
  m.accion.mockResolvedValue({ ok: true, cambio: conPlata({ envio: 6500, forma: 'Mercado Pago' }) })
  m.pagos.mockResolvedValue({ pagos: [{ ...pago, monto: 6500 }], posibles: [] })
  await montar(true, { ...base, cambiosEnvio: [conPlata({ envio: 6500, forma: 'Transferencia' })] })
  await clic('Registrar cobro'); await clic('Mercado Pago'); await clic('Validar transferencia · $ 6.500')
  expect(m.accion.mock.calls[0][3]).toEqual({ accion: 'cobrar', por: 'Transferencia', monto: 6500, forma: 'Mercado Pago', pago: '194' })
})
it('a favor: devolver o dejar saldo, sin frenar el envío', async () => {
  await montar(true, { ...base, cambiosEnvio: [conPlata({ envio: 6500, diferencia: -2000, medio_pct: 10 })] })
  expect(botones('Devolver la plata · $ 1.800')).toHaveLength(1); expect(botones('Dejar saldo a favor · $ 2.000')).toHaveLength(1); expect(botones('Registrar cobro')).toHaveLength(1)
})
it('cancelado con plata: queda a la vista hasta devolverla', async () => {
  m.accion.mockResolvedValue({ ok: true, cambio: conPlata({ estado: 'cancelado' }) })
  await montar(true, { ...base, cambiosEnvio: [conPlata({ estado: 'cancelado', cancelado_en: '2026-12-17T14:00:00Z', envio: 6500, forma: 'Transferencia', eventos: [{ id: 'p', que: 'cobro', en: '2026-12-17T13:00:00Z', monto: 8300, monto_envio: 6500, monto_diferencia: 1800, mp_pago_id: '9', detalle: { forma: 'Transferencia' } }] as unknown as CambioEnvio['eventos'] })] })
  expect(todo()).toContain('Cambio cancelado'); expect(todo()).toContain('Pendiente de devolución$ 8.300')
  await clic('Registrar devolución'); await clic('Registrar devolución · $ 8.300')
  expect(m.accion.mock.calls[0][3]).toEqual({ accion: 'devuelta', monto: 8300 })
  expect(todo()).not.toContain('Cambio cancelado · ')
})
