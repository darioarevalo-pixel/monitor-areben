// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { armarFila } from '@/lib/erp/ventas-lista.core.js'
import type { FichaDeVenta, FilaVentaLista } from '@/lib/erp/cliente'
import { corregirMedioErp } from '../api/_erp-ventas.js'

/**
 * Corregir la FORMA DE PAGO de un cambio de la Caja (Bruno 23-dic, la #33395 de Zattia: $1.800 en Débito que fueron transferencia). La
 * diferencia se cobró en el cambio ⇒ se corrige ahí. El Local con el PIN de la encargada; Administración sin PIN (Bruno 21-dic).
 */
const V = 'f86cd9f6-b56c-4911-9f60-a79678d287c3'

describe('el servidor', () => {
  const armar = (tipo: string) => {
    const escrito: Array<Record<string, unknown>> = []
    const autorizar = vi.fn(async ({ pin }: { pin: string }) => (pin === '1234' ? { autoriza: { usuario: 'josefinabatter' } } : { status: 403, error: 'PIN incorrecto' }))
    const deps = { autorizar, db: { query: async () => ({ rows: [{ tipo }] }) }, correccionMedio: { corregirMedioCobro: async (_db: unknown, e: Record<string, unknown>) => { escrito.push(e); return { ok: true, correccion: {}, avisos: [] } } } }
    const pedir = (body: object, sinPin?: boolean) => corregirMedioErp({ marca: 'zattia', body: { ventaId: V, medio: 'transferencia', motivo: 'Fue transferencia', ...body }, usuario: 'x', sinPin }, deps)
    return { escrito, autorizar, pedir }
  }
  it('un cambio: el Local con PIN, y quién autorizó queda en el motivo; sin PIN o mal ⛔ escribe', async () => {
    const { escrito, pedir } = armar('cambio')
    expect(await pedir({}, false)).toEqual({ status: 400, error: 'Falta el PIN de la encargada.' })
    expect(await pedir({})).toMatchObject({ status: 400 }) // sin decir `sinPin`, pide PIN
    expect(await pedir({ encargada: { persona: 'josefinabatter', pin: '0000' } }, false)).toMatchObject({ status: 403 })
    expect(escrito).toHaveLength(0)
    expect(await pedir({ encargada: { persona: 'josefinabatter', pin: '1234' } }, false)).toMatchObject({ ok: true })
    expect(escrito[0]).toMatchObject({ venta_id: V, medio: 'transferencia', motivo: 'Fue transferencia · Encargada: josefinabatter' })
  })
  it('un cambio: Administración sin PIN, y sólo a una forma de pago de la Caja', async () => {
    const { escrito, autorizar, pedir } = armar('cambio')
    expect(await pedir({ medio: 'pagonube' }, true)).toEqual({ status: 400, error: 'Esa forma de pago no está en la Caja.' })
    expect(await pedir({}, true)).toMatchObject({ ok: true })
    expect(autorizar).not.toHaveBeenCalled()
    expect(escrito).toEqual([{ venta_id: V, medio: 'transferencia', motivo: 'Fue transferencia', usuario: 'x' }])
  })
  it('una venta sigue igual: ⛔ pide PIN', async () => {
    const { escrito, pedir } = armar('venta')
    expect(await pedir({ medio: 'pagonube' }, false)).toMatchObject({ ok: true })
    expect(escrito[0]).toMatchObject({ motivo: 'Fue transferencia' })
  })
})

const corregirMedioDeVenta = vi.fn(async (..._a: unknown[]) => ({ ok: true, correccion: { monto: 1800, cuenta_antes: 'Débito', cuenta_despues: 'Transferencia' }, avisos: [] }))
let admin = true
let pagos = [{ id: 'p1', medio: 'debito', cuenta: 'Débito', monto: 1800, cuentaGn: 20196 }]
const ficha = {
  venta: { id: V, numero: 33395, marca: 'zattia', tipo: 'cambio', estado: 'confirmada', origen: 'caja', canal: 'local', deposito: 'local', total: 1800, prueba: false, ocurridaEn: '2026-12-21T19:58:12Z', cliente: null, subtotal: 2000, usuario: 'josefinabatter', registradaEn: '2026-12-21T19:58:13Z', origenRef: 'bd90', gnSaleId: null, detalle: {} },
  cliente: null, lineas: [], pagos: [{ id: 'p1', cuenta: 'Débito', medio: 'debito', monto: 1800, base: 2000, porcentaje: 10 }], anulacion: null, facturas: [],
  facturada: false, conNotaDeCredito: false, acreditadaEntera: false, cambios: [], original: null, puedeAnular: null, devolucion: null,
} as unknown as FichaDeVenta
vi.mock('@/lib/erp/cliente', () => ({
  leerPermisos: async () => ({ permisos: {} }),
  leerFichaDeVenta: async () => ficha,
  leerEncargadas: async () => ({ encargadas: [{ usuario: 'josefinabatter', nombre: 'Josefina Batter' }] }),
  leerExtraDeVenta: async () => ({
    clienteGn: null, gnNumero: null, gnEstado: null, clienteId: null, vendedor: null, entrega: null, facturar: null, tn: null, facturas: [], cuentas: [], ediciones: [], notas: [], nota: null, motor: null,
    rutas: [{ marca: 'zattia', canal: 'local', medio: 'transferencia', cuenta_real_id: 'r-dario', desde: '2026-11-08T00:00:00Z' }, { marca: 'zattia', canal: 'local', medio: 'efectivo', cuenta_real_id: 'r-dario', desde: '2026-11-08T00:00:00Z' }],
    cuentasReales: [{ id: 'r-dario', titular: 'dario', nombre: 'Caja de Ahorro', banco: 'Mercado Pago' }],
    cobroCambio: { diferencia: 2000, bonificacion: 0, cobrado: 1800, pagos, nuevas: [], reglas: {}, caja: { codigo: 'Z-0129', abierta: false } },
  }),
  corregirMedioDeVenta: (...a: unknown[]) => corregirMedioDeVenta(...a),
}))
vi.mock('@/components/SesionProvider', () => ({ useSesion: () => ({ marca: 'zattia', perfil: admin ? { name: 'bruno', admin: true } : { name: 'josefinabatter', roles: ['local'], stores: ['zattia'] } }) }))
vi.mock('@/lib/erp/usePuedeErp', () => ({ usePuedeErp: () => (que: string) => admin || que === 'corregir-medio' || que === 'corregir-cambio' }))

let root: Root | null = null
let host: HTMLDivElement
const onCambio = vi.fn()
beforeAll(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true })
afterEach(() => { act(() => root?.unmount()); root = null; host?.remove(); document.body.innerHTML = ''; vi.clearAllMocks(); admin = true; pagos = [{ id: 'p1', medio: 'debito', cuenta: 'Débito', monto: 1800, cuentaGn: 20196 }] })
const todo = () => document.body.textContent ?? ''
const boton = (t: RegExp) => [...document.querySelectorAll('button')].filter((b) => t.test(b.textContent?.trim() ?? '') || t.test(b.getAttribute('aria-label') ?? '')).at(-1) as HTMLButtonElement | undefined
const clic = async (el: Element | undefined) => { expect(el).toBeTruthy(); await act(async () => { (el as HTMLElement).click() }); await act(async () => {}) }
const poner = async (el: Element, v: string) => {
  const [proto, ev] = el instanceof HTMLSelectElement ? [HTMLSelectElement.prototype, 'change'] : el instanceof HTMLInputElement ? [HTMLInputElement.prototype, 'input'] : [HTMLTextAreaElement.prototype, 'input']
  await act(async () => { Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, v); el.dispatchEvent(new Event(ev as string, { bubbles: true })) })
}
async function abrir({ estado = 'confirmada', facturada = false } = {}) {
  const fila = armarFila({ kind: 'venta', id: V, numero: 33395, linea: 'zattia', tipo: 'cambio', estado, origen: 'caja', canal: 'local', total: 1800, prueba: false, usuario: 'josefinabatter', ocurridaEn: '2026-12-21T19:58:12Z', pagos: [{ medio: 'debito', monto: 1800 }] }) as FilaVentaLista
  const { FichaVenta } = await import('@/components/erp/ventas/FichaVenta')
  const { ConfirmProvider } = await import('@/components/ui')
  const props = { marca: 'zattia', fila: { ...fila, facturada }, puede: { editar: true, notas: true, cobrar: true, corregir: true, corregirProductos: true, corregirMedio: true }, onCerrar: () => {}, onCambio, abrirVentana: () => {}, irACaja: () => {} } as unknown as React.ComponentProps<typeof FichaVenta>
  host = document.createElement('div'); document.body.appendChild(host)
  await act(async () => { root = createRoot(host); root.render(<ConfirmProvider><FichaVenta {...props} /></ConfirmProvider>) })
  await act(async () => {}); await act(async () => {})
  const b = boton(/^Cobros$/)
  if (b) await clic(b)
}

describe('la pantalla: Cobros del cambio', () => {
  it('Administración: Débito → Transferencia, sin PIN; ofrece las otras tres de la Caja y ⛔ el monto', async () => {
    await abrir()
    expect(todo()).not.toContain('Corregir monto')
    await clic(boton(/^Corregir forma de pago$/))
    expect(todo()).toContain('Corregir la forma de pago del cambio')
    const sel = [...document.querySelectorAll('select')].find((s) => s.options[0].textContent === 'Elegí la forma de pago…')!
    expect([...sel.options].map((o) => o.textContent)).toEqual(['Elegí la forma de pago…', 'Efectivo', 'Crédito', 'Transferencia'])
    expect(todo()).not.toContain('PIN')
    await poner(sel, 'efectivo')
    expect(todo()).toMatch(/Caja Z-0129 · Cerrada: Efectivo \$\s?0 → \$\s?1\.800/)
    await poner(sel, 'transferencia')
    expect(todo()).not.toContain('Caja Z-0129')
    await poner([...document.querySelectorAll('textarea')].at(-1)!, 'Fue transferencia')
    await clic(boton(/^Corregir forma de pago$/))
    expect(corregirMedioDeVenta.mock.calls).toEqual([['zattia', V, { medio: 'transferencia', motivo: 'Fue transferencia' }]])
    expect(onCambio.mock.calls[0][0]).toMatch(/^Cambio .*33395: el cobro de \$\s?1\.800 pasó de Débito a Transferencia\.$/)
  })
  it('el Local: hasta que ⛔ está la encargada con su PIN, el botón ⛔ se prende', async () => {
    admin = false
    await abrir()
    await clic(boton(/^Corregir forma de pago$/))
    await poner([...document.querySelectorAll('select')].find((s) => s.options[0].textContent === 'Elegí la forma de pago…')!, 'transferencia')
    await poner([...document.querySelectorAll('textarea')].at(-1)!, 'Fue transferencia')
    expect(boton(/^Corregir forma de pago$/)!.disabled).toBe(true)
    await clic(boton(/^Josefina Batter$/))
    await poner(document.querySelector('input[type=password]')!, '1234')
    await clic(boton(/^Corregir forma de pago$/))
    expect(corregirMedioDeVenta.mock.calls[0][2]).toEqual({ medio: 'transferencia', motivo: 'Fue transferencia', encargada: { persona: 'josefinabatter', pin: '1234' } })
  })
  it('anulado, facturado, bonificado entero o con más de un cobro ⇒ ⛔ se ofrece', async () => {
    for (const x of [{ estado: 'anulada' }, { facturada: true }]) { await abrir(x); expect(todo()).not.toContain('Corregir forma de pago'); act(() => root?.unmount()); document.body.innerHTML = '' }
    for (const p of [[{ ...pagos[0], monto: 0 }], [pagos[0], { ...pagos[0], id: 'p2' }]]) { pagos = p; await abrir(); expect(todo()).not.toContain('Corregir forma de pago'); act(() => root?.unmount()); document.body.innerHTML = '' }
  })
})
