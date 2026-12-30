// @vitest-environment jsdom
// Arebot en la Caja: el lector de códigos ⛔ puede mandar una pregunta, y al cerrar el foco vuelve al buscador.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ activo: vi.fn(async () => true), preguntar: vi.fn(async (..._a: unknown[]) => ({ id: 'x', estado: 'contestada', respuesta: 'Tocá Cerrar.', guias: [] })), leerRevision: vi.fn(async () => ({ lista: [], gasto: { usado: 0, tope: 10 } })) }))
vi.mock('@/lib/preguntas/cliente', () => ({ arebotActivo: h.activo, preguntar: h.preguntar, leerRevision: h.leerRevision, valorar: vi.fn(async () => ({})), responder: vi.fn(), descartar: vi.fn() }))
import { BotonPreguntas } from '@/components/preguntas/BotonPreguntas'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
let root: Root, caja: HTMLElement, buscador: HTMLInputElement, reloj = 0
const asentar = () => act(async () => { await new Promise((r) => setTimeout(r, 30)) })
const boton = (t: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === t || b.getAttribute('aria-label') === t)!
const campo = () => document.querySelector<HTMLTextAreaElement>('[aria-label="Tu pregunta"]')!
async function escribir(texto: string, ms: number) {
  for (let i = 1; i <= texto.length; i++) {
    reloj += ms
    act(() => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(campo(), texto.slice(0, i)); campo().dispatchEvent(new Event('input', { bubbles: true })) })
  }
  act(() => { campo().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })) })
  await asentar()
}
beforeEach(async () => {
  h.preguntar.mockClear(); h.leerRevision.mockClear(); Element.prototype.scrollIntoView = vi.fn(); vi.spyOn(performance, 'now').mockImplementation(() => reloj)
  buscador = document.body.appendChild(document.createElement('input')); buscador.focus()
  caja = document.body.appendChild(document.createElement('div')); root = createRoot(caja)
  act(() => root.render(<BotonPreguntas seccion="pos" admin={false} />)); await asentar()
  act(() => { boton('Preguntar a Arebot').dispatchEvent(new Event('pointerdown', { bubbles: true })); boton('Preguntar a Arebot').click() })
  await asentar()
})
afterEach(() => { act(() => root.unmount()); caja.remove(); buscador.remove(); vi.restoreAllMocks() })

it('🔴 un escaneo ⛔ se manda: el campo queda vacío y el foco vuelve al buscador', async () => {
  await escribir('7791234567890', 5)
  expect(h.preguntar).not.toHaveBeenCalled()
  expect(campo().value).toBe('')
  expect(document.activeElement).toBe(buscador)
})
it('una pregunta escrita se manda, con la pantalla', async () => {
  await escribir('no sale el ticket 2', 80)
  expect(h.preguntar).toHaveBeenCalledWith('no sale el ticket 2', 'pos', [])
  expect(document.body.textContent).toContain('Tocá Cerrar.')
  expect(document.body.textContent).toContain('¿Fue útil?')
})
it('al cerrar, el foco vuelve a donde estaba; el equipo ⛔ ve «Para revisar» ni la pide', async () => {
  expect(document.activeElement).toBe(campo())
  expect(document.body.textContent).not.toContain('Para revisar')
  expect(h.leerRevision).not.toHaveBeenCalled()
  act(() => boton('Cerrar Arebot').click()); await asentar()
  expect(document.activeElement).toBe(buscador)
})
it('🔴 sin la IA conectada ⛔ sale el botón', async () => {
  h.activo.mockResolvedValueOnce(false)
  act(() => root.render(<BotonPreguntas key="otra" seccion="pos" admin />)); await asentar()
  expect(document.querySelector('.mo-boton-preguntas')).toBeNull()
})
