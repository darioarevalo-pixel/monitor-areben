'use client'

import { FotoTn } from '@/components/tncat/FotoTn'
import { Badge, color, font, radius, space, weight, type Tone } from '@/components/ui'
import type { Diseno, Funda, VarianteFunda } from '@/lib/exhibicion-bdi/cliente'
import type { FilaCambio } from '@/lib/exhibicion-bdi/vista'

/** Lo que las partes de la pantalla necesitan para dibujar una funda. */
export type Buscador = {
  diseno: (f: Funda | null) => Diseno | null
  variante: (f: Funda | null) => VarianteFunda | null
  foto: (f: Funda | null) => string | null
}

const MOTIVO: Record<FilaCambio['motivo'], [string, Tone]> = {
  armado: ['Lugar vacío', 'neutral'],
  diseno: ['Diseño con stock bajo', 'danger'],
  modelo: ['Celular fuera de la pared', 'warning'],
  manual: ['Manual', 'neutral'],
  fallado: ['Fallado', 'danger'],
  faltante: ['Faltante', 'danger'],
}
const ESTADO: Record<Exclude<FilaCambio['estado'], 'pendiente'>, [string, Tone]> = {
  en_reposicion: ['En Reposición', 'brand'],
  preparada: ['Preparada', 'brand'],
  retirada: ['Retirada', 'warning'],
  exhibida: ['Exhibida', 'success'],
}
export const EtiquetaMotivo = ({ c }: { c: FilaCambio }) => <Badge tone={MOTIVO[c.motivo][1]} subtle>{MOTIVO[c.motivo][0]}</Badge>
export function EtiquetaEstado({ c }: { c: FilaCambio }) {
  const [t, tono]: [string, Tone] = c.estado === 'pendiente' ? (c.entra ? ['Pendiente', 'neutral'] : ['Sin reemplazo', 'danger']) : ESTADO[c.estado]
  return <Badge tone={tono} subtle>{t}</Badge>
}

/** La funda entera (3 × 4), sin recortar. Sin foto, su nombre. */
export function FotoFunda({ src, nombre, ancho, style }: { src: string | null; nombre: string; ancho?: number; style?: React.CSSProperties }) {
  const caja: React.CSSProperties = { width: ancho ?? '100%', aspectRatio: '3 / 4', flex: 'none', background: color.surface, borderRadius: radius.sm, overflow: 'hidden', display: 'grid', placeItems: 'center', ...style }
  return (
    <span style={caja}>
      {src
        ? <FotoTn src={src} ancho={ancho ?? 60} style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }} />
        : <span aria-hidden style={{ fontSize: 9, lineHeight: 1.1, textAlign: 'center', color: color.mut, overflow: 'hidden', overflowWrap: 'anywhere', padding: 2 }}>{nombre}</span>}
    </span>
  )
}

/** Foto, diseño, celular, SKU y stock: una celda de Cambios. */
export function CeldaFunda({ f, b }: { f: Funda; b: Buscador }) {
  const v = b.variante(f)
  const nombre = b.diseno(f)?.nombre ?? 'Sin stock'
  return (
    <span style={{ display: 'flex', gap: space[2], alignItems: 'center', padding: `${space[1]}px 0` }}>
      <FotoFunda src={b.foto(f)} nombre={nombre} ancho={36} />
      <span style={{ minWidth: 0 }}>
        <span style={{ display: 'block', fontWeight: weight.semibold, color: color.ink }}>{nombre}</span>
        {v && <span style={{ display: 'block' }}>{v.celular}</span>}
        {v && <span style={{ display: 'block', fontSize: font.sm, color: color.mut }}>{v.sku ?? 'Sin SKU'} · {v.dep} en Depósito</span>}
      </span>
    </span>
  )
}
