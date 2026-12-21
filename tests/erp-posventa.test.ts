// POSVENTA en Areben Gestión (Bruno 21-dic-2026): leer al Correo con sus dos consultas y el estado de pantalla.
// Las respuestas son REALES (21-dic, consulta pública del Correo): la historia de nuestros paquetes, sin datos del cliente.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { preguntarAlCorreo } from '../api/_erp-posventa.js'
import { cuerpoCorreo, enPestania, estadoDe, lecturaDelCorreo, pideLectura, porPedido } from '@/lib/erp/posventa.core.js'

const html = (f: string) => readFileSync(`tests/correo/${f}.html`, 'utf8')
const AHORA = Date.parse('2026-12-21T12:00:00Z')

describe('qué se le pregunta al Correo', () => {
  it('la pieza HC va por la consulta nacional; el código largo, por la de e-commerce', () => {
    expect(cuerpoCorreo('HC-585030905-AR')).toBe('action=ondnc&producto=HC&id=585030905&pais=AR')
    expect(cuerpoCorreo('hc585030905')).toBe('action=ondnc&producto=HC&id=585030905&pais=AR')
    expect(cuerpoCorreo('00008336405GE33G6I3C501')).toBe('action=ecommerce&id=00008336405GE33G6I3C501')
    expect(cuerpoCorreo('360002411329')).toBeNull()
    expect(cuerpoCorreo(null)).toBeNull()
  })
})

describe('lo que contesta el Correo', () => {
  it('la pieza que vuelve (#7632): toda la historia, la más nueva primero, y ⛔ entregada', () => {
    const l = lecturaDelCorreo(html('hc-vuelve'), AHORA)!
    expect(l.pieza).toBe('HC-585030905-AR')
    expect(l.historia[0]).toMatchObject({ fecha: '2026-12-19T12:10:00.000Z', planta: 'CTP BUENOS AIRES', historia: 'EN PROCESO DE CLASIFICACIÓN' })
    expect(l.historia.length).toBeGreaterThan(4)
    expect(l.entregado).toBe(false)
  })
  it('por el código largo también trae la pieza y su historia', () => {
    const l = lecturaDelCorreo(html('ecommerce-sucursal'), AHORA)!
    expect(l.pieza).toMatch(/^HC-\d{9}-AR$/)
    expect(l.historia.length).toBeGreaterThan(0)
  })
  it('«No se encontraron resultados» ⇒ null, ⛔ una historia vacía', () => {
    expect(lecturaDelCorreo(html('no-encontrado'), AHORA)).toBeNull()
    expect(lecturaDelCorreo('', AHORA)).toBeNull()
  })
})

describe('cuándo se vuelve a leer', () => {
  const inc = { estado: 'abierta', transporte: 'correo', codigo: 'HC-585030905-AR', correo_leido_en: null as string | null }
  it('sin leer, se lee; leída hace menos de 2 horas, ⛔', () => {
    expect(pideLectura(inc, AHORA)).toBe(true)
    expect(pideLectura({ ...inc, correo_leido_en: '2026-12-21T10:30:00Z' }, AHORA)).toBe(false)
    expect(pideLectura({ ...inc, correo_leido_en: '2026-12-21T10:00:00Z' }, AHORA)).toBe(true)
  })
  it('cerrada, sin código o de Andreani ⛔ se lee', () => {
    expect(pideLectura({ ...inc, estado: 'cerrada' }, AHORA)).toBe(false)
    expect(pideLectura({ ...inc, codigo: null }, AHORA)).toBe(false)
    expect(pideLectura({ ...inc, transporte: 'andreani', codigo: '360002411329' }, AHORA)).toBe(false)
  })
})

describe('el estado en pantalla', () => {
  const base = { estado: 'abierta', transporte: 'correo', codigo: 'HC-585030905-AR', ultimo_movimiento_en: '2026-12-19T12:10:00Z', correo: { entregado: false, volvio: false, situacion: 'en-camino' } }
  it('cada estado', () => {
    expect(estadoDe({ ...base, codigo: null }, AHORA).texto).toBe('Falta el código')
    expect(estadoDe({ ...base, correo: null }, AHORA).texto).toBe('Sin datos')
    expect(estadoDe(base, AHORA).texto).toBe('En camino')
    expect(estadoDe({ ...base, correo: { ...base.correo, situacion: 'retiro' } }, AHORA).texto).toBe('En sucursal')
    expect(estadoDe({ ...base, correo: { ...base.correo, volvio: true } }, AHORA).texto).toBe('Vuelve al remitente')
    expect(estadoDe({ ...base, correo: { ...base.correo, entregado: true } }, AHORA).texto).toBe('Entregado')
    expect(estadoDe({ ...base, ultimo_movimiento_en: '2026-12-10T12:00:00Z' }, AHORA).texto).toBe('Demorado')
    expect(estadoDe({ ...base, transporte: 'andreani' }, AHORA).texto).toBeNull()
  })
})

describe('pestañas y grupos', () => {
  const a = { id: '1', marca: 'zattia', envio: 'recibir', pedido: '7632', cliente: 'X', estado: 'abierta', transporte: 'correo', ultimo_movimiento_en: '2026-12-01T00:00:00Z', correo: {} }
  const b = { ...a, id: '2', envio: 'despachado', ultimo_movimiento_en: '2026-12-20T00:00:00Z' }
  const c = { ...a, id: '3', envio: 'proveedor', pedido: null, proveedor: 'Taller DTF', transporte: 'cadete' }
  it('las pestañas', () => {
    expect([a, b, c].filter((i) => enPestania(i, 'recibir', AHORA)).map((i) => i.id)).toEqual(['1'])
    expect([a, b, c].filter((i) => enPestania(i, 'demorados', AHORA)).map((i) => i.id)).toEqual(['1'])
    expect([a, b, c].filter((i) => enPestania(i, 'todas', AHORA))).toHaveLength(3)
  })
  it('el retorno y el redespacho del mismo pedido van juntos', () => {
    const g = porPedido([a, b, c])
    expect(g).toHaveLength(2)
    expect(g[0].incidencias.map((i: { id: string }) => i.id)).toEqual(['1', '2'])
    expect(g[1].proveedor).toBe('Taller DTF')
  })
})

describe('la consulta al Correo (con un fetch falso: ⛔ se le pega al Correo desde el CI)', () => {
  it('manda la consulta que corresponde y lee la respuesta', async () => {
    const pedidos: string[] = []
    const f = (async (_u: string, o: { body: string }) => { pedidos.push(o.body); return new Response(html('hc-vuelve')) }) as unknown as typeof fetch
    const l = await preguntarAlCorreo('HC585030905', { fetch: f, ahora: AHORA })
    expect(pedidos).toEqual(['action=ondnc&producto=HC&id=585030905&pais=AR'])
    expect(l?.pieza).toBe('HC-585030905-AR')
  })
  it('sin respuesta, con error o con un código que ⛔ es del Correo: null, sin preguntar', async () => {
    let n = 0
    const cae = (async () => { n++; throw new Error('sin red') }) as unknown as typeof fetch
    expect(await preguntarAlCorreo('HC585030905', { fetch: cae })).toBeNull()
    expect(await preguntarAlCorreo('360002411329', { fetch: cae })).toBeNull()
    expect(n).toBe(1)
    const vacio = (async () => new Response(html('no-encontrado'))) as unknown as typeof fetch
    expect(await preguntarAlCorreo('HC585030905', { fetch: vacio })).toBeNull()
  })
})
