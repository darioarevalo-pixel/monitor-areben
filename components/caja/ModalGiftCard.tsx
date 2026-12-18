'use client'

/**
 * Caja · la gift card ESCANEADA (Darío, 13-dic). Una sola puerta: se escanea en el buscador de siempre y según cómo está la tarjeta se
 * ofrece cargarla (sin vender o recarga) o usarla en esta compra. También sirve para decirle a la clienta cuánto saldo tiene.
 * La plata la calcula `gift-cobro.core.js` y el saldo lo cuida la base: acá ⛔ se decide nada.
 */

import { useState } from 'react'
import { MIN_GIFT, errorDeMonto } from '@/lib/caja/gift-cobro.core.js'
import type { GiftLeida } from '@/lib/caja/cliente'
import { plata } from '@/lib/caja/ticket'
import { Button, Field, Input, Modal, Notice, color, font, space, weight } from '@/components/ui'
import { aNumero } from '@/components/caja/partes'

const MONTOS = [MIN_GIFT, 50_000, 80_000]
const dia = (iso: string) => iso.split('-').reverse().join('/')
const QUE_PASA: Partial<Record<GiftLeida['estado'], string>> = {
  pendiente: 'Espera que se confirme el pago de su venta.',
  anulada: 'Está anulada: no se puede usar.',
  vencida: 'Está vencida: no se puede usar ni recargar.',
}

export function ModalGiftCard({ gift, usarBloqueado, cargarBloqueado, onUsar, onCargar, onCerrar }: {
  gift: GiftLeida
  /** Por qué ⛔ se puede usar o cargar en esta venta (ya hay una al revés, descuento a mano…), o null. */
  usarBloqueado: string | null
  cargarBloqueado: string | null
  onUsar: () => void
  onCargar: (monto: number) => void
  onCerrar: () => void
}) {
  const nueva = gift.estado === 'inactiva'
  const conSaldo = gift.estado === 'activa'
  const cargable = nueva || conSaldo || gift.estado === 'agotada'
  const [cargando, setCargando] = useState(!conSaldo)
  const [texto, setTexto] = useState('')
  const monto = aNumero(texto)
  const mal = monto == null ? null : errorDeMonto(monto)
  const listo = cargable && cargando && monto != null && !mal && !cargarBloqueado
  const bloqueo = cargando ? cargarBloqueado : usarBloqueado
  return (
    <Modal
      abierto
      onCerrar={onCerrar}
      titulo={`Gift card ${gift.fin}`}
      pie={
        <>
          <Button variant="outline" onClick={onCerrar}>Cerrar</Button>
          {conSaldo && !cargando && <Button variant="outline" onClick={() => setCargando(true)}>Recargar</Button>}
          {conSaldo && !cargando && <Button tone="brand" variant="solid" disabled={!!usarBloqueado} onClick={onUsar}>Usar en esta compra</Button>}
          {cargable && cargando && <Button tone="brand" variant="solid" disabled={!listo} onClick={() => onCargar(monto as number)}>Agregar a la venta</Button>}
        </>
      }
    >
      <div style={{ display: 'grid', gap: space[3] }}>
        {nueva ? (
          <span style={{ fontSize: font.md, color: color.ink2 }}>Sin vender.</span>
        ) : (
          <div style={{ display: 'grid', gap: space[1] }}>
            <span style={{ fontSize: font.sm, color: color.mut }}>Saldo</span>
            <strong style={{ fontSize: font['3xl'], fontWeight: weight.heavy, color: color.ink, fontVariantNumeric: 'tabular-nums', lineHeight: 1 }}>{plata(gift.saldo)}</strong>
            {gift.vence && gift.estado !== 'pendiente' && <span style={{ fontSize: font.sm, color: color.mut }}>{gift.estado === 'vencida' ? 'Venció el' : 'Válida hasta el'} {dia(gift.vence)}</span>}
          </div>
        )}
        {QUE_PASA[gift.estado] && <Notice tone="warning">{QUE_PASA[gift.estado]}</Notice>}
        {cargable && cargando && (
          <div style={{ display: 'grid', gap: space[2] }}>
            <Field label={`Monto a cargar (mínimo ${plata(MIN_GIFT)})`}>
              <Input autoFocus inputMode="numeric" autoComplete="off" value={texto} placeholder="$" onChange={(e) => setTexto(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && listo) onCargar(monto as number) }} style={{ fontSize: font.xl, fontWeight: weight.bold, height: 46 }} />
            </Field>
            <div style={{ display: 'flex', gap: space[1.5], flexWrap: 'wrap' }}>
              {MONTOS.map((m) => <Button key={m} size="sm" variant="outline" onClick={() => setTexto(String(m))}>{plata(m)}</Button>)}
            </div>
            {mal && <Notice tone="warning">{mal}</Notice>}
          </div>
        )}
        {cargable && bloqueo && <Notice tone="warning">{bloqueo}</Notice>}
      </div>
    </Modal>
  )
}
