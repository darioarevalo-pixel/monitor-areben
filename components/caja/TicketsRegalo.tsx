'use client'

/**
 * 🎁 Un ticket de cambio POR REGALO (Bruno, 19-dic: «si hacen en una compra 3 regalos»): en qué ticket va cada unidad.
 * Arranca con todo en uno, como siempre. Lo usan el cobro (botón «Regalo»), «Ticket de cambio» de la Caja y el modal
 * «Imprimir» de Ventas: el mismo control y la misma cuenta (`ticketsDeRegalo`, `lib/caja/ticket.ts`).
 */

import { useState } from 'react'
import { Button, Modal, Notice, Select, color, font, space } from '@/components/ui'
import { ticketsDeRegalo, unidadesDeRegalo, type DatosTicket, type RenglonTicket } from '@/lib/caja/ticket'

type RenglonRegalo = Pick<RenglonTicket, 'nombre' | 'talle' | 'cantidad'>

export function RepartoRegalo({ renglones, valor, onCambio, titulo = false }: { /** En el cobro, para separarlo del resumen. */ titulo?: boolean; renglones: RenglonRegalo[]; valor: number[]; onCambio: (v: number[]) => void }) {
  const unidades = unidadesDeRegalo(renglones)
  if (unidades.length < 2) return null
  const juntos = valor.every((n) => n === 1)
  const separados = valor.every((n, i) => n === i + 1)
  return (
    <div role="group" aria-label="Tickets de cambio" style={{ display: 'grid', gap: space[2] }}>
      {titulo && <b style={{ fontSize: font.base, color: color.ink }}>Tickets de cambio</b>}
      <div style={{ display: 'flex', gap: space[2], flexWrap: 'wrap' }}>
        <Button size="sm" variant={juntos ? 'soft' : 'outline'} tone={juntos ? 'brand' : 'neutral'} aria-pressed={juntos} onClick={() => onCambio(unidades.map(() => 1))}>Todo en un ticket</Button>
        <Button size="sm" variant={separados ? 'soft' : 'outline'} tone={separados ? 'brand' : 'neutral'} aria-pressed={separados} onClick={() => onCambio(unidades.map((_, i) => i + 1))}>Un ticket por producto</Button>
      </div>
      {unidades.map((u, i) => {
        const nombre = `${u.nombre}${u.talle ? ` · ${u.talle}` : ''}`
        return (
          <label key={i} style={{ display: 'flex', gap: space[2], alignItems: 'center', justifyContent: 'space-between', fontSize: font.base, color: color.ink }}>
            <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{nombre}</span>
            <Select aria-label={`Ticket de ${nombre}`} value={String(valor[i] ?? 1)} onChange={(e) => onCambio(unidades.map((_, j) => (j === i ? Number(e.target.value) : valor[j] ?? 1)))} style={{ width: 130, flexShrink: 0 }}>
              {unidades.map((_, n) => <option key={n} value={n + 1}>Ticket {n + 1}</option>)}
              <option value={0}>Sin ticket</option>
            </Select>
          </label>
        )
      })}
    </div>
  )
}

/** «Ticket de cambio» de una venta ya hecha con más de una unidad: se reparte y se imprime. */
export function ModalTicketCambio({ ticket, onImprimir, onCerrar }: { ticket: DatosTicket; onImprimir: (reparto: number[]) => Promise<unknown>; onCerrar: () => void }) {
  const [reparto, setReparto] = useState(() => unidadesDeRegalo(ticket.renglones).map(() => 1))
  const [trabajando, setTrabajando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const n = ticketsDeRegalo(ticket, reparto).length
  async function imprimir() {
    setTrabajando(true); setError(null)
    try {
      await onImprimir(reparto)
      onCerrar()
    } catch (e) {
      setError(`No se pudo imprimir el ticket de cambio: ${(e as Error).message}`)
      setTrabajando(false)
    }
  }
  return (
    <Modal abierto onCerrar={onCerrar} titulo="Ticket de cambio"
      pie={<>
        <Button variant="outline" onClick={onCerrar}>Cancelar</Button>
        <Button tone="brand" variant="solid" disabled={!n || trabajando} onClick={() => void imprimir()}>{n > 1 ? `Imprimir ${n} tickets` : 'Imprimir'}</Button>
      </>}>
      <div style={{ display: 'grid', gap: space[3] }}>
        {error && <Notice tone="danger">{error}</Notice>}
        <RepartoRegalo renglones={ticket.renglones} valor={reparto} onCambio={setReparto} />
      </div>
    </Modal>
  )
}
