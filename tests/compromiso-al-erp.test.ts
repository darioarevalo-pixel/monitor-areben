import { beforeEach, describe, expect, it, vi } from 'vitest'

/** Darío 30-nov: confirmar un compromiso también le baja la deuda al cliente en el ERP, con la clave del compromiso. */
const leerCuentaPanel = vi.fn()
const cobrarCuentaErp = vi.fn()
vi.mock('@/lib/erp/cliente', () => ({
  leerCuentaPanel: (...a: unknown[]) => leerCuentaPanel(...a),
  cobrarCuentaErp: (...a: unknown[]) => cobrarCuentaErp(...a),
}))
const { cobrarCompromisoEnErp } = await import('@/lib/compromisos/al-erp')

const C = { id: '91bbeaec-8e72-4b69-ac68-29f00f4ea41e', cliente_id: '197907', cliente_telefono: '5493476639285' }
const cuenta = { prendido: true, prueba: false, cliente: { id: 'erp-1', nombre: 'Tomás', doc: null }, cuentas: [{ id: 2, nombre: 'Transferencia AREBEN', medio: 'transferencia' }, { id: 3, nombre: 'Transferencia Mayorista', medio: 'transferencia' }] }

beforeEach(() => { vi.clearAllMocks() })

describe('Confirmar un compromiso carga el pago del cliente en el ERP', () => {
  it('cobra con «Transferencia Mayorista», sin cuenta real y con la clave del compromiso', async () => {
    leerCuentaPanel.mockResolvedValue(cuenta)
    cobrarCuentaErp.mockResolvedValue({ ok: true })
    expect(await cobrarCompromisoEnErp(C, 588508, '2026-11-30')).toBe(' Pago del cliente cargado.')
    expect(leerCuentaPanel).toHaveBeenCalledWith({ gnId: 197907, tel: '5493476639285', prueba: true })
    const [marca, c] = cobrarCuentaErp.mock.calls[0]
    expect(marca).toBe('bdi')
    expect(c).toEqual({ clienteId: 'erp-1', linea: 'bdi', monto: 588508, cuenta: '3', fecha: '2026-11-30', ref: C.id, prueba: false })
  })
  it('reintentar ⛔ cobra dos veces: si ya estaba, no dice nada', async () => {
    leerCuentaPanel.mockResolvedValue(cuenta)
    cobrarCuentaErp.mockResolvedValue({ ok: true, yaExistia: true })
    expect(await cobrarCompromisoEnErp(C, 1, '2026-11-30')).toBe('')
  })
  it('sin cliente en el ERP o si falla: avisa que falta cargarlo a mano, ⛔ tira error', async () => {
    leerCuentaPanel.mockResolvedValue({ prendido: true, prueba: false, cliente: null })
    expect(await cobrarCompromisoEnErp(C, 1, '2026-11-30')).toContain('Cargar pago')
    leerCuentaPanel.mockResolvedValue(cuenta)
    cobrarCuentaErp.mockRejectedValue(new Error('Sin conexión'))
    const t = await cobrarCompromisoEnErp(C, 1, '2026-11-30')
    expect(t).toContain('Sin conexión')
    expect(t).toContain('Cargar pago')
  })
})
