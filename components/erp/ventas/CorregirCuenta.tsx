'use client'

/**
 * «Corregir cuenta del cobro» de una venta YA FACTURADA (Bruno 17-dic, Stunned #150: «por un lado es la venta y por otro lado
 * es cobro»). Cambia SÓLO la cuenta donde entró la plata: la forma de pago, la cuenta de cobro y el monto viajan como están
 * (con otra cosa el motor contesta `FACTURADA`) y la factura ⛔ se toca. Sin factura se usa «Corregir forma de pago».
 */

import { useState } from 'react'
import { Button, Field, Modal, Notice, Select, space } from '@/components/ui'
import { corregirMedioDeVenta, type CobroACorregir, type CuentaRealDeCobro, type MarcaErp } from '@/lib/erp/cliente'
import { plata } from '@/lib/erp/ventas-lista.core.js'
import { MOTIVO_MINIMO } from '@/lib/erp/venta.core.js'

export function CorregirCuenta({ marca, ventaId, ventaRef, cobros, cuentas, nombreDe, onCerrar, onListo }: {
  marca: MarcaErp
  ventaId: string
  ventaRef: string
  cobros: CobroACorregir[]
  cuentas: CuentaRealDeCobro[]
  nombreDe: (id: string | null | undefined) => string | null
  onCerrar: () => void
  onListo: (aviso: string) => void
}) {
  const [cobroId, setCobroId] = useState(cobros.length === 1 ? cobros[0].id : '')
  const [cuenta, setCuenta] = useState('')
  const [motivo, setMotivo] = useState('')
  const [trabajando, setTrabajando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const cobro = cobros.find((c) => c.id === cobroId) ?? null
  const figura = (c: CobroACorregir) => `${nombreDe(c.cuentaReal) ?? (c.cuentaReal ? 'Cuenta inactiva' : 'Sin cuenta')} ${plata(c.monto)}`

  async function guardar() {
    if (!cobro) return
    setTrabajando(true)
    setError(null)
    try {
      await corregirMedioDeVenta(marca, ventaId, { pagoId: cobro.id, medio: cobro.medio, cuenta: cobro.cuenta, cuentaReal: cuenta, motivo })
      onListo(`Venta ${ventaRef}: el cobro de ${plata(cobro.monto)} pasó a ${nombreDe(cuenta)}.`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo corregir la cuenta.')
      setTrabajando(false)
    }
  }

  return (
    <Modal abierto onCerrar={onCerrar} titulo={`Corregir la cuenta del cobro de la venta ${ventaRef}`}
      pie={<>
        <Button variant="outline" onClick={onCerrar}>Cancelar</Button>
        <Button disabled={trabajando || !cobro || !cuenta || motivo.trim().length < MOTIVO_MINIMO} onClick={() => void guardar()}>Corregir cuenta</Button>
      </>}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: space[3], marginBottom: space[3] }}>
        {error && <Notice tone="danger" onClose={() => setError(null)}>{error}</Notice>}
        <Notice tone="neutral">Figura: {cobros.map(figura).join(' · ')}. La factura no cambia.</Notice>
        {cobros.length > 1 && (
          <Field label="Cobro" required>
            <Select value={cobroId} onChange={(e) => { setCobroId(e.target.value); setCuenta('') }}>
              <option value="">Elegí el cobro…</option>
              {cobros.map((c) => <option key={c.id} value={c.id}>{figura(c)}</option>)}
            </Select>
          </Field>
        )}
        <Field label="Cuenta" required>
          <Select value={cuenta} disabled={!cobro} onChange={(e) => setCuenta(e.target.value)}>
            <option value="">Elegí la cuenta…</option>
            {cuentas.filter((c) => c.id !== cobro?.cuentaReal).map((c) => <option key={c.id} value={c.id}>{nombreDe(c.id)}</option>)}
          </Select>
        </Field>
      </div>
      <Field label="Motivo" required>
        <textarea className="mo-input mo-input--multi" style={{ width: '100%', boxSizing: 'border-box' }} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
      </Field>
    </Modal>
  )
}
