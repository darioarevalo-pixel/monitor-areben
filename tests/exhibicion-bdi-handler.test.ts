/** Quién puede qué en Exhibición de BDI: la puerta se cierra ANTES de tocar la base. */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ perfil: null as unknown, conMotor: vi.fn() }))
vi.mock('../api/_auth.js', () => ({ exigirUsuario: async () => m.perfil }))
vi.mock('../api/_motor-pg.js', () => ({ conMotor: m.conMotor }))
import handler, { DESTINOS } from '../api/_exhibicion-bdi.js'

const persona = (permisos: string[], marca = 'bdi') => ({ name: 'P', admin: false, cuenta: null, funcion: [], acceso: { bdi: {}, zattia: {}, [marca]: Object.fromEntries(permisos.map((k) => [k, true])) } })
async function pedir(perfil: unknown, req: object) {
  m.perfil = perfil
  const r = { status: 0, body: null as unknown }
  const res = { status(s: number) { r.status = s; return res }, json(b: unknown) { r.body = b; return res }, setHeader() {} }
  await handler({ query: {}, body: {}, ...req } as never, res as never)
  return r
}
const post = (accion: string) => ({ method: 'POST', body: { accion } })
beforeEach(() => { m.conMotor.mockReset().mockResolvedValue({ algo: 1 }) })

describe('api/_exhibicion-bdi.js · la puerta', () => {
  it('sin la sección, o con la de otra marca: 403 y ⛔ toca la base', async () => {
    for (const p of [persona([]), persona(['exhib']), persona(['exhibicion'], 'zattia')])
      for (const r of [{ method: 'GET' }, post('escanear'), post('elegir')]) expect((await pedir(p, r)).status).toBe(403)
    expect(m.conMotor).not.toHaveBeenCalled()
  })
  it('con la sección sin «editar»: mira, escanea y transfiere; ⛔ lo demás', async () => {
    const p = persona(['exhibicion'])
    expect(await pedir(p, { method: 'GET' })).toEqual({ status: 200, body: { ok: true, algo: 1, puede: { editar: false } } })
    for (const a of ['escanear', 'transferir']) expect((await pedir(p, post(a))).status).toBe(200)
    m.conMotor.mockClear()
    for (const a of ['elegir', 'deshacer', 'enviar', 'ajuste', 'configurar', 'disenos']) expect((await pedir(p, post(a))).status).toBe(403)
    expect(m.conMotor).not.toHaveBeenCalled()
  })
  it('con «editar», todo', async () => {
    for (const a of ['elegir', 'deshacer', 'enviar', 'ajuste', 'configurar', 'disenos', 'escanear', 'transferir']) expect((await pedir(persona(['exhibicion', 'exhibicion.editar']), post(a))).status).toBe(200)
  })
  it('una acción que ⛔ existe es 400, también las del prototipo', async () => {
    for (const a of ['', 'constructor', 'toString']) expect((await pedir(persona(['exhibicion', 'exhibicion.editar']), post(a))).status).toBe(400)
  })
  it('sin la migración lo dice; un corte ⛔ filtra el detalle', async () => {
    m.conMotor.mockRejectedValueOnce(Object.assign(new Error('relation'), { code: '42P01' }))
    expect(await pedir(persona(['exhibicion']), { method: 'GET' })).toEqual({ status: 409, body: { error: 'Todavía no disponible.' } })
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    m.conMotor.mockRejectedValueOnce(new Error('postgres://secreto'))
    const r = await pedir(persona(['exhibicion']), { method: 'GET' })
    expect(r.status).toBe(503); expect(JSON.stringify(r.body)).not.toContain('secreto')
    log.mockRestore()
  })
  it('las retiradas ⛔ se transfieren a Exhibición', () => expect(Object.keys(DESTINOS)).toEqual(['deposito_minorista', 'local']))
})
