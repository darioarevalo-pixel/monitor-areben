'use client'
/**
 * «Nuevo pedido» (y «Editar pedido»): los productos con sus talles a la izquierda, el pedido a la derecha. El total es el que calcula el
 * servidor (`cuentaDelPedido`, la misma cuenta); si un precio cambió mientras se armaba, el servidor ⛔ guarda y se releen los precios.
 */
import { useMemo, useState } from 'react'
import { Button, EmptyState, Field, Input, Lightbox, Notice, Select, formatMoney } from '@/components/ui'
import { claveVariante, codigoPedido, coincide, cuentaDelPedido, ENTREGAS, familiaDe, porCodigo, TOPE_DESCUENTO } from '@/lib/erp/mayorista.core.js'
import { parsearMonto } from '@/lib/compromisos/plata.core.js'
import type { CatalogoMayorista, ClienteMayorista, FichaMayorista, PedidoParaGuardar, ProductoMayorista } from '@/lib/erp/cliente'
import { ElegirCliente } from './ElegirCliente'

export type Armado = { clave: string; cantidades: Record<string, number>; cliente: ClienteMayorista | null; entrega: string; envio: string; descuento: string; /** El pedido que se edita. */ edita: FichaMayorista | null }
export const armadoVacio = (): Armado => ({ clave: crypto.randomUUID(), cantidades: {}, cliente: null, entrega: ENTREGAS[0], envio: '', descuento: '', edita: null })
export const armadoDe = (f: FichaMayorista): Armado => ({
  clave: crypto.randomUUID(), cantidades: Object.fromEntries(f.lineas.map((l) => [`${l.productId}:${l.sizeId}`, l.cantidad])), cliente: f.pedido.cliente,
  entrega: f.pedido.entrega && ENTREGAS.includes(f.pedido.entrega) ? f.pedido.entrega : ENTREGAS[0], envio: f.pedido.envio ? String(f.pedido.envio) : '', descuento: f.pedido.descuento ? String(f.pedido.descuento) : '', edita: f,
})

type Renglon = { productId: number; sizeId: number; nombre: string; talle: string | null; precio: number; cantidad: number }

/** Los renglones con su precio: el del pedido si ya estaba, el de la lista si es nuevo. */
function renglonesDe(b: Armado, productos: ProductoMayorista[]): Renglon[] {
  const guardado = new Map((b.edita?.lineas ?? []).map((l) => [`${l.productId}:${l.sizeId}`, l]))
  const porId = new Map(productos.map((p) => [p.id, p]))
  return Object.entries(b.cantidades).map(([k, cantidad]) => {
    const [productId, sizeId] = k.split(':').map(Number)
    const g = guardado.get(k), p = porId.get(productId)
    return { productId, sizeId, cantidad, nombre: p?.nombre ?? g?.nombre ?? '', talle: p?.variantes.find((v) => v.sizeId === sizeId)?.talle ?? g?.talle ?? null, precio: g?.precio ?? p?.precio ?? 0 }
  }).sort((x, y) => x.sizeId - y.sizeId) // los talles en su orden, ⛔ en el que se cargaron
}

function Paso({ valor, tope, nombre, puede, onCambio }: { valor: number; tope: number; nombre: string; puede: boolean; onCambio: (n: number) => void }) {
  return (
    <div className={`may-paso${valor ? ' on' : ''}`}>
      <button type="button" style={{ height: 32 }} aria-label={`Menos ${nombre}`} disabled={!valor} onClick={() => onCambio(valor - 1)}>−</button>
      <input type="text" inputMode="numeric" aria-label={`Cantidad ${nombre}`} value={valor} disabled={!valor && (!puede || tope < 1)} onFocus={(e) => e.target.select()}
        onChange={(e) => onCambio(Number(e.target.value.replace(/\D/g, '').slice(0, 5)))} />
      <button type="button" style={{ height: 32 }} aria-label={`Más ${nombre}`} disabled={!puede || valor >= tope} onClick={() => onCambio(valor + 1)}>+</button>
    </div>
  )
}

export function PuntoDeVenta({ catalogo, armado: b, onArmado, guardando, error, onCobrar, onGuardar, onDescartar }: {
  catalogo: CatalogoMayorista; armado: Armado; onArmado: (b: Armado) => void; guardando: boolean; error: string
  onCobrar: (p: PedidoParaGuardar) => void; onGuardar: (p: PedidoParaGuardar) => void
  /** «Vaciar pedido» / «Cancelar» la edición. */
  onDescartar: () => void
}) {
  const [q, setQ] = useState('')
  const [familia, setFamilia] = useState('Todos')
  const [aviso, setAviso] = useState('')
  const [foto, setFoto] = useState<ProductoMayorista | null>(null)
  const { productos } = catalogo
  const deAntes = useMemo(() => new Map((b.edita?.lineas ?? []).map((l) => [`${l.productId}:${l.sizeId}`, l.cantidad])), [b.edita])
  const familias = useMemo(() => {
    const hay = new Set(productos.map((p) => familiaDe(p.nombre)))
    return ['Todos', ...['Remeras', 'Buzos', 'Bermudas', 'Camperas', 'Otros'].filter((f) => hay.has(f))]
  }, [productos])
  const vistos = useMemo(() => productos.filter((p) => (familia === 'Todos' || familiaDe(p.nombre) === familia) && coincide(p, q)), [productos, familia, q])

  const renglones = renglonesDe(b, productos)
  const descuento = b.descuento === '' ? 0 : Number(b.descuento)
  const envioLeido = b.envio.trim() ? parsearMonto(b.envio) : 0
  const envio = b.entrega === 'Envío' && envioLeido > 0 ? envioLeido : 0
  const cuenta = cuentaDelPedido({ lineas: renglones, descuento, envio, redondeo: catalogo.redondeo })
  const grupos = new Map<number, Renglon[]>()
  for (const r of renglones) grupos.set(r.productId, [...(grupos.get(r.productId) ?? []), r])

  const topeDe = (k: string, local: number, deposito: number) => Math.max(0, local + deposito) + (deAntes.get(k) ?? 0)
  const poner = (k: string, n: number, tope: number) => {
    const cantidades = { ...b.cantidades }
    const c = Math.max(0, Math.min(tope, n))
    if (c) cantidades[k] = c
    else delete cantidades[k]
    onArmado({ ...b, cantidades })
  }
  function escanear() {
    const r = porCodigo(productos, q)
    if (!r) return
    const k = `${r.producto.id}:${r.variante.sizeId}`
    const nombre = `${r.producto.nombre} ${r.variante.talle ?? ''}`.trim()
    const tope = topeDe(k, r.variante.local, r.variante.deposito), hay = b.cantidades[k] ?? 0
    setQ('')
    if (!r.producto.precio && !deAntes.has(k)) return setAviso(`${nombre} no tiene precio mayorista.`)
    if (hay >= tope) return setAviso(`Sin stock: ${nombre}.`)
    setAviso(''); poner(k, hay + 1, tope)
  }
  const datos = (): PedidoParaGuardar => ({ lineas: renglones.map((r) => ({ productId: r.productId, sizeId: r.sizeId, cantidad: r.cantidad })), descuento, entrega: b.entrega, envio, total: cuenta.total })
  const envioMal = b.entrega === 'Envío' && !!b.envio.trim() && !(envioLeido >= 0)
  const listo = cuenta.unidades > 0 && !!b.cliente && catalogo.escribir && !envioMal && !guardando

  return (
    <div className="may-pos">
      <section className="may-card">
        <div className="may-busca">
          <Field label="Escanear o buscar">
            <Input value={q} autoComplete="off" placeholder="Código de barras, SKU o nombre" onChange={(e) => { setQ(e.target.value); setAviso('') }}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); escanear() } }} />
          </Field>
          <div className="may-filtros" role="group" aria-label="Tipo de producto">
            {familias.map((f) => <button key={f} type="button" style={{ height: 34 }} aria-pressed={familia === f} onClick={() => setFamilia(f)}>{f}</button>)}
          </div>
          {aviso && <Notice tone="warning">{aviso}</Notice>}
        </div>
        {vistos.length === 0 && <EmptyState title={q.trim() ? `Ningún producto coincide con «${q.trim()}».` : "No hay productos."} />}
        {vistos.map((p) => (
          <div key={p.id} className="may-prod">
            {p.foto
              // eslint-disable-next-line @next/next/no-img-element -- fotos de Tienda Nube, ya chicas
              ? <img className="may-foto" src={p.foto} alt="" loading="lazy" style={{ cursor: 'zoom-in' }} onClick={() => setFoto(p)} /> : <span className="may-foto" />}
            <div style={{ minWidth: 0 }}>
              <b>{p.nombre}</b>
              <div className={p.precio ? 'may-num' : 'may-mut'}>{p.precio ? formatMoney(p.precio) : 'Sin precio mayorista'}</div>
            </div>
            <div className="may-talles">
              {p.variantes.map((v) => {
                const k = claveVariante({ product_id: p.id, size_id: v.sizeId }), tope = topeDe(k, v.local, v.deposito)
                return (
                  <div key={k} className="may-talle">
                    <b>{v.talle ?? '—'}</b>
                    <Paso valor={b.cantidades[k] ?? 0} tope={tope} nombre={`${p.nombre} ${v.talle ?? ''}`.trim()} puede={!!p.precio || deAntes.has(k)} onCambio={(n) => poner(k, n, tope)} />
                    {v.local + v.deposito > 0 ? `Local ${v.local} · Dep. ${v.deposito}` : 'Sin stock'}
                  </div>
                )
              })}
            </div>
          </div>
        ))}
      </section>

      <aside className="may-card may-pedido">
        <div className="may-cab">
          <b style={{ fontSize: 16 }}>{b.edita ? codigoPedido(b.edita.pedido.numero) : 'Pedido'} · {cuenta.unidades} {cuenta.unidades === 1 ? 'unidad' : 'unidades'}</b>
          {(b.edita || cuenta.unidades > 0) && <Button size="sm" disabled={guardando} onClick={onDescartar}>{b.edita ? 'Cancelar' : 'Vaciar pedido'}</Button>}
        </div>
        <div className="may-renglones">
          {!grupos.size && <EmptyState title="Sin productos." />}
          {[...grupos].map(([id, rs]) => (
            <div key={id} className="may-renglon">
              <div><b>{rs[0].nombre}</b><div className="may-mut">{rs.map((r) => `${r.talle ?? '—'} × ${r.cantidad}`).join(' · ')}</div></div>
              <b className="may-num">{formatMoney(rs.reduce((s, r) => s + r.precio * r.cantidad, 0))}</b>
            </div>
          ))}
        </div>
        <div className="may-pie">
          {b.cliente ? (
            <div className="may-li">
              <div><b>{b.cliente.nombre}</b><div className="may-mut">{[b.cliente.telefono, b.cliente.cuenta ? 'Cuenta corriente' : null].filter(Boolean).join(' · ')}</div></div>
              {!b.edita && <Button size="sm" onClick={() => onArmado({ ...b, cliente: null })}>Cambiar</Button>}
            </div>
          ) : <ElegirCliente etiqueta="Cliente" onElegir={(cliente) => onArmado({ ...b, cliente })} />}
          <Field label="Entrega"><Select value={b.entrega} onChange={(e) => onArmado({ ...b, entrega: e.target.value })}>{ENTREGAS.map((x) => <option key={x}>{x}</option>)}</Select></Field>
          <div className="may-li"><span>Subtotal</span><b className="may-num">{formatMoney(cuenta.subtotal)}</b></div>
          <label className="may-li"><span>Descuento %</span><Input style={{ width: 110, textAlign: 'right' }} inputMode="numeric" placeholder="0" value={b.descuento}
            onChange={(e) => { const n = e.target.value.replace(/\D/g, ''); onArmado({ ...b, descuento: n ? String(Math.min(TOPE_DESCUENTO, Number(n))) : '' }) }} /></label>
          {b.entrega === 'Envío' && <label className="may-li"><span>Envío</span><Input style={{ width: 110, textAlign: 'right' }} inputMode="decimal" placeholder="$ 0" invalid={envioMal} value={b.envio} onChange={(e) => onArmado({ ...b, envio: e.target.value })} /></label>}
          <div className="may-li"><b>TOTAL</b><span className="may-total may-num">{formatMoney(cuenta.total)}</span></div>
          {!catalogo.escribir && <Notice tone="warning">Todavía no disponible.</Notice>}
          {error && <Notice tone="danger">{error}</Notice>}
          {b.edita ? <Button variant="solid" tone="brand" size="lg" fullWidth loading={guardando} disabled={!listo} onClick={() => onGuardar(datos())}>Guardar cambios</Button> : <>
            <Button variant="solid" tone="success" size="lg" fullWidth disabled={!listo} onClick={() => onCobrar(datos())}>Continuar al cobro</Button>
            <Button size="lg" fullWidth loading={guardando} disabled={!listo} onClick={() => onGuardar(datos())}>Guardar pedido sin cobrar</Button>
          </>}
          {cuenta.unidades > 0 && !b.cliente && <span className="may-mut">Falta el cliente.</span>}
        </div>
      </aside>
      <Lightbox src={foto?.foto ?? null} alt={foto?.nombre ?? ''} onCerrar={() => setFoto(null)} />
    </div>
  )
}
