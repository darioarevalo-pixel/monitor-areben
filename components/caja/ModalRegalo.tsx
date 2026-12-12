'use client'

/**
 * Caja · el aviso del REGALO por compra mayor a (Bruno, 8-dic-2026: «que cuando llegue al momento, le abra un modal, se
 * ganó una totebag, ¿cuál le gusta? Lo pienso así para que no se olviden de darle»). Diseño aprobado:
 * https://claude.ai/artifact/K9A6AHBtzT9eNyoGXu8PoC. Se abre al tocar «Continuar al cobro» cuando la compra llega
 * (`aplicarPromos(...).regalos`, `gana && !enTicket`). Cada producto que puede elegir, con la foto de Tienda Nube y el
 * stock del LOCAL ahora (`stockEnVivo`); los sin stock, apagados. Lo que se elige entra al pedido como una prenda más
 * y la promo la deja en $0 (⛔ lo decide esta pantalla: el núcleo, en la pantalla y en el servidor).
 */

import { useEffect, useState } from 'react'
import { stockEnVivo, type Candidato } from '@/lib/caja/cliente'
import { plata } from '@/lib/caja/ticket'
import { Button, Modal, Notice, color, font, radius, space, weight } from '@/components/ui'

export type RegaloAviso = { id: string; nombre: string; minimo: number; productos: Array<{ id: number; nombre: string }> }

/** De cada producto, la variante con más stock en el local (las totes son talle único). */
type Opcion = { id: number; nombre: string; variante: Candidato | null; local: number; error: boolean }

export function ModalRegalo({ regalo, fotoDe, onAgregar, onNoQuiere, onCerrar }: {
  regalo: RegaloAviso
  fotoDe: (productId: number) => string | null
  /** Devuelve el error para mostrar, o null si entró al pedido. */
  onAgregar: (v: Candidato) => Promise<string | null>
  onNoQuiere: () => void
  onCerrar: () => void
}) {
  const [opciones, setOpciones] = useState<Opcion[] | null>(null)
  const [marcada, setMarcada] = useState<number | null>(null)
  const [agregando, setAgregando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let vivo = true
    void Promise.all(
      regalo.productos.map(async (p): Promise<Opcion> => {
        try {
          const { variantes } = await stockEnVivo(p.id)
          // 🔴 `stock-producto` devuelve sólo talle y stock, ⛔ el producto: sin `product_id`, «Agregar al ticket» pedía
          // `product_id=undefined` y el servidor contestaba «Falta el código.» (11-dic, la tote en el local). El producto es `p.id`.
          const top = [...variantes].sort((a, b) => (b.local ?? 0) - (a.local ?? 0))[0]
          const v: Candidato | null = top ? { ...top, sku: top.sku ?? null, barcode: top.barcode ?? null, product_id: p.id, product_name: top.product_name || p.nombre, size_name: top.size_name ?? '' } : null
          return { id: p.id, nombre: v?.product_name || p.nombre, variante: v, local: Math.max(0, v?.local ?? 0), error: false }
        } catch {
          return { id: p.id, nombre: p.nombre, variante: null, local: 0, error: true }
        }
      }),
    ).then((l) => vivo && setOpciones(l))
    return () => {
      vivo = false
    }
  }, [regalo])

  const elegida = opciones?.find((o) => o.id === marcada) ?? null

  async function agregar() {
    if (!elegida?.variante) return
    setAgregando(true)
    setError(null)
    const e = await onAgregar(elegida.variante)
    setAgregando(false)
    if (e) setError(e)
  }

  return (
    <Modal
      abierto
      onCerrar={onCerrar}
      titulo={regalo.nombre}
      ancho="ancho"
      pie={
        <>
          <Button variant="outline" onClick={onNoQuiere} disabled={agregando}>
            No quiere
          </Button>
          <Button variant="solid" tone="success" onClick={() => void agregar()} disabled={!elegida?.variante || agregando} loading={agregando} data-foco>
            Agregar al ticket
          </Button>
        </>
      }
    >
      <div style={{ display: 'grid', gap: space[3] }}>
        <div style={{ color: color.ink2 }}>
          La compra pasó los {plata(regalo.minimo)}. ¿Cuál le gusta?
        </div>
        {!opciones ? (
          <span style={{ color: color.mut }}>Mirando el stock del local…</span>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: space[2] }}>
            {opciones.map((o) => {
              const sinStock = o.local <= 0
              const sel = marcada === o.id
              const foto = fotoDe(o.id)
              return (
                <button
                  key={o.id}
                  type="button"
                  disabled={sinStock}
                  aria-pressed={sel}
                  onClick={() => setMarcada(o.id)}
                  style={{
                    height: 'auto', display: 'flex', flexDirection: 'column', gap: space[1], padding: space[2], textAlign: 'left',
                    background: color.surface, borderRadius: radius.lg, cursor: sinStock ? 'not-allowed' : 'pointer', opacity: sinStock ? 0.5 : 1,
                    border: sel ? `2px solid ${color.brand}` : `1px solid ${color.line}`, boxShadow: sel ? `0 0 0 3px ${color.brandBg}` : 'none',
                  }}
                >
                  {foto ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={foto} alt="" style={{ width: '100%', height: 120, objectFit: 'cover', borderRadius: radius.md }} />
                  ) : (
                    <div style={{ height: 120, borderRadius: radius.md, background: color.bg, display: 'flex', alignItems: 'center', justifyContent: 'center', color: color.mut, fontSize: font.sm }}>Sin foto</div>
                  )}
                  <span style={{ fontWeight: weight.bold, fontSize: font.sm, color: color.ink }}>{o.nombre}</span>
                  <span style={{ fontSize: font.xs, color: color.mut }}>{o.error ? 'No se pudo leer el stock' : sinStock ? 'Sin stock en el local' : `Quedan ${o.local}`}</span>
                </button>
              )
            })}
          </div>
        )}
        {error && <Notice tone="danger">{error}</Notice>}
      </div>
    </Modal>
  )
}
