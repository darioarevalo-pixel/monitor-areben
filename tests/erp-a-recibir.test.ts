import { describe, expect, it } from 'vitest'
import {
  DIAS_AVISO_VUELTA, alertasDeCambios, alertasDeVueltas, atrasada, diasDesde, enArreglo, filtrarVentas, mensajeResuelto, motivoLegible,
  preguntaSinEscanear, prendasDeVenta, recibidasDe, sinRecibir, textoAviso, textoPie,
} from '@/lib/erp/a-recibir.core.js'
import { escanear } from '@/lib/erp/desarme.core.js'
import { ventasARecibir } from '../api/_erp-stock.js'

const venta = (o: Record<string, unknown> = {}) => ({
  id: 'v1', numero: 33745, marca: 'bdi', deposito: 'deposito', motivo: 'no se retiro', anulada_en: '2026-11-16T15:00:00Z',
  cliente: 'Candela García', pedido: 22542, dias: 26, atrasada: true,
  lineas: [
    { id: 'l1', variante: '1/2', product_id: '1', size_id: '2', sku: 'F-0274-AZ-17PM', barcode: '7790001', cantidad: 1, costo: 2148.12, nombre: 'SIMPLE CASE', talleNombre: 'iPhone 17 Pro Max - AZUL' },
    { id: 'l2', variante: '3/4', product_id: '3', size_id: '4', sku: 'F-0212-17P', barcode: null, cantidad: 2, costo: 1000, nombre: 'LUCKY CASE', talleNombre: 'iPhone 17 Pro' },
  ],
  ...o,
})

describe('A recibir (Bruno 12-dic, punto 6)', () => {
  it('el aviso es a MÁS de 7 días', () => {
    expect(DIAS_AVISO_VUELTA).toBe(7)
    expect(atrasada(7)).toBe(false)
    expect(atrasada(8)).toBe(true)
    expect(diasDesde('2026-12-01T12:00:00Z', Date.parse('2026-12-12T13:00:00Z'))).toBe(11)
    expect(textoAviso([venta(), venta({ atrasada: false })])).toBe('1 venta espera hace más de 7 días.')
    expect(textoAviso([venta({ atrasada: false })])).toBeNull()
  })

  it('33727 y 33799 de BDI se arreglan el 17/12 (botones apagados)', () => {
    expect(enArreglo('bdi', 33727)).toBe(true)
    expect(enArreglo('bdi', '33799')).toBe(true)
    expect(enArreglo('bdi', 33745)).toBe(false)
    expect(enArreglo('zattia', 33727)).toBe(false)
  })

  it('escanea por código o SKU; lo no escaneado va a No volvió al costo de la venta', () => {
    const v = venta()
    const prendas = prendasDeVenta(v)
    let c: Record<string, number> = {}
    c = escanear(prendas, c, '7790001').contados
    c = escanear(prendas, c, 'f-0212-17p').contados
    expect(recibidasDe(v, c)).toEqual({ l1: 1, l2: 1 })
    const s = sinRecibir(v, c)
    expect(s.lineas.map((x: { linea: { id: string }; cantidad: number }) => [x.linea.id, x.cantidad])).toEqual([['l2', 1]])
    expect(s.gasto).toBe(1000)
    expect(sinRecibir(v).gasto).toBeCloseTo(4148.12)
    const p = preguntaSinEscanear(v, c)
    expect(p.titulo).toBe('¿Recibir con 1 sin escanear?')
    expect(p.confirmar).toBe('Recibir')
    expect(p.cancelar).toBe('Seguir escaneando')
    expect(p.mensaje).toContain('→ No volvió · gasto de post-venta $ 1.000,00')
  })

  it('lista, buscador, pie, motivo y mensaje', () => {
    expect(filtrarVentas([venta(), venta({ id: 'v2', marca: 'zattia', cliente: 'Otra' })], { linea: 'bdi' })).toHaveLength(1)
    expect(filtrarVentas([venta()], { q: 'garcia' })).toHaveLength(1)
    expect(filtrarVentas([venta()], { q: '22542' })).toHaveLength(1)
    expect(filtrarVentas([venta()], { q: 'nada' })).toHaveLength(0)
    expect(textoPie([venta()])).toBe('1 venta · 3 productos')
    expect(motivoLegible('Tienda Nube: pedido #22619 partially_refunded')).toBe('Pago devuelto en Tienda Nube')
    expect(motivoLegible('no se retiro')).toBe('no se retiro')
    expect(mensajeResuelto(venta(), { recibidas: 2, no_volvieron: 1 }, 'Depósito', 1000))
      .toBe('Tienda Nube 22542: 2 productos recibidos en Depósito y 1 no volvió · gasto de post-venta $ 1.000,00.')
    expect(mensajeResuelto(venta({ pedido: null }), { recibidas: 0, no_volvieron: 3 }, 'Depósito', 3)).toMatch(/^Venta #33745: 3 no volvieron/)
  })

  it('la alerta: abre a más de 7 días, ⛔ la del Día de arreglos, se cierra sola cuando ya ⛔ está', () => {
    const ahora = '2026-12-12T12:00:00Z'
    const ventas = [venta({ store: 'bdi' }), venta({ id: 'v2', numero: 33727, store: 'bdi' }), venta({ id: 'v3', numero: 1, atrasada: false, store: 'bdi' })]
    const r = alertasDeVueltas({ ventas: ventas as never, leidas: ['bdi'], existentes: [], ahora })
    expect(r.nuevas.map((a) => a.clave)).toEqual(['venta-a-recibir:bdi:v1'])
    expect(r.nuevas[0].titulo).toBe('Tienda Nube 22542 · Candela García')
    expect(r.nuevas[0].datos.productos).toBe(3)
    const viva = { id: 9, clave: 'venta-a-recibir:bdi:v1', tipo: 'venta-a-recibir', store: 'bdi', estado: 'abierta', historial: [] }
    const cierra = alertasDeVueltas({ ventas: [], leidas: ['bdi'], existentes: [viva], ahora })
    expect(cierra.cambios[0].cambios.estado).toBe('resuelta')
    // Una base que ⛔ se leyó ⛔ cierra nada.
    expect(alertasDeVueltas({ ventas: [], leidas: [], existentes: [viva], ahora }).cambios).toHaveLength(0)
  })
})

it('el cambio con envío avisa a los 20 días y se cierra solo cuando se recibió', () => {
  const ahora = '2027-01-10T12:00:00Z', c = { id: 'c1', store: 'zattia', marca: 'stunned', numero: 8001, pedido: '77', cliente: null, desde: '2026-12-21T12:00:00Z', productos: 1 }
  const p = { leidas: ['zattia'], existentes: [], ahora }
  expect(alertasDeCambios({ ...p, cambios: [c] }).nuevas).toMatchObject([{ clave: 'cambio-a-recibir:zattia:c1', tipo: 'cambio-a-recibir', linea: 'stunned', titulo: 'Cambio de la venta #8001' }])
  expect(alertasDeCambios({ ...p, cambios: [{ ...c, desde: '2026-12-22T12:00:00Z' }] }).nuevas).toHaveLength(0)
  const viva = { id: 1, clave: 'cambio-a-recibir:zattia:c1', tipo: 'cambio-a-recibir', store: 'zattia', estado: 'abierta', historial: [] }
  expect(alertasDeCambios({ ...p, cambios: [], existentes: [viva] }).cambios[0].cambios.estado).toBe('resuelta')
})

describe('ventasARecibir (la lectura)', () => {
  it('une las líneas a su venta y calcula los días', async () => {
    const consultas: string[] = []
    const pg = {
      query: async (sql: string) => {
        consultas.push(sql)
        if (sql.includes('to_regclass')) return { rows: [{ hay: false }] }
        if (sql.includes('venta_vuelta_pendiente')) return { rows: [{ id: 'v1', numero: 33745, marca: 'bdi', deposito: 'deposito', motivo: 'x', anulada_en: new Date('2026-11-16T15:00:00Z'), cliente: null, pedido: 22542 }] }
        return { rows: [{ id: 'l1', venta_id: 'v1', product_id: '1', size_id: '2', sku: 'S', barcode: null, cantidad: 1, costo: 10 }, { id: 'l9', venta_id: 'otra', product_id: '1', size_id: '2', sku: 'S', barcode: null, cantidad: 1, costo: 10 }] }
      },
    }
    const r = await ventasARecibir(pg as never, Date.parse('2026-12-12T12:00:00Z'))
    expect(r).toHaveLength(1)
    expect(r[0].dias).toBe(25)
    expect(r[0].atrasada).toBe(true)
    expect(r[0].lineas.map((l: { id: string }) => l.id)).toEqual(['l1'])
    expect(consultas[0]).toContain("p.vuelta = 'a_recibir' and not v.prueba")
  })
})

describe('un producto sacado de un carrito de Mercado Libre (22-dic)', () => {
  it('se lista por su corrección aunque no haya ventas anuladas, y dice si está empaquetado', async () => {
    const pg = { query: async (sql: string) => {
      if (sql.includes('to_regclass')) return { rows: [{ hay: true }] }
      if (sql.includes('from venta_correccion_vuelta')) return { rows: [{ id: 'k1', vuelta: 'a_desarmar', numero: 34900, marca: 'bdi', deposito: 'deposito_minorista', motivo: 'Cancelado en Mercado Libre', creada_en: new Date('2026-12-10T12:00:00Z'), cliente: 'Ana', lineas: [{ id: 'l1', product_id: '1', size_id: '2', sku: 'S', barcode: null, cantidad: 1, costo: 10 }] }] }
      return { rows: [] }
    } }
    const [v] = await ventasARecibir(pg as never, Date.parse('2026-12-20T12:00:00Z'))
    expect(v).toMatchObject({ id: 'k1', correccionId: 'k1', empaquetado: true, numero: 34900, pedido: null, dias: 10, atrasada: true })
    expect(v).not.toHaveProperty('vuelta')
  })
})
