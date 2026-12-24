/**
 * Transferencia ⛔ depende de la base de la OTRA marca si cobran en cuentas distintas (Bruno 21-dic, Tablero 1198).
 * El 21-dic 16:25 la base de BDI se saturó y se cayó Transferencia también en Zattia, que cobra en otra cuenta.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { pagosDeDiferencias, pagosTomados } from '../api/_pagos-diferencias.js'

const URL_BDI = 'https://bdi.test'
const URL_ZATTIA = 'https://zattia.test'

type Tablas = Record<string, unknown[]>
/** Una base de mentira: `tablas` contesta; `cuelga` ⛔ contesta nunca; `tira` vuelve error. `leidas` anota qué se pidió. */
function base(tablas: Tablas, modo: 'ok' | 'cuelga' | 'tira' = 'ok', cuelgaEn: string[] = []) {
  const leidas: string[] = []
  const from = (tabla: string) => {
    leidas.push(tabla)
    const resp = () => {
      if (modo === 'cuelga' && (!cuelgaEn.length || cuelgaEn.includes(tabla))) return new Promise(() => {})
      if (modo === 'tira') return Promise.resolve({ data: null, error: { message: `${tabla} caída` } })
      return Promise.resolve({ data: tablas[tabla] ?? [], error: null })
    }
    const q: Record<string, unknown> = {}
    for (const k of ['select', 'in', 'not', 'gte', 'eq', 'order', 'limit', 'range']) q[k] = () => q
    q.then = (ok: (x: unknown) => unknown, mal: (e: unknown) => unknown) => resp().then(ok, mal)
    return q
  }
  return { from, leidas }
}

const usos = (...ids: number[]) => ids.map((cuenta_id) => ({ cuenta_id }))
const dif = (id: string, marca: string) => [{ mp_pago_id: id, venta_id: 1, marca }]

beforeEach(() => {
  vi.stubEnv('SUPABASE_URL', URL_BDI)
  vi.stubEnv('SUPABASE_SERVICE_KEY', 'k')
  vi.stubEnv('ZATTIA_SUPABASE_URL', URL_ZATTIA)
  vi.stubEnv('ZATTIA_SUPABASE_SERVICE_KEY', 'k')
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks() })

const conBases = (bdi: ReturnType<typeof base>, zattia: ReturnType<typeof base>) => (url: string) => (url === URL_BDI ? bdi : zattia)

describe('pagosDeDiferencias (Caja, cron que ata, cambio del ERP)', () => {
  it('el que tomó un cambio de la Caja (atado o «Varios pagos») y el de una corrección ⛔ se vuelven a ofrecer (Bruno 23-dic)', async () => {
    const zattia = base({ mp_cuenta_uso: usos(1), venta: [{ id: 1, numero: 33395, marca: 'zattia', mp: { pago_id: 'C1' } }, { id: 2, numero: 33396, marca: 'stunned', mp: { pagos: ['C2', 'C3'] } }], venta_pago_mp: dif('K1', 'zattia') })
    const ids = await pagosDeDiferencias({ sb: zattia, store: 'zattia', supabase: conBases(base({ mp_cuenta_uso: usos(2) }), zattia), tope: 50 })
    expect(ids.sort()).toEqual(['C1', 'C2', 'C3', 'K1'])
  })
  it('cuentas distintas y BDI colgada: Zattia sigue, sin esperar a BDI', async () => {
    const zattia = base({ mp_cuenta_uso: usos(430804572), venta_diferencia: dif('Z1', 'zattia') })
    const bdi = base({}, 'cuelga')
    const t = Date.now()
    const ids = await pagosDeDiferencias({ sb: zattia, store: 'zattia', supabase: conBases(bdi, zattia), tope: 50 })
    expect(ids).toEqual(['Z1'])
    expect(Date.now() - t).toBeLessThan(1000)
  })

  it('cuentas distintas y BDI contesta: ⛔ se leen sus diferencias', async () => {
    const zattia = base({ mp_cuenta_uso: usos(430804572), venta_diferencia: dif('Z1', 'zattia') })
    const bdi = base({ mp_cuenta_uso: usos(1911036737), venta_diferencia: dif('B1', 'bdi') })
    const ids = await pagosDeDiferencias({ sb: zattia, store: 'zattia', supabase: conBases(bdi, zattia), tope: 50 })
    expect(ids).toEqual(['Z1'])
    expect(bdi.leidas).toEqual(['mp_cuenta_uso'])
  })

  it('cuenta compartida: se excluye el pago que tomó la otra marca', async () => {
    const zattia = base({ mp_cuenta_uso: usos(136578181, 430804572), venta_diferencia: dif('Z1', 'zattia') })
    const bdi = base({ mp_cuenta_uso: usos(430804572), venta_diferencia: dif('B1', 'bdi') })
    const ids = await pagosDeDiferencias({ sb: zattia, store: 'zattia', supabase: conBases(bdi, zattia), tope: 50 })
    expect(ids.sort()).toEqual(['B1', 'Z1'])
  })

  it('Stunned usa la base de Zattia como propia', async () => {
    const zattia = base({ mp_cuenta_uso: usos(430804572), venta_diferencia: dif('Z1', 'zattia') })
    const bdi = base({}, 'cuelga')
    const ids = await pagosDeDiferencias({ sb: zattia, store: 'stunned', supabase: conBases(bdi, zattia), tope: 50 })
    expect(ids).toEqual(['Z1'])
  })

  it('cuenta compartida pero la otra se cuelga leyendo las diferencias: sigue, con tope', async () => {
    const zattia = base({ mp_cuenta_uso: usos(430804572), venta_diferencia: dif('Z1', 'zattia') })
    const bdi = base({ mp_cuenta_uso: usos(430804572) }, 'cuelga', ['venta_diferencia', 'cambio_envio_pago'])
    const ids = await pagosDeDiferencias({ sb: zattia, store: 'zattia', supabase: conBases(bdi, zattia), tope: 50 })
    expect(ids).toEqual(['Z1'])
  })

  it('la base PROPIA caída sigue tirando', async () => {
    const zattia = base({}, 'tira')
    const bdi = base({ mp_cuenta_uso: usos(1) })
    await expect(pagosDeDiferencias({ sb: zattia, store: 'zattia', supabase: conBases(bdi, zattia), tope: 50 })).rejects.toThrow()
  })
})

describe('pagosTomados (diferencia del cambio del ERP)', () => {
  it('cuentas distintas y la otra caída: devuelve los propios', async () => {
    const zattia = base({ mp_cuenta_uso: usos(430804572), caja_venta: [{ id: 1, mp_pago_id: 'Z9', erp_numero: 33391 }] })
    const bdi = base({}, 'tira')
    const t = await pagosTomados({ desde: '2026-12-01', marca: 'zattia', supabase: conBases(bdi, zattia), tope: 50 })
    expect([...t.keys()]).toEqual(['Z9'])
  })

  it('cuenta compartida: suma lo de la otra con su nombre', async () => {
    const zattia = base({ mp_cuenta_uso: usos(430804572) })
    const bdi = base({ mp_cuenta_uso: usos(430804572), caja_venta: [{ id: 1, mp_pago_id: 'B9', erp_numero: 34998 }] })
    const t = await pagosTomados({ desde: '2026-12-01', marca: 'zattia', supabase: conBases(bdi, zattia), tope: 50 })
    expect(t.get('B9')).toBe('BDI #34998')
  })

  it('cuenta compartida y la otra colgada: TIRA (⛔ ofrecer un pago que puede ser de otra venta)', async () => {
    const zattia = base({ mp_cuenta_uso: usos(430804572) })
    const bdi = base({ mp_cuenta_uso: usos(430804572) }, 'cuelga', ['caja_venta', 'caja_venta_mp', 'venta', 'venta_diferencia', 'cambio_envio_pago'])
    await expect(pagosTomados({ desde: '2026-12-01', marca: 'zattia', supabase: conBases(bdi, zattia), tope: 50 })).rejects.toThrow(/sin respuesta/)
  })
})
