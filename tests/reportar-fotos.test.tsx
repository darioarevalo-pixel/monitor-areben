// @vitest-environment jsdom
// Las fotos en «Reportar un problema» (Lorena, #39bf9fcd; Bruno 25-dic-2026).
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ crear: vi.fn(async (_r: Record<string, unknown>) => ({ id: 'x' })), subir: vi.fn() }))
vi.mock('@/lib/imagenes', () => ({ achicarADataUrl: async (f: File) => f.name, subirBlob: h.subir }))
vi.mock('@/lib/reportes/cliente', () => ({ crearReporte: h.crear, leerReportes: async () => [], marcarReporte: vi.fn(), cambiarGravedad: vi.fn() }))
import { BotonReportes } from '@/components/reportes/BotonReportes'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
let root: Root, caja: HTMLElement
const asentar = () => act(async () => { for (let i = 0; i < 20; i++) await Promise.resolve() })
const boton = (t: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === t || b.getAttribute('aria-label') === t)!
const tocar = async (t: string) => { act(() => boton(t).click()); await asentar() }
const fotos = () => document.querySelectorAll('[aria-label="Sacar esta foto"]').length
const captura = (nombre: string, type = 'image/png') => new File(['x'], nombre, { type })
const pegar = (...files: File[]) => act(() => { document.body.dispatchEvent(Object.assign(new Event('paste', { bubbles: true, cancelable: true }), { clipboardData: { files } })) })
async function abrir() {
  act(() => root.render(<BotonReportes seccion="agenda" admin={false} />))
  await tocar('Reportar un problema')
  await tocar('Propuesta de mejora')
  const t = document.querySelector('textarea')!
  act(() => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(t, 'ver esto'); t.dispatchEvent(new Event('input', { bubbles: true })) })
}
beforeEach(() => {
  h.crear.mockClear(); h.subir.mockReset().mockImplementation(async (d: string) => `https://b/reportes/${d}`)
  caja = document.body.appendChild(document.createElement('div')); root = createRoot(caja)
})
afterEach(() => { act(() => root.unmount()); caja.remove() })

it('dos capturas pegadas seguidas quedan las dos y viajan con el reporte', async () => {
  await abrir()
  pegar(captura('a')); pegar(captura('b')); await asentar()
  expect(fotos()).toBe(2)
  expect(h.subir).toHaveBeenCalledWith('a', 'reportes')
  await tocar('Guardar')
  expect([...(h.crear.mock.calls[0][0].fotos as string[])].sort()).toEqual(['https://b/reportes/a', 'https://b/reportes/b'])
  expect(fotos()).toBe(0)
})
it('🔴 mientras sube ⛔ deja guardar; si falla, lo dice y se puede guardar sin la foto', async () => {
  let fallar!: (e: Error) => void
  h.subir.mockImplementation(() => new Promise((_, no) => { fallar = no }))
  await abrir()
  pegar(captura('a')); await asentar()
  expect(boton('Guardar').disabled).toBe(true)
  fallar(new Error('x')); await asentar()
  expect(document.body.textContent).toContain('Una foto no se pudo subir.')
  expect(boton('Guardar').disabled).toBe(false)
})
it('pegar texto ⛔ sube nada; más de 5 ⇒ suben 5', async () => {
  await abrir()
  pegar(); pegar(captura('t', 'text/plain')); await asentar()
  expect(h.subir).not.toHaveBeenCalled()
  pegar(...Array.from({ length: 8 }, (_, i) => captura(String(i)))); await asentar()
  expect(fotos()).toBe(5)
  expect(h.subir).toHaveBeenCalledTimes(5)
})

const arrastre = (tipo: string, donde: Element, files: File[], types = ['Files']) => {
  const e = Object.assign(new Event(tipo, { bubbles: true, cancelable: true }), { dataTransfer: { files, types, dropEffect: '' } })
  act(() => { donde.dispatchEvent(e) })
  return e
}
it('🔑 soltar una foto en el botón abre el reporte con la foto cargada; cerrar y reabrir ⛔ la sube de nuevo', async () => {
  act(() => root.render(<BotonReportes seccion="agenda" admin={false} />))
  const b = boton('Reportar un problema')
  expect(arrastre('dragover', b, []).defaultPrevented).toBe(true)
  expect(b.hasAttribute('data-encima')).toBe(true)
  arrastre('drop', b, [captura('a')]); await asentar()
  expect(document.querySelector('textarea')).toBeTruthy()
  expect(fotos()).toBe(1)
  // En el formulario abierto, otra.
  arrastre('drop', document.querySelector('textarea')!, [captura('b')]); await asentar()
  expect(fotos()).toBe(2)
  act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) }); await asentar()
  expect(document.querySelector('textarea')).toBeNull()
  await tocar('Reportar un problema')
  expect(fotos()).toBe(2)
  expect(h.subir).toHaveBeenCalledTimes(2)
})
it('🔴 soltada al lado ⛔ abre la foto en el navegador; un texto o un campo de archivo ⛔ se tocan', () => {
  act(() => root.render(<><input type="file" id="f" /><BotonReportes seccion="pos" admin={false} /></>))
  expect(arrastre('drop', document.body, [captura('a')]).defaultPrevented).toBe(true)
  expect(document.querySelector('textarea')).toBeNull()
  expect(arrastre('drop', document.body, [], ['text/plain']).defaultPrevented).toBe(false)
  expect(arrastre('drop', document.getElementById('f')!, [captura('a')]).defaultPrevented).toBe(false)
})
