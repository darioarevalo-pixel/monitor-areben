import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * El handler de Pagos recibidos, de punta a punta con una base y un Mercado Pago de mentira:
 * cargar una cuenta, cambiarla, leer un día, y que la empleada ⛔ pueda cambiar nada ni ver el total.
 */

type Fila = Record<string, unknown>
const tablas: Record<string, Fila[]> = {}

function consulta(nombre: string) {
  let filas = () => tablas[nombre] || []
  let cols: string[] | null = null
  const q = {
    select(c: string) {
      cols = c.split(',').map((x) => x.trim())
      return q
    },
    eq(k: string, v: unknown) {
      const prev = filas
      filas = () => prev().filter((f) => f[k] === v)
      return q
    },
    in(k: string, vs: unknown[]) {
      const prev = filas
      filas = () => prev().filter((f) => vs.includes(f[k]))
      return q
    },
    gte(k: string, v: string) {
      const prev = filas
      filas = () => prev().filter((f) => Date.parse(String(f[k])) >= Date.parse(v))
      return q
    },
    lte(k: string, v: string) {
      const prev = filas
      filas = () => prev().filter((f) => Date.parse(String(f[k])) <= Date.parse(v))
      return q
    },
    limit() {
      return q
    },
    order(k: string) {
      const prev = filas
      filas = () => [...prev()].sort((a, b) => String(a[k]).localeCompare(String(b[k])))
      return q
    },
    recortar: (f: Fila) => (cols ? Object.fromEntries(cols.map((c) => [c, f[c]])) : f),
    then(ok: (v: unknown) => void) {
      ok({ data: filas().map(q.recortar), error: null })
    },
    maybeSingle: async () => ({ data: filas()[0] ? q.recortar(filas()[0]) : null, error: null }),
    insert: async (f: Fila) => {
      ;(tablas[nombre] ||= []).push({ desde: new Date(Date.now() + (tablas[nombre]?.length || 0)).toISOString(), ...f })
      return { error: null }
    },
    update: (f: Fila) => ({
      eq: async (k: string, v: unknown) => {
        for (const x of tablas[nombre] || []) if (x[k] === v) Object.assign(x, f)
        return { error: null }
      },
      in: (k: string, vs: unknown[]) => ({
        is: async (k2: string, v2: unknown) => {
          for (const x of tablas[nombre] || []) if (vs.includes(x[k]) && (x[k2] ?? null) === v2) Object.assign(x, f)
          return { error: null }
        },
      }),
    }),
    upsert: async (f: Fila) => {
      const t = (tablas[nombre] ||= [])
      const i = t.findIndex((x) => x.cuenta_id === f.cuenta_id)
      if (i >= 0) t[i] = { ...t[i], ...f }
      else t.push(f)
      return { error: null }
    },
  }
  return q
}

let perfil: Record<string, unknown> = {}
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ from: consulta }) }))
vi.mock('../api/_auth.js', () => ({ exigirUsuario: async () => perfil }))

const CUENTAS: Record<string, { id: number; nickname: string; first_name: string; last_name: string; identification?: { number: string } }> = {
  'APP_USR-aaa-111': { id: 111, nickname: 'ZATTIA', first_name: 'Dario', last_name: 'Arevalo' },
  'APP_USR-bbb-222': { id: 222, nickname: 'OTRA', first_name: 'Bruno', last_name: 'Arevalo' },
  'APP_USR-ccc-333': { id: 333, nickname: 'BDIACCESORIOS', first_name: 'Dario', last_name: 'Arevalo', identification: { number: '20430076974' } },
}
const pago = (id: number, cuenta: number, monto: number) => ({
  id,
  status: 'approved',
  collector_id: cuenta,
  transaction_amount: monto,
  operation_type: 'money_transfer',
  payment_method_id: 'account_money',
  date_created: '2026-10-02T15:00:00.000-04:00',
  date_approved: '2026-10-02T15:00:00.000-04:00',
  payer: { email: 'x@y.com' },
})

vi.stubGlobal('fetch', async (url: string, opts: { headers: { Authorization: string } }) => {
  const token = opts.headers.Authorization.replace('Bearer ', '')
  const yo = CUENTAS[token]
  if (!yo) return { ok: false, status: 401, json: async () => ({}) }
  if (url.includes('/users/me')) return { ok: true, status: 200, json: async () => yo }
  return { ok: true, status: 200, json: async () => ({ results: [pago(yo.id * 10, yo.id, yo.id)] }) }
})

process.env.ZATTIA_SUPABASE_URL = 'http://x'
process.env.ZATTIA_SUPABASE_SERVICE_KEY = 'k'

const ADMIN = { name: 'Dario Arevalo', admin: true }
const LOCAL = { name: 'Local', funcion: ['local'], cuenta: 'zattia', acceso: {} }

async function llamar(method: 'GET' | 'POST', query: Fila, body?: Fila) {
  const { default: handler } = await import('../api/_pagos-recibidos.js')
  let status = 0
  let json: Record<string, unknown> = {}
  const res = {
    status(s: number) {
      status = s
      return res
    },
    json(j: Record<string, unknown>) {
      json = j
      return res
    },
    setHeader() {},
  }
  await handler({ method, query: { store: 'zattia', ...query }, body: body && { store: 'zattia', ...body } }, res)
  return { status, json }
}

beforeEach(() => {
  for (const k of Object.keys(tablas)) delete tablas[k]
})

describe('api/_pagos-recibidos.js con cuentas', () => {
  it('sin cuenta cargada: «no conectada», sin error', async () => {
    perfil = ADMIN
    const r = await llamar('GET', {})
    expect(r.status).toBe(200)
    expect(r.json.conectada).toBe(false)
  })

  it('verificar dice de quién es la llave y ⛔ guarda nada', async () => {
    perfil = ADMIN
    const r = await llamar('POST', {}, { action: 'verificar', token: 'APP_USR-aaa-111' })
    expect(r.json.nombre).toBe('ZATTIA (Dario Arevalo)')
    expect(tablas.mp_cuentas).toBeUndefined()
  })

  it('una llave que MP no reconoce no se guarda', async () => {
    perfil = ADMIN
    const r = await llamar('POST', {}, { action: 'cargar', token: 'APP_USR-zzz-999' })
    expect(r.status).toBe(400)
    expect(tablas.mp_cuentas).toBeUndefined()
  })

  it('cargar, leer, cambiar y volver: la llave ⛔ viaja nunca', async () => {
    perfil = ADMIN
    let r = await llamar('POST', {}, { action: 'cargar', token: 'APP_USR-aaa-111' })
    expect(r.status).toBe(200)
    expect(JSON.stringify(r.json)).not.toContain('APP_USR')

    r = await llamar('GET', {})
    expect(r.json.conectada).toBe(true)
    expect(r.json.total).toBe(111)
    expect(JSON.stringify(r.json)).not.toContain('APP_USR')
    expect(JSON.stringify(r.json)).not.toContain('x@y.com')

    await llamar('POST', {}, { action: 'cargar', token: 'APP_USR-bbb-222' })
    r = await llamar('GET', {})
    // El cambio fue hoy: hoy se busca en las dos.
    expect(r.json.total).toBe(333)
    expect((r.json.cuentas as { enUso: boolean; cuenta_id: number }[]).find((c) => c.enUso)?.cuenta_id).toBe(222)

    r = await llamar('POST', {}, { action: 'usar', cuenta_id: 111 })
    expect((r.json.cuentas as { enUso: boolean; cuenta_id: number }[]).find((c) => c.enUso)?.cuenta_id).toBe(111)
    expect(tablas.mp_cuenta_uso).toHaveLength(3)
  })

  it('🔴 cargar con usar: false guarda la cuenta y ⛔ cambia la que está en uso', async () => {
    perfil = ADMIN
    await llamar('POST', {}, { action: 'cargar', token: 'APP_USR-aaa-111' })
    let r = await llamar('POST', {}, { action: 'cargar', token: 'APP_USR-bbb-222', usar: false })
    expect(r.status).toBe(200)
    expect(JSON.stringify(r.json)).not.toContain('APP_USR')
    const cuentas = r.json.cuentas as { enUso: boolean; cuenta_id: number; ultimaVez: string | null }[]
    expect(cuentas.find((c) => c.enUso)?.cuenta_id).toBe(111)
    expect(cuentas.find((c) => c.cuenta_id === 222)?.ultimaVez).toBeNull()
    expect(tablas.mp_cuentas).toHaveLength(2)
    expect(tablas.mp_cuenta_uso).toHaveLength(1)

    // Hoy se busca sólo en la que está en uso: lo de la guardada ⛔ suma.
    r = await llamar('GET', {})
    expect(r.json.total).toBe(111)
  })

  it('una cuenta cargada con el nombre viejo se pone al día cuando la mira un admin, ⛔ cuando la mira la empleada', async () => {
    tablas.mp_cuentas = [{ cuenta_id: 333, store: 'zattia', nombre: 'BDIACCESORIOS (Dario Arevalo)', token: 'APP_USR-ccc-333' }]
    tablas.mp_cuenta_uso = [{ store: 'zattia', cuenta_id: 333, desde: '2026-10-02T00:00:00.000Z' }]
    perfil = LOCAL
    await llamar('GET', {})
    expect(tablas.mp_cuentas[0].nombre).toBe('BDIACCESORIOS (Dario Arevalo)')
    perfil = ADMIN
    const r = await llamar('GET', {})
    expect(tablas.mp_cuentas[0].nombre).toBe('Dario Arevalo (personal) · CUIT 20-43007697-4')
    expect((r.json.cuentas as { nombre: string }[])[0].nombre).toBe('Dario Arevalo (personal) · CUIT 20-43007697-4')
    expect(JSON.stringify(r.json)).not.toContain('APP_USR')
  })

  it('🔴 la empleada ve los pagos, ⛔ el total ni las cuentas, y ⛔ puede cambiar nada', async () => {
    perfil = ADMIN
    await llamar('POST', {}, { action: 'cargar', token: 'APP_USR-aaa-111' })

    perfil = LOCAL
    let r = await llamar('GET', {})
    expect(r.status).toBe(200)
    expect((r.json.pagos as unknown[]).length).toBe(1)
    expect(r.json.total).toBeUndefined()
    expect(r.json.cuentas).toBeUndefined()

    r = await llamar('GET', { dia: '2026-09-01' })
    expect(r.status).toBe(403)

    r = await llamar('POST', {}, { action: 'cargar', token: 'APP_USR-bbb-222' })
    expect(r.status).toBe(403)
    expect(tablas.mp_cuentas).toHaveLength(1)
  })

  it('954: el pago AVISADO por MP aparece aunque la búsqueda todavía no lo traiga; la empleada lo ve, la clave ⛔ viaja', async () => {
    perfil = ADMIN
    await llamar('POST', {}, { action: 'cargar', token: 'APP_USR-aaa-111' })
    const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date())
    tablas.mp_aviso = [
      { pago_id: '9001', cuenta_id: 111, monto: 45000, cuando: `${hoy}T12:00:00.000-03:00`, origen: 'banco', estado: 'aprobado', en_busqueda_en: null },
      // El que la búsqueda ya trae (1110) queda medido: desde cuándo lo muestra.
      { pago_id: '1110', cuenta_id: 111, monto: 111, cuando: `${hoy}T11:00:00.000-03:00`, origen: 'mp', estado: 'aprobado', en_busqueda_en: null },
      // De otra cuenta (cargada en otro lado): ⛔ suma.
      { pago_id: '9002', cuenta_id: 222, monto: 1, cuando: `${hoy}T12:00:00.000-03:00`, origen: 'mp', estado: 'aprobado', en_busqueda_en: null },
    ]
    let r = await llamar('GET', {})
    expect((r.json.pagos as { id: string }[]).map((p) => p.id).sort()).toEqual(['1110', '9001'])
    expect(r.json.total).toBe(45111)
    expect(tablas.mp_aviso.find((a) => a.pago_id === '1110')?.en_busqueda_en).toBeTruthy()
    expect(tablas.mp_aviso.find((a) => a.pago_id === '9001')?.en_busqueda_en).toBeNull()

    r = await llamar('POST', {}, { action: 'clave-aviso', cuenta_id: 111, clave: 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4' })
    expect(r.status).toBe(200)
    expect(tablas.mp_cuentas[0].secreto_aviso).toBe('a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4')
    r = await llamar('GET', {})
    expect(JSON.stringify(r.json)).not.toContain('a1b2c3d4e5f6')
    expect((r.json.avisos as Record<number, { clave: boolean }>)[111].clave).toBe(true)

    perfil = LOCAL
    r = await llamar('GET', {})
    expect((r.json.pagos as { id: string }[]).map((p) => p.id)).toContain('9001')
    expect(r.json.avisos).toBeUndefined()
    expect((await llamar('POST', {}, { action: 'clave-aviso', cuenta_id: 111, clave: 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4' })).status).toBe(403)
  })
})
