/**
 * Dibujo e impresión de los PDF de etiquetas. Cliente-only: usa jsPDF + JsBarcode
 * (canvas). Port BYTE-FIEL de _etiBuildPdf/_etiDrawFP/_etiPrint/_libreBuildPdf
 * (index.html:6826-7208) — la geometría de la etiqueta (5×2,5 cm, Code 128) sale en
 * una Zebra real, así que las medidas se copian tal cual, no se "mejoran".
 *
 * jsPDF y JsBarcode entran por import dinámico (como el resto de los PDF del proyecto,
 * ver lib/sesionfotos/pdf.ts): son de cliente y el bundle no los sube hasta imprimir.
 */

import { tituloEtiquetaPedido } from '@/lib/reposicion/paraPedido'
import type { LabelItem, LineaEtiqueta, ModoEtiqueta, Promo, VarianteEti } from './tipos'
import { claveDe, PREFIJO_ESTANTE } from '../ubicaciones-local/core.core.js'

const FP_FS: Record<string, number> = { titulo: 11, subtitulo: 9, normal: 8, chico: 6.5 }

export type CtxEtiqueta = {
  precioDe: (v: VarianteEti) => number
  promoDe: (v: VarianteEti) => Promo | null
  fpLines: LineaEtiqueta[]
  /**
   * Qué etiqueta le toca a ESTA prenda, cuando no es la misma para todo el lote.
   *
   * 🔑 **Lo pide la cola de reetiquetado, que mezcla dos casos por naturaleza.** El día que se
   * levanta un sale, los productos vuelven a precio de lista y su etiqueta es la de precio, sin
   * tachado; los que entran a una promo nueva llevan la de precio rebajado. Imprimir todo el lote
   * con un modo solo pondría un «antes» que no existe, o se comería el que sí.
   *
   * Sin esto puesto manda `modo`, que es el caso de las cuatro pestañas de siempre. No toca la
   * geometría: elige entre los dibujos que ya están.
   */
  modoDe?: (v: VarianteEti) => ModoEtiqueta
  /**
   * El rótulo de una CAMPAÑA sobre la etiqueta de precio rebajado (Cyber de Zattia, 30-oct-2026):
   * el nombre comercial chico a la izquierda y las condiciones («EFT/TRANSF») debajo del precio
   * nuevo. Sin esto puesto, la de precio rebajado sale exactamente como siempre (la cinta de
   * `tests/etiquetas-pdf.test.ts`).
   */
  rotuloPromo?: { izq: string; bajoPrecio: string }
  /**
   * El rótulo POR PRENDA: «Para reetiquetar» mezcla campañas, y cada prenda lleva el de la suya
   * (Bruno, 10-nov-2026: la cola imprime «OFERTAS» como «Precio de campaña»). Manda sobre
   * `rotuloPromo`; `null` = sin rótulo, la de precio rebajado de siempre.
   */
  rotuloPromoDe?: (v: VarianteEti) => { izq: string; bajoPrecio: string } | null
  /**
   * Los renglones de la de formas de pago de ESTA prenda (la que va justo antes), cuando ⛔ son los
   * de la compu: «Para reetiquetar» los saca de la Caja (Bruno, 10-nov-2026, `fpCaja.core.js`).
   * `null` = la de la compu. ⛔ Toca la geometría: elige el texto, el dibujo es `drawFP`.
   */
  fpDe?: (v: VarianteEti) => LineaEtiqueta[] | null
}

const fmt = (n: number) => '$' + Math.round(n).toLocaleString('es-AR')

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Pdf = any

/** Dibuja la etiqueta de formas de pago centrada. Port de _etiDrawFP. */
function drawFP(pdf: Pdf, W: number, Hh: number, M: number, CX: number, fpLines: LineaEtiqueta[]) {
  const lines = fpLines.filter((l) => (l.texto || '').trim())
  if (!lines.length) return
  const gap = 0.8
  const ops = lines.map((l, idx) => {
    pdf.setFont('helvetica', l.bold ? 'bold' : 'normal')
    const fs = FP_FS[l.tam] || FP_FS.normal
    pdf.setFontSize(fs)
    const w = pdf.splitTextToSize(l.texto, W - M * 2)
    return { w, fs, bold: l.bold, h: w.length * (fs * 0.42), gap: idx ? gap : 0 }
  })
  const total = ops.reduce((s: number, o: { gap: number; h: number }) => s + o.gap + o.h, 0)
  let y = Math.max(1.2, (Hh - total) / 2)
  ops.forEach((o: { w: string[]; fs: number; bold: boolean; h: number; gap: number }) => {
    y += o.gap
    pdf.setFont('helvetica', o.bold ? 'bold' : 'normal')
    pdf.setFontSize(o.fs)
    pdf.text(o.w, CX, y, { align: 'center', baseline: 'top' })
    y += o.h
  })
}


/**
 * El cuerpo común de las etiquetas con código de barras: **nombre → variante → barras → SKU**,
 * centrado vertical, con un encabezado opcional arriba (el precio, o el precio tachado + el nuevo).
 *
 * ⚠️ **La geometría no se toca.** Los números salen del port byte-fiel del legacy y se imprimen en
 * una Zebra real; lo único que cambió al unificar es dónde están escritos. `tests/etiquetas-pdf.
 * test.ts` compara la cinta de órdenes de dibujo contra la de antes del refactor.
 *
 * ⚠️ **El `setFont` va ANTES del `splitTextToSize`**, y no es cosmético: en jsPDF el corte de línea
 * depende de la fuente activa, así que medir en normal y escribir en negrita parte el nombre en
 * otro lado.
 */
function dibujarCuerpo(pdf: Pdf, v: VarianteEti, barras: (y: number, h: number) => void, cfg: CuerpoEtiqueta) {
  const W = 50, Hh = 25, M = 2, CX = W / 2, margin = 1.3
  const enc = cfg.encabezado
  pdf.setFont('helvetica', cfg.nameBold ? 'bold' : 'normal')
  pdf.setFontSize(cfg.nameFS)
  const nom = pdf.splitTextToSize((v.name || '—').toUpperCase(), W - M * 2).slice(0, 2)
  const nameH = nom.length * cfg.nameLineH
  const encBlock = enc ? enc.alto + enc.gap : 0
  const sinSku = encBlock + nameH + cfg.gNameVar + cfg.varLineH + cfg.gVarBar
  // `skuSiEntra`: el SKU en texto se cae antes que la etiqueta se desborde (el código de barras ya lo
  // lleva adentro). Sólo lo pide la de campaña por prenda, que tiene el encabezado más alto.
  const conSku = !!v.sku && !(cfg.skuSiEntra && sinSku + cfg.gBarSku + cfg.skuLineH + 4.5 > Hh - 2 * margin)
  const skuBlock = conSku ? cfg.gBarSku + cfg.skuLineH : 0
  const nonBar = sinSku + skuBlock
  let barH = cfg.barH
  if (nonBar + barH > Hh - 2 * margin) barH = Math.max(4.5, Hh - 2 * margin - nonBar)
  let y = Math.max(margin, (Hh - (nonBar + barH)) / 2)

  if (enc) {
    enc.dibujar(y)
    y += enc.alto + enc.gap
    // El encabezado deja puesta su propia tipografía: el nombre la vuelve a fijar.
    pdf.setFont('helvetica', cfg.nameBold ? 'bold' : 'normal')
    pdf.setFontSize(cfg.nameFS)
  }
  pdf.text(nom, CX, y, { align: 'center', baseline: 'top' })
  y += nameH + cfg.gNameVar
  pdf.setFont('helvetica', 'normal')
  pdf.setFontSize(cfg.varFS)
  pdf.text(pdf.splitTextToSize(v.size || '—', W - M * 2).slice(0, 1), CX, y, { align: 'center', baseline: 'top' })
  y += cfg.varLineH + cfg.gVarBar
  barras(y, barH)
  y += barH
  if (conSku) {
    y += cfg.gBarSku
    pdf.setFont('helvetica', 'bold')
    pdf.setFontSize(cfg.skuFS)
    pdf.text(v.sku, CX, y, { align: 'center', baseline: 'top' })
  }
}

type CuerpoEtiqueta = {
  nameFS: number; varFS: number; skuFS: number
  nameLineH: number; varLineH: number; skuLineH: number
  gNameVar: number; gVarBar: number; gBarSku: number
  /** Alto que se le da a las barras si entra; se achica hasta 4,5 mm antes de desbordar. */
  barH: number
  nameBold?: boolean
  /** El SKU en texto se omite si no entra (ver `dibujarCuerpo`). */
  skuSiEntra?: boolean
  encabezado?: { alto: number; gap: number; dibujar: (y: number) => void } | null
}

/** Con encabezado de precio: la tipografía se achica para dejarle lugar. */
const CUERPO_CHICO: CuerpoEtiqueta = {
  nameFS: 8, varFS: 7.5, skuFS: 7.5,
  nameLineH: 2.9, varLineH: 2.7, skuLineH: 2.8,
  gNameVar: 0.4, gVarBar: 1.2, gBarSku: 1.0,
  barH: 5.5,
}

/** Sin precio: sobra alto, así que el nombre va en negrita y todo entra más grande. */
const CUERPO_GRANDE: CuerpoEtiqueta = {
  nameFS: 9.5, varFS: 8.5, skuFS: 9,
  nameLineH: 3.6, varLineH: 3.2, skuLineH: 3.4,
  gNameVar: 0.7, gVarBar: 1.8, gBarSku: 1.2,
  barH: 7,
  nameBold: true,
  encabezado: null,
}

/** Construye el PDF de etiquetas (5×2,5 cm) según el modo. Port de _etiBuildPdf. */
export async function buildEtiquetasPdf(labels: LabelItem[], modoLote: ModoEtiqueta, ctx: CtxEtiqueta): Promise<Pdf> {
  const { jsPDF } = await import('jspdf')
  const JsBarcode = (await import('jsbarcode')).default
  const W = 50, Hh = 25, M = 2, CX = W / 2
  const pdf = new jsPDF({ unit: 'mm', format: [W, Hh], orientation: 'landscape' })
  const bw = 44

  // La última prenda dibujada: la de formas de pago que la sigue es SUYA (`fpDe`).
  let ultima: VarianteEti | null = null
  labels.forEach((v, i) => {
    if (i > 0) pdf.addPage([W, Hh], 'landscape')
    if (!v) {
      pdf.setFillColor(90, 90, 90)
      pdf.circle(CX, Hh / 2, 0.4, 'F')
      return
    }
    pdf.setTextColor(0)
    if ('__fp' in v) {
      // Las de una prenda traen sus propios renglones (con SUS montos); las sueltas, las de la compu.
      drawFP(pdf, W, Hh, M, CX, v.lineas ?? (ctx.fpDe && ultima ? ctx.fpDe(ultima) : null) ?? ctx.fpLines)
      return
    }
    ultima = v
    // El modo del lote, salvo que el llamador decida prenda por prenda (ver `modoDe`).
    const modo = ctx.modoDe ? ctx.modoDe(v) : modoLote
    const barras = (y: number, h: number) => {
      try {
        const canvas = document.createElement('canvas')
        JsBarcode(canvas, String(v.barcode), { format: 'CODE128', displayValue: false, width: 2, height: 60, margin: 0 })
        pdf.addImage(canvas.toDataURL('image/png'), 'PNG', CX - bw / 2, y, bw, h)
      } catch {
        pdf.setFontSize(8)
        pdf.text(String(v.barcode), CX, y + h / 2, { align: 'center', baseline: 'middle' })
      }
    }

    if (modo === 'sku') {
      const txt = v.sku || ''
      pdf.setFont('helvetica', 'bold')
      let fs = 28
      pdf.setFontSize(fs)
      while (fs > 8 && pdf.getTextWidth(txt) > W - M * 2) {
        fs -= 1
        pdf.setFontSize(fs)
      }
      pdf.text(txt, CX, Hh / 2, { align: 'center', baseline: 'middle' })
      return
    }

    // Las tres etiquetas con código de barras son **el mismo cuerpo** —nombre, variante, barras y
    // SKU, centrado vertical— con otra tipografía y otro encabezado. Estaban escritas tres veces,
    // con constantes distintas cada una; acá se elige qué encabezado va y con qué cuerpo.
    const conPrecio = modo === 'loc'
    const precio = conPrecio ? ctx.precioDe(v) : 0
    const hasPrecio = conPrecio && precio > 0

    const rotulo = ctx.rotuloPromoDe ? ctx.rotuloPromoDe(v) : ctx.rotuloPromo
    if (modo === 'promo' && rotulo) {
      const pr = ctx.promoDe(v) || { normal: ctx.precioDe(v), promo: ctx.precioDe(v) }
      const { izq, bajoPrecio } = rotulo
      dibujarCuerpo(pdf, v, barras, {
        ...CUERPO_CHICO,
        skuSiEntra: true,
        encabezado: {
          alto: bajoPrecio ? 6.4 : 5.0,
          gap: 1.4,
          // Tres columnas: el nombre de la campaña chico, el de lista tachado y el nuevo grande. Sin
          // un de lista MAYOR al nuevo ⛔ se tacha nada: un «antes» igual al «ahora» miente.
          dibujar: (y) => {
            const midY = y + 2.5
            if (izq) {
              pdf.setFont('helvetica', 'bold')
              pdf.setFontSize(6)
              const l = pdf.splitTextToSize(izq.toUpperCase(), 12).slice(0, 2)
              pdf.text(l, 8, midY - (l.length - 1) * 1.15, { align: 'center', baseline: 'middle' })
            }
            if (pr.normal > pr.promo) {
              const oldTxt = fmt(pr.normal)
              pdf.setFont('helvetica', 'normal')
              pdf.setFontSize(8)
              pdf.setTextColor(120)
              pdf.text(oldTxt, 21.5, midY, { align: 'center', baseline: 'middle' })
              const ow = pdf.getTextWidth(oldTxt)
              pdf.setDrawColor(120)
              pdf.setLineWidth(0.35)
              pdf.line(21.5 - ow / 2 - 0.4, midY, 21.5 + ow / 2 + 0.4, midY)
              pdf.setTextColor(0)
              pdf.setDrawColor(0)
            }
            pdf.setFont('helvetica', 'bold')
            pdf.setFontSize(13.5)
            pdf.text(fmt(pr.promo), 37.5, midY, { align: 'center', baseline: 'middle' })
            if (bajoPrecio) {
              pdf.setFontSize(6)
              pdf.text(bajoPrecio.toUpperCase(), 37.5, y + 5.4, { align: 'center', baseline: 'middle' })
            }
          },
        },
      })
      return
    }

    if (modo === 'promo') {
      const pr = ctx.promoDe(v) || { normal: ctx.precioDe(v), promo: ctx.precioDe(v) }
      dibujarCuerpo(pdf, v, barras, {
        ...CUERPO_CHICO,
        encabezado: {
          alto: 5.0,
          gap: 2.0,
          // El precio viejo tachado a la izquierda y el nuevo, grande, a la derecha.
          dibujar: (y) => {
            const oldX = W * 0.3, newX = W * 0.7, midY = y + 5.0 / 2
            const oldTxt = fmt(pr.normal)
            pdf.setFont('helvetica', 'normal')
            pdf.setFontSize(8)
            pdf.setTextColor(120)
            pdf.text(oldTxt, oldX, midY, { align: 'center', baseline: 'middle' })
            const ow = pdf.getTextWidth(oldTxt)
            pdf.setDrawColor(120)
            pdf.setLineWidth(0.35)
            pdf.line(oldX - ow / 2 - 0.4, midY, oldX + ow / 2 + 0.4, midY)
            pdf.setTextColor(0)
            pdf.setDrawColor(0)
            pdf.setFont('helvetica', 'bold')
            pdf.setFontSize(13.5)
            pdf.text(fmt(pr.promo), newX, midY, { align: 'center', baseline: 'middle' })
          },
        },
      })
      return
    }

    if (hasPrecio) {
      dibujarCuerpo(pdf, v, barras, {
        ...CUERPO_CHICO,
        encabezado: {
          alto: 4.6,
          gap: 2.0,
          dibujar: (y) => {
            pdf.setFont('helvetica', 'bold')
            pdf.setFontSize(14)
            pdf.text('$ ' + Math.round(precio).toLocaleString('es-AR'), CX, y, { align: 'center', baseline: 'top' })
          },
        },
      })
      return
    }

    // Sin precio queda la etiqueta de información, que usa el alto de sobra para agrandar todo.
    // 🔴 Acá cae también la de precio con precio 0, en silencio; quien la frena antes de llegar es
    // `partirPorPrecio` en `core.ts`, que la parte y la nombra.
    dibujarCuerpo(pdf, v, barras, CUERPO_GRANDE)
  })
  return pdf
}

/**
 * Etiqueta libre (5×2,5 cm o 10×15 cm) con texto, código de barras y/o precio. Port de
 * _libreBuildPdf.
 *
 * 🔑 **Los bloques se apilan en el orden en que se empujan a `ops` y el conjunto se centra vertical**
 * ⇒ sumar algo DEBAJO del precio es empujar sus ops después del de `precio`, y ⛔ no una geometría
 * nueva. Eso es `lineasAbajo`, que nació para las condiciones de una feria: «EFECTIVO ·
 * TRANSFERENCIA» abajo del número.
 *
 * ⚠️ **`tamPrecio` se respeta tal cual y ⛔ no se clampea al alto de la etiqueta.** Con el título,
 * el precio grande y dos renglones abajo, el conjunto puede pasarse de los 25 mm y salir cortado. El
 * freno ⛔ no es una cuenta escondida: es la **previa**, que dibuja este mismo PDF y se ve.
 *
 * 📌 Los dos campos son opcionales y vacíos por default ⇒ una llamada vieja dibuja **exactamente lo
 * mismo** (lo ata la cinta de `tests/etiquetas-pdf.test.ts`).
 */
export async function buildLibrePdf(cfg: { grande: boolean; copias: number; barcode: string; precio: number | null; lineas: LineaEtiqueta[]; lineasAbajo?: LineaEtiqueta[]; tamPrecio?: number }): Promise<Pdf | null> {
  const { jsPDF } = await import('jspdf')
  const JsBarcode = (await import('jsbarcode')).default
  const { grande } = cfg
  const W = grande ? 100 : 50, Hh = grande ? 150 : 25
  const M = grande ? 7 : 2.5, CX = W / 2
  const FS = grande
    ? { titulo: 26, subtitulo: 19, normal: 14, chico: 11, precio: 44 }
    : { titulo: 12, subtitulo: 10, normal: 8.5, chico: 7, precio: 15 }
  const barH = grande ? 20 : 7, barW = grande ? 80 : 44
  const copias = Math.max(1, cfg.copias || 1)
  const barcode = (cfg.barcode || '').trim()
  const precio = cfg.precio
  const lineas = cfg.lineas.filter((l) => (l.texto || '').trim())
  const lineasAbajo = (cfg.lineasAbajo || []).filter((l) => (l.texto || '').trim())
  // El cuerpo del precio se puede pisar desde la campaña. Acotado a algo dibujable: por debajo de 6
  // no se lee y por arriba del doble del default no entra ni solo.
  const fsPrecio = Math.max(6, Math.min(FS.precio * 2, Number(cfg.tamPrecio) || FS.precio))
  if (!lineas.length && !lineasAbajo.length && !barcode && precio == null) return null

  const orient = grande ? 'portrait' : 'landscape'
  const pdf = new jsPDF({ unit: 'mm', format: [W, Hh], orientation: orient })
  const textGap = grande ? 2 : 0.8
  const ops: { type: 'text' | 'barcode' | 'precio'; wrapped?: string[]; fs?: number; bold?: boolean; h: number; gap: number }[] = []
  lineas.forEach((l) => {
    pdf.setFont('helvetica', l.bold ? 'bold' : 'normal')
    const fs = (FS as Record<string, number>)[l.tam] || FS.normal
    pdf.setFontSize(fs)
    const wrapped = pdf.splitTextToSize(l.texto, W - M * 2)
    ops.push({ type: 'text', wrapped, fs, bold: l.bold, h: wrapped.length * (fs * 0.42), gap: ops.length ? textGap : 0 })
  })
  if (barcode) ops.push({ type: 'barcode', h: barH, gap: ops.length ? (grande ? 4 : 1.2) : 0 })
  if (precio != null && !isNaN(precio)) ops.push({ type: 'precio', h: fsPrecio * 0.42, fs: fsPrecio, gap: ops.length ? (grande ? 5 : 1.0) : 0 })
  // Lo que va DEBAJO del precio. Mismo dibujo que las de arriba: lo único que cambia es el lugar en
  // la pila, que es lo que decide dónde caen.
  lineasAbajo.forEach((l) => {
    pdf.setFont('helvetica', l.bold ? 'bold' : 'normal')
    const fs = (FS as Record<string, number>)[l.tam] || FS.normal
    pdf.setFontSize(fs)
    const wrapped = pdf.splitTextToSize(l.texto, W - M * 2)
    ops.push({ type: 'text', wrapped, fs, bold: l.bold, h: wrapped.length * (fs * 0.42), gap: ops.length ? textGap : 0 })
  })
  const totalH = ops.reduce((s, o) => s + o.gap + o.h, 0)

  for (let c = 0; c < copias; c++) {
    if (c > 0) pdf.addPage([W, Hh], orient)
    pdf.setTextColor(0)
    let y = Math.max(M, (Hh - totalH) / 2)
    ops.forEach((o) => {
      y += o.gap
      if (o.type === 'text') {
        pdf.setFont('helvetica', o.bold ? 'bold' : 'normal')
        pdf.setFontSize(o.fs!)
        pdf.text(o.wrapped!, CX, y, { align: 'center', baseline: 'top' })
      } else if (o.type === 'barcode') {
        try {
          const canvas = document.createElement('canvas')
          JsBarcode(canvas, barcode, { format: 'CODE128', displayValue: true, fontSize: 26, width: 2, height: 60, margin: 0 })
          pdf.addImage(canvas.toDataURL('image/png'), 'PNG', CX - barW / 2, y, barW, barH)
        } catch {
          pdf.setFont('helvetica', 'normal')
          pdf.setFontSize(FS.normal)
          pdf.text(barcode, CX, y, { align: 'center', baseline: 'top' })
        }
      } else if (o.type === 'precio') {
        pdf.setFont('helvetica', 'bold')
        pdf.setFontSize(o.fs!)
        pdf.text('$ ' + (precio as number).toLocaleString('es-AR'), CX, y, { align: 'center', baseline: 'top' })
      }
      y += o.h
    })
  }
  return pdf
}

/** La etiqueta de un pedido (5 × 2,5 cm) para la bolsa: el número enorme, el producto y el talle (Darío, 15-dic-2026). */
export async function buildPedidoPdf(p: { /** El del pedido, o «CB-1001» (un cambio con envío). */ numero: number | string; name: string; size: string }): Promise<Pdf> {
  const { jsPDF } = await import('jspdf')
  const W = 50, Hh = 25, M = 2.5, ancho = W - M * 2
  const pdf = new jsPDF({ unit: 'mm', format: [W, Hh], orientation: 'landscape' })
  pdf.setTextColor(0)
  const { titulo, nota } = tituloEtiquetaPedido(p.numero)
  pdf.setFont('helvetica', 'bold')
  // Con nota («Retira en el local») son cuatro renglones: todo sube y se achica apenas para que el talle entre.
  const y = nota ? { fs: 17, titulo: 2, cuerpo: 9, nombre: 12.6, talle: 20 } : { fs: 19, titulo: 3, cuerpo: 9.5, nombre: 11.5, talle: 19.6 }
  let fs = y.fs
  pdf.setFontSize(fs)
  while (fs > 10 && pdf.getTextWidth(titulo) > ancho) pdf.setFontSize(--fs)
  pdf.text(titulo, M, y.titulo, { baseline: 'top' })
  if (nota) {
    pdf.setFontSize(10)
    pdf.text(nota, M, 8.4, { baseline: 'top' })
  }
  pdf.setFontSize(y.cuerpo)
  pdf.text(pdf.splitTextToSize((p.name || '—').toUpperCase(), ancho).slice(0, 2), M, y.nombre, { baseline: 'top' })
  if (p.size) {
    pdf.setFont('helvetica', 'normal')
    pdf.setFontSize(y.cuerpo)
    pdf.text(pdf.splitTextToSize(p.size, ancho).slice(0, 1), M, y.talle, { baseline: 'top' })
  }
  return pdf
}

/**
 * La etiqueta de ubicación de una funda para la pared de BDI (5 × 2,5 cm): el lugar enorme, la funda y el celular (Bruno, 23-dic-2026:
 * «tienen que imprimir la etiqueta de ubicacion para saber»). Los mismos márgenes que la de pedido.
 */
export async function buildUbicacionPdf(p: { lugar: string; name: string; size: string }): Promise<Pdf> {
  const { jsPDF } = await import('jspdf')
  const W = 50, Hh = 25, M = 2.5, ancho = W - M * 2
  const pdf = new jsPDF({ unit: 'mm', format: [W, Hh], orientation: 'landscape' })
  pdf.setTextColor(0)
  pdf.setFont('helvetica', 'bold')
  pdf.setFontSize(30)
  pdf.text(p.lugar, M, 2.2, { baseline: 'top' })
  pdf.setFontSize(9)
  // Un renglón: el nombre corto dice qué es, y lo que identifica el lugar es el número.
  pdf.text(pdf.splitTextToSize((p.name || '—').toUpperCase(), ancho).slice(0, 1), M, 14.6, { baseline: 'top' })
  pdf.setFont('helvetica', 'normal')
  pdf.text(pdf.splitTextToSize(p.size || '—', ancho).slice(0, 1), M, 19.2, { baseline: 'top' })
  return pdf
}

/**
 * Manda el PDF a imprimir sin abrir pestaña: lo carga en un iframe oculto y dispara
 * el diálogo de impresión (autoPrint). Port de _etiPrint.
 */
export function imprimirPdf(pdf: Pdf, marco = 'eti-print-frame') {
  pdf.autoPrint()
  const url = pdf.output('bloburl')
  // `marco`: un iframe por orden de impresión. Dos PDF seguidos en el MISMO iframe ⇒ el segundo pisa al
  // primero y sale uno solo (el regalo de la Caja manda dos, 13-oct).
  let f = document.getElementById(marco) as HTMLIFrameElement | null
  if (!f) {
    f = document.createElement('iframe')
    f.id = marco
    Object.assign(f.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' })
    document.body.appendChild(f)
  }
  f.src = url
}

// ── La etiqueta de bolsa: 10 × 15 cm con los SKU de un producto ──

/**
 * Geometría de la etiqueta grande.
 *
 * 🔑 **Acá manda el SKU y el nombre es el pie.** El depósito se ordena **por SKU** (Bruno,
 * 3-sep-2026): el número es lo que se busca de lejos y el nombre del producto sólo confirma que la
 * bolsa es la correcta. Por eso el SKU arranca enorme y se achica hasta entrar, y el nombre tiene un
 * cuerpo fijo y chico abajo de todo.
 *
 * ⚠️ **No es la geometría de la Zebra de 5 × 2,5.** Aquélla es un port byte-fiel y no se toca; ésta
 * nació acá y se puede ajustar mirando el diff de la cinta de `tests/etiquetas-pdf.test.ts`.
 */
const BOLSA = {
  W: 100,
  Hh: 150,
  M: 8,
  /** El SKU arranca así de grande y baja de a un punto hasta entrar a lo alto y a lo ancho. */
  fsMax: 46,
  fsMin: 15,
  /** El color, abajo de su SKU: dice cuál de las bolsas es, no se busca por él. */
  ratioVar: 0.42,
  fsVarMin: 8,
  gapSkuVar: 1.2,
  gapBloques: 4,
  /** El pie con el nombre del producto: cuerpo fijo, y el aire que lo separa de los SKU. */
  fsPie: 11,
  gapPie: 5,
  /**
   * El ancho de las barras de la CLAVE (`dibujarBolsaClave`): es lo que lee el lector en «Ubicaciones
   * depósito». Anchas a propósito: la bolsa es esmerilada y se escanea apilada.
   */
  barW: 84,
}

/**
 * Cuántos SKU entran en una etiqueta antes de que el número deje de leerse de lejos: de ahí en más
 * el producto pasa a una segunda etiqueta en vez de amontonarlos. Con seis el cuerpo no baja de ~27
 * puntos, que es lo que se lee parado frente al estante.
 */
export const SKU_POR_BOLSA = 6

/** La de código de producto (`dibujarBolsaClave`): barras altas pegadas al código y el nombre legible. */
const BOLSA_CLAVE = { barH: 28, gapCodigo: 6, gapNombre: 8, fsNombre: 18 }

/**
 * Cómo se reparten los SKU de un producto en varias etiquetas: **parejo, no llenando la primera**.
 *
 * 🔴 Cortando de a seis, diez colores daban una etiqueta apretadísima y otra con dos SKU enormes —
 * la misma bolsa con dos etiquetas que no se parecen en nada. Repartidos, las dos salen de cinco y
 * con el mismo cuerpo.
 */
export function repartirSku<T>(vs: T[], tope = SKU_POR_BOLSA): T[][] {
  if (vs.length <= tope) return vs.length ? [vs] : []
  const hojas = Math.ceil(vs.length / tope)
  const porHoja = Math.ceil(vs.length / hojas)
  const out: T[][] = []
  for (let i = 0; i < vs.length; i += porHoja) out.push(vs.slice(i, i + porHoja))
  return out
}

/** Una bolsa del depósito: un producto y los SKU que van pegados en ella. */
export type BolsaSku = { producto: string; variantes: VarianteEti[] }

/**
 * Los SKU de una bolsa, partidos por producto según la regla del depósito (`claveDe`), en el orden
 * en que llegaron.
 *
 * 🔑 **Una etiqueta lleva UNA sola clave en las barras**, porque escanearla dice «esta bolsa es de
 * este producto». Las hermanas salen del producto de Gestión Nube (`pid`), y ahí a veces conviven
 * SKU de bases distintas: juntarlos en una hoja dejaría barras que mienten sobre la mitad de la bolsa.
 */
export function partirPorClave(vs: VarianteEti[]): VarianteEti[][] {
  const grupos = new Map<string, VarianteEti[]>()
  for (const v of vs) {
    const k = claveDe(v.sku)
    grupos.set(k, [...(grupos.get(k) || []), v])
  }
  return [...grupos.values()]
}

/** Alto en mm de la tira de SKU con un cuerpo dado. Una variante sin color no gasta su renglón. */
function altoBloques(vs: VarianteEti[], fs: number): number {
  const fsVar = Math.max(BOLSA.fsVarMin, fs * BOLSA.ratioVar)
  let alto = 0
  vs.forEach((v, i) => {
    if (i) alto += BOLSA.gapBloques
    alto += fs * 0.42
    if ((v.size || '').trim()) alto += BOLSA.gapSkuVar + fsVar * 0.42
  })
  return alto
}

/** El SKU más ancho con ese cuerpo. ⚠️ Deja puesta la tipografía: quien llama la vuelve a fijar. */
function anchoMayor(pdf: Pdf, vs: VarianteEti[], fs: number): number {
  pdf.setFont('helvetica', 'bold')
  pdf.setFontSize(fs)
  return vs.reduce((m: number, v) => Math.max(m, pdf.getTextWidth(v.sku || '')), 0)
}

/**
 * La etiqueta de bolsa con el CÓDIGO DE PRODUCTO (Zattia): código · barras · nombre, de arriba abajo y
 * centrado a lo alto.
 *
 * 🔑 **Ni colores ni SKU** (Bruno, 6-oct-2026): la mayoría de las bolsas mezcla colores y se rearma, y
 * la ubicación es por producto. 🔑 **Las barras van pegadas al código y altas**: el lector se apunta
 * adonde se mira, la altura es lo que perdona el lector torcido y la bolsa arrugada, y el borde de abajo
 * es el que se dobla. 🔑 **El nombre se lee sin acercarse** —en 11 puntos no—, pero es lo último: sólo
 * confirma que la bolsa es la correcta.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function dibujarBolsaClave(pdf: Pdf, producto: string, clave: string, JsBarcode: any) {
  const { W, Hh, M } = BOLSA
  const CX = W / 2
  const ancho = W - M * 2
  const { barH, gapCodigo, gapNombre, fsNombre } = BOLSA_CLAVE

  pdf.setFont('helvetica', 'bold')
  let fs = BOLSA.fsMax
  const anchoCon = (n: number) => {
    pdf.setFontSize(n)
    return pdf.getTextWidth(clave)
  }
  while (fs > BOLSA.fsMin && anchoCon(fs) > ancho) fs -= 1
  pdf.setFontSize(fsNombre)
  const nombre = pdf.splitTextToSize((producto || '—').toUpperCase(), ancho).slice(0, 2)
  const altoCodigo = fs * 0.42
  const altoNombre = nombre.length * (fsNombre * 0.42)
  const alto = altoCodigo + gapCodigo + barH + gapNombre + altoNombre
  let y = Math.max(M, (Hh - alto) / 2)

  pdf.setTextColor(0)
  pdf.setFont('helvetica', 'bold')
  pdf.setFontSize(fs)
  pdf.text(clave, CX, y, { align: 'center', baseline: 'top' })
  y += altoCodigo + gapCodigo
  try {
    const canvas = document.createElement('canvas')
    JsBarcode(canvas, clave, { format: 'CODE128', displayValue: false, width: 2, height: 60, margin: 0 })
    pdf.addImage(canvas.toDataURL('image/png'), 'PNG', CX - BOLSA.barW / 2, y, BOLSA.barW, barH)
  } catch {
    // Sin barras la etiqueta igual dice el código arriba: el hueco queda, el producto no se pierde.
  }
  y += barH + gapNombre
  pdf.setFont('helvetica', 'bold')
  pdf.setFontSize(fsNombre)
  pdf.text(nombre, CX, y, { align: 'center', baseline: 'top' })
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function dibujarBolsa(pdf: Pdf, bolsa: BolsaSku, JsBarcode: any | null) {
  const { W, Hh, M } = BOLSA
  const CX = W / 2
  const ancho = W - M * 2
  // Con barras, la hoja ya viene partida por clave (`partirPorClave`): la de la primera es la de todas.
  const barras = JsBarcode ? claveDe(bolsa.variantes[0]?.sku) || null : null
  if (barras) return dibujarBolsaClave(pdf, bolsa.producto, barras, JsBarcode)
  const vs = bolsa.variantes

  // El pie se mide PRIMERO: el lugar que ocupa es el que los SKU no tienen, y son ellos los que se
  // achican. Al revés, un nombre de dos renglones les comía el borde de abajo sin avisar.
  pdf.setFont('helvetica', 'normal')
  pdf.setFontSize(BOLSA.fsPie)
  const pie = pdf.splitTextToSize((bolsa.producto || '—').toUpperCase(), ancho).slice(0, 2)
  const altoPie = pie.length * (BOLSA.fsPie * 0.42) + BOLSA.gapPie
  const disponible = Hh - M * 2 - altoPie

  let fs = BOLSA.fsMax
  while (fs > BOLSA.fsMin && (altoBloques(vs, fs) > disponible || anchoMayor(pdf, vs, fs) > ancho)) fs -= 1
  const fsVar = Math.max(BOLSA.fsVarMin, fs * BOLSA.ratioVar)

  let y = M + Math.max(0, (disponible - altoBloques(vs, fs)) / 2)
  vs.forEach((v, i) => {
    if (i) y += BOLSA.gapBloques
    pdf.setTextColor(0)
    pdf.setFont('helvetica', 'bold')
    pdf.setFontSize(fs)
    pdf.text(v.sku || '', CX, y, { align: 'center', baseline: 'top' })
    y += fs * 0.42
    const variante = (v.size || '').trim()
    if (variante) {
      y += BOLSA.gapSkuVar
      pdf.setTextColor(90)
      pdf.setFont('helvetica', 'normal')
      pdf.setFontSize(fsVar)
      pdf.text(pdf.splitTextToSize(variante, ancho).slice(0, 1), CX, y, { align: 'center', baseline: 'top' })
      y += fsVar * 0.42
    }
  })

  const yPie = Hh - M - pie.length * (BOLSA.fsPie * 0.42)
  pdf.setDrawColor(170)
  pdf.setLineWidth(0.3)
  pdf.line(M, yPie - BOLSA.gapPie / 2, W - M, yPie - BOLSA.gapPie / 2)
  pdf.setTextColor(90)
  pdf.setFont('helvetica', 'normal')
  pdf.setFontSize(BOLSA.fsPie)
  pdf.text(pie, CX, yPie, { align: 'center', baseline: 'top' })
}

/**
 * El PDF de las etiquetas de bolsa (10 × 15 cm): una hoja por bolsa, con sus SKU grandes y el
 * nombre del producto al pie.
 *
 * 🔑 **Una bolsa puede llevar varios SKU.** Es toda la razón del tamaño grande: los cuatro colores
 * de un producto van juntos y en 5 × 2,5 no entran.
 *
 * ⚠️ **Una variante sin SKU no entra**, porque no habría nada que imprimir; una bolsa que se queda
 * sin ninguna se saltea entera. Con todas vacías devuelve `null` en vez de un PDF en blanco, que es
 * lo que se manda a la impresora sin que nadie se entere.
 *
 * 🔑 **`conClave`: las barras de «Ubicaciones depósito»** (sólo Zattia, que es donde existe ese
 * depósito). Pone la clave del producto en barras arriba del pie y parte las hojas por clave. Apagado
 * dibuja lo de siempre: en BDI 3 productos de 152 juntan dos bases de SKU y se partirían sin motivo.
 */
export async function buildSkuGrandePdf(bolsas: BolsaSku[], opts: { conClave?: boolean } = {}): Promise<Pdf | null> {
  const { jsPDF } = await import('jspdf')
  const JsBarcode = opts.conClave ? (await import('jsbarcode')).default : null
  const { W, Hh } = BOLSA
  const hojas: BolsaSku[] = []
  for (const b of bolsas || []) {
    const conSku = (b.variantes || []).filter((v) => (v.sku || '').trim())
    // Con clave sale UNA hoja por producto: la etiqueta dice el código, ⛔ no los colores, así que
    // repartir los SKU en tandas daría dos etiquetas idénticas para la misma bolsa.
    if (opts.conClave) for (const producto of partirPorClave(conSku)) hojas.push({ producto: b.producto, variantes: producto })
    else for (const tanda of repartirSku(conSku)) hojas.push({ producto: b.producto, variantes: tanda })
  }
  if (!hojas.length) return null
  const pdf = new jsPDF({ unit: 'mm', format: [W, Hh], orientation: 'portrait' })
  hojas.forEach((hoja, i) => {
    if (i > 0) pdf.addPage([W, Hh], 'portrait')
    dibujarBolsa(pdf, hoja, JsBarcode)
  })
  return pdf
}

// ── La etiqueta de estante: 10 × 15 cm con el nombre enorme y `EST-…` en barras ──

const ESTANTE = { W: 100, Hh: 150, M: 8, fsRotulo: 16, fsNombre: 120, fsNombreMin: 40, barW: 84, barH: 26, gap: 8 }

/**
 * Las etiquetas de estante de «Ubicaciones depósito»: una hoja por estante, con «ESTANTE» arriba,
 * el nombre enorme (se lee desde la puerta) y las barras `EST-A1`, que es lo que le dice al lector
 * «lo que sigue va en este estante».
 *
 * 📌 Los nombres llegan ya validados (`nombresDeEstantes`). Sin ninguno devuelve `null`, igual que
 * la etiqueta de bolsa: un PDF en blanco se manda a la impresora sin que nadie se entere.
 */
export async function buildEstantesPdf(nombres: string[]): Promise<Pdf | null> {
  const lista = (nombres || []).map((n) => String(n || '').trim().toUpperCase()).filter(Boolean)
  if (!lista.length) return null
  const { jsPDF } = await import('jspdf')
  const JsBarcode = (await import('jsbarcode')).default
  const { W, Hh, M } = ESTANTE
  const CX = W / 2
  const pdf = new jsPDF({ unit: 'mm', format: [W, Hh], orientation: 'portrait' })
  lista.forEach((nombre, i) => {
    if (i > 0) pdf.addPage([W, Hh], 'portrait')
    const codigo = PREFIJO_ESTANTE + nombre
    pdf.setTextColor(90)
    pdf.setFont('helvetica', 'normal')
    pdf.setFontSize(ESTANTE.fsRotulo)
    pdf.text('ESTANTE', CX, M, { align: 'center', baseline: 'top' })

    // El nombre arranca enorme y baja hasta entrar a lo ancho («A1» entra a 120; «REJA12», no).
    pdf.setTextColor(0)
    pdf.setFont('helvetica', 'bold')
    let fs = ESTANTE.fsNombre
    pdf.setFontSize(fs)
    while (fs > ESTANTE.fsNombreMin && pdf.getTextWidth(nombre) > W - M * 2) pdf.setFontSize((fs -= 4))
    const yBarras = Hh - M - ESTANTE.barH
    const arriba = M + ESTANTE.fsRotulo * 0.42
    const yNombre = arriba + Math.max(0, (yBarras - ESTANTE.gap - arriba - fs * 0.42) / 2)
    pdf.text(nombre, CX, yNombre, { align: 'center', baseline: 'top' })

    try {
      const canvas = document.createElement('canvas')
      JsBarcode(canvas, codigo, { format: 'CODE128', displayValue: true, fontSize: 22, width: 2, height: 60, margin: 0 })
      pdf.addImage(canvas.toDataURL('image/png'), 'PNG', CX - ESTANTE.barW / 2, yBarras, ESTANTE.barW, ESTANTE.barH)
    } catch {
      pdf.setFont('helvetica', 'normal')
      pdf.setFontSize(ESTANTE.fsRotulo)
      pdf.text(codigo, CX, yBarras, { align: 'center', baseline: 'top' })
    }
  })
  return pdf
}
