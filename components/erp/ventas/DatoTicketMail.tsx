'use client'

/**
 * ✉️ «Ticket por mail» en la ficha de la venta (Bruno 24-dic: «un lugar en la ficha de la venta, con el reenvío de mail o enviar el
 * mail»): a qué mail salió, o «Sin enviar», con su botón. Sólo la venta de la Caja; Stunned ⛔ tiene el ticket por mail prendido.
 */

import { useEffect, useState } from 'react'
import { VentanaTicketMail } from '@/components/caja/TicketPorMail'
import { sePuedeEnviarTicket, ticketEnviadoA } from '@/lib/caja/ticket-mail.core.js'
import type { Venta } from '@/lib/caja/cliente'
import { enviarTicketErp, leerTicketDeVenta, type FilaVentaLista, type MarcaErp } from '@/lib/erp/cliente'
import { Cu } from './CambiarProductoTN'

export function DatoTicketMail({ marca, fila }: { marca: MarcaErp; fila: FilaVentaLista }) {
  const [venta, setVenta] = useState<Venta | null>(null)
  const [abierta, setAbierta] = useState(false)
  useEffect(() => {
    let vivo = true
    leerTicketDeVenta(marca, fila.id).then((r) => { if (vivo) setVenta(r.cajaVenta) }).catch(() => { /* sin leerla ⛔ se ofrece */ })
    return () => { vivo = false }
  }, [marca, fila.id])
  if (!venta || !sePuedeEnviarTicket(venta)) return null
  const a = ticketEnviadoA(venta)
  return (
    <div className="dato" style={{ gridColumn: '1 / -1' }}>
      <Cu k="factura" tono="br" tam="s" />
      <span style={{ minWidth: 0, flex: 1 }}><span className="k">Ticket por mail</span><span className="v" title={a ?? undefined}>{a ?? 'Sin enviar'}</span></span>
      <button type="button" className="b" onClick={() => setAbierta(true)}>{a ? 'Reenviar' : 'Enviar'}</button>
      {abierta && <VentanaTicketMail refVenta={fila.ref} venta={venta} enviar={(email, reenvio) => enviarTicketErp(marca, fila.id, email, reenvio)}
        onEnviado={(r) => { setVenta({ ...venta, ...r }); setAbierta(false) }} onCerrar={() => setAbierta(false)} />}
    </div>
  )
}
