import { describe, expect, it, vi } from 'vitest'
import { hayOferta, leerCarga, planDePrecio } from '@/lib/erp/precio.core.js'
import { cargarPrecioCosto } from '@/api/_erp.js'

/**
 * Reporte de Darío #c79b8036 (16-dic): (1) un precio Online u Oferta se avisa a Tienda Nube AL GUARDARLO, ⛔ espera la corrida
 * de GitHub; (2) qué pasa con la Oferta según se cambie el Online o la Oferta (Bruno: «si no hay promo, solo tiene que estar el de
 * lista»). El caso real: TOP PENELOPE, Online y Oferta en $15.490, se sube el Online a $20.490.
 */
describe('planDePrecio · cambia el Online', () => {
  const p = { lista: 'online' as const, online: 15490, oferta: 15490, fuente: 'carga', nuevo: 20490 }
  const promo = { ...p, online: 20000, oferta: 15000, nuevo: 24000 }
  it('TOP PENELOPE, sin oferta: la carga vieja se va con él y se vende al nuevo', () => {
    expect(planDePrecio(p)).toMatchObject({ error: null, falta: false, cargaOferta: 20490, vende: 20490 })
    expect(planDePrecio({ ...p, oferta: 16000 }).cargaOferta).toBe(20490)
  })
  it('sin oferta y copiada de Tienda Nube, o sin dato: sólo el Online', () => {
    for (const x of [{ fuente: 'tn' }, { oferta: null }, { online: null }]) expect(planDePrecio({ ...p, ...x })).toMatchObject({ falta: false, cargaOferta: null, vende: 20490 })
  })
  it('EN oferta: sin elegir falta, y ⛔ dice a cuánto se vende', () => {
    expect(planDePrecio(promo)).toMatchObject({ falta: true, vende: null, cargaOferta: null })
  })
  it('EN oferta: dejar, sacar o cambiar', () => {
    expect(planDePrecio({ ...promo, decision: 'dejar' })).toMatchObject({ falta: false, cargaOferta: null, vende: 15000 })
    expect(planDePrecio({ ...promo, decision: 'sacar' })).toMatchObject({ cargaOferta: 24000, vende: 24000, termina: true })
    expect(planDePrecio({ ...promo, decision: 18000 })).toMatchObject({ error: null, cargaOferta: 18000, vende: 18000 })
  })
  it('una oferta nueva que ⛔ es más baja que el Online ⛔ se guarda', () => {
    for (const d of [24000, 30000, -1]) expect(planDePrecio({ ...promo, decision: d }).error).toContain('$ 24.000')
  })
  it('bajar el Online hasta la oferta o más la termina, sin preguntar', () => {
    for (const n of [15000, 12000]) expect(planDePrecio({ ...promo, fuente: 'tn', nuevo: n })).toMatchObject({ falta: false, cargaOferta: n, vende: n, termina: true })
  })
})

describe('planDePrecio · cambia la Oferta', () => {
  const p = { lista: 'oferta' as const, online: 20000, oferta: 15000, fuente: 'carga', nuevo: 17000 }
  it('más baja que el Online: se vende a ella', () => {
    expect(planDePrecio(p)).toMatchObject({ error: null, vende: 17000, termina: false })
  })
  it('igual al Online: termina', () => expect(planDePrecio({ ...p, nuevo: 20000 })).toMatchObject({ vende: 20000, termina: true }))
  it('más alta que el Online: error (la tienda seguiría vendiendo al Online)', () => {
    expect(planDePrecio({ ...p, nuevo: 25000 }).error).toContain('$ 20.000')
  })
})

it('hayOferta: sólo si es más baja', () => {
  expect([hayOferta(100, 90), hayOferta(100, 100), hayOferta(100, 110), hayOferta(100, null), hayOferta(null, 90)]).toEqual([true, false, false, false, false])
})

it('leerCarga lee qué hacer con la oferta', () => {
  const con = (oferta: unknown) => leerCarga({ que: 'precio', producto: '1', lista: 'online', monto: 10, oferta }) as { decision?: unknown; error?: string }
  expect([con('dejar').decision, con('sacar').decision, con(undefined).decision, con(1500.5).decision]).toEqual(['dejar', 'sacar', null, 1500.5])
  expect(con('cualquiera').error).toBeTruthy()
})

type Fila = { lista: string; precio: number; fuente: string }
/** La base de mentira: lo que contesta cada consulta de `cargarPrecio` y lo que quedó escrito (y si se confirmó). */
function base(vigentes: Fila[], { falla }: { falla?: string } = {}) {
  const escrito: Array<{ lista: string; precio: number; motivo: string | null }> = []
  const pasos: string[] = []
  const db = {
    async query(sql: string, ps: unknown[] = []) {
      if (/^(begin|commit|rollback)$/.test(sql)) { pasos.push(sql); return { rows: [] } }
      if (/from precio_lista/.test(sql)) return { rows: vigentes }
      if (/from marca/.test(sql)) return { rows: [{ empresa_id: 1 }] }
      if (/from lista_precio/.test(sql)) return { rows: ps[1] === falla ? [] : [{ id: ps[1] }] }
      const f = escrito.at(-1)
      const fila = { precio: f?.precio, fuente: 'carga', vigente_desde: '2026-12-16T12:00:00Z' }
      if (/insert into producto_precio/.test(sql)) {
        escrito.push({ lista: String(ps[3]), precio: Number(ps[4]), motivo: ps[7] as string | null })
        return { rows: [{ ...fila, precio: Number(ps[4]) }] }
      }
      if (/from precio_vigente/.test(sql)) return { rows: [fila] }
      throw new Error(`consulta sin doble: ${sql}`)
    },
  }
  const b = { from: () => ({ select: () => ({ eq: async () => ({ data: [{ sku: 'TOP-1' }], error: null }) }) }) }
  return { db, b, escrito, pasos }
}
const cargar = (x: ReturnType<typeof base>, body: object, avisarTienda = vi.fn(async (_linea: string) => true)) =>
  cargarPrecioCosto({ marca: 'zattia', usuario: 'dario', body: { que: 'precio', producto: '1', ...body } }, { db: x.db, b: x.b, avisarTienda } as never)
    .then((r: unknown) => ({ r: r as { ok?: boolean; status?: number; aviso?: string | null; error?: string; vende?: number | null }, avisarTienda }))

describe('cargarPrecioCosto', () => {
  const PENELOPE = [{ lista: 'online', precio: 15490, fuente: 'tn' }, { lista: 'oferta', precio: 15490, fuente: 'carga' }]

  it('subir sólo el Online carga los dos, en una transacción, y avisa a la tienda', async () => {
    const x = base(PENELOPE)
    const { r, avisarTienda } = await cargar(x, { lista: 'online', monto: 20490 })
    expect(x.escrito.map((f) => [f.lista, f.precio])).toEqual([['online', 20490], ['oferta', 20490]])
    expect(x.pasos).toEqual(['begin', 'commit'])
    expect(r).toMatchObject({ ok: true, vende: 20490, aviso: null })
    expect(avisarTienda).toHaveBeenCalledWith('zattia', 'dario')
  })
  it('si la Oferta no se puede guardar, el Online tampoco queda y ⛔ se avisa', async () => {
    const x = base(PENELOPE, { falla: 'oferta' })
    const { r, avisarTienda } = await cargar(x, { lista: 'online', monto: 20490 })
    expect(x.pasos).toEqual(['begin', 'rollback'])
    expect(r.status).toBe(409)
    expect(avisarTienda).not.toHaveBeenCalled()
  })
  it('EN oferta: sin elegir ⛔ guarda nada; eligiendo, guarda lo elegido', async () => {
    const promo = [{ lista: 'online', precio: 20000, fuente: 'tn' }, { lista: 'oferta', precio: 15000, fuente: 'carga' }]
    const x = base(promo)
    const { r, avisarTienda } = await cargar(x, { lista: 'online', monto: 24000 })
    expect([r.status, x.escrito, x.pasos]).toEqual([409, [], ['begin', 'rollback']])
    expect(avisarTienda).not.toHaveBeenCalled()
    for (const [oferta, filas, vende] of [['dejar', [24000], 15000], ['sacar', [24000, 24000], 24000], [18000, [24000, 18000], 18000]] as const) {
      const y = base(promo)
      const { r: hecho } = await cargar(y, { lista: 'online', monto: 24000, oferta })
      expect(y.escrito.map((f) => f.precio)).toEqual(filas)
      expect(hecho.vende).toBe(vende)
    }
  })
  it('una Oferta más alta que el Online ⛔ se guarda', async () => {
    const x = base(PENELOPE)
    const { r } = await cargar(x, { lista: 'oferta', monto: 20490 })
    expect([r.status, x.escrito]).toEqual([409, []])
  })
  it('la Oferta cargada a mano también se avisa; el mayorista y el costo ⛔', async () => {
    expect((await cargar(base(PENELOPE), { lista: 'oferta', monto: 12990 })).avisarTienda).toHaveBeenCalledTimes(1)
    expect((await cargar(base(PENELOPE), { lista: 'mayorista', monto: 9000 })).avisarTienda).not.toHaveBeenCalled()
  })
  it('con fecha futura ⛔ se avisa', async () => {
    expect((await cargar(base(PENELOPE), { lista: 'online', monto: 20490, desde: '2099-01-01' })).avisarTienda).not.toHaveBeenCalled()
  })
  it('si el aviso falla, el precio quedó guardado: contesta OK y dice que tarda', async () => {
    for (const mal of [vi.fn(async () => false), vi.fn(async () => { throw new Error('sin base') })]) {
      const { r } = await cargar(base(PENELOPE), { lista: 'online', monto: 20490 }, mal as never)
      expect(r.ok).toBe(true)
      expect(r.aviso).toContain('puede tardar')
    }
  })
})
