/**
 * La etiqueta de bolsa en el rollo de 80 mm (Darío, 29-dic-2026): las bolsas del depósito del local tienen portaguía, así que
 * ⛔ hace falta adhesivo. La saca «Impresión rápida» de la Caja; la de 10 × 15 de Etiquetas ⛔ cambia.
 *
 * 🔑 Dice lo mismo que `dibujarBolsaClave` (`pdf.ts`): código de producto · barras · nombre. 🔴 Está armada para 80 mm: imprimir la
 * de 10 × 15 en este rollo la corta o la achica.
 */
import { abrirRollo, COLA, M, MIN, W, type Medidor, type OpBase, type Pagina } from '../rollo80'
import { claveDe, leerCodigo } from '../ubicaciones-local/core.core.js'
import type { VarianteEti } from './tipos'

type OpBarras = { k: 'barras'; codigo: string; y: number }
export type BolsaRollo = { clave: string; nombre: string }

const MM = 0.42
const FS_MAX = 46
const FS_MIN = 15
const FS_NOMBRE = 18
/** 64 y ⛔ los 72 útiles: el lector necesita blanco a los costados de las barras. */
const BAR_W = 64
const BAR_H = 26
const GAP = 5

/** La bolsa de una variante, o `null` si ⛔ tiene SKU (sin código de producto ⛔ hay qué escanear). */
export function bolsaDe(v: Pick<VarianteEti, 'name' | 'sku'>): BolsaRollo | null {
  const clave = claveDe(v.sku)
  return clave ? { clave, nombre: v.name } : null
}

/** Una por producto: la bolsa junta los colores. */
export function unaPorBolsa(vs: VarianteEti[]): VarianteEti[] {
  const vistas = new Set<string>()
  return vs.filter((v) => {
    const k = claveDe(v.sku)
    if (!k || vistas.has(k)) return false
    vistas.add(k)
    return true
  })
}

/** El producto de una etiqueta de bolsa escaneada (`RTO-0013`): así se reimprime la de una bolsa rota. */
export function varianteDeBolsa(vs: VarianteEti[], code: string): VarianteEti | null {
  const c = leerCodigo(code)
  return c.tipo === 'bolsa' && c.codigo === c.clave ? vs.find((v) => claveDe(v.sku) === c.clave) ?? null : null
}

/** Dónde va cada cosa, sin jsPDF. El código arranca enorme y baja hasta entrar en UN renglón. */
export function armarBolsa80({ clave, nombre }: BolsaRollo, partir: Medidor): Pagina<OpBarras> {
  let fs = FS_MAX
  while (fs > FS_MIN && partir(clave, fs, true).length > 1) fs -= 1
  const renglones = partir((nombre || '—').toUpperCase(), FS_NOMBRE, true).slice(0, 3)
  const altoNombre = renglones.length * (FS_NOMBRE * MM)
  const alto = fs * MM + GAP + BAR_H + GAP + altoNombre
  const hoja = Math.max(MIN, M + alto + COLA)
  let y = Math.max(M, (hoja - alto) / 2)
  const ops: (OpBase | OpBarras)[] = [{ k: 'txt', txt: clave, y, tam: fs, bold: true, align: 'centro' }]
  y += fs * MM + GAP
  ops.push({ k: 'barras', codigo: clave, y })
  y += BAR_H + GAP
  for (const txt of renglones) { ops.push({ k: 'txt', txt, y, tam: FS_NOMBRE, bold: true, align: 'centro' }); y += FS_NOMBRE * MM }
  return { ops, alto: hoja }
}

/** Una hoja por copia. */
export async function pdfBolsa80(b: BolsaRollo, copias: number) {
  const [rollo, { default: JsBarcode }] = await Promise.all([abrirRollo(), import('jsbarcode')])
  const pagina = armarBolsa80(b, rollo.medir)
  return rollo.documento<OpBarras>(Array.from({ length: copias }, () => pagina), (pdf, op) => {
    if (op.k !== 'barras') return false
    const canvas = document.createElement('canvas')
    JsBarcode(canvas, op.codigo, { format: 'CODE128', displayValue: false, width: 3, height: 70, margin: 0 })
    pdf.addImage(canvas.toDataURL('image/png'), 'PNG', (W - BAR_W) / 2, op.y, BAR_W, BAR_H)
    return true
  })
}
