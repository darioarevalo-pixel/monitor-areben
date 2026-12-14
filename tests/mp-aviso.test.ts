import { createHmac } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { firmaValida, manifiestoDe, sumarAvisados, aparecidosEnBusqueda } from '../lib/pagos-recibidos/aviso.core.js'

/**
 * Los avisos de Mercado Pago (ítem 954): la firma, el receptor de punta a punta (base y MP de mentira) y que
 * `pagosDelDia` sume lo avisado sin pisar la búsqueda.
 */

const SECRETO = 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4'
const firmar = (dataId: string, requestId: string, ts = '1765650000', secreto = SECRETO) =>
  `ts=${ts},v1=${createHmac('sha256', secreto).update(manifiestoDe({ dataId, requestId, ts })).digest('hex')}`

describe('la firma de MP', () => {
  it('arma el manifiesto como MP: id;request-id;ts; y el id alfanumérico en minúsculas', () => {
    expect(manifiestoDe({ dataId: '123', requestId: 'r-1', ts: '9' })).toBe('id:123;request-id:r-1;ts:9;')
    expect(manifiestoDe({ dataId: 'ABC', requestId: '', ts: '9' })).toBe('id:abc;ts:9;')
  })
  it('acepta la firma con la clave de la cuenta y rechaza otra clave, otro pago o sin firma', () => {
    const cab = firmar('555', 'req-1')
    expect(firmaValida({ secreto: SECRETO, cabecera: cab, requestId: 'req-1', dataId: '555' })).toBe(true)
    expect(firmaValida({ secreto: 'otra-clave-cualquiera-0000000000', cabecera: cab, requestId: 'req-1', dataId: '555' })).toBe(false)
    expect(firmaValida({ secreto: SECRETO, cabecera: cab, requestId: 'req-1', dataId: '556' })).toBe(false)
    expect(firmaValida({ secreto: SECRETO, cabecera: '', requestId: 'req-1', dataId: '555' })).toBe(false)
    expect(firmaValida({ secreto: null, cabecera: cab, requestId: 'req-1', dataId: '555' })).toBe(false)
  })
})

describe('sumar lo avisado a la búsqueda', () => {
  const buscado = { id: '1', monto: 100, cuando: '2026-12-13T15:00:00.000Z', origen: 'mp' }
  it('suma el avisado que la búsqueda todavía no trae, y la búsqueda manda en el repetido', () => {
    const avisos = [
      { pago_id: '1', monto: 999, cuando: '2026-12-13T15:00:00Z', origen: 'mp', estado: 'aprobado' },
      { pago_id: '2', monto: 45000, cuando: '2026-12-13T16:00:00Z', origen: 'banco', estado: 'aprobado' },
    ]
    const r = sumarAvisados({ pagos: [buscado], devueltos: [], avisos })
    expect(r.map((p) => p.id)).toEqual(['2', '1'])
    expect(r[1].monto).toBe(100)
    expect(r[0]).toMatchObject({ monto: 45000, porAviso: true })
  })
  it('un devuelto ⛔ suma, ni avisado ni si la búsqueda lo trae devuelto', () => {
    const avisos = [
      { pago_id: '3', monto: 1, cuando: '2026-12-13T16:00:00Z', estado: 'devuelto' },
      { pago_id: '4', monto: 1, cuando: '2026-12-13T16:00:00Z', estado: 'aprobado' },
    ]
    const r = sumarAvisados({ pagos: [], devueltos: [{ id: '4', monto: 1, cuando: 'x', origen: 'mp' }], avisos })
    expect(r).toEqual([])
  })
  it('marca para medir sólo los avisados que la búsqueda ya muestra por primera vez', () => {
    const avisos = [
      { pago_id: '1', estado: 'aprobado', en_busqueda_en: null },
      { pago_id: '2', estado: 'aprobado', en_busqueda_en: null },
      { pago_id: '5', estado: 'aprobado', en_busqueda_en: '2026-12-13T15:03:00Z' },
    ]
    expect(aparecidosEnBusqueda({ pagos: [buscado, { ...buscado, id: '5' }], devueltos: [], avisos })).toEqual(['1'])
  })
})

// ── El receptor, de punta a punta ──

type Fila = Record<string, unknown>
const bases: Record<string, Record<string, Fila[]>> = { zattia: {}, bdi: {} }

function cliente(store: string) {
  const tablas = bases[store]
  return {
    from(nombre: string) {
      let filtro = (_f: Fila) => true
      const q = {
        select: () => q,
        eq(k: string, v: unknown) {
          const prev = filtro
          filtro = (f) => prev(f) && f[k] === v
          return q
        },
        maybeSingle: async () => ({ data: (tablas[nombre] || []).find(filtro) || null, error: null }),
        insert: async (f: Fila) => {
          ;(tablas[nombre] ||= []).push(f)
          return { error: null }
        },
        update: (cambios: Fila) => ({
          eq: async (k: string, v: unknown) => {
            for (const x of tablas[nombre] || []) if (x[k] === v) Object.assign(x, cambios)
            return { error: null }
          },
        }),
      }
      return q
    },
  }
}

vi.mock('@supabase/supabase-js', () => ({ createClient: (url: string) => cliente(url) }))
vi.mock('../api/_recepciones-base.js', () => ({ cfgDeMarca: (store: string) => ({ url: store, key: 'k' }) }))

const DARIO = 136578181
const pagoMp = (id: number, extra: Fila = {}) => ({
  id,
  status: 'approved',
  collector_id: DARIO,
  transaction_amount: 45000,
  operation_type: 'money_transfer',
  payment_method_id: 'account_money',
  date_created: '2026-12-13T12:00:00.000-04:00',
  date_approved: '2026-12-13T12:00:01.000-04:00',
  payer: { email: 'clienta@x.com' },
  ...extra,
})
let enMp: Record<string, Fila> = {}
const leidos: string[] = []
vi.stubGlobal('fetch', async (url: string, opts: { headers: { Authorization: string } }) => {
  leidos.push(`${opts.headers.Authorization} ${url}`)
  const id = url.split('/').pop() as string
  if (!enMp[id]) return { ok: false, status: 404, json: async () => ({}) }
  return { ok: true, status: 200, json: async () => enMp[id] }
})

async function avisar({ id, cuenta = DARIO, firma, body }: { id: string; cuenta?: number; firma?: string; body?: Fila }) {
  const { default: handler } = await import('../api/_mp-aviso.js')
  let status = 0
  let json: Fila = {}
  const res = {
    status(s: number) {
      status = s
      return res
    },
    json(j: Fila) {
      json = j
      return res
    },
  }
  await handler(
    {
      method: 'POST',
      query: { recurso: 'mp-aviso', cuenta: String(cuenta), 'data.id': id, type: 'payment' },
      headers: { 'x-signature': firma ?? firmar(id, 'req-1'), 'x-request-id': 'req-1' },
      body: body ?? { type: 'payment', user_id: cuenta, data: { id } },
    },
    res,
  )
  return { status, json }
}

beforeEach(() => {
  bases.zattia = { mp_cuentas: [{ cuenta_id: DARIO, store: 'zattia', token: 'APP_USR-dario', secreto_aviso: SECRETO }] }
  bases.bdi = {}
  enMp = {}
  leidos.length = 0
})

describe('api/_mp-aviso.js', () => {
  it('con la firma buena lee el pago de MP con la llave de la cuenta y lo guarda, sin datos de la clienta', async () => {
    enMp['777'] = pagoMp(777)
    const r = await avisar({ id: '777' })
    expect(r.status).toBe(200)
    expect(leidos).toEqual(['Bearer APP_USR-dario https://api.mercadopago.com/v1/payments/777'])
    const fila = bases.zattia.mp_aviso[0]
    expect(fila).toMatchObject({ pago_id: '777', cuenta_id: DARIO, store: 'zattia', monto: 45000, estado: 'aprobado', origen: 'mp' })
    expect(JSON.stringify(fila)).not.toContain('clienta@x.com')
  })

  it('firma mala (13-dic: así llegaron los avisos reales): ⛔ frena, el pago se relee de MP y se guarda lo de MP', async () => {
    enMp['777'] = pagoMp(777)
    const r = await avisar({ id: '777', firma: firmar('777', 'req-1', '1', 'clave-de-otro-00000000000000000'), body: { type: 'payment', user_id: DARIO, data: { id: '777' }, transaction_amount: 1 } })
    expect(r.status).toBe(200)
    expect(leidos).toHaveLength(1)
    expect(bases.zattia.mp_aviso[0]).toMatchObject({ pago_id: '777', monto: 45000 })
  })

  it('sin clave cargada en la cuenta: igual se lee el pago de MP', async () => {
    bases.zattia.mp_cuentas[0].secreto_aviso = null
    enMp['777'] = pagoMp(777)
    expect((await avisar({ id: '777' })).status).toBe(200)
    expect(bases.zattia.mp_aviso).toHaveLength(1)
  })

  it('una cuenta que el monitor no tiene, o un aviso que no es de pago: 200 y nada', async () => {
    expect((await avisar({ id: '777', cuenta: 999 })).json).toMatchObject({ ignorado: 'cuenta no cargada' })
    const { default: handler } = await import('../api/_mp-aviso.js')
    let status = 0
    const res = { status: (s: number) => ((status = s), res), json: () => res }
    await handler({ method: 'POST', query: { cuenta: String(DARIO), 'data.id': '1', type: 'merchant_order' }, headers: {}, body: {} }, res)
    expect(status).toBe(200)
    expect(leidos).toEqual([])
  })

  it('⛔ confía en el aviso: el monto sale de MP, y lo que SALE de la cuenta o está pendiente ⛔ se guarda', async () => {
    enMp['1'] = pagoMp(1, { collector_id: 42 })
    enMp['2'] = pagoMp(2, { status: 'pending' })
    enMp['3'] = pagoMp(3, { operation_type: 'regular_payment' })
    for (const id of ['1', '2', '3']) expect((await avisar({ id, body: { type: 'payment', user_id: DARIO, data: { id }, transaction_amount: 1 } })).status).toBe(200)
    expect(bases.zattia.mp_aviso).toBeUndefined()
  })

  it('el aviso repetido ⛔ pisa la hora del primero; un devuelto deja de sumar', async () => {
    enMp['777'] = pagoMp(777)
    await avisar({ id: '777' })
    const primero = bases.zattia.mp_aviso[0].recibido_en
    await new Promise((r) => setTimeout(r, 5))
    enMp['777'] = pagoMp(777, { status: 'refunded' })
    await avisar({ id: '777' })
    expect(bases.zattia.mp_aviso).toHaveLength(1)
    expect(bases.zattia.mp_aviso[0]).toMatchObject({ estado: 'devuelto', recibido_en: primero })
  })

  it('el user_id del aviso de otra cuenta que la de la dirección: ⛔ se lee', async () => {
    enMp['777'] = pagoMp(777)
    expect((await avisar({ id: '777', body: { type: 'payment', user_id: 1, data: { id: '777' } } })).json).toMatchObject({ ignorado: 'otra cuenta' })
    expect(leidos).toEqual([])
  })

  it('IPN (sin firma, topic=payment&id=): lee el pago de MP y lo guarda, aunque la cuenta ⛔ tenga clave', async () => {
    bases.zattia.mp_cuentas[0].secreto_aviso = null
    enMp['888'] = pagoMp(888)
    const { default: handler } = await import('../api/_mp-aviso.js')
    let status = 0
    const res = { status: (s: number) => ((status = s), res), json: () => res }
    await handler({ method: 'POST', query: { recurso: 'mp-aviso', cuenta: String(DARIO), topic: 'payment', id: '888' }, headers: {}, body: {} }, res)
    expect(status).toBe(200)
    expect(bases.zattia.mp_aviso[0]).toMatchObject({ pago_id: '888', monto: 45000, estado: 'aprobado' })
  })

  it('IPN con otro topic ⛔ se lee; con x-signature igual cuenta como IPN', async () => {
    enMp['888'] = pagoMp(888)
    const { default: handler } = await import('../api/_mp-aviso.js')
    let status = 0
    const res = { status: (s: number) => ((status = s), res), json: () => res }
    await handler({ method: 'POST', query: { cuenta: String(DARIO), topic: 'merchant_order', id: '888' }, headers: {}, body: {} }, res)
    expect(status).toBe(200)
    expect(leidos).toEqual([])
    expect(bases.zattia.mp_aviso).toBeUndefined()
  })

  it('IPN de un pago que SALE de la cuenta o que ⛔ es transferencia: ⛔ se guarda (el id falso ⛔ sirve de nada)', async () => {
    enMp['9'] = pagoMp(9, { collector_id: 42 })
    const { default: handler } = await import('../api/_mp-aviso.js')
    let status = 0
    const res = { status: (s: number) => ((status = s), res), json: () => res }
    await handler({ method: 'POST', query: { cuenta: String(DARIO), topic: 'payment', id: '9' }, headers: {}, body: {} }, res)
    expect(status).toBe(200)
    expect(bases.zattia.mp_aviso).toBeUndefined()
  })
})
