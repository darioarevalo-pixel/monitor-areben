'use client'

/**
 * Areben Gestión › Stock › Pedidos cancelados › «A recibir» (Bruno 12-dic, punto 6 del doc de Darío; maqueta aprobada
 * https://claude.ai/artifact/4bYrJohww4B1hmuZt4UG9z). Núcleo puro: `lib/erp/a-recibir.core.js`; la lista sale de
 * `api/_erp-stock.js` (`ventasARecibir`) y el verbo es `resolver-vuelta` (motor `resolverVuelta`).
 *   · Recibir = se ESCANEA cada producto; lo escaneado vuelve a «Vuelve a»; lo que no, pasa a No volvió (preguntando antes).
 *   · No volvió = ⛔ vuelve; queda un gasto de post-venta al costo de la venta, con el motivo.
 * 🏁 Bruno 12-dic: las del Día de arreglos (jue 17/12) se ven con los botones apagados.
 */

import { useMemo, useRef, useState } from 'react'
import { Button, EmptyState, Modal, Notice, Select, useConfirmar, color, font, space, weight } from '@/components/ui'
import { resolverVuelta, type MarcaErp, type VentaARecibir } from '@/lib/erp/cliente'
import { MOTIVO_SIN_ESCANEAR, enArreglo, haceDias, mensajeResuelto, motivoLegible, nombreDeVenta, pesos, preguntaSinEscanear, prendasDeVenta, recibidasDe, sinRecibir, textoAviso, textoPie } from '@/lib/erp/a-recibir.core.js'
import { escanear, faltanEscanear } from '@/lib/erp/desarme.core.js'
import { AVISO_ESCANEO } from '@/lib/erp/pedidos-cancelados.core.js'
import { NOMBRE_DEPOSITO } from '@/lib/erp/stock.core.js'

export type AccionVuelta = 'recibir' | 'no_volvio'
const fecha = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit', timeZone: 'America/Argentina/Buenos_Aires' }) : '—')
const nombreDep = (d: string) => (NOMBRE_DEPOSITO as Record<string, string>)[d] ?? d
const th: React.CSSProperties = { fontSize: font.sm, fontWeight: 500, color: color.mut, textAlign: 'left', padding: '10px 12px', background: color.bg, borderBottom: `1px solid ${color.line}`, whiteSpace: 'nowrap' }
const td: React.CSSProperties = { padding: '10px 12px', borderBottom: `1px solid ${color.line}`, fontSize: 13, verticalAlign: 'middle' }
const prod: React.CSSProperties = { fontSize: 12, fontWeight: 500, color: color.ink2, textTransform: 'uppercase' }

/** La lista: Pedido · Cliente · Productos · Fecha · Motivo · Recibir / No volvió. */
export function ListaARecibir({ marca, ventas, puede, onAbrir }: { marca: MarcaErp; ventas: VentaARecibir[]; puede: boolean; onAbrir: (v: VentaARecibir, a: AccionVuelta) => void }) {
  const aviso = textoAviso(ventas)
  if (!ventas.length) return <div style={{ padding: space[6] }}><EmptyState title="Sin ventas a recibir." /></div>
  return (
    <div>
      {aviso && <div style={{ margin: 12 }}><Notice tone="warning">{aviso}</Notice></div>}
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr><th style={th}>Pedido</th><th style={th}>Cliente</th><th style={th}>Productos</th><th style={th}>Fecha</th><th style={th}>Motivo</th><th style={th} /></tr></thead>
          <tbody>
            {ventas.map((v) => {
              const arreglo = enArreglo(marca, v.numero)
              const apagado = !puede || arreglo
              const porQue = arreglo ? 'Se arregla el 17/12' : !puede ? 'Sin permiso' : undefined
              return (
                <tr key={v.id}>
                  <td style={td}>
                    <span style={{ fontWeight: weight.semibold, color: 'var(--mo-brand)', whiteSpace: 'nowrap' }}>{nombreDeVenta(v)}</span>
                    {v.pedido != null && <div style={{ fontSize: 12, color: color.mut }}>Venta #{v.numero}</div>}
                  </td>
                  <td style={td}>{v.cliente ?? '—'}</td>
                  <td style={td}><div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>{v.lineas.map((l) => <span key={l.id} style={prod}>{l.nombre} · {l.talleNombre}{l.cantidad > 1 ? ` × ${l.cantidad}` : ''}</span>)}</div></td>
                  <td style={td}>{fecha(v.anulada_en)}<div style={{ fontSize: 12, color: v.atrasada ? 'var(--mo-warning)' : color.mut }}>{haceDias(v.dias)}</div></td>
                  <td style={td}>{motivoLegible(v.motivo)}{v.empaquetado && <div style={{ fontSize: 12, color: 'var(--mo-warning)' }}>Empaquetado: sacarlo del paquete</div>}</td>
                  <td style={td}>
                    <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                      <Button size="sm" variant="solid" tone="brand" disabled={apagado} title={porQue} onClick={() => onAbrir(v, 'recibir')}>Recibir</Button>
                      <Button size="sm" variant="soft" tone="danger" disabled={apagado} title={porQue} onClick={() => onAbrir(v, 'no_volvio')}>No volvió</Button>
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <div style={{ padding: '12px 16px', fontSize: 12.5, color: color.mut }}>{textoPie(ventas)}</div>
    </div>
  )
}

/** La ventana de la venta: Recibir (escaneando) o No volvió (con motivo y el gasto). Queda registrado quién y cuándo. */
export function VentanaARecibir({ marca, venta, accion, depositos, usuario, onCerrar, onHecho }: {
  marca: MarcaErp; venta: VentaARecibir; accion: AccionVuelta; depositos: string[]; usuario: string | null
  onCerrar: () => void; onHecho: (mensaje: string) => void
}) {
  const escanea = accion === 'recibir'
  const { confirmar: preguntar } = useConfirmar()
  const prendas = useMemo(() => prendasDeVenta(venta), [venta])
  const [contados, setContados] = useState<Record<string, number>>({})
  const [codigo, setCodigo] = useState('')
  const [aviso, setAviso] = useState<string | null>(null)
  const [deposito, setDeposito] = useState(venta.deposito)
  const [motivo, setMotivo] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  const caja = useRef<HTMLInputElement>(null)
  const opciones = depositos.includes(venta.deposito) ? depositos : [venta.deposito, ...depositos]
  const total = venta.lineas.reduce((a, l) => a + l.cantidad, 0)
  const faltan = escanea ? faltanEscanear(prendas, contados) : total
  const escaneadas = total - faltan
  const gasto = sinRecibir(venta, escanea ? contados : {}).gasto

  const leer = (e: React.FormEvent) => {
    e.preventDefault()
    const r = escanear(prendas, contados, codigo)
    setContados(r.contados)
    setAviso(r.resultado === 'ok' ? null : AVISO_ESCANEO[r.resultado as keyof typeof AVISO_ESCANEO])
    setCodigo('')
    caja.current?.focus()
  }
  const guardar = async () => {
    if (escanea && faltan) {
      const ok = await preguntar({ ...preguntaSinEscanear(venta, contados), tono: 'warning' })
      if (!ok) { caja.current?.focus(); return }
    }
    setGuardando(true)
    setError(null)
    try {
      const recibidas: Record<string, number> = escanea ? (recibidasDe(venta, contados) as Record<string, number>) : {}
      const r = await resolverVuelta({ marca, ventaId: venta.id, ...(venta.correccionId ? { correccionId: venta.correccionId } : {}), recibidas, deposito, motivo: escanea ? (faltan ? MOTIVO_SIN_ESCANEAR : '') : motivo.trim() })
      onHecho(mensajeResuelto(venta, r, nombreDep(deposito), gasto))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar.')
      setGuardando(false)
    }
  }
  const titulo = (
    <div>
      <div style={{ fontSize: 11, fontWeight: weight.semibold, color: color.mut, letterSpacing: '.04em', textTransform: 'uppercase' }}>{escanea ? 'Recibir' : 'No volvió'}</div>
      <div>{nombreDeVenta(venta)}{venta.cliente ? ` · ${venta.cliente}` : ''}</div>
      <div style={{ fontSize: 12, fontWeight: 400, color: color.mut }}>Venta #{venta.numero} · {venta.correccionId ? 'cancelado' : 'anulada'} el {fecha(venta.anulada_en)} · {motivoLegible(venta.motivo)}</div>
    </div>
  )
  return (
    <Modal abierto onCerrar={onCerrar} titulo={titulo} ancho="ancho" variante="pos" pie={<>
      <span style={{ marginRight: 'auto', fontSize: 12, color: color.mut }}>
        <span style={{ display: 'block', color: escanea && !faltan ? 'var(--mo-success-ink)' : color.ink2, fontWeight: escanea && !faltan ? 600 : 400 }}>
          {escanea ? `${escaneadas} de ${total} escaneados` : <>Gasto de post-venta: <b>{pesos(gasto)}</b></>}
        </span>
        {usuario ?? '—'} · {new Date().toLocaleDateString('es-AR')}
      </span>
      <Button variant="outline" onClick={onCerrar} disabled={guardando}>Cancelar</Button>
      {escanea
        ? <Button variant="solid" tone="brand" onClick={() => void guardar()} disabled={guardando}>{guardando ? 'Guardando…' : 'Recibir'}</Button>
        : <Button variant="solid" tone="danger" onClick={() => void guardar()} disabled={guardando || motivo.trim().length < 3}>{guardando ? 'Guardando…' : 'No volvió'}</Button>}
    </>}>
      {error && <Notice tone="danger" onClose={() => setError(null)}>{error}</Notice>}
      {escanea ? (
        <form onSubmit={leer} style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) auto', gap: '10px 14px', alignItems: 'end', padding: 14, border: '1px solid var(--mo-brand-border)', background: 'var(--mo-brand-bg)', borderRadius: 12, marginBottom: 12 }}>
          <label style={{ display: 'block', minWidth: 0 }}>
            <span style={{ display: 'block', fontSize: 12, fontWeight: weight.semibold, color: 'var(--mo-brand)', marginBottom: 5 }}>Código de barras</span>
            <input ref={caja} className="mo-input" style={{ width: '100%' }} autoFocus autoComplete="off" value={codigo} onChange={(e) => setCodigo(e.target.value)} placeholder="Escaneá cada producto" aria-label="Código de barras" />
          </label>
          <label style={{ display: 'block' }}>
            <span style={{ display: 'block', fontSize: 12, fontWeight: weight.semibold, color: 'var(--mo-brand)', marginBottom: 5 }}>Vuelve a</span>
            <Select aria-label="Vuelve a" value={deposito} onChange={(e) => setDeposito(e.target.value)}>{opciones.map((d) => <option key={d} value={d}>{nombreDep(d)}</option>)}</Select>
          </label>
        </form>
      ) : (
        <label style={{ display: 'block', marginBottom: 12 }}>
          <span style={{ display: 'block', fontSize: 12, fontWeight: weight.semibold, color: color.ink2, marginBottom: 5 }}>Motivo</span>
          <textarea className="mo-input" autoFocus rows={2} style={{ width: '100%', height: 'auto', resize: 'vertical' }} value={motivo} onChange={(e) => setMotivo(e.target.value)} aria-label="Motivo" />
        </label>
      )}
      {aviso && <div style={{ marginBottom: 12 }}><Notice tone="danger" onClose={() => setAviso(null)}>{aviso}</Notice></div>}
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr><th style={th}>Producto</th><th style={th}>Estado</th><th style={{ ...th, textAlign: 'right' }}>Físico</th>{!escanea && <th style={{ ...th, textAlign: 'right' }}>Costo</th>}</tr></thead>
          <tbody>
            {venta.lineas.map((l) => {
              const n = escanea ? Math.min(l.cantidad, contados[l.id] || 0) : 0
              const estado = !escanea ? ['danger', 'No volvió'] : n >= l.cantidad ? ['success', '✓ Escaneado'] : ['gris', l.cantidad > 1 && n ? `${n} de ${l.cantidad}` : 'Sin escanear']
              const tono = estado[0] === 'gris' ? { bg: color.bg2, ink: color.mut, bd: color.line } : { bg: `var(--mo-${estado[0]}-bg)`, ink: `var(--mo-${estado[0]}-ink)`, bd: `var(--mo-${estado[0]}-border)` }
              return (
                <tr key={l.id}>
                  <td style={td}><span style={prod}>{l.nombre}</span><div style={{ fontSize: 12, color: color.mut }}>{l.talleNombre}{l.cantidad > 1 ? ` · ${l.cantidad} u` : ''}{l.sku ? ` · ${l.sku}` : ''}</div></td>
                  <td style={td}><span style={{ display: 'inline-block', fontSize: 12.5, fontWeight: weight.semibold, borderRadius: 8, padding: '4px 10px', whiteSpace: 'nowrap', background: tono.bg, color: tono.ink, border: `1px solid ${tono.bd}` }}>{estado[1]}</span></td>
                  <td style={{ ...td, textAlign: 'right' }}>{n ? <b style={{ color: 'var(--mo-success-ink)' }}>+{n}</b> : '—'}</td>
                  {!escanea && <td style={{ ...td, textAlign: 'right' }}>{pesos(l.costo * l.cantidad)}</td>}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </Modal>
  )
}
