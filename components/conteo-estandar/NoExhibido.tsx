'use client'

import { noExhibido } from '@/lib/conteo-estandar/no-exhibido'
import type { CeProducto, CeState, Linea } from '@/lib/conteo-estandar/tipos'
import { EmptyState, Notice, color, font, space } from '@/components/ui'

/** «No exhibido» (Stunned, Darío 5-dic-2026). La lógica: `lib/conteo-estandar/no-exhibido.ts`. */
export function NoExhibidoVista({ products, state, linea, stockTime }: { products: CeProducto[]; state: CeState; linea: Linea; stockTime: string }) {
  const r = noExhibido(products, state, linea)
  return (
    <div>
      {r.talles ? (
        <Notice tone="warning" icon="👁️" style={{ marginBottom: space[3] }}>
          Faltan exhibir <b>{r.talles}</b> {r.talles === 1 ? 'talle' : 'talles'} de <b>{r.faltan.length}</b> {r.faltan.length === 1 ? 'producto' : 'productos'}{' '}
          <span style={{ color: color.mut }}>(de {r.conStock} talles con stock en el local)</span>. Escaneá lo que vayas colgando y la lista se achica.
        </Notice>
      ) : null}
      {!r.talles ? (
        <EmptyState icon="🎉" title={r.conStock ? `Todo exhibido: los ${r.conStock} talles con stock están escaneados` : 'No hay stock en el local'} dashed />
      ) : (
        <div style={{ background: color.surface, border: `1px solid ${color.line}`, borderRadius: 'var(--mo-r-xl)', overflow: 'hidden' }}>
          {r.faltan.map((f, i) => (
            <div key={f.pid} style={{ display: 'flex', gap: space[3], padding: `${space[2]} ${space[3]}`, borderTop: i ? `1px solid ${color.line}` : undefined, flexWrap: 'wrap' }}>
              <b style={{ flex: 1, minWidth: 170, color: color.ink }}>{f.producto}</b>
              <span style={{ fontSize: font.sm, color: color.ink2 }}>
                {f.todos ? <b>Ningún talle</b> : 'Falta'} <b>{f.talles.join(', ')}</b>
              </span>
            </div>
          ))}
        </div>
      )}
      {stockTime ? <div style={{ fontSize: font.xs, color: color.mut, marginTop: space[2] }}>Stock del local: {stockTime}. No cambia el stock.</div> : null}
    </div>
  )
}
