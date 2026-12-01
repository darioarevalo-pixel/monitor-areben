import { describe, it, expect } from 'vitest'
import { completarCodigo, completarProveedor } from '@/lib/proveedor-erp'
import { filtrarProductos } from '@/lib/productos'
import type { Producto } from '@/lib/etl/tipos'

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

  it('usa la forma ya escrita: «PSYCHIC» del ERP queda «Psychic» (Darío 1-dic, Psychic del 12/11 no salía)', () => {
    const productos = [
      { id: 1, proveedor: 'Psychic' },
      { id: 2, proveedor: null },
      { id: 3, proveedor: null },
    ]
    completarProveedor(productos, { '2': 'PSYCHIC', '3': ' MAYSIX ' })
    expect(productos.map((p) => p.proveedor)).toEqual(['Psychic', 'Psychic', 'MAYSIX'])
  })
})

describe('el código del proveedor en el buscador (Darío 1-dic: Bruno buscaba «26w-210» y no salía)', () => {
  it('completarCodigo pone el código del ERP', () => {
    const productos: { id: number; codigo_proveedor?: string | null }[] = [{ id: 1 }, { id: 2 }]
    completarCodigo(productos, { '2': '26w-210' })
    expect(productos.map((p) => p.codigo_proveedor ?? null)).toEqual([null, '26w-210'])
  })

  it('encuentra por código, con o sin «#»', () => {
    const p = (id: string, name: string, codigoProveedor: string | null) => ({ id, name, sku: null, proveedor: 'NATURAL IND', codigoProveedor, phase: { label: '' }, stock: 1 }) as unknown as Producto
    const lista = [p('1', 'VESTIDO CLAIRE', '26w-210'), p('2', 'REMERA COVE', '#4599'), p('3', 'TOP ZEIN', '211')]
    const busca = (busqueda: string) => filtrarProductos(lista, { busqueda, estado: '', proveedor: '', ingresos: new Set(), ocultarSinStock: false }).map((x) => x.name)
    expect(busca('26w-210')).toEqual(['VESTIDO CLAIRE'])
    expect(busca('#26W-210')).toEqual(['VESTIDO CLAIRE'])
    expect(busca('4599')).toEqual(['REMERA COVE'])
    expect(busca('#4599')).toEqual(['REMERA COVE'])
    expect(busca('zein')).toEqual(['TOP ZEIN'])
  })
})
