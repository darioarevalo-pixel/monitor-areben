/** Una base de supabase-js en memoria: tablas sueltas, filtros de WHERE de verdad y errores a pedido. Para los tests de handlers. */
import { vi } from 'vitest'

export type Fila = Record<string, unknown>
export const db: Record<string, Fila[]> = {}
/** `fallar['tabla.insert'] = {...}`: el próximo insert de esa tabla contesta ese error. */
export const fallar: Record<string, { code?: string; message: string } | undefined> = {}

export function clienteFalso() {
  return { from: (tabla: string) => {
    const filtros: Array<(f: Fila) => boolean> = []
    let op: { tipo: 'select' | 'delete' } | { tipo: 'insert' | 'update'; datos: Fila | Fila[] } = { tipo: 'select' }
    const correr = (): { data: Fila[] | null; error: unknown } => {
      const filas = (db[tabla] ??= [])
      const e = fallar[`${tabla}.${op.tipo}`]
      if (e) { fallar[`${tabla}.${op.tipo}`] = undefined; return { data: null, error: e } }
      if (op.tipo === 'insert') {
        const nuevas = (Array.isArray(op.datos) ? op.datos : [op.datos]).map((f, i) => ({ id: filas.length + i + 1, ...f }))
        if (nuevas.some((n) => filas.some((f) => f.id === n.id))) return { data: null, error: { code: '23505', message: 'duplicate key' } }
        filas.push(...nuevas)
        return { data: nuevas, error: null }
      }
      const hit = filas.filter((f) => filtros.every((p) => p(f)))
      if (op.tipo === 'update') { hit.forEach((f) => Object.assign(f, (op as { datos: Fila }).datos)); return { data: hit, error: null } }
      if (op.tipo === 'delete') { db[tabla] = filas.filter((f) => !hit.includes(f)); return { data: hit, error: null } }
      return { data: hit.map((f) => ({ ...f })), error: null }
    }
    const uno = async () => { const r = correr(); return { data: r.data ? r.data[0] ?? null : null, error: r.error } }
    const q: Record<string, unknown> = {}
    const filtro = (f: (x: Fila) => boolean) => { filtros.push(f); return q }
    Object.assign(q, {
      select: () => q, order: () => q, limit: () => q, range: () => q, or: () => q, not: () => q,
      eq: (c: string, v: unknown) => filtro((f) => String(f[c]) === String(v)),
      neq: (c: string, v: unknown) => filtro((f) => f[c] !== v),
      is: (c: string, v: unknown) => filtro((f) => (v === null ? f[c] == null : f[c] === v)),
      in: (c: string, v: unknown[]) => filtro((f) => v.map(String).includes(String(f[c]))),
      gte: () => q, lte: () => q, lt: () => q, gt: () => q,
      insert: (datos: Fila) => { op = { tipo: 'insert', datos }; return q },
      update: (datos: Fila) => { op = { tipo: 'update', datos }; return q },
      delete: () => { op = { tipo: 'delete' }; return q },
      maybeSingle: uno, single: uno,
      then: (ok: (v: unknown) => unknown, mal?: (e: unknown) => unknown) => Promise.resolve().then(correr).then(ok, mal),
    })
    return q
  } }
}

export function vaciar() {
  for (const k of Object.keys(db)) delete db[k]
  for (const k of Object.keys(fallar)) delete fallar[k]
}

/** La sesión del monitor contesta este perfil. */
export const conPerfil = (perfil: unknown) => vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({ ok: true, perfil }), text: async () => '' })))

export async function llamar(handler: unknown, r: { method: 'GET' | 'POST'; query?: Fila; body?: Fila }) {
  const out = { code: 0, body: {} as Fila }
  const res = { setHeader() {}, status(c: number) { out.code = c; return res }, json(b: Fila) { out.body = b; return res }, end() { return res } }
  const sobre = Buffer.from(JSON.stringify({ user: 'x', pass: 'p' })).toString('base64')
  await (handler as (q: unknown, s: unknown) => Promise<void>)({ headers: { 'x-monitor-auth': sobre }, query: {}, ...r }, res)
  return out
}
