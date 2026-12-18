'use client'
/** El buscador de productos del cambio con envío: en lugar de uno de la venta (`deSale`), o uno de más. Un clic elige la variante. */
import { useState } from 'react'
import type { ItemCambioEnvio } from '@/lib/erp/cliente'
import { plata } from '@/lib/erp/ventas-lista.core.js'
import { agrupar, Dot, Funda, I, Miniatura } from './CambiarProductoTN'

export const conVariante = (x: { nombre: string; valores: string[] }) => [x.nombre, ...x.valores].filter(Boolean).join(' · ')
export const DifPill = ({ d }: { d: number }) => d > 0 ? <span className="pill t-wa"><I k="sube" />{plata(d)}</span> : d < 0 ? <span className="pill t-in"><I k="baja" />{plata(-d)}</span> : <span className="pill t-ne"><I k="igual" />Mismo precio</span>

export function BuscadorEnvio({ catalogo, deSale = null, usadas, fotoDe, onElegir, onCerrar }: {
  catalogo: ItemCambioEnvio[]
  deSale?: { nombre: string; valores: string[]; precio: number; variant_id: number | null } | null
  /** Las unidades de esa variante ya elegidas en este cambio: la última ⛔ se elige dos veces. */
  usadas: (variante: number) => number
  fotoDe: (nombre: string, sku: string | null) => string | null
  onElegir: (it: ItemCambioEnvio) => void
  onCerrar?: () => void
}) {
  const [q, setQ] = useState('')
  const palabras = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const grupos = agrupar(catalogo.filter((it) => it.variant_id !== deSale?.variant_id && palabras.every((w) => `${it.nombre} ${it.valores.join(' ')} ${it.sku ?? ''}`.toLowerCase().includes(w)))).slice(0, 40)
  return (
    <div className="pick">
      <div className="pick-top"><span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>{deSale ? <><I k="cambio" c="ic16" />En lugar de {conVariante(deSale)}</> : 'Agregar producto'}</span>
        {onCerrar && <button type="button" className="ib" title="Cerrar" aria-label="Cerrar el buscador" onClick={onCerrar}><I k="x" c="ic16" /></button>}</div>
      <div className="campo"><I k="lupa" /><input autoFocus placeholder="Escaneá o buscá el producto" value={q} autoComplete="off" onChange={(e) => setQ(e.target.value)} /></div>
      <div className="lista-res">
        {grupos.length ? grupos.map((g) => (
          <div key={g.product_id} className="gp">
            <div className="gp-top"><Miniatura foto={fotoDe(g.nombre, g.items[0].sku)} w={24} si_no={<Funda valores={g.items[0].valores} w={24} />} /><b>{g.nombre}</b><span className="p">{plata(g.precio)}</span>{deSale && <span style={{ marginLeft: 'auto' }}><DifPill d={g.precio - deSale.precio} /></span>}</div>
            {g.mods.map((m) => (
              <div key={m.mod} className="mod"><span>{m.mod}</span><div className="vchips">
                {m.items.map((it) => { const queda = it.disponible - usadas(it.variant_id); return (
                  <button type="button" key={it.variant_id} className="vchip" disabled={queda <= 0 || !it.erp} title={`${it.valores.join(' · ')} · stock ${queda}`} onClick={() => { onElegir(it); setQ('') }}>
                    <Dot valores={it.valores} />{m.chip(it)}<span className={`st ${queda === 1 ? 'uno' : ''}`}>{queda}</span></button>) })}
              </div></div>
            ))}
          </div>
        )) : <div style={{ fontSize: 13, color: 'var(--mo-mut)', padding: '8px 2px' }}>Ningún producto coincide con «{q}».</div>}
      </div>
    </div>
  )
}
