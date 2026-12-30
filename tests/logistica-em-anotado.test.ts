// 🏷️ EM anotado antes de mandar a preparar (Darío 30-nov): `lib/crm/em-anotado.core.js` + `api/_logistica-em.js`.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { emValido, queHacer } from '@/lib/crm/em-anotado.core.js'

const blobs = new Map<string, string>()
vi.mock('@vercel/blob', () => ({
  list: async ({ prefix }: { prefix: string }) => ({
    blobs: [...blobs.keys()].filter((k) => k.startsWith(prefix)).map((k) => ({ pathname: k, url: `https://blob/${k}` })),
  }),
  put: async (path: string, cuerpo: string) => { blobs.set(path, cuerpo); return { url: `https://blob/${path}` } },
  del: async (url: string) => { blobs.delete(url.replace('https://blob/', '')) },
}))

describe('queHacer', () => {
  it('pone la forma, después el número, y no pisa otro EM', () => {
    expect(queHacer({ status: { code: 1 }, dispatch_option: null, em: null }, 123)).toEqual({ t: 'forma', desde: null })
    expect(queHacer({ status: { code: 1 }, dispatch_option: { code: 3 }, em: null }, 123)).toEqual({ t: 'forma', desde: 3 })
    expect(queHacer({ status: { code: 1 }, dispatch_option: { code: 1 }, em: null }, 123)).toEqual({ t: 'numero' })
    expect(queHacer({ status: { code: 1 }, dispatch_option: { code: 1 }, em: 123 }, 123)).toEqual({ t: 'listo' })
    expect(queHacer({ status: { code: 1 }, dispatch_option: { code: 1 }, em: 999 }, 123).t).toBe('error')
    expect(queHacer({ status: { code: 5 }, dispatch_option: null, em: null }, 123).t).toBe('error')
  })
  it('valida el número', () => {
    expect(emValido('00123')).toBe(123)
    expect(emValido('12a')).toBe(null)
    expect(emValido(0)).toBe(null)
  })
})

describe('aplicar', () => {
  let llamadas: Array<{ ruta: string; metodo: string; cuerpo: unknown }>
  let pedido: { id: number; status: { code: number }; dispatch_option: { code: number } | null; em: number | null }
  let llego: boolean
  beforeEach(() => {
    blobs.clear()
    vi.stubEnv('LOGISTICA_TOKEN', 'x')
    llamadas = []
    llego = true
    pedido = { id: 77, status: { code: 1 }, dispatch_option: null, em: null }
    vi.stubGlobal('fetch', async (url: string, o: { method?: string; body?: string } = {}) => {
      if (url.startsWith('https://blob/')) {
        const v = blobs.get(url.replace('https://blob/', '').split('?')[0])
        return { ok: !!v, status: v ? 200 : 404, json: async () => JSON.parse(v ?? 'null') }
      }
      const ruta = url.replace('https://logistica.arebensrl.com/api/ext/v1', '')
      const metodo = o.method ?? 'GET'
      const cuerpo = o.body ? JSON.parse(o.body) : null
      llamadas.push({ ruta, metodo, cuerpo })
      const r = (status: number, d: unknown) => ({ ok: status < 400, status, json: async () => d })
      if (ruta.endsWith('/refresh')) return llego ? r(200, { result: 'created', order: { id: 77 } }) : r(404, { detail: 'no' })
      if (metodo === 'PATCH') {
        if (cuerpo.dispatch_option) pedido = { ...pedido, dispatch_option: { code: cuerpo.dispatch_option } }
        if (cuerpo.em) pedido = { ...pedido, em: cuerpo.em }
        return r(200, pedido)
      }
      return r(200, pedido)
    })
  })
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

  it('sin pagar (no llegó): queda anotado; al llegar, forma EM + número', async () => {
    const m = await import('../api/_logistica-em.js')
    await m.anotar(124, '555', 'Darío')
    llego = false
    expect(await m.aplicar(124)).toBe('todavia')
    expect((await m.leerAnotado(124)).estado).toBe('anotado')
    llego = true
    expect(await m.aplicar(124)).toBe('cargado')
    expect(llamadas.filter((l) => l.metodo === 'PATCH').map((l) => l.cuerpo)).toEqual([
      { dispatch_option: 1, expected: { dispatch_option: null } },
      { em: 555, expected: { em: null } },
    ])
    expect((await m.leerAnotado(124)).estado).toBe('cargado')
    // Repetirlo no hace nada.
    expect(await m.aplicar(124)).toBe('nada')
  })

  it('no pisa otro EM: queda el aviso', async () => {
    const m = await import('../api/_logistica-em.js')
    pedido = { ...pedido, dispatch_option: { code: 1 }, em: 999 }
    await m.anotar(124, 555, null)
    expect(await m.aplicar(124)).toBe('error')
    expect(llamadas.some((l) => l.metodo === 'PATCH')).toBe(false)
    expect((await m.leerAnotado(124)).motivo).toMatch(/otro EM/)
  })

  it('sacar la nota la elimina; el cron levanta las anotadas', async () => {
    const m = await import('../api/_logistica-em.js')
    await m.anotar(124, 555, null)
    await m.anotar(125, 556, null)
    await m.anotar(125, null, null)
    expect(await m.leerAnotado(125)).toBe(null)
    expect(await m.barrer({ estados: async () => null })).toMatchObject({ cargado: 1 })
  })

  it('el cron: anulado se borra, sin mandar a preparar no se pregunta, mandado se carga', async () => {
    const m = await import('../api/_logistica-em.js')
    for (const n of [189, 190, 191]) await m.anotar(n, 500 + n, null)
    const estados = async () => ({ 189: { anulado: true, mandado: false }, 190: { anulado: false, mandado: false }, 191: { anulado: false, mandado: true } })
    expect(await m.barrer({ estados })).toMatchObject({ anulados: 1, sinMandar: 1, cargado: 1 })
    expect(await m.leerAnotado(189)).toBe(null)
    expect((await m.leerAnotado(190)).estado).toBe('anotado')
    expect((await m.leerAnotado(191)).estado).toBe('cargado')
    expect(llamadas.filter((l) => l.ruta.endsWith('/refresh')).map((l) => l.ruta)).toEqual(['/orders/wholesale/191/refresh'])
  })

  it('el cron: si el ERP no contesta, no borra nada y prueba como siempre', async () => {
    const m = await import('../api/_logistica-em.js')
    llego = false
    await m.anotar(189, 555, null)
    expect(await m.barrer({ estados: async () => null })).toMatchObject({ anulados: 0, todavia: 1 })
    expect((await m.leerAnotado(189)).estado).toBe('anotado')
  })
})
