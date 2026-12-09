import { describe, expect, it } from 'vitest'
import { fechaDeCierre } from '../api/_erp.js'

describe('facturar con la fecha de cierre de un mes que ya terminó (servicios, hasta 10 días; 9-dic-2026)', () => {
  it('noviembre facturado el 9-dic sale el 30/11 como servicio del mes', () => {
    expect(fechaDeCierre('2026-11', '2026-12-09')).toEqual({
      fecha: '2026-11-30', dias: 9, servicio: { desde: '2026-11-01', hasta: '2026-11-30', vtoPago: '2026-11-30' },
    })
    expect(fechaDeCierre('2026-11', '2026-12-10').fecha).toBe('2026-11-30')
  })
  it('pasados los 10 días, o con el mes en curso, no se puede', () => {
    expect(fechaDeCierre('2026-11', '2026-12-11').error).toMatch(/10 días/)
    expect(fechaDeCierre('2026-12', '2026-12-09').error).toMatch(/ya terminó/)
    expect(fechaDeCierre('2027-01', '2026-12-09').error).toMatch(/ya terminó/)
  })
  it('febrero termina el 28', () => {
    expect(fechaDeCierre('2027-02', '2027-03-05').fecha).toBe('2027-02-28')
  })
})
