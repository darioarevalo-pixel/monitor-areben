'use client'
/** El cobro del pedido: con qué paga y cuánto. Lo usan «Continuar al cobro» (con Cuenta corriente) y «Cargar pago» de la ficha (sin). */
import { useState } from 'react'
import { Button, Field, Input, Modal, Notice, formatMoney } from '@/components/ui'
import { CampoCuentaReal } from '@/components/erp/ventas/CampoCuentaReal'
import { pideCuentaReal } from '@/lib/erp/cobro-destino.core.js'
import { parsearMonto } from '@/lib/compromisos/plata.core.js'
import { diaArgentino } from '@/lib/envios/portal.core.js'
import type { CobroMayorista } from '@/lib/erp/cliente'

export type PagoElegido = { monto: number; cuenta: string; cuentaReal?: string; ref: string }
type Forma = 'efectivo' | 'transferencia' | 'cuenta'

export function Cobro({ titulo, boton, debe, cobro, cuentaCorriente, error, guardando, onCerrar, onConfirmar }: {
  titulo: string; boton: string; debe: number; cobro: CobroMayorista
  /** Si el cliente la tiene habilitada; sin este dato la forma ⛔ aparece («Cargar pago»). */
  cuentaCorriente?: boolean
  error: string; guardando: boolean; onCerrar: () => void
  /** `null` = a cuenta corriente: ⛔ entra plata. */
  onConfirmar: (p: PagoElegido | null) => void
}) {
  // Una clave por ventana: el reintento es el MISMO pago.
  const [ref] = useState(() => crypto.randomUUID())
  const [hoy] = useState(() => diaArgentino(Date.now()))
  const [forma, setForma] = useState<Forma | null>(null)
  const [texto, setTexto] = useState(String(debe))
  const [cuentaReal, setCuentaReal] = useState('')
  const cuenta = forma && forma !== 'cuenta' ? cobro.cuentas[forma] : null
  const pide = !!cuenta && pideCuentaReal({ cuenta, rutas: cobro.rutas, cuentasReales: cobro.cuentasReales, marca: 'stunned', canal: 'mayorista', fecha: hoy })
  const monto = forma === 'cuenta' ? 0 : parsearMonto(texto)
  const vale = forma === 'cuenta' || (!!cuenta && monto > 0 && (!pide || !!cuentaReal))
  const queda = Math.round((debe - (monto > 0 ? monto : 0)) * 100) / 100
  const FORMAS: Array<[Forma, string, boolean, string?]> = [
    ['efectivo', 'Efectivo', !!cobro.cuentas.efectivo], ['transferencia', 'Transferencia', !!cobro.cuentas.transferencia],
    ...(cuentaCorriente === undefined ? [] : [['cuenta', 'Cuenta corriente', cuentaCorriente, 'Este cliente no tiene cuenta corriente'] as [Forma, string, boolean, string]]),
  ]
  return (
    <Modal abierto onCerrar={guardando ? () => {} : onCerrar} titulo={titulo} cerrarConFondo={false} pie={<>
      <Button onClick={onCerrar} disabled={guardando}>Cancelar</Button>
      <Button variant="solid" tone="success" loading={guardando} disabled={!vale}
        onClick={() => onConfirmar(forma === 'cuenta' ? null : { monto, cuenta: cuenta!.id, ref, ...(pide ? { cuentaReal } : {}) })}>{boton}</Button>
    </>}>
      <div style={{ display: 'grid', gap: 14 }}>
        <div className="may-li"><b>{cuentaCorriente === undefined ? 'Pendiente' : 'Total'}</b><span className="may-total may-num">{formatMoney(debe)}</span></div>
        <div>
          <div className="may-mut" style={{ marginBottom: 6 }}>Forma de pago</div>
          <div className="may-formas" role="group" aria-label="Forma de pago">
            {FORMAS.map(([k, t, sirve, porque]) => (
              <button key={k} type="button" style={{ height: 'auto' }} aria-pressed={forma === k} disabled={!sirve} onClick={() => { setForma(k); setCuentaReal('') }}>
                {t}{!sirve && porque && <span className="may-mut" style={{ display: 'block', fontSize: 11, fontWeight: 400 }}>{porque}</span>}
              </button>
            ))}
          </div>
        </div>
        {forma !== 'cuenta' && <Field label="Monto"><Input value={texto} inputMode="decimal" onChange={(e) => setTexto(e.target.value)} /></Field>}
        {pide && <CampoCuentaReal cuentas={cobro.cuentasReales} valor={cuentaReal} onCambio={setCuentaReal} />}
        {queda === 0 ? <div className="may-li"><b style={{ color: 'var(--mo-success-ink)' }}>Pagado</b></div>
          : <div className="may-li"><span>{queda > 0 ? 'Pendiente' : 'A favor del cliente'}</span><b className="may-num" style={{ color: queda > 0 ? 'var(--mo-danger-ink)' : undefined }}>{formatMoney(Math.abs(queda))}</b></div>}
        {error && <Notice tone="danger">{error}</Notice>}
      </div>
    </Modal>
  )
}
