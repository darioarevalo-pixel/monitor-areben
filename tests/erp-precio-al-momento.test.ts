import { describe, expect, it, vi } from 'vitest'
import { ofertaAlCambiarOnline } from '@/lib/erp/precio.core.js'
import { cargarPrecioCosto } from '@/api/_erp.js'

/**
 * Reporte de Darío #c79b8036 (16-dic): (1) un precio Online u Oferta se avisa a Tienda Nube AL GUARDARLO, ⛔ espera la corrida
 * de GitHub; (2) cargando sólo el Online, la Oferta vieja que quedó igual al precio anterior se va con él.
 * El oráculo del (2) es el caso real del reporte: TOP PENELOPE, Online y Oferta en $15.490, se sube el Online a $20.490.
 */
describe('ofertaAlCambiarOnline', () => {
  const p = { online: 15490, oferta: 15490, fuente: 'carga', nuevo: 20490 }
  it('TOP PENELOPE: la oferta cargada igual al Online se mueve con él', () => {
    expect(ofertaAlCambiarOnline(p)).toEqual({ mover: true, aviso: null })
  })
  it('una oferta más alta que el Online tampoco es una oferta', () => {
    expect(ofertaAlCambiarOnline({ ...p, oferta: 16000 }).mover).toBe(true)
  })
  it('una oferta de verdad ⛔ se toca y se avisa', () => {
    const r = ofertaAlCambiarOnline({ ...p, oferta: 9990 })
    expect(r.mover).toBe(false)
    expect(r.aviso).toContain('$ 9.990')
  })
  it('una oferta de verdad copiada de Tienda Nube también avisa', () => {
    expect(ofertaAlCambiarOnline({ ...p, oferta: 9990, fuente: 'tn' }).aviso).toContain('$ 9.990')
  })
  it('si el Online baja hasta la oferta o más, la oferta deja de ser oferta y se mueve', () => {
    expect(ofertaAlCambiarOnline({ ...p, oferta: 9990, fuente: 'tn', nuevo: 8990 })).toEqual({ mover: true, aviso: null })
  })
  it('la copia de Tienda Nube sin oferta ⛔ se carga', () => {
    expect(ofertaAlCambiarOnline({ ...p, fuente: 'tn' })).toEqual({ mover: false, aviso: null })
  })
  it('con fecha futura ⛔ mueve: avisa sólo si la oferta queda más baja', () => {
    expect(ofertaAlCambiarOnline({ ...p, futuro: true })).toEqual({ mover: false, aviso: expect.stringContaining('$ 15.490') })
    expect(ofertaAlCambiarOnline({ ...p, nuevo: 12000, futuro: true })).toEqual({ mover: false, aviso: null })
  })
  it('sin Oferta, sin Online o con un 0: nada', () => {
    for (const x of [{ oferta: null }, { online: null }, { nuevo: 0 }]) expect(ofertaAlCambiarOnline({ ...p, ...x })).toEqual({ mover: false, aviso: null })
  })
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
    .then((r: unknown) => ({ r: r as { ok?: boolean; status?: number; aviso?: string | null; ofertaMovida?: boolean }, avisarTienda }))

describe('cargarPrecioCosto', () => {
  const PENELOPE = [{ lista: 'online', precio: 15490, fuente: 'tn' }, { lista: 'oferta', precio: 15490, fuente: 'carga' }]

  it('subir sólo el Online carga los dos, en una transacción, y avisa a la tienda', async () => {
    const x = base(PENELOPE)
    const { r, avisarTienda } = await cargar(x, { lista: 'online', monto: 20490 })
    expect(x.escrito.map((f) => [f.lista, f.precio])).toEqual([['online', 20490], ['oferta', 20490]])
    expect(x.pasos).toEqual(['begin', 'commit'])
    expect(r).toMatchObject({ ok: true, ofertaMovida: true, aviso: null })
    expect(avisarTienda).toHaveBeenCalledWith('zattia', 'dario')
  })
  it('si la Oferta no se puede guardar, el Online tampoco queda y ⛔ se avisa', async () => {
    const x = base(PENELOPE, { falla: 'oferta' })
    const { r, avisarTienda } = await cargar(x, { lista: 'online', monto: 20490 })
    expect(x.pasos).toEqual(['begin', 'rollback'])
    expect(r.status).toBe(409)
    expect(avisarTienda).not.toHaveBeenCalled()
  })
  it('con una oferta de verdad guarda sólo el Online y lo dice', async () => {
    const x = base([PENELOPE[0], { lista: 'oferta', precio: 9990, fuente: 'carga' }])
    const { r } = await cargar(x, { lista: 'online', monto: 20490 })
    expect(x.escrito.map((f) => f.lista)).toEqual(['online'])
    expect(r.aviso).toContain('$ 9.990')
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
