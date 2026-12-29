// @vitest-environment jsdom
// Exhibición en la preparación y en la lista de BDI (Bruno, 23-dic-2026), como la maqueta aprobada.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

beforeAll(() => { ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true })
const R1 = 'aaaaaaaa-0000-4000-8000-000000000001', R2 = 'aaaaaaaa-0000-4000-8000-000000000002'
const pdf = { buildEtiquetasPdf: vi.fn(async () => ({})), buildLibrePdf: vi.fn(), buildPedidoPdf: vi.fn(), buildUbicacionPdf: vi.fn(async (p: unknown) => ({ p })), imprimirPdf: vi.fn() }
const api = vi.hoisted(() => ({ cambios: [] as unknown[], activa: true, enviados: [] as Record<string, unknown>[] }))
vi.mock('@/lib/etiquetas/pdf', () => pdf)
vi.mock('@/lib/api-fetch', () => ({
  apiFetch: async (url: string, init?: { body?: string }) => {
    if (init?.body) api.enviados.push(JSON.parse(init.body))
    if (String(url).includes('action=exhibicion')) return new Response(JSON.stringify({ ok: true, activa: api.activa, cambios: api.cambios }))
    return new Response(JSON.stringify({ ok: true, armados: [], prendas: [], noLeidas: 0, pedidos: [], vivos: {}, pedido: null, armado: null }))
  },
}))
vi.mock('@/lib/sonido', () => ({ avisar: () => {}, prepararSonido: () => {} }))
vi.mock('@/components/SesionProvider', () => ({ useSesion: () => ({ marca: 'bdi', perfil: { name: 'bruno', admin: true }, setMarca: () => {} }) }))
vi.mock('@/lib/alertas/cliente', () => ({ leerNoEncontrados: async () => ({}) }))
vi.mock('@/components/productos/useTnImages', () => ({ useTnPromo: () => null }))
vi.mock('@/components/productos/BotonRecargar', () => ({ useRecargarDatos: () => ({ recargar: async () => {}, cargando: false }) }))
vi.mock('@/components/etiquetas/useEtiquetasTn', () => ({ useEtiquetasTn: () => ({ tnProducts: [], tnIdx: {}, cargando: false, leidoEn: 0, refrescar: async () => {} }) }))
vi.mock('@/lib/reposicion/cfg', async (orig) => ({ ...(await orig<object>()), leerRepoConfig: async () => (await import('@/lib/reposicion/tipos')).repoCfgDefault() }))
const FILA = (pid: number, name: string, sid: number, size: string, store: string, n: number) => ({ product_id: pid, product_name: name, size_id: sid, size_name: size, sku: `F-${pid}-${sid}`, barcode: `F${sid}`, available_quantity: n, store_name: store })
vi.mock('@/lib/reposicion/cliente', async (orig) => ({
  ...(await orig<object>()),
  leerReposicionErp: async () => ({ inventario: ['Local', 'Deposito minorista', 'Deposito'].flatMap((s) => [FILA(2, 'BLOOM CASE', 21, 'iPhone 18 Pro Max', s, s === 'Local' ? 9 : 53)]), ventas: {}, leidoEn: new Date() }),
}))
const { ArmadoLector } = await import('@/components/reposicion/ArmadoLector')
const { ReposicionZattia } = await import('@/components/reposicion/ReposicionZattia')
const { ToastProvider } = await import('@/components/ui/Toast')
const { ConfirmProvider } = await import('@/components/ui')

let host: HTMLDivElement, root: Root | null = null
const vuelta = () => act(async () => { await new Promise((r) => setTimeout(r, 10)) })
const texto = () => document.body.textContent ?? ''
const boton = (t: string) => [...document.querySelectorAll('button')].find((b) => b.textContent!.trim() === t)
const click = async (t: string) => { expect(boton(t), t).toBeTruthy(); await act(async () => boton(t)!.click()); await vuelta() }
const escribir = async (el: HTMLInputElement, v: string) => { await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })) }); await vuelta() }
const campo = (aria: string) => document.querySelector<HTMLInputElement>(`input[aria-label="${aria}"]`)!
async function montar(nodo: React.ReactNode) {
  if (root) await act(async () => root!.unmount())
  document.body.innerHTML = ''
  localStorage.clear(); sessionStorage.clear(); vi.clearAllMocks(); api.enviados.length = 0
  host = document.createElement('div'); document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => root!.render(<ToastProvider><ConfirmProvider>{nodo}</ConfirmProvider></ToastProvider>))
  await vuelta()
}

describe('la preparación', () => {
  const l = { pid: '2', sid: '21', sku: 'F-2', barcode: 'F21', name: 'BLOOM CASE', size: 'iPhone 18 Pro Max', cant: 1, exhibir: false }
  const armado = { id: 'ra', linea: 'bdi', sentido: 'llevar', fecha: '2026-12-24', persona: 'dep', estado: 'en_curso', escaneos: {}, faltantes: {}, transfer: null, error: null, creado_en: '2026-12-24T10:00:00Z', actualizado_en: '2026-12-24T10:00:00Z', cerrado_en: null,
    pedido: [{ ...l, vid: '2_21' }, { ...l, vid: `2_21_${R1}`, exhib: { ref: R1, lugar: 'H1', etiqueta: '' } }, { ...l, vid: `2_21_${R2}`, exhib: { ref: R2, lugar: '', etiqueta: '' } }] }
  const escanear = async () => { const i = document.querySelector<HTMLInputElement>('input[name="codigo-prenda"]')!; await act(async () => { i.value = 'F21'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })) }); await vuelta() }
  const lugares = () => pdf.buildUbicacionPdf.mock.calls.map((c) => (c[0] as { lugar: string }).lugar)
  beforeEach(() => montar(<ArmadoLector armado={armado as never} inv={[]} allProductos={[]} campaniaEtiqueta={null} escaneo="origen" orden="grupo" onOrden={() => {}} fotoDe={() => null} onSalir={() => {}} onTerminado={() => {}} />))

  it('primero la del Local, después las de la pared; la etiqueta sale sola y si cambia el lugar se pide de nuevo', async () => {
    expect(texto()).toContain('Depósito → Local y Exhibición')
    await escanear()
    expect(lugares()).toEqual([])
    await escanear()
    expect(lugares()).toEqual(['H1'])
    expect(pdf.imprimirPdf).toHaveBeenCalledTimes(1)
    expect(texto()).toContain('→ H1')
    await escanear() // la segunda ⛔ tiene lugar
    expect(lugares()).toEqual(['H1'])
    await click('Finalizar')
    expect(texto()).toContain('Falta el lugar de BLOOM CASE')
    // Quedó abierta «Completas»: se escribe el lugar ahí y se imprime.
    const sinLugar = [...document.querySelectorAll<HTMLInputElement>('input[aria-label^="Lugar de BLOOM"]')].find((i) => !i.value)!
    await escribir(sinLugar, 'a2')
    await click('Finalizar')
    expect(texto()).toMatch(/Falta la etiqueta de ubicación de BLOOM CASE.*A2/)
    await click('Imprimir etiqueta')
    expect(lugares()).toEqual(['H1', 'A2'])
    await click('Finalizar')
    expect(texto()).toContain('al Local y a Exhibición')
  })
})

describe('nada apareció (Bruno 29-dic-2026)', () => {
  it('🔑 con 0 escaneados se finaliza, se marca todo «No encontradas» y se cierra', async () => {
    const l = { pid: '2', sku: 'F-2', barcode: 'F21', name: 'BLOOM CASE', size: 'M', cant: 1, exhibir: false }
    const armado = { id: 'rb', linea: 'zattia', sentido: 'llevar', fecha: '2026-12-29', persona: 'dep', estado: 'en_curso', escaneos: {}, faltantes: {}, transfer: null, error: null, creado_en: '2026-12-29T10:00:00Z', actualizado_en: '2026-12-29T10:00:00Z', cerrado_en: null,
      pedido: [{ ...l, sid: '21', vid: '2_21' }, { ...l, sid: '22', vid: '2_22' }] }
    await montar(<ArmadoLector armado={armado as never} inv={[]} allProductos={[]} campaniaEtiqueta={null} escaneo="origen" orden="grupo" onOrden={() => {}} fotoDe={() => null} onSalir={() => {}} onTerminado={() => {}} />)
    expect(boton('Finalizar')!.disabled).toBe(false)
    await click('Finalizar')
    expect(boton('Cerrar preparación')!.disabled).toBe(true)
    await click('Pendientes')
    expect(boton('Cerrar preparación')!.disabled).toBe(true)
    await click('No encontradas')
    expect(boton('Cerrar preparación')!.disabled).toBe(false)
    await click('Cerrar preparación')
    expect(api.enviados.find((x) => x.action === 'transferir')).toMatchObject({ escaneos: {}, faltantes: { '2_21': 'no-estaba', '2_22': 'no-estaba' } })
    expect(texto()).toContain('No se transfirió ningún producto. No encontrados: 2.')
  })
})

describe('la lista', () => {
  const abrir = () => montar(<ReposicionZattia allProductos={[]} />)
  beforeEach(() => { api.cambios = []; api.activa = true })

  it('apagada ⛔ hay botón; prendida, se abre, se busca, se pone el lugar y viaja en el pedido', async () => {
    api.activa = false
    await abrir()
    expect(boton('Exhibición')).toBeUndefined()
    api.activa = true
    await abrir()
    await click('Exhibición')
    expect(boton('Exhibición')).toBeUndefined()
    await escribir(campo('Buscar funda para exhibir'), 'zzz')
    expect(texto()).toContain('Ninguna funda coincide con «zzz».')
    for (const _ of [1, 2]) {
      await escribir(campo('Buscar funda para exhibir'), 'bloom')
      await act(async () => document.querySelector<HTMLButtonElement>('button[aria-label^="Agregar BLOOM CASE"]')!.click())
      await vuelta()
    }
    const campos = () => [...document.querySelectorAll<HTMLInputElement>('input[aria-label^="Lugar de BLOOM"]')]
    expect(campos()).toHaveLength(2)
    await escribir(campos()[0], 'a1'); await escribir(campos()[1], 'a1')
    await click('Enviar a preparar')
    expect(texto()).toContain('El lugar A1 está en dos fundas.')
    expect(api.enviados.some((e) => e.action === 'enviar')).toBe(false)
    await escribir(campos()[1], 'h1')
    await click('Enviar a preparar')
    const env = api.enviados.find((e) => e.action === 'enviar') as { pedido: { exhib?: { lugar: string } }[] }
    expect(env.pedido.map((x) => x.exhib?.lugar)).toEqual(['H1', 'A1'])
  })

  it('lo que mandó Exhibición aparece solo, y sacarlo lo devuelve', async () => {
    api.cambios = [{ id: R1, lugar: 'C3', pid: '2', sid: '21', name: 'BLOOM CASE', size: 'iPhone 18 Pro Max', sku: 'F-2', barcode: 'F21' }]
    await abrir()
    expect(document.querySelector<HTMLInputElement>('input[aria-label^="Lugar de BLOOM"]')!.value).toBe('C3')
    await act(async () => [...document.querySelectorAll('button')].find((b) => /^Sacar/.test(b.getAttribute('aria-label') || b.textContent!))!.click())
    await vuelta()
    expect(api.enviados.find((e) => e.action === 'exhibicion-sacar')).toMatchObject({ cambio: R1 })
    expect(document.querySelector('input[aria-label^="Lugar de BLOOM"]')).toBeNull()
  })
})
