/**
 * El papel de 80 mm de Reposición y de Devolución (la térmica): «Imprimir → 80 mm» (Darío y Bruno, 12-dic-2026).
 *
 * Una fila por variante, en el orden en que se recorre el depósito (por posición). Cada renglón (Bruno 12-dic: «para ir a
 * buscar el producto, primero hay que encontrarlo»):
 * - a la izquierda, la **cantidad** grande;
 * - al lado, **el producto** grande (nombre · variante), y debajo **la posición y el SKU**;
 * - debajo, las marcas que el papel tiene que decir: «Pedido», «No encontrado N veces», «Caja cerrada», «Empaquetado».
 *   ⛔ Alarma ni «para exhibir»: las avisa el escaneo, por voz.
 * - a la derecha, una casilla para tildar.
 *
 * Arriba el título, la fecha y el total; al pie lo que hace falta contar y la firma. ⛔ Stock ni ventas: al papel va sólo lo
 * que se hace (Darío, 11-oct).
 *
 * 🔴 Una lista larga sale en **partes** de hasta `ALTO_MAX` (19-oct-2026: la Epson imprimía sólo el principio, lo mismo que
 * le pasó al chequeo de exhibición el 14-oct).
 */

import { abrirRollo, ALTO_MAX, ANCHO, COLA, M, MIN, W, type Medidor, type OpBase, type Pagina } from '../rollo80'
import { imprimirPdf } from '../etiquetas/pdf'
import { selloDeImpresion } from '../envios/recibo'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Pdf = any

/** La casilla para tildar, pegada al borde derecho. */
export type OpCasilla = { k: 'casilla'; y: number }
/** Un texto que arranca en `x` (la cantidad a la izquierda, el producto corrido a su derecha). */
export type OpEn = { k: 'en'; x: number; y: number; txt: string; tam: number; bold: boolean; gris?: number }
export type Op = OpBase | OpCasilla | OpEn

/** Casilla de 5 mm contra el margen derecho; el producto, entre la cantidad y la casilla. */
const CASILLA = 5
const X_CASILLA = W - M - CASILLA
const X_PRODUCTO = M + 11
const ANCHO_PRODUCTO = X_CASILLA - 2 - X_PRODUCTO

/** Un renglón del papel, ya decidido: el orden es el de la lista. */
export type FilaRollo = {
  cant: number
  /** «TOP AMOK · Negro · U». */
  nombre: string
  /** La posición en el depósito («02-1»), o vacío. */
  posicion: string
  sku: string
  /** Lo que el papel dice debajo del producto: «Pedido: a la bolsa», «No encontrado 2 veces», «Caja cerrada de 10»… */
  marcas: string[]
}

export type PapelRollo = {
  /** «REPOSICIÓN ZATTIA» · «DEVOLUCIÓN STUNNED». */
  titulo: string
  filas: FilaRollo[]
  /** Lo que se cuenta al pie («Empaquetados 4»). */
  pie: { k: string; v: string | number }[]
}

/** Lo más alto que puede ocupar un renglón (nombre en dos renglones, posición, dos marcas): no se parte. */
const RENGLON_MAX = 24

/**
 * Dónde va cada cosa y cuánto mide el papel, sin jsPDF (testeable). `partir` corta a 72 mm: para el ancho del producto
 * (más angosto) se le pide el corte con la letra agrandada en la misma proporción.
 */
export function armarRollo(papel: PapelRollo, ahoraMs: number, partir: Medidor): Pagina<OpCasilla | OpEn>[] {
  const paginas: { ops: Op[]; alto: number }[] = []
  let ops: Op[] = []
  let y = M
  const total = papel.filas.reduce((s, f) => s + f.cant, 0)
  /** El renglón «Parte N de T» de cada parte: el total se sabe al final. */
  const partes: { txt: string }[] = []

  const escribir = (txt: string, tam: number, bold: boolean, gris?: number) => {
    for (const l of partir(txt, tam, bold)) {
      ops.push({ k: 'txt', txt: l, y, tam, bold, align: 'izq', gris })
      y += tam * 0.38
    }
  }
  /** Un texto en la columna del producto, cortado a su ancho. */
  const enProducto = (txt: string, tam: number, bold: boolean, gris?: number) => {
    for (const l of partir(txt, (tam * ANCHO) / ANCHO_PRODUCTO, bold)) {
      ops.push({ k: 'en', x: X_PRODUCTO, txt: l, y, tam, bold, gris })
      y += tam * 0.38
    }
  }
  const regla = () => {
    y += 1.5
    ops.push({ k: 'regla', y })
    y += 2.5
  }
  const encabezadoParte = () => {
    const op = { k: 'txt' as const, txt: '', y, tam: 9, bold: true, align: 'izq' as const }
    ops.push(op)
    partes.push(op)
    y += 9 * 0.38
  }
  const columnas = () => {
    ops.push({ k: 'txt', txt: 'Cantidad · Producto', y, tam: 8, bold: true, align: 'izq', gris: 90 })
    ops.push({ k: 'txt', txt: 'Listo', y, tam: 8, bold: true, align: 'der', gris: 90 })
    y += 3.5
  }
  /** Si lo que viene (`mm`) no entra en lo que queda de esta parte, la cierra y abre la siguiente. */
  const lugar = (mm: number) => {
    // 5 mm de reserva para el «Sigue en el próximo papel.»
    if (y + mm <= ALTO_MAX - COLA - 5) return false
    y += 1.5
    escribir('Sigue en el próximo papel.', 9, true, 90)
    paginas.push({ ops, alto: Math.max(MIN, y + COLA) })
    ops = []
    y = M
    escribir(`${papel.titulo} (sigue)`, 11, true)
    encabezadoParte()
    regla()
    columnas()
    return true
  }

  escribir(papel.titulo, 13, true)
  escribir(selloDeImpresion(ahoraMs), 9, false, 90)
  encabezadoParte()
  y += 0.5
  escribir(`${total} ${total === 1 ? 'producto' : 'productos'} · ${papel.filas.length} ${papel.filas.length === 1 ? 'renglón' : 'renglones'}`, 10, true)
  regla()
  columnas()

  papel.filas.forEach((f, i) => {
    // El primero de una parte nueva no lleva regla arriba: ya tiene los títulos encima.
    if (!lugar(RENGLON_MAX) && i > 0) {
      y += 0.8
      ops.push({ k: 'regla', y })
      y += 2.4
    }
    // A la izquierda la cantidad, grande; a la derecha la casilla, a la altura del producto.
    ops.push({ k: 'en', x: M, y: y - 0.4, txt: String(f.cant), tam: 16, bold: true })
    ops.push({ k: 'casilla', y: y + 0.2 })
    enProducto(f.nombre, 11, true)
    y += 0.4
    enProducto([f.posicion, f.sku || '(sin SKU)'].filter(Boolean).join(' · '), 9, false)
    for (const m of f.marcas) enProducto(`» ${m}`, 9, true)
    // La cantidad mide más que un renglón corto: el siguiente no la pisa.
    y = Math.max(y, ops.filter((o) => o.k === 'en' && o.x === M).at(-1)!.y + 7)
  })

  lugar(15 + papel.pie.length * 4)
  regla()
  for (const p of papel.pie) {
    ops.push({ k: 'txt', txt: p.k, y, tam: 10, bold: false, align: 'izq' })
    ops.push({ k: 'txt', txt: String(p.v), y, tam: 10, bold: true, align: 'der' })
    y += 10 * 0.38 + 0.6
  }
  y += 2
  escribir('Preparó: ______________________', 10, false)

  paginas.push({ ops, alto: Math.max(MIN, y + COLA) })
  // Con una sola parte el renglón queda vacío (no se dibuja nada); con más, dice cuál es.
  if (paginas.length > 1) partes.forEach((p, i) => (p.txt = `Parte ${i + 1} de ${paginas.length}`))
  for (const pag of paginas) pag.ops = pag.ops.filter((o) => !(o.k === 'txt' && !o.txt))
  return paginas
}

export function pintarRollo(pdf: Pdf, op: OpCasilla | OpEn): boolean {
  if (op.k === 'casilla') {
    pdf.setDrawColor(0, 0, 0)
    pdf.setLineWidth(0.3)
    pdf.rect(X_CASILLA, op.y, CASILLA, CASILLA)
    return true
  }
  if (op.k === 'en') {
    pdf.setFont('helvetica', op.bold ? 'bold' : 'normal')
    pdf.setFontSize(op.tam)
    if (op.gris != null) pdf.setTextColor(op.gris, op.gris, op.gris)
    pdf.text(op.txt, op.x, op.y, { baseline: 'top' })
    if (op.gris != null) pdf.setTextColor(0, 0, 0)
    return true
  }
  return false
}

export async function imprimirRollo(papel: PapelRollo, ahoraMs = Date.now()): Promise<void> {
  const rollo = await abrirRollo()
  imprimirPdf(rollo.documento<OpCasilla | OpEn>(armarRollo(papel, ahoraMs, rollo.medir), pintarRollo))
}
