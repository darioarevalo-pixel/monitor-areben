'use client'

import { useEffect, useState } from 'react'
import { Button, Field, Input, Select, color, font, radius, space, weight } from '@/components/ui'
import { leerEncargadas, type MarcaErp } from '@/lib/erp/cliente'
import { storeCaja } from '@/lib/caja/marca'

/** Los motivos del ítem 769 (Bruno, 2/3-dic), en sus palabras. «Otro» pide escribirlo. */
export const MOTIVOS_PIN = ['Transferencia mal hecha', 'Monto erróneo', 'El sistema no la vio'] as const

/**
 * «Autoriza la encargada» cuando la plata llegó y el sistema ⛔ la conecta (ítem 769, Bruno 3-dic): sin esto la cajera marcaba
 * «Transfirió a otra cuenta» para poder imprimir el ticket. La MISMA lista de encargadas y el MISMO PIN que vender sin stock
 * (`ModalSinStock`). `pago`: el que la cajera marcó en la lista como de esta clienta (opcional).
 */
export function PinTransferencia({ pago, enviando, onVolver, onAutorizar }: {
  pago: { id: string; texto: string } | null
  enviando: boolean
  onVolver: () => void
  onAutorizar: (d: { encargada: { persona: string; pin: string }; motivo: string; operacion: string }) => void
}) {
  const [personas, setPersonas] = useState<{ usuario: string; nombre: string }[] | null>(null)
  const [persona, setPersona] = useState('')
  const [pin, setPin] = useState('')
  const [motivo, setMotivo] = useState<string | null>(null)
  const [otro, setOtro] = useState('')
  const [operacion, setOperacion] = useState('')
  useEffect(() => {
    let vivo = true
    leerEncargadas(storeCaja() as MarcaErp).then((r) => vivo && setPersonas(r.encargadas ?? [])).catch(() => vivo && setPersonas([]))
    return () => { vivo = false }
  }, [])
  const texto = motivo === 'otro' ? otro.trim() : motivo ?? ''
  const falta = texto.length < 3 || !persona.trim() || pin.length !== 4
  const autorizar = () => { if (!falta && !enviando) onAutorizar({ encargada: { persona: persona.trim(), pin }, motivo: texto, operacion: operacion.trim() }) }
  return (
    <form onSubmit={(ev) => { ev.preventDefault(); autorizar() }}
      style={{ display: 'grid', gap: space[2], padding: space[2], border: `1px solid ${color.line2}`, borderRadius: radius.md, background: color.surface }}>
      <span style={{ fontSize: font.sm, fontWeight: weight.semibold }}>La plata llegó pero el sistema no la conecta: ¿qué pasó?</span>
      <div style={{ display: 'flex', gap: space[2], flexWrap: 'wrap' }}>
        {MOTIVOS_PIN.map((m) => (
          <Button key={m} type="button" size="sm" variant={motivo === m ? 'solid' : 'outline'} onClick={() => setMotivo(m)}>{m}</Button>
        ))}
        <Button type="button" size="sm" variant={motivo === 'otro' ? 'solid' : 'outline'} onClick={() => setMotivo('otro')}>Otro</Button>
      </div>
      {motivo === 'otro' && (
        <Field label="Motivo">
          <Input value={otro} onChange={(e) => setOtro(e.target.value)} maxLength={200} autoComplete="off" />
        </Field>
      )}
      <span style={{ fontSize: font.xs, color: color.mut }}>
        {pago ? `Pago de Mercado Pago de esta clienta: ${pago.texto}.` : 'Si el pago está en la lista de abajo, tocá «Es éste» en ese pago.'}
      </span>
      <div style={{ display: 'flex', gap: space[2], flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <Field label="N° de operación (opcional)">
          <Input value={operacion} onChange={(e) => setOperacion(e.target.value)} maxLength={60} autoComplete="off" style={{ width: 200 }} />
        </Field>
        <Field label="Encargada">
          {personas && personas.length > 0
            ? <Select value={persona} onChange={(ev) => setPersona(ev.target.value)}><option value="">Elegir…</option>{personas.map((p) => <option key={p.usuario} value={p.usuario}>{p.nombre}</option>)}</Select>
            : <Input value={persona} onChange={(ev) => setPersona(ev.target.value)} placeholder="Su usuario del monitor" autoComplete="off" />}
        </Field>
        <Field label="PIN de 4 dígitos">
          <Input type="password" inputMode="numeric" maxLength={4} value={pin} onChange={(ev) => setPin(ev.target.value.replace(/\D/g, ''))} autoComplete="off" style={{ width: 120 }} />
        </Field>
      </div>
      <div style={{ display: 'flex', gap: space[2] }}>
        <Button type="submit" size="sm" tone="success" disabled={falta} loading={enviando}>Autorizar y cobrar</Button>
        <Button type="button" size="sm" variant="outline" onClick={onVolver}>Volver</Button>
      </div>
    </form>
  )
}
