'use client'

import { useState } from 'react'
import { Lightbox, color } from '@/components/ui'

/**
 * La foto chica del producto; se toca y se abre en grande (el `Lightbox` del kit, como en Etiquetas y Liquidación).
 * Sin foto deja el lugar vacío del mismo tamaño, así la lista ⛔ salta.
 */
export function FotoConteo({ src, nombre, ancho = 40 }: { src: string | null | undefined; nombre: string; ancho?: number }) {
  const [grande, setGrande] = useState(false)
  const alto = Math.round(ancho * 1.25)
  const caja = { width: ancho, height: alto, flex: '0 0 auto', borderRadius: 4, display: 'block' } as const
  if (!src) return <span aria-hidden style={{ ...caja, background: color.bg2, border: `1px dashed ${color.line}` }} title="Sin foto en la tienda" />
  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          setGrande(true)
        }}
        aria-label={`Ver la foto de ${nombre}`}
        style={{ ...caja, padding: 0, border: `1px solid ${color.line}`, overflow: 'hidden', background: color.bg2, cursor: 'zoom-in' }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt="" loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
      </button>
      {grande && <Lightbox src={src} alt={nombre} onCerrar={() => setGrande(false)} />}
    </>
  )
}
