/**
 * La búsqueda por CUIT de la factura A (Bruno 7-dic: «la búsqueda por cuit no funciona» = un CUIT que nunca se cargó ⛔ traía
 * nada). Sin ficha se consulta el padrón de ARCA, con el permiso de facturar (⛔ el candado del panel), y ⛔ se guarda nada.
 */
import { describe, it, expect, vi } from 'vitest'
import { padronDeLaCaja } from '../api/_erp.js'
import { permisoErpDe } from '../lib/permisos.core.js'

const persona = { razonSocial: 'EMPRESA DE PRUEBA SA', condicionIva: 1, domicilioTexto: 'Calle Falsa 123, Rosario', avisos: [] }

describe('padrón de ARCA en la Caja', () => {
  it('un CUIT sin ficha trae razón social, condición y domicilio de ARCA', async () => {
    const arca = { persona: vi.fn(async () => persona) }
    const r = await padronDeLaCaja({ cuit: '30-71850818-1' }, { arca })
    expect(arca.persona).toHaveBeenCalledWith('30718508181')
    expect(r).toEqual({ cuit: '30718508181', razonSocial: 'EMPRESA DE PRUEBA SA', condicion: 'ri', domicilio: 'Calle Falsa 123, Rosario', avisos: [] })
  })
  it('el monotributista sale como monotributo; el consumidor final, sin condición (⛔ lleva A)', async () => {
    expect((await padronDeLaCaja({ cuit: '30718508181' }, { arca: { persona: async () => ({ ...persona, condicionIva: 6 }) } })).condicion).toBe('monotributo')
    expect((await padronDeLaCaja({ cuit: '30718508181' }, { arca: { persona: async () => ({ ...persona, condicionIva: 5 }) } })).condicion).toBeNull()
  })
  it('un CUIT inválido ⛔ va a ARCA', async () => {
    const arca = { persona: vi.fn() }
    expect(await padronDeLaCaja({ cuit: '30718508182' }, { arca })).toMatchObject({ status: 400 })
    expect(arca.persona).not.toHaveBeenCalled()
  })
  it('lo que dice ARCA se muestra', async () => {
    const r = await padronDeLaCaja({ cuit: '30718508181' }, { arca: { persona: async () => { throw new Error('Padrón de ARCA: No existe persona con ese Id') } } })
    expect(r).toEqual({ status: 502, error: 'ARCA dice: No existe persona con ese Id' })
  })
  it('lo pide el permiso de facturar, como la factura', () => {
    expect(permisoErpDe({ method: 'GET', vista: 'padron-caja' })).toBe('facturar-venta')
  })
})
