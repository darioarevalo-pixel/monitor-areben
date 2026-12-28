/** 🔴 El servidor de lo que el Local manda por un mayorista (`api/_repo-armado.js`): mueve stock, así que ⛔ dos veces ni de un pedido caído. */
import { beforeEach, describe, expect, it, vi } from 'vitest'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Fila = Record<string, any>
const h = vi.hoisted(() => ({ tabla: [] as Fila[], pedidos: [] as Fila[], docs: [] as Fila[], docFalla: false, empezado: false, motorCaido: false, tareas: 0 }))
function consulta() {
  const f: ((x: Fila) => boolean)[] = []
  let cambios: Fila | null = null
  const filas = () => h.tabla.filter((x) => f.every((p) => p(x)))
  const q: Fila = {}
  for (const m of ['select', 'order', 'limit']) q[m] = () => q
  q.eq = (c: string, v: unknown) => (f.push((x) => x[c] === v), q)
  q.in = (c: string, vs: unknown[]) => (f.push((x) => vs.includes(x[c])), q)
  q.not = () => q
  q.maybeSingle = async () => ({ data: filas()[0] ?? null, error: null })
  q.update = (c: Fila) => ((cambios = c), q)
  q.insert = async (x: Fila) => (h.tabla.push({ escaneos: {}, faltantes: {}, transfer: null, ...x }), { error: null })
  q.then = (ok: (v: unknown) => unknown) => { const t = filas(); if (cambios) for (const x of t) Object.assign(x, cambios); return ok({ data: t.map((x) => ({ ...x })), error: null }) }
  return q
}
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ from: () => consulta() }) }))
vi.mock('../api/_recepciones-base.js', () => ({ cfgDeMarca: () => ({ url: 'u', key: 'k' }) }))
vi.mock('../api/_auth.js', async (o) => ({ ...(await o<object>()), exigirUsuario: async () => ({ name: 'Camila', admin: false, acceso: { zattia: { reposicion: true } }, funcion: ['local'] }) }))
vi.mock('../api/_caja-corte.js', () => ({ cortesDeCaja: async () => ({ stunned: '2026-10-28T10:00:00Z' }) }))
vi.mock('../api/_motor-pg.js', () => ({ conMotor: async (_b: string, _q: string, fn: (pg: unknown) => unknown) => fn({ query: async () => ({ rows: h.empezado ? [{}] : [] }) }) }))
vi.mock('../api/_mayorista-local.js', () => ({ leerDelLocal: async () => { if (h.motorCaido) throw new Error('no contesta'); return h.pedidos }, avisarAlLocal: async () => { h.tareas++ } }))
vi.mock('../api/_repo-documento.js', async (o) => ({ ...(await o<object>()), transferirEnErp: async (p: Fila) => { h.docs.push(p); return h.docFalla ? { error: 'se cortó' } : { ok: true, numero: 40 + h.docs.length, avisos: [] } } }))

import handler from '../api/_repo-armado.js'
const correr = async (method: string, x: Fila) => {
  const res: Fila = { setHeader() {}, status(c: number) { res.code = c; return res }, json(b: unknown) { res.body = b; return res } }
  await handler({ method, headers: {}, query: method === 'GET' ? { store: 'zattia', ...x } : {}, body: method === 'POST' ? { store: 'zattia', ...x } : {} }, res)
  return res
}
const ren = (product_id: number, mandar: number) => ({ product_id, size_id: 10, sku: `S${product_id}`, barcode: `7${product_id}`, nombre: 'REMERA', talle: 'M', mandar, falta: 0, en_camino: 0 })
beforeEach(() => Object.assign(h, { tabla: [], docs: [], docFalla: false, empezado: false, motorCaido: false, tareas: 0, pedidos: [{ numero: 1, enviado: true, renglones: [ren(1, 2), ren(2, 1)] }] }))
const abrir = async () => (await correr('POST', { action: 'preparar', id: 'mayorista:1' })).body.armado

describe('lo del Local para un mayorista', () => {
  it('el Local lo ve en «Para preparar» y, al tomarlo, nace UNA preparación', async () => {
    expect((await correr('GET', { action: 'para-preparar' })).body.pedidos.map((a: Fila) => [a.sentido, a.estado])).toEqual([['mayorista:1', 'para_preparar']])
    const a = await abrir()
    expect(a).toMatchObject({ sentido: 'mayorista:1', linea: 'stunned', estado: 'en_curso', persona: 'Camila' })
    expect(a.id).toMatch(/^mayorista:1:ra\d+_/)
    expect((await abrir()).id).toBe(a.id)
    expect(h.tabla).toHaveLength(1)
    expect((await correr('GET', { action: 'para-preparar' })).body.pedidos).toHaveLength(1)
  })
  it('transfiere Local → Depósito, queda «En camino» y avisa a la Agenda', async () => {
    const a = await abrir()
    const r = await correr('POST', { action: 'transferir', id: a.id, escaneos: { '1_10': 2, '2_10': 9 }, faltantes: {} })
    expect(r.code).toBe(200)
    expect(h.docs).toEqual([expect.objectContaining({ linea: 'stunned', armadoId: a.id, tanda: 1, desde: 'local', hacia: 'deposito', recibir: 'en_destino', prendas: { '1_10': 2, '2_10': 1 } })])
    expect([h.tabla[0].estado, h.tareas]).toEqual(['transferido', 1])
    expect((await correr('POST', { action: 'transferir', id: a.id, escaneos: { '1_10': 2 } })).code).toBe(409)
    expect(h.docs).toHaveLength(1)
  })
  it('🔴 anulado o cambiado con la preparación abierta: ⛔ mueve nada', async () => {
    const a = await abrir()
    h.pedidos = []
    const r = await correr('POST', { action: 'transferir', id: a.id, escaneos: { '1_10': 1 } })
    expect([r.code, h.docs.length, h.tabla[0].estado]).toEqual([409, 0, 'en_curso'])
    expect(r.body.error).toMatch(/ya no necesita/)
  })
  it('🔴 si se cortó después de salir, el reintento retoma el MISMO documento aunque el pedido ya no lo pida', async () => {
    const a = await abrir()
    h.docFalla = true
    expect((await correr('POST', { action: 'transferir', id: a.id, escaneos: { '1_10': 2 } })).code).toBe(502)
    Object.assign(h, { docFalla: false, empezado: true, pedidos: [] })
    expect((await correr('POST', { action: 'transferir', id: a.id, escaneos: { '1_10': 2 } })).code).toBe(200)
    expect(h.docs.map((d) => [d.armadoId, d.tanda])).toEqual([[a.id, 1], [a.id, 1]])
  })
  it('las cantidades ⛔ se tocan acá, y descartar la deja de nuevo para preparar', async () => {
    const a = await abrir()
    expect((await correr('POST', { action: 'cantidades', id: a.id, cambios: [{ pid: '1', sid: '10', cant: 5 }] })).code).toBe(400)
    expect((await correr('POST', { action: 'cancelar', id: a.id })).code).toBe(200)
    expect((await correr('GET', { action: 'para-preparar' })).body.pedidos.map((x: Fila) => x.estado)).toEqual(['para_preparar'])
  })
  it('si la base no contesta, lo dice y las otras listas salen igual', async () => {
    h.motorCaido = true
    expect((await correr('GET', { action: 'para-preparar' })).body).toMatchObject({ ok: true, pedidos: [], sinMayorista: true })
  })
})
