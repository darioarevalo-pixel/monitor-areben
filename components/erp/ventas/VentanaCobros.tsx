'use client'

/**
 * «Cobros» de la ficha (Bruno 21-dic: «a lo mucho un boton de cobros que abra un modal que marque la informacion del cobro»): lo que
 * se cobró de la venta o del cambio y desde ahí se corrige. Reemplaza a los «Corregir forma de pago…», «Corregir monto del cobro…» y
 * «Cambiar cuenta…» del «⋯»: las ventanas son las MISMAS, esta sólo las abre. Con las piezas de «Cambiar producto» (`cambio-tn.css`):
 * arriba el total (o la diferencia y lo bonificado), una tarjeta por cobro —forma de pago, monto, descuento, la caja— con SUS botones,
 * y abajo Cobrado / Pendiente.
 */

import { useEffect } from 'react'
import type { CobroDeCambio, FichaDeVenta, FilaVentaLista, PagoDeCobro } from '@/lib/erp/cliente'
import { origenDelPago } from '@/lib/erp/diferencia.core.js'
import { cuandoCorto } from '@/components/ui/PiezasLista'
import { Cu, I } from './CambiarProductoTN'

const plata = (n: number) => `$ ${Math.round(n).toLocaleString('es-AR')}`
const ICONO: Record<string, string> = { efectivo: 'billete', transferencia: 'banco', debito: 'tarjeta', credito: 'tarjeta' }

export type AccionesCobros = { registrar?: () => void; forma?: () => void; monto?: () => void; cuenta?: () => void; /** El cobro corregido «Sin pago». */ pago?: () => void }

export function VentanaCobros({ fila, ficha, pagosMp = [], cc, acciones, onCerrar }: { fila: FilaVentaLista; ficha: FichaDeVenta; pagosMp?: PagoDeCobro[]; cc: CobroDeCambio | null; acciones: AccionesCobros; onCerrar: () => void }) {
  useEffect(() => {
    const k = (ev: KeyboardEvent) => { if (ev.key === 'Escape') onCerrar() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onCerrar])
  const esCambio = fila.tipo === 'cambio'
  const pagos = ficha.pagos ?? []
  const cobrado = pagos.reduce((s, p) => s + p.monto, 0)
  const total = cc ? cc.diferencia : Number(ficha.venta.total)
  const enCard = ([['Corregir forma de pago', acciones.forma, 'cambio'], ['Corregir monto', acciones.monto, 'lapiz'], ['Cambiar cuenta', acciones.cuenta, 'banco']] as const).filter(([, f]) => !!f)
  const sub = { fontSize: 12.5, color: 'var(--mo-mut)' }

  return (
    <div className="ctn">
      <div className="velo" style={{ zIndex: 70 }}><div className="fondo" style={{ background: 'rgba(16,24,40,.45)' }} onClick={onCerrar} />
        <div className="dlg" role="dialog" aria-modal="true" aria-label="Cobros" style={{ width: 'min(520px,100%)' }}>
          <div className="hd"><Cu k="plata" tono="ok" tam="l" /><div style={{ flex: 1 }}><p>Cobros {esCambio ? 'del cambio' : 'de la venta'} {fila.ref}</p><span style={sub}>{fila.cliente}</span></div>
            <button className="ib" aria-label="Cerrar" onClick={onCerrar}><I k="x" /></button></div>
          <div className="bd" style={{ gap: 12 }}>
            <div className="antes-ahora" style={{ gridTemplateColumns: 'minmax(0,1fr)' }}><div><div className="k">{cc ? 'Diferencia' : 'Total'}</div><div className="z num">{plata(total)}</div></div></div>
            {cc && cc.bonificacion > 0 && <div className="dr"><span style={{ display: 'flex', gap: 8, alignItems: 'center' }}><I k="regalo" c="ic14" />Bonificación</span><span className="num">− {plata(cc.bonificacion)}</span></div>}

            {pagos.length === 0 ? <div style={{ ...sub, padding: '6px 2px' }}>Sin cobros.</div> : pagos.map((p, i) => {
              const medio = p.medio ?? ''
              const conMp = pagosMp.length ? pagosMp.find((x) => x.pagoId === p.id) ?? (pagos.length === 1 ? pagosMp[0] : undefined) : undefined
              const sinPago = !!conMp && !conMp.mp
              return (
                <div key={p.id ?? i} style={{ border: '1px solid var(--mo-line)', borderRadius: 14, padding: 14, background: '#fff', display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                    <Cu k={ICONO[medio] ?? 'plata'} tono="ok" />
                    <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontWeight: 700, fontSize: 14 }}>{p.cuenta ?? 'Sin dato'}</div>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                        {p.porcentaje ? <span className="pill t-ne"><I k="etiqueta" />{p.porcentaje}% sobre {plata(p.base ?? 0)}</span> : null}
                        {cc?.caja && medio === 'efectivo' && <span className={`pill ${cc.caja.abierta ? 't-ok' : 't-ne'}`}><I k="caja" />Caja {cc.caja.codigo} · {cc.caja.abierta ? 'Abierta' : 'Cerrada'}</span>}
                        {sinPago && <span className="pill t-wa"><I k="reloj" />Sin pago</span>}
                      </div>
                      {conMp?.mp && <div style={{ ...sub, marginTop: 6 }}>{[conMp.mp.origen ? origenDelPago(conMp.mp.origen) : null, conMp.mp.cuando ? cuandoCorto(conMp.mp.cuando) : null, `N° de operación ${conMp.mp.id}`].filter(Boolean).join(' · ')}</div>}</div>
                    <b className="num" style={{ fontSize: 20 }}>{plata(p.monto)}</b>
                  </div>
                  {(enCard.length > 0 || (sinPago && acciones.pago)) && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {sinPago && acciones.pago && <button className="b suave" style={{ height: 34, fontSize: 13 }} onClick={acciones.pago}><I k="banco" c="ic16" />Conectar pago</button>}
                    {enCard.map(([t, f, k]) => <button key={t} className="b" style={{ height: 34, fontSize: 13 }} onClick={f!}><I k={k} c="ic16" />{t}</button>)}
                  </div>}
                </div>
              )
            })}

            <div className="cuentas">
              <div className="r" style={{ fontWeight: 700 }}><span>Cobrado</span><span className="num">{plata(cobrado)}</span></div>
              {fila.saldo > 0 && <div className="r" style={{ color: 'var(--mo-warning-ink)', fontWeight: 700 }}><span>Pendiente</span><span className="num">{plata(fila.saldo)}</span></div>}
            </div>
          </div>
          <div className="ft">
            <button className="b" onClick={onCerrar}>Cerrar</button>
            {acciones.registrar && <button className="b p" onClick={acciones.registrar}><I k="plata" c="ic16" />Registrar cobro</button>}
          </div>
        </div>
      </div>
    </div>
  )
}
