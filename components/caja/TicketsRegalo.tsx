'use client'

/**
 * 🎁 Un ticket de cambio POR REGALO (Bruno, 19-dic: «si hacen en una compra 3 regalos»): en qué ticket va cada unidad.
 * Arranca con todo en uno, como siempre. Lo usan el cobro (botón «Regalo») y la ventana
 * «Imprimir» de la Caja y de Ventas de Areben Gestión: el mismo control y la misma cuenta (`ticketsDeRegalo`, `lib/caja/ticket.ts`).
 */

import { useState } from 'react'
import { Button, Modal, Notice, Select, color, font, space, weight } from '@/components/ui'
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

export type QueImprimir = 'pdf' | 'ticket' | 'regalo'
const TEXTO: Record<QueImprimir, string> = { pdf: 'PDF', ticket: 'Ticket', regalo: 'Ticket de regalo' }

/**
 * La ventana «Imprimir» (Bruno 2-dic en Areben Gestión; 19-dic también en «Ventas» de la Caja: «las mismas opciones»): PDF,
 * Ticket o Ticket de regalo, y el de regalo se reparte. Con una sola opción («Ticket de cambio») ⛔ se elige: va derecho al reparto.
 */
export function VentanaImprimir({ titulo, ticket, opciones = ['pdf', 'ticket', 'regalo'], inicial = opciones.includes('ticket') ? 'ticket' : opciones[0], error: errorDeAfuera = null, onImprimir, onCerrar }: {
  titulo: string
  /** `null` mientras se lee. */
  ticket: DatosTicket | null
  opciones?: QueImprimir[]
  inicial?: QueImprimir
  error?: string | null
  onImprimir: (que: QueImprimir, reparto: number[]) => Promise<unknown>
  onCerrar: () => void
}) {
  const [que, setQue] = useState<QueImprimir>(inicial)
  const [elegido, setElegido] = useState<number[] | null>(null)
  const [trabajando, setTrabajando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const unidades = unidadesDeRegalo(ticket?.renglones ?? [])
  const reparto = elegido ?? unidades.map(() => 1)
  const n = que === 'regalo' && ticket ? ticketsDeRegalo(ticket, reparto).length : 1
  async function imprimir() {
    if (!ticket || !n) return
    setTrabajando(true); setError(null)
    try {
      await onImprimir(que, reparto)
      onCerrar()
    } catch (e) {
      setError(`No se pudo imprimir: ${(e as Error).message}`)
    } finally {
      setTrabajando(false)
    }
  }
  const regalo = !ticket ? <span style={{ color: color.mut }}>Leyendo…</span>
    : unidades.length > 1 ? <RepartoRegalo renglones={ticket.renglones} valor={reparto} onCambio={setElegido} />
    : unidades.map((u, i) => <span key={i}>{u.nombre}{u.talle ? ` · ${u.talle}` : ''}</span>)
  return (
    <Modal abierto onCerrar={onCerrar} titulo={titulo}
      pie={<>
        <Button variant="outline" onClick={onCerrar}>Cancelar</Button>
        <Button tone="brand" variant="solid" disabled={!ticket || trabajando || !n} title={n ? undefined : 'Ningún producto tiene ticket'} onClick={() => void imprimir()}>{trabajando ? 'Imprimiendo…' : que === 'pdf' ? 'Bajar PDF' : n > 1 ? `Imprimir ${n} tickets` : 'Imprimir'}</Button>
      </>}>
      <div style={{ display: 'grid', gap: space[2] }}>
        {(error ?? errorDeAfuera) && <Notice tone="danger">{error ?? errorDeAfuera}</Notice>}
        {opciones.length === 1 ? regalo : (
          <div role="radiogroup" aria-label="Qué imprimir" style={{ display: 'grid', gap: space[2] }}>
            {opciones.map((k) => (
              // ⛔ un <label> alrededor de todo: adentro van los botones y selectores del reparto.
              <div key={k} style={{ borderRadius: 10, padding: que === k ? '11px 13px' : '12px 14px', border: que === k ? `2px solid ${color.brandSolid}` : `1px solid ${color.line}`, background: que === k ? color.brandBg : color.surface }}>
                <label style={{ display: 'flex', gap: 12, alignItems: 'center', cursor: 'pointer' }}>
                  <input type="radio" name="que-imprimir" checked={que === k} onChange={() => setQue(k)} style={{ width: 18, height: 18 }} />
                  <b style={{ fontWeight: weight.semibold }}>{TEXTO[k]}</b>
                </label>
                {k === 'regalo' && que === k && <div style={{ marginTop: space[2], fontSize: font.base }}>{regalo}</div>}
              </div>
            ))}
          </div>
        )}
      </div>
    </Modal>
  )
}
