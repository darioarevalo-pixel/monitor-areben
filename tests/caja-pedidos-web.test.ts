import { describe, expect, it } from 'vitest'
import { avisoDeRenglon, faltaPreparar, stockSinReservasWeb, claveSku, estaSinArmar, indicePorSku, pedidosSinArmar } from '@/lib/caja/pedidos-web.core.js'

/**
 * Caja v2 · W1: los pedidos web sin armar (4-oct-2026). Órdenes REALES de Zattia leídas de
 * tiendanube-audit el 4-oct (recortadas, sin cliente ni dirección): una por cada estado que
 * tiene que quedar afuera, y la #7153 (VESTIDO AIXA Rojo), que ese día estaba por empaquetar
 * con 1 sola libre en el Local.
 */
const O = {
  "sinArmar": {
    "number": 7153,
    "fecha": "2026-10-03T21:05:48+0000",
    "pagado_en": "2026-10-03T21:05:48+0000",
    "estado_pago": "paid",
    "estado_orden": "open",
    "envio_estado": "unpacked",
    "envio_tipo": "ship",
    "envio": "Envío Cadeteria Rosario y alrededores",
    "cancelada": false,
    "products": [
      {
        "product_id": 307778851,
        "variant_id": 1367859876,
        "name": "VESTIDO AIXA (Rojo)",
        "sku": "RVE-0022-RO",
        "quantity": 1
      }
    ]
  },
  "empaquetada": {
    "number": 7149,
    "fecha": "2026-10-03T16:12:16+0000",
    "pagado_en": "2026-10-03T16:12:18+0000",
    "estado_pago": "paid",
    "estado_orden": "open",
    "envio_estado": "unshipped",
    "envio_tipo": "ship",
    "envio": "Envío Nube - Correo Argentino Clásico a domicilio",
    "cancelada": false,
    "products": [
      {
        "product_id": 329713943,
        "variant_id": 1467273216,
        "name": "SWEATER DAKOTA (VERDE MILITAR)",
        "sku": "RSW-0026-VEM",
        "quantity": 1
      }
    ]
  },
  "cerrada": {
    "number": 7154,
    "fecha": "2026-10-03T21:39:25+0000",
    "pagado_en": "2026-10-03T21:41:37+0000",
    "estado_pago": "paid",
    "estado_orden": "closed",
    "envio_estado": "delivered",
    "envio_tipo": "pickup",
    "envio": "Zattia Store",
    "cancelada": false,
    "products": [
      {
        "product_id": 368521393,
        "variant_id": 1600484300,
        "name": "TOP AZURI (CHOCOLATE)",
        "sku": "RTO-0409-CT",
        "quantity": 1
      }
    ]
  },
  "cancelada": {
    "number": 7126,
    "fecha": "2026-10-01T18:14:41+0000",
    "pagado_en": "2026-10-03T14:27:42+0000",
    "estado_pago": "paid",
    "estado_orden": "cancelled",
    "envio_estado": "unpacked",
    "envio_tipo": "pickup",
    "envio": "Zattia Store",
    "cancelada": true,
    "products": [
      {
        "product_id": 317351598,
        "variant_id": 1405842824,
        "name": "CORPIÑO GAIA - FUCSIA (S)",
        "sku": "BKC-0005-FC-S",
        "quantity": 1
      },
      {
        "product_id": 309021223,
        "variant_id": 1373604136,
        "name": "BOMBACHA AYLA - FUCSIA (S)",
        "sku": "BKB-0001-FC-S",
        "quantity": 1
      }
    ]
  },
  "pendientePago": {
    "number": 7158,
    "fecha": "2026-10-04T01:34:15+0000",
    "pagado_en": null,
    "estado_pago": "pending",
    "estado_orden": "open",
    "envio_estado": "unpacked",
    "envio_tipo": "pickup",
    "envio": "Punto de retiro",
    "cancelada": false,
    "products": [
      {
        "product_id": 312479294,
        "variant_id": 1386135517,
        "name": "CORPIÑO NYA - NEGRO (S)",
        "sku": "BKC-0003-NG-S",
        "quantity": 1
      },
      {
        "product_id": 312479380,
        "variant_id": 1386136076,
        "name": "BOMBACHA NYA - NEGRA (S)",
        "sku": "BKB-0003-NG-S",
        "quantity": 1
      }
    ]
  },
  "conSinSku": {
    "number": 6966,
    "fecha": "2026-09-28T00:36:10+0000",
    "pagado_en": null,
    "estado_pago": "paid",
    "estado_orden": "open",
    "envio_estado": "unshipped",
    "envio_tipo": "pickup",
    "envio": "Zattia Store",
    "cancelada": false,
    "products": [
      {
        "product_id": 328289042,
        "variant_id": 1460272045,
        "name": "TOP FREYA (NEGRO)",
        "sku": "RTO-0147-NG",
        "quantity": 1
      },
      {
        "product_id": 326012825,
        "variant_id": 1449312517,
        "name": "BOMBACHA AYLA - CHAMPAGNE (L)",
        "sku": "",
        "quantity": 1
      },
      {
        "product_id": 326012635,
        "variant_id": 1449311961,
        "name": "CORPIÑO AYLA - CHAMPAGNE (M)",
        "sku": "",
        "quantity": 1
      }
    ]
  },
  "vieja": {
    "number": 6984,
    "fecha": "2026-09-28T02:45:00+0000",
    "pagado_en": null,
    "estado_pago": "paid",
    "estado_orden": "open",
    "envio_estado": "unpacked",
    "envio_tipo": "ship",
    "envio": "Envío Cadeteria Rosario y alrededores",
    "cancelada": false,
    "products": [
      {
        "product_id": 328289065,
        "variant_id": 1460272163,
        "name": "TOP MOVE (BLANCO)",
        "sku": "RTO-0149-BL",
        "quantity": 1
      },
      {
        "product_id": 368521353,
        "variant_id": 1600484159,
        "name": "SHORT SOLEIL (38)",
        "sku": "RSH-0108-38",
        "quantity": 1
      },
      {
        "product_id": 336741716,
        "variant_id": 1497121445,
        "name": "JEAN WORN (38)",
        "sku": "RJE-0016-38",
        "quantity": 1
      },
      {
        "product_id": 368521382,
        "variant_id": 1600484284,
        "name": "TOP ORBIT (NEGRO)",
        "sku": "RTO-0405-NG",
        "quantity": 1
      }
    ]
  }
} as const

const AHORA = Date.parse('2026-10-04T15:00:00Z')
const todas = Object.values(O) as unknown as Parameters<typeof pedidosSinArmar>[0]

describe('caja · pedidos web sin armar', () => {
  it('sin armar = POR EMPAQUETAR (`unpacked`) y ⛔ cancelada, pagada o SIN PAGAR (marcada aparte)', () => {
    expect(estaSinArmar(O.pendientePago)).toBe(true)
    expect(pedidosSinArmar([O.pendientePago] as never, AHORA, { corte: null })[0].sinPagar).toBe(true)
    expect(pedidosSinArmar([O.sinArmar] as never, AHORA, { corte: null })[0].sinPagar).toBe(false)
    expect(estaSinArmar(O.sinArmar)).toBe(true)
    expect(estaSinArmar(O.vieja)).toBe(true)
  })

  it('🔴 la EMPAQUETADA que espera retiro (abierta, `unshipped`) ⛔ cuenta: su prenda ya ⛔ está en la percha', () => {
    expect(O.empaquetada.estado_orden).toBe('open')
    expect(estaSinArmar(O.empaquetada)).toBe(false)
  })

  it('⛔ cerrada, ⛔ cancelada, ⛔ reembolsada', () => {
    expect(estaSinArmar(O.cerrada)).toBe(false)
    expect(estaSinArmar(O.cancelada)).toBe(false)
    expect(estaSinArmar({ ...O.sinArmar, estado_pago: 'refunded' })).toBe(false)
  })

  it('del más viejo al más nuevo, con las horas desde que se pagó', () => {
    const p = pedidosSinArmar(todas, AHORA, { corte: null })
    // La #7158 (sin pagar, 4-oct 01:34) ⛔ tiene `pagado_en`: ordena por la fecha de la orden.
    expect(p.map((x) => x.numero)).toEqual([6984, 7153, 7158])
    const aixa = p.find((x) => x.numero === 7153)!
    expect(aixa.horas).toBe(Math.floor((AHORA - Date.parse(O.sinArmar.pagado_en!)) / 3_600_000))
    expect(aixa.prendas).toEqual([expect.objectContaining({ sku: 'RVE-0022-RO', cantidad: 1 })])
  })

  it('las líneas sin SKU se CUENTAN (⛔ se esconden) y ⛔ entran al índice', () => {
    // La #6966 real ya estaba empaquetada: se la pone por empaquetar para tener líneas sin SKU.
    const p = pedidosSinArmar([{ ...O.conSinSku, envio_estado: 'unpacked' }] as never, AHORA, { corte: null })
    expect(p.find((x) => x.numero === 6966)!.sinSku).toBe(2)
    expect(Object.keys(indicePorSku(p))).not.toContain('')
  })

  it('el índice junta por SKU y suma la cantidad del mismo pedido', () => {
    const por = indicePorSku([
      { numero: 1, prendas: [{ sku: 'A-1', cantidad: 1 }, { sku: 'A-1', cantidad: 2 }] },
      { numero: 2, prendas: [{ sku: 'A-1', cantidad: 1 }] },
    ] as never)
    expect(por['A-1']).toEqual([{ numero: 1, cantidad: 3, sinPagar: false, reserva: false }, { numero: 2, cantidad: 1, sinPagar: false, reserva: false }])
  })

  it('🔴 la bikini vendida como conjunto («+») avisa en cada parte, y suma con la parte suelta del mismo pedido', () => {
    const por = indicePorSku([{ numero: 7867, reserva: true, prendas: [{ sku: 'BKC-0024-S+BKB-0024-M', cantidad: 1 }, { sku: 'BKC-0024-S', cantidad: 1 }] }] as never)
    expect(Object.fromEntries(Object.entries(por).map(([k, v]) => [k, v[0].cantidad]))).toEqual({ 'BKC-0024-S': 2, 'BKB-0024-M': 1 })
    const aviso = (sku: string, vid: string, local: number, fuera = {}) => {
      const porSku = faltaPreparar({ sku, vid, porSku: por, fuera })
      return avisoDeRenglon({ sku, ...stockSinReservasWeb({ store: 'zattia', enEvento: false, stock: { local, deposito: 0, fuente: 'erp' }, sku, porSku }), enCarrito: 1, porSku })
    }
    expect(aviso('BKB-0024-M', '3_4', 1)?.texto).toBe('Reservada · Pedido #7867')
    expect(aviso('BKB-0024-M', '3_4', 2)).toBeNull()
    expect(aviso('BKB-0024-M', '3_4', 1, { 7867: { '3_4': 1 } })).toBeNull()
  })

  it('sin la hora de ahora ⛔ calcula (⛔ Date.now() adentro)', () => {
    expect(() => pedidosSinArmar(todas, undefined as never)).toThrow(/ahoraMs/)
  })
})

describe('caja · el aviso del renglón', () => {
  const porSku = indicePorSku(pedidosSinArmar(todas, AHORA, { corte: null }))

  it('🔑 lo libre del Local alcanza para la venta y el pedido ⇒ ⛔ avisa (Bruno 25-dic), justo o con mucho stock', () => {
    for (const local of [1, 12]) expect(avisoDeRenglon({ sku: 'RVE-0022-RO', local, deposito: 0, enCarrito: 1, porSku })).toBeNull()
  })

  it('🔴 con 0 libres en el Local la de la percha ES la del pedido: el pedido queda sin stock', () => {
    const a = avisoDeRenglon({ sku: 'RVE-0022-RO', local: 0, deposito: 0, enCarrito: 1, porSku })
    expect(a?.tipo).toBe('sin_stock')
    expect(a?.texto).toBe('Reservada · Pedido #7153')
  })

  it('el Local ⛔ alcanza pero el Depósito sí: se arma TRAYENDO del depósito (el AIXA Rojo del 4-oct: Local 0, 2 para reponer)', () => {
    const a = avisoDeRenglon({ sku: 'RVE-0022-RO', local: 0, deposito: 2, enCarrito: 1, porSku })
    expect(a?.tipo).toBe('reponer')
    expect(a?.texto).toBe('Reservada · Pedido #7153')
    expect(avisoDeRenglon({ sku: 'RVE-0022-RO', local: 0, deposito: 2, enCarrito: 2, porSku })?.tipo).toBe('reponer')
    expect(avisoDeRenglon({ sku: 'RVE-0022-RO', local: 0, deposito: 2, enCarrito: 3, porSku })?.tipo).toBe('sin_stock')
  })

  it('🔴 un Depósito NEGATIVO ⛔ cubre nada', () => {
    expect(avisoDeRenglon({ sku: 'RVE-0022-RO', local: 1, deposito: -1, enCarrito: 2, porSku })?.tipo).toBe('sin_stock')
  })

  it('sin el Depósito ⛔ adivina', () => {
    expect(() => avisoDeRenglon({ sku: 'RVE-0022-RO', local: 0, enCarrito: 1, porSku } as never)).toThrow()
  })

  it('cuenta las del carrito: la 2ª unidad de la misma prenda ya ⛔ alcanza', () => {
    expect(avisoDeRenglon({ sku: 'RVE-0022-RO', local: 1, deposito: 0, enCarrito: 2, porSku })?.tipo).toBe('sin_stock')
  })

  it('el SKU se compara sin mayúsculas ni espacios', () => {
    expect(claveSku('  rve-0022-ro ')).toBe('RVE-0022-RO')
    expect(avisoDeRenglon({ sku: ' rve-0022-ro', local: 0, deposito: 0, enCarrito: 1, porSku })?.tipo).toBe('sin_stock')
  })

  it('un pedido SIN PAGAR se nombra aparte, con «(sin pagar)»', () => {
    const por = indicePorSku([
      { numero: 7160, sinPagar: true, prendas: [{ sku: 'B-1', cantidad: 1 }] },
      { numero: 7153, sinPagar: false, prendas: [{ sku: 'C-1', cantidad: 1 }] },
      { numero: 7161, sinPagar: true, prendas: [{ sku: 'C-1', cantidad: 1 }] },
    ] as never)
    expect(avisoDeRenglon({ sku: 'B-1', local: 0, deposito: 0, enCarrito: 1, porSku: por })?.texto).toBe('Reservada · Pedido #7160 (sin pagar)')
    expect(avisoDeRenglon({ sku: 'C-1', local: 0, deposito: 0, enCarrito: 1, porSku: por })?.texto).toBe('Reservada · Pedido #7153, #7161 (sin pagar)')
  })

  it('una prenda en ningún pedido, o sin SKU ⇒ sin aviso', () => {
    expect(avisoDeRenglon({ sku: 'RVE-0022-NG', local: 0, deposito: 0, enCarrito: 1, porSku })).toBeNull()
    expect(avisoDeRenglon({ sku: '', local: 0, deposito: 0, enCarrito: 1, porSku })).toBeNull()
  })

  it('sin el stock o el carrito ⛔ adivina', () => {
    expect(() => avisoDeRenglon({ sku: 'RVE-0022-RO', local: null, deposito: 0, enCarrito: 1, porSku } as never)).toThrow()
  })
})

describe('stockSinReservasWeb: desde el corte, el pedido sin pagar ⛔ bajó del libro', () => {
  const sinPagar = { 'STU-1': [{ numero: 7, cantidad: 1, sinPagar: true }] }
  const pagado = { 'STU-1': [{ numero: 7, cantidad: 1, sinPagar: false }] }
  const base = { store: 'zattia', enEvento: false, sku: 'stu-1' }

  it('🔴 el último par reservado online: la Caja avisa «Reservada» en rojo, ⛔ «armá el pedido»', () => {
    const libre = stockSinReservasWeb({ ...base, stock: { local: 1, deposito: 0, fuente: 'erp' }, porSku: sinPagar })
    expect(libre).toEqual({ local: 0, deposito: 0 })
    const a = avisoDeRenglon({ sku: 'STU-1', ...libre, enCarrito: 1, porSku: sinPagar })
    expect(a?.tipo).toBe('sin_stock')
    expect(a?.texto).toBe('Reservada · Pedido #7 (sin pagar)')
  })
  it('con otra en el depósito: traerla del depósito', () => {
    const libre = stockSinReservasWeb({ ...base, stock: { local: 1, deposito: 2, fuente: 'erp' }, porSku: sinPagar })
    expect(avisoDeRenglon({ sku: 'STU-1', ...libre, enCarrito: 1, porSku: sinPagar })?.tipo).toBe('reponer')
  })
  it('lo PAGADO ya bajó del libro: ⛔ se resta dos veces', () => {
    expect(stockSinReservasWeb({ ...base, stock: { local: 1, deposito: 0, fuente: 'erp' }, porSku: pagado })).toEqual({ local: 1, deposito: 0 })
  })
  it('antes del corte (GN ya lo descontó) ⇒ igual que hoy', () => {
    for (const fuente of ['vivo', 'espejo']) expect(stockSinReservasWeb({ ...base, stock: { local: 1, deposito: 0, fuente }, porSku: sinPagar })).toEqual({ local: 1, deposito: 0 })
  })
  it('BDI vende online del Depósito Minorista: se le resta a ése', () => {
    expect(stockSinReservasWeb({ ...base, store: 'bdi', stock: { local: 1, deposito: 3, fuente: 'erp' }, porSku: sinPagar })).toEqual({ local: 1, deposito: 2 })
  })
  it('en la caja del evento ⛔ se resta: TN ⛔ vende de ahí', () => {
    expect(stockSinReservasWeb({ ...base, enEvento: true, stock: { local: 1, deposito: 0, fuente: 'erp' }, porSku: sinPagar })).toEqual({ local: 1, deposito: 0 })
  })
  it('🔑 Bruno 16-nov: DESPUÉS del corte lo pagado sin preparar todavía está en el estante (baja al preparar) ⇒ SÍ se resta', () => {
    const pagadoPost = { 'STU-1': [{ numero: 7, cantidad: 1, sinPagar: false, reserva: true }] }
    expect(stockSinReservasWeb({ ...base, stock: { local: 1, deposito: 0, fuente: 'erp' }, porSku: pagadoPost })).toEqual({ local: 0, deposito: 0 })
  })
  it('pedidosSinArmar marca `reserva` con la regla del motor: después del corte, pagado o no; antes, sólo lo sin pagar; sin corte dicho, TIRA', () => {
    const orden = (estado_pago: string) => ({ number: 7, estado_pago, envio_estado: 'unpacked', fecha: '2026-11-15T16:16:05Z', pagado_en: estado_pago === 'paid' ? '2026-11-15T16:17:25Z' : null, products: [{ sku: 'STU-1', quantity: 1 }] })
    const post = { corte: '2026-11-14T16:12:57.801Z' }
    expect(pedidosSinArmar([orden('paid'), orden('pending')] as never, AHORA, post).map((p) => p.reserva)).toEqual([true, true])
    // Del más viejo al más nuevo: el sin pagar (desde las 16:16) va antes que el pagado (16:17).
    expect(pedidosSinArmar([orden('paid'), orden('pending')] as never, AHORA, { corte: null }).map((p) => [p.sinPagar, p.reserva])).toEqual([[true, true], [false, false]])
    expect(() => pedidosSinArmar([] as never, AHORA)).toThrow(/corte/)
  })
  it('una prenda que ⛔ está en ningún pedido queda igual', () => {
    expect(stockSinReservasWeb({ ...base, sku: 'OTRA', stock: { local: 1, deposito: 0, fuente: 'erp' }, porSku: sinPagar })).toEqual({ local: 1, deposito: 0 })
  })
})

describe('faltaPreparar: lo ya escaneado en Logística ⛔ cuenta (#bc81d6b2)', () => {
  const porSku = { 'A-1': [{ numero: 7824, cantidad: 1, sinPagar: false, reserva: true }, { numero: 7900, cantidad: 2, sinPagar: false, reserva: true }] }
  const aviso = (fuera: Record<string, Record<string, number>> | undefined, local: number) => {
    const p = faltaPreparar({ sku: 'a-1', vid: '1_2', porSku, fuera })
    const libre = stockSinReservasWeb({ store: 'zattia', enEvento: false, stock: { local, deposito: 0, fuente: 'erp' }, sku: 'A-1', porSku: p })
    return avisoDeRenglon({ sku: 'A-1', ...libre, enCarrito: 1, porSku: p })
  }
  it('🔴 todo escaneado y queda 1 en el Local ⇒ ⛔ avisa; sin saberlo, avisa', () => {
    expect(aviso({ 7824: { '1_2': 1 }, 7900: { '1_2': 2 } }, 1)).toBeNull()
    expect(aviso(undefined, 1)?.texto).toBe('Reservada · Pedido #7824, #7900')
  })
  it('una parte escaneada ⇒ nombra y resta sólo lo que falta', () => {
    expect(aviso({ 7824: { '1_2': 1 }, 7900: { '1_2': 1 } }, 1)?.texto).toBe('Reservada · Pedido #7900')
    expect(aviso({ 7824: { '1_2': 1 }, 7900: { '1_2': 1 } }, 2)).toBeNull()
  })
  it('lo escaneado de OTRA variante del pedido ⛔ lo descuenta', () => {
    expect(faltaPreparar({ sku: 'A-1', vid: '1_2', porSku, fuera: { 7824: { '9_9': 1 } } })['A-1']).toHaveLength(2)
  })
})

describe('stockSinReservasWeb está enganchado al aviso del POS', () => {
  it('el renglón del POS pasa el stock por acá antes del aviso', async () => {
    const { readFileSync } = await import('node:fs')
    const src = readFileSync('components/caja/CajaPOS.tsx', 'utf8')
    expect(src).toMatch(/faltaPreparar\(\{ sku, vid: [^\n]*porSku: pedidosWeb\.porSku, fuera: pedidosWeb\.fuera \}\)\s*\n\s*const libre = stockSinReservasWeb\(\{[^}]*stock, sku[^}]*\}\)\s*\n\s*return avisoDeRenglon\(\{ sku, \.\.\.libre,/)
  })
})
