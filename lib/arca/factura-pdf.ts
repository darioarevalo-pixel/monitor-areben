/**
 * El PDF de una factura del monitor, con el QR de ARCA (RG 4892). Se arma en el navegador, de la fila
 * de `facturas` tal como quedó autorizada: lo impreso es lo que se le mandó a ARCA, ⛔ la venta.
 *
 * `armarFacturaPdf` es el dibujo, sin imports dinámicos (lo prueba `tests/arca-factura-pdf.test.ts`
 * con el jsPDF real); `descargarFactura` le pone jsPDF, el QR y el compartir/descargar.
 *
 * 🔴 ⛔ Sale sin los datos del emisor (`motor/arca/emisor.core.js`): un dato fiscal mal impreso es peor
 * que ninguna factura. 🔴 Una de homologación sale con el sello «SIN VALIDEZ FISCAL».
 */

import { CBTE, COND_IVA, DOC } from '@/motor/arca/arca.core.js'
import { datosQR, urlQR } from '@/motor/arca/qr.core.js'
import { EMISOR, faltanDelEmisor } from '@/motor/arca/emisor.core.js'
import { compartirODescargarPDF } from '@/lib/pdf'
import { LOGO_BDI_BLANCO } from './logo-bdi'

/** Una fila de `facturas` autorizada, como la devuelve `?recurso=erp&vista=facturas`. */
export type FacturaEmitida = {
  id: string
  ambiente: 'homologacion' | 'produccion'
  marca: 'bdi' | 'zattia'
  /** La línea de su venta (Zattia o Stunned, que facturan en la base de Zattia); la pone `facturasDelMes`. */
  linea?: string
  venta_id: string
  /** El número de la venta en GN, para el renglón (null si no se encontró). */
  venta_numero: string | null
  /** Las prendas de la venta en GN (`venta_detalles`). Se imprimen sólo si suman lo facturado. */
  renglones: Renglon[]
  tipo: number
  pto_vta: number
  numero: number
  fecha: string
  total: number
  neto: number
  iva: number
  doc_tipo: number
  doc_nro: number
  cond_iva: number
  estado: 'autorizada'
  cae: string
  cae_vence: string
  /** La razón social y el domicilio del receptor, de la ficha de la clienta (factura A). null si ⛔ hay ficha. */
  receptor_nombre?: string | null
  receptor_domicilio?: string | null
}

type Emisor = import('@/motor/arca/emisor.core.js').Emisor
export type Renglon = { descripcion: string; cantidad: number; unitario: number; importe: number }

/**
 * Qué renglones lleva la factura. Las prendas de la venta, como GN, cuando suman lo facturado (el 98% en
 * sep-2026: lo cobrado en cuentas Areben = el total de la venta). Si no suman —parte se cobró en una cuenta
 * propia, o la venta tiene un ajuste—, un renglón solo por lo facturado: el detalle ⛔ puede sumar más que la factura.
 */
export function renglonesDe(f: Pick<FacturaEmitida, 'renglones' | 'total' | 'venta_numero' | 'venta_id'>): Renglon[] {
  const suma = Math.round((f.renglones || []).reduce((a, r) => a + r.importe * 100, 0))
  if (f.renglones?.length && Math.abs(suma - Math.round(f.total * 100)) <= 1) return f.renglones
  // El PAGO A CUENTA de un mayorista (`pago:<id>`, Darío 9-dic-2026) ⛔ tiene venta: su renglón genérico, sin la clave.
  if (String(f.venta_id ?? '').startsWith('pago:')) return [{ descripcion: 'Fundas y accesorios para celular', cantidad: 1, unitario: f.total, importe: f.total }]
  return [{ descripcion: `Prendas de vestir y accesorios — venta ${f.venta_numero || f.venta_id}`, cantidad: 1, unitario: f.total, importe: f.total }]
}

export const LETRA: Record<number, { letra: string; nombre: string }> = {
  [CBTE.FACTURA_A]: { letra: 'A', nombre: 'FACTURA' },
  [CBTE.NC_A]: { letra: 'A', nombre: 'NOTA DE CRÉDITO' },
  [CBTE.FACTURA_B]: { letra: 'B', nombre: 'FACTURA' },
  [CBTE.NC_B]: { letra: 'B', nombre: 'NOTA DE CRÉDITO' },
}
export const COND_IVA_TXT: Record<number, string> = {
  [COND_IVA.RESPONSABLE_INSCRIPTO]: 'IVA Responsable Inscripto',
  [COND_IVA.EXENTO]: 'IVA Sujeto Exento',
  [COND_IVA.CONSUMIDOR_FINAL]: 'Consumidor Final',
  [COND_IVA.MONOTRIBUTO]: 'Responsable Monotributo',
}
export const DOC_TXT: Record<number, string> = { [DOC.CUIT]: 'CUIT', [DOC.DNI]: 'DNI' }

export const pesos = (n: number) => `$ ${Number(n).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
export const fechaAR = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`
export const cuitTxt = (c: number | string) => { const s = String(c); return `${s.slice(0, 2)}-${s.slice(2, 10)}-${s.slice(10)}` }

/** «00003-00000012»: así se nombra un comprobante. */
export const numeroComprobante = (f: Pick<FacturaEmitida, 'pto_vta' | 'numero'>) =>
  `${String(f.pto_vta).padStart(5, '0')}-${String(f.numero).padStart(8, '0')}`

export const nombreArchivo = (f: Pick<FacturaEmitida, 'tipo' | 'pto_vta' | 'numero' | 'marca'>) =>
  `factura-${(LETRA[f.tipo]?.letra || f.tipo)}-${numeroComprobante(f)}-${f.marca}.pdf`

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type JsPdfCtor = new (o: { unit: 'mm'; format: 'a4'; compress: boolean }) => any

/** Lo que recibe cada dibujo: el PDF en blanco y la factura ya controlada por `armarFacturaPdf`. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Partes = { pdf: any; f: FacturaEmitida; emisor: Emisor; marca: Emisor['marcas']['bdi']; cbte: { letra: string; nombre: string }; qrDataUrl: string }

/** La tinta: casi todo en negro y las etiquetas en un gris que se lee impreso (Darío 16-dic: «la veo demasiado pálida»). */
const NEGRO = 17, GRIS = 85

/** El diseño de BDI (Darío 16-dic): banda negra con el logo, tabla y total en negro. Sólo BDI: Zattia sigue con `dibujoClasico`. */
function dibujoBdi({ pdf, f, emisor, marca, cbte, qrDataUrl }: Partes) {
  const M = 12, R = 198, MID = 105
  const negrita = (t: number) => { pdf.setFont('helvetica', 'bold'); pdf.setFontSize(t) }
  const normal = (t: number) => { pdf.setFont('helvetica', 'normal'); pdf.setFontSize(t) }
  const tinta = (gris: number) => pdf.setTextColor(gris)
  /** «Etiqueta: valor», la etiqueta en gris y el valor en negro. Devuelve el alto que ocupó. */
  const dato = (k: string, v: string, x: number, y: number, ancho: number, maxLineas = 2): number => {
    normal(9); tinta(GRIS)
    pdf.text(`${k}:`, x, y)
    const w = pdf.getTextWidth(`${k}: `) + 0.6
    negrita(9); tinta(NEGRO)
    const lineas = pdf.splitTextToSize(v, ancho - w).slice(0, maxLineas)
    pdf.text(lineas, x + w, y)
    return 5 * lineas.length
  }

  // ── La banda negra: la marca a la izquierda, el comprobante a la derecha y la letra en el medio ──
  const top = 12, banda = 26
  pdf.setFillColor(NEGRO); pdf.rect(M, top, R - M, banda, 'F')
  tinta(255)
  const altoLogo = 16
  pdf.addImage(LOGO_BDI_BLANCO.src, 'PNG', M + 6, top + 5, (altoLogo * LOGO_BDI_BLANCO.ancho) / LOGO_BDI_BLANCO.alto, altoLogo)
  negrita(cbte.nombre.length > 10 ? 15 : 20)
  pdf.text(cbte.nombre, R - 6, top + 11.5, { align: 'right' })
  negrita(12)
  pdf.text(`N° ${numeroComprobante(f)}`, R - 6, top + 19, { align: 'right' })

  pdf.setFillColor(255); pdf.setDrawColor(NEGRO); pdf.setLineWidth(0.8)
  pdf.rect(MID - 9, top + 4, 18, 18, 'F')
  tinta(NEGRO); negrita(28)
  pdf.text(cbte.letra, MID, top + 15, { align: 'center' })
  negrita(6.5)
  pdf.text(`COD. ${String(f.tipo).padStart(3, '0')}`, MID, top + 19.7, { align: 'center' })

  // ── Los datos del emisor y del comprobante ──
  let y = top + banda + 8
  const desde = y
  for (const [k, v] of [['Razón social', emisor.razonSocial], ['Domicilio comercial', marca.domicilio], ['Condición frente al IVA', emisor.condicionIva]] as const) {
    y += dato(k, String(v), M + 4, y, MID - M - 8) + 0.5
  }
  let yd = desde
  for (const [k, v] of [
    ['Fecha de emisión', fechaAR(f.fecha)],
    ['CUIT', cuitTxt(emisor.cuit)],
    ['Ingresos Brutos', String(emisor.ingresosBrutos)],
    ['Inicio de actividades', String(marca.inicioActividades)],
  ]) yd += dato(k, v, MID + 9, yd, R - MID - 12) + 0.5
  y = Math.max(y, yd)
  pdf.setLineWidth(0.4)
  pdf.rect(M, top, R - M, y - top)
  pdf.line(MID, top + banda, MID, y)

  // ── El cliente ──
  y += 4
  // La factura A lleva el nombre (razón social) y el domicilio del receptor: salen de la ficha de la clienta.
  const extras = ([['Razón social', f.receptor_nombre], ['Domicilio', f.receptor_domicilio]] as const).filter(([, v]) => v)
  const altoCliente = 18 + 5.5 * extras.length
  pdf.setFillColor(242); pdf.rect(M, y, R - M, altoCliente, 'F')
  pdf.setFillColor(NEGRO); pdf.rect(M, y, 1.5, altoCliente, 'F')
  y += 7
  for (const [k, v] of extras) { dato(k, String(v), M + 5, y, R - M - 9, 1); y += 5.5 }
  const doc = DOC_TXT[f.doc_tipo]
  dato(doc || 'Receptor', doc ? (f.doc_tipo === DOC.CUIT ? cuitTxt(f.doc_nro) : String(f.doc_nro)) : 'Consumidor final sin identificar', M + 5, y, MID - M - 8, 1)
  dato('Condición frente al IVA', COND_IVA_TXT[f.cond_iva] || String(f.cond_iva), MID + 9, y, R - MID - 12, 1)
  y += 5.5
  dato('Condición de venta', 'Contado', M + 5, y, MID - M - 8, 1)
  y += 9.5

  // ── Los renglones: el monto facturado es lo cobrado en cuentas Areben, ⛔ el total de la venta ──
  const X = { desc: M + 4, cant: 130, unit: 162, sub: R - 4 }
  const encabezado = () => {
    pdf.setFillColor(NEGRO); pdf.rect(M, y, R - M, 8, 'F')
    tinta(255); negrita(9)
    pdf.text('Descripción', X.desc, y + 5.4)
    pdf.text('Cantidad', X.cant, y + 5.4, { align: 'right' })
    pdf.text('Precio unitario', X.unit, y + 5.4, { align: 'right' })
    pdf.text('Subtotal', X.sub, y + 5.4, { align: 'right' })
    tinta(NEGRO); y += 8
  }
  encabezado()
  normal(9.5)
  const filas = renglonesDe(f).map((r) => {
    const desc: string[] = pdf.splitTextToSize(r.descripcion, X.cant - X.desc - 18)
    return { r, desc, alto: 7 + 4.5 * (desc.length - 1) }
  })
  // Las hojas del medio se llenan enteras; en la última los renglones terminan arriba de los totales. Si lo que queda
  // ⛔ entra arriba de los totales, la hoja se llena y pasa al menos un renglón: los totales ⛔ salen solos en una hoja.
  const FIN_TOTALES = 200, FIN_HOJA = 278
  let resta = filas.reduce((a, x) => a + x.alto, 0)
  filas.forEach(({ r, desc, alto }, i) => {
    const entraTodo = y + resta <= FIN_TOTALES
    const ultima = i === filas.length - 1
    if (!entraTodo && (y + alto > FIN_HOJA || ultima)) { pdf.addPage(); y = 14; encabezado() }
    if (i % 2) { pdf.setFillColor(246); pdf.rect(M, y, R - M, alto, 'F') }
    normal(9.5); tinta(NEGRO)
    pdf.text(desc, X.desc, y + 4.8)
    pdf.text(Number(r.cantidad).toLocaleString('es-AR'), X.cant, y + 4.8, { align: 'right' })
    pdf.text(pesos(r.unitario), X.unit, y + 4.8, { align: 'right' })
    negrita(9.5)
    pdf.text(pesos(r.importe), X.sub, y + 4.8, { align: 'right' })
    y += alto
    resta -= alto
  })
  pdf.setLineWidth(0.4); pdf.line(M, y, R, y)

  // ── Totales ──
  y = 206
  if (cbte.letra === 'A') {
    normal(10); tinta(GRIS)
    pdf.text('Neto gravado', 150, y + 2, { align: 'right' }); pdf.text('IVA 21%', 150, y + 8, { align: 'right' })
    tinta(NEGRO)
    pdf.text(pesos(f.neto), R - 4, y + 2, { align: 'right' }); pdf.text(pesos(f.iva), R - 4, y + 8, { align: 'right' })
  }
  y += 12
  pdf.setFillColor(NEGRO); pdf.rect(MID + 9, y, R - MID - 9, 12, 'F')
  tinta(255)
  negrita(11); pdf.text('TOTAL', MID + 14, y + 7.8)
  negrita(15); pdf.text(pesos(f.total), R - 4, y + 8.2, { align: 'right' })
  tinta(NEGRO)
  if (cbte.letra === 'B') {
    // Ley 27.743, Régimen de Transparencia Fiscal al Consumidor: la B a consumidor final muestra el IVA contenido.
    normal(8)
    pdf.text('Régimen de Transparencia Fiscal al Consumidor (Ley 27.743)', M, y + 3.5)
    pdf.text(`IVA contenido: ${pesos(f.iva)}`, M, y + 7.5)
    pdf.text(`Otros Imp. Nac. Indirectos: ${pesos(0)}`, M, y + 11.5)
  }

  // ── Pie: QR, CAE y su vencimiento ──
  y = 240
  pdf.setLineWidth(0.4); pdf.line(M, y - 4, R, y - 4)
  pdf.addImage(qrDataUrl, 'PNG', M, y, 34, 34)
  negrita(12); pdf.text('Comprobante autorizado', M + 40, y + 8)
  normal(8); tinta(GRIS)
  pdf.text(pdf.splitTextToSize('Esta factura se puede verificar escaneando el código QR en el sitio de ARCA.', 58), M + 40, y + 14)
  tinta(NEGRO); negrita(10.5)
  pdf.text(`CAE N°: ${f.cae}`, R - 4, y + 8, { align: 'right' })
  pdf.text(`Fecha de vto. de CAE: ${fechaAR(f.cae_vence)}`, R - 4, y + 14, { align: 'right' })

  const hojas = pdf.getNumberOfPages()
  if (hojas > 1) {
    for (let h = 1; h <= hojas; h++) {
      pdf.setPage(h); normal(8); tinta(GRIS)
      pdf.text(`${cbte.nombre} ${cbte.letra} ${numeroComprobante(f)} · Hoja ${h} de ${hojas}`, R, 288, { align: 'right' })
    }
  }
  tinta(NEGRO)
}

/** El diseño de siempre, el de Zattia y Stunned. */
function dibujoClasico({ pdf, f, emisor, marca, cbte, qrDataUrl }: Partes) {
  const M = 12, R = 198, MID = 105
  pdf.setDrawColor(0)
  pdf.setLineWidth(0.3)

  // ── Cabecera: emisor a la izquierda, comprobante a la derecha, la letra en el medio ──
  const top = 12, alto = 46
  pdf.rect(M, top, R - M, alto)
  pdf.line(MID, top + 14, MID, top + alto)
  pdf.rect(MID - 8, top, 16, 14)
  pdf.setFont('helvetica', 'bold'); pdf.setFontSize(22)
  pdf.text(cbte.letra, MID, top + 9, { align: 'center' })
  pdf.setFontSize(6)
  pdf.text(`COD. ${String(f.tipo).padStart(3, '0')}`, MID, top + 12.5, { align: 'center' })

  pdf.setFontSize(16)
  pdf.text(marca.nombre, M + 4, top + 10)
  pdf.setFontSize(9); pdf.setFont('helvetica', 'normal')
  let y = top + 22
  for (const [k, v] of [['Razón social', emisor.razonSocial], ['Domicilio comercial', marca.domicilio], ['Condición frente al IVA', emisor.condicionIva]] as const) {
    pdf.setFont('helvetica', 'bold'); pdf.text(`${k}:`, M + 4, y)
    const w = pdf.getTextWidth(`${k}: `) // medido en negrita, que es como sale la etiqueta
    pdf.setFont('helvetica', 'normal')
    const lineas = pdf.splitTextToSize(String(v), MID - M - 10 - w)
    pdf.text(lineas, M + 4 + w, y)
    y += 5 * lineas.length + 1
  }

  pdf.setFont('helvetica', 'bold'); pdf.setFontSize(16)
  pdf.text(cbte.nombre, MID + 12, top + 10)
  pdf.setFontSize(9)
  y = top + 20
  for (const [k, v] of [
    ['Punto de venta / Comp. Nro', numeroComprobante(f)],
    ['Fecha de emisión', fechaAR(f.fecha)],
    ['CUIT', cuitTxt(emisor.cuit)],
    ['Ingresos Brutos', String(emisor.ingresosBrutos)],
    ['Inicio de actividades', String(marca.inicioActividades)],
  ]) {
    pdf.setFont('helvetica', 'bold'); pdf.text(`${k}:`, MID + 6, y)
    const w = pdf.getTextWidth(`${k}: `)
    pdf.setFont('helvetica', 'normal'); pdf.text(v, MID + 6 + w, y)
    y += 5
  }

  // ── Receptor ──
  y = top + alto + 4
  // La factura A lleva el nombre (razón social) y el domicilio del receptor: salen de la ficha de la clienta.
  const extras = ([['Razón social', f.receptor_nombre], ['Domicilio', f.receptor_domicilio]] as const).filter(([, v]) => v)
  pdf.rect(M, y, R - M, 14 + 5 * extras.length)
  const doc = DOC_TXT[f.doc_tipo]
  pdf.setFont('helvetica', 'bold'); pdf.text('Condición frente al IVA:', M + 4, y + 6)
  pdf.setFont('helvetica', 'normal'); pdf.text(COND_IVA_TXT[f.cond_iva] || String(f.cond_iva), M + 46, y + 6)
  pdf.setFont('helvetica', 'bold'); pdf.text(doc ? `${doc}:` : 'Receptor:', MID + 6, y + 6)
  const wDoc = pdf.getTextWidth(doc ? `${doc}: ` : 'Receptor: ')
  pdf.setFont('helvetica', 'normal')
  pdf.text(doc ? (f.doc_tipo === DOC.CUIT ? cuitTxt(f.doc_nro) : String(f.doc_nro)) : 'Consumidor final sin identificar', MID + 6 + wDoc, y + 6)
  pdf.setFont('helvetica', 'bold'); pdf.text('Condición de venta:', M + 4, y + 11)
  pdf.setFont('helvetica', 'normal'); pdf.text('Contado', M + 38, y + 11)
  extras.forEach(([k, v], i) => {
    pdf.setFont('helvetica', 'bold'); pdf.text(`${k}:`, M + 4, y + 16 + 5 * i)
    const w = pdf.getTextWidth(`${k}: `)
    pdf.setFont('helvetica', 'normal'); pdf.text(pdf.splitTextToSize(String(v), R - M - 8 - w)[0], M + 4 + w, y + 16 + 5 * i)
  })
  y += 5 * extras.length

  // ── El renglón: el monto facturado es lo cobrado en cuentas Areben, ⛔ el total de la venta ──
  y += 20
  const X = { desc: M + 2, cant: 128, unit: 160, sub: R - 2 }
  pdf.setFillColor(235); pdf.rect(M, y, R - M, 7, 'F')
  pdf.setFont('helvetica', 'bold')
  pdf.text('Descripción', X.desc, y + 5)
  pdf.text('Cant.', X.cant, y + 5, { align: 'right' })
  pdf.text('Precio unit.', X.unit, y + 5, { align: 'right' })
  pdf.text('Subtotal', X.sub, y + 5, { align: 'right' })
  pdf.setFont('helvetica', 'normal')
  y += 7
  for (const r of renglonesDe(f)) {
    // Una venta mayorista puede traer muchas prendas: lo que no entra arriba de los totales pasa de hoja.
    if (y > 190) { pdf.addPage(); y = 16 }
    const desc = pdf.splitTextToSize(r.descripcion, X.cant - X.desc - 14)
    y += 6
    pdf.text(desc, X.desc, y)
    pdf.text(String(r.cantidad), X.cant, y, { align: 'right' })
    pdf.text(pesos(r.unitario), X.unit, y, { align: 'right' })
    pdf.text(pesos(r.importe), X.sub, y, { align: 'right' })
    y += 5 * (desc.length - 1)
  }

  // ── Totales ──
  y = 200
  pdf.line(M, y, R, y)
  y += 8
  pdf.setFont('helvetica', 'bold'); pdf.setFontSize(12)
  pdf.text('Importe total:', 150, y, { align: 'right' })
  pdf.text(pesos(f.total), R - 2, y, { align: 'right' })
  if (cbte.letra === 'B') {
    // Ley 27.743, Régimen de Transparencia Fiscal al Consumidor: la B a consumidor final muestra el IVA contenido.
    y += 8
    pdf.setFont('helvetica', 'normal'); pdf.setFontSize(8)
    pdf.text('Régimen de Transparencia Fiscal al Consumidor (Ley 27.743)', M + 2, y)
    pdf.text(`IVA contenido: ${pesos(f.iva)} · Otros Imp. Nac. Indirectos: ${pesos(0)}`, R - 2, y, { align: 'right' })
  } else {
    y += 8
    pdf.setFont('helvetica', 'normal'); pdf.setFontSize(9)
    pdf.text(`Neto gravado: ${pesos(f.neto)}   ·   IVA 21%: ${pesos(f.iva)}`, R - 2, y, { align: 'right' })
  }

  // ── Pie: QR, CAE y su vencimiento ──
  y = 240
  pdf.addImage(qrDataUrl, 'PNG', M, y, 34, 34)
  pdf.setFont('helvetica', 'bold'); pdf.setFontSize(11)
  pdf.text('Comprobante autorizado', M + 40, y + 8)
  pdf.setFontSize(10)
  pdf.text(`CAE N°: ${f.cae}`, R - 2, y + 8, { align: 'right' })
  pdf.text(`Fecha de vto. de CAE: ${fechaAR(f.cae_vence)}`, R - 2, y + 14, { align: 'right' })
  pdf.setFont('helvetica', 'normal'); pdf.setFontSize(7)
  pdf.text('Esta factura se puede verificar escaneando el código QR en el sitio de ARCA.', M + 40, y + 14)
}

/**
 * El dibujo. `qrDataUrl` es el PNG del QR de `urlQR(datosQR(f))`. Tira error si falta un dato del
 * emisor o la factura no está autorizada.
 */
export function armarFacturaPdf({ f, emisor, qrDataUrl, JsPDF }: { f: FacturaEmitida; emisor: Emisor; qrDataUrl: string; JsPDF: JsPdfCtor }) {
  const faltan = faltanDelEmisor(emisor, f.marca)
  if (faltan.length) throw new Error(`Faltan datos del emisor para imprimir la factura: ${faltan.join(', ')}`)
  if (f.estado !== 'autorizada' || !f.cae) throw new Error('Sólo se imprime una factura autorizada (con CAE)')
  const cbte = LETRA[f.tipo]
  if (!cbte) throw new Error(`Tipo de comprobante no soportado: ${f.tipo}`)
  const marca = emisor.marcas[f.marca]

  const pdf = new JsPDF({ unit: 'mm', format: 'a4', compress: true })
  const MID = 105
  const partes = { pdf, f, emisor, marca, cbte, qrDataUrl }
  if (f.marca === 'bdi') dibujoBdi(partes)
  else dibujoClasico(partes)

  if (f.ambiente !== 'produccion') {
    pdf.setTextColor(200, 0, 0)
    pdf.setFont('helvetica', 'bold'); pdf.setFontSize(30)
    pdf.text('SIN VALIDEZ FISCAL', MID, 150, { align: 'center', angle: 20 })
    pdf.setFontSize(10)
    pdf.text('Factura de PRUEBA (homologación de ARCA)', MID, 6, { align: 'center' })
    pdf.setTextColor(0)
  }
  return pdf
}

/** El PDF con jsPDF y el QR de verdad: el MISMO para descargarlo y para mandarlo por mail. */
async function pdfDeFactura(f: FacturaEmitida, emisor: Emisor) {
  const faltan = faltanDelEmisor(emisor, f.marca)
  if (faltan.length) throw new Error(`Faltan datos del emisor para imprimir la factura: ${faltan.join(', ')}`)
  const [{ jsPDF }, QR] = await Promise.all([import('jspdf'), import('qrcode')])
  const qrDataUrl = await QR.toDataURL(urlQR(datosQR(f)), { errorCorrectionLevel: 'M', margin: 0, width: 400 })
  return armarFacturaPdf({ f, emisor, qrDataUrl, JsPDF: jsPDF })
}

/** Arma el PDF y lo comparte (teléfono) o lo descarga. */
export async function descargarFactura(f: FacturaEmitida, emisor: Emisor = EMISOR): Promise<void> {
  const pdf = await pdfDeFactura(f, emisor)
  await compartirODescargarPDF(pdf, nombreArchivo(f), `Factura ${numeroComprobante(f)}`)
}

/** El PDF en base64 (sin el `data:`), para adjuntarlo al mail de «Enviar por mail». */
export async function facturaEnBase64(f: FacturaEmitida, emisor: Emisor = EMISOR): Promise<string> {
  const pdf = await pdfDeFactura(f, emisor)
  const uri = String(pdf.output('datauristring'))
  return uri.slice(uri.indexOf(',') + 1)
}
