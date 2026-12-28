// @vitest-environment jsdom
/** «Para preparar» con lo de un mayorista: su número, adónde va y en qué bolsa. */
import { act, type ReactElement } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, expect, it, vi } from 'vitest'
import { ParaPreparar } from '@/components/reposicion/ParaPreparar'
import type { Armado } from '@/lib/reposicion/armado'

beforeEach(() => { document.body.innerHTML = ''; (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true })
const dibujar = (x: ReactElement) => { const d = document.body.appendChild(document.createElement('div')); act(() => createRoot(d).render(x)); return d }
const a = { id: 'mayorista:1', linea: 'stunned', sentido: 'mayorista:1', fecha: '', persona: null, estado: 'para_preparar', escaneos: {}, faltantes: {}, transfer: null, error: null, creado_en: '', actualizado_en: '', cerrado_en: null,
  pedido: [{ vid: '1_10', pid: '1', sid: '10', sku: 'S', barcode: 'B', name: 'REMERA', size: 'M', cant: 2, exhibir: false }] } as Armado
const nada = async () => {}
it('dice qué pedido es, cuántos productos, el camino y la bolsa', () => {
  const onPreparar = vi.fn()
  const d = dibujar(<ParaPreparar pedidos={[a]} error={null} escaneoDe={() => 'origen'} onPreparar={onPreparar} onImprimir={() => {}} onResolver={nada} ocupado={null} />)
  for (const x of ['Mayorista M-0001 · Stunned', '2 productos · 1 variante · Local → Depósito', 'En una bolsa con el número M-0001']) expect(d.textContent).toContain(x)
  act(() => [...d.querySelectorAll('button')].find((b) => b.textContent === 'Preparar')!.click())
  expect(onPreparar).toHaveBeenCalledWith(a)
})
it('si no se pudieron leer, lo dice', () => {
  const d = dibujar(<ParaPreparar pedidos={[]} error={null} sinMayorista escaneoDe={() => 'origen'} onPreparar={() => {}} onImprimir={() => {}} onResolver={nada} ocupado={null} />)
  expect(d.textContent).toContain('No se pudieron leer los pedidos mayoristas de Stunned.')
})
