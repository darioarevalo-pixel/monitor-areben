'use client'

/**
 * ERP › Stock › «Pedidos cancelados», vista POR PEDIDO, y la VENTANA de cada pedido (Bruno 11-dic, maqueta aprobada
 * https://claude.ai/artifact/YKagzjHydC5L26Nqws8yPt). Núcleo puro: `lib/erp/pedidos-cancelados.core.js`; la lista y el
 * verbo (`resolver-paquete`) salen del motor (`lib/tn/paquete.mjs`).
 *   · Desempaquetar = se ESCANEA cada producto contra el pedido (Bruno 11-dic); lo escaneado vuelve al Físico de «Vuelve a»
 *     (el disponible ⛔ cambia) y lo que no, pasa a No encontrado.
 *   · No encontrado = deja de contarse en el paquete y ⛔ vuelve al Físico (baja el disponible).
 */

import { useMemo, useRef, useState } from 'react'
import { Button, EmptyState, Modal, Notice, Select, useConfirmar, color, font, space, weight } from '@/components/ui'
import { resolverPaquete, type FilaStock, type MarcaErp, type PedidoCancelado, type ResolucionPaquete } from '@/lib/erp/cliente'
import { AVISO_ESCANEO, EMPAQUETADO_EN, cambioEscaneado, haceDias, lineasIniciales, mensajeResuelto, nombreDePedido, paraMandar, preguntaFaltantes, prendasDelPaquete, resolucionEscaneada, resumenPedidos, textoAviso, textoEscaneo, textoPie } from '@/lib/erp/pedidos-cancelados.core.js'
import { escanear, faltanEscanear } from '@/lib/erp/desarme.core.js'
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

/**
 * La ventana del pedido (maqueta aprobada https://claude.ai/artifact/Sj7xjAfT9iLeKMk3fKALdV, Bruno 11-dic).
 *   · «Desempaquetar»: se abre el paquete y se ESCANEA cada producto contra el pedido (el escaneo de Ventas › anular,
 *     `escanear` de `lib/erp/desarme.core.js`; ⛔ «+1» a mano). «Vuelve a» se elige, uno por pedido. Lo escaneado vuelve al
 *     Físico; lo que no, pasa a No encontrado, preguntando antes.
 *   · «No encontrado»: el paquete no está; todo deja de contarse, sin escaneo.
 * Queda registrado quién y cuándo.
 */
export function VentanaPedidoCancelado({ marca, pedido, accion, filas, depositos, usuario, onCerrar, onHecho }: {
  marca: MarcaErp; pedido: PedidoCancelado; accion: Accion; filas: FilaStock[]; depositos: string[]; usuario: string | null
  onCerrar: () => void; onHecho: (mensaje: string) => void
}) {
  const escanea = accion === 'desempaquetado'
  const { confirmar: preguntar } = useConfirmar()
  const fila = (id: string) => filas.find((f) => f.id === id) ?? null
  const prendas = useMemo(() => prendasDelPaquete(pedido, fila), [pedido, filas]) // eslint-disable-line react-hooks/exhaustive-deps
  const [contados, setContados] = useState<Record<string, number>>({})
  const [codigo, setCodigo] = useState('')
  const [aviso, setAviso] = useState<string | null>(null)
  const [deposito, setDeposito] = useState(pedido.deposito)
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  const caja = useRef<HTMLInputElement>(null)
  // «Vuelve a»: los depósitos activos de la base; el de salida va siempre (aunque ya no esté activo, el motor lo frena).
  const opciones = depositos.includes(pedido.deposito) ? depositos : [pedido.deposito, ...depositos]
  const total = pedido.lineas.reduce((a, l) => a + l.unidades, 0)
  const faltan = escanea ? faltanEscanear(prendas, contados) : total
  const escaneadas = total - faltan

  const leer = (e: React.FormEvent) => {
    e.preventDefault()
    const r = escanear(prendas, contados, codigo)
    setContados(r.contados)
    setAviso(r.resultado === 'ok' ? null : AVISO_ESCANEO[r.resultado as keyof typeof AVISO_ESCANEO])
    setCodigo('')
    caja.current?.focus()
  }
  const confirmar = async () => {
    if (escanea && faltan) {
      const nombres = pedido.lineas.filter((l) => (contados[l.id] || 0) < l.unidades).map((l) => `${l.nombre} · ${l.talleNombre}`)
      const ok = await preguntar({ ...preguntaFaltantes(faltan, nombres), tono: 'warning' })
      if (!ok) { caja.current?.focus(); return }
    }
    setGuardando(true)
    setError(null)
    try {
      const lineas = (escanea ? resolucionEscaneada(pedido, contados, deposito) : paraMandar(lineasIniciales(pedido, 'no_encontrado'))) as ResolucionPaquete[]
      const r = await resolverPaquete({ marca, tienda: pedido.tienda, tnId: pedido.tn_id, lineas })
      onHecho(mensajeResuelto(r))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar.')
      setGuardando(false)
    }
  }
  const titulo = (
    <div>
      <div style={{ fontSize: 11, fontWeight: weight.semibold, color: color.mut, letterSpacing: '.04em', textTransform: 'uppercase' }}>{escanea ? 'Desempaquetar' : 'No encontrado'} · Pedidos cancelados</div>
      <div>{nombreDePedido(pedido)}{pedido.cliente ? ` · ${pedido.cliente}` : ''}</div>
      <div style={{ fontSize: 12, fontWeight: 400, color: color.mut }}>Cancelado el {fecha(pedido.cancelado_en)}, {haceDias(pedido.dias)} · empaquetado en {EMPAQUETADO_EN[pedido.empaquetado_en]}</div>
    </div>
  )
  return (
    <Modal abierto onCerrar={onCerrar} titulo={titulo} ancho="ancho" variante="pos" pie={<>
      <span style={{ marginRight: 'auto', fontSize: 12, color: color.mut }}>
        {escanea && <span style={{ display: 'block', color: faltan ? color.ink2 : 'var(--mo-success-ink)', fontWeight: faltan ? 400 : 600 }}>{textoEscaneo({ escaneadas, faltan, deposito: nombreDep(deposito) })}</span>}
        Queda registrado: {usuario ?? '—'} · {new Date().toLocaleDateString('es-AR')}
      </span>
      <Button variant="outline" onClick={onCerrar} disabled={guardando}>Cancelar</Button>
      <Button variant="solid" tone="brand" onClick={() => void confirmar()} disabled={guardando || (escanea && !escaneadas)}>{guardando ? 'Guardando…' : 'Confirmar'}</Button>
    </>}>
      {error && <Notice tone="danger" onClose={() => setError(null)}>{error}</Notice>}
      {escanea ? (
        <form onSubmit={leer} style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) auto', gap: '10px 14px', alignItems: 'end', padding: 14, border: '1px solid var(--mo-brand-border)', background: 'var(--mo-brand-bg)', borderRadius: 12, marginBottom: 12 }}>
          <label style={{ display: 'block', minWidth: 0 }}>
            <span style={{ display: 'block', fontSize: 12, fontWeight: weight.semibold, color: 'var(--mo-brand)', marginBottom: 5 }}>Abrí el paquete y escaneá cada producto</span>
            <input ref={caja} className="mo-input" style={{ width: '100%' }} autoFocus autoComplete="off" value={codigo} onChange={(e) => setCodigo(e.target.value)} placeholder="Escaneá o escribí el código" aria-label="Código del producto" />
          </label>
          <label style={{ display: 'block' }}>
            <span style={{ display: 'block', fontSize: 12, fontWeight: weight.semibold, color: 'var(--mo-brand)', marginBottom: 5 }}>Vuelve a</span>
            <Select aria-label="Vuelve a" value={deposito} onChange={(e) => setDeposito(e.target.value)}>{opciones.map((d) => <option key={d} value={d}>{nombreDep(d)}</option>)}</Select>
          </label>
        </form>
      ) : <div style={{ marginBottom: 12 }}><Notice tone="warning">El paquete no está. Estos productos dejan de contarse en el pedido y no vuelven al stock.</Notice></div>}
      {aviso && <div style={{ marginBottom: 12 }}><Notice tone="danger" onClose={() => setAviso(null)}>{aviso}</Notice></div>}
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr><th style={th}>Producto</th><th style={th}>{escanea ? 'Escaneo' : 'Qué pasó'}</th><th style={{ ...th, textAlign: 'right' }}>Físico</th><th style={{ ...th, textAlign: 'right' }}>Pedidos cancelados</th><th style={{ ...th, textAlign: 'right' }}>Disponible</th></tr></thead>
          <tbody>
            {pedido.lineas.map((l) => {
              const n = escanea ? Math.min(l.unidades, contados[l.id] || 0) : 0
              const c = cambioEscaneado(fila(l.id), n, l.unidades)
              const estado = !escanea ? ['danger', 'No encontrado'] : n >= l.unidades ? ['success', '✓ Escaneado'] : ['gris', l.unidades > 1 ? `${n} de ${l.unidades}` : 'Sin escanear']
              const tono = estado[0] === 'gris' ? { bg: color.bg2, ink: color.mut, bd: color.line } : { bg: `var(--mo-${estado[0]}-bg)`, ink: `var(--mo-${estado[0]}-ink)`, bd: `var(--mo-${estado[0]}-border)` }
              return (
                <tr key={l.id}>
                  <td style={td}><span style={prod}>{l.nombre}</span><div style={{ fontSize: 12, color: color.mut }}>{l.talleNombre}{l.unidades > 1 ? ` · ${l.unidades} u` : ''}{l.sku ? ` · ${l.sku}` : ''}</div>{escanea && n > 0 && l.online && deposito === 'local' && <div style={{ marginTop: 6 }}><Notice tone="warning">Exclusivo online → Depósito</Notice></div>}</td>
                  <td style={td}><span style={{ display: 'inline-block', fontSize: 12.5, fontWeight: weight.semibold, borderRadius: 8, padding: '4px 10px', whiteSpace: 'nowrap', background: tono.bg, color: tono.ink, border: `1px solid ${tono.bd}` }}>{estado[1]}</span></td>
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
