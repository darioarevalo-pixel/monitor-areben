'use client'

/**
 * EL CIERRE QUE SE AJUSTA (Bruno 24-dic): la venta es de una caja ya cerrada y la corrección mueve efectivo ⇒ se ve el esperado y la
 * diferencia, antes y después, y al guardar se ajusta solo. ⛔ Aparece si la caja está abierta o el efectivo ⛔ cambia.
 */

import { color, font, space } from '@/components/ui'
import type { CierreDeVenta } from '@/lib/erp/cliente'
import { vistaDelAjuste } from '@/lib/erp/ajuste-cierre.core.js'
import { plata } from '@/lib/erp/ventas-lista.core.js'

const conSigno = (n: number) => (n ? `${n > 0 ? '+' : '−'} ${plata(Math.abs(n))}` : plata(0))
const tono = (n: number) => (n < 0 ? 'var(--mo-danger-ink)' : n > 0 ? 'var(--mo-warning-ink)' : 'var(--mo-success-ink)')

export function AjusteDeCaja({ cierre, efectivo }: { cierre: CierreDeVenta | null | undefined; /** El efectivo de la venta después de corregir. */ efectivo: number | null }) {
  const v = vistaDelAjuste(cierre, efectivo)
  if (!v) return null
  const fila = (t: string, antes: React.ReactNode, despues: React.ReactNode) => (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: space[2], fontVariantNumeric: 'tabular-nums' }}>
      <span style={{ color: color.mut }}>{t}</span>
      <span style={{ whiteSpace: 'nowrap' }}><span style={{ color: color.mut }}>{antes} → </span>{despues}</span>
    </div>
  )
  return (
    <div role="group" aria-label={`Caja ${v.codigo ?? ''}`} style={{ border: `1px solid ${color.line}`, borderRadius: 12, padding: space[3], display: 'flex', flexDirection: 'column', gap: space[1], fontSize: font.md }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: space[2] }}><b>Caja {v.codigo ?? ''}</b><span style={{ color: color.mut }}>Cerrada</span></div>
      {fila('Esperado', plata(v.esperado.antes), <b>{plata(v.esperado.despues)}</b>)}
      {fila('Diferencia', conSigno(v.diferencia.antes), <b style={{ color: tono(v.diferencia.despues) }}>{conSigno(v.diferencia.despues)}</b>)}
    </div>
  )
}
