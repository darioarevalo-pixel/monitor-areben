import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { esDelPanel, reporteDeMaketa } from '@/lib/reportes/core.core.js'

let insertadas: Record<string, unknown>[] = []
let falla: string | null = null
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    from: (tabla: string) => ({
      insert: (fila: Record<string, unknown>) => {
        if (!falla) insertadas.push({ tabla, ...fila })
        return { select: () => ({ single: async () => (falla ? { data: null, error: { message: falla } } : { data: { id: 'r1' }, error: null }) }) }
      },
    }),
  }),
}))

const BIEN = { autor: 'Sofía', tipo: 'problema', texto: 'no guarda', gravedad: 'urgente', seccion: 'Tablero', url: 'https://maketa.arebensrl.com/piezas' }
async function llamar(body: unknown, llave: string | undefined = 'la-llave', method = 'POST') {
  const { default: handler } = await import('../api/_reportes-maketa.js')
  const r = { code: 0, body: null as unknown, status(c: number) { this.code = c; return this }, json(b: unknown) { this.body = b; return this } }
  await handler({ method, headers: llave === undefined ? {} : { 'x-maketa-llave': llave }, body } as never, r as never)
  return r
}

beforeEach(() => {
  insertadas = []
  falla = null
  vi.stubEnv('MAKETA_LLAVE', 'la-llave')
  vi.stubEnv('SUPABASE_SERVICE_KEY', 'k')
})
afterEach(() => vi.unstubAllEnvs())

describe('los reportes de Maketa (30-dic-2026)', () => {
  it('crea uno, marcado «Maketa» y con su autor', async () => {
    expect((await llamar(BIEN)).code).toBe(200)
    expect(insertadas).toEqual([{ tabla: 'reportes', autor: 'Sofía', tipo: 'problema', texto: 'no guarda', gravedad: 'urgente', fotos: [], seccion: 'Maketa › Tablero', url: BIEN.url }])
  })
  it('🔴 sin llave, con otra, o sin llave configurada ⇒ 403 y no escribe', async () => {
    expect((await llamar(BIEN, 'otra-lla')).code).toBe(403)
    expect((await llamar(BIEN, '')).code).toBe(403)
    vi.stubEnv('MAKETA_LLAVE', '')
    expect((await llamar(BIEN, '')).code).toBe(403)
    expect(insertadas).toEqual([])
  })
  it('🔴 sólo crea: ⛔ lee ni resuelve', async () => {
    expect((await llamar(null, 'la-llave', 'GET')).code).toBe(405)
    await llamar({ ...BIEN, action: 'estado', id: 'x', estado: 'resuelto', resuelto_por: 'yo' })
    expect(insertadas[0]).not.toHaveProperty('estado')
    expect(insertadas[0]).not.toHaveProperty('resuelto_por')
  })
  it('sin autor, sin texto o sin cuerpo ⇒ 400; si la base falla ⇒ 500, no un OK', async () => {
    expect((await llamar({ ...BIEN, autor: ' ' })).code).toBe(400)
    expect((await llamar({ ...BIEN, texto: '' })).code).toBe(400)
    expect((await llamar(null)).code).toBe(400)
    falla = 'se cayó'
    expect(await llamar(BIEN)).toMatchObject({ code: 500, body: { error: 'se cayó' } })
  })
  it('🔴 nunca se confunde con uno del panel de Darío, que no sale en la lista general', () => {
    expect(esDelPanel(reporteDeMaketa({ ...BIEN, seccion: 'Panel CRM' }).seccion)).toBe(false)
    expect(reporteDeMaketa({ ...BIEN, seccion: '' }).seccion).toBe('Maketa')
  })
})
