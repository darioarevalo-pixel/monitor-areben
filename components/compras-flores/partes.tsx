'use client'

/** Las piezas chicas de Compras en Flores. */
import { useRef, useState } from 'react'
import { Badge, Lightbox, useToast } from '@/components/ui'
import { achicarADataUrl } from '@/lib/imagenes'
import { thumbTN } from '@/lib/tncat/thumb'
import { hoyEnArgentina, vencimientoDe } from '@/lib/compras-flores/core'
import { unidadesDe } from '@/lib/compra-sugerida/lista'
import type { Compra, ProductoMarcado, ProductoDeProveedor, ProveedorDeCompra } from '@/lib/compras-flores/tipos'

export const vendidas = (p: ProveedorDeCompra | null) => (p?.productos.length ? `${p.v30} vendidas en 30 días` : 'Sin ventas')

/** Una foto, o el lugar que ocuparía. Sin señal la foto de la tienda puede ⛔ bajar: tampoco queda un ícono roto. */
export function Foto({ src, alt = '', ancho = 320 }: { src?: string | null; alt?: string; ancho?: number }) {
  const [rota, setRota] = useState<string | null>(null)
  if (!src || rota === src) return <span className="cf-foto cf-sinfoto">Sin foto</span>
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="cf-foto" loading="lazy" src={thumbTN(src, ancho)} alt={alt} onError={() => setRota(src)} />
}

export function Cuatro({ fotos }: { fotos: (string | null | undefined)[] }) {
  return fotos.length ? <span className="cf-cuatro">{fotos.slice(0, 4).map((f, i) => <Foto key={i} src={f} ancho={200} />)}</span> : null
}

export function EstadoFactura({ c, sinSubir }: { c: Compra; sinSubir?: string }) {
  const chapa = c.factura_estado === 'entregada' ? <Badge tone="success">Factura entregada</Badge>
    : c.factura_estado === 'pendiente' ? <Badge tone={vencimientoDe(c.factura_para, hoyEnArgentina()).tono}>Factura pendiente</Badge>
      : <Badge>Sin factura</Badge>
  return (
    <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
      {chapa}
      {sinSubir !== undefined && <Badge tone={sinSubir ? 'danger' : 'brand'}>Sin subir</Badge>}
    </span>
  )
}

export function Producto({ p, onAbrir, marcado, onMarcar }: { p: ProductoDeProveedor; onAbrir: () => void; marcado?: boolean; onMarcar?: () => void }) {
  return (
    <div className="cf-prod">
      <button type="button" className="cf-prod-abre" style={{ height: 'auto' }} onClick={onAbrir}>
        <Foto src={p.fotos?.[0]} alt={p.nombre} />
        {!p.stock && <span className="mo-agotado"><Badge tone="danger">Sin stock</Badge></span>}
        <strong>{p.nombre}</strong>
        <span className="cf-prod-datos cf-num"><span>{p.v30} vendidas</span><span>Stock {p.stock}</span></span>
      </button>
      {onMarcar && (
        <button type="button" className="cf-tilde" style={{ height: 48 }} aria-pressed={!!marcado} aria-label={`Marcar ${p.nombre} como comprado`} onClick={onMarcar}>
          <i>✓</i>
        </button>
      )}
    </div>
  )
}

/** Un producto de una compra, con cuántas de cada variante. */
export function ConCantidades({ p, onSacar, children }: { p: ProductoMarcado; onSacar?: () => void; children?: React.ReactNode }) {
  return (
    <div className="cf-item">
      <div className="cf-fila">
        <span className="cf-mini"><Foto src={p.foto} alt={p.nombre} ancho={160} /></span>
        <div className="cf-crece">
          <strong>{p.nombre}</strong>
          {!children && <div className="cf-mut cf-num">{Object.entries(p.cantidades ?? {}).map(([n, u]) => `${n} ${u}`).join(' · ')}</div>}
        </div>
        <b className="cf-num">{unidadesDe(p)} u.</b>
        {onSacar && <button type="button" className="cf-x" style={{ height: 44 }} aria-label={`Sacar ${p.nombre} de la compra`} onClick={onSacar}>×</button>}
      </div>
      {children}
    </div>
  )
}

/** Elegir fotos (cámara o galería, las que sean) y achicarlas en el celular. */
export function useElegirFotos(onFotos: (fotos: string[]) => void) {
  const input = useRef<HTMLInputElement>(null)
  const toast = useToast()
  const [leyendo, setLeyendo] = useState(false)
  async function leer(el: HTMLInputElement) {
    const archivos = [...(el.files ?? [])]
    // Se limpia ya: sin esto, elegir dos veces la misma foto ⛔ avisa.
    el.value = ''
    if (!archivos.length) return
    setLeyendo(true)
    // De a una: varias fotos de cámara a la vez llenan la memoria del celular.
    const listas: string[] = []
    let fallas = 0
    for (const a of archivos) {
      try { listas.push(await achicarADataUrl(a)) } catch { fallas++ }
    }
    setLeyendo(false)
    if (listas.length) onFotos(listas)
    if (fallas) toast.error(fallas === 1 ? 'No se pudo leer una foto.' : `No se pudieron leer ${fallas} fotos.`)
  }
  return {
    leyendo,
    abrir: () => input.current?.click(),
    campo: <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => void leer(e.currentTarget)} />,
  }
}

export function CargarFotos({ fotos, rotulo, onSumar, onSacar }: { fotos: string[]; rotulo: string; onSumar: (f: string[]) => void; onSacar: (i: number) => void }) {
  const { abrir, campo, leyendo } = useElegirFotos(onSumar)
  return (
    <div className="cf-fotos">
      {fotos.map((f, i) => (
        <figure key={`${i}-${f.slice(-24)}`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={f} alt="" />
          <button type="button" className="cf-saca" style={{ height: 40 }} aria-label="Eliminar foto" onClick={() => onSacar(i)}><i>×</i></button>
        </figure>
      ))}
      <button type="button" className="cf-mas" style={{ height: 'auto' }} disabled={leyendo} onClick={abrir}><span>+</span>{leyendo ? 'Cargando…' : rotulo}</button>
      {campo}
    </div>
  )
}

export function TiraDeFotos({ titulo, fotos }: { titulo: string; fotos: string[] }) {
  const [grande, setGrande] = useState<string | null>(null)
  if (!fotos.length) return null
  return (
    <div className="mo-card">
      <h2>{titulo}</h2>
      <div className="cf-tira">
        {fotos.map((f, i) => (
          <button key={i} type="button" className="cf-ver" style={{ height: 'auto', flex: '0 0 auto' }} aria-label={`Ampliar foto ${i + 1}`} onClick={() => setGrande(f)}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={f} alt="" />
          </button>
        ))}
      </div>
      <Lightbox src={grande} alt={titulo} onCerrar={() => setGrande(null)} />
    </div>
  )
}
