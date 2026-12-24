'use client'

/**
 * ✉️ El ticket por mail de una venta YA cobrada (Bruno 24-dic, reporte #ded54b58): «Enviar» si nunca salió, «Reenviar» (al mismo
 * mail o a uno corregido) si ya salió. La MISMA pieza en los dos lugares: Ventas de la Caja (`TicketPorMail`, en el resumen) y la
 * ficha de la venta de Areben Gestión (`VentanaTicketMail`).
 */

import { useState } from 'react'
import { Button, Modal, Notice, color, font, space, weight } from '@/components/ui'
import { mailOk } from '@/lib/caja/mail'
import { ticketEnviadoA } from '@/lib/caja/ticket-mail.core.js'
import type { TicketEnviado } from '@/lib/caja/cliente'
import { CampoMail } from './CampoMail'

type VentaConMail = { email: string | null; ticket_mail?: string | null }
type Enviar = (email: string, reenvio: string) => Promise<TicketEnviado>

/** El id es de este mail en esta apertura: si la respuesta se pierde y se vuelve a tocar, sigue siendo UN envío. Otro mail, otro id. */
function useEnvio(venta: VentaConMail, enviar: Enviar, onEnviado: (r: TicketEnviado) => void) {
  const [mail, setMail] = useState(venta.email ?? '')
  const [toque, setToque] = useState(() => crypto.randomUUID())
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const listo = !!mail.trim() && mailOk(mail) && !enviando
  function cambiar(m: string) { setMail(m); setToque(crypto.randomUUID()); setError(null) }
  async function mandar() {
    if (!listo) return
    setEnviando(true); setError(null)
    try {
      onEnviado(await enviar(mail.trim(), toque))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo enviar: volvé a intentar.')
      setEnviando(false)
    }
  }
  return { mail, cambiar, enviando, error, listo, mandar }
}

export function TicketPorMail({ venta, enviar, onEnviado }: { venta: VentaConMail; enviar: Enviar; onEnviado: (r: TicketEnviado) => void }) {
  const [abierto, setAbierto] = useState(false)
  const [recien, setRecien] = useState(false)
  const a = ticketEnviadoA(venta)
  return (
    <div style={{ display: 'grid', gap: space[2], borderTop: `1px solid ${color.line}`, paddingTop: space[3] }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: space[3], flexWrap: 'wrap' }}>
        <span style={{ flex: 1, minWidth: 0, fontSize: font.base, overflowWrap: 'anywhere' }}>
          <b style={{ fontWeight: weight.semibold }}>Ticket por mail</b>
          <span style={{ display: 'block', color: color.mut }}>{a ?? 'Sin enviar'}</span>
        </span>
        {!abierto && <Button size="sm" variant="outline" onClick={() => { setAbierto(true); setRecien(false) }}>{a ? 'Reenviar' : 'Enviar'}</Button>}
      </div>
      {recien && <Notice tone="success">Ticket enviado.</Notice>}
      {abierto && <Formulario venta={venta} enviar={enviar} onCerrar={() => setAbierto(false)} onEnviado={(r) => { setAbierto(false); setRecien(true); onEnviado(r) }} />}
    </div>
  )
}

function Formulario({ venta, enviar, onEnviado, onCerrar }: { venta: VentaConMail; enviar: Enviar; onEnviado: (r: TicketEnviado) => void; onCerrar: () => void }) {
  const f = useEnvio(venta, enviar, onEnviado)
  return (
    <form onSubmit={(e) => { e.preventDefault(); void f.mandar() }} style={{ display: 'grid', gap: space[2] }}>
      {f.error && <Notice tone="danger">{f.error}</Notice>}
      <CampoMail valor={f.mail} onCambio={f.cambiar} />
      <div style={{ display: 'flex', gap: space[2], justifyContent: 'flex-end' }}>
        <Button type="button" size="sm" variant="outline" onClick={onCerrar}>Cancelar</Button>
        <Button type="submit" size="sm" variant="solid" tone="brand" disabled={!f.listo}>{f.enviando ? 'Enviando…' : 'Enviar'}</Button>
      </div>
    </form>
  )
}

export function VentanaTicketMail({ refVenta, venta, enviar, onEnviado, onCerrar }: { refVenta: string; venta: VentaConMail; enviar: Enviar; onEnviado: (r: TicketEnviado) => void; onCerrar: () => void }) {
  const f = useEnvio(venta, enviar, onEnviado)
  return (
    <Modal abierto onCerrar={onCerrar} titulo={`Ticket por mail · Venta ${refVenta}`} pie={<>
      <Button variant="outline" onClick={onCerrar}>Cancelar</Button>
      <Button variant="solid" tone="brand" disabled={!f.listo} onClick={() => void f.mandar()}>{f.enviando ? 'Enviando…' : 'Enviar'}</Button>
    </>}>
      <form onSubmit={(e) => { e.preventDefault(); void f.mandar() }} style={{ display: 'grid', gap: space[2] }}>
        {f.error && <Notice tone="danger">{f.error}</Notice>}
        <CampoMail valor={f.mail} onCambio={f.cambiar} />
      </form>
    </Modal>
  )
}
