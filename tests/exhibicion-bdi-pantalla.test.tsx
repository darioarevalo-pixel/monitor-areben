// @vitest-environment jsdom
/** La pantalla de Exhibición (BDI): qué se ve con cada permiso, qué se manda y que los escaneos van en orden. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { ParedBdi } from '@/lib/exhibicion-bdi/cliente'

const m = vi.hoisted(() => ({ api: vi.fn(), marca: 'bdi' }))
vi.mock('@/lib/api-fetch', () => ({ apiFetch: m.api }))
vi.mock('@/components/SesionProvider', () => ({ useSesion: () => ({ marca: m.marca }), usePerfilOpcional: () => null }))
vi.mock('@/components/layout/acciones', () => ({ HeaderAcciones: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }))
vi.mock('@/components/productos/useTnImages', () => ({ useTnPromo: () => null }))
vi.mock('@/lib/sonido', () => ({ avisar: () => {}, prepararSonido: () => {} }))
import { ToastProvider } from '@/components/ui'
import { ExhibicionBdi } from '@/components/exhibicion-bdi/ExhibicionBdi'
import { LUGARES } from '@/lib/exhibicion-bdi/reglas.core.js'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const diseno = (id: number, nombre: string, total: number, nueva = false) => ({
  id, nombre, color: 'Rosas', estilo: `e${id}`, nueva, importada: true, n30: 10, total, venta30: 5, celulares: 1,
  v: [{ t: 1, celular: 'iPhone 18 Pro Max', sku: `F${id}`, barcode: `B${id}`, dep: total, libre: total, loc: 3, exh: 1, v30: 2 }],
})
const pared = (x: Partial<ParedBdi> = {}): ParedBdi => ({
  lugares: LUGARES.map((lugar) => ({ lugar, funda: lugar === 'A2' ? null : { p: lugar === 'A1' ? 1 : 2, t: 1 } })),
  cambios: [], recientes: [], retiradas: [], proximas: ['A3'],
  propuestas: [{ lugar: 'A1', sale: { p: 1, t: 1 }, entra: { p: 3, t: 1 }, motivo: 'diseno' }],
  disenos: [diseno(1, 'VIPER', 12), diseno(2, 'BOTANIC', 300, true), diseno(3, 'GUM', 200)],
  stockMinimo: 50, coleccion: 'Summer Trip', activa: true, leidoEn: '', puede: { editar: true }, ...x,
})

let div: HTMLElement, root: Root, base: ParedBdi, enviados: Record<string, unknown>[], responder: (b: Record<string, unknown>) => unknown
const contestar = (d: unknown, status = 200) => ({ ok: status < 400, status, json: async () => d })
const esperar = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)) })
const boton = (t: string) => [...document.querySelectorAll('button')].filter((b) => b.textContent?.trim() === t || b.getAttribute('aria-label') === t).at(-1) as HTMLButtonElement | undefined
const tocar = async (t: string) => { const b = boton(t); expect(b, `falta el botón «${t}»`).toBeTruthy(); act(() => b!.click()); await esperar() }
async function abrir(x: Partial<ParedBdi> = {}) {
  base = pared(x)
  act(() => root.render(<ToastProvider><ExhibicionBdi /></ToastProvider>))
  await esperar()
}
beforeEach(() => {
  m.marca = 'bdi'; enviados = []; responder = () => contestar({ ok: true })
  m.api.mockReset().mockImplementation(async (_: string, init?: { body?: string }) => {
    if (!init?.body) return contestar({ ok: true, ...base })
    const b = JSON.parse(init.body); enviados.push(b); return responder(b)
  })
  div = document.createElement('div'); document.body.append(div); root = createRoot(div)
})
afterEach(() => { act(() => root.unmount()); div.remove() })

describe('Exhibición (BDI)', () => {
  it('muestra los 151 lugares, la ficha del primero y lo que se propone', async () => {
    await abrir()
    expect(div.querySelectorAll('button[aria-pressed][aria-label]')).toHaveLength(151)
    expect(div.textContent).toContain('Pared (151)')
    expect(div.textContent).toContain('Cambios (1)')
    expect(div.textContent).toContain('Diseño con stock bajo')
    expect(div.textContent).toContain('GUM')
    await tocar('A3 BOTANIC iPhone 18 Pro Max')
    expect(div.textContent).toContain('Stock bajo en 2 semanas')
  })
  it('manda a Reposición exactamente lo que se ve', async () => {
    await abrir(); await tocar('Cambios (1)'); await tocar('Enviar a Reposición (1)')
    expect(enviados).toEqual([{ recurso: 'exhibicion-bdi', accion: 'enviar', cambios: [{ lugar: 'A1', p: 3, t: 1 }] }])
  })
  it('un lugar vacío: se elige la funda, y ⛔ se ofrece un diseño sin stock suficiente', async () => {
    await abrir(); await tocar('A2 Vacío'); await tocar('Elegir funda')
    const opciones = [...document.querySelectorAll('select')[0].options].map((o) => o.textContent)
    expect(opciones.join()).toContain('GUM'); expect(opciones.join()).not.toContain('VIPER')
    // BOTANIC ya ocupa más de 4 lugares.
    expect(opciones.join()).not.toContain('BOTANIC')
    // El diálogo va afuera de la pantalla: «Guardar» es el suyo.
    await tocar('Guardar')
    expect(enviados[0]).toMatchObject({ accion: 'elegir', cambios: [{ lugar: 'A2', p: 3, t: 1 }] })
  })
  it('sin «editar»: ni elegir, ni enviar, ni ajustar, ni configurar', async () => {
    await abrir({ puede: { editar: false } })
    for (const t of ['Cambiar funda', 'Nuevo ajuste', 'Configurar']) expect(boton(t)).toBeUndefined()
    await tocar('Cambios (1)')
    expect(boton('Enviar a Reposición (1)')).toBeUndefined(); expect(boton('Cambiar funda')).toBeUndefined()
  })
  it('con la ubicación apagada lo dice y ⛔ deja enviar', async () => {
    await abrir({ activa: false }); await tocar('Cambios (1)')
    expect(div.textContent).toContain('no está activa'); expect(boton('Enviar a Reposición (1)')!.disabled).toBe(true)
  })
  it('dos escaneos seguidos van de a uno y en orden; un error se lee', async () => {
    await abrir({ propuestas: [], cambios: [{ id: 'c1', lugar: 'A1', sale: { p: 1, t: 1 }, entra: { p: 3, t: 1 }, motivo: 'diseno', estado: 'preparada', exhibidoEn: null }] })
    await tocar('Cambios (1)')
    expect(div.textContent).toContain('Retirar')
    const sueltos: ((v: unknown) => void)[] = []
    responder = () => new Promise((r) => sueltos.push(r))
    const caja = document.querySelector('input[aria-label="Escaneá la funda"]') as HTMLInputElement
    const escanear = (t: string) => act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(caja, t)
      caja.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const enter = () => act(() => caja.form!.requestSubmit())
    escanear('B1'); enter(); expect(caja.value).toBe('')
    escanear('B3'); enter(); await esperar()
    expect(enviados.map((e) => e.codigo)).toEqual(['B1'])
    sueltos[0](contestar({ ok: true, accion: 'retirar', id: 'c1', lugar: 'A1', nombre: 'VIPER' })); await esperar()
    expect(div.textContent).toContain('A1 · VIPER retirada.')
    expect(enviados.map((e) => e.codigo)).toEqual(['B1', 'B3'])
    sueltos[1](contestar({ error: 'En A1 va GUM.' }, 409)); await esperar()
    expect(div.textContent).toContain('En A1 va GUM.')
  })
  it('las retiradas ⛔ se transfieren sin elegir el destino', async () => {
    await abrir({ propuestas: [], retiradas: [{ id: 'c1', lugar: 'A1', sale: { p: 1, t: 1 }, entra: null, motivo: 'diseno', estado: 'exhibida', exhibidoEn: '' }] })
    await tocar('Cambios (0)'); await tocar('Transferir retiradas (1)')
    expect(boton('Transferir')!.disabled).toBe(true)
    const s = document.querySelector('select')!
    act(() => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(s, 'local'); s.dispatchEvent(new Event('change', { bubbles: true })) })
    responder = () => contestar({ ok: true, numero: 9, unidades: 1, recibida: true })
    await tocar('Transferir')
    expect(enviados).toEqual([{ recurso: 'exhibicion-bdi', accion: 'transferir', destino: 'local' }])
  })
  it('si falla la lectura lo dice; en otra marca ⛔ pide nada', async () => {
    m.api.mockResolvedValue(contestar({ error: 'Todavía no disponible.' }, 409))
    await abrir(); expect(div.textContent).toContain('Todavía no disponible.')
    m.api.mockClear(); m.marca = 'zattia'; await abrir()
    expect(div.textContent).toContain('es de BDI'); expect(m.api).not.toHaveBeenCalled()
  })
})
