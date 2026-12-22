import { describe, expect, it } from 'vitest'
import handler, { SQL_BIKINIS, SQL_EXCLUSIVO } from '../api/_tienda-zattia.js'

type Res = { code: number; body: Record<string, unknown>; headers: Record<string, string> }

let pedidoConMarcados: unknown = null
async function llamar(origin: string, method = 'GET', conMotor?: (m: string, q: string, fn: (pg: unknown) => Promise<unknown>) => Promise<unknown>, marcados: () => Promise<string[]> = async () => ['7', '8']): Promise<Res> {
  const out: Res = { code: 0, body: {}, headers: {} }
  const res = {
    setHeader: (k: string, v: string) => { out.headers[k] = v },
    status: (c: number) => { out.code = c; return res },
    json: (b: Record<string, unknown>) => { out.body = b; return res },
  }
  const motor = conMotor ?? (async (_m: string, _q: string, fn: (pg: unknown) => Promise<unknown>) =>
    fn({ query: async (sql: string, p?: unknown[]) => { if (sql === SQL_EXCLUSIVO) pedidoConMarcados = p?.[0]; return ({ rows: sql === SQL_EXCLUSIVO ? [{ id: 111 }] : [{ id: '9', u: '5' }, { id: '8', u: '1' }] }) } }))
  await handler({ method, headers: { origin }, query: {} }, res, { conMotor: motor as never, leerMarcados: marcados })
  return out
}

describe('tienda-zattia (lo que la tienda online le pide al ERP)', () => {
  it('devuelve SÓLO ids de TN, en texto y en el orden de la base', async () => {
    const r = await llamar('https://zattia.com.ar')
    expect(r.code).toBe(200)
    expect(r.body.exclusivoOnline).toEqual(['111'])
    expect(r.body.masVendidosBikinis).toEqual(['9', '8'])
    expect(Object.keys(r.body).sort()).toEqual(['exclusivoOnline', 'hecho', 'masVendidosBikinis'])
  })

  it('el cartel pide la marca de Reposición: la consulta recibe los marcados', async () => {
    await llamar('https://zattia.com.ar')
    expect(pedidoConMarcados).toEqual(['7', '8'])
    expect(SQL_EXCLUSIVO).toMatch(/any\(\$1::text\[\]\)/)
  })

  it('si Reposición no contesta: 503, ⛔ cartel apagado en todos', async () => {
    const r = await llamar('https://zattia.com.ar', 'GET', undefined, async () => { throw new Error('caída') })
    expect(r.code).toBe(503)
  })

  it('CORS sólo para la tienda de Zattia, y con caché de CDN', async () => {
    expect((await llamar('https://zattia.com.ar')).headers['Access-Control-Allow-Origin']).toBe('https://zattia.com.ar')
    expect((await llamar('https://otra.com')).headers['Access-Control-Allow-Origin']).toBeUndefined()
    expect((await llamar('https://zattia.com.ar')).headers['Cache-Control']).toMatch(/s-maxage=300/)
  })

  it('sólo GET', async () => {
    expect((await llamar('https://zattia.com.ar', 'POST')).code).toBe(405)
  })

  it('si la base falla: 503 sin caché, ⛔ una lista vacía (que apagaría el cartel en todos)', async () => {
    const r = await llamar('https://zattia.com.ar', 'GET', async () => { throw new Error('caída') })
    expect(r.code).toBe(503)
    expect(r.headers['Cache-Control']).toBeUndefined()
  })

  it('las reglas de Bruno están en la consulta: depósito sin local · 28 días · sin sale', () => {
    expect(SQL_EXCLUSIVO).toMatch(/deposito = 'deposito'/)
    expect(SQL_EXCLUSIVO).toMatch(/sum\(greatest\(coalesce\(s\.loc, 0\), 0\)\) = 0/)
    expect(SQL_BIKINIS).toMatch(/interval '28 days'/)
    expect(SQL_BIKINIS).toMatch(/not v\.prueba/)
    // 21-dic: sin esto, productos se recorría entera por cada venta (1,5 s por llamada; con esto, 87 ms).
    expect(SQL_BIKINIS).toMatch(/l as materialized \(/)
    expect(SQL_BIKINIS).toMatch(/join productos pr on pr\.id = l\.pid::bigint/)
    expect(SQL_BIKINIS).toMatch(/\(1 - \$1::numeric\) \* pr\.retailer_price/)
  })
})
