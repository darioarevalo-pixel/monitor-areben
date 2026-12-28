'use client'
/** Un pedido: sus pasos, los productos, los pagos y lo que se puede hacer. Una ventana por vez: cobrar, facturar y anular la reemplazan. */
import { useState } from 'react'
import { Button, Field, Input, Modal, Notice, StatusPill, formatMoney, useToast, type Tone } from '@/components/ui'
import { cuandoCorto } from '@/components/ui/PiezasLista'
import { FacturarPedido, LETRA, descargarFactura, numeroComprobante } from '@/components/panel/FacturasCliente'
import { codigoPedido, estadoDelPedido, pagoDelPedido, PASOS, pasoDe } from '@/lib/erp/mayorista.core.js'
import {
  anularPedidoMayorista, clienteDePedidoMayorista, cobrarPedidoMayorista, facturarPedidoMayorista, leerFiscalMayorista, leerPedidoMayorista, pasoPedidoMayorista,
  type FichaMayorista, type LineaMayorista,
} from '@/lib/erp/cliente'
import { Cobro } from './Cobro'
import { ElegirCliente } from './ElegirCliente'

const mensaje = (e: unknown) => (e instanceof Error ? e.message : 'No se pudo: volvé a intentar.')
const LUGAR: Record<string, string> = { local: 'Local', deposito: 'Dep.', en_camino: 'En camino' }

export function FichaPedido({ ficha, puede, aviso = '', onFicha, onCerrar, onEditar }: {
  ficha: FichaMayorista; puede: (permiso: string) => boolean
  /** Lo que quedó pendiente de decir al abrirla (el pago que no entró). */
  aviso?: string
  onFicha: (f: FichaMayorista) => void; onCerrar: () => void; onEditar: () => void
}) {
  const toast = useToast()
  const [ventana, setVentana] = useState<'cobro' | 'factura' | 'anular' | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState(aviso)
  const [motivo, setMotivo] = useState('')
  const p = ficha.pedido
  const codigo = codigoPedido(p.numero)
  const estado = estadoDelPedido(p), pago = pagoDelPedido(p)
  const anulado = p.etapa === 'anulado', despachado = p.etapa === 'despachado'
  const facturado = !!ficha.facturacion?.entera || (ficha.facturacion?.partes ?? 0) > 0
  const frenado = p.falta > 0 && !p.cuenta

  async function hacer(fn: () => Promise<FichaMayorista>, listo: string) {
    setOcupado(true); setError('')
    try { onFicha(await fn()); setVentana(null); toast.ok(listo) } catch (e) { setError(mensaje(e)) } finally { setOcupado(false) }
  }
  const mover = (paso: 'preparar' | 'preparado' | 'despachado', listo: string) => hacer(async () => (await pasoPedidoMayorista({ pedidoId: p.id, paso })).ficha, listo)
  const abrir = (v: typeof ventana) => { setError(''); setVentana(v) }

  if (ventana === 'cobro') {
    return <Cobro titulo={`Cargar pago · ${codigo}`} boton="Cargar pago" debe={p.falta} cobro={ficha.cobro} error={error} guardando={ocupado} onCerrar={() => abrir(null)}
      onConfirmar={(x) => { if (x) hacer(() => cobrarPedidoMayorista(ficha, x), 'Pago cargado.') }} />
  }
  if (ventana === 'factura' && p.cliente) {
    return <FacturarPedido pedidoId={p.id} clienteId={p.cliente.id} total={p.total} envio={p.envio || null} preparado={p.etapa === 'preparado' || despachado} onCerrar={() => abrir(null)}
      leer={leerFiscalMayorista} facturar={facturarPedidoMayorista}
      onHecha={async (f) => {
        setVentana(null); toast.ok(`Factura ${LETRA[f.tipo] ?? ''} ${numeroComprobante(f)} hecha.`)
        await descargarFactura(f).catch(() => toast.error('No se pudo hacer el PDF.'))
        await leerPedidoMayorista(p.id).then(onFicha).catch(() => {})
      }} />
  }
  if (ventana === 'anular') {
    return (
      <Modal abierto onCerrar={() => abrir(null)} titulo={`Anular el pedido ${codigo}`} pie={<>
        <Button onClick={() => abrir(null)} disabled={ocupado}>Volver</Button>
        <Button variant="solid" tone="danger" loading={ocupado} disabled={!motivo.trim()} onClick={() => hacer(async () => (await anularPedidoMayorista({ pedidoId: p.id, motivo })).ficha, 'Pedido anulado.')}>Anular pedido</Button>
      </>}>
        <div style={{ display: 'grid', gap: 12 }}>
          <div>{p.unidades === 1 ? 'Vuelve 1 unidad' : `Vuelven ${p.unidades} unidades`} al Disponible.{p.pagado > 0 && ` Quedan ${formatMoney(p.pagado)} a favor del cliente.`}</div>
          <Field label="Motivo"><Input value={motivo} maxLength={300} onChange={(e) => setMotivo(e.target.value)} /></Field>
          {error && <Notice tone="danger">{error}</Notice>}
        </div>
      </Modal>
    )
  }

  const grupos = new Map<number, LineaMayorista[]>()
  for (const l of [...ficha.lineas].sort((a, b) => a.sizeId - b.sizeId)) grupos.set(l.productId, [...(grupos.get(l.productId) ?? []), l])
  return (
    <Modal abierto onCerrar={onCerrar} ancho="xl" pie={<Button onClick={onCerrar}>Cerrar</Button>} titulo={<span style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
      Pedido {codigo} · {cuandoCorto(p.recibido_en)} <StatusPill tone={estado.tono} label={estado.texto} />{pago && <StatusPill tone={pago.tono as Tone} label={pago.texto} />}
    </span>}>
      <div className="may-pasos">{PASOS.map((t, i) => <div key={t} className={!anulado && i <= pasoDe(p.etapa) ? 'hecho' : ''}>{t}</div>)}</div>
      {error && <Notice tone="danger" style={{ marginBottom: 12 }}>{error}</Notice>}
      {!anulado && ficha.delLocal && (
        <Notice tone={ficha.delLocal.falta > 0 ? 'warning' : 'info'} style={{ marginBottom: 12 }}>
          {[ficha.delLocal.mandar > 0 && `${ficha.delLocal.mandar} en el Local`, ficha.delLocal.enCamino > 0 && `${ficha.delLocal.enCamino} en camino al Depósito`, ficha.delLocal.falta > 0 && `${ficha.delLocal.falta} sin stock`].filter(Boolean).join(' · ')}
        </Notice>
      )}
      <div className="may-ficha">
        <div>
          <h3>Productos</h3>
          {[...grupos].map(([id, ls]) => {
            const n = ls.reduce((s, l) => s + l.cantidad, 0)
            return (
              <div key={id} className="may-renglon" style={{ padding: '9px 0' }}>
                <div>
                  <b>{ls[0].nombre}</b>
                  {ls.map((l) => (
                    <div key={l.sizeId} className="may-mut">{l.talle ?? '—'} × {l.cantidad} · {formatMoney(l.precio)}
                      {l.saleDe.length > 0 && !anulado && ` · ${l.saleDe.map((s) => `${LUGAR[s.deposito] ?? s.deposito} ${s.cantidad}`).join(' · ')}`}</div>
                  ))}
                </div>
                <div style={{ textAlign: 'right' }}><b className="may-num">{formatMoney(ls.reduce((s, l) => s + l.precio * l.cantidad, 0))}</b><div className="may-mut">{n} {n === 1 ? 'unidad' : 'unidades'}</div></div>
              </div>
            )
          })}
          <div style={{ display: 'grid', gap: 6, paddingTop: 12 }}>
            {p.descuento > 0 && <div className="may-li"><span>Descuento</span><b>{p.descuento} %</b></div>}
            {p.entrega && <div className="may-li"><span>Entrega</span><b>{p.entrega}</b></div>}
            {p.envio > 0 && <div className="may-li"><span>Envío</span><b className="may-num">{formatMoney(p.envio)}</b></div>}
            <div className="may-li"><b>TOTAL</b><span className="may-total may-num">{formatMoney(p.total)}</span></div>
            {ficha.pagos.map((x) => <div key={x.ref} className="may-li"><span>{x.cuenta ?? 'Pago'} · {cuandoCorto(x.fecha)}</span><b className="may-num">{formatMoney(x.monto)}</b></div>)}
            {p.falta > 0 && <div className="may-li"><span>Pendiente</span><b className="may-num" style={{ color: 'var(--mo-danger-ink)' }}>{formatMoney(p.falta)}</b></div>}
          </div>
        </div>
        <div style={{ display: 'grid', gap: 8, alignContent: 'start' }}>
          <h3>Cliente</h3>
          {p.cliente ? <div style={{ marginBottom: 6 }}><b>{p.cliente.nombre}</b><div className="may-mut">{[p.cliente.telefono, p.cliente.cuenta ? 'Cuenta corriente' : null].filter(Boolean).join(' · ')}</div></div> : <>
            {p.quien && <div className="may-mut">{p.quien}</div>}
            {!anulado && <ElegirCliente etiqueta="¿Es de un cliente que ya está?" telefono={p.quien?.split(', ')[1] ?? ''}
              onElegir={(c) => hacer(async () => (await clienteDePedidoMayorista({ pedidoId: p.id, clienteId: c.id })).ficha, 'Cliente guardado.')} />}
          </>}
          {anulado ? <Notice>Anulado{p.motivo ? `: ${p.motivo}` : ''}</Notice> : <>
            {p.falta > 0 && p.cliente && puede('cobrar') && <Button variant="solid" tone="success" disabled={ocupado} onClick={() => abrir('cobro')}>Cargar pago</Button>}
            {p.etapa === 'pedido' && <>
              <Button variant="solid" tone="brand" loading={ocupado} disabled={!p.cliente} onClick={() => mover('preparar', 'Pedido enviado a preparación.')}>Enviar a preparación</Button>
              {!p.cliente && <span className="may-mut">Falta el cliente.</span>}
            </>}
            {(p.etapa === 'a_preparar' || p.etapa === 'en_preparacion') && <Button variant="solid" tone="brand" loading={ocupado} onClick={() => mover('preparado', 'Pedido preparado.')}>Marcar preparado</Button>}
            {p.etapa === 'preparado' && <>
              <Button variant="solid" tone="brand" loading={ocupado} disabled={frenado} onClick={() => mover('despachado', 'Pedido despachado.')}>Despachar</Button>
              {frenado && <span style={{ color: 'var(--mo-danger-ink)', fontSize: 14 }}>Pendiente de pago: {formatMoney(p.falta)}</span>}
            </>}
            {!despachado && !facturado && p.cliente && p.etapa !== 'en_preparacion' && <Button disabled={ocupado} onClick={onEditar}>Editar pedido</Button>}
            {p.cliente && (facturado ? <span><StatusPill tone="success" label="Facturado" /></span> : puede('facturar-venta') && <Button disabled={ocupado} onClick={() => abrir('factura')}>Facturar</Button>)}
            {(p.etapa === 'pedido' || p.etapa === 'a_preparar') && !facturado && p.ventaId && <Button tone="danger" disabled={ocupado} onClick={() => abrir('anular')}>Anular pedido</Button>}
          </>}
        </div>
      </div>
    </Modal>
  )
}
