// @vitest-environment jsdom
// «Impresión rápida» de la Caja (Darío, 29-dic-2026): escanear imprime directo; por nombre se elige la cantidad y se aprieta
// «Imprimir». Se monta la ventana de verdad; sólo se reemplazan la red, el PDF y Tienda Nube.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { buscarRapida } from '@/lib/caja/impresionRapida'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const pdf = {
  buildEtiquetasPdf: vi.fn(async (..._a: unknown[]) => ({ etiqueta: true })),
  buildLibrePdf: vi.fn(async (..._a: unknown[]) => ({ libre: true })),
  imprimirPdf: vi.fn(),
}
const papel = vi.hoisted(() => ({ paginas: [] as { alto: number; ops: { k: string; txt?: string; codigo?: string }[] }[] }))
vi.mock('@/lib/etiquetas/pdf', () => pdf)
vi.mock('@/lib/rollo80', async (orig) => ({
  ...(await orig<object>()),
  abrirRollo: async () => ({ medir: (t: string) => [t], documento: (p: typeof papel.paginas) => { papel.paginas = p; return { rollo: true } } }),
}))
vi.mock('@/components/etiquetas/useEtiquetasTn', () => ({ useEtiquetasTn: () => ({ tnProducts: [], tnIdx: {}, cargando: false, leidoEn: 0, refrescar: async () => {} }) }))
vi.mock('@/lib/tn', async (orig) => ({ ...(await orig<object>()), matchTn: () => null }))
vi.mock('@/components/caja/partes', () => ({ Foto: () => null }))

type Resp = { ok: boolean; body: unknown }
let red: Record<'minorista' | 'bikinis', Resp | Promise<Resp>>
let campania: string | null
vi.mock('@/lib/api-fetch', () => ({
  apiFetch: async (url: string) => {
    const r = await (url.includes('minorista=1') ? red.minorista : url.includes('bikinis=1') ? red.bikinis
      : url.includes('precios=1') ? { ok: true, body: { ok: true, campania: FERIA, items: [{ pid: '1', nombre: 'TOP ZOE', precio: 9990, lista: 15990, firme: true }] } }
      : { ok: true, body: { ok: true, campanias: [] } })
    return { ok: r.ok, status: r.ok ? 200 : 502, json: async () => r.body }
  },
}))
vi.mock('@/lib/reposicion/cfg', () => ({ leerRepoConfigOTirar: async () => ({ campaniaEtiqueta: campania }) }))
const FERIA = { id: 'l1', nombre: 'Cyber', nombreComercial: 'OFERTAS', etiqueta: { abajo: [], tamPrecio: 15, tamTitulo: 'titulo', porPrenda: true, pctEfectivo: 10, cuotas: 3, fpDescuentos: [], fpPorParte: {} } }

const { ImpresionRapida } = await import('@/components/caja/ImpresionRapida')

const va = (id: string, name: string, size: string, sku: string, barcode: string) => ({ id, pid: id.split('_')[0], name, size, sku, barcode, stock: 1 })
const VARS = [va('1_1', 'TOP ZOE', 'Negro', 'RTO-0001-NG', 'RTO0001NG'), va('1_2', 'TOP ZOE', 'Blanco', 'RTO-0001-BL', 'RTO0001BL'), va('2_1', 'MINI BLUSH', 'M', 'RMI-0002-M', '779002'), va('3_1', 'BODY SIN PRECIO', 'S', 'RBO-0003', '779003')]
const datos = { allProductos: [{ id: '1', retailer_price: 1 }, { id: '2', retailer_price: 1 }, { id: '3', retailer_price: 0 }] as never, allVariantes: VARS, allVariantesHuerfanas: [] }

let raiz: Root
const cerrar = vi.fn()
beforeEach(() => {
  campania = null
  red = {
    minorista: { ok: true, body: { ok: true, precios: [{ pid: '1', local: 15990, online: 15990 }, { pid: '2', local: 12990, online: 19990 }] } },
    bikinis: { ok: true, body: { ok: true, bikinis: [] } },
  }
  for (const f of Object.values(pdf)) f.mockClear()
  cerrar.mockClear()
  const caja = document.createElement('div')
  document.body.appendChild(caja)
  raiz = createRoot(caja)
})
afterEach(() => { act(() => raiz.unmount()); document.body.innerHTML = '' })

const respirar = () => act(async () => { await new Promise((r) => setTimeout(r, 0)) })
const montar = async () => {
  await act(async () => { raiz.render(<ImpresionRapida datos={datos} fotoDe={() => null} onCerrar={cerrar} />) })
  await respirar()
}
const campo = () => document.querySelector('input[aria-label="Escanear o buscar por nombre y talle"]') as HTMLInputElement
const escribir = (v: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(campo(), v)
  campo().dispatchEvent(new Event('input', { bubbles: true }))
})
const enter = async () => {
  await act(async () => { campo().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })) })
  await respirar()
}
const escanear = async (v: string) => { await escribir(v); await enter() }
const boton = (t: string) => [...document.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') || [...b.querySelectorAll('span')].map((x) => x.textContent).join('') || b.textContent || '').startsWith(t)) as HTMLButtonElement
const clic = async (t: string) => { await act(async () => boton(t).click()); await respirar() }
const ultima = () => pdf.buildEtiquetasPdf.mock.calls.at(-1) as unknown as [unknown[], string, { precioDe: (v: unknown) => number }]

describe('escanear', () => {
  it('🔑 imprime directo UNA, precio + formas de pago, al precio de Areben Gestión, y deja el campo listo', async () => {
    await montar()
    await escanear('RTO0001NG')
    const [labels, modo, ctx] = ultima()
    expect(modo).toBe('loc')
    expect(labels).toMatchObject([{ id: '1_1' }, { __fp: true }])
    expect(ctx.precioDe(VARS[0])).toBe(15990)
    expect(pdf.imprimirPdf).toHaveBeenCalledTimes(1)
    expect(campo().value).toBe('')
    expect(document.body.textContent).toContain('Enviado a imprimir: TOP ZOE · Negro')
  })
  it('en oferta sale la de precio rebajado', async () => {
    await montar()
    await escanear('779002')
    expect(ultima()[1]).toBe('promo')
  })
  it('sin «Formas de pago» sale sólo la de precio', async () => {
    await montar()
    await clic('Formas de pago')
    await escanear('RTO0001NG')
    expect(ultima()[0]).toHaveLength(1)
  })
  it('«Información de producto»: la de código de barras, sin formas de pago', async () => {
    await montar()
    await clic('Información de producto')
    expect(boton('Formas de pago').disabled).toBe(true)
    await escanear('RTO0001NG')
    expect(ultima()[1]).toBe('dep')
    expect(ultima()[0]).toHaveLength(1)
  })
  it('🔴 un código que ⛔ existe y un producto sin precio ⛔ imprimen, y lo dicen', async () => {
    await montar()
    await escanear('000999')
    expect(document.body.textContent).toContain('Ningún producto coincide con «000999»')
    await escanear('779003')
    expect(document.body.textContent).toContain('no tiene precio. No se imprime.')
    expect(pdf.imprimirPdf).not.toHaveBeenCalled()
  })
  it('🔑 lo escaneado antes de que lleguen los precios espera y sale cuando llegan', async () => {
    let llegar!: (r: Resp) => void
    red.minorista = new Promise<Resp>((ok) => { llegar = ok })
    await montar()
    await escanear('RTO0001NG')
    expect(document.body.textContent).toContain('Cargando los precios…')
    expect(pdf.imprimirPdf).not.toHaveBeenCalled()
    await act(async () => { llegar({ ok: true, body: { ok: true, precios: [{ pid: '1', local: 14990, online: 14990 }] } }) })
    await act(async () => { await new Promise((r) => setTimeout(r, 250)) })
    await respirar()
    expect(pdf.imprimirPdf).toHaveBeenCalledTimes(1)
    expect(ultima()[2].precioDe(VARS[0])).toBe(14990)
  })
  it('🔴 si ⛔ se pudieron leer los precios ⛔ sale la de precio; la de información sí', async () => {
    red.minorista = { ok: false, body: { error: 'sin conexión' } }
    await montar()
    await escanear('RTO0001NG')
    expect(pdf.imprimirPdf).not.toHaveBeenCalled()
    expect(document.body.textContent).toContain('No se imprime hasta resolverlo.')
    await clic('Información de producto')
    await escanear('RTO0001NG')
    expect(pdf.imprimirPdf).toHaveBeenCalledTimes(1)
  })
  it('🔑 en una campaña por prenda sale la completa, con su precio y su rótulo', async () => {
    campania = 'l1'
    await montar(); await respirar()
    await escanear('RTO0001NG')
    const [labels, modo, ctx] = ultima()
    expect(modo).toBe('promo')
    expect(labels).toMatchObject([{ id: '1_1' }, { __fp: true }])
    expect(ctx).toMatchObject({ rotuloPromo: { izq: 'OFERTAS' } })
    expect(ctx.precioDe(VARS[0])).toBe(9990)
  })
})

describe('«Bolsa», en el rollo de 80 mm', () => {
  const claves = () => papel.paginas.map((p) => p.ops.find((o) => o.k === 'barras')?.codigo)
  beforeEach(() => { papel.paginas = [] })
  it('🔑 escanear cualquier color imprime UNA con el código de producto, sin formas de pago; y aunque ⛔ haya precios', async () => {
    red.minorista = { ok: false, body: { error: 'sin conexión' } }
    await montar()
    await clic('Bolsa')
    expect(boton('Formas de pago').disabled).toBe(true)
    await escanear('RTO0001BL')
    // La primera vez carga el generador de barras.
    await act(async () => { await vi.waitFor(() => expect(pdf.imprimirPdf).toHaveBeenCalledWith({ rollo: true })) })
    expect(claves()).toEqual(['RTO-0001'])
    expect(pdf.buildEtiquetasPdf).not.toHaveBeenCalled()
    expect(document.body.textContent).toContain('Enviado a imprimir: bolsa RTO-0001 · TOP ZOE')
  })
  it('🔑 escanear la etiqueta de una bolsa la reimprime, también con el lector en castellano; con «Precio» ⛔', async () => {
    await montar()
    await escanear('RTO-0001')
    expect(pdf.imprimirPdf).not.toHaveBeenCalled()
    await clic('Bolsa')
    await escanear('RTO-0001'); await escanear("RTO'0001")
    expect(pdf.imprimirPdf).toHaveBeenCalledTimes(2)
  })
  it('por nombre sale una fila por producto, ⛔ una por color, con su cantidad', async () => {
    await montar()
    await clic('Bolsa')
    await escribir('zoe')
    expect([...document.querySelectorAll('button')].filter((b) => (b.getAttribute('aria-label') || '').startsWith('Imprimir «'))).toHaveLength(1)
    await clic('Uno más: «TOP ZOE»')
    await clic('Imprimir «TOP ZOE»')
    expect(claves()).toEqual(['RTO-0001', 'RTO-0001'])
  })
  it('el código baja de cuerpo hasta entrar en un renglón, y la hoja ⛔ es más baja que ancha', async () => {
    const { armarBolsa80 } = await import('@/lib/etiquetas/bolsa80')
    const p = armarBolsa80({ clave: 'STU-REM-0001', nombre: 'x' }, (t, tam) => (tam > 30 ? [t, t] : [t]))
    expect(p.ops[0]).toMatchObject({ txt: 'STU-REM-0001', tam: 30 })
    expect(p.alto).toBeGreaterThan(80)
  })
})

describe('buscar por nombre', () => {
  it('Enter ⛔ imprime; se elige la cantidad y se aprieta «Imprimir»', async () => {
    await montar()
    await escribir('zoe bl'); await enter()
    expect(pdf.imprimirPdf).not.toHaveBeenCalled()
    await escribir('zoe blanco')
    await clic('Uno más: «TOP ZOE · Blanco»')
    await clic('Imprimir «TOP ZOE · Blanco»')
    expect(ultima()[0]).toMatchObject([{ id: '1_2' }, { __fp: true }, { id: '1_2' }, { __fp: true }])
    expect(pdf.imprimirPdf).toHaveBeenCalledTimes(1)
    expect(document.body.textContent).toContain('TOP ZOE · Blanco ×2')
  })
  it('una letra suelta es el talle; sin tildes; y avisa si hay más', () => {
    expect(buscarRapida(VARS, 'mini m').lista.map((v) => v.id)).toEqual(['2_1'])
    expect(buscarRapida(VARS, 'mini s').lista).toEqual([])
    expect(buscarRapida(VARS, 'tóp').lista).toHaveLength(2)
    expect(buscarRapida(VARS, 'top', 1)).toMatchObject({ mas: true, lista: [{ id: '1_1' }] })
  })
})
