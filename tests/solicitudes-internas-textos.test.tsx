// @vitest-environment jsdom
/**
 * Solicitudes internas (la pantalla anterior, `SolicitudesInner`) ⛔ nombra Gestión Nube en ningún paso (Tablero 947): desde
 * los cortes el stock lo baja y lo sube Areben Gestión.
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
vi.mock('@/components/SesionProvider', () => ({ useSesion: () => ({ perfil: { user: 'Bruno', admin: true }, marca: 'zattia', usuario: 'Bruno' }) }))

import { SolicitudesInner } from '@/components/sesionfotos/SesionFotos'
import { PRESET_INTERNAS } from '@/components/solicitudes/preset'
import { ConfirmProvider, ToastProvider } from '@/components/ui'
import type { HistorialSolicitudes } from '@/components/solicitudes/useHistorialSolicitudes'
import type { Solicitud } from '@/lib/sesionfotos/tipos'

let caja: HTMLDivElement
let raiz: Root
beforeEach(() => {
  caja = document.createElement('div')
  document.body.appendChild(caja)
  raiz = createRoot(caja)
})
afterEach(() => {
  act(() => raiz.unmount())
  caja.remove()
})

const sol = (x: object): Solicitud =>
  ({ id: 's1', fecha: '2026-12-16', creado: 1, creadoPor: 'Ana', descripcion: 'Moldes', motivo: 'Moldería', tipo: 'retornable', estado: 'aprobada', items: [{ vid: '1-2', pid: 1, sid: 2, nombre: 'REMERA', variante: 'M', sku: 'R-M', qty: 1, origen: 'deposito' }], ...x }) as unknown as Solicitud

/** Abre la solicitud y devuelve todo lo que se lee: la lista y el detalle. */
function leer(s: Solicitud): string {
  const sf = { cargando: false, error: null, data: [s], prioridad: 'deposito', cargado: true, recargar: () => {}, persistir: async () => true, crearVentasDe: async () => ({ tipo: 'no-leido' }), cerrarAnuladas: async () => 0 } as unknown as HistorialSolicitudes<Solicitud>
  act(() => raiz.render(<ToastProvider><ConfirmProvider><SolicitudesInner sf={sf} preset={PRESET_INTERNAS} datos={null} clave="zattia" /></ConfirmProvider></ToastProvider>))
  const lista = caja.textContent ?? ''
  const fila = [...caja.querySelectorAll('div')].filter((d) => d.textContent?.startsWith('Moldes')).at(-1)!
  act(() => fila.click())
  return `${lista} ${caja.innerHTML}`
}

it.each([
  ['retornable sin separar', {}, 'Separar stock', 'hasta que vuelva'],
  ['consumo sin descontar', { tipo: 'consumo' }, 'Descontar stock', 'baja definitiva'],
  ['retornable separada', { estado: 'retirada', ventas: { deposito: { id: 'erp:S-12', number: 'Areben Gestión S-12', erp: 'S-12', linea: 'zattia' } } }, 'Depósito S-12', 'vuelve al escanear la devolución'],
  ['consumo descontado', { tipo: 'consumo', estado: 'retirada', ventas: { deposito: { id: 'erp:A-34', number: 'Areben Gestión A-34', erp: 'A-34', linea: 'zattia' } } }, 'Depósito A-34', 'ya se descontó'],
])('%s', (_, x, texto1, texto2) => {
  const t = leer(sol(x))
  expect(t).toContain(texto1)
  expect(t).toContain(texto2)
  expect(t).not.toMatch(/\bGN\b|Gestión Nube/)
})
