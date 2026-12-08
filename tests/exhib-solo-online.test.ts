/**
 * **Solo online en el chequeo** (Darío, 8-dic-2026): en Zattia todo lo apagado en Reposición se vende
 * solo online. Con stock en el local ⛔ se pide colgar: va en «Solo online: va al depósito», en el
 * ticket y en la confirmación con el lector.
 */
import { describe, expect, it } from 'vitest'
import { aEscaneo } from '../lib/exhib/libre'
import { reporteDelChequeo } from '../lib/exhib/reporte'
import { armarTicket } from '../lib/exhib/ticket'
import { anotar, listaDelTicket, resolverEscaneo, resumenConfirmacion, type Confirmacion } from '../lib/exhib/confirmacion'
import { armarCorreoConfirmacion, limpiarListaTicket, limpiarMarcas, resumenDeConfirmacion } from '../lib/exhib/correo.core.js'
import type { ExhibItem } from '../lib/exhib/tipos'

const v = (over: Partial<ExhibItem>): ExhibItem => ({ barcode: '', sku: '', productId: 'p', name: 'TOP X', size: 'NEGRO', qty: 2, img: null, cat: 'TOPS', cleanCats: ['TOPS'], tnId: 1, precio: 30000, promo: null, ...over })
const T0 = Date.parse('2026-12-08T12:00:00Z')

const riot = v({ barcode: 'R1', sku: 'RTO-0400-BE', productId: 'riot', name: 'TOP RIOT', size: 'BEIGE', qty: 3 })
const riotOferta = v({ barcode: 'R2', sku: 'RTO-0400-RS', productId: 'riot', name: 'TOP RIOT', size: 'ROSA', qty: 1, promo: 15000 })
const riotCero = v({ barcode: 'R3', sku: 'RTO-0400-NG', productId: 'riot', name: 'TOP RIOT', size: 'NEGRO', qty: 0 })
const normal = v({ barcode: 'N1', sku: 'RTO-0001-NG', productId: 'normal', name: 'TOP NORMAL' })
const items = [riot, riotOferta, riotCero, normal]
const solo = new Set(['riot'])

describe('reporteDelChequeo con solo online', () => {
  it('sin colgar ⛔ es pendiente: va al depósito, esté en oferta o no; en cero ⛔ aparece', () => {
    const r = reporteDelChequeo([], items, null, new Map(), solo)
    expect(r.pendientes.map((p) => p.sku)).toEqual(['RTO-0001-NG'])
    expect(r.alDeposito.map((a) => [a.sku, a.enLocal])).toEqual([['RTO-0400-BE', 3], ['RTO-0400-RS', 1]])
    expect(r.total).toBe(1)
  })
  it('colgado y escaneado dos veces: ⛔ duplicada ni feria, igual va al depósito', () => {
    const e = [riot, riot, riotOferta].map((it, i) => aEscaneo(it, it.barcode, 'Tops', T0 + i * 1000))
    const r = reporteDelChequeo(e, items, null, new Map(), solo)
    expect(r.duplicadas).toEqual([])
    expect(r.feria).toEqual([])
    expect(r.alDeposito).toHaveLength(2)
  })
  it('sin la lista de apagados el reporte queda como siempre', () => {
    const r = reporteDelChequeo([], items, null)
    expect(r.alDeposito).toEqual([])
    expect(r.pendientes.map((p) => p.sku)).toEqual(['RTO-0001-NG', 'RTO-0400-BE'])
  })
})

describe('ticket', () => {
  const partir = (t: string) => [t]
  const textos = (al: ReturnType<typeof reporteDelChequeo>['alDeposito']) => armarTicket([], [], T0, partir, al).flatMap((p) => p.ops).flatMap((o) => (o.k === 'txt' ? [o.txt] : []))
  it('suma la sección con cuántas llevar; sin solo online ⛔ aparece', () => {
    const r = reporteDelChequeo([], items, null, new Map(), solo)
    const t = textos(r.alDeposito)
    expect(t).toContain('Solo online: va al depósito (2)')
    expect(t).toContain('RTO-0400-BE  × 3')
    expect(t.some((x) => x.includes('2 al depósito'))).toBe(true)
    expect(textos([]).some((x) => x.includes('Solo online'))).toBe(false)
  })
})

describe('confirmación con el lector', () => {
  const r = reporteDelChequeo([], items, null, new Map(), solo)
  const conf = (): Confirmacion => ({ lista: listaDelTicket(r.pendientes, r.duplicadas, r.alDeposito), impreso_en: 'i', impreso_por: null, exhibidos: {}, retirados: {} })
  it('escanear lo solo online lo marca para el depósito', () => {
    const x = resolverEscaneo(conf(), riot)
    expect(x).toMatchObject({ que: 'retirado', alDeposito: true })
    const c = anotar(conf(), x, 'h1')
    expect(resolverEscaneo(c, riot)).toMatchObject({ que: 'ya', lista: 'retirados' })
    const s = resumenConfirmacion(c)
    expect(s).toMatchObject({ alDeposito: 2, retiradasAlDeposito: 1, retirados: 0, duplicadas: 0 })
    expect(s.sinLlevar.map((x) => x.sku)).toEqual(['RTO-0400-RS'])
    expect(resumenDeConfirmacion(c)).toEqual(s)
  })
  it('el servidor guarda la lista y deja pasar sus marcas', () => {
    const l = limpiarListaTicket(conf().lista)
    expect(l.alDeposito).toHaveLength(2)
    const clave = l.alDeposito[0].clave
    expect(limpiarMarcas({ [clave]: '2026-12-08T12:00:00Z' }, [...l.duplicadas, ...l.alDeposito])).toEqual({ [clave]: '2026-12-08T12:00:00Z' })
  })
  it('el correo dice lo que faltó llevar', () => {
    const c = armarCorreoConfirmacion({ confirmacion: { ...conf(), lista: limpiarListaTicket(conf().lista) }, persona: 'Camila', dia: '2026-12-08', desde: null, hasta: '2026-12-08T13:00:00Z' })
    expect(c.asunto).toContain('al depósito 0 de 2')
    expect(c.texto).toContain('SOLO ONLINE SIN LLEVAR AL DEPÓSITO (2)')
  })
  it('un ticket viejo, sin la lista nueva, sigue andando', () => {
    const viejo: Confirmacion = { ...conf(), lista: { pendientes: conf().lista.pendientes, duplicadas: [] } }
    expect(resolverEscaneo(viejo, riot)).toEqual({ que: 'fuera' })
    expect(resumenConfirmacion(viejo)).toMatchObject({ alDeposito: 0, sinLlevar: [] })
  })
})
