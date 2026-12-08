/**
 * **El ticket del chequeo** en el rollo de 80 mm (Darío, 11-oct-2026): se imprime desde la
 * computadora y la empleada sale con él en la mano a colgar lo pendiente y retirar lo duplicado.
 *
 * Dos listas, por SKU —el depósito del local está ordenado así—, y en cada renglón dos casillas:
 * - **Pendiente de exhibición**: «Exhibido» o «No encontrado».
 * - **Variantes duplicadas**: «Retirado» o «Exhibición frontal» (los frontales repiten a propósito y
 *   la app ⛔ los conoce: lo marca quien está parada delante del perchero).
 * - **Solo online: va al depósito** (8-dic-2026): «Retirado» o «No encontrado». Se llevan TODAS
 *   las del local (`× n`), estén colgadas o en el depósito del local.
 * Al final, en negrita, el aviso de los frontales.
 *
 * ⛔ Sin stock ni ventas: al papel va sólo lo que se hace (misma regla que la Reposición).
 */

import { abrirRollo, ALTO_MAX, COLA, M, MIN, W, type Medidor, type OpBase, type Pagina } from '../rollo80'
import { imprimirPdf } from '../etiquetas/pdf'
import { selloDeImpresion } from '../envios/recibo'
import type { AlDeposito, Duplicada, Pendiente } from './reporte'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Pdf = any

export type OpCasilla = { k: 'casilla'; x: number; y: number }
/** Un texto centrado en una columna: el título de cada casilla. */
export type OpColumna = { k: 'col'; x: number; y: number; txt: string; tam: number; bold: boolean; gris?: number }
/** «PRODUCTO - variante» en un renglón: el producto en negrita, la variante no. */
export type OpProducto = { k: 'prod'; y: number; nombre: string; variante: string; tam: number }
export type Op = OpBase | OpCasilla | OpColumna | OpProducto

/**
 * Casillas de 4,5 mm. ⚠️ La segunda ⛔ va pegada al margen: su título («encontrado», «frontal») es
 * más ancho que la casilla y, centrado, se salía del papel.
 */
const CASILLA = 4.5
const X_CAS2 = W - M - 9
const X_CAS1 = X_CAS2 - 17
/** El centro de cada casilla, para centrar su título. */
const C1 = X_CAS1 + CASILLA / 2
const C2 = X_CAS2 + CASILLA / 2

export const AVISO_FRONTAL = 'Antes de reponer, verificar los productos en exhibición frontal. Si figuran en esta lista, marcar Exhibición frontal'

/** El largo máximo de cada parte: ver `ALTO_MAX` en `rollo80`. */
export { ALTO_MAX }
/** Lo más alto que puede ocupar un renglón (SKU + nombre en dos renglones + variante): no se parte. */
const RENGLON_MAX = 20

/** La variante tal como se lee en el papel: «Variante Única» ⛔ dice nada. */
function varianteDe(v: string): string {
  return v && v !== 'Variante Única' ? v : ''
}

/** Dónde va cada cosa y cuánto mide el papel, sin jsPDF (testeable). */
export function armarTicket(pendientes: Pendiente[], duplicadas: Duplicada[], ahoraMs: number, partir: Medidor, alDeposito: AlDeposito[] = []): Pagina<OpCasilla | OpColumna | OpProducto>[] {
  const paginas: { ops: Op[]; alto: number }[] = []
  let ops: Op[] = []
  let y = M
  /** El título de la lista en curso, para repetirlo arriba de la parte siguiente. */
  let seccion: Parameters<typeof titulos>[0] | null = null
  /** El renglón «Parte N de T» de cada parte: el total se sabe al final. */
  const partes: { txt: string }[] = []

  const escribir = (txt: string, tam: number, bold: boolean, gris?: number) => {
    for (const l of partir(txt, tam, bold)) {
      ops.push({ k: 'txt', txt: l, y, tam, bold, align: 'izq', gris })
      y += tam * 0.38
    }
  }
  const regla = () => {
    y += 1.5
    ops.push({ k: 'regla', y })
    y += 2.5
  }
  /** El título de la lista en su renglón y abajo los de las columnas: el de cada casilla, en dos renglones. */
  function titulos(t: { titulo: string; cas1: [string, string]; cas2: [string, string] }, sigue = false) {
    const { cas1, cas2 } = t
    seccion = t
    escribir(sigue ? `${t.titulo.replace(/ \(\d+\)$/, '')} (sigue)` : t.titulo, 11, true)
    y += 0.8
    ops.push({ k: 'txt', txt: 'SKU · Producto', y: y + 2.4, tam: 7, bold: true, align: 'izq', gris: 90 })
    for (const [x, [a, b]] of [[C1, cas1], [C2, cas2]] as const) {
      // Un título de un solo renglón va abajo, a la altura del segundo de al lado.
      ops.push({ k: 'col', x, y: b ? y : y + 2.6, txt: a, tam: 7, bold: true, gris: 90 })
      if (b) ops.push({ k: 'col', x, y: y + 2.6, txt: b, tam: 7, bold: true, gris: 90 })
    }
    y += 6.2
  }
  /** Cierra la parte y abre la siguiente, con su encabezado y el título de la lista en curso. */
  const nuevaParte = () => {
    y += 1.5
    escribir('Sigue en el próximo papel.', 9, true, 90)
    paginas.push({ ops, alto: Math.max(MIN, y + COLA) })
    ops = []
    y = M
    encabezadoParte()
    regla()
    if (seccion) titulos(seccion, true)
  }
  const encabezadoParte = () => {
    const op = { k: 'txt' as const, txt: '', y, tam: 9, bold: true, align: 'izq' as const }
    ops.push(op)
    partes.push(op)
    y += 9 * 0.38
  }
  /** Si lo que viene (`mm`) ⛔ entra en lo que queda de esta parte, abre la siguiente. */
  const lugar = (mm: number) => {
    // 5 mm de reserva para el «Sigue en el próximo papel.»
    if (y + mm > ALTO_MAX - COLA - 5) nuevaParte()
  }
  /** Un renglón: arriba el SKU (y lo que haga falta al lado) con las dos casillas; abajo el producto. */
  const renglon = (i: number, sku: string, extra: string, nombre: string, variante: string) => {
    const antes = paginas.length
    lugar(RENGLON_MAX)
    // El primero de una parte nueva ⛔ lleva regla arriba: ya tiene el título encima.
    if (i > 0 && paginas.length === antes) {
      y += 0.8
      ops.push({ k: 'regla', y })
      y += 2.4
    }
    ops.push({ k: 'txt', txt: (sku || '(sin SKU)') + (extra ? `  ${extra}` : ''), y, tam: 10, bold: true, align: 'izq', gris: sku ? undefined : 120 })
    // La casilla termina antes del renglón del producto, que usa el ancho entero.
    ops.push({ k: 'casilla', x: X_CAS1, y: y - 0.3 })
    ops.push({ k: 'casilla', x: X_CAS2, y: y - 0.3 })
    y += 4.6
    if (variante && partir(`${nombre} - ${variante}`, 9, true).length === 1) {
      ops.push({ k: 'prod', y, nombre, variante, tam: 9 })
      y += 9 * 0.38
    } else {
      escribir(nombre, 9, true)
      if (variante) escribir(variante, 9, false)
    }
  }

  escribir('CHEQUEO DE EXHIBICIÓN', 13, true)
  escribir(selloDeImpresion(ahoraMs), 9, false, 90)
  encabezadoParte()
  y += 0.5
  escribir(`${pendientes.length} pendientes · ${duplicadas.length} duplicadas${alDeposito.length ? ` · ${alDeposito.length} al depósito` : ''}`, 10, true)
  regla()

  // El título de una lista ⛔ queda solo al pie de una parte: va con su primer renglón.
  lugar(15 + RENGLON_MAX)
  titulos({ titulo: `Pendiente de exhibición (${pendientes.length})`, cas1: ['Exhibido', ''], cas2: ['No', 'encontrado'] })
  if (!pendientes.length) escribir('No hay variantes pendientes.', 9, false, 90)
  pendientes.forEach((p, i) => renglon(i, p.sku, '', p.nombre, p.unaCualquiera ? 'una cualquiera' : varianteDe(p.variante)))
  regla()

  seccion = null
  lugar(15 + RENGLON_MAX)
  titulos({ titulo: `Variantes duplicadas (${duplicadas.length})`, cas1: ['Retirado', ''], cas2: ['Exhibición', 'frontal'] })
  if (!duplicadas.length) escribir('No hay variantes duplicadas.', 9, false, 90)
  duplicadas.forEach((d, i) => renglon(i, d.sku, `× ${d.veces}`, d.nombre, varianteDe(d.variante)))
  regla()

  // Sin solo online, ⛔ se imprime la sección: el ticket queda como siempre.
  if (alDeposito.length) {
    seccion = null
    lugar(15 + RENGLON_MAX)
    titulos({ titulo: `Solo online: va al depósito (${alDeposito.length})`, cas1: ['Retirado', ''], cas2: ['No', 'encontrado'] })
    escribir('No se cuelgan. Retirar todas las del local.', 8, false, 90)
    y += 1
    alDeposito.forEach((a, i) => renglon(i, a.sku, `× ${a.enLocal}`, a.nombre, varianteDe(a.variante)))
    regla()
  }

  seccion = null
  lugar(30)
  escribir(AVISO_FRONTAL, 10, true)
  y += 4
  escribir('Hizo: ______________________', 10, false)

  paginas.push({ ops, alto: Math.max(MIN, y + COLA) })
  // Con una sola parte el renglón queda vacío (⛔ se dibuja nada); con más, dice cuál es.
  if (paginas.length > 1) partes.forEach((p, i) => (p.txt = `Parte ${i + 1} de ${paginas.length}`))
  for (const pag of paginas) pag.ops = pag.ops.filter((o) => !(o.k === 'txt' && !o.txt))
  return paginas
}

export function pintarTicket(pdf: Pdf, op: OpCasilla | OpColumna | OpProducto): boolean {
  if (op.k === 'casilla') {
    pdf.setDrawColor(0, 0, 0)
    pdf.setLineWidth(0.3)
    pdf.rect(op.x, op.y, CASILLA, CASILLA)
    return true
  }
  if (op.k === 'col') {
    if (!op.txt) return true
    pdf.setFont('helvetica', op.bold ? 'bold' : 'normal')
    pdf.setFontSize(op.tam)
    if (op.gris != null) pdf.setTextColor(op.gris, op.gris, op.gris)
    pdf.text(op.txt, op.x, op.y, { baseline: 'top', align: 'center' })
    if (op.gris != null) pdf.setTextColor(0, 0, 0)
    return true
  }
  if (op.k === 'prod') {
    pdf.setFontSize(op.tam)
    pdf.setFont('helvetica', 'bold')
    pdf.text(op.nombre, M, op.y, { baseline: 'top' })
    // El espacio va como distancia y no como carácter: jsPDF se come el espacio del principio.
    const ancho = pdf.getTextWidth(op.nombre)
    pdf.setFont('helvetica', 'normal')
    pdf.text(`- ${op.variante}`, M + ancho + 1.5, op.y, { baseline: 'top' })
    return true
  }
  return false
}

/** Arma el PDF del ticket (para mirarlo o imprimirlo). */
export async function pdfTicket(pendientes: Pendiente[], duplicadas: Duplicada[], alDeposito: AlDeposito[] = [], ahoraMs = Date.now()): Promise<Pdf> {
  const rollo = await abrirRollo()
  return rollo.documento<OpCasilla | OpColumna | OpProducto>(armarTicket(pendientes, duplicadas, ahoraMs, rollo.medir, alDeposito), pintarTicket)
}

export async function imprimirTicket(pendientes: Pendiente[], duplicadas: Duplicada[], alDeposito: AlDeposito[] = [], ahoraMs = Date.now()): Promise<void> {
  imprimirPdf(await pdfTicket(pendientes, duplicadas, alDeposito, ahoraMs))
}
