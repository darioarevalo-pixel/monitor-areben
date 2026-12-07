/**
 * La factura en FORMATO TICKET: el rollo de 80 mm de la térmica del local (Bruno, 7-dic: «fc a en formato ticket»,
 * en la Caja y al reimprimir desde Areben Gestión). Lleva los MISMOS datos que la de A4 (`factura-pdf.ts`, RG 1415):
 * emisor, letra y código, número, fecha, receptor (CUIT, condición, razón social, domicilio), renglones, neto e IVA
 * discriminados (A) o el IVA contenido (B), CAE con su vencimiento y el QR de ARCA.
 *
 * `armarFacturaTicket` es el dibujo sin jsPDF (lo prueba `tests/arca-factura-ticket.test.ts`); `imprimirFacturaTicket`
 * lo manda a la térmica y `bajarFacturaTicket` lo comparte o descarga como PDF.
 *
 * 🔴 Igual que la de A4: ⛔ sale sin los datos del emisor, ⛔ sale sin CAE, y una de homologación dice «SIN VALIDEZ FISCAL».
 * 🔴 Una A mayorista puede ser larga: el papel se parte en hojas de hasta `ALTO_MAX` (la Epson tira lo que pasa de ahí).
 */

import { datosQR, urlQR } from '@/motor/arca/qr.core.js'
import { EMISOR, faltanDelEmisor } from '@/motor/arca/emisor.core.js'
import { DOC } from '@/motor/arca/arca.core.js'
import { ALTO_MAX, COLA, M, MIN, W, abrirRollo, type Medidor, type OpBase, type Pagina } from '@/lib/rollo80'
import { compartirODescargarPDF } from '@/lib/pdf'
import { imprimirPdf } from '@/lib/etiquetas/pdf'
import { apiFetch } from '@/lib/api-fetch'
import type { LogoTicket } from '@/lib/caja/ticket'
import {
  COND_IVA_TXT, DOC_TXT, LETRA, cuitTxt, fechaAR, nombreArchivo, numeroComprobante, pesos, renglonesDe, type FacturaEmitida,
} from './factura-pdf'

type Emisor = import('@/motor/arca/emisor.core.js').Emisor
export type OpQR = { k: 'img'; src: string; x: number; y: number; w: number; h: number }

/** La factura que se imprime en ticket: la A (factura y nota de crédito). La B sigue en A4 (Bruno pidió la A). */
export const vaEnTicket = (f: Pick<FacturaEmitida, 'tipo'>) => LETRA[f.tipo]?.letra === 'A'

const LADO_QR = 30

/** Dónde va cada cosa. Tira si falta un dato del emisor o la factura no tiene CAE (como la de A4). */
export function armarFacturaTicket(f: FacturaEmitida, emisor: Emisor, qrDataUrl: string, partir: Medidor, logo: LogoTicket | null = null): Pagina<OpQR>[] {
  const faltan = faltanDelEmisor(emisor, f.marca)
  if (faltan.length) throw new Error(`Faltan datos del emisor para imprimir la factura: ${faltan.join(', ')}`)
  if (f.estado !== 'autorizada' || !f.cae) throw new Error('Sólo se imprime una factura autorizada (con CAE)')
  const cbte = LETRA[f.tipo]
  if (!cbte) throw new Error(`Tipo de comprobante no soportado: ${f.tipo}`)
  const marca = emisor.marcas[f.marca]

  const ops: (OpBase | OpQR)[] = []
  let y = M
  const escribir = (txt: string, tam: number, bold = false, align: 'izq' | 'centro' | 'der' = 'izq') => {
    for (const linea of partir(txt, tam, bold)) {
      ops.push({ k: 'txt', txt: linea, y, tam, bold, align })
      y += tam * 0.42
    }
  }
  const par = (izq: string, der: string, tam: number, bold = false) => {
    ops.push({ k: 'txt', txt: izq, y, tam, bold, align: 'izq' })
    ops.push({ k: 'txt', txt: der, y, tam, bold, align: 'der' })
    y += tam * 0.42 + 0.6
  }
  const regla = () => { y += 1.5; ops.push({ k: 'regla', y }); y += 2.5 }

  if (f.ambiente !== 'produccion') { escribir('SIN VALIDEZ FISCAL', 14, true, 'centro'); escribir('Modo de prueba de ARCA', 8, false, 'centro'); y += 1 }

  // ── Emisor: el LOGO de la marca, como el ticket común (Bruno 7-dic); sin logo, el nombre ──
  if (logo && logo.ancho > 0 && logo.alto > 0) {
    const w = Math.min(44, (22 * logo.ancho) / logo.alto), h = (w * logo.alto) / logo.ancho
    ops.push({ k: 'img', src: logo.src, x: (W - w) / 2, y, w, h })
    y += h + 2
  } else {
    escribir((f.linea === 'stunned' ? 'Stunned' : marca.nombre).toUpperCase(), 14, true, 'centro')
  }
  y += 0.5
  escribir(String(emisor.razonSocial), 9, true, 'centro')
  escribir(`CUIT ${cuitTxt(emisor.cuit)} · IIBB ${emisor.ingresosBrutos}`, 8, false, 'centro')
  escribir(String(marca.domicilio), 8, false, 'centro')
  escribir(String(emisor.condicionIva), 8, false, 'centro')
  escribir(`Inicio de actividades: ${marca.inicioActividades}`, 8, false, 'centro')
  regla()

  // ── Comprobante ──
  escribir(`${cbte.nombre} ${cbte.letra}`, 14, true, 'centro')
  escribir(`Cód. ${String(f.tipo).padStart(3, '0')}`, 8, false, 'centro')
  y += 0.5
  par('Nro.', numeroComprobante(f), 9, true)
  par('Fecha', fechaAR(f.fecha), 9)
  regla()

  // ── Receptor ──
  const doc = DOC_TXT[f.doc_tipo]
  escribir(doc ? `${doc}: ${f.doc_tipo === DOC.CUIT ? cuitTxt(f.doc_nro) : String(f.doc_nro)}` : 'Consumidor final sin identificar', 9, true)
  if (f.receptor_nombre) escribir(f.receptor_nombre, 9)
  escribir(COND_IVA_TXT[f.cond_iva] || String(f.cond_iva), 8)
  if (f.receptor_domicilio) escribir(`Domicilio: ${f.receptor_domicilio}`, 8)
  escribir('Condición de venta: Contado', 8)
  regla()

  // ── Renglones ──
  for (const r of renglonesDe(f)) {
    escribir(r.descripcion, 9)
    par(`${r.cantidad} x ${pesos(r.unitario)}`, pesos(r.importe), 9)
  }
  regla()

  // ── Totales: la A discrimina el IVA; la B lo muestra contenido (Ley 27.743) ──
  if (cbte.letra === 'A') {
    par('Neto gravado', pesos(f.neto), 9)
    par('IVA 21%', pesos(f.iva), 9)
  }
  y += 0.5
  par('TOTAL', pesos(f.total), 12, true)
  if (cbte.letra === 'B') {
    y += 0.5
    escribir('Régimen de Transparencia Fiscal al Consumidor (Ley 27.743)', 7)
    escribir(`IVA contenido: ${pesos(f.iva)} · Otros Imp. Nac. Indirectos: ${pesos(0)}`, 7)
  }
  regla()

  // ── Pie: QR, CAE y su vencimiento ──
  ops.push({ k: 'img', src: qrDataUrl, x: (W - LADO_QR) / 2, y, w: LADO_QR, h: LADO_QR })
  y += LADO_QR + 2
  escribir('Comprobante autorizado', 9, true, 'centro')
  escribir(`CAE N° ${f.cae}`, 9, false, 'centro')
  escribir(`Vto. CAE: ${fechaAR(f.cae_vence)}`, 9, false, 'centro')

  return partirEnHojas(ops, y)
}

/**
 * Corta el papel en hojas de hasta `ALTO_MAX`, siempre entre renglones (un renglón ⛔ queda partido), y cada hoja
 * arranca arriba de nuevo. Si entra en una, es una sola.
 */
export function partirEnHojas(ops: (OpBase | OpQR)[], fin: number): Pagina<OpQR>[] {
  const util = ALTO_MAX - COLA - M
  if (fin + COLA <= ALTO_MAX) return [{ ops, alto: Math.max(MIN, fin + COLA) }]
  const alto = (o: OpBase | OpQR) => (o.k === 'img' ? (o as OpQR).h : o.k === 'txt' ? (o as { tam: number }).tam * 0.42 : 0)
  const hojas: Pagina<OpQR>[] = []
  let actual: (OpBase | OpQR)[] = []
  let base = 0
  let ultimo = 0
  for (const o of ops) {
    const fondo = o.y + alto(o)
    if (fondo - base > util && actual.length) {
      hojas.push({ ops: actual, alto: Math.max(MIN, ultimo - base + COLA) })
      actual = []
      base = o.y - M
    }
    actual.push({ ...o, y: o.y - base })
    ultimo = Math.max(ultimo, fondo)
  }
  hojas.push({ ops: actual, alto: Math.max(MIN, fin - base + COLA) })
  return hojas
}

/**
 * El logo del ticket de la marca de la factura: el MISMO que sube un admin en la Caja (`caja_config.ticket_logo`); el de Stunned,
 * para una factura de la línea Stunned. Si ⛔ se puede leer (sin logo, sin la Caja), null ⇒ va el nombre, como el ticket común.
 */
export async function logoDeFactura(f: Pick<FacturaEmitida, 'marca' | 'linea'>): Promise<LogoTicket | null> {
  try {
    const r = await apiFetch(`/api/datos?recurso=caja&store=${f.marca}&action=config&nc=${Date.now()}`)
    if (!r.ok) return null
    const c = (await r.json()) as { ticket_logo?: LogoTicket | null; ticket_logo_stunned?: LogoTicket | null }
    return (f.linea === 'stunned' ? c.ticket_logo_stunned : c.ticket_logo) ?? null
  } catch {
    return null
  }
}

async function pdfTicket(f: FacturaEmitida, emisor: Emisor) {
  const [rollo, QR, logo] = await Promise.all([abrirRollo(), import('qrcode'), logoDeFactura(f)])
  const qr = await QR.toDataURL(urlQR(datosQR(f)), { errorCorrectionLevel: 'M', margin: 0, width: 400 })
  return rollo.documento<OpQR>(armarFacturaTicket(f, emisor, qr, rollo.medir, logo), (pdf, op) => {
    if (op.k !== 'img') return false
    pdf.addImage(op.src, 'PNG', op.x, op.y, op.w, op.h)
    return true
  })
}

/** A la térmica del local (como el ticket de la venta). */
export async function imprimirFacturaTicket(f: FacturaEmitida, emisor: Emisor = EMISOR): Promise<void> {
  imprimirPdf(await pdfTicket(f, emisor), 'caja-print-factura')
}

/** El mismo papel como archivo: se comparte (teléfono) o se descarga. */
export async function bajarFacturaTicket(f: FacturaEmitida, emisor: Emisor = EMISOR): Promise<void> {
  await compartirODescargarPDF(await pdfTicket(f, emisor), nombreArchivo(f), `Factura ${numeroComprobante(f)}`)
}
