'use client'

/**
 * Los avisos de Mercado Pago de cada cuenta cargada (Tablero 2271 › CODIGO ítem 954, Bruno 13-dic). Sólo admin.
 *
 * MP avisa «llegó un pago» y el monitor lo lee en el momento: la transferencia se confirma sin esperar a que la
 * búsqueda la muestre. Para prenderlos, en cada cuenta (Darío la suya, Bruno la de Areben Comercial) se pega en MP la
 * DIRECCIÓN de acá y se trae de MP la CLAVE SECRETA, que se carga acá y queda junto a la llave (⛔ viaja de vuelta).
 * Sin clave, la cuenta sigue con la búsqueda sola, como antes.
 */

import { useState } from 'react'
import { Badge, Button, CopyButton, Field, Input, Modal, Notice, SectionCard, color, space, useToast } from '@/components/ui'
import type { Marca } from '@/lib/nav.datos'
import { cargarClaveAviso, direccionDeAvisos, type Cuenta, type EstadoAvisos } from '@/lib/pagos-recibidos/cliente'

const fecha = (iso: string) =>
  new Intl.DateTimeFormat('es-AR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Argentina/Buenos_Aires',
  }).format(new Date(iso))

export function AvisosMp({ marca, cuentas, avisos, onCambio }: { marca: Marca; cuentas: Cuenta[]; avisos: Record<number, EstadoAvisos>; onCambio: () => void }) {
  const [cuenta, setCuenta] = useState<Cuenta | null>(null)
  const [clave, setClave] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const toast = useToast()

  function cerrar() {
    setCuenta(null)
    setClave('')
    setError(null)
  }

  async function guardar() {
    if (!cuenta) return
    setOcupado(true)
    setError(null)
    try {
      await cargarClaveAviso(marca, cuenta.cuenta_id, clave)
      toast.ok(`Se guardó la clave de los avisos de ${cuenta.nombre}.`)
      cerrar()
      onCambio()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar la clave.')
    } finally {
      setOcupado(false)
    }
  }

  return (
    <>
      <SectionCard title="Avisos de Mercado Pago">
        <div style={{ display: 'flex', flexDirection: 'column', gap: space[3] }}>
          {cuentas.map((c) => {
            const a = avisos[c.cuenta_id]
            return (
              <div key={c.cuenta_id} style={{ display: 'flex', flexDirection: 'column', gap: space[1] }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: space[2], flexWrap: 'wrap' }}>
                  <span>
                    <strong>{c.nombre}</strong>{' '}
                    {a?.clave ? <Badge tone="success">Clave cargada</Badge> : <Badge tone="neutral">Sin clave</Badge>}
                    <span style={{ color: color.mut }}>
                      {a?.ultimo ? ` · último aviso el ${fecha(a.ultimo)}` : a?.clave ? ' · ningún aviso recibido' : ''}
                    </span>
                  </span>
                  <span style={{ display: 'flex', gap: space[2] }}>
                    <CopyButton getText={() => direccionDeAvisos(c.cuenta_id)} label="Copiar dirección" />
                    <Button size="sm" variant="outline" onClick={() => setCuenta(c)}>
                      {a?.clave ? 'Cambiar clave' : 'Cargar clave'}
                    </Button>
                  </span>
                </div>
              </div>
            )
          })}
        </div>
      </SectionCard>

      <Modal
        abierto={!!cuenta}
        onCerrar={cerrar}
        cerrarConFondo={false}
        titulo={`Clave de los avisos de ${cuenta?.nombre ?? ''}`}
        pie={
          <>
            <Button variant="outline" onClick={cerrar}>
              Cancelar
            </Button>
            <Button onClick={guardar} loading={ocupado} disabled={!clave.trim()}>
              Guardar
            </Button>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: space[3] }}>
          <Field label="Clave secreta">
            <Input type="password" placeholder="Mercado Pago › Webhooks › Clave secreta" value={clave} onChange={(e) => setClave(e.target.value)} autoComplete="off" spellCheck={false} />
          </Field>
          {error && <Notice tone="danger">{error}</Notice>}
        </div>
      </Modal>
    </>
  )
}
