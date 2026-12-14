'use client'

/**
 * Los avisos de Mercado Pago de cada cuenta cargada (Tablero 2271 › CODIGO ítem 954, Bruno 13-dic). Sólo admin.
 *
 * MP avisa «llegó un pago» y el monitor lo lee en el momento: la transferencia se confirma sin esperar a que la
 * búsqueda la muestre. Se prende en MP, en cada cuenta: la app de la llave › **IPN** › la DIRECCIÓN de acá + «Pagos».
 *
 * 🔑 13-dic: el que avisa las transferencias es IPN, y su firma ⛔ valida ⇒ la clave de los Webhooks ⛔ hace falta y el
 * bloque ya ⛔ la pide (decía «Sin clave» en cuentas que avisaban bien, Bruno: «corregí el cartel de sin clave»). Lo que
 * dice es lo que importa: si los avisos LLEGAN. La clave sigue guardándose en el servidor (`clave-aviso`) por si MP la
 * empieza a usar.
 */

import { Badge, CopyButton, SectionCard, color, space } from '@/components/ui'
import { direccionDeAvisos, type Cuenta, type EstadoAvisos } from '@/lib/pagos-recibidos/cliente'

const fecha = (iso: string) =>
  new Intl.DateTimeFormat('es-AR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Argentina/Buenos_Aires',
  }).format(new Date(iso))

export function AvisosMp({ cuentas, avisos }: { cuentas: Cuenta[]; avisos: Record<number, EstadoAvisos> }) {
  return (
    <SectionCard title="Avisos de Mercado Pago">
      <div style={{ display: 'flex', flexDirection: 'column', gap: space[3] }}>
        {cuentas.map((c) => {
          const ultimo = avisos[c.cuenta_id]?.ultimo
          return (
            <div key={c.cuenta_id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: space[2], flexWrap: 'wrap' }}>
              <span>
                <strong>{c.nombre}</strong>{' '}
                {ultimo ? <Badge tone="success">Activos</Badge> : <Badge tone="neutral">Sin avisos</Badge>}
                {ultimo && <span style={{ color: color.mut }}>{` · último aviso el ${fecha(ultimo)}`}</span>}
              </span>
              <CopyButton getText={() => direccionDeAvisos(c.cuenta_id)} label="Copiar dirección" />
            </div>
          )
        })}
      </div>
    </SectionCard>
  )
}
