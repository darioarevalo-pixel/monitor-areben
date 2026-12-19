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
import { Button, Modal, Notice, color, font, space, weight } from '@/components/ui'
import { bajarTicketPdf, imprimirTicket, unidadesDeRegalo, type DatosTicket } from '@/lib/caja/ticket'
import { RepartoRegalo } from '@/components/caja/TicketsRegalo'
import { datosDeVentaErp } from '@/lib/erp/ticket-erp'
import type { FilaVentaLista, MarcaErp } from '@/lib/erp/cliente'

type Que = 'pdf' | 'ticket' | 'regalo'

export function ModalImprimir({ marca, fila, onCerrar }: { marca: MarcaErp; fila: FilaVentaLista; onCerrar: () => void }) {
  const [datos, setDatos] = useState<DatosTicket | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [que, setQue] = useState<Que>('ticket')
  const [reparto, setReparto] = useState<number[]>([])
  const [trabajando, setTrabajando] = useState(false)
  useEffect(() => {
    let vivo = true
    datosDeVentaErp(marca, fila.id, fila.tipo === 'cambio' ? 'cambio' : 'venta')
      .then((d) => { if (vivo) { setDatos(d); setReparto(unidadesDeRegalo(d.renglones).map(() => 1)) } })
      .catch((e) => vivo && setError(e instanceof Error ? e.message : 'No se pudo leer el ticket.'))
    return () => { vivo = false }
  }, [marca, fila.id, fila.tipo])

  const unidades = unidadesDeRegalo(datos?.renglones ?? [])
  const ninguna = que === 'regalo' && !reparto.some((n) => n > 0)

  async function imprimir() {
    if (!datos || ninguna) return
    setTrabajando(true); setError(null)
    try {
      if (que === 'pdf') await bajarTicketPdf(datos, Date.now(), `venta-${fila.numero ?? fila.ref.replace(/\D/g, '')}.pdf`)
      else if (que === 'ticket') await imprimirTicket(datos, Date.now())
      else await imprimirTicket(datos, Date.now(), 'cambio', reparto)
      onCerrar()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo imprimir.')
    } finally {
      setTrabajando(false)
    }
  }

  const opcion = (k: Que, texto: string, adentro?: React.ReactNode) => (
    <label key={k} style={{ display: 'flex', gap: 12, alignItems: 'flex-start', padding: que === k ? '11px 13px' : '12px 14px', borderRadius: 10, cursor: 'pointer',
      border: que === k ? `2px solid ${color.brandSolid}` : `1px solid ${color.line}`, background: que === k ? color.brandBg : color.surface }}>
      <input type="radio" name="que-imprimir" checked={que === k} onChange={() => setQue(k)} style={{ width: 18, height: 18, marginTop: 1 }} />
      <span style={{ flex: 1, minWidth: 0 }}><b style={{ fontWeight: weight.semibold }}>{texto}</b>{que === k && adentro}</span>
    </label>
  )

  return (
    <Modal abierto onCerrar={onCerrar} titulo={`Imprimir · Venta ${fila.ref}`}
      pie={<>
        <Button variant="outline" onClick={onCerrar}>Cancelar</Button>
        <Button disabled={!datos || trabajando || ninguna} title={ninguna ? 'Ningún producto tiene ticket' : undefined} onClick={() => void imprimir()}>{trabajando ? 'Imprimiendo…' : que === 'pdf' ? 'Bajar PDF' : 'Imprimir'}</Button>
      </>}>
      <div role="radiogroup" aria-label="Qué imprimir" style={{ display: 'flex', flexDirection: 'column', gap: space[2] }}>
        {error && <Notice tone="danger" onClose={() => setError(null)}>{error}</Notice>}
        {opcion('pdf', 'PDF')}
        {opcion('ticket', 'Ticket')}
        {opcion('regalo', 'Ticket de regalo', (
          <span style={{ display: 'flex', flexDirection: 'column', marginTop: 6, fontSize: font.base }}>
            {!datos ? <span style={{ color: color.mut }}>Leyendo…</span>
              : unidades.length > 1 ? <RepartoRegalo renglones={datos.renglones} valor={reparto} onCambio={setReparto} />
              : unidades.map((u, i) => <span key={i}>{u.nombre}{u.talle ? ` · ${u.talle}` : ''}</span>)}
          </span>
        ))}
      </div>
    </Modal>
  )
}
