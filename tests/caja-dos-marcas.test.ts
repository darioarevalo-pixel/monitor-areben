import { describe, expect, it } from 'vitest'
import { cobroDosMarcas, comoUnCobro, partesPorMarca, pendientesJuntas, porQueSeparadas, repartirPagaCon } from '../lib/caja/dos-marcas.core.js'
import { REGLAS_INICIALES, cobro, pagosDeMedio, renglones } from '../lib/caja/core.core.js'

const respuestas = { promoCreditoHoy: false, esDelBanco: true, seisCuotas: false }
const filasZ = renglones([{ product_id: 1, size_id: 1, cantidad: 1, precio: 41490 }])
const filasS = renglones([{ product_id: 2, size_id: 2, cantidad: 1, precio: 22090, linea: 'stunned', oferta: true }])
const partes = [{ linea: 'zattia', indices: [0], filas: filasZ }, { linea: 'stunned', indices: [1], filas: filasS }]

describe('Zattia y Stunned en un solo cobro', () => {
  it('separa por marca, primero Zattia, sin perder renglones', () => {
    expect(partesPorMarca(['stunned', 'zattia', 'stunned'])).toEqual([{ linea: 'zattia', indices: [1] }, { linea: 'stunned', indices: [0, 2] }])
    expect(partesPorMarca(['stunned'])).toHaveLength(1)
  })
  for (const medio of ['efectivo', 'transferencia', 'debito', 'credito'] as const) {
    it(`${medio}: cada marca paga lo mismo que cobrada sola, y el total es la suma`, () => {
      const solas = [filasZ, filasS].map((filas) => cobro({ filas, pagos: pagosDeMedio(medio, { filas, reglas: REGLAS_INICIALES, total: 63580, ...respuestas }), reglas: REGLAS_INICIALES, descuentoVenta: null }).total)
      const r = cobroDosMarcas({ partes, medio, reglas: REGLAS_INICIALES, respuestas })
      expect(r.partes.map((p) => p.c.total)).toEqual(solas)
      expect(r.c.total).toBe(solas[0] + solas[1])
    })
  }
  it('una marca en $0 no se cobra junta', () => {
    expect(() => cobroDosMarcas({ partes: [partes[0], { ...partes[1], descuentoVenta: { tipo: 'pesos', valor: 22090 } }], medio: 'efectivo', reglas: REGLAS_INICIALES, respuestas })).toThrow(/por|después/)
  })
  it('dice qué impide cobrarlas juntas', () => {
    expect(porQueSeparadas({})).toBeNull()
    expect(porQueSeparadas({ giftCard: true })).toBe('Gift card no válida para venta mixta (Zattia - Stunned): cobralas por separado.')
    expect(porQueSeparadas({ saldo: true })).toBe('Forma de pago no válida para venta mixta (Zattia - Stunned): cobralas por separado.')
  })
})

describe('las dos ventas como un cobro', () => {
  const v = (id: string, otra: string, primera: boolean, estado = 'esperando_pago') => ({ id, estado, total: primera ? 100 : 50, subtotal: primera ? 100 : 50, renglones: [{}], pagos: [{}], a_mano: { venta: 0, prendas: 5, precios: 0, junta: { id: otra, primera, total: 150 } } })
  it('el descuento de una marca cambia su total y el de las dos, ⛔ el de la otra', () => {
    const con = (descuentoVenta: { tipo: 'pesos'; valor: number } | null) => cobroDosMarcas({ partes: [partes[0], { ...partes[1], descuentoVenta }], medio: 'efectivo', reglas: REGLAS_INICIALES, respuestas })
    const [sin, desc] = [con(null), con({ tipo: 'pesos', valor: 5000 })]
    expect(desc.partes[0].c.total).toBe(sin.partes[0].c.total)
    expect(desc.partes[1].c.total).toBeLessThan(sin.partes[1].c.total)
    expect(sin.c.total - desc.c.total).toBe(sin.partes[1].c.total - desc.partes[1].c.total)
  })
  it('el vuelto sale una vez', () => {
    expect(repartirPagaCon(200, [100, 50])).toEqual([100, 100])
    expect(repartirPagaCon(null, [100, 50])).toEqual([null, null])
    expect(repartirPagaCon(120, [100, 50])).toEqual([null, null])
  })
  it('esperando, un cartel; cobradas, dos ventas', () => {
    const [a, b] = [v('a', 'b', true), v('b', 'a', false)]
    expect(pendientesJuntas([b, a])).toEqual([comoUnCobro(a, b)])
    expect(comoUnCobro(a, b)).toMatchObject({ id: 'a', total: 150, a_mano: { prendas: 10 } })
    expect(pendientesJuntas([{ ...a, estado: 'error' }, { ...b, estado: 'error' }])).toHaveLength(2)
    expect(pendientesJuntas([b])).toHaveLength(1)
  })
})

it('🔑 Bruno, 25-dic: «si cambiase» el % de una marca en Reglas, cambian su ticket y el total', () => {
  const regla = (id: string, marca: string, pct: number) => ({ marca, canal: 'local', campania: null, alcance: 'todo', alcance_ids: [], banco: null, cuotas: null, monto_minimo: null, desde: null, hasta: null, dias: null, activa: true, id, nombre: id, medios: ['efectivo'], efecto: 'descuento', pct })
  const con = (lista: unknown[]) => cobroDosMarcas({
    partes: [{ ...partes[0], filas: renglones([{ product_id: 1, size_id: 1, cantidad: 1, precio: 40000, linea: 'zattia' }]) }, { ...partes[1], filas: renglones([{ product_id: 2, size_id: 2, cantidad: 1, precio: 20000, linea: 'stunned' }]) }],
    medio: 'efectivo', reglas: { ...REGLAS_INICIALES, comerciales: { marca: 'zattia', lista, campaniasDe: {}, fecha: '2026-12-26T15:00:00Z' } }, respuestas,
  })
  const ver = (r: ReturnType<typeof con>) => [r.partes.map((p) => [p.c.total, p.c.pagos[0].porcentaje]), r.c.total]
  expect(ver(con([regla('z', 'zattia', 15)]))).toEqual([[[34000, 15], [17000, 15]], 51000])
  expect(ver(con([regla('z', 'zattia', 15), regla('s', 'stunned', 25)]))).toEqual([[[34000, 15], [15000, 25]], 49000])
})
