/**
 * «Imprimir lista» de Pendiente de exhibición, en 80 mm (Bruno, 26-dic): para ir a buscar todos juntos. Es para el LOCAL ⇒ ⛔ posición
 * ni orden, y ⛔ stock, como los papeles de Reposición.
 */
import { abrirRollo, ALTO_MAX, COLA, M, MIN, type Medidor, type OpBase, type Pagina } from '../rollo80'
import { imprimirPdf } from '../etiquetas/pdf'
import { fechaTicket } from './ticket'
import type { PendienteExhibicion } from './cliente'

const CASILLA = 4.5
type OpCasilla = { k: 'casilla'; y: number }
const SANGRIA = '      '

/** Dónde va cada cosa, sin jsPDF. Una lista larga va en partes de hasta `ALTO_MAX`, cortadas entre productos. */
export function armarListaExhibicion(xs: Pick<PendienteExhibicion, 'nombre' | 'talle' | 'sku'>[], ahoraMs: number, partir: Medidor): Pagina<OpCasilla>[] {
  const paginas: Pagina<OpCasilla>[] = []
  let ops: (OpBase | OpCasilla)[] = []
  let y = M
  const escribir = (txt: string, tam: number, bold: boolean, align: 'izq' | 'centro' = 'izq') => {
    for (const l of partir(txt, tam, bold)) { ops.push({ k: 'txt', txt: l, y, tam, bold, align }); y += tam * 0.42 }
  }
  const encabezado = () => { escribir('PENDIENTE DE EXHIBICIÓN', 13, true, 'centro'); escribir(fechaTicket(ahoraMs), 9, false, 'centro') }
  const cerrar = () => paginas.push({ ops, alto: Math.max(MIN, y + COLA) })
  encabezado()
  for (const p of xs) {
    if (y > ALTO_MAX - COLA - 20) { cerrar(); ops = []; y = M; encabezado() }
    y += 1.5; ops.push({ k: 'regla', y }); y += 2.5
    ops.push({ k: 'casilla', y: y - 0.3 })
    // La sangría es por renglón: el nombre que da la vuelta ⛔ queda debajo de la casilla.
    for (const l of partir(`${SANGRIA}${p.nombre}`, 10, true)) { ops.push({ k: 'txt', txt: SANGRIA + l.trimStart(), y, tam: 10, bold: true, align: 'izq' }); y += 4.2 }
    y += 0.6
    escribir(SANGRIA + [p.talle, p.sku].filter(Boolean).join(' · '), 10, false)
  }
  cerrar()
  return paginas
}

export async function imprimirListaExhibicion(xs: PendienteExhibicion[], ahoraMs: number) {
  const rollo = await abrirRollo()
  imprimirPdf(rollo.documento<OpCasilla>(armarListaExhibicion(xs, ahoraMs, rollo.medir), (pdf, op) => {
    if (op.k !== 'casilla') return false
    pdf.setLineWidth(0.3); pdf.setDrawColor(0, 0, 0)
    pdf.rect(M, op.y, CASILLA, CASILLA)
    return true
  }))
}
