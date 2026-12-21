import { describe, expect, it } from 'vitest'
import { etiquetaDeItem } from '@/lib/sesionfotos/etiqueta'

const vari = [{ id: '10_1', pid: '10', name: 'JEAN MARINA', size: '38', sku: 'RJE-0010-38', barcode: 'RJE001038', stock: 3 }]
const it0 = { vid: '10_1', pid: '10', nombre: 'JEAN MARINA', variante: '38', sku: 'RJE-0010-38' }

describe('etiquetaDeItem (#7a889c11)', () => {
  it('toma el código del catálogo', () => {
    expect(etiquetaDeItem(it0, vari)).toMatchObject({ name: 'JEAN MARINA', size: '38', sku: 'RJE-0010-38', barcode: 'RJE001038' })
  })
  it('un «nuevo» que no está en el catálogo usa el código que guardó el renglón', () => {
    expect(etiquetaDeItem({ vid: 'bc_779', pid: null, nombre: 'TOP X', variante: 'S', sku: '', barcode: '779' }, vari)).toMatchObject({ barcode: '779', name: 'TOP X', size: 'S' })
  })
  it('sin código, o «a mano», no hay etiqueta', () => {
    expect(etiquetaDeItem({ vid: 'x', pid: null, nombre: 'A', variante: 'U', sku: '' }, vari)).toBeNull()
    expect(etiquetaDeItem({ ...it0, manual: true }, vari)).toBeNull()
  })
})

import { sinDevolver, sinDevolverEnErp, type SolicitudPos } from '@/lib/sesionfotos/pos'

describe('sinDevolverEnErp (#060eadf1)', () => {
  // La forma real de la de Zattia del 12/8 (época de GN): venta de GN en `ventas`, sin `lados`, cerrada, 1 u. sin volver.
  const vieja = {
    id: 's1786476155986_95222',
    estado: 'cerrada',
    items: [{ pid: '1006108', qty: 1, sid: '229043', sku: 'RTO-0315-CT', vid: '1006108_229043', nombre: 'TOP AYRA', origen: 'local', variante: 'CHOCOLATE' }],
    ventas: { local: { id: 1396300, number: 27867 } },
    verif: { '1006108_229043': 1 },
    devuelto: {},
  } as unknown as SolicitudPos
  it('lo de una solicitud de la época de GN ⛔ entra en la pestaña, aunque siga sin volver', () => {
    expect(sinDevolver(vieja).length).toBe(1)
    expect(sinDevolverEnErp(vieja)).toEqual([])
  })
  it('lo de una que salió por Areben Gestión sí entra', () => {
    const nueva = { ...vieja, lados: { local: { cerrada: true, por: 'x', ts: 1, salidas: [{ n: 1, items: { '1006108_229043': 1 } }] } } } as unknown as SolicitudPos
    expect(sinDevolverEnErp(nueva)).toEqual(sinDevolver(nueva))
  })
})
