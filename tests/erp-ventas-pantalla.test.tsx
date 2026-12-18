// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { armarFila } from '@/lib/erp/ventas-lista.core.js'
import type { ExtraDeVenta, FichaDeVenta, FilaVentaLista, QueSabeElMotor } from '@/lib/erp/cliente'

/**
 * **ERP › Ventas, del lado de la pantalla** (piloto del diseño, 18-oct). El oráculo es lo que se LEE y lo que se APRIETA:
 * las vistas con su número, el resumen arriba, que la columna se oculte y quede GUARDADA para ese usuario, que la fila
 * abra la ficha al costado (con su historial) y que $ y Editar desde la fila abran SÓLO su ventana. Lo que el motor ⛔
 * sabe todavía, la ventana lo DICE y ⛔ deja guardar. Las filas pasan por el núcleo real (`armarFila`).
 */
const V = (o: Record<string, unknown>) => armarFila({
  kind: 'venta', id: 'v1', numero: 301, linea: 'bdi', tipo: 'venta', estado: 'confirmada', origen: 'caja', total: 18990, prueba: true,
  usuario: 'camila', ocurridaEn: '2026-10-18T13:40:00Z', pagos: [{ medio: 'efectivo', monto: 18990 }], ...o,
}) as FilaVentaLista
const FILAS = [
  V({}),
  V({ id: 'v2', numero: 293, origen: 'mayorista', gnEstado: 'Compra Pendiente', clienteGn: 'Mayorista Norte', total: 186400, clienteId: 'c1', pagos: [{ medio: 'cuenta', monto: 93200 }, { medio: 'transferencia', monto: 93200 }] }),
  V({ id: 'v3', numero: 286, estado: 'anulada', total: 22990 }),
]
let puede: QueSabeElMotor = { editar: false, notas: false, cobrar: false }
const leerListaDeVentas = vi.fn(async () => ({ filas: FILAS, desde: '2026-10-01', hasta: '2026-10-18', puede }))
const leerVentasAnteriores = vi.fn(async (..._a: unknown[]) => ({ filas: [] as FilaVentaLista[], hayMas: false }))
const ficha: FichaDeVenta = {
  venta: { id: 'v2', numero: 293, marca: 'bdi', tipo: 'venta', estado: 'confirmada', origen: 'mayorista', canal: 'mayorista', deposito: 'deposito_minorista', total: 186400, prueba: true, ocurridaEn: '2026-10-16T21:12:00Z', cliente: null, subtotal: 186400, usuario: 'gn-mayorista', registradaEn: '2026-10-16T21:12:00Z', origenRef: 'gn:1', gnSaleId: '1', ventaOriginalId: null },
  cliente: null, lineas: [], pagos: [{ cuenta: 'Cuenta corriente', medio: 'cuenta', monto: 93200, base: null, porcentaje: null }], anulacion: null, facturas: [],
  facturada: false, conNotaDeCredito: false, acreditadaEntera: false, cambios: [], original: null, puedeAnular: null, devolucion: null,
}
const extra: ExtraDeVenta = {
  clienteGn: 'Mayorista Norte', gnNumero: '32365', gnEstado: 'Compra Pendiente', clienteId: 'c1', vendedor: null, entrega: null, facturar: null, tn: null,
  facturas: [], cuentas: [{ id: 'k1', nombre: 'Transferencia Mayorista', medio: 'transferencia' }],
  ediciones: [{ campo: 'entrega', antes: 'Retira', despues: 'Cadete · Mitre 123', usuario: 'Darío', cuando: '2026-10-16T22:05:00Z' }], notas: [], nota: null, motor: null,
}
vi.mock('@/lib/erp/cliente', () => ({
  leerListaDeVentas: () => leerListaDeVentas(),
  ultimaListaDeVentas: () => null,
  leerVentasAnteriores: (...a: unknown[]) => leerVentasAnteriores(...a),
  buscarEnVentas: async () => ({ ids: [], filas: [], cortado: false }),
  leerFichaDeVenta: async () => ficha,
  leerExtraDeVenta: async () => extra,
  leerCobrosDeVenta: async () => ({ cobros: [{ fecha: '2026-10-20T15:00:00Z', cuenta: 'Transferencia', monto: 1000, usuario: 'darío' }] }),
  cobrarPedidoTn: vi.fn(),
  anularVenta: vi.fn(), notaDeCreditoDeVenta: vi.fn(), editarVentaErp: vi.fn(), guardarNotaDeVenta: vi.fn(), cobrarVentaErp: vi.fn(),
}))
vi.mock('@/components/SesionProvider', () => ({ useSesion: () => ({ marca: 'bdi', perfil: { name: 'bruno', admin: true } }) }))

// El `localStorage` de Node 25 le gana al de jsdom y viene sin métodos: uno en memoria (como `caja-calculadora`).
const guardado = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (k: string) => guardado.get(k) ?? null, setItem: (k: string, v: string) => { guardado.set(k, String(v)) },
  removeItem: (k: string) => { guardado.delete(k) }, clear: () => guardado.clear(),
})

let root: Root | null = null
let host: HTMLDivElement
const irACaja = vi.fn()
beforeAll(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true })
afterEach(() => { act(() => root?.unmount()); root = null; host?.remove(); document.body.innerHTML = ''; localStorage.clear(); vi.clearAllMocks() })

async function montar() {
  const { VentasErp } = await import('@/components/erp/ventas/VentasErp')
  const { ConfirmProvider } = await import('@/components/ui')
  host = document.createElement('div'); document.body.appendChild(host)
  await act(async () => { root = createRoot(host); root.render(<ConfirmProvider><VentasErp irACaja={irACaja} /></ConfirmProvider>) })
  await act(async () => {})
}
const todo = () => document.body.textContent ?? ''
const boton = (t: string | RegExp, en: ParentNode = document.body) => [...en.querySelectorAll('button')].find((b) => (typeof t === 'string' ? (b.textContent?.trim() === t || b.getAttribute('aria-label') === t) : t.test(b.textContent ?? '') || t.test(b.getAttribute('aria-label') ?? '')))!
const clic = async (el: Element) => { await act(async () => { (el as HTMLElement).click() }); await act(async () => {}) }
const filaDe = (ref: string) => [...host.querySelectorAll('[role="row"]')].find((r) => r.textContent?.includes(ref))!

describe('la lista', () => {
  it('vistas con su número, resumen arriba y la prueba dicha', async () => {
    await montar()
    const vistas = [...host.querySelectorAll('[role="tab"]')].map((t) => t.textContent)
    expect(vistas).toEqual(['Todas3', 'A preparar1', 'Listas0', 'Cambios0', 'A desarmar0', 'Sin pagar0', 'Para cancelar0', 'Pendientes1', 'Pendiente de devolución0', 'Sin factura2', 'Anuladas1'])
    expect(todo()).toContain('$ 205.390') // vendido: 18.990 + 186.400 (la anulada ⛔)
    expect(todo()).toContain('$ 93.200') // por cobrar
    await clic(boton(/^Pendientes/))
    expect(host.querySelectorAll('[role="row"]').length).toBe(2) // encabezado + la mayorista
  })

  it('🔑 arranca en «Todas las fechas» (Bruno 9-dic): suma las de antes del mes, el resumen sigue siendo del mes, y «Ver más» pide las siguientes', async () => {
    const vieja = V({ id: 'v9', numero: 250, total: 50000, ocurridaEn: '2026-09-20T15:00:00Z' })
    leerVentasAnteriores.mockResolvedValueOnce({ filas: [vieja], hayMas: true }).mockResolvedValueOnce({ filas: [], hayMas: false })
    await montar()
    expect(todo()).toContain('Todas las fechas')
    expect(leerVentasAnteriores.mock.calls[0][2]).toBe(297) // el mes trajo 3 ⇒ se completa la tanda de 300
    expect(todo()).toContain('#250')
    expect(todo()).toContain('$ 205.390') // vendido: SÓLO el mes (la de septiembre ⛔ suma)
    expect(todo()).toContain('4 ventas')
    await clic(boton(/^Ver más$/))
    expect(leerVentasAnteriores.mock.calls[1][1]).toBe('2026-09-20T15:00:00Z') // desde la más vieja que ya está
    expect(boton(/^Ver más$/)).toBeUndefined()
  })

  it('ocultar una columna queda GUARDADO para ese usuario', async () => {
    await montar()
    expect(host.querySelector('[role="row"]')!.textContent).toContain('Origen')
    await clic(boton(/^Columnas · 7 de 11/))
    await act(async () => { (document.getElementById('col-o') as HTMLInputElement).click() })
    expect(host.querySelector('[role="row"]')!.textContent).not.toContain('Origen')
    expect(localStorage.getItem('erp_lista_prefs')).toContain('erp-ventas:bruno')
    act(() => root?.unmount()); root = null; host.remove()
    await montar()
    expect(host.querySelector('[role="row"]')!.textContent).not.toContain('Origen')
    expect(boton(/^Columnas · 6 de 11/)).toBeTruthy()
  })
})

describe('la ficha y las ventanas', () => {
  it('la fila abre la ficha al costado, con el historial y la edición antes → después', async () => {
    await montar()
    await clic(filaDe('#293').querySelectorAll('[role="cell"]')[3])
    const aside = document.querySelector('aside[aria-label="Ficha de la venta #293"]')!
    expect(aside).toBeTruthy()
    expect(aside.textContent).toContain('Mayorista Norte')
    expect(aside.textContent).toContain('Pendiente$ 93.200')
    expect(aside.textContent).toContain('Quedó a cuenta · $ 93.200')
    expect(aside.textContent).toContain('Editó entrega')
    expect(aside.textContent).toContain('Cadete · Mitre 123')
    expect(host.querySelectorAll('[role="row"]').length).toBe(4) // la lista ⛔ se pierde
  })

  it('🔑 lo que Logística cobró al entregar se ve en la ficha; la transferencia avisa que falta verificar', async () => {
    extra.cobroEnEntrega = { entrego: 'Ger', fecha: '2026-10-26T15:00:00Z', formaPago: 'transferencia', porVerificar: true }
    try {
      await montar()
      await clic(filaDe('#293').querySelectorAll('[role="cell"]')[3])
      const aside = document.querySelector('aside[aria-label="Ficha de la venta #293"]')!
      expect(aside.textContent).toContain('ContraentregaTransferencia · Ger')
      expect(aside.textContent).toContain('falta validarla en Pagos recibidos')
    } finally { delete extra.cobroEnEntrega }
  })

  it('$ desde la FILA abre sólo el modal «Cobros» (Bruno 2-dic): Total · Cobrado · Pendiente y los cobros; sin el motor ⛔ deja cobrar', async () => {
    await montar()
    await clic(boton(/^Registrar cobro \(todavía no disponible\)/, filaDe('#293')))
    await act(async () => {})
    expect(document.querySelector('aside')).toBeNull()
    expect(todo()).toContain('Cobros · Venta #293')
    expect(todo()).toContain('Pendiente$ 93.200')
    // Los cobros imputados después, con Fecha · Cuenta · Monto · Responsable.
    expect(todo()).toContain('Transferencia$ 1.000darío')
    expect(todo()).toContain('Todavía no disponible.')
    expect((boton(/^Cobrar \$ 93\.200/) as HTMLButtonElement).disabled).toBe(true)
  })

  it('con el motor, el cobro se manda imputado a esa venta', async () => {
    puede = { editar: true, notas: true, cobrar: true }
    const cliente = await import('@/lib/erp/cliente')
    await montar()
    await clic(boton(/^Registrar cobro · saldo/, filaDe('#293')))
    const select = document.querySelector('select:not([aria-label])') as HTMLSelectElement
    await act(async () => { select.value = 'k1'; select.dispatchEvent(new Event('change', { bubbles: true })) })
    await clic(boton(/^Cobrar \$ 93\.200/))
    expect(cliente.cobrarVentaErp).toHaveBeenCalledWith('bdi', expect.objectContaining({ ventaId: 'v2', clienteId: 'c1', monto: 93200, saldo: 93200, cuenta: 'k1' }))
    puede = { editar: false, notas: false, cobrar: false }
  })

  it('Editar: productos y cobros con candado; sin cambios ⛔ se guarda', async () => {
    await montar()
    await clic(boton('Editar', filaDe('#301')))
    await act(async () => {})
    expect(todo()).toContain('Editar la venta #301')
    expect(todo()).toContain('Para cambiar productos, precios o cobros:')
    expect((boton('Guardar') as HTMLButtonElement).disabled).toBe(true)
    await clic(boton('Cambiar producto'))
    expect(irACaja).toHaveBeenCalledWith('cambio', '301') // con el número: la pantalla Cambio arranca con esa venta (13-dic)
  })

  // Bruno 17-dic (Tablero 2557): una online que la clienta YA tiene se cambia en la Caja, ⛔ en el pedido de Tienda Nube.
  describe('«Cambiar producto» de una venta online, según el estado', () => {
    const online = (tnEstado: string, o: Record<string, unknown> = {}) => V({ id: 'v2', numero: 34480, origen: 'tn', prueba: false, tnEstado, total: 186400, ...o })
    const conVenta = async (f: FilaVentaLista, hacer: () => Promise<void>) => {
      const antes = { ...ficha.venta }
      Object.assign(ficha.venta, { numero: 34480, origen: 'tn', origenRef: 'bdi:999', prueba: false })
      leerListaDeVentas.mockResolvedValueOnce({ filas: [f], desde: '2026-10-01', hasta: '2026-10-18', puede })
      try { await montar(); await clic(filaDe('#34480')); await act(async () => {}); await hacer() } finally { Object.assign(ficha.venta, antes) }
    }
    const elBoton = () => [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Cambiar producto') as HTMLButtonElement
    // Abierto al equipo el 18-dic (Bruno): primero pregunta «En el local» / «Con envío»; ⛔ va a la Caja sin preguntar.
    const enElLocal = async () => {
      const local = [...document.querySelectorAll('button')].find((b) => b.textContent?.includes('En el local'))
      expect(local).toBeTruthy(); expect(irACaja).not.toHaveBeenCalled()
      expect([...document.querySelectorAll('button')].some((b) => b.textContent?.includes('Con envío'))).toBe(true)
      await clic(local!)
    }
    for (const estado of ['entregado', 'retirado']) {
      it(`${estado}: pregunta dónde, y «En el local» abre la Caja con esa venta`, () => conVenta(online(estado), async () => {
        expect(elBoton().disabled).toBe(false)
        await clic(elBoton())
        await enElLocal()
        expect(irACaja).toHaveBeenCalledWith('cambio', '34480')
      }))
    }
    it('en camino: sigue con candado', () => conVenta(online('despachado'), async () => {
      expect(elBoton().disabled).toBe(true)
      expect(elBoton().title).toBe('El pedido ya salió.')
    }))
    it('empaquetado para retirar: sigue con candado', () => conVenta(online('listo', { envioTipo: 'pickup' }), async () => {
      expect(elBoton().disabled).toBe(true)
      expect(elBoton().title).toBe('Empaquetado: desempaquetar primero.')
    }))
    it('entregada pero de prueba: candado, con el porqué', () => conVenta(online('entregado', { prueba: true }), async () => {
      expect(elBoton().disabled).toBe(true)
      expect(elBoton().title).toContain('Venta de prueba')
    }))
    it('desde el ⋯ de la lista: la entregada también pregunta dónde', () => conVenta(online('entregado'), async () => {
      await clic(boton('Más acciones de la venta #34480', filaDe('#34480')))
      await clic([...document.querySelectorAll('[role=menuitem]')].find((b) => b.textContent?.includes('Cambiar producto'))!)
      await act(async () => {})
      await enElLocal()
      expect(irACaja).toHaveBeenCalledWith('cambio', '34480')
    }))
  })

  it('una anulada ⛔ se edita', async () => {
    await montar()
    expect((boton('Anulada: no se edita', filaDe('#286')) as HTMLButtonElement).disabled).toBe(true)
  })
})
