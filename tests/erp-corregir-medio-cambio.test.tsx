// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { armarFila } from '@/lib/erp/ventas-lista.core.js'
import type { FichaDeVenta, FilaVentaLista } from '@/lib/erp/cliente'
import { conectarPagoErp, corregirMedioErp, edicionesDelCobro } from '../api/_erp-ventas.js'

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

describe('el servidor: el pago de Mercado Pago (sql/134)', () => {
  const PAGO = { id: '195549090919', monto: 1800, cuando: '2026-12-21T19:58:00.000Z', origen: 'Mercado Pago' }
  const armar = (libre: Record<string, unknown> = { pago: PAGO }) => {
    const pagoDeCorreccion = vi.fn(async (..._a: unknown[]) => libre)
    const autorizar = vi.fn(async () => ({ autoriza: { usuario: 'josefinabatter' } }))
    const corregirMedioCobro = vi.fn(async (..._a: unknown[]): Promise<Record<string, unknown>> => ({ ok: true, correccion: {}, avisos: [] }))
    const conectarPagoCorreccion = vi.fn(async (..._a: unknown[]): Promise<Record<string, unknown>> => ({ ok: true, correccion: {} }))
    const correccionMedio = { MEDIOS_COBRO: ['debito', 'transferencia'], pagosVigentes: async () => [{ id: 'p1', monto: 1800, medio: 'debito', cuenta: 'Débito', cuenta_medio: 'debito' }], corregirMedioCobro, conectarPagoCorreccion }
    return { pagoDeCorreccion, autorizar, corregirMedioCobro, conectarPagoCorreccion, deps: { pagoDeCorreccion, autorizar, db: { query: async () => ({ rows: [{ tipo: 'cambio' }] }) }, correccionMedio } }
  }
  const pedir = (d: object, body: object, sinPin = true) => corregirMedioErp({ marca: 'zattia', body: { ventaId: V, medio: 'transferencia', motivo: 'Fue transferencia', ...body }, usuario: 'x', sinPin }, d)
  it('con pago: se relee por el monto del cobro y va el releído, ⛔ lo que mandó el navegador', async () => {
    const a = armar()
    expect(await pedir(a.deps, { pagoMp: PAGO.id })).toMatchObject({ ok: true })
    expect(a.pagoDeCorreccion.mock.calls[0][1]).toEqual({ marca: 'zattia', id: V, pagoId: PAGO.id, monto: 1800 })
    expect(a.corregirMedioCobro.mock.calls[0][1]).toMatchObject({ mp_pago: PAGO })
  })
  it('el pago de otra venta ⛔ escribe ni gasta el PIN', async () => {
    const a = armar({ status: 409, error: 'Ese pago ya está en la venta #33400.' })
    expect(await pedir(a.deps, { pagoMp: PAGO.id, encargada: { persona: 'josefinabatter', pin: '1234' } }, false)).toMatchObject({ status: 409 })
    expect(a.autorizar).not.toHaveBeenCalled()
    expect(a.corregirMedioCobro).not.toHaveBeenCalled()
  })
  it('«Sin pago» corrige igual y queda dicho; con otra forma de pago o con los dos ⛔', async () => {
    const a = armar()
    await pedir(a.deps, { sinPago: true })
    expect(a.corregirMedioCobro.mock.calls[0][1]).toMatchObject({ sin_pago: true })
    expect(a.pagoDeCorreccion).not.toHaveBeenCalled()
    expect(await pedir(a.deps, { medio: 'debito', pagoMp: PAGO.id })).toEqual({ status: 400, error: 'Pago inválido' })
    expect(await pedir(a.deps, { pagoMp: PAGO.id, sinPago: true })).toEqual({ status: 400, error: 'Pago inválido' })
  })
  it('sin la migración: «Todavía no disponible.»', async () => {
    const a = armar()
    a.corregirMedioCobro.mockResolvedValue({ ok: false, error: { codigo: 'SIN_MIGRACION', mensaje: 'x' } })
    expect(await pedir(a.deps, { sinPago: true })).toEqual({ status: 409, error: 'Todavía no disponible.' })
  })
  it('conectar después: sin PIN, con el pago releído', async () => {
    const a = armar()
    expect(await conectarPagoErp({ marca: 'zattia', body: { ventaId: V, pagoMp: PAGO.id }, usuario: 'x' }, a.deps)).toEqual({ ok: true })
    expect(a.conectarPagoCorreccion.mock.calls[0][1]).toEqual({ venta_id: V, mp_pago: PAGO, usuario: 'x' })
    expect(a.autorizar).not.toHaveBeenCalled()
    expect(await conectarPagoErp({ marca: 'zattia', body: { ventaId: V }, usuario: 'x' }, a.deps)).toMatchObject({ status: 400 })
  })
  it('el historial: la forma de pago con su pago; la de sólo monto ⛔', () => {
    const k = { motivo: 'm', usuario: 'u', creada_en: 't', cuenta_antes: 'Débito', cuenta_despues: 'Transferencia', medio_antes: 'debito', medio_despues: 'transferencia', mp_pago_id: null, sin_pago: true }
    const igual = { ...k, medio_antes: 'transferencia', cuenta_antes: 'Transferencia', sin_pago: false }
    expect(edicionesDelCobro([k, { ...igual, mp_pago_id: '9' }, igual]).map((e: { antes: string; despues: string }) => [e.antes, e.despues])).toEqual([['Débito', 'Transferencia · Sin pago'], ['Sin pago', 'N° de operación 9']])
  })
})

const conectarPagoDeCorreccion = vi.fn(async (..._a: unknown[]) => ({ ok: true }))
const leerPagosDeCorreccion = vi.fn(async (..._a: unknown[]) => ({ pagos: [
  { id: '195549090919', monto: 1800, cuando: '2026-12-21T19:58:00.000Z', origen: 'Mercado Pago', antes: false, mismo: true, tomado: false, tomadoPor: null, descartado: false },
] }))
let pagosMp: unknown[] = []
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
    pagosMp,
    cobroCambio: { diferencia: 2000, bonificacion: 0, cobrado: 1800, pagos, nuevas: [], reglas: {}, caja: { codigo: 'Z-0129', abierta: false } },
  }),
  corregirMedioDeVenta: (...a: unknown[]) => corregirMedioDeVenta(...a),
  leerPagosDeCorreccion: (...a: unknown[]) => leerPagosDeCorreccion(...a),
  conectarPagoDeCorreccion: (...a: unknown[]) => conectarPagoDeCorreccion(...a),
}))
vi.mock('@/components/SesionProvider', () => ({ useSesion: () => ({ marca: 'zattia', perfil: admin ? { name: 'bruno', admin: true } : { name: 'josefinabatter', roles: ['local'], stores: ['zattia'] } }) }))
vi.mock('@/lib/erp/usePuedeErp', () => ({ usePuedeErp: () => (que: string) => admin || que === 'corregir-medio' || que === 'corregir-cambio' }))

let root: Root | null = null
let host: HTMLDivElement
const onCambio = vi.fn()
beforeAll(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true })
afterEach(() => { act(() => root?.unmount()); root = null; host?.remove(); document.body.innerHTML = ''; vi.clearAllMocks(); admin = true; pagosMp = []; pagos = [{ id: 'p1', medio: 'debito', cuenta: 'Débito', monto: 1800, cuentaGn: 20196 }] })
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
    expect(leerPagosDeCorreccion.mock.calls[0]).toEqual(['zattia', V, 1800])
    await clic(boton(/^Corregir forma de pago$/))
    expect(corregirMedioDeVenta.mock.calls).toEqual([['zattia', V, { medio: 'transferencia', motivo: 'Fue transferencia', pagoMp: '195549090919' }]])
    expect(onCambio.mock.calls[0][0]).toMatch(/^Cambio .*33395: el cobro de \$\s?1\.800 pasó de Débito a Transferencia\.$/)
  })
  it('«Sin pago» corrige igual', async () => {
    leerPagosDeCorreccion.mockResolvedValueOnce({ pagos: [] })
    await abrir()
    await clic(boton(/^Corregir forma de pago$/))
    await poner([...document.querySelectorAll('select')].find((s) => s.options[0].textContent === 'Elegí la forma de pago…')!, 'transferencia')
    await poner([...document.querySelectorAll('textarea')].at(-1)!, 'Fue transferencia')
    expect(boton(/^Corregir forma de pago$/)!.disabled).toBe(true)
    await clic(boton(/^Sin pago$/))
    await clic(boton(/^Corregir forma de pago$/))
    expect(corregirMedioDeVenta.mock.calls[0][2]).toEqual({ medio: 'transferencia', motivo: 'Fue transferencia', sinPago: true })
  })
  it('corregido «Sin pago»: Cobros lo dice y deja conectarlo', async () => {
    pagos = [{ ...pagos[0], medio: 'transferencia', cuenta: 'Transferencia' }]
    pagosMp = [{ pagoId: 'p1', mp: null }]
    await abrir()
    expect(todo()).toContain('Sin pago')
    await clic(boton(/^Conectar pago$/))
    await clic(boton(/^Conectar · /))
    expect(conectarPagoDeCorreccion.mock.calls).toEqual([['zattia', V, '195549090919']])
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
    expect(corregirMedioDeVenta.mock.calls[0][2]).toEqual({ medio: 'transferencia', motivo: 'Fue transferencia', pagoMp: '195549090919', encargada: { persona: 'josefinabatter', pin: '1234' } })
  })
  it('anulado, facturado, bonificado entero o con más de un cobro ⇒ ⛔ se ofrece', async () => {
    for (const x of [{ estado: 'anulada' }, { facturada: true }]) { await abrir(x); expect(todo()).not.toContain('Corregir forma de pago'); act(() => root?.unmount()); document.body.innerHTML = '' }
    for (const p of [[{ ...pagos[0], monto: 0 }], [pagos[0], { ...pagos[0], id: 'p2' }]]) { pagos = p; await abrir(); expect(todo()).not.toContain('Corregir forma de pago'); act(() => root?.unmount()); document.body.innerHTML = '' }
  })
})
