import { describe, expect, it } from 'vitest'
import { claveLink, pasoEntrega } from '@/components/panel/PedidosDelDia'
import { estadoDePedidosDelPanel, pedidosAbiertosDelPanel } from '@/api/_erp-pedido.js'
import { comoCatalogo, pasoDePedido, repartirPedidos } from '@/lib/crm/pedidos-etapas'
import type { PedidoAbierto } from '@/lib/erp/cliente'
import { mensajeCobrar } from '@/components/panel/PedidosMayoristas'
import { hace } from '@/components/panel/pasos-pedido'
import type { PendienteLogistica } from '@/lib/crm/logistica'

/** La solapa «Pedidos» (Darío 15-nov): cada pedido de Logística cae en UN paso de Entregas. */
const p = (x: Partial<PendienteLogistica>) =>
  ({ id: 1, client_name: 'Ana', status: { code: 1, label: '' }, units: { scanned: 0, total: 10, complete: false }, has_label: false, em: null, dispatch_option: null, next_step: null, missing: [], ...x }) as unknown as PendienteLogistica

describe('pasoEntrega', () => {
  it('sin forma de entrega: Despachar (es tuyo, falta elegirla)', () => {
    expect(pasoEntrega(p({ next_step: { code: 'modalidad', label: '' } }))).toBe('despachar')
  })
  it('EM pagado y con etiqueta, sin terminar de preparar: Armando', () => {
    expect(pasoEntrega(p({ dispatch_option: { code: 1, label: 'EM' }, em: 123, has_label: true, status: { code: 2, label: '' }, next_step: { code: 'preparar', label: '' } }))).toBe('armando')
  })
  it('listo con etiqueta libre: Retiro; listo por EM: Despachar', () => {
    expect(pasoEntrega(p({ dispatch_option: { code: 2, label: 'Libre' }, has_label: true, status: { code: 3, label: '' }, next_step: { code: 'despachar', label: '' } }))).toBe('retiro')
    expect(pasoEntrega(p({ dispatch_option: { code: 1, label: 'EM' }, em: 9, has_label: true, status: { code: 3, label: '' }, next_step: { code: 'despachar', label: '' } }))).toBe('despachar')
  })
  it('EM que pide el seguimiento: Seguimiento (en transporte ⛔: se despacha con la foto de la guía)', () => {
    expect(pasoEntrega(p({ dispatch_option: { code: 1, label: 'EM' }, em: 9, has_label: true, status: { code: 3, label: '' }, next_step: { code: 'seguimiento', label: '' } }))).toBe('seguimiento')
    expect(pasoEntrega(p({ dispatch_option: { code: 3, label: 'Transporte' }, has_label: true, status: { code: 3, label: '' }, next_step: { code: 'seguimiento', label: '' } }))).toBe('despachar')
  })
})

describe('textos', () => {
  it('«💬 Cobrar» dice el pedido y cuánto falta, sin cantidades', () => {
    expect(mensajeCobrar({ numero: 1187, debe: 430000 })).toBe('Hola! Tu pedido M-1187 ya esta listo. Para despacharlo falta el pago de $430.000')
  })
  it('hace: hoy, ayer y «hace N días» (lo de más de un día va en rojo)', () => {
    const ahora = new Date(2026, 10, 15, 12).getTime()
    expect(hace(new Date(2026, 10, 15, 8).toISOString(), ahora)).toEqual({ txt: 'hoy', dias: 0 })
    expect(hace(new Date(2026, 10, 14, 23).toISOString(), ahora)).toEqual({ txt: 'ayer', dias: 1 })
    expect(hace(new Date(2026, 10, 12, 10).toISOString(), ahora)).toEqual({ txt: 'hace 3 días', dias: 3 })
  })
})

/** La solapa por ETAPA (Darío 30-nov: «un pedido enviado a preparar no aparece»): cada pedido abierto cae en UN paso. */
const pa = (x: Partial<PedidoAbierto>): PedidoAbierto => ({
  id: 'a', numero: 120, origen: 'catalogo', recibido_en: '2026-11-30T12:00:00Z', total: 100000, unidades: 10, etapa: 'pedido', a_preparar_en: null, preparado_en: null,
  sinCliente: false, cliente_id: 'c1', cliente: 'Ana', telefono: '5493410000000', pago: 'sin_pagar', falta: 100000, cuenta: false, zona: 'pendiente_pago', ...x,
})
describe('pasoDePedido', () => {
  it('sin cliente va primero, aunque esté pago', () => {
    expect(pasoDePedido(pa({ sinCliente: true, pago: null }))).toBe('sinCliente')
  })
  it('sin enviar: sin pago o a medias ⇒ Sin pago; pagado o con cuenta corriente ⇒ Para enviar a preparar', () => {
    expect(pasoDePedido(pa({}))).toBe('sinPago')
    expect(pasoDePedido(pa({ pago: 'parcial' }))).toBe('sinPago')
    expect(pasoDePedido(pa({ pago: 'pagado' }))).toBe('paraPreparar')
    expect(pasoDePedido(pa({ cuenta: true }))).toBe('paraPreparar')
  })
  it('enviado (esté o no pago) ⇒ En preparación, hasta que se termina de preparar', () => {
    expect(pasoDePedido(pa({ etapa: 'a_preparar' }))).toBe('deposito')
    expect(pasoDePedido(pa({ etapa: 'en_preparacion', pago: 'pagado' }))).toBe('deposito')
  })
  it('preparado: debe y sin cuenta ⇒ Retenidos; si no, ya es de Entregas', () => {
    expect(pasoDePedido(pa({ etapa: 'preparado', zona: 'pendiente_pago' }))).toBe('retenidos')
    expect(pasoDePedido(pa({ etapa: 'preparado', zona: 'despacho' }))).toBe('entregas')
  })
  it('repartir: el más viejo arriba; ningún pedido queda afuera', () => {
    const g = repartirPedidos([pa({ id: 'n', recibido_en: '2026-11-30T10:00:00Z' }), pa({ id: 'v', recibido_en: '2026-11-27T10:00:00Z' }), pa({ id: 'x', etapa: 'a_preparar' })])
    expect(g.sinPago.map((p) => p.id)).toEqual(['v', 'n'])
    expect(Object.values(g).flat()).toHaveLength(3)
  })
  it('Sin pago muestra lo que FALTA y el número del pedido', () => {
    expect(comoCatalogo(pa({ pago: 'parcial', falta: 40000 }))).toMatchObject({ id: 120, total: 40000, cliente: 'Ana' })
  })
})

describe('claveLink', () => {
  it('«M-0112» se busca como 112 (el catálogo guarda pedido:112); el de GN, con sus dígitos', () => {
    expect(claveLink('M-0112')).toBe('112')
    expect(claveLink('#29561')).toBe('29561')
  })
})

describe('pedidosAbiertosDelPanel', () => {
  it('con el panel apagado no contesta nada', async () => {
    expect(await pedidosAbiertosDelPanel({}, { prendido: false, conMotor: async () => ({}) })).toEqual({ prendido: false })
  })
})

describe('estadoDePedidosDelPanel', () => {
  it('sin números válidos no consulta la base', async () => {
    let consulto = false
    const r = await estadoDePedidosDelPanel({ numeros: 'x,,-3' }, { prendido: true, conMotor: async () => { consulto = true; return {} } })
    expect(r).toEqual({ prendido: true, estados: {} })
    expect(consulto).toBe(false)
  })
  it('con el panel apagado no contesta nada', async () => {
    expect(await estadoDePedidosDelPanel({ numeros: '112' }, { prendido: false, conMotor: async () => ({}) })).toEqual({ prendido: false })
  })
})
