import { describe, expect, it, vi } from 'vitest'
import { cobrosDeHoy, estadoDeCuotas, validarCuotas } from '@/lib/crm/pagos-agendados.core.js'
import { mensajeCobroAgendado } from '@/components/panel/CobrosDeHoy'

vi.mock('@vercel/blob', () => ({ list: vi.fn(), put: vi.fn(), del: vi.fn() }))

describe('fechas de pago de un pedido (Darío 30-nov)', () => {
  it('valida y ordena por fecha; vacía = sacarlas', () => {
    expect(validarCuotas([{ fecha: '2026-12-30', monto: 50000 }, { fecha: '2026-12-15', monto: '50000' }])).toEqual({
      cuotas: [{ fecha: '2026-12-15', monto: 50000 }, { fecha: '2026-12-30', monto: 50000 }],
    })
    expect(validarCuotas([])).toEqual({ cuotas: [] })
    expect(validarCuotas([{ fecha: '15/12', monto: 1 }])).toHaveProperty('error')
    expect(validarCuotas([{ fecha: '2026-12-15', monto: 0 }])).toHaveProperty('error')
    expect(validarCuotas('x')).toHaveProperty('error')
  })

  it('lo pagado cubre de la primera fecha a la última', () => {
    const c = [{ fecha: '2026-12-15', monto: 50000 }, { fecha: '2026-12-30', monto: 50000 }]
    const e = estadoDeCuotas(c, 60000, '2026-12-20')
    expect(e.map((x) => [x.estado, x.falta])).toEqual([['pagada', 0], ['agendada', 40000]])
    expect(estadoDeCuotas(c, 0, '2026-12-15').map((x) => x.estado)).toEqual(['hoy', 'agendada'])
    expect(estadoDeCuotas(c, 0, '2026-12-18')[0]).toMatchObject({ estado: 'atrasada', dias: -3 })
  })

  it('cobros de hoy: sólo lo vencido que falta, descontando lo pagado antes de anotarlas', () => {
    const notas = [
      { numero: 120, base: 30000, cuotas: [{ fecha: '2026-12-01', monto: 20000 }, { fecha: '2026-12-10', monto: 20000 }] },
      { numero: 121, cuotas: [{ fecha: '2026-12-20', monto: 10000 }] },
      { numero: 122, cuotas: [{ fecha: '2026-11-25', monto: 10000 }] },
      { numero: 123, cuotas: [{ fecha: '2026-11-25', monto: 10000 }] },
    ]
    const estados = {
      120: { pagado: 40000, cliente: 'Ana', whatsapp: '5493410000000', telefono: null },
      121: { pagado: 0, cliente: 'Beto' },
      122: { pagado: 0, anulado: true },
      123: { pagado: 10000, cliente: 'Caro' },
    }
    expect(cobrosDeHoy(notas, estados, '2026-12-10')).toEqual([
      { numero: 120, cliente: 'Ana', telefono: '5493410000000', fecha: '2026-12-01', dias: 9, monto: 30000 },
    ])
  })
})

describe('«💬 Cobrar» de Cobros de hoy (texto de Darío)', () => {
  it('hoy y atrasado', () => {
    expect(mensajeCobroAgendado({ dias: 0, fecha: '2026-12-15' })).toBe('Hola! Hoy vence el pago de tu pedido, avisame cuando lo puedas realizar!')
    expect(mensajeCobroAgendado({ dias: 3, fecha: '2026-12-15' })).toBe('Hola! Te recuerdo que el 15/12 vencio el pago de tu pedido, avisame cuando lo puedas realizar!')
  })
})

describe('cobrosDelPanel', () => {
  it('cruza las notas con lo pagado del ERP y limpia las de pedidos anulados', async () => {
    const { cobrosDelPanel } = await import('@/api/_pagos-agendados.js')
    const olvidar = vi.fn(async () => {})
    const hoy = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10)
    const todas = async () => [{ numero: 7, cuotas: [{ fecha: '2020-01-01', monto: 500 }] }, { numero: 8, cuotas: [{ fecha: '2020-01-01', monto: 500 }] }]
    const conMotor = async (_m: string, _t: string, f: (pg: unknown) => unknown) => f({
      query: async (sql: string) => sql.includes('information_schema') ? { rows: [{ hay: true }] } : sql.includes('from pedido_mayorista')
        ? { rows: [{ numero: 7, total: 500, venta_id: '00000000-0000-4000-8000-000000000007', cliente_id: '00000000-0000-4000-8000-0000000000c7', anulado: false, telefono: null, whatsapp: '549341', cliente: 'Dani' }, { numero: 8, total: 500, venta_id: null, cliente_id: 'c8', anulado: true }] }
        : { rows: [] },
    })
    const r = await cobrosDelPanel({}, { prendido: true, conMotor, todas, olvidar } as never)
    expect(r).toMatchObject({ prendido: true, hoy })
    expect(olvidar).toHaveBeenCalledWith(8)
  })
})
