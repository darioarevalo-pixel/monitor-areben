import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

/**
 * `api/_alertas.js` (Bruno 30-nov): la bandeja la ve SÓLO un admin; la etiqueta «No encontrado» la lee quien ve Reposición.
 * Las alertas salen de leer los armados transferidos (idempotente).
 */
type Fila = Record<string, unknown>
const db = vi.hoisted(() => ({ alertas: [] as Record<string, unknown>[], armados: [] as Record<string, unknown>[], agenda: [] as Record<string, unknown>[] }))

function consulta(tabla: string) {
  const filtros: ((f: Fila) => boolean)[] = []
  let cambios: Fila | null = null
  const tablaDe = () => (tabla === 'alertas' ? db.alertas : tabla === 'agenda_items' ? db.agenda : db.armados)
  const filas = () => tablaDe().filter((f) => filtros.every((p) => p(f)))
  const q: Record<string, unknown> = {}
  q.select = (_c?: string, o?: { head?: boolean }) => { if (o?.head) (q as { head?: boolean }).head = true; return q }
  q.order = () => q
  q.limit = () => q
  q.eq = (c: string, v: unknown) => (filtros.push((f) => f[c] === v), q)
  q.neq = (c: string, v: unknown) => (filtros.push((f) => f[c] !== v), q)
  q.gte = (c: string, v: string) => (filtros.push((f) => String(f[c]) >= v), q)
  q.in = (c: string, vs: unknown[]) => (filtros.push((f) => vs.includes(f[c])), q)
  q.not = (c: string) => (filtros.push((f) => !!(f.datos as Fila | undefined)?.[c.replace('datos->', '')]), q)
  q.insert = async (rows: Fila[]) => (db.agenda.push(...rows), { error: null })
  q.maybeSingle = async () => ({ data: filas()[0] ?? null, error: null })
  q.update = (c: Fila) => ((cambios = c), q)
  q.upsert = async (rows: Fila[]) => {
    for (const r of rows) {
      const i = db.alertas.findIndex((a) => a.clave === r.clave)
      if (i >= 0) db.alertas[i] = { ...db.alertas[i], ...r }
      else db.alertas.push({ id: `00000000-0000-0000-0000-${String(db.alertas.length + 1).padStart(12, '0')}`, ...r })
    }
    return { error: null }
  }
  q.then = (ok: (v: unknown) => unknown) => {
    if (cambios) {
      const t = filas()
      for (const f of t) Object.assign(f, cambios)
      return ok({ data: t, error: null })
    }
    if ((q as { head?: boolean }).head) return ok({ count: filas().length, error: null })
    return ok({ data: filas(), error: null })
  }
  return q
}
const motor = vi.hoisted(() => ({ ajustes: [] as Record<string, unknown>[] }))
const ml = vi.hoisted(() => ({ ventas: [] as Record<string, unknown>[] }))
vi.mock('../motor/ml/sin-entrar.mjs', () => ({ ventasMLSinEntrar: async () => ml.ventas }))
vi.mock('../api/_motor-pg.js', () => ({ conMotor: async (_m: string, _q: string, fn: (pg: unknown) => unknown) => fn({ query: async () => ({ rows: motor.ajustes }) }) }))
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ from: (t: string) => consulta(t) }) }))

const LORENA = { name: 'lorena', admin: false, cuenta: null, acceso: { zattia: { reposicion: true } }, funcion: [] }
const BRUNO = { name: 'Bruno Arevalo', admin: true, cuenta: null, acceso: {}, funcion: [] }
let perfil: Record<string, unknown> = BRUNO
const sobre = (d: unknown) => Buffer.from(JSON.stringify(d), 'utf8').toString('base64')

beforeEach(() => {
  db.alertas.length = 0
  db.armados.length = 0
  db.agenda.length = 0
  motor.ajustes.length = 0
  ml.ventas.length = 0
  perfil = BRUNO
  process.env.ZATTIA_SUPABASE_URL = 'https://z.supabase.co'
  process.env.ZATTIA_SUPABASE_SERVICE_KEY = 'k'
  process.env.SUPABASE_URL = 'https://b.supabase.co'
  process.env.SUPABASE_SERVICE_KEY = 'k'
  vi.resetModules()
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ ok: true, perfil }) })))
})
afterEach(() => vi.unstubAllGlobals())

async function correr(method: 'GET' | 'POST', query: Record<string, unknown>, body: Record<string, unknown> = {}) {
  const { default: handler } = await import('../api/_alertas.js')
  const res = { code: 0, body: null as Record<string, unknown> | null, setHeader() {}, status(c: number) { res.code = c; return res }, json(b: unknown) { res.body = b as Record<string, unknown>; return res }, end() { return res } }
  await (handler as (q: unknown, s: unknown) => Promise<void>)({ method, headers: { 'x-monitor-auth': sobre({ user: 'x', pass: 'p' }) }, query, body }, res)
  return res
}

const armado = (id: string, extra: Record<string, unknown> = {}) => ({
  id, store: 'zattia', linea: 'zattia', sentido: 'llevar', estado: 'transferido', fecha: '2026-12-02', persona: 'Lorena Reyes', cerrado_en: '2026-12-02T13:00:00.000Z',
  pedido: [{ vid: '7_1', pid: '7', sid: '1', sku: 'BLU', name: 'BLUSA CIARA', size: 'NEGRO', cant: 1 }], faltantes: { '7_1': 'no-estaba' }, ...extra,
})

describe('api/_alertas.js', () => {
  it('🔴 la bandeja: quien no es admin ⛔ la lee ni la cambia', async () => {
    perfil = LORENA
    expect((await correr('GET', {})).code).toBe(403)
    expect((await correr('GET', { vista: 'contador' })).code).toBe(403)
    expect((await correr('POST', {}, { action: 'resolver', id: '00000000-0000-0000-0000-000000000001' })).code).toBe(403)
  })
  it('🔑 el admin la lee y la alerta sale del armado transferido; leer dos veces ⛔ duplica', async () => {
    db.armados.push(armado('a1'))
    const r = await correr('GET', {})
    expect(r.code).toBe(200)
    expect(r.body!.alertas).toHaveLength(1)
    expect((r.body!.alertas as Fila[])[0]).toMatchObject({ tipo: 'no-encontrado', estado: 'abierta', titulo: 'BLUSA CIARA · NEGRO' })
    await correr('GET', {})
    expect(db.alertas).toHaveLength(1)
    expect((db.alertas[0].datos as { veces: number }).veces).toBe(1)
    expect((await correr('GET', { vista: 'contador' })).body!.abiertas).toBe(1)
  })
  it('🔴 lo transferido ANTES de la fecha de arranque ⛔ abre alertas (los viejos los decide Bruno)', async () => {
    db.armados.push(armado('viejo', { fecha: '2026-11-30', cerrado_en: '2026-11-30T13:00:00.000Z' }))
    expect((await correr('GET', {})).body!.alertas).toHaveLength(0)
  })
  it('🔑 la etiqueta: quien ve Reposición lee los productos con la revisión abierta; resuelta, se va', async () => {
    db.armados.push(armado('a1'))
    perfil = LORENA
    const r = await correr('GET', { vista: 'no-encontrados', store: 'zattia', linea: 'zattia' })
    expect(r.code).toBe(200)
    expect(r.body!.vivos).toEqual({ '7_1': { veces: 1, desde: '2026-12-02' } })
    perfil = BRUNO
    const id = String(db.alertas[0].id)
    const hecha = await correr('POST', {}, { action: 'resolver', id })
    expect(hecha.code).toBe(200)
    expect(db.alertas[0]).toMatchObject({ estado: 'resuelta', como: 'a_mano', resuelta_por: 'Bruno Arevalo' })
    perfil = LORENA
    expect((await correr('GET', { vista: 'no-encontrados', store: 'zattia', linea: 'zattia' })).body!.vivos).toEqual({})
  })
  it('🔑 22-dic: la venta de Mercado Libre que no entró abre la alerta y UNA tarea de Administración; al entrar se cierran las dos', async () => {
    ml.ventas.push({ clave: '2000016', motivo: 'sin_variante', fecha: '2026-12-22T12:00:00Z', total: 19990, productos: [{ sku: 'F-213', titulo: 'Funda', cantidad: 1, falta: true }] })
    await correr('GET', { vista: 'contador' })
    await correr('GET', {})
    expect(db.alertas).toHaveLength(1)
    expect(db.alertas[0]).toMatchObject({ tipo: 'venta-ml-sin-registrar', store: 'bdi', estado: 'abierta' })
    expect(db.agenda).toHaveLength(1)
    expect(db.agenda[0]).toMatchObject({ activo: true, destino: { tipo: 'roles', roles: ['administracion'] } })
    ml.ventas.length = 0
    await correr('GET', { vista: 'contador' })
    expect(db.alertas[0]).toMatchObject({ estado: 'resuelta', como: 'se_corrigio' })
    expect(db.agenda.map((t) => t.activo)).toEqual([false])
  })
  it('🔴 la etiqueta pide el permiso de Reposición de ESA marca', async () => {
    perfil = LORENA
    expect((await correr('GET', { vista: 'no-encontrados', store: 'bdi', linea: 'bdi' })).code).toBe(403)
  })
  it('🔑 se cierra sola con el ajuste de stock: «Se corrigió» y se va la etiqueta', async () => {
    db.armados.push(armado('a1'))
    expect((await correr('GET', { vista: 'contador' })).body!.abiertas).toBe(1)
    motor.ajustes.push({ numero: 40, motivo: 'conteo', resuelto_en: new Date('2026-12-03T10:00:00.000Z'), resuelto_por: 'Bruno Arevalo', product_id: '7', size_id: '1' })
    expect((await correr('GET', { vista: 'contador' })).body!.abiertas).toBe(0)
    expect(db.alertas[0]).toMatchObject({ estado: 'resuelta', como: 'se_corrigio', nota: 'Ajuste de stock N° 40' })
    perfil = LORENA
    expect((await correr('GET', { vista: 'no-encontrados', store: 'zattia', linea: 'zattia' })).body!.vivos).toEqual({})
  })
})

describe('api/_alertas.js · el reloj del mail de las 16 h', () => {
  async function reloj(query: Record<string, unknown>, authorization?: string) {
    const { default: handler } = await import('../api/_alertas.js')
    const res = { code: 0, body: null as Record<string, unknown> | null, setHeader() {}, status(c: number) { res.code = c; return res }, json(b: unknown) { res.body = b as Record<string, unknown>; return res }, end() { return res } }
    await (handler as (q: unknown, s: unknown) => Promise<void>)({ method: 'GET', headers: authorization ? { authorization } : {}, query: { tarea: 'mail', ...query }, body: {} }, res)
    return res
  }
  afterEach(() => { delete process.env.CRON_SECRET })

  it('🔴 sin CRON_SECRET está cerrado, y con otro secreto ⛔ entra', async () => {
    expect((await reloj({})).code).toBe(503)
    process.env.CRON_SECRET = 's3'
    expect((await reloj({}, 'Bearer otro')).code).toBe(401)
  })

  it('simulacro: arma el mail sin mandarlo, también sin novedades', async () => {
    process.env.CRON_SECRET = 's3'
    const r = await reloj({ simulacro: '1' }, 'Bearer s3')
    expect(r.code).toBe(200)
    expect(r.body).toMatchObject({ ok: true, simulacro: true })
    expect(String(r.body?.asunto)).toContain('sin alertas nuevas')
  })
  it('🆕 12-dic: cada No encontrado abre UNA tarea en la Agenda de Administración, y el ajuste la apaga', async () => {
    db.armados.push(armado('a1'))
    await correr('GET', { vista: 'contador' })
    await correr('GET', { vista: 'contador' })
    expect(db.agenda).toHaveLength(1)
    expect(db.agenda[0]).toMatchObject({ titulo: 'Verificar stock: BLUSA CIARA · NEGRO · Zattia', activo: true, destino: { tipo: 'roles', roles: ['administracion'] } })
    motor.ajustes.push({ numero: 9, motivo: 'no estaba', resuelto_en: '2026-12-03T10:00:00.000Z', resuelto_por: 'Lorena', product_id: 7, size_id: 1 })
    await correr('GET', { vista: 'contador' })
    expect(db.agenda[0].activo).toBe(false)
  })
})
