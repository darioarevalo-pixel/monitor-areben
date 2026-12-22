'use client'

import { useEffect, useState } from 'react'
import { Button, Field, Input, Modal, Select, color, space } from '@/components/ui'
import { leerEncargadas, type MarcaErp } from '@/lib/erp/cliente'
import { MOTIVO_CERO_MAX, MOTIVO_CERO_MIN } from '@/lib/caja/cero.core.js'

/**
 * 🎁 «Registrar venta en $0» (Bruno 21-dic, `lib/caja/cero.core.js`): el descuento a mano dejó el total en $0 ⇒ ⛔ hay forma de pago.
 * La autoriza la encargada con su PIN y lleva un motivo, que queda en la ficha de la venta. El servidor vuelve a probar el PIN.
 */
export function ModalVentaEnCero(p: Omit<Parameters<typeof ModalPinYMotivo>[0], 'titulo' | 'boton' | 'children'>) {
  return <ModalPinYMotivo {...p} titulo="Venta en $0" boton="Registrar venta en $0">Sin forma de pago. Autoriza la encargada con su PIN.</ModalPinYMotivo>
}

/** Quién autoriza, su PIN y el motivo. Lo usan la venta en $0 y la Publicidad (Bruno 22-dic). */
export function ModalPinYMotivo({ titulo, boton, children, store, trabajando, onCerrar, onRegistrar }: {
  titulo: string
  boton: string
  children: React.ReactNode
  store: MarcaErp
  trabajando: boolean
  onCerrar: () => void
  onRegistrar: (encargada: { persona: string; pin: string }, motivo: string) => void
}) {
  const [personas, setPersonas] = useState<{ usuario: string; nombre: string }[] | null>(null)
  const [persona, setPersona] = useState('')
  const [pin, setPin] = useState('')
  const [motivo, setMotivo] = useState('')
  useEffect(() => {
    let vivo = true
    leerEncargadas(store).then((r) => vivo && setPersonas(r.encargadas ?? [])).catch(() => vivo && setPersonas([]))
    return () => { vivo = false }
  }, [store])
  const falta = !persona.trim() || pin.length !== 4 || motivo.trim().length < MOTIVO_CERO_MIN
  const registrar = () => { if (!falta && !trabajando) onRegistrar({ persona: persona.trim(), pin }, motivo.trim()) }
  return (
    <Modal abierto onCerrar={onCerrar} titulo={titulo} cerrarConFondo={false}
      pie={
        <>
          <Button variant="outline" onClick={onCerrar}>Volver</Button>
          <Button variant="solid" tone="success" disabled={falta} loading={trabajando} onClick={registrar}>{boton}</Button>
        </>
      }>
      <form onSubmit={(ev) => { ev.preventDefault(); registrar() }} style={{ display: 'grid', gap: space[3] }}>
        <div style={{ color: color.mut }}>{children}</div>
        <Field label="Motivo" required>
          <Input value={motivo} maxLength={MOTIVO_CERO_MAX} onChange={(ev) => setMotivo(ev.target.value)} autoComplete="off" autoFocus />
        </Field>
        <Field label="Encargada">
          {personas && personas.length > 0
            ? <Select value={persona} onChange={(ev) => setPersona(ev.target.value)}><option value="">Elegir…</option>{personas.map((p) => <option key={p.usuario} value={p.usuario}>{p.nombre}</option>)}</Select>
            : <Input value={persona} onChange={(ev) => setPersona(ev.target.value)} placeholder="Su usuario del monitor" autoComplete="off" />}
        </Field>
        <Field label="PIN de 4 dígitos">
          <Input type="password" inputMode="numeric" maxLength={4} value={pin} onChange={(ev) => setPin(ev.target.value.replace(/\D/g, ''))} autoComplete="off" />
        </Field>
      </form>
    </Modal>
  )
}
