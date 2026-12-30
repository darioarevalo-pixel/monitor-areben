// @vitest-environment jsdom
// «Ordenar por: Grupo | Posición» en la preparación (Bruno, 15-dic-2026): los títulos ⛔ se repiten y lo escaneado sigue.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})
vi.mock('@/lib/api-fetch', () => ({ apiFetch: async () => new Response(JSON.stringify({ ok: true })) }))
vi.mock('@/lib/sonido', () => ({ avisar: () => {}, prepararSonido: () => {} }))
vi.mock('@/components/etiquetas/useEtiquetasTn', () => ({ useEtiquetasTn: () => ({ tnProducts: [], tnIdx: {}, cargando: false, leidoEn: 0, refrescar: async () => {} }) }))

const { ArmadoLector } = await import('@/components/reposicion/ArmadoLector')
const { guardarOrden, leerOrden } = await import('@/lib/reposicion/orden')
const { ToastProvider } = await import('@/components/ui/Toast')

const l = (n: number, name: string, ubic: string, paraPedido = 0) => ({ vid: `${n}_1`, pid: String(n), sid: '1', sku: `S-${n}`, barcode: `77900${n}`, name, size: 'S', cant: 2, exhibir: false, ubic, paraPedido })
const base = { id: 'ra1_orden', linea: 'zattia', sentido: 'llevar', fecha: '2026-12-15', persona: 'Lorena', estado: 'en_curso', escaneos: {}, faltantes: {}, transfer: null, error: null, creado_en: '2026-12-15T10:00:00Z', actualizado_en: '2026-12-15T10:00:00Z', cerrado_en: null }
const mezcla = [l(1, 'TOP FUSION', '3-1'), l(2, 'TOP EMBER', '4-3', 1), l(3, 'CORPIÑO JULIET', '5-2')]

let host: HTMLDivElement
function Pantalla({ pedido }: { pedido: unknown[] }) {
  const [orden, setOrden] = useState<'grupo' | 'posicion' | 'variante'>('grupo')
  return (
    <ToastProvider>
      <ArmadoLector armado={{ ...base, pedido } as never} inv={[]} allProductos={[]} campaniaEtiqueta={null} escaneo="origen" orden={orden} onOrden={setOrden} fotoDe={() => null} onSalir={() => {}} onTerminado={() => {}} />
    </ToastProvider>
  )
}
async function montar(pedido: unknown[]) {
  document.body.innerHTML = ''
  localStorage.clear()
  host = document.createElement('div')
  document.body.appendChild(host)
  await act(async () => {
    createRoot(host).render(<Pantalla pedido={pedido} />)
  })
}
const vids = () => [...host.querySelectorAll('[data-renglon]')].map((x) => x.getAttribute('data-renglon'))
/** Los títulos de grupo: el renglón anterior a un producto que ⛔ es un producto. */
const titulos = () => [...host.querySelectorAll('[data-renglon]')].map((x) => x.previousElementSibling).filter((x) => x && !x.hasAttribute('data-renglon')).map((x) => x!.textContent)
const boton = (txt: string) => [...host.querySelectorAll('button')].find((b) => b.textContent === txt)

describe('preparación › Ordenar por', () => {
  beforeEach(() => montar(mezcla))

  it('viene por grupo: un título por grupo, Pedidos primero', () => {
    expect(titulos()).toEqual(['Pedidos', 'Reposición'])
    expect(vids()).toEqual(['2_1', '1_1', '3_1'])
  })

  it('🔑 por posición: sin títulos, en una pasada, y lo escaneado no se pierde', async () => {
    const input = host.querySelector<HTMLInputElement>('input[name="codigo-prenda"]')!
    await act(async () => {
      input.value = '779003'
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
    expect(host.querySelector('[data-renglon="3_1"]')!.textContent).toContain('1/2')
    await act(async () => boton('Posición')!.click())
    expect(titulos()).toEqual([])
    expect(vids()).toEqual(['1_1', '2_1', '3_1'])
    expect(host.querySelector('[data-renglon="3_1"]')!.textContent).toContain('1/2')
    expect(host.querySelector('[data-renglon="2_1"]')!.textContent).toContain('1 para pedido')
  })

  it('después de elegir, el lector sigue listo', async () => {
    await act(async () => boton('Posición')!.click())
    await act(async () => new Promise((r) => setTimeout(r, 5)))
    expect(document.activeElement).toBe(host.querySelector('input[name="codigo-prenda"]'))
  })

  it('🔑 por variante: del S al XL, sin títulos', async () => {
    await montar([{ ...mezcla[0], size: 'L' }, { ...mezcla[1], size: 'M' }, mezcla[2]])
    await act(async () => boton('Variante')!.click())
    expect(titulos()).toEqual([])
    expect(vids()).toEqual(['3_1', '2_1', '1_1'])
  })

  it('con un solo grupo se elige entre Posición y Variante', async () => {
    await montar([mezcla[0], mezcla[2]])
    expect(boton('Grupo')).toBeUndefined()
    expect(boton('Posición')).toBeDefined()
    expect(boton('Variante')).toBeDefined()
  })
})

describe('el orden se recuerda por marca (Bruno 30-dic-2026)', () => {
  beforeEach(() => localStorage.clear())

  it('🔑 elegir en Stunned ⛔ cambia Zattia ni BDI', () => {
    guardarOrden('zattia', 'posicion')
    guardarOrden('stunned', 'variante')
    expect((['zattia', 'stunned', 'bdi'] as const).map(leerOrden)).toEqual(['posicion', 'variante', 'grupo'])
  })

  it('la marca que todavía ⛔ eligió toma el de antes, que era uno para todas', () => {
    localStorage.setItem('monitor_repo_orden', 'posicion')
    guardarOrden('stunned', 'grupo')
    expect((['zattia', 'stunned'] as const).map(leerOrden)).toEqual(['posicion', 'grupo'])
  })
})
