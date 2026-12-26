'use client'

/** La lista de proveedores, la ficha de uno con sus productos, un producto, y el alta de uno nuevo. */
import { useMemo, useState } from 'react'
import { Badge, Button, Chips, Input, Notice } from '@/components/ui'
import { diaCorto, esDelProveedor, normal, pesos, repartoDe } from '@/lib/compras-flores/core'
import type { Compra, ProductoDeProveedor, ProveedorDeCompra } from '@/lib/compras-flores/tipos'
import { Cuatro, EstadoFactura, Foto, Producto, vendidas } from './partes'

export function ListaDeProveedores({ proveedores, compras, sinDatos, onElegir, onNuevo }: {
  proveedores: ProveedorDeCompra[]; compras: Compra[]; sinDatos: boolean; onElegir: (p: ProveedorDeCompra) => void; onNuevo: (nombre: string) => void
}) {
  const [busca, setBusca] = useState('')
  const q = normal(busca)
  const lista = useMemo(() => proveedores.filter((p) => normal(p.nombre).includes(q)), [proveedores, q])
  return (
    <>
      <Input type="search" value={busca} placeholder="Buscar proveedor" aria-label="Buscar proveedor" onChange={(e) => setBusca(e.target.value)} />
      <Button variant="outline" fullWidth onClick={() => onNuevo(busca.trim())}>+ Nuevo proveedor</Button>
      {lista.map((p) => {
        const suyas = compras.filter((c) => esDelProveedor(c, p))
        return (
          <button key={p.clave} type="button" className="cf-toca" style={{ height: 'auto' }} onClick={() => onElegir(p)}>
            <span className="cf-fila">
              <span className="cf-crece"><strong>{p.nombre}</strong><br /><span className="cf-mut cf-num">{vendidas(p)}</span></span>
              {suyas.length > 0 && <Badge>{repartoDe(suyas).entregada.pct}% facturado</Badge>}
              <span className="cf-mut" aria-hidden>›</span>
            </span>
            <Cuatro fotos={p.productos.filter((x) => x.fotos?.[0]).slice(0, 4).map((x) => x.fotos?.[0])} />
          </button>
        )
      })}
      {!lista.length && <div className="mo-card cf-mut">{sinDatos ? 'Cargando…' : busca ? `Ningún proveedor coincide con «${busca.trim()}».` : 'Sin proveedores.'}</div>}
    </>
  )
}

export function FichaDeProveedor({ p, compras, sinSubir, marcados, onMarcar, onProducto, onCompra, children }: {
  /** Compra sugerida y la curva. */
  children?: React.ReactNode
  p: ProveedorDeCompra; compras: Compra[]; sinSubir: Map<string, string>
  /** Con una compra a medio cargar, los productos se marcan desde acá. */
  marcados: Set<string> | null
  onMarcar: (x: ProductoDeProveedor) => void; onProducto: (x: ProductoDeProveedor) => void; onCompra: (c: Compra) => void
}) {
  const [filtro, setFiltro] = useState<'todos' | 'sin'>('todos')
  const suyas = compras.filter((c) => esDelProveedor(c, p))
  const hay = p.productos.length > 0
  const lista = filtro === 'sin' ? p.productos.filter((x) => !x.stock) : p.productos
  return (
    <>
      <div className="mo-card cf-tres cf-num">
        <div><b>{hay ? p.v30 : '—'}</b><span className="cf-mut">Vendidas en 30 días</span></div>
        <div><b>{hay ? p.stock : '—'}</b><span className="cf-mut">Stock</span></div>
        <div><b>{suyas.length ? `${repartoDe(suyas).entregada.pct}%` : '—'}</b><span className="cf-mut">Facturado</span></div>
      </div>
      {children}
      {suyas.length > 0 && (
        <div className="mo-card">
          <h2>Compras</h2>
          {suyas.map((c) => (
            <button key={c.id} type="button" className="cf-renglon" style={{ height: 'auto' }} onClick={() => onCompra(c)}>
              <span className="cf-crece cf-num">{diaCorto(c.fecha)} · {pesos(c.total)}</span><EstadoFactura c={c} sinSubir={sinSubir.get(c.id)} />
            </button>
          ))}
        </div>
      )}
      {p.whatsapp && <div className="mo-card"><dl><dt>WhatsApp</dt><dd>{p.whatsapp}</dd></dl></div>}
      {hay ? (
        <>
          <Chips opciones={[{ key: 'todos', label: 'Más vendidos' }, { key: 'sin', label: 'Sin stock' }]} value={filtro} onChange={setFiltro} />
          {lista.length ? (
            <div className="cf-grilla">
              {lista.map((x) => <Producto key={x.id} p={x} onAbrir={() => onProducto(x)} marcado={marcados?.has(x.id)} onMarcar={marcados ? () => onMarcar(x) : undefined} />)}
            </div>
          ) : <div className="mo-card cf-mut">Sin productos agotados.</div>}
        </>
      ) : <div className="mo-card cf-mut">Sin productos con ventas.</div>}
    </>
  )
}

export function FichaDeProducto({ x, proveedor }: { x: ProductoDeProveedor; proveedor: string }) {
  const fotos = x.fotos?.length ? x.fotos : [null]
  const rojo = (n: number) => (n > 0 ? undefined : { color: 'var(--mo-danger-ink)', fontWeight: 700 })
  return (
    <>
      <div className="cf-tira">{fotos.map((f, i) => <div key={i} style={{ flex: '0 0 78%' }}><Foto src={f} alt={x.nombre} ancho={640} /></div>)}</div>
      <div className="mo-card cf-tres cf-num">
        <div><b>{x.v30}</b><span className="cf-mut">Vendidas en 30 días</span></div>
        <div><b style={rojo(x.stock)}>{x.stock}</b><span className="cf-mut">Stock</span></div>
        {x.costo !== undefined && <div><b style={{ fontSize: 18 }}>{x.costo ? pesos(x.costo) : '—'}</b><span className="cf-mut">Costo</span></div>}
      </div>
      <div className="mo-card" style={{ overflowX: 'auto' }}>
        <table className="cf-num">
          <thead><tr><th>Variante</th><th>7 días</th><th>30 días</th><th>Stock</th></tr></thead>
          <tbody>{x.variantes.map((v, i) => <tr key={i}><td>{v.nombre || '—'}</td><td>{v.v7}</td><td>{v.v30}</td><td style={rojo(v.stock)}>{v.stock}</td></tr>)}</tbody>
        </table>
      </div>
      <div className="mo-card"><dl><dt>Proveedor</dt><dd>{proveedor}</dd><dt>Código</dt><dd>{x.codigo || '—'}</dd></dl></div>
    </>
  )
}

export function NuevoProveedor({ inicial, proveedores, onGuardar }: { inicial: string; proveedores: ProveedorDeCompra[]; onGuardar: (p: { nombre: string; whatsapp: string }) => Promise<void> }) {
  const [nombre, setNombre] = useState(inicial)
  const [whatsapp, setWhatsapp] = useState('')
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)
  async function guardar() {
    const ya = proveedores.find((p) => normal(p.nombre) === normal(nombre))
    if (!nombre.trim()) return setError('Falta el nombre.')
    if (ya) return setError(`Ya existe «${ya.nombre}».`)
    setGuardando(true)
    try { await onGuardar({ nombre: nombre.trim(), whatsapp: whatsapp.trim() }) } catch {
      setError('No se pudo guardar en el celular.')
      setGuardando(false)
    }
  }
  return (
    <>
      {error && <Notice tone="danger">{error}</Notice>}
      <div className="mo-card cf-pila">
        <label className="cf-campo"><span>Nombre</span><Input value={nombre} autoComplete="off" onChange={(e) => setNombre(e.target.value)} /></label>
        <label className="cf-campo"><span>WhatsApp</span><Input value={whatsapp} inputMode="tel" placeholder="Opcional" autoComplete="off" onChange={(e) => setWhatsapp(e.target.value)} /></label>
      </div>
      <div className="cf-pie"><Button variant="solid" tone="brand" fullWidth disabled={guardando} onClick={() => void guardar()}>Guardar proveedor</Button></div>
    </>
  )
}
