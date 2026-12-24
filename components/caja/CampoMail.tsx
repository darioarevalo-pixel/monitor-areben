'use client'

import { Button, Input, space } from '@/components/ui'
import { DOMINIOS_MAIL, completarMail, mailOk } from '@/lib/caja/mail'

/**
 * El mail del ticket con los botones de dominio (Bruno, 13-oct: «para simplificar la carga»). Lo usan el
 * pie del pedido y el cobro: un mail a medio escribir apaga «Finalizar venta» / «Validar transferencia», y
 * en el cobro se corrige ahí mismo o se cobra «Sin mail» (⛔ hay que volver al pedido).
 */
export function CampoMail({ valor, onCambio, sinMail = false }: { valor: string; onCambio: (m: string) => void; /** El botón «Sin mail» (el cobro). */ sinMail?: boolean }) {
  const ok = mailOk(valor)
  return (
    <div style={{ display: 'grid', gap: space[1] }}>
      <Input type="email" autoComplete="off" spellCheck={false} value={valor} invalid={!ok} onChange={(e) => onCambio(e.target.value)} placeholder="nombre@mail.com" />
      <div style={{ display: 'flex', gap: space[1], flexWrap: 'wrap' }}>
        {DOMINIOS_MAIL.map((d) => (
          <Button key={d} variant="outline" size="sm" onClick={() => onCambio(completarMail(valor, d))}>
            @{d}
          </Button>
        ))}
        {sinMail && valor.trim() && (
          <Button variant="ghost" size="sm" onClick={() => onCambio('')}>
            Sin mail
          </Button>
        )}
      </div>
    </div>
  )
}
