import { describe, expect, it } from 'vitest'
import { formasDelPanel } from '@/lib/erp/pago-panel.core.js'

/**
 * 🔴 La cuenta de cobro «Cadete» (sql/100 del motor, Bruno 12-dic) también es de medio `efectivo`. El botón «Efectivo» del
 * panel mayorista buscaba la PRIMERA de ese medio: con «Cadete» antes en la lista, el mayorista quedaba cobrado al cadete.
 */
describe('panel mayorista: el botón «Efectivo» es la cuenta que se LLAMA Efectivo', () => {
  const base = [
    { id: 1, nombre: 'Transferencia Mayorista', medio: 'transferencia' },
    { id: 2, nombre: 'Transferencia AREBEN', medio: 'transferencia' },
  ]
  it('con «Cadete» primero, elige «Efectivo»', () => {
    const f = formasDelPanel([...base, { id: 9, nombre: 'Cadete', medio: 'efectivo' }, { id: 4, nombre: 'Efectivo', medio: 'efectivo' }])
    expect(f.find((x) => x.clave === 'efectivo')?.id).toBe('4')
  })
  it('sin «Efectivo», ⛔ ofrece el botón con otra cuenta de efectivo', () => {
    const f = formasDelPanel([...base, { id: 9, nombre: 'Cadete', medio: 'efectivo' }])
    expect(f.some((x) => x.clave === 'efectivo')).toBe(false)
  })
})
