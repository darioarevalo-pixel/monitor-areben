// @vitest-environment jsdom
/**
 * Compras en Flores, el proceso entero (Bruno, 30-dic-2026: «habría que probar todo el proceso»): Compra sugerida → la compra →
 * sacar, sumar y repartir → pagos y factura → guardar → editar. Monta la pantalla de verdad; ⛔ sale nada a la red.
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { almacenMemoria, usarAlmacen } from '@/lib/almacen'
import { conCostos, conProductos } from '@/lib/compra-sugerida/lista'
import type { Compra } from '@/lib/compras-flores/tipos'

const variante = (n: string) => ({ n, st: 0, v7: 0, v30: 0, v90: 0 })
const subidas: Compra[] = []
let guardadas: Compra[] = []

vi.mock('@/components/SesionProvider', () => ({ useSesion: () => ({ perfil: { name: 'Bruno', admin: true } }) }))
vi.mock('@/lib/imagenes', () => ({ achicarADataUrl: vi.fn(), borrarDeBlob: vi.fn() }))
vi.mock('@/lib/compra-sugerida/core', async (importar) => ({
  ...(await importar<object>()),
  // La cuenta de cuánto pedir tiene su propia prueba: acá siempre sugiere 3 de cada variante.
  sugerir: (g: { variantes: { n: string }[] }) => ({
    ...g, st: 0, motivo: '', unidades: 3 * g.variantes.length, falta: 3 * g.variantes.length, nivel: null, lista: 'sin', opciones: null,
    variantes: g.variantes.map((v) => ({ ...v, camino: 0, dias: 7, necesita: 3, pedir: 3, falta: 3, respuesta: null, nivel: null })),
  }),
}))
vi.mock('@/lib/compras-flores/cliente', () => {
  const p = (id: string, nombre: string, costo: number, vs: string[]) => ({
    id, nombre, codigo: null, sku: null, jean: false, base: '30', evento: false, oferta: 0, reciente: false, fuera: null, v7: 1, v30: 5, v90: 9, sem: 1, gana: false,
    ganador: false, lanzamiento: null, ultimaVenta: null, reingreso: null, ingresos: [], costo, variantes: vs.map(variante),
  })
  const enLista = (id: string, nombre: string, costo: number) => ({ id, nombre, codigo: null, sku: null, v30: 5, stock: 0, costo, variantes: [], fotos: [] })
  const prov = (n: string, nombre: string, productos: unknown[]) => ({ clave: `erp:${n}`, nombre, erp_id: n, local_id: null, whatsapp: null, v30: 5, stock: 0, productos })
  return {
    leerCompras: async () => guardadas,
    leerProveedores: async () => [prov('1', 'CONTAMINA BY LATTE CHIC', [enLista('10', 'TOP A', 1000), enLista('20', 'TOP B', 500)]), prov('2', 'OTRO', [enLista('30', 'FALDA', 700)])],
    leerSugerida: async () => ({ ritmos: { 'CONTAMINA BY LATTE CHIC': [p('10', 'TOP A', 1000, ['NEGRO', 'BLANCO']), p('20', 'TOP B', 500, ['NEGRO'])] }, respuestas: [], reglas: {} }),
    subirCompra: async (c: Compra) => { subidas.push(c); return c },
    guardarRespuesta: vi.fn(), guardarReglas: vi.fn(), eliminarCompra: vi.fn(), crearProveedor: vi.fn(),
  }
})

let raiz: Root
let caja: HTMLDivElement
const espera = (ms = 0) => act(async () => { await new Promise((r) => setTimeout(r, ms)) })
const texto = () => caja.textContent ?? ''
const boton = (t: string | RegExp) => {
  const b = [...caja.querySelectorAll('button')].find((x) => {
    const n = x.getAttribute('aria-label') ?? x.textContent?.trim() ?? ''
    return typeof t === 'string' ? n === t : t.test(n)
  })
  if (!b) throw new Error(`sin botón ${t} en: ${texto().slice(0, 600)}`)
  return b
}
const tocar = async (t: string | RegExp) => { await act(async () => { boton(t).click() }); await espera(15) }
const hay = (t: string | RegExp) => { try { boton(t); return true } catch { return false } }
const campo = (rotulo: string) => [...caja.querySelectorAll('label')].find((l) => l.querySelector('span')?.textContent === rotulo)!.querySelector('input')!
const escribir = async (i: HTMLInputElement, v: string) => {
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(i, v); i.dispatchEvent(new Event('input', { bubbles: true })) })
  await espera(5)
}
const total = () => campo('Total de la compra').value.replace(/\D/g, '')

async function abrir() {
  const { ComprasFlores } = await import('@/components/compras-flores/ComprasFlores')
  const { ToastProvider, ConfirmProvider } = await import('@/components/ui')
  await act(async () => { raiz.render(<ToastProvider><ConfirmProvider><ComprasFlores /></ConfirmProvider></ToastProvider>) })
  await espera(40)
}
/** Nueva compra a CONTAMINA y adentro de Compra sugerida. */
async function hastaSugerida() {
  await tocar('+ Nueva compra')
  await tocar(/^CONTAMINA/)
  await tocar('Compra sugerida')
}

beforeEach(() => {
  ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  Element.prototype.scrollTo = (() => {}) as never
  usarAlmacen(almacenMemoria())
  subidas.length = 0
  guardadas = []
  window.history.replaceState(null, '', '/compras-flores')
  caja = document.body.appendChild(document.createElement('div'))
  raiz = createRoot(caja)
})
afterEach(async () => { await act(async () => raiz.unmount()); caja.remove(); usarAlmacen(null) })

describe('Compras en Flores, de punta a punta', () => {
  it('🔴 cambiar la cantidad y tocar «Llevar» lo agrega, ⛔ lo saca; «Sacar» lo saca', async () => {
    await abrir(); await hastaSugerida()
    await tocar(/^TOP A/)
    await tocar(/más.*NEGRO|NEGRO.*más/i)
    await tocar(/Llevar · 7 u\./)
    expect(texto()).toContain('Para llevar: 1 producto · 7 u.')
    await tocar(/^TOP A/)
    await tocar('Sacar')
    expect(texto()).not.toContain('Para llevar')
    expect(hay(/^Llevar · 6 u\./)).toBe(true)
  })

  it('el total sigue a los productos: al pasarlos, al sacar uno y al volver a Compra sugerida', async () => {
    await abrir(); await hastaSugerida()
    await tocar(/^TOP A/); await tocar(/^Llevar · 6/)
    await tocar(/^TOP B/); await tocar(/^Llevar · 3/)
    await tocar('Volver a la compra')
    expect(total()).toBe('7500')
    await tocar('Sacar TOP B de la compra')
    expect(total()).toBe('6000')
    await tocar('Compra sugerida')
    expect(texto()).toContain('Para llevar: 1 producto · 6 u.')
    await tocar('Volver a la compra')
    expect(total()).toBe('6000')
  })

  it('un total escrito a mano ⛔ se toca', async () => {
    await abrir(); await hastaSugerida()
    await tocar(/^TOP A/); await tocar(/^Llevar · 6/)
    await tocar('Volver a la compra')
    await escribir(campo('Total de la compra'), '5500')
    await tocar('Sacar TOP A de la compra')
    expect(total()).toBe('5500')
  })

  it('pagos y factura, guarda, y al editarla el total vuelve a seguir', async () => {
    await abrir(); await hastaSugerida()
    await tocar(/^TOP A/); await tocar(/^Llevar · 6/)
    await tocar(/^TOP B/); await tocar(/^Llevar · 3/)
    await tocar('Volver a la compra')
    await tocar('Transferencia')
    await escribir(campo('Efectivo'), '2000')
    await tocar('50%'); await tocar('Pendiente'); await tocar('Guardar compra')
    await espera(60)
    expect(subidas).toHaveLength(1)
    expect(subidas[0]).toMatchObject({ proveedor: 'CONTAMINA BY LATTE CHIC', total: 7500, factura_valor: 50, factura_estado: 'pendiente', pagos: [{ medio: 'Efectivo', monto: 2000 }, { medio: 'Transferencia', monto: 5500 }] })
    expect(subidas[0].productos.map((p) => p.cantidades)).toEqual(expect.arrayContaining([{ NEGRO: 3, BLANCO: 3 }, { NEGRO: 3 }]))

    // El servidor la devuelve sin el costo.
    await act(async () => raiz.unmount())
    usarAlmacen(almacenMemoria())
    guardadas = [{ ...subidas[0], productos: subidas[0].productos.map(({ costo: _, ...p }) => p) }]
    raiz = createRoot(caja)
    await abrir()
    await tocar(/CONTAMINA/); await tocar(/^Editar/)
    await tocar('Sacar TOP B de la compra')
    expect(total()).toBe('6000')
    expect(campo('Transferencia').value.replace(/\D/g, '')).toBe('4000')
  })

  it('cambiar de proveedor vacía los productos y su total', async () => {
    await abrir(); await hastaSugerida()
    await tocar(/^TOP A/); await tocar(/^Llevar · 6/)
    await tocar('Volver a la compra')
    await tocar('Cambiar proveedor'); await tocar(/^OTRO/)
    expect(total()).toBe('')
  })
})

describe('el total de la compra', () => {
  const f = { total: 3000, pagos: [{ medio: 'Efectivo', monto: 3000 }], productos: [{ id: '1', nombre: 'A', foto: null, costo: 1000, cantidades: { U: 3 } }] } as unknown as Compra
  it('sin productos queda en cero', () => expect(conProductos(f, [])).toMatchObject({ total: 0, pagos: [{ monto: 0 }] }))
  it('sin el costo guardado, toma el de hoy', () => {
    const sin = { ...f, productos: [{ id: '1', nombre: 'A', foto: null, cantidades: { U: 3 } }] } as unknown as Compra
    expect(conProductos(conCostos(sin, () => 1000), []).total).toBe(0)
    expect(conProductos(conCostos(sin, () => 1200), []).total).toBe(3000)
  })
})
