/**
 * Notas en la venta (Bruno 7-dic): la cajera la escribe en el cobro, va en la fila (`a_mano.nota`) y, al entrar al ERP, queda
 * como nota de la venta (`agregarNota`, la misma de la ficha) con quién la escribió. ⛔ Frena a la cajera si falla.
 */
import { describe, it, expect, vi } from 'vitest'
import { notaDeLaCaja } from '../api/_caja-motor.js'

const db = {} as never
describe('la nota de la venta de la Caja', () => {
  it('va a la ficha del ERP con la cajera y «Caja»', async () => {
    const agregarNota = vi.fn(async () => ({ ok: true, nota: { id: 'n1' } }))
    await notaDeLaCaja(db, 'v-1', { a_mano: { venta: 0, nota: ' Se lo lleva para regalo ' }, usuario: 'Lorena' }, { ficha: { agregarNota } })
    expect(agregarNota).toHaveBeenCalledWith(db, { venta_id: 'v-1', texto: 'Se lo lleva para regalo', origen: 'usuario', detalle: 'Caja', usuario: 'Lorena' })
  })
  it('sin nota ⛔ escribe nada', async () => {
    const agregarNota = vi.fn()
    expect(await notaDeLaCaja(db, 'v-1', { a_mano: { venta: 0 }, usuario: 'Lorena' }, { ficha: { agregarNota } })).toBeNull()
    expect(await notaDeLaCaja(db, 'v-1', { a_mano: null }, { ficha: { agregarNota } })).toBeNull()
    expect(agregarNota).not.toHaveBeenCalled()
  })
  it('si el ERP la rechaza o se cae, ⛔ lanza (la venta ya entró)', async () => {
    await expect(notaDeLaCaja(db, 'v-1', { a_mano: { nota: 'x' } }, { ficha: { agregarNota: async () => { throw new Error('caída') } } })).resolves.toBeNull()
    await expect(notaDeLaCaja(db, 'v-1', { a_mano: { nota: 'x' } }, { ficha: { agregarNota: async () => ({ ok: false, error: { mensaje: 'no' } }) } })).resolves.toMatchObject({ ok: false })
  })
})
