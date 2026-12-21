import { describe, it, expect, vi } from 'vitest'
import { EventEmitter } from 'node:events'
import { medirPedido, regionDeHost, servidorDe, accionDe, parchearPg } from '../lib/tiempos.core.js'

describe('tiempos: dónde se van los segundos (Bruno 21-dic)', () => {
  it('la región sale del host del pooler', () => {
    expect(regionDeHost('aws-1-us-west-2.pooler.supabase.com')).toBe('us-west-2')
    expect(regionDeHost('aws-1-us-east-1.pooler.supabase.com')).toBe('us-east-1')
    expect(regionDeHost('localhost')).toBe('localhost')
  })
  it('del fetch queda sólo el servidor, ⛔ camino ni parámetros', () => {
    expect(servidorDe('https://srq.supabase.co/rest/v1/clientes?telefono=eq.123')).toBe('srq.supabase.co')
  })
  it('la acción es sólo el nombre', () => {
    expect(accionDe({ body: { action: 'ficha', telefono: '123' } })).toBe('ficha')
    expect(accionDe({ query: { recurso: 'erp', accion: 'pedido' } })).toBe('pedido')
  })
  it('cuenta conexiones e idas por región y ⛔ cambia lo que contesta', async () => {
    class Client { host = 'aws-1-us-west-2.pooler.supabase.com'; async connect() {} async query(_q?: string) { void _q; return { rows: [1] } } }
    parchearPg({ Client })
    const res = Object.assign(new EventEmitter(), { statusCode: 200 })
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const r = await medirPedido('erp', { method: 'POST', body: { action: 'pedido' } }, res, async () => {
      const c = new Client(); await c.connect(); await c.query('select 1'); return await c.query('select 2')
    })
    expect(r).toEqual({ rows: [1] })
    res.emit('finish')
    const linea = log.mock.calls.map((c) => String(c[0])).find((l) => l.startsWith('[tiempos] '))
    log.mockRestore()
    const d = JSON.parse(linea!.slice(10))
    expect(d.recurso).toBe('erp')
    expect(d.accion).toBe('pedido')
    expect(d.conexiones['us-west-2'].n).toBe(1)
    expect(d.idas['us-west-2'].n).toBe(2)
  })
})
