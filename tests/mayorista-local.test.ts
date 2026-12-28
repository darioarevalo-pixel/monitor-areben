/** Lo que el Local le manda al Depósito por un pedido mayorista de Stunned (Bruno 28-dic): la lista, el freno, la tarea y el mail. */
import { describe, expect, it, vi } from 'vitest'
import { conciliarTareasLocal, frenoDeEnvio, mailPreparados, paraPrepararMayorista, resumenDelLocal } from '@/lib/reposicion/mayorista-local.core.js'
import { depositosEnMotor, numeroMayorista, vaAlDeposito } from '@/lib/reposicion/armado.core.js'
import { sinLoApartado } from '@/lib/reposicion/erp.core.js'
import { avisarAlLocal, avisarPreparados } from '../api/_mayorista-local.js'

type Ren = { vid: string; cant: number }
type Lista = { id: string; sentido: string; linea: string; estado: string; pedido: Ren[] }
const r = (product_id: number, mandar: number, falta = 0, en_camino = 0) => ({ product_id, size_id: 10, sku: `STU-${product_id}`, barcode: `7${product_id}`, nombre: `REMERA ${product_id}`, talle: 'M', mandar, falta, en_camino })
const P = (numero: number, renglones: ReturnType<typeof r>[], enviado = true) => ({ numero, cliente: 'Rosario', enviado, renglones })

describe('la lista del Local', () => {
  it('una por pedido, sólo lo que hay para mandar, y ⛔ lo que no se envió a preparar', () => {
    const l = paraPrepararMayorista([P(1, [r(1, 2), r(2, 0, 3)]), P(2, [r(3, 0, 1, 2)]), P(3, [r(1, 1)], false)])
    expect((l as Lista[]).map((a) => [a.id, a.sentido, a.linea, a.estado, a.pedido.map((x) => [x.vid, x.cant])])).toEqual([['mayorista:1', 'mayorista:1', 'stunned', 'para_preparar', [['1_10', 2]]]])
  })
  it('con una preparación abierta ⛔ aparece dos veces', () => expect(paraPrepararMayorista([P(1, [r(1, 2)])], ['mayorista:1'])).toEqual([]))
  it('va del Local al Depósito, y ⛔ se confunde con otra lista', () => {
    expect([numeroMayorista('mayorista:12'), numeroMayorista('devolver'), numeroMayorista('mayorista:x')]).toEqual([12, null, null])
    expect(['mayorista:12', 'devolver', 'llevar'].map(vaAlDeposito)).toEqual([true, true, false])
    expect(depositosEnMotor('zattia', 'mayorista:12')).toEqual(['local', 'deposito'])
  })
})

describe('🔴 antes de mover el stock', () => {
  const ps = [P(1, [r(1, 2)])]
  it('lo que pide, pasa', () => { expect(frenoDeEnvio(ps, 'mayorista:1', { '1_10': 2 })).toBeNull(); expect(frenoDeEnvio(ps, 'mayorista:1', { '1_10': 1 })).toBeNull() })
  it('anulado, o cambiado mientras se preparaba, frena y dice qué hacer', () => {
    expect(frenoDeEnvio([], 'mayorista:1', { '1_10': 1 })).toMatch(/M-0001 ya no necesita/)
    expect(frenoDeEnvio(ps, 'mayorista:1', { '1_10': 3 })).toMatch(/cambió/)
    expect(frenoDeEnvio(ps, 'mayorista:1', { '9_10': 1 })).toMatch(/cambió/)
  })
})

describe('la tarea en la Agenda del Local', () => {
  const tarea = (x: { crear: { datos: unknown }[] }, id = 'a') => x.crear.map((t, i) => ({ id: `${id}${i}`, activo: true, datos: t.datos }))
  it('nace una, ⛔ se repite, se apaga cuando salió y nace otra si el pedido cambió', () => {
    const uno = conciliarTareasLocal([P(1, [r(1, 2)])], [], '2026-12-28')
    expect(uno.crear).toHaveLength(1)
    expect(uno.crear[0]).toMatchObject({ titulo: 'Mayorista M-0001 · Stunned: mandar 2 productos al Depósito', destino: { roles: ['local'] }, marcas: ['zattia'] })
    const ya = tarea(uno)
    expect(conciliarTareasLocal([P(1, [r(1, 2)])], ya, '2026-12-29')).toEqual({ crear: [], apagar: [] })
    expect(conciliarTareasLocal([P(1, [r(1, 0, 0, 2)])], ya, '2026-12-29')).toEqual({ crear: [], apagar: ['a0'] })
    const cambio = conciliarTareasLocal([P(1, [r(1, 3)])], ya, '2026-12-29')
    expect([cambio.crear.length, cambio.apagar]).toEqual([1, ['a0']])
  })
  it('escribe en la Agenda lo que da la cuenta', async () => {
    const insert = vi.fn(async () => ({ error: null })), enIds = vi.fn(async () => ({ error: null }))
    const sb = { from: () => ({ select: () => ({ not: async () => ({ data: [{ id: 'vieja', activo: true, datos: { mayoristaLocal: { numero: 9, firma: 'x' } } }], error: null }) }), insert, update: () => ({ in: enIds }) }) }
    expect(await avisarAlLocal(sb, [P(1, [r(1, 1)])], '2026-12-28')).toEqual({ creadas: 1, apagadas: 1 })
    expect(enIds).toHaveBeenCalledWith('id', ['vieja'])
  })
})

describe('el mail de lo preparado', () => {
  const fila = { id: 'u', numero: 1, unidades: 5, cliente: '<b>x</b>', entrega: 'Envío' }
  const motor = (filas: unknown[]) => { const sql: string[] = []; return { sql, conMotor: async (_b: string, _q: string, fn: (pg: unknown) => unknown) => fn({ query: async (s: string) => { sql.push(s); return { rows: filas } } }) } }
  it('dice cuál y ⛔ deja pasar lo que escribió el cliente', () => {
    const m = mailPreparados([fila])
    expect(m.asunto).toBe('Mayorista Stunned: el pedido M-0001 está preparado')
    expect(m.html).not.toContain('<b>x</b>')
  })
  it('anota después de mandar; si el mail falla ⛔ anota, y sin pedidos ⛔ manda', async () => {
    const a = motor([fila]); expect(await avisarPreparados({ ...a, avisar: async () => ({ ok: true }) })).toEqual([1]); expect(a.sql).toHaveLength(2)
    const b = motor([fila]); await expect(avisarPreparados({ ...b, avisar: async () => ({ ok: false, motivo: 'x' }) })).rejects.toThrow('x'); expect(b.sql).toHaveLength(1)
    const avisar = vi.fn(); expect(await avisarPreparados({ ...motor([]), avisar })).toEqual([]); expect(avisar).not.toHaveBeenCalled()
  })
})

it('la ficha: cuánto en el Local, en camino y sin stock', () => expect(resumenDelLocal(P(1, [r(1, 2, 1), r(2, 0, 0, 3)]))).toEqual({ mandar: 2, enCamino: 3, falta: 1 }))

it('🔴 Reposición ⛔ manda al Local lo que un mayorista tiene apartado, y ⛔ inventa negativos', () => {
  const f = (store_name: string, n: number) => ({ product_id: 1, size_id: 10, store_name, available_quantity: n })
  const ap = { local: new Map([['1:10', 5]]), deposito: new Map([['1:10', 2]]) }
  expect(sinLoApartado([f('Deposito ', 3), f('Local', 1), f('Local', -1)], ap).map((x: { available_quantity: number }) => x.available_quantity)).toEqual([1, 0, -1])
})
