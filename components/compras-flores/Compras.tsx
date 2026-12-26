'use client'

/** Un viaje, las facturas pendientes, una compra y el reclamo de su factura. */
import { useState } from 'react'
import { Badge, Button, ButtonLink, Notice, useToast } from '@/components/ui'
import {
  diaCorto, facturasPendientes, hoyEnArgentina, linkDeWhatsapp, mensajeDeReclamo, montoFactura, pesos, porcentajeFactura, repartoDe, vencimientoDe,
} from '@/lib/compras-flores/core'
import { ingresadoDe, ingresoDe } from '@/lib/compra-sugerida/core'
import { unidadesDe } from '@/lib/compra-sugerida/lista'
import type { ProductoConRitmo } from '@/lib/compra-sugerida/tipos'
import type { Compra, ProductoDeProveedor, ProveedorDeCompra } from '@/lib/compras-flores/tipos'
import { ConCantidades, Cuatro, EstadoFactura, Foto, Producto, TiraDeFotos, useElegirFotos } from './partes'

const PARTES = [
  { k: 'entregada', t: 'Factura entregada', color: 'var(--mo-success)' },
  { k: 'pendiente', t: 'Factura pendiente', color: 'var(--mo-warning-solid)' },
  { k: 'sin', t: 'Sin factura', color: 'var(--mo-mut2)' },
] as const

export function Viaje({ compras, dia, sinSubir, buscar, onDia, onAbrir }: { buscar: Buscar; compras: Compra[]; dia: string; sinSubir: Map<string, string>; onDia: (d: string) => void; onAbrir: (c: Compra) => void }) {
  const hoy = hoyEnArgentina()
  const dias = [...new Set([hoy, dia, ...compras.map((c) => c.fecha)])].sort().reverse()
  const suyas = compras.filter((c) => c.fecha === dia)
  const r = repartoDe(suyas)
  return (
    <>
      <div className="mo-chips" role="group" aria-label="Viaje">
        {dias.map((d) => <button key={d} type="button" className="mo-chip" style={{ height: 40 }} aria-pressed={d === dia} onClick={() => onDia(d)}>{d === hoy ? 'Hoy' : `Viaje ${diaCorto(d)}`}</button>)}
      </div>
      {!suyas.length && <div className="mo-card cf-mut">Sin compras en este viaje.</div>}
      {suyas.length > 0 && (
        <div className="mo-card">
          <div className="cf-mut">Total comprado</div>
          <div className="cf-grande cf-num">{pesos(r.total)}</div>
          <div className="cf-barra">{PARTES.map((p) => r[p.k].pct > 0 && <i key={p.k} style={{ width: `${r[p.k].pct}%`, background: p.color }} />)}</div>
          <div style={{ display: 'grid', gap: 8 }}>
            {PARTES.map((p) => (
              <div key={p.k} className="cf-fila cf-num"><i className="cf-punto" style={{ background: p.color }} /><span className="cf-crece">{p.t}</span><span>{pesos(r[p.k].monto)}</span><span className="cf-pct">{r[p.k].pct}%</span></div>
            ))}
          </div>
        </div>
      )}
      {suyas.map((c) => (
        <button key={c.id} type="button" className="cf-toca" style={{ height: 'auto' }} onClick={() => onAbrir(c)}>
          <span className="cf-fila">
            <span className="cf-crece" style={{ display: 'grid', gap: 4 }}>
              <strong>{c.proveedor}</strong>
              <span className="cf-mut cf-num">{pesos(c.total)}{c.factura_valor ? ` · factura ${porcentajeFactura(c)}%` : ''}</span>
              <EstadoFactura c={c} sinSubir={sinSubir.get(c.id)} />
              <span><EstadoIngreso c={c} buscar={buscar} /></span>
            </span>
            <span className="cf-mut" aria-hidden>›</span>
          </span>
          <Cuatro fotos={c.fotos.length ? c.fotos : c.productos.map((p) => p.foto).filter(Boolean)} />
        </button>
      ))}
    </>
  )
}

function Acciones({ onReclamar, onFactura }: { onReclamar: () => void; onFactura: (fotos: string[]) => void }) {
  const { abrir, campo, leyendo } = useElegirFotos(onFactura)
  return (
    <div className="cf-dos">
      <Button variant="solid" tone="brand" onClick={onReclamar}>Reclamar</Button>
      <Button variant="outline" disabled={leyendo} onClick={abrir}>{leyendo ? 'Cargando…' : 'Cargar factura'}</Button>
      {campo}
    </div>
  )
}

export function Pendientes({ compras, onReclamar, onFactura, onAbrir }: { compras: Compra[]; onReclamar: (c: Compra) => void; onFactura: (c: Compra, fotos: string[]) => void; onAbrir: (c: Compra) => void }) {
  const hoy = hoyEnArgentina()
  const lista = facturasPendientes(compras)
  if (!lista.length) return <div className="mo-card cf-mut">Sin facturas pendientes.</div>
  return (
    <>
      <div className="mo-card"><div className="cf-mut">Total pendiente de factura</div><div className="cf-grande cf-num">{pesos(repartoDe(lista).pendiente.monto)}</div></div>
      {lista.map((c) => {
        const v = vencimientoDe(c.factura_para, hoy)
        return (
          <div key={c.id} className="mo-card">
            <button type="button" className="cf-renglon" style={{ height: 'auto', border: 0, paddingTop: 0 }} onClick={() => onAbrir(c)}>
              <span className="cf-crece"><strong>{c.proveedor}</strong><br /><span className="cf-mut cf-num">Compra del {diaCorto(c.fecha)} · factura {porcentajeFactura(c)}%</span></span>
              <strong className="cf-num">{pesos(montoFactura(c))}</strong>
            </button>
            <div style={{ margin: '4px 0 12px' }}><Badge tone={v.tono}>{v.texto}</Badge></div>
            <Acciones onReclamar={() => onReclamar(c)} onFactura={(f) => onFactura(c, f)} />
          </div>
        )
      })}
    </>
  )
}

type Buscar = (id: string) => ProductoConRitmo | undefined

function EstadoIngreso({ c, buscar }: { c: Compra; buscar: Buscar }) {
  const e = ingresoDe(c, buscar, hoyEnArgentina())
  if (!e) return null
  return e.estado === 'camino' ? <Badge tone="brand">En camino</Badge> : e.estado === 'faltan' ? <Badge tone="danger">Faltan {e.faltan} u.</Badge> : <Badge tone="success">Ingresada</Badge>
}

/** Lo comprado contra lo que entró. De lo que falta se anota si el proveedor se quedó sin stock. */
function Ingreso({ c, p, g, sinStock, onSinStock }: { c: Compra; p: Compra['productos'][number]; g?: ProductoConRitmo; sinStock: (id: string, variante: string) => string | null; onSinStock: (id: string, nombre: string, variante: string) => void }) {
  const entro = p.nuevo ? null : ingresadoDe(c, p, g)
  if (!entro) return <ConCantidades p={p} />
  return (
    <ConCantidades p={p}>
      <table className="cf-num">
        <thead><tr><th>Variante</th><th>Compradas</th><th>Ingresadas</th></tr></thead>
        <tbody>
          {Object.entries(p.cantidades ?? {}).map(([n, u]) => {
            const e = entro[n] ?? 0
            const dia = sinStock(p.id, n)
            return [
              <tr key={n}><td>{n}</td><td>{u}</td><td className={e < u ? 'cf-cero' : undefined}>{e}</td></tr>,
              e < u && <tr key={`${n}-falta`}><td colSpan={3}>{dia ? <Badge tone="danger">Proveedor sin stock · {diaCorto(dia)}</Badge> : <Button variant="outline" fullWidth onClick={() => onSinStock(p.id, p.nombre, n)}>{n}: Proveedor sin stock</Button>}</td></tr>,
            ]
          })}
        </tbody>
      </table>
    </ConCantidades>
  )
}

export function DetalleDeCompra({ c, proveedor, sinSubir, buscar, sinStock, onSinStock, onReclamar, onFactura, onEditar, onEliminar, onProducto }: {
  buscar: Buscar; sinStock: (id: string, variante: string) => string | null; onSinStock: (id: string, nombre: string, variante: string) => void
  c: Compra; proveedor: ProveedorDeCompra | null; sinSubir?: string
  onReclamar: () => void; onFactura: (fotos: string[]) => void; onEditar: () => void; onEliminar: () => void; onProducto: (x: ProductoDeProveedor) => void
}) {
  const v = vencimientoDe(c.factura_para, hoyEnArgentina())
  const conCantidades = c.productos.filter((p) => unidadesDe(p) > 0)
  const marcados = c.productos.filter((p) => !unidadesDe(p))
  return (
    <>
      {sinSubir !== undefined && (sinSubir
        ? <Notice tone="danger">Sin subir: {sinSubir}</Notice>
        : <Notice tone="brand">Guardada en el celular. Se sube sola cuando vuelva la señal.</Notice>)}
      <div className="mo-card">
        <div className="cf-fila" style={{ marginBottom: 14, flexWrap: 'wrap' }}><div className="cf-crece cf-grande cf-num">{pesos(c.total)}</div><EstadoFactura c={c} /></div>
        <dl className="cf-num">
          <dt>Fecha</dt><dd>{diaCorto(c.fecha)}</dd>
          {c.pagos.length === 1 ? <><dt>Forma de pago</dt><dd>{c.pagos[0].medio}</dd></> : c.pagos.map((p) => <div key={p.medio} style={{ display: 'contents' }}><dt>{p.medio}</dt><dd>{pesos(p.monto)}</dd></div>)}
          {!!c.factura_valor && <><dt>Factura</dt><dd>{pesos(montoFactura(c))} · {porcentajeFactura(c)}%</dd></>}
          {c.factura_para && <><dt>Fecha comprometida</dt><dd>{diaCorto(c.factura_para)}</dd></>}
        </dl>
      </div>
      {c.factura_estado === 'pendiente' && <><Notice tone={v.tono}>{v.texto}</Notice><Acciones onReclamar={onReclamar} onFactura={onFactura} /></>}
      {conCantidades.length > 0 && (
        <div className="mo-card">
          <div className="cf-fila" style={{ marginBottom: 8 }}><h2 className="cf-crece" style={{ margin: 0 }}>Productos comprados</h2><EstadoIngreso c={c} buscar={buscar} /></div>
          {conCantidades.map((p) => <Ingreso key={p.id} c={c} p={p} g={buscar(p.id)} sinStock={sinStock} onSinStock={onSinStock} />)}
        </div>
      )}
      {marcados.length > 0 && (
        <div className="mo-card">
          <h2>{conCantidades.length ? 'Otros productos' : 'Productos comprados'}</h2>
          <div className="cf-tira">
            {marcados.map((m) => {
              const hoy = proveedor?.productos.find((x) => x.id === m.id)
              // El que salió del catálogo se ve con el nombre y la foto de ese día.
              return hoy ? <Producto key={m.id} p={hoy} onAbrir={() => onProducto(hoy)} /> : <div key={m.id} className="cf-prod"><Foto src={m.foto} alt={m.nombre} /><strong>{m.nombre}</strong></div>
            })}
          </div>
        </div>
      )}
      <TiraDeFotos titulo="Fotos de la compra" fotos={c.fotos} />
      <TiraDeFotos titulo="Factura" fotos={c.facturas} />
      <TiraDeFotos titulo="Captura del WhatsApp" fotos={c.capturas} />
      <div className="cf-dos"><Button variant="outline" onClick={onEditar}>Editar</Button><Button variant="outline" tone="danger" onClick={onEliminar}>Eliminar</Button></div>
    </>
  )
}

export function Reclamar({ c, whatsapp }: { c: Compra; whatsapp: string | null }) {
  const [texto, setTexto] = useState(() => mensajeDeReclamo(c))
  const toast = useToast()
  return (
    <div className="mo-card cf-pila">
      <div className="cf-fila"><div className="cf-crece"><strong>{c.proveedor}</strong><div className="cf-mut">{vencimientoDe(c.factura_para, hoyEnArgentina()).texto}</div></div><strong className="cf-num">{pesos(montoFactura(c))}</strong></div>
      <label className="cf-campo"><span>Mensaje</span><textarea rows={6} value={texto} onChange={(e) => setTexto(e.target.value)} /></label>
      <ButtonLink variant="solid" tone="brand" fullWidth href={linkDeWhatsapp(whatsapp, texto)} target="_blank" rel="noopener noreferrer" style={{ background: 'var(--mo-whatsapp)', borderColor: 'var(--mo-whatsapp)' }}>Abrir WhatsApp</ButtonLink>
      <Button variant="outline" fullWidth onClick={() => void navigator.clipboard.writeText(texto).then(() => toast.ok('Mensaje copiado'), () => toast.error('No se pudo copiar el mensaje.'))}>Copiar mensaje</Button>
    </div>
  )
}
