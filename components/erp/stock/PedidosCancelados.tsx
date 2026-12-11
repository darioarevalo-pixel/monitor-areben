'use client'

/**
 * ERP › Stock › «Pedidos cancelados», vista POR PEDIDO, y la VENTANA de cada pedido (Bruno 11-dic, maqueta aprobada
 * https://claude.ai/artifact/YKagzjHydC5L26Nqws8yPt). Núcleo puro: `lib/erp/pedidos-cancelados.core.js`; la lista y el
 * verbo (`resolver-paquete`) salen del motor (`lib/tn/paquete.mjs`).
 *   · Desempaquetar = vuelve al Físico del depósito de «Vuelve a» (el disponible ⛔ cambia).
 *   · No encontrado = deja de contarse en el paquete y ⛔ vuelve al Físico (baja el disponible).
 */

import { useState } from 'react'
import { Button, EmptyState, Modal, Notice, Select, color, font, space, weight } from '@/components/ui'
import { resolverPaquete, type FilaStock, type MarcaErp, type PedidoCancelado, type ResolucionPaquete } from '@/lib/erp/cliente'
import { EMPAQUETADO_EN, cambioDe, haceDias, lineasIniciales, mensajeResuelto, nombreDePedido, paraMandar, resumenPedidos, textoAviso, textoPie } from '@/lib/erp/pedidos-cancelados.core.js'
import { NOMBRE_DEPOSITO } from '@/lib/erp/stock.core.js'

type Accion = ResolucionPaquete['accion']
const fecha = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit', timeZone: 'America/Argentina/Buenos_Aires' }) : '—')
const nombreDep = (d: string) => (NOMBRE_DEPOSITO as Record<string, string>)[d] ?? d
const th: React.CSSProperties = { fontSize: font.sm, fontWeight: 500, color: color.mut, textAlign: 'left', padding: '10px 12px', background: color.bg, borderBottom: `1px solid ${color.line}`, whiteSpace: 'nowrap' }
const td: React.CSSProperties = { padding: '10px 12px', borderBottom: `1px solid ${color.line}`, fontSize: 13, verticalAlign: 'middle' }
const prod: React.CSSProperties = { fontSize: 12, fontWeight: 500, color: color.ink2, textTransform: 'uppercase' }

function Pastilla({ en }: { en: PedidoCancelado['empaquetado_en'] }) {
  const tn = en === 'tienda_nube'
  return <span style={{ display: 'inline-block', fontSize: 12, fontWeight: weight.semibold, borderRadius: 7, padding: '2px 8px', whiteSpace: 'nowrap', background: tn ? '#fdf2fa' : 'var(--mo-brand-bg)', color: tn ? '#c11574' : 'var(--mo-brand)' }}>{EMPAQUETADO_EN[en]}</span>
}

/** La lista por pedido: Pedido · Cliente · Productos · Empaquetado en · Cancelado · los dos botones. */
export function ListaPedidosCancelados({ pedidos, puede, onAbrir }: { pedidos: PedidoCancelado[]; puede: boolean; onAbrir: (p: PedidoCancelado, a: Accion) => void }) {
  const r = resumenPedidos(pedidos)
  const aviso = textoAviso(r.atrasados)
  if (!pedidos.length) {
    return <div style={{ padding: space[6] }}><EmptyState title="No hay pedidos cancelados empaquetados." hint="Cuando un pedido empaquetado se cancela, aparece acá hasta que alguien diga qué pasó con el paquete." /></div>
  }
  return (
    <div>
      {aviso && <div style={{ margin: 12 }}><Notice tone="warning">{aviso}</Notice></div>}
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr><th style={th}>Pedido</th><th style={th}>Cliente</th><th style={th}>Productos</th><th style={th}>Empaquetado en</th><th style={th}>Cancelado</th><th style={th} /></tr></thead>
          <tbody>
            {pedidos.map((p) => (
              <tr key={`${p.tienda}/${p.tn_id}`}>
                <td style={td}><span style={{ fontWeight: weight.semibold, color: 'var(--mo-brand)', whiteSpace: 'nowrap' }}>{nombreDePedido(p)}</span></td>
                <td style={td}>{p.cliente ?? '—'}</td>
                <td style={td}><div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>{p.lineas.map((l) => <span key={l.id} style={prod}>{l.nombre} · {l.talleNombre}{l.unidades > 1 ? ` × ${l.unidades}` : ''}</span>)}</div></td>
                <td style={td}><Pastilla en={p.empaquetado_en} /></td>
                <td style={td}>{fecha(p.cancelado_en)}<div style={{ fontSize: 12, color: p.atrasado ? 'var(--mo-warning)' : color.mut }}>{haceDias(p.dias)}</div></td>
                <td style={td}>
                  <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                    <Button size="sm" variant="solid" tone="brand" disabled={!puede} title={puede ? undefined : 'Sin permiso'} onClick={() => onAbrir(p, 'desempaquetado')}>Desempaquetar</Button>
                    <Button size="sm" variant="soft" tone="danger" disabled={!puede} title={puede ? undefined : 'Sin permiso'} onClick={() => onAbrir(p, 'no_encontrado')}>No encontrado</Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div style={{ padding: '12px 16px', fontSize: 12.5, color: color.mut }}>{textoPie(r)}</div>
    </div>
  )
}

function Cambio({ a, b }: { a: number; b: number }) {
  if (a === b) return <>{a}</>
  return <>{a}<span style={{ color: color.mut2, margin: '0 4px' }}>→</span><b style={{ color: b < a ? 'var(--mo-danger-ink)' : 'var(--mo-success-ink)' }}>{b}</b></>
}

/** La ventana: por producto, Desempaquetar / No encontrado, «Vuelve a» y el antes → después. Queda registrado quién y cuándo. */
export function VentanaPedidoCancelado({ marca, pedido, accion, filas, depositos, usuario, onCerrar, onHecho }: {
  marca: MarcaErp; pedido: PedidoCancelado; accion: Accion; filas: FilaStock[]; depositos: string[]; usuario: string | null
  onCerrar: () => void; onHecho: (mensaje: string) => void
}) {
  const [lineas, setLineas] = useState(() => lineasIniciales(pedido, accion) as ResolucionPaquete[])
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  const fila = (id: string) => filas.find((f) => f.id === id) ?? null
  const cambiar = (j: number, x: Partial<ResolucionPaquete>) => setLineas((ls) => ls.map((l, i) => (i === j ? { ...l, ...x } : l)))
  // «Vuelve a»: los depósitos activos de la base; el de salida va siempre (aunque ya no esté activo, el motor lo frena).
  const opciones = depositos.includes(pedido.deposito) ? depositos : [pedido.deposito, ...depositos]
  const confirmar = async () => {
    setGuardando(true)
    setError(null)
    try {
      const r = await resolverPaquete({ marca, tienda: pedido.tienda, tnId: pedido.tn_id, lineas: paraMandar(lineas) as ResolucionPaquete[] })
      onHecho(mensajeResuelto(r))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar.')
      setGuardando(false)
    }
  }
  const titulo = (
    <div>
      <div style={{ fontSize: 11, fontWeight: weight.semibold, color: color.mut, letterSpacing: '.04em', textTransform: 'uppercase' }}>Pedido cancelado · Pedidos cancelados</div>
      <div>{nombreDePedido(pedido)}{pedido.cliente ? ` · ${pedido.cliente}` : ''}</div>
      <div style={{ fontSize: 12, fontWeight: 400, color: color.mut }}>Cancelado el {fecha(pedido.cancelado_en)}, {haceDias(pedido.dias)} · empaquetado en {EMPAQUETADO_EN[pedido.empaquetado_en]}</div>
    </div>
  )
  return (
    <Modal abierto onCerrar={onCerrar} titulo={titulo} ancho="ancho" variante="pos" pie={<>
      <span style={{ marginRight: 'auto', fontSize: 12, color: color.mut }}>Queda registrado: {usuario ?? '—'} · {new Date().toLocaleDateString('es-AR')}</span>
      <Button variant="outline" onClick={onCerrar} disabled={guardando}>Cancelar</Button>
      <Button variant="solid" tone="brand" onClick={confirmar} disabled={guardando}>{guardando ? 'Guardando…' : 'Confirmar'}</Button>
    </>}>
      {error && <Notice tone="danger" onClose={() => setError(null)}>{error}</Notice>}
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr><th style={th}>Producto</th><th style={th}>Qué pasó</th><th style={th}>Vuelve a</th><th style={{ ...th, textAlign: 'right' }}>Físico</th><th style={{ ...th, textAlign: 'right' }}>Pedidos cancelados</th><th style={{ ...th, textAlign: 'right' }}>Disponible</th></tr></thead>
          <tbody>
            {pedido.lineas.map((l, j) => {
              const x = lineas[j]
              const vuelve = x.accion === 'desempaquetado'
              const c = cambioDe(fila(l.id), x.accion, l.unidades)
              const boton = (on: boolean, tono: 'success' | 'danger'): React.CSSProperties => ({
                height: 30, border: `1px solid ${on ? `var(--mo-${tono}-border)` : color.line2}`, background: on ? `var(--mo-${tono}-bg)` : color.surface,
                color: on ? `var(--mo-${tono}-ink)` : color.ink2, borderRadius: 8, padding: '0 10px', fontSize: 12.5, fontWeight: on ? weight.semibold : 500, cursor: 'pointer', whiteSpace: 'nowrap', fontFamily: 'inherit',
              })
              return (
                <tr key={l.id}>
                  <td style={td}><span style={prod}>{l.nombre}</span><div style={{ fontSize: 12, color: color.mut }}>{l.talleNombre}{l.unidades > 1 ? ` · ${l.unidades} u` : ''}</div></td>
                  <td style={td}>
                    <div role="radiogroup" aria-label={`Qué pasó con ${l.nombre} ${l.talleNombre}`} style={{ display: 'flex', gap: 4 }}>
                      <button type="button" role="radio" aria-checked={vuelve} style={boton(vuelve, 'success')} onClick={() => cambiar(j, { accion: 'desempaquetado' })}>Desempaquetar</button>
                      <button type="button" role="radio" aria-checked={!vuelve} style={boton(!vuelve, 'danger')} onClick={() => cambiar(j, { accion: 'no_encontrado' })}>No encontrado</button>
                    </div>
                  </td>
                  <td style={td}>{vuelve
                    ? <Select aria-label="Vuelve a" value={x.deposito ?? pedido.deposito} onChange={(e) => cambiar(j, { deposito: e.target.value })} style={{ height: 30, fontSize: 12.5 }}>{opciones.map((d) => <option key={d} value={d}>{nombreDep(d)}</option>)}</Select>
                    : <span style={{ color: color.mut2 }}>—</span>}</td>
                  <td style={{ ...td, textAlign: 'right' }}><Cambio a={c.antes.fisico} b={c.despues.fisico} /></td>
                  <td style={{ ...td, textAlign: 'right' }}><Cambio a={c.antes.paquete} b={c.despues.paquete} /></td>
                  <td style={{ ...td, textAlign: 'right' }}><Cambio a={c.antes.disponible} b={c.despues.disponible} /></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </Modal>
  )
}
