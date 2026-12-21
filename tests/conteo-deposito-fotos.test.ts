import { describe, expect, it } from 'vitest'
import { fotosPorProducto } from '@/lib/conteo-deposito/fotos'
import { indexarTn } from '@/lib/tn'
import type { CdepProducto } from '@/lib/conteo-deposito/tipos'

const prod = (pid: string, name: string, sku: string): CdepProducto => ({ pid, name, variants: [{ vid: pid + '_1', sid: 1, size: 'U', sku, inventory_id: null, esperado: 1 }] })
const zattia = indexarTn(
  [
    { id: 1, name: 'BERMUDA DARK CAMO', sku: 'X', images: ['https://cdn/dark-camo.jpg'] },
    { id: 2, name: 'BERMUDA CAM', sku: 'Y', images: [] },
    { id: 3, name: 'Top Bliss', sku: 'Z', images: ['https://cdn/bliss.jpg', 'https://cdn/bliss-2.jpg'] },
  ],
  { soloConImagenes: true },
)
const stunned = indexarTn([{ id: 9, name: 'REMERA LOGO', sku: 'S', images: ['https://cdn/remera.jpg'] }], { soloConImagenes: true })

describe('fotosPorProducto (#42386f50)', () => {
  it('trae la primera foto del producto de la tienda, sin importar mayúsculas', () => {
    expect(fotosPorProducto([prod('10', 'TOP BLISS', 'RTO-0001-S')], 'zattia', zattia, stunned)).toEqual({ '10': 'https://cdn/bliss.jpg' })
  })
  it('un producto de Stunned se busca en la tienda de Stunned', () => {
    expect(fotosPorProducto([prod('11', 'REMERA LOGO', 'STU-REM-0001-S')], 'zattia', zattia, stunned)).toEqual({ '11': 'https://cdn/remera.jpg' })
  })
  it('un producto que está en la tienda sin foto ⛔ toma la de otro parecido', () => {
    expect(fotosPorProducto([prod('12', 'BERMUDA CAM', 'RBE-0001-34')], 'zattia', zattia, stunned)).toEqual({ '12': null })
  })
  it('mientras el catálogo no llegó (o no contestó) no hay fotos y no se rompe', () => {
    expect(fotosPorProducto([prod('13', 'TOP BLISS', 'RTO-0001-S')], 'zattia', null, null)).toEqual({ '13': null })
  })
})
