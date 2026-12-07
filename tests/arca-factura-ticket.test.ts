/**
 * La Factura A en formato TICKET (Bruno 7-dic: «fc a en formato ticket»). Lleva los mismos datos fiscales que la de A4,
 * ⛔ sale sin emisor ni CAE, y una larga se parte en hojas que la Epson imprime enteras.
 */
import { describe, it, expect } from 'vitest'
import { jsPDF } from 'jspdf'
import { EMISOR, type Emisor } from '../motor/arca/emisor.core.js'
import { ALTO_MAX, ANCHO } from '../lib/rollo80'
import { armarFacturaTicket, vaEnTicket } from '../lib/arca/factura-ticket'
import type { FacturaEmitida } from '../lib/arca/factura-pdf'

const A: FacturaEmitida = {
  id: 'f1', ambiente: 'produccion', marca: 'zattia', venta_id: 'v1', venta_numero: '32100',
  renglones: [{ descripcion: 'VESTIDO CLAIRE chocolate', cantidad: 1, unitario: 12100, importe: 12100 }],
  tipo: 1, pto_vta: 5, numero: 40, fecha: '2026-12-07', total: 12100, neto: 10000, iva: 2100,
  doc_tipo: 80, doc_nro: 30718508181, cond_iva: 1, estado: 'autorizada', cae: '86417453677227', cae_vence: '2026-12-17',
  receptor_nombre: 'EMPRESA DE PRUEBA SA', receptor_domicilio: 'Calle Falsa 123, Rosario',
}
const regla = new jsPDF({ unit: 'mm', format: [80, 82] })
const medir = (txt: string, tam: number, bold: boolean) => { regla.setFont('helvetica', bold ? 'bold' : 'normal'); regla.setFontSize(tam); return regla.splitTextToSize(txt, ANCHO) as string[] }
const textos = (f: FacturaEmitida, e: Emisor = EMISOR) => armarFacturaTicket(f, e, 'data:image/png;base64,', medir)
  .flatMap((p) => p.ops).filter((o) => o.k === 'txt').map((o) => (o as { txt: string }).txt).join('\n')

describe('Factura A en ticket', () => {
  it('sólo la A (factura y nota de crédito) va en ticket; la B sigue en A4', () => {
    expect(vaEnTicket({ tipo: 1 })).toBe(true)
    expect(vaEnTicket({ tipo: 3 })).toBe(true)
    expect(vaEnTicket({ tipo: 6 })).toBe(false)
    expect(vaEnTicket({ tipo: 8 })).toBe(false)
  })
  it('lleva los datos fiscales: letra, número, emisor, receptor, IVA discriminado y CAE', () => {
    const t = textos(A)
    for (const x of ['FACTURA A', 'Cód. 001', '00005-00000040', '07/12/2026', 'AREBEN COMERCIAL SRL', 'CUIT 30-71850818-1',
      'CUIT: 30-71850818-1', 'EMPRESA DE PRUEBA SA', 'IVA Responsable Inscripto', 'Calle Falsa 123', 'VESTIDO CLAIRE chocolate',
      'Neto gravado', '$ 10.000,00', 'IVA 21%', '$ 2.100,00', 'TOTAL', '$ 12.100,00', 'CAE N° 86417453677227', 'Vto. CAE: 17/12/2026']) {
      expect(t).toContain(x)
    }
    expect(t).not.toContain('SIN VALIDEZ FISCAL')
  })
  it('lleva el QR de ARCA', () => {
    const [p] = armarFacturaTicket(A, EMISOR, 'data:qr', medir)
    expect(p.ops.some((o) => o.k === 'img' && (o as { src: string }).src === 'data:qr')).toBe(true)
  })
  it('la de prueba dice SIN VALIDEZ FISCAL', () => {
    expect(textos({ ...A, ambiente: 'homologacion' })).toContain('SIN VALIDEZ FISCAL')
  })
  it('⛔ sale sin CAE ni sin los datos del emisor', () => {
    expect(() => textos({ ...A, cae: '' })).toThrow(/CAE/)
    expect(() => textos(A, { ...EMISOR, razonSocial: null } as unknown as Emisor)).toThrow(/emisor/)
  })
  it('una A larga (mayorista) se parte en hojas de hasta ALTO_MAX, sin perder renglones', () => {
    const renglones = Array.from({ length: 80 }, (_, i) => ({ descripcion: `Prenda ${i + 1}`, cantidad: 1, unitario: 100, importe: 100 }))
    const paginas = armarFacturaTicket({ ...A, renglones, total: 8000, neto: 6611.57, iva: 1388.43 }, EMISOR, 'data:qr', medir)
    expect(paginas.length).toBeGreaterThan(1)
    for (const p of paginas) {
      expect(p.alto).toBeLessThanOrEqual(ALTO_MAX)
      for (const o of p.ops) expect(o.y).toBeGreaterThanOrEqual(0)
    }
    const t = paginas.flatMap((p) => p.ops).filter((o) => o.k === 'txt').map((o) => (o as { txt: string }).txt)
    for (let i = 1; i <= 80; i++) expect(t).toContain(`Prenda ${i}`)
  })
})

describe('el logo de la marca, como el ticket común (Bruno 7-dic)', () => {
  const LOGO = { src: 'data:logo', ancho: 400, alto: 200 }
  it('con logo, arriba va la imagen y ⛔ el nombre', () => {
    const [p] = armarFacturaTicket(A, EMISOR, 'data:qr', medir, LOGO)
    const img = p.ops.find((o) => o.k === 'img' && (o as { src: string }).src === 'data:logo') as { y: number; w: number; h: number }
    expect(img).toBeTruthy()
    expect(img.w).toBeLessThanOrEqual(44)
    expect(img.h).toBeLessThanOrEqual(22)
    expect(textos(A)).toContain('ZATTIA - STUNNED')
    const t = p.ops.filter((o) => o.k === 'txt').map((o) => (o as { txt: string }).txt)
    expect(t).not.toContain('ZATTIA - STUNNED')
  })
  it('sin logo, el nombre; una factura de Stunned dice Stunned', () => {
    expect(textos({ ...A, linea: 'stunned' })).toContain('STUNNED')
    expect(textos({ ...A, linea: 'stunned' })).not.toContain('ZATTIA')
  })
})
