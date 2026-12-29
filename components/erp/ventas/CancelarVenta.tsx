'use client'
/**
 * La ventana «¿Cancelar la venta #N?» (Bruno 14-dic-2026; maqueta aprobada https://claude.ai/artifact/BVAmCzCa7AE2EY3yaqmrjv).
 * Motivo obligatorio (5) · con «Sin stock», el producto que falta (≥ 1, obligatorio; con uno solo viene marcado) lleva el Ajuste de
 * stock y lo demás «Vuelve a» · Devolver la plata / Dejar saldo a favor · «Volver» / «Cancelar venta». La regla vive en
 * `lib/erp/cancelar.core.js`; el servidor (`api/_erp-cancelar.js`) la vuelve a chequear.
 * ⛔ Notificar por e-mail: Tienda Nube se cancela a mano (Bruno 14-dic), y ahí se le avisa al cliente.
 */
import { useEffect, useState } from 'react'
import { cancelarVenta, type CancelacionHecha, type CierreDeVenta, type DevolucionDeVenta, type FichaDeVenta } from '@/lib/erp/cliente'
import { MOTIVOS_CANCELAR, faltaParaCancelar, frenoDeCancelar } from '@/lib/erp/cancelar.core.js'
import { NOMBRE_DEPOSITO } from '@/lib/erp/stock.core.js'
import { seAjustan } from '@/lib/erp/no-encontrado.core.js'
import type { IncidenciaNoEncontrado, MarcaErp } from '@/lib/erp/cliente'
import { preguntaCajaDeHoy } from '@/lib/erp/ajuste-cierre.core.js'
import { AjusteDeCaja } from './AjusteDeCaja'
import { Cu, I } from './CambiarProductoTN'

const plata = (n: number) => `$ ${Math.round(n).toLocaleString('es-AR')}`
const ICONO: Record<string, string> = { sin_stock: 'cajavacia', arrepentimiento: 'retorno', no_retiro: 'reloj', duplicado: 'igual', otro: 'puntos' }

export function CancelarVenta({ marca, ventaRef, pedido, ficha, dev, cierre = null, incidencia = null, renglon, onCerrar, onListo, onCambiarProducto }: {
  marca: MarcaErp
  ventaRef: string
  /** El número del pedido de Tienda Nube, si es de la tienda. */
  pedido: string | number | null
  ficha: FichaDeVenta
  dev: DevolucionDeVenta
  /** La caja donde entró la plata: ya cerrada y en efectivo ⇒ pregunta si salió de la caja de hoy (Bruno 24-dic). */
  cierre?: CierreDeVenta | null
  /** Lo que la preparación no encontró (Bruno 29-dic): viene marcado «Sin stock» y se ajusta en el Depósito, si así queda en 0 (`seAjustan`). */
  incidencia?: IncidenciaNoEncontrado | null
  /** Cómo se dibuja un producto en la ficha (la misma forma). */
  renglon: (l: FichaDeVenta['lineas'][number], extra: React.ReactNode) => React.ReactNode
  onCerrar: () => void
  onListo: (r: CancelacionHecha) => void
  /** «Cambiar producto»: antes de cancelar por «Sin stock», ofrecerle otro (Bruno 14-dic: «se le ofrece siempre cambiarlo»). */
  onCambiarProducto: (() => void) | null
}) {
  const lineas = ficha.lineas.filter((l) => !l.devuelta)
  const noEncontrados = incidencia?.productos.filter((p) => p.estado === 'falta') ?? []
  const esNoEncontrado = (l: (typeof lineas)[number]) => noEncontrados.some((v) => String(v.product_id) === String(l.producto) && String(v.size_id) === String(l.talle))
  const enDeposito = (l: (typeof lineas)[number]) => seAjustan(incidencia, [{ product_id: l.producto, size_id: l.talle, cantidad: Number(l.cantidad) }])
  const [motivo, setMotivo] = useState(noEncontrados.length ? 'sin_stock' : '')
  const [porque, setPorque] = useState('')
  const [sinStock, setSinStock] = useState<string[]>(lineas.length === 1 ? [lineas[0].id] : lineas.filter(esNoEncontrado).map((l) => l.id))
  const hayPlata = dev.pagadoEnPlata > 0
  const [forma, setForma] = useState<'plata' | 'saldo'>('plata')
  const [deHoy, setDeHoy] = useState<boolean | null>(null)
  const [cliDoc, setCliDoc] = useState('')
  const [cliNombre, setCliNombre] = useState('')
  const [trabajando, setTrabajando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    const k = (ev: KeyboardEvent) => { if (ev.key === 'Escape' && !trabajando) onCerrar() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onCerrar, trabajando])

  const ss = motivo === 'sin_stock'
  const empaquetado = dev.vueltaSiAnula === 'a_desarmar'
  const deposito = NOMBRE_DEPOSITO[ficha.venta.deposito as keyof typeof NOMBRE_DEPOSITO] ?? ficha.venta.deposito
  const destino = empaquetado ? `Pedidos cancelados · ${deposito}` : deposito
  const formaElegida = hayPlata ? forma : 'plata'
  const preguntaHoy = preguntaCajaDeHoy(cierre, formaElegida)
  const pideClienta = formaElegida === 'saldo' && !ficha.cliente
  const freno = frenoDeCancelar({ vuelta: dev.vueltaSiAnula, motivo })
  const falta = freno ?? (faltaParaCancelar({ motivo, porque, sinStock: ss ? sinStock : [] }) || (pideClienta && !(cliDoc.trim() && cliNombre.trim()) ? 'Falta el documento y el nombre de la clienta.' : '') || (preguntaHoy && deHoy == null ? 'Falta decir si salió plata de la caja de hoy.' : ''))
  const medios = ficha.pagos.filter((p) => p.medio !== 'cuenta' && p.medio !== 'saldo').map((p) => p.cuenta ?? p.medio).filter(Boolean).join(', ')

  const confirmar = async () => {
    setTrabajando(true)
    setError(null)
    try {
      const r = await cancelarVenta(marca, { ventaId: ficha.venta.id, motivo, porque, sinStock: ss ? sinStock : [], ...(noEncontrados.length ? { noEncontrado: true } : {}), devolucion: { forma: formaElegida }, ...(preguntaHoy ? { cajaDeHoy: deHoy === true } : {}),
        ...(pideClienta ? { cliente: { doc: cliDoc.trim(), nombre: cliNombre.trim() } } : {}) })
      onListo(r)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo cancelar.')
      setTrabajando(false)
    }
  }

  return (
    <div className="ctn">
      <div className="velo" style={{ zIndex: 80 }}><div className="fondo" style={{ background: 'rgba(16,24,40,.45)' }} onClick={() => { if (!trabajando) onCerrar() }} />
        <aside className="ficha" style={{ width: 'min(720px,100%)' }} role="dialog" aria-modal="true" aria-label={`¿Cancelar la venta ${ventaRef}?`}>
          <div className="fh"><Cu k="anular" tono="ro" tam="s" /><span className="tt">¿Cancelar la venta {ventaRef}?</span>{pedido != null && <span className="w">Pedido {pedido}</span>}
            <button className="ib" aria-label="Cerrar" style={{ marginLeft: 'auto' }} disabled={trabajando} onClick={onCerrar}><I k="x" /></button></div>
          <div style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: 14, overflowY: 'auto' }}>
            <div><span className="lbl">Motivo</span>
              <div className="tiles" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(110px,1fr))' }}>{MOTIVOS_CANCELAR.map(([k, t]) => (
                <button key={k} className={`tile ${motivo === k ? 'on' : ''}`} style={{ minHeight: 64 }} aria-pressed={motivo === k} onClick={() => setMotivo(k)}><Cu k={ICONO[k]} tono="ne" tam="s" />{t}</button>))}</div>
              {motivo === 'otro' && <div className="campo chico" style={{ marginTop: 8 }}><input autoFocus placeholder="Por qué se cancela" aria-label="Por qué se cancela" value={porque} onChange={(e) => setPorque(e.target.value)} /></div>}
              {ss && onCambiarProducto && <div className="rq" style={{ marginTop: 8, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}><I k="cambio" c="ic14" />Antes, ofrecerle otro producto:
                <button className="b" onClick={onCambiarProducto}><I k="cambio" c="ic14" />Cambiar producto</button></div>}
            </div>
            <div><span className="lbl">Productos</span>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>{lineas.map((l) => {
                const marcado = ss && sinStock.includes(l.id)
                const extra = <>
                  {ss && lineas.length > 1 && <button className={`bch ${marcado ? 'on' : ''}`} aria-pressed={marcado}
                    style={marcado ? { borderColor: 'var(--mo-danger-border)', background: 'var(--mo-danger-bg)', color: 'var(--mo-danger-ink)' } : undefined}
                    onClick={() => setSinStock((s) => (s.includes(l.id) ? s.filter((x) => x !== l.id) : [...s, l.id]))}>Sin stock</button>}
                </>
                return (
                  <div key={l.id}>
                    {renglon(l, extra)}
                    {marcado && esNoEncontrado(l) ? enDeposito(l).map((a: { cantidad: number }) => <div key="d" className="ajuste" style={{ marginTop: 6 }}><Cu k="ajuste" tono="am" tam="s" /><span className="x"><span>Ajuste de stock · − Negativo {a.cantidad}</span><span>{(NOMBRE_DEPOSITO as Record<string, string>)[incidencia?.deposito ?? ''] ?? ''}</span></span></div>)
                      : marcado && !empaquetado
                      ? <div className="ajuste" style={{ marginTop: 6 }}><Cu k="ajuste" tono="am" tam="s" /><span className="x"><span>Ajuste de stock · − Negativo {l.cantidad}</span><span>{deposito}</span></span></div>
                      : motivo ? <div className="adx" style={{ marginTop: 4 }}><span className="pill t-ok"><I k="retorno" />Vuelve a {destino}</span></div> : null}
                  </div>
                )
              })}</div>
            </div>
            {hayPlata ? (
              <div><span className="lbl">Devolución</span>
                <div className="tiles" style={{ gridTemplateColumns: 'repeat(2,minmax(0,1fr))' }}>
                  <button className={`tile ${forma === 'plata' ? 'on' : ''}`} aria-pressed={forma === 'plata'} onClick={() => setForma('plata')}><Cu k="baja" tono="ne" tam="s" /><span>Devolver la plata · {plata(dev.pagadoEnPlata)}{medios && <><br /><small>{medios}</small></>}</span></button>
                  <button className={`tile ${forma === 'saldo' ? 'on' : ''}`} aria-pressed={forma === 'saldo'} onClick={() => setForma('saldo')}><Cu k="regalo" tono="ne" tam="s" /><span>Dejar saldo a favor · {plata(dev.aLista)}<br /><small>Para otra compra</small></span></button>
                </div>
              </div>
            ) : <div className="rq">No entró plata: no hay nada que devolver.</div>}
            {preguntaHoy && cierre && (
              <div><span className="lbl">¿Salió plata de la caja de hoy?</span>
                <div className="tiles" style={{ gridTemplateColumns: 'repeat(2,minmax(0,1fr))' }}>
                  <button className={`tile ${deHoy === true ? 'on' : ''}`} aria-pressed={deHoy === true} disabled={!cierre.hoy} onClick={() => setDeHoy(true)}><span>Sí · {plata(cierre.efectivo)}<br /><small>{cierre.hoy ? `Salida de la caja ${cierre.hoy}` : 'No hay una caja abierta'}</small></span></button>
                  <button className={`tile ${deHoy === false ? 'on' : ''}`} aria-pressed={deHoy === false} onClick={() => setDeHoy(false)}><span>No<br /><small>Se ajusta la caja {cierre.codigo}</small></span></button>
                </div>
                {deHoy === false && <div style={{ marginTop: 8 }}><AjusteDeCaja cierre={cierre} efectivo={0} /></div>}
              </div>
            )}
            {pideClienta && (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <div className="campo chico" style={{ flex: 1 }}><input placeholder="Documento de la clienta" aria-label="Documento de la clienta" value={cliDoc} onChange={(e) => setCliDoc(e.target.value)} /></div>
                <div className="campo chico" style={{ flex: 1 }}><input placeholder="Nombre" aria-label="Nombre" value={cliNombre} onChange={(e) => setCliNombre(e.target.value)} /></div>
              </div>
            )}
            {error && <div className="aviso">{error}</div>}
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', justifyContent: 'flex-end', padding: '14px 20px 18px', borderTop: '1px solid var(--mo-line)' }}>
            <span style={{ marginRight: 'auto', fontSize: 12.5, color: falta ? 'var(--mo-mut)' : 'var(--mo-ink2)' }}>{falta || `No se deshace.${ficha.facturada ? ' Tiene factura: después va la nota de crédito.' : ''}`}</span>
            <button className="b" disabled={trabajando} onClick={onCerrar}>Volver</button>
            <button className="b ro-solid" disabled={!!falta || trabajando} onClick={() => void confirmar()}>{trabajando ? 'Cancelando…' : 'Cancelar venta'}</button>
          </div>
        </aside>
      </div>
    </div>
  )
}
