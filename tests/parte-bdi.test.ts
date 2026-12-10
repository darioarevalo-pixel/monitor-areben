import { describe, it, expect } from 'vitest'
import { armarParteBdi, esperadoA, estadoDeRitmo, periodoDelParte, tramosDelMes, sumarTramo, resumirCompra } from '../lib/parte-bdi/core.js'

const diseno = (nombre: string, entro: number, vendido: number, ult7 = 5) => ({ nombre, entro, vendido, queda: entro - vendido, ult7, enPeriodo: 1, costo: 2000 })

describe('parte de BDI', () => {
  it('el lunes junta sábado y domingo; el resto de los días, el día anterior', () => {
    expect(periodoDelParte('2026-12-07')).toEqual({ desde: '2026-12-05', hasta: '2026-12-06', finde: true })
    expect(periodoDelParte('2026-12-10')).toEqual({ desde: '2026-12-09', hasta: '2026-12-09', finde: false })
    expect(periodoDelParte('2026-12-12')).toEqual({ desde: '2026-12-11', hasta: '2026-12-11', finde: false })
  })

  it('el tramo del mes pasado se recorta a su largo', () => {
    expect(tramosDelMes('2026-03-31').mesPasado).toEqual({ desde: '2026-02-01', hasta: '2026-02-28' })
    expect(tramosDelMes('2026-01-09').mesPasado).toEqual({ desde: '2025-12-01', hasta: '2025-12-09' })
  })

  it('el ritmo de referencia interpola y dice adelante / en ritmo / atrás', () => {
    expect(esperadoA(0)).toBe(0)
    expect(esperadoA(30)).toBe(48)
    expect(esperadoA(45)).toBeCloseTo(60.5)
    expect(esperadoA(400)).toBe(90)
    expect(estadoDeRitmo(12, 6).clave).toBe('ritmo')
    expect(estadoDeRitmo(14, 23).clave).toBe('atras')
    expect(estadoDeRitmo(59, 22).clave).toBe('adelante')
  })

  it('suma sólo los días del tramo', () => {
    const filas = [{ dia: '2026-12-08', plata: 10, pedidos: 1, fundas: 3 }, { dia: '2026-12-09', plata: 5, pedidos: 2, fundas: 1 }]
    expect(sumarTramo(filas, { desde: '2026-12-09', hasta: '2026-12-09' })).toEqual({ plata: 5, pedidos: 2, fundas: 1 })
  })

  it('una compra chica no lista mejores/lentos, y un diseño casi agotado sin ventas no es «frenado»', () => {
    const r = resumirCompra({ fecha: '2026-11-18', dias: 20, disenos: [diseno('CHERRIES CASE', 100, 90, 0), diseno('RIBBON CASE', 100, 40, 0)] })
    expect(r.mejores).toEqual([])
    expect(r.frenados.map((x: { nombre: string }) => x.nombre)).toEqual(['RIBBON CASE'])
    expect(r.pct).toBe(65)
  })

  it('arma asunto, texto y un HTML liviano', () => {
    const c = armarParteBdi({
      hoy: '2026-12-10',
      periodo: periodoDelParte('2026-12-10'),
      diarias: [{ dia: '2026-12-09', plata: 1_500_000, pedidos: 8, fundas: 384 }, { dia: '2026-12-02', plata: 800_000, pedidos: 2, fundas: 171 }],
      clientes: [{ nombre: 'Dina <b>', plata: 257_000, fundas: 59, primera: true, diasSinComprar: null }],
      disenos: [{ nombre: 'VIPER CASE', fundas: 22 }],
      compras: [{ fecha: '2026-12-04', dias: 6, disenos: Array.from({ length: 8 }, (_, i) => diseno(`D${i} CASE`, 500, 60)) }],
      problemas: [],
    })
    expect(c.asunto).toContain('mayorista ayer')
    expect(c.texto).toContain('(nuevo)')
    expect(c.texto).toContain('Viper 22')
    expect(c.html).toContain('Nuevo')
    expect(c.html).not.toContain('Dina <b>')
    expect(c.html.length).toBeLessThan(90_000)
  })
})
