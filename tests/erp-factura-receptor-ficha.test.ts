import { describe, expect, it } from 'vitest'
import { receptorDeFicha } from '../lib/erp/factura.core.js'
import { COND_IVA, DOC } from '../motor/arca/arca.core.js'

describe('receptorDeFicha (facturación del mes con el documento de la ficha)', () => {
  const cf = COND_IVA.CONSUMIDOR_FINAL
  it('DNI de 7 u 8 números', () => {
    expect(receptorDeFicha('30.123.456')).toEqual({ docTipo: DOC.DNI, docNro: 30123456, condicionIva: cf })
    expect(receptorDeFicha('5123456')).toEqual({ docTipo: DOC.DNI, docNro: 5123456, condicionIva: cf })
  })
  it('CUIT válido', () => {
    expect(receptorDeFicha('30-71850818-1')).toEqual({ docTipo: DOC.CUIT, docNro: 30718508181, condicionIva: cf })
  })
  it('sin dato o dato raro: sin identificar', () => {
    for (const d of [null, '', '0', '123', '30718508182', '0000000', 'abc']) {
      expect(receptorDeFicha(d)).toEqual({ docTipo: DOC.SIN_IDENTIFICAR, docNro: 0, condicionIva: cf })
    }
  })
})
