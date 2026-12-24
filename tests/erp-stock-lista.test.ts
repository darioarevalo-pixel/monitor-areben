/**
 * ERP › Stock › Stock con el molde (diseño §3 y §7): una fila por prenda con lo que hay por depósito. Lo que no se ve si
 * falla: un disponible que ⛔ descuenta lo que apartan los pedidos sin pagar (se vendería dos veces), una prenda negativa
 * que resta del total de las otras, un SKU de TN en minúscula que ⛔ encuentra su prenda, o el libro sin conexión que
 * se lee como «no hay stock».
 */
import { describe, it, expect, vi } from 'vitest'
import {
  armarFilasStock, columnasDe, depositosALaVista, VISTA_INICIAL, VISTAS, contarVistas, filtrar, normalizarPrefs, alternarColumna, ordenar, reservaDePedidos, resumen,
} from '../lib/erp/stock-lista.core.js'
import { listaDeStock } from '../api/_erp-stock.js'

const inv = (product_id: number, size_id: number, store_name: string, available_quantity: number, o: Record<string, unknown> = {}) =>
  ({ product_id, size_id, store_name, available_quantity, product_name: 'TOP SAHARA', size_name: 'S - CHOCOLATE', sku: `TOP-${product_id}-${size_id}`, barcode: `77${product_id}${size_id}`, ...o })
const niv = (product_id: number, size_id: number, deposito: string, nivel: number, linea = 'zattia') => ({ product_id, size_id, deposito, nivel, linea })

const INVENTARIO = [
  inv(1, 1, 'Local', 2), inv(1, 1, 'Deposito ', 5),
  inv(2, 1, 'Local', 0, { product_name: 'BUZO ROMA', size_name: 'L - GRIS', sku: 'STU-0042-GR-L' }), inv(2, 1, 'Deposito ', 3, { product_name: 'BUZO ROMA', size_name: 'L - GRIS', sku: 'STU-0042-GR-L' }),
  inv(3, 1, 'Local', 0, { product_name: 'CINTO CALYPSO', size_name: 'U' }),
]
const NIVELES = [niv(1, 1, 'local', 2), niv(1, 1, 'deposito', 5), niv(2, 1, 'deposito', 3, 'stunned'), niv(3, 1, 'local', -1), niv(9, 9, 'local', 4)]

describe('armarFilasStock', () => {
  const filas = armarFilasStock({
    marca: 'zattia', depositos: ['local', 'deposito', 'evento'], niveles: NIVELES, inventario: INVENTARIO,
    ultimos: [{ product_id: 1, size_id: 1, tipo: 'venta', origen: 'caja', origen_ref: 'venta:296', ocurrido_en: '2026-10-19T13:25:00Z' }],
    reservado: new Map([['1/1', 3]]),
  })
  const de = (id: string) => filas.find((f) => f.id === id)!

  it('disponible = físico − lo que apartan los pedidos sin pagar', () => {
    expect(de('1/1')).toMatchObject({ estanteria: 7, enPedidos: 3, disponible: 4, deps: { local: 2, deposito: 5 }, gn: 7, linea: 'zattia' })
    expect(de('1/1').ultimo).toMatchObject({ tipo: 'venta', ref: 'venta:296' })
  })
  it('la línea sale del ERP (y si no, del código); un depósito sin fila es 0', () => {
    expect(de('2/1')).toMatchObject({ linea: 'stunned', deps: { local: 0, deposito: 3 } })
  })
  it('un producto que el ERP tiene y Gestión Nube ya no: se ve con su id, ⛔ se pierde', () => {
    expect(de('9/9')).toMatchObject({ nombre: 'Producto 9', talleNombre: 'Variante 9', estanteria: 4, gn: null })
  })
  it('negativo en un depósito ⇒ negativo; en el resumen ⛔ resta de las demás', () => {
    expect(de('3/1').negativo).toBe(true)
    expect(resumen(filas)).toMatchObject({ disponible: 4 + 3 + 4, estanteria: 7 + 3 + 4, enPedidos: 3, negativos: 1, prendas: 4 })
  })
  it('vistas con su número, y el buscador por nombre, código o código entero', () => {
    expect(contarVistas(filas)).toEqual({ todo: 4, constock: 3, sinstock: 1, local0: 1, neg: 1, ped: 1, bol: 0 })
    expect(filtrar(filas, { vista: 'sinstock' }).map((f) => f.id)).toEqual(['3/1'])
    expect(filtrar(filas, { vista: 'local0' }).map((f) => f.id)).toEqual(['2/1'])
    expect(filtrar(filas, { q: 'sahara' }).map((f) => f.id)).toEqual(['1/1'])
    expect(filtrar(filas, { q: 'stu-0042' }).map((f) => f.id)).toEqual(['2/1'])
    expect(filtrar(filas, { q: '7711' }).map((f) => f.id)).toEqual(['1/1'])
    expect(filtrar(filas, { linea: 'stunned' }).map((f) => f.id)).toEqual(['2/1'])
  })
  it('ordena por nombre sin elegir; por disponible ↓ al tocar la columna', () => {
    expect(ordenar(filas, null).map((f) => f.nombre)).toEqual(['BUZO ROMA', 'CINTO CALYPSO', 'Producto 9', 'TOP SAHARA'])
    expect(ordenar(filas, { col: 'disp', dir: 'desc' }).map((f) => f.id)).toEqual(['9/9', '1/1', '2/1', '3/1']) // empate en 4: por nombre
    expect(ordenar(filas, { col: 'dep:deposito', dir: 'desc' })[0].id).toBe('1/1')
  })
})

describe('reservaDePedidos (la regla del motor, Bruno 16-nov)', () => {
  // BDI cortó el 14-nov 16:12Z. Molde real: #22583 pagado sin preparar (15-nov); #21985 abierto, pago anulado, preparado (21-oct).
  const CORTES = { bdi: '2026-11-14T16:12:57.801Z' }
  const INV = [{ product_id: 9, size_id: 90, sku: 'F-0162-17PM' }]
  const o = (tn_id: number, x: Record<string, unknown>) => ({ tienda: 'bdi', tn_id, status: 'open', payment_status: 'paid', pagada_en: '2026-11-15T16:17:25Z', creada_en: '2026-11-15T16:16:05Z', envio_estado: 'UNPACKED', ...x })
  const l = (tn_id: number, cantidad = 1, sku = 'f-0162-17pm ') => ({ tienda: 'bdi', tn_id, sku, cantidad })

  it('después del corte, el pagado sin preparar RESERVA; lo preparado ⛔ (ya bajó del Físico); un código que ⛔ cruza se cuenta aparte', () => {
    const r = reservaDePedidos({
      ordenes: [o(1, {}), o(2, { envio_estado: 'PACKED' }), o(3, { payment_status: 'pending', pagada_en: null })],
      lineas: [l(1), l(2), l(3, 2), l(3, 1, 'NO-EXISTE')], netos: [], cortes: CORTES, inventario: INV, kits: [],
    })
    expect(r.reservado.get('9/90')).toBe(3)
    expect(r.sinVariante).toBe(1)
    expect(r.sinVariantePorTienda).toEqual({ bdi: 1 })
  })

  it('Bruno 9-dic: lo ESCANEADO en Logística (el libro del pedido) deja de reservarse; un cancelado escaneado sin empaquetar va a bolsas', () => {
    const netos = [{ tienda: 'bdi', tn_id: 1, product_id: 9, size_id: 90, neto: -2 }, { tienda: 'bdi', tn_id: 4, product_id: 9, size_id: 90, neto: -1 }]
    const r = reservaDePedidos({
      ordenes: [o(1, {}), o(4, { status: 'cancelled', payment_status: 'refunded' })], lineas: [l(1, 3), l(4)], netos, cortes: CORTES, inventario: INV, kits: [],
    })
    expect(r.reservado.get('9/90')).toBe(1)
    expect(r.enBolsas.get('9/90')).toBe(1)
  })
  it('antes del corte (o sin corte) sigue la regla de antes: el pagado ⛔ reserva; #21985 (pre-corte) ⛔ cambia', () => {
    const pre = { creada_en: '2026-10-21T03:21:47Z' }
    const r = reservaDePedidos({ ordenes: [o(1, pre), o(2, { ...pre, payment_status: 'voided', pagada_en: null, envio_estado: 'READY_FOR_PICKUP' })], lineas: [l(1), l(2)], netos: [], cortes: CORTES, inventario: INV, kits: [] })
    expect(r.reservado.size).toBe(0)
    expect(reservaDePedidos({ ordenes: [o(1, {})], lineas: [l(1)], netos: [], cortes: {}, inventario: INV, kits: [] }).reservado.size).toBe(0)
  })
  it('EN BOLSAS: cancelado y preparado, con la funda fuera del libro de ese pedido; desarmado (neto 0) ⛔', () => {
    const canc = o(5, { status: 'cancelled', payment_status: 'voided', envio_estado: 'READY_FOR_PICKUP' })
    const r = reservaDePedidos({ ordenes: [canc, o(6, { status: 'cancelled', envio_estado: 'PACKED' })], lineas: [], cortes: CORTES, inventario: INV, kits: [],
      netos: [{ tienda: 'bdi', tn_id: '5', product_id: 9, size_id: 90, neto: -2 }, { tienda: 'bdi', tn_id: '6', product_id: 9, size_id: 90, neto: 0 }] })
    expect(r.enBolsas.get('9/90')).toBe(2)
    expect(r.reservado.size).toBe(0)
  })
  it('🩱 el CONJUNTO de TN (la bikini, Darío 8-dic #7667) aparta CADA pieza por su variante de TN; roto ⇒ sin variante; sin conjuntos ⛔ elige callado', () => {
    const inv = [...INV, { product_id: 106, size_id: 107, sku: 'BKC-0017-S' }, { product_id: 102, size_id: 103, sku: 'BKB-0017-S' }]
    const kits = [{ variant_id: '1644993117', n: 1, product_id: 106, size_id: 107, cantidad: 1 }, { variant_id: '1644993117', n: 2, product_id: 102, size_id: 103, cantidad: 1 },
      { variant_id: '77', n: 1, product_id: 106, size_id: 107, cantidad: 1 }, { variant_id: '77', n: 2, product_id: 555, size_id: 1, cantidad: 1 }]
    const r = reservaDePedidos({ ordenes: [o(1, {})], cortes: CORTES, inventario: inv, kits, netos: [],
      lineas: [{ tienda: 'bdi', tn_id: 1, variant_id: '1644993117', sku: 'BKC-0017-S+BKB-0017-S', cantidad: 2 }, { tienda: 'bdi', tn_id: 1, variant_id: 77, sku: 'X+Y', cantidad: 1 }, l(1)] })
    expect(r.reservado.get('106/107')).toBe(2)
    expect(r.reservado.get('102/103')).toBe(2)
    expect(r.reservado.get('9/90')).toBe(1)
    expect(r.sinVariante).toBe(1)
    expect(() => reservaDePedidos({ ordenes: [], lineas: [], netos: [], cortes: CORTES, inventario: [] } as never)).toThrow(/conjuntos/)
  })
  it('sin cortes ⛔ elige callado', () => {
    expect(() => reservaDePedidos({ ordenes: [], lineas: [], netos: [], cortes: undefined as never, inventario: [], kits: [] })).toThrow(/cortes/)
  })
  it('armarFilasStock: Disponible = Físico + En bolsas − Reservado', () => {
    const f = armarFilasStock({ marca: 'bdi', depositos: ['local', 'deposito_minorista'], niveles: [niv(9, 90, 'deposito_minorista', 1, 'bdi')], ultimos: [], inventario: [], reservado: new Map([['9/90', 1]]), enBolsas: new Map([['9/90', 2]]) })[0]
    expect(f).toMatchObject({ estanteria: 1, enPedidos: 1, enBolsas: 2, disponible: 2 })
    expect(resumen([f])).toMatchObject({ enBolsas: 2 })
    expect(contarVistas([f])).toMatchObject({ bol: 1 })
  })
})

describe('el depósito mayorista apagado (Darío 18-nov)', () => {
  it('sus negativos viejos ⛔ suman ni marcan la fila', () => {
    const [f] = armarFilasStock({ marca: 'bdi', depositos: ['local', 'deposito_minorista'], niveles: [niv(9, 90, 'deposito_minorista', 3, 'bdi'), niv(9, 90, 'deposito_mayorista', -1, 'bdi')], ultimos: [], inventario: [] })
    expect(f).toMatchObject({ estanteria: 3, disponible: 3, negativo: false })
    expect(Object.keys(f.deps)).toEqual(['local', 'deposito_minorista'])
  })
})

describe('las columnas', () => {
  it('cada base con sus depósitos; las fijas no se ocultan', () => {
    expect(Object.keys(columnasDe('bdi')).filter((k) => k.startsWith('dep:'))).toEqual(['dep:local', 'dep:deposito_minorista', 'dep:exhibicion'])
    const p = normalizarPrefs('zattia', null)
    expect(p.visibles).toEqual(['p', 't', 'disp', 'est', 'dep:local', 'dep:deposito', 'ped', 'bol', 'ult'])
    expect(alternarColumna('zattia', p, 'disp')).toBe(p)
    expect(alternarColumna('zattia', p, 'sku').visibles).toContain('sku')
    expect(columnasDe('zattia')).not.toHaveProperty('gn') // Darío 22-nov: sin la columna de Gestión Nube
    // Lo guardado de otra base (otro depósito) se cae solo.
    expect(normalizarPrefs('zattia', { orden: ['dep:deposito_minorista', 'p'], visibles: ['dep:deposito_minorista', 'p'] }).visibles).toEqual(['p', 't', 'disp'])
  })
})

describe('Bruno 25-nov: abre con TODO; «Con stock» y «Sin stock» son filtros', () => {
  it('«Todo» es la primera vista y con la que abre; después Con stock y Sin stock', () => {
    expect(VISTA_INICIAL).toBe('todo')
    expect(VISTAS.slice(0, 3).map(([k, n]) => [k, n])).toEqual([['todo', 'Todo'], ['constock', 'Con stock'], ['sinstock', 'Sin stock']])
    expect(filtrar([{ disponible: 0 }, { disponible: 2 }] as never).length).toBe(2) // sin vista = todo
  })
})

describe('Bruno 25-nov: «si se desactiva deja de aparecer» (la regla del motor, `depositosDe`)', () => {
  const ub = (id: string, activo: boolean) => ({ id, activo })
  it('una ubicación desactivada ⛔ es columna; activa en alguna línea de la base, sí', () => {
    expect(depositosALaVista('zattia', [ub('local', true), ub('deposito', true), ub('local', true), ub('deposito', true), ub('evento', false)])).toEqual(['local', 'deposito'])
    expect(depositosALaVista('zattia', [ub('local', true), ub('deposito', true), ub('evento', true)])).toEqual(['local', 'deposito', 'evento'])
    // el mayorista de BDI sigue apagado aunque el motor lo tenga activo
    expect(depositosALaVista('bdi', [ub('local', true), ub('deposito_minorista', true), ub('deposito_mayorista', true)])).toEqual(['local', 'deposito_minorista'])
    expect(() => depositosALaVista('zattia', undefined as never)).toThrow()
  })
  it('armarFilasStock ⛔ arma sin las ubicaciones (se pide, ⛔ se adivina)', () => {
    expect(() => armarFilasStock({ marca: 'zattia', niveles: [], ultimos: [], inventario: [] } as never)).toThrow(/ubicaciones activas/)
  })
  it('las columnas y las de siempre salen de las activas', () => {
    expect(Object.keys(columnasDe('zattia', ['local', 'deposito']))).not.toContain('dep:evento')
    expect(normalizarPrefs('zattia', { orden: ['p', 'dep:evento'], visibles: ['p', 'dep:evento'] }, ['local', 'deposito']).visibles).not.toContain('dep:evento')
  })
})

describe('Exhibición de BDI (Bruno 23-dic): es stock y ⛔ se ofrece', () => {
  const base = { product_name: 'FUNDA COLLEGE', size_name: 'iPhone 18 Pro Max', sku: 'F-0331-18PM' }
  const filas = armarFilasStock({
    marca: 'bdi', depositos: ['local', 'deposito_minorista', 'exhibicion'], ultimos: [], inventario: [inv(1, 1, 'Deposito Minorista', 3, base), inv(2, 1, 'Local', 0, base)],
    niveles: [niv(1, 1, 'deposito_minorista', 3, 'bdi'), niv(1, 1, 'exhibicion', 2, 'bdi'), niv(2, 1, 'exhibicion', 1, 'bdi')], reservado: new Map([['1/1', 1]]),
  })
  it('suma al Físico y ⛔ al Disponible', () => {
    expect(filas[0]).toMatchObject({ estanteria: 5, disponible: 2, deps: { local: 0, deposito_minorista: 3, exhibicion: 2 } })
    expect(resumen(filas)).toMatchObject({ estanteria: 6, disponible: 2 })
  })
  it('la que sólo está exhibida es «Sin stock» y ⛔ «Sin stock en el Local» (no hay de dónde reponer)', () => {
    expect(filtrar(filas, { vista: 'sinstock' }).map((f) => f.id)).toEqual(['2/1'])
    expect(filtrar(filas, { vista: 'local0' }).map((f) => f.id)).toEqual(['1/1'])
  })
  it('es columna sólo si está activa', () => {
    const ub = (id: string, activo: boolean) => ({ id, activo })
    expect(depositosALaVista('bdi', [ub('local', true), ub('deposito_minorista', true), ub('exhibicion', false)])).toEqual(['local', 'deposito_minorista'])
    const activas = depositosALaVista('bdi', [ub('local', true), ub('deposito_minorista', true), ub('exhibicion', true)])
    expect(columnasDe('bdi', activas)['dep:exhibicion'][0]).toBe('Exhibición')
    expect(normalizarPrefs('bdi', null, activas).visibles).toContain('dep:exhibicion')
  })
})

describe('listaDeStock (el servidor)', () => {
  const DEPOSITO_FILAS: Record<string, Array<Record<string, unknown>>> = {
    zattia: [{ id: 'local', nombre: 'Local', gn_store_id: 1, activo: true, unidades: 0 }, { id: 'deposito', nombre: 'Deposito', gn_store_id: 2, activo: true, unidades: 0 }],
    stunned: [{ id: 'local', nombre: 'Local', gn_store_id: 1, activo: true, unidades: 0 }, { id: 'deposito', nombre: 'Deposito', gn_store_id: 2, activo: true, unidades: 0 }, { id: 'evento', nombre: 'Evento', gn_store_id: null, activo: false, unidades: 0 }],
    bdi: [{ id: 'local', nombre: 'Local', gn_store_id: 1, activo: true, unidades: 0 }, { id: 'deposito_minorista', nombre: 'Deposito Minorista', gn_store_id: 2, activo: true, unidades: 0 }],
  }
  // 9-dic (ítem 847): lo apartado por los pedidos mayoristas sin preparar (la consulta del motor).
  let MAYORISTA: Array<Record<string, unknown>> = []
  const pg = {
    query: vi.fn(async (sql: string, p: unknown[] = []) => ({
      // «Pedidos cancelados» (Bruno 11-dic): sin corte ni nada resuelto, la lista por pedido viene vacía.
      rows: /from erp_corte|from tn_paquete_resuelto/.test(sql) ? [] : /information_schema/.test(sql) ? [{ hay: true }] : /from pedido_mayorista p join venta/.test(sql) ? MAYORISTA
        : /from deposito d/.test(sql) ? DEPOSITO_FILAS[String(p[0])] ?? []
        : /group by/.test(sql) ? NIVELES : /distinct on/.test(sql) ? [] : [{ hasta: new Date('2026-10-19T16:00:00Z') }],
    })),
  }
  const deps = {
    conMotor: vi.fn(async (_m: string, _q: string, fn: (db: typeof pg) => unknown) => fn(pg)),
    // Un pedido sin pagar abierto (Zattia todavía ⛔ cortó: la regla de antes).
    pedidosParaStock: vi.fn(async () => ({
      ordenes: [{ tienda: 'zattia', tn_id: 1, status: 'open', payment_status: 'pending', pagada_en: null, creada_en: '2026-10-19T10:00:00Z', envio_estado: 'UNPACKED' }],
      lineas: [{ tienda: 'zattia', tn_id: 1, sku: 'TOP-1-1', cantidad: 1 }], netos: [], cortes: {}, kits: [], leidaEn: '2026-10-19T15:00:00Z',
    })),
    leerInventario: vi.fn(async () => INVENTARIO),
  }
  it('suma el ERP en la base y descuenta los pedidos', async () => {
    const r = await listaDeStock({ marca: 'zattia' }, deps) as { filas: Array<{ id: string; disponible: number }>; libroHasta: string; pedidos: number }
    expect(r.filas.find((f) => f.id === '1/1')!.disponible).toBe(6)
    expect(r).toMatchObject({ libroHasta: '2026-10-19T16:00:00.000Z', pedidos: 1 })
  })
  it('lo apartado por un pedido MAYORISTA sin preparar baja el Disponible; el que ya bajó el libro (de antes del 9-dic) ⛔', async () => {
    MAYORISTA = [{ product_id: 1, size_id: 1, pedido: 2, libro: 0 }, { product_id: 1, size_id: 1, pedido: 3, libro: -3 }]
    try {
      const r = await listaDeStock({ marca: 'zattia' }, deps) as { filas: Array<{ id: string; disponible: number; enPedidos: number }> }
      expect(r.filas.find((f) => f.id === '1/1')).toMatchObject({ disponible: 4, enPedidos: 3 })
    } finally { MAYORISTA = [] }
  })
  it('el Evento desactivado (Stunned) ⛔ viene como ubicación ni en las filas', async () => {
    const r = await listaDeStock({ marca: 'zattia' }, deps) as { depositos: string[]; filas: Array<{ deps: Record<string, number> }> }
    expect(r.depositos).toEqual(['local', 'deposito'])
    expect(r.filas.every((f) => !('evento' in f.deps))).toBe(true)
  })
  it('sin la conexión del motor contesta 409 (⛔ una lista vacía que parece «sin stock»)', async () => {
    const r = await listaDeStock({ marca: 'bdi' }, { ...deps, conMotor: async () => ({ status: 409, error: 'falta la conexión' }) })
    expect(r).toEqual({ status: 409, error: 'falta la conexión' })
  })
  it('marca inválida', async () => {
    expect(await listaDeStock({ marca: 'stunned' }, deps)).toMatchObject({ status: 400 })
  })
})

describe('Diseño §9: una sola densidad y mínimos de columna', () => {
  it('la columna del nombre mide ≥ 240 px, las numéricas son px fijos y sólo se estiran las de texto', () => {
    const c = columnasDe('zattia')
    expect(c.p[1]).toBe('minmax(240px, 2fr)')
    expect(c.t[1]).toMatch(/^minmax\(104px/)
    expect(c.ult[1]).toMatch(/^minmax\(150px/)
    for (const k of ['sku', 'disp', 'est', 'dep:local', 'dep:deposito', 'ped', 'linea']) expect(c[k][1]).toMatch(/^\d+px$/)
    expect([c.disp[1], c.est[1], c['dep:local'][1], c.ped[1]]).toEqual(['96px', '76px', '64px', '88px'])
  })
  it('las preferencias guardadas ya no llevan densidad', () => {
    expect(normalizarPrefs('zattia', { orden: [], visibles: [], densidad: 'comoda' })).not.toHaveProperty('densidad')
  })
})
