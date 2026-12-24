// @vitest-environment jsdom
/** #fafddd11 (Bruno 24-dic): cada ventana con su nombre y su ícono, también después de que Next reescribe el <head>. */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { TITULO_BASE, useVentana, type IconoVentana } from '@/lib/ventana'
import { metadata } from '@/app/layout'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
const V = ({ t, i }: { t: string | null; i?: IconoVentana }) => { useVentana(t, i); return null }
let raiz: ReturnType<typeof createRoot>
const ver = (t: string | null, i?: IconoVentana) => act(async () => raiz.render(<V t={t} i={i} />))
const icono = () => document.head.querySelector('link[rel="icon"]')!.getAttribute('href')
beforeEach(() => {
  document.head.innerHTML = `<title>${TITULO_BASE}</title><link rel="icon" href="/icon.png" type="image/png">`
  raiz = createRoot(document.createElement('div'))
})
afterEach(() => act(async () => raiz.unmount()))

it('la base es el título de la página', () => expect(metadata.title).toBe(TITULO_BASE))

it('la Caja y Areben Gestión llevan su ícono, y el monitor el de siempre', async () => {
  await ver('Caja BDI', 'caja')
  expect(document.title).toBe('Caja BDI')
  const caja = icono()
  expect(caja).toMatch(/^data:image\/svg/)
  await ver('Stock · Areben Gestión', 'gestion')
  expect(document.title).toBe('Stock · Areben Gestión')
  expect(icono()).toMatch(/^data:image\/svg/)
  expect(icono()).not.toBe(caja)
  await ver('Reposición · Monitor')
  expect(document.title).toBe('Reposición · Monitor')
  expect(icono()).toBe('/icon.png')
})

it('🔴 si Next vuelve a escribir el título y el ícono, se reponen', async () => {
  await ver('Caja Zattia', 'caja')
  document.head.innerHTML = `<title>${TITULO_BASE}</title><link rel="icon" href="/icon.png">`
  await act(async () => { await new Promise((r) => setTimeout(r, 0)) })
  expect(document.title).toBe('Caja Zattia')
  expect(icono()).toMatch(/^data:image\/svg/)
})

it('sin título ⛔ toca nada, y al salir vuelve el de siempre', async () => {
  await ver('Caja Zattia', 'caja')
  await ver(null)
  expect(document.title).toBe(TITULO_BASE)
  expect(icono()).toBe('/icon.png')
})
