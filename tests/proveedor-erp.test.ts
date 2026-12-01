import { describe, it, expect } from 'vitest'
import { completarProveedor } from '@/lib/proveedor-erp'

/**
 * El proveedor de la ficha del ERP completa el que la copia de GN trae vacío (Darío 1-dic: FEI salía con 6 de sus 10
 * productos en «Ventas por proveedor»). ⛔ Pisa el texto de GN que ya está.
 */
describe('completarProveedor', () => {
  it('completa sólo los vacíos y no pisa el de GN', () => {
    const productos = [
      { id: 1, proveedor: 'FEI' },
      { id: 2, proveedor: null },
      { id: 3, proveedor: '' },
      { id: 4 },
      { id: 5, proveedor: null },
    ]
    const n = completarProveedor(productos, { '1': 'OTRO', '2': 'FEI', '3': 'Psychic', '4': 'NOX' })
    expect(n).toBe(3)
    expect(productos.map((p) => p.proveedor ?? null)).toEqual(['FEI', 'FEI', 'Psychic', 'NOX', null])
  })
})
