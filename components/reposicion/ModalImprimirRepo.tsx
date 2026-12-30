'use client'

/**
 * «Imprimir» de Reposición y Devolución (Darío 12-dic-2026: «que haya un botón de imprimir y que luego se seleccione si es a4
 * o 80mm, así se unifica eso»; Bruno: «que sea un ícono de impresora y que apretando ese botón se abra un modal… fijate que
 * en el erp ventas tenemos algo parecido»). Como `components/erp/ventas/ModalImprimir.tsx`: se elige y se imprime.
 *
 * - **80 mm**: la térmica, con la vista de cómo sale (`lib/reposicion/rollo.ts`).
 * - **A4**: la hoja de siempre (`lib/reposicion/pdf.ts`).
 * - **Etiquetas 10 × 15** (sólo la Devolución, con algo empaquetado): una por producto, antes de juntar (Bruno 12-dic: «dale
 *   si me gusta»).
 */

import { useState } from 'react'
import { Button, Modal, Notice, color, font, space, weight } from '@/components/ui'
import type { PapelRollo } from '@/lib/reposicion/rollo'
import type { OrdenLista } from '@/lib/reposicion/orden'
import { OrdenarPor } from './partes'

type Que = '80' | 'a4' | 'etiquetas'

export function ModalImprimirRepo({ titulo, devolucion, papel, onA4, etiquetas, orden, onCerrar }: {
  /** «Reposición Zattia» · «Devolución Stunned». */
  titulo: string
  devolucion: boolean
  papel: PapelRollo
  onA4: () => Promise<boolean>
  /** Cuántos productos van empaquetados y cómo se imprimen sus etiquetas; `null` si no hay ninguno. */
  etiquetas: { n: number; imprimir: () => Promise<boolean> } | null
  /** «Ordenar por», el mismo de la preparación; `null` si no hay qué elegir (la Devolución). */
  orden: { valor: OrdenLista; conGrupo: boolean; elegir: (o: OrdenLista) => void } | null
  onCerrar: () => void
}) {
  const [que, setQue] = useState<Que>('80')
  const [trabajando, setTrabajando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function imprimir() {
    setTrabajando(true)
    setError(null)
    try {
      if (que === '80') {
        const { imprimirRollo } = await import('@/lib/reposicion/rollo')
        await imprimirRollo(papel)
      } else if (que === 'a4') {
        if (!(await onA4())) return setError('No hay productos para imprimir: están todos en 0.')
      } else if (etiquetas && !(await etiquetas.imprimir())) return setError('Los productos no tienen SKU: no hay etiquetas para imprimir.')
      onCerrar()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo imprimir.')
    } finally {
      setTrabajando(false)
    }
  }

  const opcion = (k: Que, texto: string, ayuda: string) => (
    <label
      key={k}
      style={{ display: 'flex', gap: 12, alignItems: 'flex-start', padding: que === k ? '11px 13px' : '12px 14px', borderRadius: 10, cursor: 'pointer', border: que === k ? `2px solid ${color.brandSolid}` : `1px solid ${color.line}`, background: que === k ? color.brandBg : color.surface }}
    >
      <input type="radio" name="que-imprimir" checked={que === k} onChange={() => setQue(k)} style={{ width: 18, height: 18, marginTop: 1, accentColor: 'var(--mo-brand-solid)' }} />
      <span style={{ flex: 1, minWidth: 0 }}>
        <b style={{ fontWeight: weight.semibold }}>{texto}</b>
        <span style={{ display: 'block', fontSize: font.sm, color: color.mut }}>{ayuda}</span>
      </span>
    </label>
  )

  return (
    <Modal
      abierto
      onCerrar={onCerrar}
      titulo={`Imprimir · ${titulo}`}
      pie={
        <>
          <Button variant="outline" onClick={onCerrar}>
            Cancelar
          </Button>
          <Button variant="solid" tone="brand" loading={trabajando} onClick={() => void imprimir()}>
            Imprimir
          </Button>
        </>
      }
    >
      <div role="radiogroup" aria-label="Qué imprimir" style={{ display: 'flex', flexDirection: 'column', gap: space[2] }}>
        {error && (
          <Notice tone="danger" onClose={() => setError(null)}>
            {error}
          </Notice>
        )}
        {orden && <OrdenarPor orden={orden.valor} conGrupo={orden.conGrupo} onOrden={orden.elegir} />}
        {etiquetas && etiquetas.n > 0 && opcion('etiquetas', 'Etiquetas 10 × 15', `Una por producto en bolsa (${etiquetas.n}): imprimilas antes de juntar.`)}
        {opcion('80', '80 mm', 'La impresora térmica. Así se ve:')}
        {que === '80' && <VistaRollo papel={papel} />}
        {opcion('a4', 'A4', devolucion ? 'Producto · variante · SKU · cantidad · una casilla.' : 'Posición · producto · variante · SKU · cantidad · una casilla.')}
      </div>
    </Modal>
  )
}

/** Cómo sale el papel de 80 mm: la misma información que `armarRollo`, dibujada en pantalla. */
function VistaRollo({ papel }: { papel: PapelRollo }) {
  const total = papel.filas.reduce((s, f) => s + f.cant, 0)
  const fecha = new Date().toLocaleString('es-AR', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
  return (
    <div style={{ padding: 12, background: color.bg2, borderRadius: 10, display: 'flex', justifyContent: 'center', maxHeight: '46vh', overflowY: 'auto' }}>
      <div style={{ width: 302, background: '#fff', padding: '14px 12px', fontFamily: "'Courier New', monospace", fontSize: 12, color: '#000', boxShadow: '0 2px 8px rgba(0,0,0,.12)' }}>
        <div style={{ textAlign: 'center', fontWeight: 700, fontSize: 15 }}>{papel.titulo}</div>
        <div style={{ textAlign: 'center' }}>{fecha}</div>
        <div style={{ textAlign: 'center', fontWeight: 700, marginTop: 4 }}>
          {total} productos · {papel.filas.length} renglones
        </div>
        <div style={{ borderTop: '1px dashed #000', margin: '8px 0' }} />
        <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, fontSize: 11 }}>
          <span>PRODUCTO</span>
          <span>CANTIDAD</span>
        </div>
        {papel.filas.map((f, i) => (
          <div key={i} style={{ borderTop: '1px dotted #999', padding: '5px 0' }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 40px', gap: 6, alignItems: 'start' }}>
              <span>
                <span style={{ display: 'block', fontSize: 14, fontWeight: 700, lineHeight: 1.2 }}>{f.nombre}</span>
                <span style={{ display: 'block', marginTop: 2, fontSize: 13, fontWeight: 700, wordBreak: 'break-all' }}>
                  {f.sku || '(sin SKU)'}
                  {f.posicion ? ` · ${f.posicion}` : ''}
                </span>
              </span>
              <span style={{ fontSize: 22, fontWeight: 700, lineHeight: 1, textAlign: 'right' }}>{f.cant}</span>
            </div>
            {f.marcas.map((m) => (
              <div key={m}>» {m}</div>
            ))}
          </div>
        ))}
        <div style={{ borderTop: '1px dashed #000', margin: '8px 0' }} />
        {papel.pie.map((p) => (
          <div key={p.k} style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>{p.k}</span>
            <b>{p.v}</b>
          </div>
        ))}
        <div style={{ marginTop: 10 }}>Preparó: ____________</div>
      </div>
    </div>
  )
}
