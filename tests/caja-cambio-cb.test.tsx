// @vitest-environment jsdom
/** Los tres huecos del CB «Retira en el local» en la Caja (Bruno 24-dic): etiqueta rota, devuelve otra cosa, y todavía no llegó. */
import { act, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
const api = vi.hoisted(() => ({ cambiarVenta: vi.fn(), buscarVentas: vi.fn(), leerFichaDeVenta: vi.fn() }))
vi.mock('@/lib/erp/cliente', async (o) => ({ ...(await o<Record<string, unknown>>()), ...api }))
import { buscarVentasDelCambio, conEnCamino, useCambio, type Cambio, type CambioARetirar, type VentaOriginal } from '@/components/caja/useCambio'

const P = (product_id: number, nombre: string) => ({ product_id, size_id: 1, product_name: nombre, size_name: 'M', sku: `Z-${product_id}`, barcode: null })
const JEAN = P(1, 'JEAN'), TOP = P(2, 'TOP'), BUZO = P(3, 'BUZO'), AJENA = P(9, 'AJENA')
const stock = { local: 1, deposito: 0, fuente: 'erp', atras: [] } as never
const l = (id: string, p: typeof JEAN) => ({ clave: id, lineaId: id, productId: p.product_id, sizeId: 1, sku: p.sku, nombre: p.product_name, talle: 'M', cantidad: 1, precio: 10000, importe: 10000, cambiado: 0 })
const venta = { origen: { tipo: 'erp', ventaId: 'v', numero: 100, cliente: null, prueba: false, gnSaleId: null, marca: 'zattia' }, vendidas: [l('L1', JEAN), l('L2', TOP)], conjuntos: [] } as unknown as VentaOriginal
const cb: CambioARetirar = { id: 'cb', numero: 1234, hasta: '31/12', devuelve: [{ lineaId: 'L1', cantidad: 1 }], lleva: [{ variante: BUZO as never, cantidad: 1, stock }] }

let c: Cambio, raiz: Root
function Harness() {
  const x = useCambio({ store: 'zattia', config: { erp_lineas: ['zattia'], reglas: null } as never, precioDe: () => 10000, esStunned: () => false })
  useEffect(() => { c = x })
  return null
}
const hacer = (fn: () => unknown) => act(async () => { fn() })
/** Lo que TIRA la función, con el estado que dejó. */
const tira = async (fn: () => unknown) => { let m: string | null = null; await act(async () => { try { fn() } catch (e) { m = (e as Error).message } }); return m }
beforeEach(async () => {
  api.cambiarVenta.mockReset().mockResolvedValue({ ok: true, venta: { id: 'n', numero: 5 }, total: 0, aFavor: 0, saldo: null, ncPendiente: false })
  raiz = createRoot(document.body.appendChild(document.createElement('div')))
  await act(async () => raiz.render(<Harness />))
  await hacer(() => c.abrirRetiro(venta, cb))
})
afterEach(async () => { await act(async () => raiz.unmount()); document.body.innerHTML = '' })

describe('1 · etiqueta rota', () => {
  it('🔴 sin «Elegir a mano» se sigue escaneando, en los dos pasos', async () => {
    expect(await tira(() => c.devolverPrenda(JEAN as never, false))).toMatch(/Escanear la etiqueta/)
    expect(await tira(() => c.sumarNueva(BUZO as never, stock, false))).toMatch(/Escanear la etiqueta/)
    await hacer(() => c.elegirDevuelta(c.faltaEscanear[0]))
    expect(c.devueltas).toEqual([])
  })
  it('elegido a mano entra y ⛔ dice «Escaneado»; lo que se lleva se pide de nuevo', async () => {
    await hacer(() => c.setAMano(1))
    await hacer(() => c.elegirDevuelta(c.faltaEscanear[0]))
    expect([c.faltaEscanear.length, c.devueltas.length, c.elegidaAMano('L1')]).toEqual([0, 1, true])
    expect(await tira(() => c.sumarNueva(BUZO as never, stock, false))).toMatch(/Escanear la etiqueta/)
    await hacer(() => c.setAMano(2))
    await hacer(() => c.sumarNueva(BUZO as never, stock, false))
    expect([c.faltaLlevar.length, c.nuevas[0].cantidad, c.elegidaAMano(BUZO as never)]).toEqual([0, 1, true])
  })
  it('escaneado ⛔ queda como a mano, aunque se haya tocado el botón', async () => {
    await hacer(() => c.setAMano(1))
    await hacer(() => c.devolverPrenda(JEAN as never, true))
    expect([c.devueltas.length, c.elegidaAMano('L1')]).toEqual([1, false])
  })
})

describe('2 · devuelve otra cosa', () => {
  it('de la misma venta: se ofrece, y seguir lo deja como cambio común que cancela el CB al registrar', async () => {
    expect(await tira(() => c.devolverPrenda(TOP as never, true))).toMatch(/^No coincide/)
    expect([c.otraCosa?.product_id, c.retiro?.numero, c.cancela]).toEqual([2, 1234, null])
    await hacer(() => c.seguirComun())
    expect([c.retiro, c.cancela?.numero, c.devueltas.map((d) => d.lineaId), c.nuevas, c.faltaEscanear, c.otraCosa]).toEqual([null, 1234, ['L2'], [], [], null])
    expect(api.cambiarVenta).not.toHaveBeenCalled()
    await hacer(() => c.sumarNueva(BUZO as never, stock, true))
    await act(async () => { await c.confirmar() })
    expect(api.cambiarVenta.mock.calls[0][1]).toMatchObject({ ventaId: 'v', cancelaCambioId: 'cb', devueltas: [{ lineaId: 'L2', cantidad: 1 }] })
    expect(api.cambiarVenta.mock.calls[0][1]).not.toHaveProperty('cambioId')
    expect(c.cancela).toBeNull()
  })
  it('lo ya escaneado queda', async () => {
    await hacer(() => c.devolverPrenda(JEAN as never, true))
    await tira(() => c.devolverPrenda(TOP as never, true))
    await hacer(() => c.seguirComun())
    expect(c.devueltas.map((d) => d.lineaId)).toEqual(['L1', 'L2'])
  })
  it('🔴 lo que ⛔ es de la venta ⛔ se ofrece, y borra la oferta de antes', async () => {
    await tira(() => c.devolverPrenda(TOP as never, true))
    expect(await tira(() => c.devolverPrenda(AJENA as never, true))).toMatch(/^No coincide/)
    expect(c.otraCosa).toBeNull()
  })
  it('⏳ de una venta de más de 30 días: retirado ⛔ pide PIN; como cambio común, viaja con el de la encargada', async () => {
    await hacer(() => c.abrirRetiro({ ...venta, fueraDePlazo: true }, cb))
    expect(c.fueraDePlazo).toBe(false)
    await tira(() => c.devolverPrenda(TOP as never, true))
    await hacer(() => c.setEncargada({ persona: 'ana', pin: '1234' }))
    await hacer(() => c.seguirComun())
    expect([c.fueraDePlazo, c.faltaPin]).toEqual([true, false])
    await hacer(() => c.sumarNueva(BUZO as never, stock, true))
    await act(async () => { await c.confirmar() })
    expect(api.cambiarVenta.mock.calls[0][1]).toMatchObject({ cancelaCambioId: 'cb', fueraDePlazo: true, pinPersona: 'ana' })
  })
  it('salir ⛔ cancela nada, y el que se retira bien viaja como siempre', async () => {
    await tira(() => c.devolverPrenda(TOP as never, true))
    await hacer(() => c.seguirComun())
    await hacer(() => c.empezarDeNuevo())
    expect([c.cancela, api.cambiarVenta.mock.calls.length]).toEqual([null, 0])
    await hacer(() => c.abrirRetiro(venta, cb))
    await hacer(() => c.devolverPrenda(JEAN as never, true))
    await hacer(() => c.sumarNueva(BUZO as never, stock, true))
    await act(async () => { await c.confirmar() })
    expect(api.cambiarVenta.mock.calls[0][1]).toMatchObject({ cambioId: 'cb' })
    expect(api.cambiarVenta.mock.calls[0][1]).not.toHaveProperty('cancelaCambioId')
  })
})

describe('3 · todavía no llegó', () => {
  const camino = { numero: 1235, devuelve: [{ lineaId: 'L1', cantidad: 1 }] }
  it('la fila lo trae, y ⛔ se abre como el que ya está en el local', async () => {
    api.buscarVentas.mockResolvedValue({ ventas: [{ id: 'v', numero: 100, marca: 'zattia', tipo: 'venta', estado: 'confirmada', prueba: false, total: 1, cliente: null, ocurridaEn: null, enCamino: camino }] })
    const { filas } = await buscarVentasDelCambio('zattia', 'CB-1235', { gn: true, lineas: ['zattia'] })
    expect([filas[0].enCamino, filas[0].retira]).toEqual([camino, null])
  })
  it('ese producto se frena al escanearlo; el resto de la venta se cambia', async () => {
    await hacer(() => c.empezarDeNuevo())
    await hacer(() => c.tomarVenta(conEnCamino(venta, camino)))
    expect(await tira(() => c.devolverPrenda(JEAN as never, true))).toMatch(/es del CB-1235/)
    await hacer(() => c.devolverPrenda(TOP as never, true))
    expect(c.devueltas.map((d) => d.lineaId)).toEqual(['L2'])
  })
})
