import { describe, it, expect } from 'vitest'
import { LIFESPAN_SIN_DATO, type Producto } from '@/lib/etl/tipos'
import {
  buscar,
  colorDesfase,
  computarFilas,
  etiquetaDesfase,
  ocultosPorFaltaDeCosto,
  ordenar,
  resumen,
} from '@/lib/margenes'
import { indexarTn } from '@/lib/tn'

function prod(over: Partial<Producto> & { id: string }): Producto {
  return {
    name: 'X', sku: null, proveedor: null, category: null, retailer_price: 0, unit_cost: 0, sinCosto: false,
    margin: null, markup: null, ingresoMes: null, ingresoFecha: null, diasVivo: null, firstSale: null, lastSale: null, daysSinceLast: 0,
    sales7: 0, sales15: 0, sales30: 0, sales60: 0, sales90: 0, totalSales: 0, monthlySales: [],
    stock: 0, lifespan: LIFESPAN_SIN_DATO, lifespanFirst: LIFESPAN_SIN_DATO,
    phase: { label: 'madurez', cls: 'badge-info' }, ventasMin: { total: 0, s7: 0, s15: 0, s30: 0, s90: 0, first: null, last: null }, ventasMay: { total: 0, s7: 0, s15: 0, s30: 0, s90: 0, first: null, last: null }, minOnline: 0, minLocal: 0, ...over,
  }
}

describe('computarFilas · disponibles + exclusiones', () => {
  const productos = [
    prod({ id: '1', name: 'A', stock: 5, unit_cost: 100, retailer_price: 250 }),
    prod({ id: '2', name: 'Sin stock', stock: 0, unit_cost: 100, retailer_price: 250 }),
    prod({ id: '3', name: 'Sin costo', stock: 5, unit_cost: 0, retailer_price: 250 }),
    prod({ id: '4', name: 'Sin precio', stock: 5, unit_cost: 100, retailer_price: 0 }),
    prod({ id: '5', name: 'Stunned', sku: 'STU-001', stock: 5, unit_cost: 100, retailer_price: 250 }),
  ]

  it('sólo con stock, costo y precio', () => {
    const filas = computarFilas(productos, indexarTn([]), 130, 'zattia')
    expect(filas.map((f) => f.p.id)).toEqual(['1'])
  })

  // 🔴 Hasta el 22-ago-2026 el SKU "stu" salía SIEMPRE, y por eso los 28 productos de Stunned no
  // tenían margen en ninguna pantalla ni cartel que lo dijera. Ahora es un corte que se pide: la
  // misma lista, con la otra línea, devuelve el otro producto y no vacío.
  it('🔴 la línea CORTA, no borra: Stunned devuelve los suyos', () => {
    expect(computarFilas(productos, indexarTn([]), 130, 'stunned').map((f) => f.p.id)).toEqual(['5'])
  })

  // 🔴 13-dic-2026: las remeras del Drop 3 de Stunned tenían el SKU vacío en el producto (proveedor STUNNED). Con el SKU
  // pelado caían en Zattia: el ETL ya las dejaba en Stunned y este corte las volvía a sacar.
  it('🔴 el producto sin SKU con proveedor STUNNED es de Stunned, ⛔ de Zattia', () => {
    const conSinSku = [...productos, prod({ id: '6', name: 'REMERA RACING', sku: null, proveedor: 'STUNNED', stock: 3, unit_cost: 100, retailer_price: 250 })]
    expect(computarFilas(conSinSku, indexarTn([]), 130, 'stunned').map((f) => f.p.id)).toEqual(['5', '6'])
    expect(computarFilas(conSinSku, indexarTn([]), 130, 'zattia').map((f) => f.p.id)).toEqual(['1'])
  })

  it('en BDI no hay corte: el prefijo STU no significa nada ahí', () => {
    expect(computarFilas(productos, indexarTn([]), 130, 'bdi').map((f) => f.p.id)).toEqual(['1', '5'])
  })

  it('las dos líneas juntas no pierden ni repiten ninguna fila disponible', () => {
    const z = computarFilas(productos, indexarTn([]), 130, 'zattia').map((f) => f.p.id)
    const s = computarFilas(productos, indexarTn([]), 130, 'stunned').map((f) => f.p.id)
    expect([...z, ...s].sort()).toEqual(['1', '5'])
  })

  // Cuando el token de GN pierde `costs:read` la API deja de mandar `unit_cost` y TODOS los
  // productos caen en este filtro: la pantalla se ve vacía como si no hubiera stock. Le pasó a
  // BDI con sus 428 productos y nadie lo notó. El contador es lo que hace visible la diferencia
  // entre "no hay productos" y "no sabemos cuánto cuestan".
  it('cuenta aparte los que se ocultan por falta de costo, y NO los confunde con costo cero', () => {
    const conStock = { stock: 5, retailer_price: 250 }
    expect(ocultosPorFaltaDeCosto([
      prod({ id: '1', ...conStock, unit_cost: 100 }), // tiene costo
      prod({ id: '2', ...conStock, unit_cost: 0, sinCosto: true }), // GN no lo mandó
      prod({ id: '3', ...conStock, unit_cost: 0 }), // costo cero cargado a mano: NO cuenta
      prod({ id: '4', stock: 0, retailer_price: 250, unit_cost: 0, sinCosto: true }), // sin stock: no se muestra igual
      prod({ id: '5', ...conStock, retailer_price: 0, unit_cost: 0, sinCosto: true }), // sin precio tampoco
    ])).toBe(1)
  })

  it('sin ningún costo cargado, todos los disponibles quedan contados', () => {
    const todos = [1, 2, 3].map((i) => prod({ id: String(i), stock: 5, retailer_price: 250, unit_cost: 0, sinCosto: true }))
    expect(computarFilas(todos, indexarTn([]), 130, 'zattia')).toHaveLength(0)
    expect(ocultosPorFaltaDeCosto(todos)).toBe(3)
  })

  it('markup y margen sobre el minorista si no hay promo', () => {
    const [f] = computarFilas([productos[0]], indexarTn([]), 130, 'zattia')
    expect(f.markup).toBeCloseTo(150) // 250/100 - 1 = 1.5 → 150%
    expect(f.margin).toBeCloseTo(60) // (250-100)/250 = 0.6 → 60%
    expect(f.desfase).toBeCloseTo(20) // 150 - 130
    expect(f.esPromo).toBe(false)
    expect(f.precio).toBe(250)
  })

  it('usa la promo de TN si existe (más barata) y trae la foto', () => {
    const idx = indexarTn([{ sku: 'P1', name: 'A', promo_price: 200, images: ['x.jpg'] }])
    const [f] = computarFilas([prod({ id: '1', name: 'A', sku: 'P1', stock: 5, unit_cost: 100, retailer_price: 250 })], idx, 130, 'zattia')
    expect(f.esPromo).toBe(true)
    expect(f.precio).toBe(200)
    expect(f.markup).toBeCloseTo(100) // 200/100 - 1
    expect(f.foto).toBe('x.jpg')
  })
})

describe('buscar / ordenar / resumen', () => {
  const filas = computarFilas(
    [
      prod({ id: '1', name: 'Alfa', stock: 3, unit_cost: 100, retailer_price: 300 }), // mk 200
      prod({ id: '2', name: 'Beta', stock: 9, unit_cost: 100, retailer_price: 150 }), // mk 50
      prod({ id: '3', name: 'Gama', stock: 1, unit_cost: 100, retailer_price: 250 }), // mk 150
    ],
    indexarTn([]),
    130,
    'zattia',
  )

  it('buscar por nombre', () => {
    expect(buscar(filas, 'beta').map((f) => f.p.id)).toEqual(['2'])
  })
  it('ordenar markup desc / asc / stock', () => {
    expect(ordenar(filas, 'markup-desc').map((f) => f.p.id)).toEqual(['1', '3', '2'])
    expect(ordenar(filas, 'markup-asc').map((f) => f.p.id)).toEqual(['2', '3', '1'])
    expect(ordenar(filas, 'stock-desc').map((f) => f.p.id)).toEqual(['2', '1', '3'])
  })
  it('resumen: promedio, mediana y desfasados (>15pts sobre objetivo 130)', () => {
    const r = resumen(filas)!
    expect(r.count).toBe(3)
    expect(r.prom).toBeCloseTo((200 + 50 + 150) / 3)
    expect(r.mediana).toBe(150) // ordenados [50,150,200], mediana índice 1
    expect(r.desfasados).toBe(2) // markup 200 (desf 70) y 150 (desf 20) > 15; 50 no
  })
  it('resumen null si no hay filas', () => {
    expect(resumen([])).toBeNull()
  })
})

describe('colorDesfase / etiquetaDesfase', () => {
  it('bandas de color', () => {
    expect(colorDesfase(60).color).toBe('#DC2626')
    expect(colorDesfase(20).color).toBe('#D97706')
    expect(colorDesfase(0).color).toBe('#16A34A')
    expect(colorDesfase(-30).color).toBe('#2563EB')
  })
  it('etiqueta', () => {
    expect(etiquetaDesfase(5)).toBe('en objetivo')
    expect(etiquetaDesfase(40)).toBe('+40 pts vs obj.')
    expect(etiquetaDesfase(-40)).toBe('−40 pts vs obj.')
  })
})
