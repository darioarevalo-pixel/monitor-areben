'use client'

/**
 * 🎯 El modal «Imprimir» de la fila (Bruno 2-dic: «que el botón imprimir abra un modal que sea PDF o ticket regular o ticket
 * regalo»; «todo con modal y acciones desde afuera para aprovechar el botón»). Las tres salen del MISMO ticket del POS
 * (`datosDeVentaErp`):
 *   - PDF: ese ticket bajado como archivo (medido el 2-dic: la venta ⛔ tenía PDF propio; ⛔ se inventa otro comprobante);
 *   - Ticket: a la térmica, como siempre;
 *   - Ticket de regalo: el de cambio (sin precios), repartido en los tickets que haga falta (un regalo por ticket, Bruno 19-dic).
 */

import { useEffect, useState } from 'react'
import { imprimirSegun, type DatosTicket } from '@/lib/caja/ticket'
import { VentanaImprimir } from '@/components/caja/TicketsRegalo'
import { datosDeVentaErp } from '@/lib/erp/ticket-erp'
import type { FilaVentaLista, MarcaErp } from '@/lib/erp/cliente'

export function ModalImprimir({ marca, fila, onCerrar }: { marca: MarcaErp; fila: FilaVentaLista; onCerrar: () => void }) {
  const [datos, setDatos] = useState<DatosTicket | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let vivo = true
    datosDeVentaErp(marca, fila.id, fila.tipo === 'cambio' ? 'cambio' : 'venta')
      .then((d) => { if (vivo) setDatos(d) })
      .catch((e) => vivo && setError(e instanceof Error ? e.message : 'No se pudo leer el ticket.'))
    return () => { vivo = false }
  }, [marca, fila.id, fila.tipo])

  return (
    <VentanaImprimir titulo={`Imprimir · Venta ${fila.ref}`} ticket={datos} error={error} onCerrar={onCerrar}
      onImprimir={(que, reparto) => imprimirSegun(que, datos!, reparto, `venta-${fila.numero ?? fila.ref.replace(/\D/g, '')}.pdf`)} />
  )
}
