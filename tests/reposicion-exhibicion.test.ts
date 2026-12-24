// El grupo Exhibición de la Reposición de BDI (Bruno, 23-dic-2026): lo puro y el handler. La base real: `scripts/exhibicion-bdi-prueba-pg.mjs`.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { conExhib, faltaExhib, porDestino, sanearPedido, cambiarCantidades } from '../lib/reposicion/armado.core.js'
import { renglonesDeTanda } from '../api/_repo-documento.js'
import { conFaltoArmar } from '../lib/erp/transferencias-doc.core.js'
import { alertasDeArmados } from '../lib/alertas/core.core.js'
import { conTitulos, ordenarLista, tieneDosGrupos } from '../lib/reposicion/orden'
import { buscarFundas, enRecorridoDePared, lineasDelGrupo, lugarMal, type LineaExhib } from '../lib/reposicion/exhibicion'
import { buildUbicacionPdf } from '../lib/etiquetas/pdf'
import type { RepoItem } from '../lib/reposicion/tipos'

const R1 = 'aaaaaaaa-0000-4000-8000-000000000001', R2 = 'aaaaaaaa-0000-4000-8000-000000000002', R3 = 'aaaaaaaa-0000-4000-8000-000000000003'
const funda = (ref: string, lugar: string, etiqueta = '', sid = '21') => ({ pid: '2', sid, name: 'BLOOM CASE', size: 'iPhone 18 Pro Max', sku: 'F-2', barcode: 'F2', cant: 1, exhib: { ref, lugar, etiqueta } })
const REPO = { pid: '2', sid: '21', name: 'BLOOM CASE', size: 'iPhone 18 Pro Max', sku: 'F-2', barcode: 'F2', cant: 2 }

describe('lo puro', () => {
  it('🔑 la misma funda va a dos lugares y además al Local: tres renglones, y la cantidad de Exhibición es siempre 1', () => {
    const p = sanearPedido([REPO, { ...funda(R1, 'a1'), cant: 9 }, funda(R2, 'Z9')])
    expect(p.map((l) => [l.vid, l.cant, l.exhib?.lugar])).toEqual([['2_21', 2, undefined], [`2_21_${R1}`, 1, 'A1'], [`2_21_${R2}`, 1, '']])
    // Un `ref` que no es un id ⛔ entra como de Exhibición.
    expect(sanearPedido([funda('x', 'A1')])[0].exhib).toBeUndefined()
    // Cambiar cantidades de la misma variante ⛔ toca la de la pared.
    expect(cambiarCantidades(p, [{ ...REPO, cant: 5 }], {}, {}).pedido.map((l) => l.cant)).toEqual([5, 1, 1])
  })

  it('sin lugar, repetido o sin SU etiqueta ⛔ se finaliza; lo no escaneado ⛔ frena', () => {
    const p = sanearPedido([funda(R1, 'H1'), funda(R2, 'H1')])
    const uno = { [p[0].vid]: 1 }, dos = { ...uno, [p[1].vid]: 1 }
    expect(faltaExhib(p, {})).toBeNull()
    expect(faltaExhib(p, dos)).toBe('El lugar H1 está en dos fundas.')
    expect(faltaExhib(conExhib(p, { [p[0].vid]: { lugar: '', etiqueta: '' } }), uno)).toBe('Falta el lugar de BLOOM CASE · iPhone 18 Pro Max.')
    expect(faltaExhib(p, uno)).toBe('Falta la etiqueta de ubicación de BLOOM CASE · iPhone 18 Pro Max · H1.')
    expect(faltaExhib(conExhib(p, { [p[0].vid]: { lugar: 'H1', etiqueta: 'H1' } }), uno)).toBeNull()
    expect(faltaExhib(conExhib(p, { [p[0].vid]: { lugar: 'H2', etiqueta: 'H1' } }), uno)).toMatch(/Falta la etiqueta/)
  })

  it('cada una a su destino, y la misma variante en UN renglón para el motor', () => {
    const p = sanearPedido([REPO, funda(R1, 'A1'), funda(R2, 'A2')])
    const d = porDestino(p, { '2_21': 2, [p[1].vid]: 1, [p[2].vid]: 1 })
    expect(d.local).toEqual({ '2_21': 2 })
    expect(renglonesDeTanda(d.exhibicion)).toEqual([{ product_id: 2, size_id: 21, cantidad: 2 }])
  })

  it('«Faltó armar» cuenta lo de cada destino, y la alerta es de la variante', () => {
    const pedido = sanearPedido([REPO, funda(R1, 'A1'), funda(R2, 'A2')])
    const ar = { id: 'r', estado: 'transferido', pedido, transfer: { tandas: [{ hacia: 'local', unidades: 1 }, { hacia: 'exhibicion', unidades: 1 }] } }
    const docs = ['r:t1', 'r:t2'].map((origen_ref) => ({ origen: 'reposicion', origen_ref }))
    expect(conFaltoArmar(docs as never, [ar]).map((x: { faltoArmar: number }) => x.faltoArmar)).toEqual([1, 1])
    const al = alertasDeArmados([{ id: 'r', store: 'bdi', linea: 'bdi', sentido: 'llevar', fecha: '2026-12-24', cerrado_en: '2026-12-24T12:00:00Z', pedido, faltantes: { [pedido[1].vid]: 'no-estaba' }, escaneos: {} }], [], '2026-12-24T12:00:00Z')
    expect(al).toHaveLength(1)
    expect(al[0].datos.vid).toBe('2_21')
  })

  it('van al final y como vienen, con su título; ⛔ cuentan para «Ordenar por»', () => {
    const p = sanearPedido([funda(R1, 'H1'), funda(R2, 'A1'), REPO])
    for (const orden of ['grupo', 'posicion'] as const) expect(ordenarLista(p, orden, () => '').map((l) => l.exhib?.lugar)).toEqual([undefined, 'H1', 'A1'])
    expect([tieneDosGrupos(p), conTitulos(p, 'posicion'), conTitulos([p[0]], 'grupo')]).toEqual([false, true, false])
  })

  it('el grupo: lo de Exhibición, lo ya enviado y lo nuevo, sin repetir y en el recorrido de la pared', () => {
    const l = (ref: string, lugar: string) => sanearPedido([funda(ref, lugar)])[0] as LineaExhib
    const cambio = { id: R1, lugar: 'A1', pid: '2', sid: '21', name: 'BLOOM CASE', size: 'iPhone 18 Pro Max', sku: 'F-2', barcode: 'F2' }
    const base = { cambios: [cambio], enviadas: [l(R1, 'B1'), l(R2, 'H2')], nuevas: [l(R3, '')], lugares: {}, sacadas: [], ubicDe: {} }
    expect(enRecorridoDePared(lineasDelGrupo(base)).map((x) => x.exhib.lugar)).toEqual(['H2', 'B1', ''])
    // Sacada de lo enviado; y una que Exhibición volvió a mandar SÍ se ve.
    expect(lineasDelGrupo({ ...base, sacadas: [R1, R2] }).map((x) => x.exhib.ref)).toEqual([R1, R3])
    const con = lineasDelGrupo({ ...base, lugares: { [R3]: 'B1' } })
    expect(lugarMal(con)).toBe('El lugar B1 está en dos fundas.')
    expect(lugarMal(lineasDelGrupo({ ...base, lugares: { [R3]: 'Z9' } }))).toBe('El lugar Z9 no existe.')
    expect(lugarMal(lineasDelGrupo(base))).toBeNull()
  })

  it('el buscador: sólo fundas de 17 y 18 Pro Max con stock en Depósito, menos las que ya están', () => {
    const it = (vid: string, name: string, size: string, deposito: number, sku = 'F-1') => ({ vid, pid: vid.split('_')[0], sid: vid.split('_')[1], name, size, sku, deposito, local: 0 }) as unknown as RepoItem
    const inv = [it('1_2', 'BLOOM CASE', 'iPhone 17 Pro Max', 5), it('1_1', 'BLOOM CASE', 'iPhone 18 Pro Max', 1), it('1_3', 'BLOOM CASE', 'iPhone 15', 9), it('2_1', 'BLOOM VIDRIO', 'iPhone 18 Pro Max', 9, 'ATE-1'), it('3_1', 'BLOOM DOS CASE', 'iPhone 18 Pro Max', 0)]
    expect(buscarFundas(inv, 'bloom', {}).map((p) => p.celulares.map((c) => [c.it.vid, c.hay]))).toEqual([[['1_1', 1], ['1_2', 5]]])
    expect(buscarFundas(inv, 'bloom', { '1_1': 1 })[0].celulares.map((c) => c.it.vid)).toEqual(['1_2'])
  })

  it('la etiqueta mide 50 × 25 y lleva lugar, funda y celular', async () => {
    const pdf = await buildUbicacionPdf({ lugar: 'H19', name: 'Bloom case con un nombre larguísimo que no entra', size: 'iPhone 18 Pro Max' })
    expect([pdf.internal.pageSize.getWidth(), pdf.internal.pageSize.getHeight()].map(Math.round)).toEqual([50, 25])
    const crudo = pdf.output()
    for (const t of ['(H19)', 'iPhone 18 Pro Max']) expect(crudo).toContain(t)
    expect(pdf.getNumberOfPages()).toBe(1)
  })
})

// ── El handler ───────────────────────────────────────────────────────────────────────────────
type Fila = Record<string, unknown>
const h = vi.hoisted(() => ({ tabla: [] as Record<string, unknown>[], docs: [] as Record<string, unknown>[], falla: '' as string, toma: null as unknown, soltadas: 0, corte: { bdi: '2026-11-14T16:12:00Z' } as Record<string, string>, llegaron: [] as unknown[] }))
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    from: () => {
      const fs: ((f: Fila) => boolean)[] = []
      let cambios: Fila | null = null
      const q: Record<string, unknown> = {}
      const filas = () => h.tabla.filter((f) => fs.every((p) => p(f)))
      for (const k of ['select', 'order', 'limit', 'not', 'gte', 'lt', 'is', 'or', 'neq']) q[k] = () => q
      q.eq = (c: string, v: unknown) => (fs.push((f) => f[c] === v), q)
      q.in = (c: string, vs: unknown[]) => (fs.push((f) => vs.includes(f[c])), q)
      q.maybeSingle = async () => ({ data: filas()[0] ?? null, error: null })
      q.update = (c: Fila) => ((cambios = c), q)
      q.then = (ok: (v: unknown) => unknown) => { const t = filas(); if (cambios) t.forEach((f) => Object.assign(f, structuredClone(cambios))); return ok({ data: t, error: null }) }
      return q
    },
  }),
}))
vi.mock('../api/_caja-corte.js', () => ({ cortesDeCaja: async () => h.corte }))
vi.mock('../api/_auth.js', async (o) => ({ ...(await o<object>()), soloMismoOrigen: () => false, exigirUsuario: async () => ({ name: 'Bruno', admin: true, acceso: {}, funcion: [] }) }))
vi.mock('../api/_motor-pg.js', () => ({ conMotor: async (_m: string, _q: string, fn: (pg: unknown) => unknown) => fn({}) }))
vi.mock('../api/_erp-retiro-local.js', () => ({ marcarLlegados: async (x: unknown) => { h.llegaron.push(x) } }))
vi.mock('../api/_exhibicion-preparar.js', () => ({
  enReposicion: async () => ({ activa: true, cambios: [] }), sacarDeReposicion: async () => ({ ok: true }),
  tomarPreparadas: async (_: unknown, fundas: unknown) => { const r = h.toma ?? { ok: true, previas: [], nuevas: [] }; h.docs.push({ toma: fundas }); return r },
  soltarPreparadas: async () => { h.soltadas++ },
}))
vi.mock('../api/_repo-documento.js', async (o) => ({
  ...(await o<object>()),
  transferirEnErp: async (p: Record<string, unknown>) => { h.docs.push(p); return h.falla === p.hacia ? { error: 'SIN_STOCK' } : { ok: true, numero: 100 + h.docs.length, unidades: 1, avisos: [] } },
}))

const correr = async (body: Fila) => {
  process.env.BDI_SUPABASE_URL = process.env.SUPABASE_URL = 'https://x.supabase.co'
  process.env.BDI_SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY = 'k'
  const { default: handler } = await import('../api/_repo-armado.js')
  const res = { code: 0, body: null as Fila | null, setHeader() {}, status(c: number) { res.code = c; return res }, json(b: unknown) { res.body = b as Fila; return res }, end() { return res } }
  await (handler as (q: unknown, s: unknown) => Promise<void>)({ method: 'POST', headers: {}, query: {}, body: { store: 'bdi', id: 'ra', ...body } }, res)
  return res
}

describe('api/_repo-armado.js · transferir con Exhibición', () => {
  const V = `2_21_${R1}`
  const ok = { [V]: { lugar: 'H1', etiqueta: 'H1' } }
  const doc = () => h.docs.filter((d) => d.hacia).map((d) => [d.tanda, d.hacia, d.prendas])
  beforeEach(() => {
    h.docs.length = 0; h.falla = ''; h.toma = null; h.soltadas = 0; h.corte = { bdi: '2026-11-14T16:12:00Z' }; h.llegaron.length = 0
    h.tabla.splice(0, 99, { id: 'ra', store: 'bdi', linea: 'bdi', sentido: 'llevar', fecha: '2026-12-24', persona: 'dep', estado: 'en_curso', escaneos: {}, faltantes: {}, transfer: null, pedido: sanearPedido([REPO, funda(R1, '')]) })
  })

  it('🔑 dos transferencias, cada una su tanda; al Local ⛔ «llega» lo de la pared', async () => {
    const r = await correr({ action: 'transferir', escaneos: { '2_21': 2, [V]: 1 }, exhib: ok })
    expect(r.code).toBe(200)
    expect(doc()).toEqual([[1, 'local', { '2_21': 2 }], [2, 'exhibicion', { [V]: 1 }]])
    expect(h.docs[0].toma).toEqual([{ ref: R1, lugar: 'H1', p: 2, t: 21 }]) // antes de mover
    const f = h.tabla[0] as { estado: string; transfer: { tandas: { hacia: string }[]; unidades: number }; pedido: { exhib?: unknown }[] }
    expect([f.estado, f.transfer.tandas.map((t) => t.hacia), f.transfer.unidades]).toEqual(['transferido', ['local', 'exhibicion'], 3])
    expect(f.pedido[1].exhib).toEqual({ ref: R1, lugar: 'H1', etiqueta: 'H1' })
    expect(h.llegaron).toMatchObject([{ llegaron: { '2_21': 2 } }])
  })

  it('sin la etiqueta o sin el lugar ⛔ se mueve nada', async () => {
    expect((await correr({ action: 'transferir', escaneos: { [V]: 1 }, exhib: { [V]: { lugar: 'H1', etiqueta: '' } } })).code).toBe(400)
    expect((await correr({ action: 'transferir', escaneos: { [V]: 1 } })).body!.error).toMatch(/Falta el lugar/)
    expect([h.docs.length, h.tabla[0].estado]).toEqual([0, 'en_curso'])
  })

  it('un lugar ocupado frena antes de mover, y la preparación sigue abierta', async () => {
    h.toma = { status: 409, error: 'H1 ya tiene otro cambio: elegí otro lugar.' }
    const r = await correr({ action: 'transferir', escaneos: { '2_21': 2, [V]: 1 }, exhib: ok })
    expect([r.code, doc().length, h.tabla[0].estado]).toEqual([409, 0, 'en_curso'])
  })

  it('🔴 si falla Exhibición, lo del Local queda anotado y el reintento manda SÓLO lo de Exhibición', async () => {
    h.falla = 'exhibicion'
    const cuerpo = { action: 'transferir', escaneos: { '2_21': 2, [V]: 1 }, exhib: ok }
    const r = await correr(cuerpo)
    expect([r.code, h.tabla[0].estado, h.soltadas]).toEqual([502, 'en_curso', 1])
    expect(r.body!.error).toMatch(/Lo del Local ya se transfirió/)
    h.falla = ''; h.docs.length = 0
    expect((await correr(cuerpo)).code).toBe(200)
    expect(doc()).toEqual([[2, 'exhibicion', { [V]: 1 }]])
    expect(h.tabla[0].estado).toBe('transferido')
  })

  it('guardar conserva el lugar y la etiqueta; ⛔ cambia qué funda es', async () => {
    await correr({ action: 'guardar', escaneos: {}, faltantes: {}, exhib: { [V]: { lugar: 'b2', etiqueta: '', ref: R2 } } })
    expect((h.tabla[0].pedido as { exhib?: unknown }[])[1].exhib).toEqual({ ref: R1, lugar: 'B2', etiqueta: '' })
  })
})
