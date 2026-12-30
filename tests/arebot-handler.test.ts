// El handler de Arebot, entero, contra una base falsa que FILTRA y guarda: el oráculo es lo que quedó en la tabla.
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'

type Fila = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
const t: Record<string, Fila[]> = {}
let gasto = 0, n = 0, falta: string | null = null
const uid = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`

function consulta(tabla: string) {
  const f: ((x: Fila) => boolean)[] = []
  let hacer = (): unknown => (t[tabla] ??= []).filter((x) => f.every((p) => p(x))).map((x) => ({ ...x }))
  const fin = () => (falta ? { data: null, error: { message: falta } } : { data: hacer(), error: null })
  const uno = async () => { const r = fin(); return { ...r, data: Array.isArray(r.data) ? (r.data[0] ?? null) : r.data } }
  const q: Record<string, any> = { // eslint-disable-line @typescript-eslint/no-explicit-any
    select: () => q, limit: () => q, order: () => q,
    eq: (c: string, v: unknown) => { f.push((x) => x[c] === v); return q },
    in: (c: string, v: unknown[]) => { f.push((x) => v.includes(x[c])); return q },
    not: (c: string) => { f.push((x) => x[c] != null); return q },
    insert: (x: Fila) => { hacer = () => { const nueva = { id: uid(++n), revision: null, util: null, revisadas: [], creado_en: new Date().toISOString(), ...x }; (t[tabla] ??= []).unshift(nueva); return [nueva] }; return q },
    update: (x: Fila) => { hacer = () => { t[tabla].filter((y) => f.every((p) => p(y))).forEach((y) => Object.assign(y, x)); return null }; return q },
    single: uno, maybeSingle: uno,
    then: (ok: (v: unknown) => unknown, no?: (e: unknown) => unknown) => Promise.resolve(fin()).then(ok, no),
  }
  return q
}
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ from: consulta, rpc: async () => (falta ? { data: null, error: { message: falta } } : { data: String(gasto), error: null }) }) }))

const LOCAL = { name: 'cami', admin: false, cuenta: 'zattia', acceso: {}, funcion: ['local'] }
const ADMIN = { name: 'jefe', admin: true, cuenta: null, acceso: {}, funcion: [] }
const AFUERA = { ...LOCAL, name: 'logistica', cuenta: null, funcion: [] }
let ia: Mock<(url: string, o: unknown) => Promise<unknown>>
const responde = (d: Fila, usage = { input_tokens: 26_000, output_tokens: 1000 }) => async () => ({ ok: true, status: 200, json: async () => ({ stop_reason: 'end_turn', usage, content: [{ type: 'text', text: JSON.stringify({ guias: [], falta: '', ...d }) }] }) })
const BIEN = { estado: 'contestada', respuesta: 'Tocá «Cerrar caja».', guias: ['Caja'] }
const NO_SABE = { estado: 'falta_regla', respuesta: 'No está en los manuales.', falta: 'Cuántos días.' }

async function pedir(perfil: Fila, body: Fila | null, query: Fila = {}) {
  vi.resetModules()
  vi.stubGlobal('fetch', vi.fn(async (url: string, o: unknown) => (String(url).includes('api.anthropic.com') ? ia(url, o) : { ok: true, json: async () => ({ ok: true, perfil }) })))
  const { default: handler } = await import('../api/_preguntas.js')
  const r = { code: 0, body: null as Fila | null, setHeader() {}, status(c: number) { r.code = c; return r }, json(b: Fila) { r.body = b; return r }, end() { return r } }
  await (handler as unknown as (a: unknown, b: unknown) => Promise<void>)({ method: body ? 'POST' : 'GET', headers: { 'x-monitor-auth': Buffer.from(JSON.stringify({ user: perfil.name, pass: `${perfil.name}-x` })).toString('base64') }, query, body: body ?? {} }, r)
  return { code: r.code, body: r.body! }
}
const preguntar = (texto: string, perfil: Fila = LOCAL) => pedir(perfil, { action: 'preguntar', texto, seccion: 'pos' })
const filas = () => t.bot_preguntas ?? []

beforeEach(() => {
  for (const k of Object.keys(t)) delete t[k]
  t.manuales = [{ id: 'm1', titulo: 'Caja', cuerpo: 'Cerrar caja.', publicado: true }, { id: 'm2', titulo: 'Borrador', cuerpo: 'SECRETO', publicado: false }]
  gasto = 0; n = 0; falta = null; ia = vi.fn(responde(BIEN))
  vi.stubEnv('ANTHROPIC_API_KEY', 'clave-de-prueba'); vi.stubEnv('SUPABASE_SERVICE_KEY', 'x')
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks() })

describe('¿está conectada la IA?', () => {
  it('lo dice la clave, sin mostrarla; quien ⛔ ve Arebot recibe 403', async () => {
    expect(await pedir(LOCAL, null, { vista: 'estado' })).toEqual({ code: 200, body: { ok: true, activo: true } })
    vi.stubEnv('ANTHROPIC_API_KEY', '')
    expect((await pedir(LOCAL, null, { vista: 'estado' })).body.activo).toBe(false)
    expect((await pedir(AFUERA, null, { vista: 'estado' })).code).toBe(403)
  })
})

describe('preguntar', () => {
  it('contesta con el manual citado y anota quién, qué y cuánto costó', async () => {
    const r = await preguntar('cómo cierro')
    expect(r).toMatchObject({ code: 200, body: { ok: true, estado: 'contestada', guias: [{ id: 'm1', titulo: 'Caja' }], revisada: false } })
    expect(filas()).toHaveLength(1)
    expect(filas()[0]).toMatchObject({ autor: 'cami', pregunta: 'cómo cierro', estado: 'contestada', costo_usd: 0.0031, tokens_entrada: 26_000, revision: null })
    const [, o] = ia.mock.calls[0] as unknown as [string, { headers: Fila; body: string }]
    expect(o.headers['anthropic-version']).toBe('2026-10-21')
    expect(o.body).not.toContain('SECRETO')
  })
  it('🔴 quien ⛔ lo ve recibe 403 y ⛔ se gasta', async () => {
    expect((await preguntar('x', AFUERA)).code).toBe(403)
    expect(ia).not.toHaveBeenCalled(); expect(filas()).toEqual([])
  })
  it('🔴 en el tope del mes ⛔ llama a la IA', async () => {
    gasto = 10
    expect(await preguntar('x')).toMatchObject({ code: 429, body: { error: expect.stringContaining('tope') } })
    expect(ia).not.toHaveBeenCalled()
  })
  it('🔴 sin la tabla o sin la clave ⛔ llama a la IA; el detalle lo ve sólo un admin', async () => {
    falta = 'relation "public.bot_preguntas" does not exist'
    expect(await preguntar('x')).toEqual({ code: 503, body: { error: 'Todavía no disponible.' } })
    falta = null; vi.stubEnv('ANTHROPIC_API_KEY', '')
    expect((await preguntar('x')).body.error).toBe('Todavía no disponible.')
    expect((await preguntar('x', ADMIN)).body.error).toContain('ANTHROPIC_API_KEY')
    expect(ia).not.toHaveBeenCalled()
  })
  it('🔴 si la IA rechaza el pedido ⛔ se cobra; si se corta esperando, se anota el gasto', async () => {
    ia = vi.fn(async () => ({ ok: false, status: 529, json: async () => ({ error: { message: 'overloaded' } }) }))
    expect(await preguntar('a')).toEqual({ code: 502, body: { error: 'No se pudo: volvé a intentar.' } })
    expect(filas()[0]).toMatchObject({ estado: 'error', costo_usd: 0 })
    ia = vi.fn(async () => { throw new DOMException('x', 'TimeoutError') })
    expect((await preguntar('b')).code).toBe(502)
    expect(filas()[0].costo_usd).toBeGreaterThan(0)
  })
  it('una respuesta ilegible igual se cobró: queda anotada', async () => {
    ia = vi.fn(responde({ estado: 'otro', respuesta: 'x' }))
    expect((await preguntar('a')).code).toBe(502)
    expect(filas()[0]).toMatchObject({ estado: 'error', costo_usd: 0.0031 })
  })
})

describe('las respuestas se van corrigiendo', () => {
  it('lo que ⛔ sabe queda para revisar; con la respuesta correcta guardada, la próxima viaja y cierra las iguales', async () => {
    ia = vi.fn(responde(NO_SABE))
    await preguntar('¿Cuántos días?'); await preguntar('cuantos dias')
    const lista = await pedir(ADMIN, null)
    expect(lista.body).toMatchObject({ gasto: { tope: 10 }, lista: [{ veces: 2, motivo: 'sin_respuesta', detalle: 'Cuántos días.' }] })
    expect((await pedir(ADMIN, { action: 'responder', id: lista.body.lista[0].id, respuesta: 'Son 15 días.' })).code).toBe(200)
    expect((await pedir(ADMIN, null)).body.lista).toEqual([])
    ia = vi.fn(responde({ estado: 'contestada', respuesta: 'Son 15 días.', revisadas: ['R1'] }))
    expect((await preguntar('cuántos días?')).body).toMatchObject({ estado: 'contestada', revisada: true })
    const enviado = JSON.parse((ia.mock.calls[0] as unknown as [string, { body: string }])[1].body).system as string
    expect(enviado.match(/<revisada codigo/g)).toHaveLength(1)
  })
  it('🔴 corregir una respuesta que salió de una corrección vieja apaga la vieja', async () => {
    ia = vi.fn(responde(NO_SABE)); const a = await preguntar('cuántos días')
    await pedir(ADMIN, { action: 'responder', id: a.body.id, respuesta: 'VIEJA' })
    ia = vi.fn(responde({ estado: 'contestada', respuesta: 'VIEJA', revisadas: ['R1'] })); const b = await preguntar('plazo de retiro')
    await pedir(LOCAL, { action: 'valorar', id: b.body.id, sirvio: false, detalle: 'cambió' })
    await pedir(ADMIN, { action: 'responder', id: b.body.id, respuesta: 'NUEVA' })
    ia = vi.fn(responde(NO_SABE)); await preguntar('otra')
    const system = JSON.parse((ia.mock.calls[0] as unknown as [string, { body: string }])[1].body).system as string
    expect(system).toContain('NUEVA'); expect(system).not.toContain('VIEJA')
  })
  it('«No» la manda a revisar con lo que dijo; un voto después de revisada ⛔ la reabre', async () => {
    const { body: { id } } = await preguntar('cómo cierro')
    await pedir(LOCAL, { action: 'valorar', id, sirvio: false, detalle: 'falta un paso' })
    expect((await pedir(ADMIN, null)).body.lista).toMatchObject([{ motivo: 'incorrecta', detalle: 'falta un paso', autor: 'cami' }])
    await pedir(ADMIN, { action: 'descartar', id })
    await pedir(LOCAL, { action: 'valorar', id, sirvio: false })
    expect((await pedir(ADMIN, null)).body.lista).toEqual([])
    expect((await pedir(ADMIN, { action: 'descartar', id })).code).toBe(409)
  })
  it('🔴 sólo un admin revisa, y cada una vota lo suyo', async () => {
    const { body: { id } } = await preguntar('cómo cierro')
    expect((await pedir(LOCAL, null)).code).toBe(403)
    expect((await pedir(LOCAL, { action: 'responder', id, respuesta: 'x' })).code).toBe(403)
    expect((await pedir(LOCAL, { action: 'descartar', id })).code).toBe(403)
    expect((await pedir({ ...LOCAL, name: 'jose' }, { action: 'valorar', id, sirvio: false })).code).toBe(404)
    expect(filas()[0]).toMatchObject({ util: null, revision: null })
  })
})
