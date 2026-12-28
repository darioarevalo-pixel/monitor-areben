import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { armarJuez, diasDeAlmanaque, diasJuzgados, ventanas, veredicto } from '@/lib/meta-ads/regla-pauta.core.js'

/**
 * La regla que un día va a apagar pauta sola. Lo que más se prueba es **cuándo NO toca**: apagar algo
 * que vende es la equivocación cara.
 */
type Fila = Record<string, string | number | null>
const HOY = '2026-12-20'
const dia = (k: number) => `2026-12-${String(20 - k).padStart(2, '0')}`
const serie = (compras: number, over: (k: number) => Fila = () => ({})): Fila[] =>
  Array.from({ length: 11 }, (_, i) => 10 - i).map((k) => ({
    fecha: dia(k), objeto_id: 'c1', campaign_id: 'k1', nombre: 'FUNDAS', linea: 'bdi', spend: 10000, compras,
    seguidores: 0, diario_crudo: 1000000, frecuencia: 1.1, estado_efectivo: 'ACTIVE', ...over(k),
  }))
const juzgar = (filas: Fila[], techo: number, extra: Record<string, unknown> = {}) =>
  armarJuez({ conjuntos: filas, campanias: [], decisiones: [], hoy: HOY, vara: () => techo, equilibrio: () => techo * 2, ...extra })('c1')!.ver!

describe('el calendario', () => {
  it('saltea los días que no se juzgan y corre la ventana para atrás', () => {
    expect(diasJuzgados('2026-12-27', 7)).toEqual(['2026-12-27', '2026-12-26', '2026-12-23', '2026-12-22', '2026-12-21', '2026-12-20', '2026-12-19'])
    expect(diasJuzgados('2027-01-01', 1)).toEqual(['2026-12-30'])
    expect(diasDeAlmanaque('2026-12-27', 10)).toBe(12)
  })
  it('el fin de semana sí se juzga', () => expect(diasJuzgados('2026-12-20', 2)).toEqual(['2026-12-20', '2026-12-19']))
})

describe('los cortes', () => {
  it('sube, no toca, baja', () => {
    expect(juzgar(serie(1), 14000).accion).toBe('SUBIR')
    expect(juzgar(serie(1), 12000).accion).toBe('NO TOCAR')
    expect(juzgar(serie(1), 9000)).toMatchObject({ accion: 'BAJAR', nuevo: 8000 })
  })
  it('apaga sólo si además pierde plata', () => {
    expect(juzgar(serie(1), 6000).accion).toBe('BAJAR') // 167% del techo, pero deja plata
    expect(juzgar(serie(1), 4500).accion).toBe('APAGAR') // 222%: pierde
  })
  it('un día sin compras y con poco gasto no alcanza para apagar', () => {
    const f = serie(0, (k) => (k === 8 ? { compras: 1 } : {}))
    expect(juzgar(f, 25000)).toMatchObject({ accion: 'BAJAR', incompleto: true })
  })
  it('no propone un presupuesto menor al mínimo de Meta', () => {
    const v = ventanas(serie(1), dia(1))
    expect(veredicto({ v, vara: 9000, presupuesto: 1966 }).accion).toBe('NO TOCAR')
  })
})

describe('cuándo espera', () => {
  const MALO = 4500
  it('cambió de presupuesto hoy: no repite el recorte', () => {
    const f = [...serie(1), { ...serie(1)[0], fecha: HOY, diario_crudo: 800000 }]
    expect(juzgar(f, MALO)).toMatchObject({ accion: 'ESPERAR', segunCortes: 'APAGAR' })
  })
  it('hay una decisión vigente con fecha, o una de hoy', () => {
    const d = { objeto_id: 'c1', estado: 'vigente', accion: 'NO TOCAR', fecha: dia(2), vence: HOY }
    expect(juzgar(serie(1), MALO, { decisiones: [d] }).accion).toBe('ESPERAR')
    expect(juzgar(serie(1), MALO, { decisiones: [{ ...d, fecha: HOY, vence: null }] }).accion).toBe('ESPERAR')
    expect(juzgar(serie(1), MALO, { decisiones: [{ ...d, vence: dia(1) }] }).accion).toBe('APAGAR')
    expect(juzgar(serie(1), MALO, { decisiones: [{ ...d, estado: 'revocada' }] }).accion).toBe('APAGAR')
  })
  it('no se pudo medir el techo', () => expect(juzgar(serie(1), MALO, { sinMedir: () => 'sin ticket' }).accion).toBe('ESPERAR'))
  it('una prueba sin 2 días completos', () => {
    const f = serie(0, () => ({ nombre: 'TEST X' })).filter((x) => String(x.fecha) >= dia(2))
    expect(juzgar(f, MALO).accion).toBe('ESPERAR')
  })
})

describe('la corrida de prueba', () => {
  it('no puede escribir en Meta ni en la base', () => {
    const s = readFileSync('scripts/pauta-prueba.mjs', 'utf8'), y = readFileSync('.github/workflows/pauta-prueba.yml', 'utf8')
    expect(s).not.toMatch(/graph\.core|\.insert\(|\.update\(|\.upsert\(|\.delete\(|api\/meta-ads/)
    expect(y).not.toMatch(/secrets\.META_ADS_TOKEN/)
  })
  it('no deja lo anotado a la vista: el repo es público', () => {
    expect(readFileSync('.github/workflows/pauta-prueba.yml', 'utf8')).not.toMatch(/upload-artifact|--ver/)
    expect(readFileSync('scripts/pauta-prueba.mjs', 'utf8')).not.toMatch(/STEP_SUMMARY/)
  })
})
