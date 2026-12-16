// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { agruparErrores, errorValido, limpiarTexto } from '@/lib/errores/core.core.js'

/** Los errores que se guardan solos (Bruno, 16-dic-2026): qué se acepta, qué ⛔ se guarda nunca y cómo se juntan los iguales. */
const disco = new Map<string, string>()
vi.stubGlobal('localStorage', { getItem: (k: string) => disco.get(k) ?? null, setItem: (k: string, v: string) => void disco.set(k, v), removeItem: (k: string) => void disco.delete(k) })

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }))
vi.mock('@/lib/api-fetch', () => ({ apiFetch }))
const { anotarError, enviarErrores, escucharErrores, olvidarErrores } = await import('@/lib/errores/anotar')
const { confirmarVenta, buscarProducto, leerTurno } = await import('@/lib/caja/cliente')

const ID = '11111111-1111-4111-8111-111111111111'
const AHORA = Date.parse('2026-12-16T15:00:00Z')
const resp = (status: number, d: unknown) => new Response(JSON.stringify(d), { status })
const enCola = () => JSON.parse(disco.get('errores:cola') || '[]')

beforeEach(() => {
  vi.useFakeTimers()
  disco.clear()
  olvidarErrores()
  apiFetch.mockReset()
})
afterEach(() => vi.useRealTimers())

describe('limpiarTexto', () => {
  it('🔴 ⛔ guarda mails, usuarios, teléfonos, DNI, direcciones ni claves; la plata queda', () => {
    const t = limpiarTexto('No se pudo: ana.perez@gmail.com (@anita.p) +54 9 11 5555-4444 DNI 30111222 https://x.com/a?token=1 clave sk_live_abcdefghij0123456789xyz total $114.960')
    expect(t).toBe('No se pudo: [mail] ([usuario]) [número] DNI [número] [dirección] clave [clave] total $114.960')
  })
})

describe('errorValido', () => {
  const base = { id: ID, tipo: 'rechazo', pantalla: 'Caja', marca: 'zattia', accion: 'confirmar', estado: 409, texto: 'Falta stock de 2', ocurrio_en: '2026-12-16T14:59:00.000Z' }
  it('el usuario del body se ignora y la marca que ⛔ existe queda vacía', () => {
    const e = errorValido({ ...base, usuario: 'otro', marca: 'x' }, AHORA)!
    expect(e).not.toHaveProperty('usuario')
    expect(e).toMatchObject({ marca: null, estado: 409, ocurrio_en: '2026-12-16T14:59:00.000Z', normal: false })
  })
  it('una hora imposible del equipo ⇒ la de llegada', () => {
    expect(errorValido({ ...base, ocurrio_en: '2031-01-01T00:00:00Z' }, AHORA)!.ocurrio_en).toBe('2026-12-16T15:00:00.000Z')
  })
  it('🔴 sin id, sin texto o con un tipo que ⛔ existe ⇒ null', () => {
    for (const m of [{ id: 'x' }, { texto: '  ' }, { tipo: 'otro' }]) expect(errorValido({ ...base, ...m }, AHORA)).toBeNull()
  })
  it('el mismo error con otros números tiene la misma huella', () => {
    expect(errorValido(base, AHORA)!.huella).toBe(errorValido({ ...base, texto: 'Falta stock de 15' }, AHORA)!.huella)
  })
})

it('agruparErrores: junta los iguales, cuenta personas y deja lo normal al final', () => {
  const f = (x: object) => ({ huella: 'a', ocurrio_en: '2026-12-16T10:00:00Z', usuario: 'Sofi', marca: 'zattia', pantalla: 'Caja', tipo: 'rechazo', accion: 'confirmar', estado: 409, texto: 'uno', normal: false, ...x })
  const g = agruparErrores([f({ huella: 'pin', normal: true }), f({ huella: 'pin', normal: true }), f({ huella: 'pin', normal: true }), f({}), f({ usuario: 'Ana', texto: 'dos', ocurrio_en: '2026-12-16T12:00:00Z' })])
  expect(g.map((x) => [x.veces, x.normal])).toEqual([[2, false], [3, true]])
  expect(g[0]).toMatchObject({ usuarios: ['Sofi', 'Ana'], texto: 'dos', primera: '2026-12-16T10:00:00Z', ultima: '2026-12-16T12:00:00Z' })
})

describe('la Caja anota sola', () => {
  const venta = { id: ID, items: [], pagos: [], total: 0, descuentoVenta: null, email: 'ana@mail.com', pagaCon: null }
  it('un rechazo: queda con la acción y el texto, ⛔ con el pedido; el cartel igual ⛔ lo repite', async () => {
    apiFetch.mockResolvedValueOnce(resp(409, { error: 'El total no coincide.' }))
    await expect(confirmarVenta(venta)).rejects.toThrow('El total no coincide.')
    anotarError({ tipo: 'cartel', pantalla: 'Caja', texto: 'El total no coincide.' })
    expect(enCola()).toHaveLength(1)
    expect(enCola()[0]).toMatchObject({ tipo: 'rechazo', pantalla: 'Caja', marca: 'zattia', accion: 'confirmar', estado: 409, texto: 'El total no coincide.', normal: false })
    expect(JSON.stringify(enCola())).not.toContain('ana@mail.com')
  })
  it('el PIN por falta de stock y un código que ⛔ existe son normales', async () => {
    apiFetch.mockResolvedValueOnce(resp(409, { error: 'Sin stock', sinStock: true })).mockResolvedValueOnce(resp(404, { error: 'Ningún producto con ese código.' }))
    await confirmarVenta(venta).catch(() => {})
    await buscarProducto('zzz').catch(() => {})
    expect(enCola().map((x: { normal: boolean }) => x.normal)).toEqual([true, true])
  })
  it('🔴 sin conexión: el error de la pantalla sigue igual, queda en el equipo y sale después', async () => {
    apiFetch.mockRejectedValue(new TypeError('Failed to fetch'))
    await expect(leerTurno()).rejects.toThrow('Failed to fetch')
    await enviarErrores()
    expect(enCola()[0]).toMatchObject({ tipo: 'caida', accion: 'turno' })
    apiFetch.mockReset().mockResolvedValue(resp(200, { ok: true }))
    await enviarErrores()
    expect(enCola()).toEqual([])
    const b = JSON.parse(apiFetch.mock.calls[0][1].body)
    expect(b).toMatchObject({ recurso: 'errores', action: 'guardar' })
    expect(b.errores).toHaveLength(1)
  })
  it('si el servidor rechaza el envío (400) se descarta; si se cae (500) queda', async () => {
    anotarError({ tipo: 'cartel', pantalla: 'Caja', texto: 'uno' })
    apiFetch.mockResolvedValueOnce(resp(500, {}))
    await enviarErrores()
    expect(enCola()).toHaveLength(1)
    apiFetch.mockResolvedValueOnce(resp(400, {}))
    await enviarErrores()
    expect(enCola()).toEqual([])
  })
  it('un error de programa se anota; un pedido cortado ⛔', () => {
    escucharErrores(() => ({ pantalla: 'Caja', marca: 'zattia' }))
    window.dispatchEvent(new ErrorEvent('error', { error: new TypeError('x is undefined') }))
    window.dispatchEvent(new ErrorEvent('error', { error: new DOMException('cortado', 'AbortError') }))
    expect(enCola()).toHaveLength(1)
    expect(enCola()[0]).toMatchObject({ tipo: 'rota', texto: 'x is undefined' })
  })
})
