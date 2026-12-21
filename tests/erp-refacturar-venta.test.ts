/**
 * «Facturar a otra empresa» (`refacturarVenta` de api/_erp.js; Darío 21-dic, caso Juan Dotti): NC de la factura vigente ENTERA
 * + factura nueva por el MISMO importe al receptor nuevo, con otra clave, las dos atadas a la venta. La venta ⛔ se toca.
 * Base, motor y ARCA simulados. Y las reglas puras: `puedeRefacturar`, `vivasYAcreditadas`, `ultimaFacturaAtada` y
 * `estaAcreditadaEntera` con dos facturas.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { CBTE, COND_IVA, DOC } from '../motor/arca/arca.core.js'

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- filas simuladas de la base, de forma libre
type Fila = Record<string, any>

const VENTA = '2a2cc24a-6836-4521-b7b0-018c79886cc4'
const CLIENTE = 'd3ec4928-a72d-48a8-b0b6-fc849b1a9cc4'
const VIEJA = {
  id: 'f0af1705-6808-4a19-ab1a-9e4e9bf07a90', ambiente: 'homologacion', marca: 'bdi', venta_id: VENTA, tipo: CBTE.FACTURA_A, pto_vta: 2, numero: 227,
  fecha: '2026-12-17', total: '2734700.00', doc_tipo: DOC.CUIT, doc_nro: '30719599806', cond_iva: COND_IVA.RESPONSABLE_INSCRIPTO, estado: 'autorizada',
  clase: 'venta', renglones: [{ descripcion: 'Funda', cantidad: 662, unitario: 4131, importe: 2734700 }], cliente_id: CLIENTE, asociado_id: null,
}
const NUEVA = { ventaId: VENTA, clase: 'A', doc: '30718151011', condicion: 'ri', razonSocial: 'TECHNOSTATION SRL', domicilio: 'San Juan' }

const s = {
  filas: [] as Array<Fila>, pedidos: [] as Array<Fila>, atadas: [] as Array<Fila>,
  fichas: [] as Array<Fila>, ventaEditada: false, rechazar: false, venta: {} as Fila,
}

vi.mock('../api/_facturacion.js', () => ({ arcaConectado: () => true, SIN_ARCA: 'sin certificado', baseFacturacion: () => null, clienteArcaDelEntorno: () => ({ arca: null }), repoFacturas: () => null }))
vi.mock('../motor/venta/registrar.mjs', () => ({
  vincularFactura: async (_db: unknown, e: Fila) => { s.atadas.push(e); return { ok: true } },
  guardarCliente: async (_db: unknown, e: Fila) => { s.fichas.push(e); return { ok: true, cliente: { id: 'ficha-nueva', nombre: e.nombre, razon_social: e.razon_social, domicilio: e.domicilio } } },
}))
vi.mock('../motor/venta/ficha.mjs', () => ({ editarVenta: async () => { s.ventaEditada = true; return { ok: true } } }))

const arca = {
  ultimo: async (_pv: number, tipo: number) => (tipo === CBTE.NC_A ? 10 : 300),
  solicitar: async ({ desde, comprobantes }: { desde: number, comprobantes: Array<Fila> }) => {
    s.pedidos.push(...comprobantes)
    const rechaza = s.rechazar && comprobantes[0].tipo !== CBTE.NC_A
    return { resultado: rechaza ? 'R' : 'A', errores: [], detalles: comprobantes.map((_, j) => (rechaza ? { numero: desde + j, resultado: 'R', observaciones: [{ codigo: 10015, mensaje: 'CUIT no válido' }] } : { numero: desde + j, resultado: 'A', cae: '8000', caeVence: '2026-12-31', observaciones: [] })) }
  },
  consultar: async () => null,
}
const repo = {
  tomarCandado: async () => true, soltarCandado: async () => {}, reservadas: async () => [],
  ventasFacturadas: async ({ nc, ventaIds }: { nc: boolean, ventaIds: string[] }) => new Set(s.filas.filter((f) => f.estado !== 'rechazada' && nc === [3, 8].includes(Number(f.tipo)) && ventaIds.includes(String(f.venta_id))).map((f) => String(f.venta_id))),
  reservar: async (fs: Array<Fila>) => { s.filas.push(...fs) },
  resolver: async (id: string, c: Fila) => { Object.assign(s.filas.find((f) => f.id === id) || {}, c) },
}
const db = {
  query: async (sql: string) => {
    if (/from venta_ficha/.test(sql)) return { rows: [s.venta] }
    if (/from cliente/.test(sql)) return { rows: [{ nombre: 'Juan Dotti', razon_social: 'DISTRIOESTE S. A. S.', domicilio: 'Pasteur 751' }] }
    return { rows: [] }
  },
}
const porId = (id: string) => s.filas.find((f) => String(f.id) === String(id)) ?? null
const deps = {
  db, arca, repo, b: {},
  // Lo que la venta tiene atado (la ficha del motor) + las NC que acreditan esas facturas.
  facturasDeVenta: async () => {
    const ids = new Set([VIEJA.id, ...s.atadas.map((a) => String(a.factura_id))])
    return s.filas.filter((f) => ids.has(String(f.id)) || ids.has(String(f.asociado_id)))
  },
  leerFactura: async (id: string) => porId(id),
  leerFacturaId: async (id: string) => porId(id),
  ncsDeFactura: async (id: string) => s.filas.filter((f) => f.asociado_id === id && [3, 8].includes(Number(f.tipo)) && f.estado !== 'rechazada'),
}

describe('refacturarVenta', () => {
  beforeEach(() => {
    s.filas = [{ ...VIEJA }]; s.pedidos = []; s.atadas = []; s.fichas = []; s.ventaEditada = false; s.rechazar = false
    s.venta = { id: VENTA, empresa_id: 'areben', marca: 'bdi', numero: '34550', tipo: 'venta', estado: 'confirmada', origen: 'mayorista', total: '2734700.00', cliente_id: CLIENTE, lineas: [], detalle: {}, facturas: [{ tipo: 'factura', factura_id: VIEJA.id, creada_en: '2026-12-17T13:00:59Z' }] }
  })

  it('simular: dice qué factura se reemplaza, ⛔ pide nada', async () => {
    const { refacturarVenta } = await import('../api/_erp.js')
    const r = await refacturarVenta({ marca: 'bdi', body: { ventaId: VENTA, simular: true }, usuario: 'Darío' }, deps)
    expect(r).toEqual({ ok: true, simulado: true, actual: { tipo: CBTE.FACTURA_A, ptoVta: 2, numero: 227, total: 2734700, docNro: 30719599806, vigente: true } })
    expect(s.pedidos).toHaveLength(0)
  })

  it('NC A de la 227 entera + factura A nueva a Technostation por el MISMO importe; las dos atadas a la venta; la venta ⛔ cambia de cliente', async () => {
    const { refacturarVenta } = await import('../api/_erp.js')
    const r = await refacturarVenta({ marca: 'bdi', body: NUEVA, usuario: 'Darío' }, deps)
    expect(r).toMatchObject({ ok: true, avisos: [] })
    expect(s.pedidos).toHaveLength(2)
    expect(s.pedidos[0]).toMatchObject({ tipo: CBTE.NC_A, total: 2734700, ventaId: VENTA, asociado: { tipo: CBTE.FACTURA_A, ptoVta: 2, numero: 227 }, receptor: { docTipo: DOC.CUIT, docNro: 30719599806 } })
    expect(s.pedidos[1]).toMatchObject({ tipo: CBTE.FACTURA_A, total: 2734700, receptor: { docTipo: DOC.CUIT, docNro: 30718151011, condicionIva: COND_IVA.RESPONSABLE_INSCRIPTO } })
    expect(String(s.pedidos[1].ventaId)).toMatch(new RegExp(`^${VENTA}:refactura:[0-9a-f-]{36}$`))
    const nueva = s.filas.find((f) => f.tipo === CBTE.FACTURA_A && f.id !== VIEJA.id)!
    expect(nueva).toMatchObject({ estado: 'autorizada', clase: 'venta', cliente_id: CLIENTE, renglones: VIEJA.renglones })
    expect(s.atadas.map((a) => a.tipo)).toEqual(['nc', 'factura'])
    expect(s.atadas.every((a) => a.venta_id === VENTA)).toBe(true)
    // La ficha de Technostation queda (el PDF lleva su razón social), pero la venta sigue a nombre de Juan.
    expect(s.fichas[0]).toMatchObject({ doc: '30718151011', razon_social: 'TECHNOSTATION SRL' })
    expect(s.ventaEditada).toBe(false)
    expect(r).toMatchObject({ factura: { numero: 301, receptor_nombre: 'TECHNOSTATION SRL' }, nc: { numero: 11, tipo: CBTE.NC_A } })
  })

  it('pedirlo dos veces ⛔ hace otra NC: ya está a ese nombre', async () => {
    const { refacturarVenta } = await import('../api/_erp.js')
    await refacturarVenta({ marca: 'bdi', body: NUEVA, usuario: 'Darío' }, deps)
    s.venta.facturas = s.atadas.map((a, i) => ({ tipo: a.tipo, factura_id: a.factura_id, creada_en: `2026-12-21T1${i}:00:00Z` })).concat(s.venta.facturas)
    const r = await refacturarVenta({ marca: 'bdi', body: NUEVA, usuario: 'Darío' }, deps)
    expect(r).toEqual({ status: 409, error: 'La factura ya está a ese nombre.' })
    expect(s.pedidos).toHaveLength(2)
  })

  it('🔴 ARCA rechaza la factura nueva: queda la NC, se dice, y volver a pedirlo hace SÓLO la factura', async () => {
    const { refacturarVenta } = await import('../api/_erp.js')
    s.rechazar = true
    const r = await refacturarVenta({ marca: 'bdi', body: NUEVA, usuario: 'Darío' }, deps)
    expect(r).toMatchObject({ status: 409, error: expect.stringMatching(/^Salió la nota de crédito 11, pero la factura nueva no .*CUIT no válido.*Volvé a tocar/) })
    expect(s.atadas.map((a) => a.tipo)).toEqual(['nc'])
    s.rechazar = false
    const n = s.pedidos.length
    const otra = await refacturarVenta({ marca: 'bdi', body: NUEVA, usuario: 'Darío' }, deps)
    expect(otra).toMatchObject({ ok: true, nc: null })
    expect(s.pedidos.slice(n).map((p) => p.tipo)).toEqual([CBTE.FACTURA_A])
    expect(s.atadas.map((a) => a.tipo)).toEqual(['nc', 'factura'])
  })

  it('⛔ sin ARCA, venta anulada, cambio, sin factura, o el mismo CUIT: no sale nada', async () => {
    const { refacturarVenta } = await import('../api/_erp.js')
    expect(await refacturarVenta({ marca: 'bdi', body: NUEVA, usuario: 'x' }, { ...deps, arca: undefined })).toMatchObject({ status: 409, error: 'sin certificado' })
    expect(await refacturarVenta({ marca: 'bdi', body: { ...NUEVA, doc: '30719599806' }, usuario: 'x' }, deps)).toEqual({ status: 409, error: 'La factura ya está a ese nombre.' })
    s.venta.estado = 'anulada'
    expect(await refacturarVenta({ marca: 'bdi', body: NUEVA, usuario: 'x' }, deps)).toMatchObject({ status: 409, error: expect.stringMatching(/anulada/) })
    s.venta.estado = 'confirmada'; s.venta.tipo = 'cambio'
    expect(await refacturarVenta({ marca: 'bdi', body: NUEVA, usuario: 'x' }, deps)).toMatchObject({ status: 409 })
    s.venta.tipo = 'venta'; s.filas = []
    expect(await refacturarVenta({ marca: 'bdi', body: NUEVA, usuario: 'x' }, deps)).toEqual({ status: 409, error: 'La venta no tiene factura: se factura con «Facturar».' })
    expect(await refacturarVenta({ marca: 'bdi', body: { ...NUEVA, doc: '123' }, usuario: 'x' }, deps)).toMatchObject({ status: 400 })
    expect(s.pedidos).toHaveLength(0)
  })

  it('B a consumidor final → A con CUIT, venta SIN cliente: la venta queda a nombre de la empresa nueva (como en la Caja)', async () => {
    const { refacturarVenta } = await import('../api/_erp.js')
    s.filas = [{ ...VIEJA, tipo: CBTE.FACTURA_B, doc_tipo: DOC.SIN_IDENTIFICAR, doc_nro: '0', cond_iva: COND_IVA.CONSUMIDOR_FINAL, cliente_id: null }]
    s.venta.cliente_id = null
    const r = await refacturarVenta({ marca: 'bdi', body: NUEVA, usuario: 'x' }, deps)
    expect(r).toMatchObject({ ok: true })
    expect(s.pedidos.map((p) => p.tipo)).toEqual([CBTE.NC_B, CBTE.FACTURA_A])
    expect(s.ventaEditada).toBe(true)
  })
})

describe('reglas de «Facturar a otra empresa»', () => {
  it('ultimaFacturaAtada: la última por fecha de atado; estaAcreditadaEntera suma TODAS las facturas', async () => {
    const { ultimaFacturaAtada } = await import('../lib/erp/factura.core.js')
    const { estaAcreditadaEntera } = await import('../lib/erp/venta.core.js')
    const atadas = [{ tipo: 'factura', factura_id: 'vieja', creada_en: '2026-12-17' }, { tipo: 'nc', factura_id: 'nc', creada_en: '2026-12-21T10' }, { tipo: 'factura', factura_id: 'nueva', creada_en: '2026-12-21T11' }]
    expect(ultimaFacturaAtada(atadas)?.factura_id).toBe('nueva')
    expect(ultimaFacturaAtada([])).toBeNull()
    const montos = new Map([['vieja', 100], ['nc', 100], ['nueva', 100]])
    const f = atadas.map((x) => ({ facturaId: x.factura_id, tipo: x.tipo as 'factura' | 'nc' }))
    expect(estaAcreditadaEntera(f, montos)).toBe(false)
    expect(estaAcreditadaEntera([...f, { facturaId: 'nc2', tipo: 'nc' }], new Map([...montos, ['nc2', 100]]))).toBe(true)
    // Con una sola factura, como siempre.
    expect(estaAcreditadaEntera(f.slice(0, 2), montos)).toBe(true)
  })

  it('puedeRefacturar: partes, NC parcial de un cambio y dos vivas ⛔', async () => {
    const { puedeRefacturar, vivasYAcreditadas } = await import('../lib/erp/factura.core.js')
    const f = { origen: 'mayorista', estado: 'confirmada', tipo: 'venta' }
    const pedida = { tipo: CBTE.FACTURA_A, receptor: { docTipo: DOC.CUIT, docNro: 30718151011 } }
    const fac = (id: string, extra = {}) => ({ id, tipo: CBTE.FACTURA_A, total: '100', estado: 'autorizada', clase: 'venta', doc_tipo: DOC.CUIT, doc_nro: '30719599806', ...extra })
    expect(puedeRefacturar(f, { ...vivasYAcreditadas([fac('a')]), pedida })).toBeNull()
    expect(puedeRefacturar(f, { ...vivasYAcreditadas([fac('a', { clase: 'parte' })]), pedida })).toMatch(/por partes/)
    expect(puedeRefacturar(f, { ...vivasYAcreditadas([fac('a'), { id: 'n', tipo: CBTE.NC_A, total: '30', estado: 'autorizada', asociado_id: 'a' }]), pedida })).toMatch(/cambio/)
    expect(puedeRefacturar(f, { ...vivasYAcreditadas([fac('a'), fac('b')]), pedida })).toMatch(/más de una/)
    expect(puedeRefacturar({ ...f, origen: 'gn' }, { ...vivasYAcreditadas([fac('a')]), pedida })).toMatch(/sistema anterior/)
    // Rechazadas ⛔ cuentan.
    expect(puedeRefacturar(f, { ...vivasYAcreditadas([fac('a', { estado: 'rechazada' })]), pedida })).toMatch(/no tiene factura/)
  })
})
