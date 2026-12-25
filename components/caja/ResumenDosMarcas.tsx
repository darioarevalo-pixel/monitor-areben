'use client'
/** El resumen del cobro con Zattia y Stunned juntas (`lib/caja/dos-marcas.core.js`): cada marca con SU cuenta y, abajo, lo que se cobra. */
import { Fragment, type ReactNode } from 'react'
import { ETIQUETA_LINEA } from '@/lib/lineas.core.js'
import { plata } from '@/lib/caja/ticket'
import { color, font, space, weight } from '@/components/ui/tokens'

type Parte = { linea: string; indices: number[] }
type Cobrada = Parte & { c: { aVenta: number; total: number; pagos: { porcentaje: number; descuento: number; redondeo: number }[] } }

export function ResumenDosMarcas({ partes, cobradas, total, renglones, subtotalDe }: {
  partes: Parte[]
  /** Con la forma de pago elegida; null antes. */
  cobradas: Cobrada[] | null
  total: number | null
  renglones: (linea: string) => ReactNode
  subtotalDe: (p: Parte) => number
}) {
  const linea = (izq: string, der: string, tinta: string = color.ink2, fuerte = false) => (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: space[2], color: tinta, fontWeight: fuerte ? weight.bold : undefined }}>
      <span>{izq}</span>
      <span style={{ fontVariantNumeric: 'tabular-nums' }}>{der}</span>
    </div>
  )
  return (
    <div style={{ display: 'grid', gap: space[3], fontSize: font.sm }}>
      {partes.map((p) => {
        const nombre = (ETIQUETA_LINEA as Record<string, string>)[p.linea] ?? p.linea
        const c = cobradas?.find((x) => x.linea === p.linea)?.c
        return (
          <section key={p.linea} aria-label={nombre} style={{ display: 'grid', gap: space[2], borderTop: `1px solid ${color.line}`, paddingTop: space[2] }}>
            <b style={{ fontSize: font.md, color: color.ink }}>{nombre}</b>
            {renglones(p.linea)}
            {c && c.aVenta > 0 && linea('Descuento en la venta', `−${plata(c.aVenta)}`, color.successInk)}
            {c?.pagos.map((x, i) => (
              <Fragment key={i}>
                {x.descuento > 0 && linea(`Descuento ${x.porcentaje}%`, `−${plata(x.descuento)}`, color.successInk)}
                {x.redondeo !== 0 && linea('Redondeo', `${x.redondeo > 0 ? '+' : '−'}${plata(Math.abs(x.redondeo))}`, color.mut)}
              </Fragment>
            ))}
            {linea(c ? `Total ${nombre}` : 'Subtotal', plata(c ? c.total : subtotalDe(p)), color.ink, true)}
          </section>
        )
      })}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', paddingTop: space[2], borderTop: `1px dashed ${color.line2}` }}>
        <span style={{ fontWeight: weight.heavy, fontSize: font.md, letterSpacing: '.05em', color: color.ink }}>Total</span>
        <strong style={{ fontSize: 32, fontWeight: weight.heavy, letterSpacing: '-.02em', lineHeight: 1, color: color.ink, fontVariantNumeric: 'tabular-nums' }}>{total != null ? plata(total) : '—'}</strong>
      </div>
    </div>
  )
}
