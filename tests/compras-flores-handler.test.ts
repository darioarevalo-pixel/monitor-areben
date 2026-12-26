import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * El handler de Compras en Flores: lo que ⛔ se ve en la pantalla — que valide aunque el celular mande cualquier cosa, que
 * reintentar ⛔ duplique, que la foto entera ⛔ entre a la fila y que el costo viaje sólo a quien lo ve.
 */
type Fila = Record<string, unknown>
let perfil: Fila
let tablas: Record<string, Fila[]>
let error: { code: string; message: string } | null
let consultas: string[]

function base() {
  return { from: (tabla: string) => {
    const q: { op: string; datos: Fila; donde: [string, unknown][] } = { op: 'leer', datos: {}, donde: [] }
    const correr = () => {
      if (error) return { data: null, error }
      const filas = (tablas[tabla] ??= [])
      const son = filas.filter((f) => q.donde.every(([k, v]) => f[k] === v))
      if (q.op === 'insert') {
        if (filas.some((f) => f.id === q.datos.id)) return { data: null, error: { code: '23505', message: 'repetido' } }
        filas.push({ ...q.datos }); return { data: [{ id: q.datos.id }], error: null }
      }
      if (q.op === 'update') son.forEach((f) => Object.assign(f, q.datos))
      if (q.op === 'delete') tablas[tabla] = filas.filter((f) => !son.includes(f))
      return { data: son, error: null }
    }
    const api: Fila = {
      select: () => api, order: () => api,
      eq: (k: string, v: unknown) => { q.donde.push([k, v]); return api },
      insert: (d: Fila) => { q.op = 'insert'; q.datos = d; return api },
      update: (d: Fila) => { q.op = 'update'; q.datos = d; return api },
      delete: () => { q.op = 'delete'; return api },
      range: async () => correr(),
      then: (ok: (v: unknown) => unknown, mal: (e: unknown) => unknown) => Promise.resolve(correr()).then(ok, mal),
    }
    return api
  } }
}

vi.mock('@supabase/supabase-js', () => ({ createClient: () => base() }))
vi.mock('@/api/_auth.js', () => ({ exigirUsuario: async () => perfil }))
vi.mock('@/api/_erp-permisos-rol.js', () => ({ rolesGuardadosDeMarcas: async () => undefined }))
vi.mock('@/api/_motor-pg.js', () => ({
  conMotor: async (_m: string, _q: string, fn: (pg: unknown) => unknown) => fn({ query: async (sql: string) => {
    consultas.push(sql)
    if (/from proveedor /.test(sql)) return { rows: [{ id: '7', nombre: 'PLAC', prm_id: null, ingresos_id: null }] }
    if (/from producto\s+where/.test(sql)) return { rows: [{ id: 'a', nombre: 'TOP', proveedor: '7', codigo: null }] }
    if (/from variante/.test(sql)) return { rows: [{ producto: 'a', variante: '1', nombre: 'S', sku: 'x', activa: true }] }
    if (/from stock_movimiento/.test(sql)) return { rows: [{ producto: 'a', variante: '1', unidades: 3 }] }
    if (/from costo_vigente/.test(sql)) return { rows: [{ producto: 'a', costo: '500' }] }
    return { rows: [] }
  } }),
}))

async function llamar(req: Fila) {
  const { default: handler } = await import('@/api/_compras-flores.js')
  const r = { code: 0, body: {} as Fila, setHeader() {}, status(c: number) { r.code = c; return r }, json(b: Fila) { r.body = b; return r } }
  await (handler as (a: unknown, b: unknown) => Promise<unknown>)({ headers: {}, ...req }, r)
  return r
}
const leer = (action: string, store = 'zattia') => llamar({ method: 'GET', query: { store, action } })
const mandar = (body: Fila, store = 'zattia') => llamar({ method: 'POST', query: { store }, body })
const FOTO = 'https://abc.public.blob.vercel-storage.com/compras/1.jpg'
const compra = (x: Fila = {}) => ({
  id: 'cf1', proveedor: 'PLAC', proveedor_erp_id: '7', fecha: '2026-12-25', total: 1000, pagos: [{ medio: 'Efectivo', monto: 1000 }],
  factura_modo: 'porcentaje', factura_valor: 50, factura_estado: 'pendiente', factura_para: null, fotos: [FOTO], facturas: [], capturas: [], productos: [{ id: 'a', nombre: 'TOP', foto: null }], ...x,
})
const con = (acceso: Fila) => ({ name: 'Quien Sea', admin: false, cuenta: null, acceso: { zattia: acceso }, funcion: [] })

beforeEach(() => {
  vi.resetModules()
  perfil = { name: 'Bruno', admin: true, cuenta: null, acceso: {}, funcion: [] }
  tablas = {}; error = null; consultas = []
  vi.stubEnv('SUPABASE_SERVICE_KEY', 'x')
})
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks() })

describe('compras-flores', () => {
  it('guarda, y guardar de nuevo la misma compra la edita: ⛔ la duplica ni cambia quién la cargó', async () => {
    expect((await mandar({ action: 'compra.guardar', compra: compra() })).code).toBe(200)
    perfil = con({ 'compras-flores': true })
    expect((await mandar({ action: 'compra.guardar', compra: compra({ total: 2000, pagos: [{ medio: 'Cheque', monto: 2000 }] }) })).code).toBe(200)
    expect(tablas.compra_flores).toHaveLength(1)
    expect(tablas.compra_flores[0]).toMatchObject({ total: 2000, marca: 'zattia', creado_por: 'Bruno', actualizado_por: 'Quien Sea' })
  })
  it('valida en el servidor', async () => {
    const r = await mandar({ action: 'compra.guardar', compra: compra({ total: 500 }) })
    expect([r.code, r.body.error]).toEqual([400, 'Los pagos superan el total de la compra.'])
  })
  it('🔴 una foto sin subir ⛔ entra a la fila, y una dirección ajena tampoco', async () => {
    for (const f of ['data:image/jpeg;base64,AAAA', 'https://otro.com/1.jpg']) {
      expect((await mandar({ action: 'compra.guardar', compra: compra({ fotos: [f] }) })).code).toBe(400)
    }
    expect(tablas.compra_flores ?? []).toHaveLength(0)
  })
  it('elimina sólo la que se pidió', async () => {
    await mandar({ action: 'compra.guardar', compra: compra() })
    await mandar({ action: 'compra.guardar', compra: compra({ id: 'cf2' }) })
    await mandar({ action: 'compra.eliminar', id: 'cf1' })
    expect(tablas.compra_flores.map((c) => c.id)).toEqual(['cf2'])
    expect((await mandar({ action: 'compra.eliminar' })).code).toBe(400)
  })
  it('el proveedor que ya está con ese nombre ⛔ se repite, y toma el WhatsApp que faltaba', async () => {
    tablas.proveedor_local = [{ id: 'pl1', nombre: 'Natural Ind', telefono: null }]
    const r = await mandar({ action: 'proveedor.crear', proveedor: { id: 'pl2', nombre: ' NATURAL  IND ', whatsapp: '1155' } })
    expect(r.body).toMatchObject({ id: 'pl1', yaExistia: true })
    expect(tablas.proveedor_local).toHaveLength(1)
    expect(tablas.proveedor_local[0].telefono).toBe('1155')
    await mandar({ action: 'proveedor.crear', proveedor: { id: 'pl3', nombre: 'Otro', whatsapp: '' } })
    expect(tablas.proveedor_local[1]).toMatchObject({ id: 'pl3', nombre: 'Otro', telefono: null })
  })
  it('🔴 el costo ⛔ se lee ni viaja a quien ve la sección y ⛔ ve costos', async () => {
    const costo = (r: { body: Fila }) => (r.body.proveedores as { productos: Fila[] }[])[0].productos[0]
    expect(costo(await leer('proveedores'))).toMatchObject({ costo: 500, stock: 3 })
    consultas = []
    perfil = con({ 'compras-flores': true })
    expect(costo(await leer('proveedores'))).not.toHaveProperty('costo')
    expect(consultas.join()).not.toContain('costo_vigente')
  })
  it('las cantidades por variante se guardan limpias, y el costo escrito en el celular ⛔', async () => {
    await mandar({ action: 'compra.guardar', compra: compra({ productos: [{ id: 'a', nombre: 'TOP', foto: null, costo: 900, cantidades: { NEGRO: '4', BLANCO: 0, GRIS: -2, X: 'no' } }, { id: 'n1', nombre: 'NUEVO', foto: null, nuevo: true, cantidades: {} }] }) })
    expect(tablas.compra_flores[0].productos).toEqual([{ id: 'a', nombre: 'TOP', foto: null, cantidades: { NEGRO: 4 } }, { id: 'n1', nombre: 'NUEVO', foto: null, nuevo: true }])
  })
  it('lo que contestó el proveedor sólo suma filas, y reintentar ⛔ duplica', async () => {
    const r = { id: 'cr1', proveedor: 'PLAC', producto_id: 'a', producto: 'TOP', variante: null, respuesta: 'sin_stock', fecha: '2026-12-25' }
    expect((await mandar({ action: 'respuesta.guardar', respuesta: r })).code).toBe(200)
    expect((await mandar({ action: 'respuesta.guardar', respuesta: r })).code).toBe(200)
    await mandar({ action: 'respuesta.guardar', respuesta: { ...r, id: 'cr2', respuesta: 'repone' } })
    expect(tablas.compra_flores_respuesta.map((x) => [x.respuesta, x.marca, x.creado_por])).toEqual([['sin_stock', 'zattia', 'Bruno'], ['repone', 'zattia', 'Bruno']])
    expect((await mandar({ action: 'respuesta.guardar', respuesta: { ...r, id: 'cr3', respuesta: 'otra' } })).code).toBe(400)
  })
  it('🔴 las reglas del proveedor las guarda sólo un admin, limpias, y vuelven por el nombre de hoy', async () => {
    const reglas = { cantidad: 'con', reponeSiempre: false, curva: { 36: 0.5, 38: 0.5 }, minimo: 2, nuevas: [], noSePide: [' foxy ', 'FOXY'], otro: 1 }
    const pedir = (x: Fila = {}) => mandar({ action: 'reglas.guardar', id: 'rg1', proveedor_erp_id: '7', proveedor: 'NOMBRE VIEJO', reglas, ...x })
    expect((await pedir({ reglas: { ...reglas, curva: { 36: 0.5 } } })).code).toBe(400)
    expect((await pedir()).code).toBe(200)
    tablas.compra_flores_reglas[0].creado_en = '2026-12-25'
    expect((await leer('sugerida')).body.reglas).toEqual({ PLAC: { cantidad: 'con', reponeSiempre: false, curva: { 36: 0.5, 38: 0.5 }, minimo: 2, nuevas: [], noSePide: ['FOXY'] } })
    perfil = con({ 'compras-flores': true })
    expect((await pedir({ id: 'rg2' })).code).toBe(403)
    expect(tablas.compra_flores_reglas).toHaveLength(1)
  })
  it('🔴 Compra sugerida: sin permiso de costos ⛔ se lee el costo', async () => {
    expect((await leer('sugerida')).body).toMatchObject({ respuestas: [] })
    expect(consultas.join()).toContain('costo_vigente')
    consultas = []
    perfil = con({ 'compras-flores': true })
    expect((await leer('sugerida')).code).toBe(200)
    expect(consultas.join()).not.toContain('costo_vigente')
  })
  it('sin la sección, 403; en BDI todavía ⛔ está', async () => {
    perfil = con({ recorridas: true })
    expect((await leer('compras')).code).toBe(403)
    perfil = { name: 'Bruno', admin: true, cuenta: null, acceso: {}, funcion: [] }
    expect((await leer('compras', 'bdi')).code).toBe(400)
  })
  it('sin la tabla en la base dice que ⛔ está disponible, ⛔ una lista vacía', async () => {
    error = { code: 'PGRST205', message: "Could not find the table 'public.compra_flores' in the schema cache" }
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const r = await leer('compras')
    expect([r.code, r.body.error]).toEqual([409, 'Todavía no disponible.'])
  })
})
