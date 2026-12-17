// @vitest-environment jsdom
/**
 * Recibir varias solicitudes en un mismo escaneo (Tablero 1090, Bruno 17-dic-2026): la regla del reparto y la pantalla entera
 * contra una base de mentira, con guardados que fallan y respuestas que se pierden.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { cerrarRecepcion, escanearVarias, estadoPos, porRecibir, type SolicitudPos } from '@/lib/sesionfotos/pos'
import type { ItemSolicitud, Origen } from '@/lib/sesionfotos/tipos'
import { ConfirmProvider } from '@/components/ui/Confirm'
import { ToastProvider } from '@/components/ui/Toast'
import { SesionFotosPos } from '@/components/sesionfotos/pos/SesionFotosPos'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('@/components/SesionProvider', () => ({ useSesion: () => ({ perfil: { name: 'Lorena', admin: false, funcion: ['administracion'], acceso: {} }, marca: 'zattia' }) }))
vi.mock('@/components/fundas/useDatosMonitor', () => {
  const datos = { allVariantes: [], allProductos: [], allVariantesHuerfanas: [] }
  return { useDatosMonitor: () => ({ datos, linea: 'zattia', setLinea: () => {}, lineas: ['zattia'] }) }
})
vi.mock('@/components/productos/useTnImages', () => ({ useTnImages: () => null }))
vi.mock('next/link', () => ({ default: ({ children }: { children: React.ReactNode }) => <a>{children}</a> }))

const item = (pid: number, origen: Origen = 'local', qty = 1): ItemSolicitud => ({ vid: `${pid}_1`, pid: String(pid), sid: '1', nombre: `P${pid}`, variante: 'M', sku: `SKU-${pid}`, qty, origen })
/** Preparada: todo lo pedido salió a la hora `ts`. */
const sol = (id: string, ts: number, items: ItemSolicitud[]): SolicitudPos => {
  const lados: SolicitudPos['lados'] = {}
  for (const o of ['deposito', 'local'] as Origen[]) {
    const its = items.filter((i) => i.origen === o)
    if (its.length) lados[o] = { cerrada: true, ts, salidas: [{ tanda: 1, ts, docs: [], items: Object.fromEntries(its.map((i) => [i.vid, i.qty])) }] }
  }
  return { id, fecha: '2026-12-17', creado: ts, creadoPor: 'Marketing', descripcion: id, estado: 'preparada', items, verif: Object.fromEntries(items.map((i) => [i.vid, i.qty])), lados } as SolicitudPos
}
// El producto 1 está en las dos. ESTUDIO va primera en la lista, pero INGRESOS salió antes.
const tres = () => [sol('ESTUDIO', 200, [item(1), item(2, 'deposito')]), sol('INGRESOS', 100, [item(1), item(3), item(4)]), sol('OTRA', 300, [item(9)])]
const q = { por: 'Lorena', ts: 1 }
const de = (l: SolicitudPos[], id: string) => l.find((s) => s.id === id)!

describe('escanearVarias: a cuál va', () => {
  it('lo que está en dos va a la que salió primero, el siguiente a la otra, y el tercero es excedente', () => {
    let l = tres().slice(0, 2)
    let r = escanearVarias(l, 'SKU-1', {}, 'deposito', q)
    expect(r.resultado).toMatchObject({ tipo: 'ok', en: { sol: { id: 'INGRESOS' } }, tambien: [{ id: 'ESTUDIO' }] })
    r = escanearVarias((l = r.sols), 'SKU-1', {}, 'local', q)
    expect(r.resultado).toMatchObject({ tipo: 'ok', en: { sol: { id: 'ESTUDIO' } }, tambien: [] })
    l = r.sols
    expect(de(l, 'INGRESOS').destinos).toEqual({ '1_1': ['deposito'] })
    expect(de(l, 'ESTUDIO').destinos).toEqual({ '1_1': ['local'] })
    const tercero = escanearVarias(l, 'SKU-1', {}, 'deposito', q)
    expect(tercero.resultado.tipo).toBe('ya-completo')
    expect(tercero.sols).toBe(l)
  })
  it('lo de una que ⛔ se seleccionó «No está en esta lista»', () => {
    expect(escanearVarias(tres().slice(0, 2), 'SKU-9', {}, 'deposito', q).resultado.tipo).toBe('no-esta')
  })
  it('cada una se cierra sola cuando volvió todo lo suyo', () => {
    let l = tres().slice(0, 2)
    for (const c of ['SKU-1', 'SKU-3']) l = escanearVarias(l, c, {}, 'deposito', q).sols
    const r = escanearVarias(l, 'SKU-4', {}, 'deposito', q)
    expect(r.resultado).toMatchObject({ tipo: 'ok', cerro: true })
    expect(estadoPos(de(r.sols, 'INGRESOS'))).toBe('cerrada')
    expect(estadoPos(de(r.sols, 'ESTUDIO'))).toBe('preparada')
  })
  it('una que se cerró a mano en el medio va al final: primero la que sigue abierta', () => {
    const l = tres().slice(0, 2).map((s) => (s.id === 'INGRESOS' ? (cerrarRecepcion(s, q) as { sol: SolicitudPos }).sol : s))
    const r = escanearVarias(l, 'SKU-1', {}, 'deposito', q)
    expect(r.resultado).toMatchObject({ tipo: 'ok', en: { sol: { id: 'ESTUDIO' } } })
  })
})

// ── la pantalla ──
let base: SolicitudPos[] = []
/** Qué pasa con cada guardado: 'ok', 'falla' (⛔ llega) o 'se-pierde' (llega, pero la respuesta ⛔). */
let guardados: Array<'ok' | 'falla' | 'se-pierde'> = []
let mandados = 0
let root: Root | null = null
let div: HTMLDivElement
const json = (d: unknown) => new Response(JSON.stringify(d), { status: 200, headers: { 'Content-Type': 'application/json' } })

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  base = tres()
  guardados = []
  mandados = 0
  vi.stubGlobal('fetch', async (u: string, o?: RequestInit) => {
    if (!String(u).includes('recurso=solicitudes')) return json({ ok: false })
    if (o?.method !== 'POST') return json({ ok: true, list: structuredClone(base) })
    mandados++
    const como = guardados.shift() ?? 'ok'
    if (como === 'falla') throw new TypeError('Failed to fetch')
    const { solicitud } = JSON.parse(String(o.body))
    base = base.map((s) => (s.id === solicitud.id ? solicitud : s))
    if (como === 'se-pierde') throw new TypeError('Failed to fetch')
    return json({ ok: true })
  })
  div = document.createElement('div')
  document.body.append(div)
})
afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  div.remove()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const esperar = (ms = 700) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
const abrir = async () => {
  const r = (root = createRoot(div))
  await act(async () => r.render(<ToastProvider><ConfirmProvider><SesionFotosPos /></ConfirmProvider></ToastProvider>))
  await esperar(50)
  await tocar('Preparadas 3')
}
const botones = (t: string) => [...document.querySelectorAll('button')].filter((b) => (b.textContent ?? '').replace(/\s+/g, ' ').trim() === t)
const tocar = async (t: string, n = 0) => {
  const b = botones(t)[n]
  if (!b) throw new Error(`⛔ está el botón «${t}»`)
  await act(async () => b.click())
  await esperar(0)
}
const cuadraditos = () => [...document.querySelectorAll<HTMLInputElement>('input[type=checkbox]')]
const escanear = async (code: string) => {
  const i = document.querySelector<HTMLInputElement>('input[placeholder^="Escanear"]')!
  i.value = code
  const e = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
  await act(async () => void i.dispatchEvent(e))
  return e
}
const fila = (id: string) => [...document.querySelectorAll('.sfp-fila')].find((f) => f.textContent?.includes(id))?.textContent ?? ''
const elegirDos = async () => {
  await tocar('Seleccionar varias')
  for (const c of cuadraditos().filter((x) => /INGRESOS|ESTUDIO/.test(x.getAttribute('aria-label') ?? ''))) await act(async () => c.click())
  await tocar('Recibir')
}

describe('Seleccionar varias y recibir', () => {
  it('los cuadraditos aparecen con «Seleccionar varias», «Recibir» al tildar, y «Cancelar» los cierra', async () => {
    await abrir()
    expect(cuadraditos().length).toBe(0)
    expect(botones('Recibir').length).toBe(3)
    await tocar('Seleccionar varias')
    expect(cuadraditos().length).toBe(3)
    expect(botones('Recibir').length).toBe(0)
    await act(async () => cuadraditos()[0].click())
    expect(botones('Recibir').length).toBe(1)
    await tocar('Cancelar')
    expect(cuadraditos().length).toBe(0)
  })

  it('si se deja a la mitad, cada una queda en «Seguir recibiendo» con lo suyo; la que ⛔ se tocó, en «Recibir»', async () => {
    await abrir()
    await elegirDos()
    for (const c of ['SKU-1', 'SKU-1', 'SKU-3']) await escanear(c)
    await tocar('← Volver') // antes de que corra el guardado: lo termina al salir
    await esperar()
    expect(de(base, 'INGRESOS').devuelto).toEqual({ '1_1': 1, '3_1': 1 })
    expect(de(base, 'ESTUDIO').devuelto).toEqual({ '1_1': 1 })
    expect(de(base, 'OTRA').devuelto).toBeUndefined()
    expect(fila('INGRESOS')).toContain('Seguir recibiendo')
    expect(fila('ESTUDIO')).toContain('Seguir recibiendo')
    expect(fila('OTRA')).not.toContain('Seguir recibiendo')
    // Y se sigue desde ahí: entrar otra vez a las dos trae lo escaneado.
    await elegirDos()
    expect(document.body.textContent).toContain('2 de 3 recibidos')
    expect(document.body.textContent).toContain('1 de 2 recibidos')
  })

  it('una respuesta perdida ⛔ suma dos veces, en ninguna de las dos', async () => {
    await abrir()
    await elegirDos()
    guardados = ['ok', 'se-pierde'] // la primera se confirma, la segunda llega pero se pierde la respuesta
    await escanear('SKU-1')
    await escanear('SKU-1')
    await esperar()
    await esperar(21_000)
    expect(mandados).toBeGreaterThanOrEqual(2)
    expect(de(base, 'INGRESOS').devuelto).toEqual({ '1_1': 1 })
    expect(de(base, 'ESTUDIO').devuelto).toEqual({ '1_1': 1 })
    expect(de(base, 'INGRESOS').destinos).toEqual({ '1_1': ['deposito'] })
    expect(document.body.textContent).toContain('✓ Guardado')
  })

  it('«Ver solicitud» guarda antes de abrir: la otra pantalla trae lo escaneado y ⛔ se suma dos veces', async () => {
    await abrir()
    await elegirDos()
    await escanear('SKU-3')
    await tocar('Ver solicitud')
    await esperar()
    expect(de(base, 'INGRESOS').devuelto).toEqual({ '3_1': 1 })
    await escanear('SKU-4')
    await esperar()
    expect(de(base, 'INGRESOS').devuelto).toEqual({ '3_1': 1, '4_1': 1 })
  })

  it('lo que otro recibió mientras tanto ⛔ se pisa', async () => {
    await abrir()
    await elegirDos()
    base = base.map((s) => (s.id === 'INGRESOS' ? { ...s, devuelto: { '4_1': 1 }, destinos: { '4_1': ['local'] } } : s))
    await escanear('SKU-3')
    await esperar()
    expect(de(base, 'INGRESOS').devuelto).toEqual({ '3_1': 1, '4_1': 1 })
    expect(porRecibir(de(base, 'INGRESOS'))).toBe(1)
  })
})

describe('el lector y el guardado, también recibiendo una sola', () => {
  it('el Enter del lector ⛔ sigue de largo: si ⛔, aprieta «Continuar» y el cartel rojo se cierra solo', async () => {
    await abrir()
    await tocar('Recibir')
    const e = await escanear('NO-EXISTE')
    expect(document.querySelector('[role=alertdialog]')).not.toBeNull()
    expect(e.defaultPrevented).toBe(true)
  })

  it('si falla el primer guardado, el reintento manda lo escaneado', async () => {
    await abrir()
    await tocar('Recibir', 1) // la lista va de la más nueva a la más vieja: ESTUDIO es la segunda
    guardados = ['falla']
    await escanear('SKU-2')
    await esperar()
    expect(de(base, 'ESTUDIO').devuelto).toBeUndefined()
    await esperar(21_000)
    expect(de(base, 'ESTUDIO').devuelto).toEqual({ '2_1': 1 })
  })

  it('si falla y se sale, «Recuperar» al volver a entrar manda lo escaneado', async () => {
    await abrir()
    await tocar('Recibir', 1)
    guardados = ['falla', 'falla']
    await escanear('SKU-2')
    await esperar()
    await tocar('← Volver')
    await esperar()
    expect(de(base, 'ESTUDIO').devuelto).toBeUndefined()
    await tocar('Preparadas 3')
    await tocar('Seguir recibiendo')
    expect(document.body.textContent).toContain('Quedaron escaneos sin guardar')
    await tocar('Recuperar')
    await esperar()
    expect(de(base, 'ESTUDIO').devuelto).toEqual({ '2_1': 1 })
  })
})
