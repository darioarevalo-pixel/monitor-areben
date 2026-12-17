// @vitest-environment jsdom
// El reporte del chequeo trae el stock SOLO al abrirse si la foto es vieja (Darío, 12-oct-2026), y
// ⛔ lo vuelve a traer si es de hace menos de media hora.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

let horasDelStock = 3
vi.mock('@/lib/exhib/cliente', () => ({ leerRecorrido: async () => ({ escaneos: [] }) }))
vi.mock('@/lib/supabase/rest', () => ({ fetchAll: async () => [] }))
vi.mock('@/components/exhib/FotoTicket', () => ({ FotoTicket: () => null }))

const { ReporteChequeo } = await import('@/components/exhib/ReporteChequeo')
const { ToastProvider } = await import('@/components/ui/Toast')

const recorrido = { id: 'r1', estado: 'cerrado', escaneos: 300, creado_en: '2026-10-10T12:04:00Z', persona: 'Camila' } as never

// 🔴 Desmontar SIEMPRE: la lectura de Reposición (`soloOnline.ts`) contestaba con el test ya terminado y el CI salía rojo con
// todos los tests en verde («window is not defined», 16-dic-2026).
let raiz: ReturnType<typeof createRoot> | null = null
afterEach(async () => {
  await act(async () => raiz?.unmount())
  raiz = null
})

async function abrir(trayendo = false, soloImprimir = false) {
  const traer = vi.fn(async () => {})
  const host = document.createElement('div')
  document.body.appendChild(host)
  await act(async () => {
    raiz = createRoot(host)
    raiz.render(
      <ToastProvider>
        <ReporteChequeo marca="zattia" previos={[recorrido]} items={[]} mapa={null} stockLeidoEn={new Date(Date.now() - horasDelStock * 36e5)} onTraerStock={traer} trayendo={trayendo} onCobertura={() => {}} soloImprimir={soloImprimir} />
      </ToastProvider>,
    )
  })
  await act(async () => {})
  return { traer, texto: host.textContent ?? '', host }
}

describe('el reporte trae el stock solo', () => {
  it('con la foto de hace 3 h, la trae una vez al abrir', async () => {
    horasDelStock = 3
    const { traer } = await abrir()
    expect(traer).toHaveBeenCalledTimes(1)
  })
  it('con la foto de hace 10 min, ⛔ la trae', async () => {
    horasDelStock = 10 / 60
    const { traer } = await abrir()
    expect(traer).not.toHaveBeenCalled()
  })
  it('🔴 recién leído dice «Stock de recién» y ⛔ pide nada: la hora es la de la lectura, ⛔ la de un sync parado', async () => {
    horasDelStock = 0
    const { traer, texto } = await abrir()
    expect(traer).not.toHaveBeenCalled()
    expect(texto).not.toContain('Stock de hace')
    expect(texto).not.toContain('Actualizar stock')
  })
  it('mientras la trae, avisa y ⛔ deja imprimir', async () => {
    horasDelStock = 3
    const { texto, host } = await abrir(true)
    expect(texto).toContain('Actualizando el stock')
    expect(texto).not.toMatch(/Gestión Nube|minutos/)
    const boton = [...host.querySelectorAll('button')].find((b) => b.textContent?.includes('Imprimir ticket'))
    expect(boton?.disabled).toBe(true)
  })

  it('🔑 la empleada (sólo imprimir) ⛔ dispara el stock al abrir: ve el botón y la hora vieja', async () => {
    horasDelStock = 3
    const { traer, texto } = await abrir(false, true)
    expect(traer).not.toHaveBeenCalled()
    expect(texto).toContain('Imprimir ticket del')
    expect(texto).toContain('Actualizar stock')
    expect(texto).not.toContain('Duplicadas')
  })
})
