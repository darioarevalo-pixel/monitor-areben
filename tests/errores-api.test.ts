import { beforeEach, describe, expect, it, vi } from 'vitest'

/** `?recurso=errores`: guarda cualquiera con sesión, lee sólo un admin, y el usuario sale de la sesión. */
const { estado } = vi.hoisted(() => ({ estado: { perfil: null as Record<string, unknown> | null, subido: [] as Record<string, unknown>[], filas: [] as Record<string, unknown>[], error: null as { message: string } | null } }))
vi.mock('../api/_auth.js', () => ({ exigirUsuario: async () => estado.perfil }))
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    from: () => {
      const q: Record<string, unknown> = { upsert: async (f: Record<string, unknown>[]) => { estado.subido = f; return { error: estado.error } }, range: async (a: number, b: number) => ({ data: estado.filas.slice(a, b + 1), error: estado.error }) }
      for (const k of ['select', 'gte', 'order']) q[k] = () => q
      return q
    },
  }),
}))
process.env.SUPABASE_SERVICE_KEY = 'prueba'
const { default: handler } = await import('../api/_errores.js')

async function llamar(req: Record<string, unknown>) {
  const r = { st: 0, d: null as Record<string, unknown> | null, status(s: number) { r.st = s; return r }, json(d: Record<string, unknown>) { r.d = d; return r } }
  await handler({ query: {}, ...req } as never, r as never)
  return r
}
const ERR = { id: '11111111-1111-4111-8111-111111111111', tipo: 'cartel', pantalla: 'Caja', marca: 'zattia', texto: 'Mail a ana@mail.com', usuario: 'otro' }

beforeEach(() => Object.assign(estado, { perfil: { name: 'Sofi', admin: false }, subido: [], filas: [], error: null }))

describe('recurso=errores', () => {
  it('guarda con el usuario de la sesión y el texto limpio; el repetido entra una vez', async () => {
    const r = await llamar({ method: 'POST', body: { action: 'guardar', errores: [ERR, ERR, { tipo: 'x' }] } })
    expect(r.st).toBe(200)
    expect(estado.subido).toHaveLength(1)
    expect(estado.subido[0]).toMatchObject({ usuario: 'Sofi', texto: 'Mail a [mail]' })
  })
  it('🔴 sin nada válido ⇒ 400; sin la tabla ⇒ 409 con el archivo a correr', async () => {
    expect((await llamar({ method: 'POST', body: { action: 'guardar', errores: [] } })).st).toBe(400)
    estado.error = { message: 'relation "errores_monitor" does not exist' }
    const r = await llamar({ method: 'POST', body: { action: 'guardar', errores: [ERR] } })
    expect([r.st, r.d!.error]).toEqual([409, expect.stringContaining('migrate-errores-monitor.sql')])
  })
  it('🔴 leer es de admin, y lee más de una página', async () => {
    expect((await llamar({ method: 'GET' })).st).toBe(403)
    estado.perfil = { name: 'Bruno', admin: true }
    estado.filas = Array.from({ length: 1500 }, () => ({ huella: 'a', ocurrio_en: '2026-12-16T10:00:00Z', usuario: 'Sofi', marca: 'zattia', pantalla: 'Caja', tipo: 'cartel', texto: 'x', normal: false }))
    const r = await llamar({ method: 'GET', query: { dias: '7' } })
    expect(r.d).toMatchObject({ ok: true, total: 1500, cortado: false, grupos: [{ veces: 1500 }] })
  })
})
