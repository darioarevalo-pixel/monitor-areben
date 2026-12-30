'use client'

/**
 * La lista de Reposición y de Devolución con la forma del POS (Bruno y Darío, 12-dic-2026; prototipo
 * https://claude.ai/artifact/At5PiVonU5wBjcN8T5ZgCg). La MISMA pantalla para los dos sentidos (Bruno: «la devolución es igual
 * a la reposición pero al revés»): grupos con su color, un renglón por producto con su foto, y debajo sus variantes con la
 * cantidad. Tocando el nombre se abre el detalle (motivo, stock, venta).
 *
 * Sin cálculo: lo que se muestra lo arma `ReposicionZattia.tsx` con las reglas de `lib/reposicion`.
 */

import { useState, type ReactNode } from 'react'
import { Button, Icono, color, font, space, weight } from '@/components/ui'
import { ChipMarca, FotoProducto, IconoMarca, type Marca } from './partes'

/** Los colores de cada grupo: el borde izquierdo de su tarjeta. */
const COLOR_GRUPO = { pedidos: '#067647', reposicion: '#4f46e5', devolucion: '#c11574', online: '#b54708', exhibicion: '#b54708', manual: '#0e7490', local: '#7a5af8', insumos: '#475467', sinstock: '#b54708' } as const
export type ClaveGrupoLista = keyof typeof COLOR_GRUPO

export type VarLista = {
  vid: string
  talle: string
  sku: string
  cant: number
  /** Lo más que se puede pedir: lo que hay en el lugar de donde sale. */
  max: number
  /** Lo mínimo (lo ya escaneado con la preparación abierta). */
  min: number
  /** Pedidos: la cantidad ⛔ se cambia (Bruno 12-dic-2026). */
  fija?: boolean
  /** Sólo se lee, sin ser de un pedido web (lo que pidió el Local). */
  quieta?: boolean
  /** Exhibición (BDI): el lugar en la pared. `cambiar` falta con la preparación abierta: ahí lo pone el Depósito. */
  lugar?: { valor: string; mal: boolean; cambiar?: (texto: string) => void }
  marcas: { m: Marca; title: string; texto?: string }[]
  motivo?: string
  celdas: { k: string; v: ReactNode; tono?: 'da' | 'ok' | 'dev' }[]
}

export type ProdLista = {
  pid: string
  name: string
  cat: string
  foto: string | null
  nuevo?: boolean
  /** El renglón de arriba del detalle (devolución: alta en Tienda Nube, semanas de stock). */
  info?: string
  /** «Venta semanal 2,5» · «Vendidas en 60 días 12». */
  venta?: { k: string; v: string }
  /** Devolución: En bolsa (`true`) o Libre (`false`). `undefined` = ⛔ se elige (BDI). */
  bolsa?: boolean
  /** Un insumo: ícono en vez de foto. */
  insumo?: boolean
  /** Lo propio de este renglón (Pedir: el motivo o el estado). */
  extra?: ReactNode
  /** Lo que se abre debajo del renglón, en vez del detalle de siempre (Pedir: el motivo). */
  detalle?: ReactNode
  /** Quién lo tiene abierto lo maneja la pantalla. Sin esto, cada renglón se abre solo. */
  despliegue?: { abierto: boolean; cambiar: () => void }
  /** Con «Sacar», aunque el grupo ⛔ sea Manual. `'x'`: el botón es una X (Pedir, Bruno 30-dic-2026). */
  sacar?: boolean | 'x'
  vars: VarLista[]
}

export type GrupoLista = { clave: ClaveGrupoLista; titulo: string; ayuda?: string; prods: ProdLista[]; pie?: ReactNode }

export function ListaRepo({ grupos, onCant, onBolsa, onSacar }: {
  grupos: GrupoLista[]
  onCant: (vid: string, n: number) => void
  onBolsa?: (pid: string, v: boolean) => void
  /** Los grupos Manual y Exhibición: saca el producto de la lista. */
  onSacar?: (pid: string, vid: string) => void
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: space[3] }}>
      {grupos.map((g) => {
        const total = g.prods.reduce((s, p) => s + p.vars.reduce((x, v) => x + v.cant, 0), 0)
        return (
          <section key={g.clave} aria-label={g.titulo} style={{ background: color.surface, border: `1px solid ${color.line}`, borderLeft: `4px solid ${COLOR_GRUPO[g.clave]}`, borderRadius: 12, overflow: 'hidden' }}>
            <header style={{ display: 'flex', alignItems: 'baseline', gap: space[2], padding: `${space[3]}px ${space[4]}px`, borderBottom: g.prods.length ? `1px solid ${color.line}` : undefined }}>
              <b style={{ fontSize: font.lg, color: COLOR_GRUPO[g.clave] }}>{g.titulo}</b>
              <span style={{ fontSize: font.sm, color: color.mut }}>
                {total} {g.prods.some((p) => p.insumo) ? (total === 1 ? 'unidad' : 'unidades') : total === 1 ? 'producto' : 'productos'}
              </span>
              {g.ayuda && <span style={{ fontSize: font.sm, color: color.mut2, marginLeft: 'auto' }}>{g.ayuda}</span>}
            </header>
            {g.prods.map((p, i) => (
              <RenglonProducto key={`${p.pid}-${i}`} p={p} manual={p.sacar !== undefined ? !!p.sacar : (g.clave === 'manual' || p.vars.some((v) => v.lugar?.cambiar))} onCant={onCant} onBolsa={onBolsa} onSacar={onSacar} />
            ))}
            {g.pie}
          </section>
        )
      })}
    </div>
  )
}

function RenglonProducto({ p, manual, onCant, onBolsa, onSacar }: { p: ProdLista; manual: boolean; onCant: (vid: string, n: number) => void; onBolsa?: (pid: string, v: boolean) => void; onSacar?: (pid: string, vid: string) => void }) {
  const [propio, setPropio] = useState(false)
  const abierto = p.despliegue?.abierto ?? propio
  const total = p.vars.reduce((s, v) => s + v.cant, 0)
  return (
    <div style={{ borderTop: `1px solid ${color.bg2}` }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: space[3], padding: `${space[2]}px ${space[4]}px`, flexWrap: 'wrap' }}>
        <FotoProducto src={p.foto} nombre={p.name} insumo={p.insumo} />
        <button
          type="button"
          onClick={() => (p.despliegue ? p.despliegue.cambiar() : setPropio((x) => !x))}
          aria-expanded={abierto}
          style={{ height: 'auto', flex: '0 1 260px', minWidth: 180, textAlign: 'left', border: 0, background: 'transparent', padding: 0, cursor: 'pointer', color: color.ink }}
        >
          <span style={{ color: color.mut2, marginRight: 4 }}>{abierto ? '▾' : '▸'}</span>
          <b style={{ fontWeight: weight.bold }}>{p.name}</b>
          <span style={{ display: 'block', fontSize: font.xs, color: color.mut2, marginLeft: 14 }}>
            {p.cat}
            {p.nuevo && <span style={{ marginLeft: 6, color: color.brand, fontWeight: weight.semibold }}>nuevo</span>}
          </span>
        </button>
        {/* Los talles pegados al nombre y en su propia columna (prototipo): con muchos, bajan adentro de ella y el total ⛔ se suelta. */}
        <div style={{ display: 'flex', gap: space[2], flexWrap: 'wrap', alignItems: 'center', flex: '1 1 300px', minWidth: 0 }}>
          {p.vars.map((v) => (
            v.lugar ? <PastillaLugar key={v.vid} v={v} lugar={v.lugar} nombre={p.name} /> : <PastillaVariante key={v.vid} v={v} onCant={onCant} />
          ))}
        </div>
        {p.bolsa !== undefined && onBolsa && (
          <div className="repo-seg-claro" role="group" aria-label={`Cómo vuelve ${p.name}`} style={{ display: 'flex', gap: 2, background: color.bg2, padding: 2, borderRadius: 8 }}>
            {[true, false].map((b) => (
              <button
                key={String(b)}
                type="button"
                aria-pressed={p.bolsa === b}
                onClick={() => onBolsa(p.pid, b)}
                style={{ height: 26, padding: '0 10px', border: 0, borderRadius: 6, fontSize: font.sm, fontWeight: weight.semibold, cursor: 'pointer', background: p.bolsa === b ? color.surface : 'transparent', color: p.bolsa === b ? color.ink : color.mut, boxShadow: p.bolsa === b ? '0 1px 2px rgba(0,0,0,.08)' : 'none' }}
              >
                {b ? 'En bolsa' : 'Libre'}
              </button>
            ))}
          </div>
        )}
        {p.extra}
        {manual && onSacar && (
          <Button size="sm" variant="ghost" onClick={() => onSacar(p.pid, p.vars[0].vid)} {...(p.sacar === 'x' ? { 'aria-label': `Sacar ${p.name}`, title: 'Sacar', style: { width: 36, height: 36, padding: 0 } } : {})}>
            {p.sacar === 'x' ? <Icono nombre="cruz" size={16} /> : 'Sacar'}
          </Button>
        )}
        <b style={{ minWidth: 28, textAlign: 'right', fontSize: font.lg }}>{total}</b>
      </div>
      {abierto && (p.detalle ?? <DetalleProducto p={p} />)}
    </div>
  )
}

/** Exhibición: el celular y su lugar en la pared. Siempre es 1: una funda por lugar. */
function PastillaLugar({ v, lugar, nombre }: { v: VarLista; lugar: NonNullable<VarLista['lugar']>; nombre: string }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, border: `1px solid ${lugar.mal ? color.dangerBorder : color.line}`, background: color.surface, borderRadius: 999, padding: '0 4px 0 10px', height: 32 }}>
      <span style={{ fontSize: font.sm, fontWeight: weight.semibold, color: color.ink2 }}>{v.talle}</span>
      {lugar.cambiar ? (
        <input
          className="mo-input"
          value={lugar.valor}
          maxLength={3}
          placeholder="Lugar"
          aria-label={`Lugar de ${nombre} ${v.talle}`}
          onChange={(e) => lugar.cambiar!(e.target.value)}
          style={{ width: 66, height: 24, textAlign: 'center', padding: 0, fontWeight: 700 }}
        />
      ) : (
        <b style={{ padding: '0 6px' }}>{lugar.valor || 'Sin lugar'}</b>
      )}
    </span>
  )
}

/** «talle − [cant] +»: la cantidad de una variante, con sus marcas sólo como íconos. */
function PastillaVariante({ v, onCant }: { v: VarLista; onCant: (vid: string, n: number) => void }) {
  const set = (n: number) => onCant(v.vid, Math.max(v.min, Math.min(v.max, n)))
  const btn: React.CSSProperties = { height: 26, width: 24, padding: 0, border: 0, background: 'transparent', color: color.mut, fontSize: 16, cursor: 'pointer' }
  return (
    <span
      title={v.fija ? 'Es lo del pedido: la cantidad no se cambia' : undefined}
      style={{ display: 'inline-flex', alignItems: 'center', gap: 2, border: `1px solid ${v.fija ? color.successBorder : color.line}`, background: v.fija ? color.successBg : color.surface, borderRadius: 999, padding: '0 4px 0 10px', height: 32 }}
    >
      <span style={{ fontSize: font.sm, fontWeight: weight.semibold, color: color.ink2, marginRight: 2 }}>{v.talle}</span>
      {!v.fija && !v.quieta && (
        <button type="button" aria-label={`Uno menos de ${v.talle}`} onClick={() => set(v.cant - 1)} disabled={v.cant <= v.min} style={btn}>
          −
        </button>
      )}
      {v.fija || v.quieta ? (
        <b style={{ minWidth: 26, textAlign: 'center', padding: '0 6px' }}>{v.cant}</b>
      ) : (
        <input
          className="mo-input mo-input--num"
          type="number"
          min={v.min}
          max={v.max}
          inputMode="numeric"
          value={v.cant}
          onChange={(e) => set(parseInt(e.target.value, 10) || 0)}
          aria-label={`Cantidad de ${v.talle}`}
          style={{ width: 40, height: 24, textAlign: 'center', padding: 0, fontWeight: 700, border: 0, background: 'transparent' }}
        />
      )}
      {!v.fija && !v.quieta && v.cant < v.max && (
        <button type="button" aria-label={`Uno más de ${v.talle}`} onClick={() => set(v.cant + 1)} style={btn}>
          +
        </button>
      )}
      {!v.fija && !v.quieta && v.cant >= v.max && <span style={{ width: 24 }} />}
      {v.marcas.map((x) => (
        <IconoMarca key={x.m} m={x.m} title={x.title} texto={x.texto} />
      ))}
    </span>
  )
}

/** El detalle de un producto: lo que lo explica, por variante (antes eran columnas de una tabla). */
function DetalleProducto({ p }: { p: ProdLista }) {
  const tono = { da: color.dangerInk, ok: color.successInk, dev: '#c11574' }
  return (
    <div style={{ padding: `0 ${space[4]}px ${space[3]}px ${space[4] + 48}px`, display: 'flex', flexDirection: 'column', gap: space[2] }}>
      {p.info && <div style={{ fontSize: font.sm, color: color.mut }}>{p.info}</div>}
      {p.venta && (
        <div style={{ display: 'inline-flex', alignSelf: 'flex-start', gap: space[2], alignItems: 'baseline', background: color.brandBg, border: `1px solid ${color.brandBorder}`, color: color.brand, borderRadius: 8, padding: '4px 10px', fontSize: font.sm }}>
          {p.venta.k} <b style={{ fontSize: font.md }}>{p.venta.v}</b>
        </div>
      )}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: space[2] }}>
        {p.vars.map((v) => (
          <div key={v.vid} style={{ border: `1px solid ${color.line}`, borderRadius: 10, padding: `${space[2]}px ${space[3]}px`, minWidth: 220 }}>
            <div style={{ display: 'flex', gap: space[2], alignItems: 'center', flexWrap: 'wrap', marginBottom: 4 }}>
              <b>{v.talle}</b>
              <span style={{ fontSize: font.xs, color: color.mut2 }}>{v.sku || 'sin SKU'}</span>
              {v.marcas.map((x) => (
                <ChipMarca key={x.m} m={x.m} title={x.title} texto={x.texto} />
              ))}
            </div>
            {v.motivo && (
              <div style={{ display: 'inline-block', fontSize: font.xs, color: color.ink2, background: color.bg2, borderRadius: 999, padding: '1px 8px', marginBottom: 6 }}>{v.motivo}</div>
            )}
            {v.celdas.length > 0 && <div style={{ display: 'grid', gridTemplateColumns: `repeat(${v.celdas.length}, auto)`, gap: `0 ${space[3]}px`, fontSize: font.xs, color: color.mut2 }}>
              {v.celdas.map((c) => (
                <span key={c.k}>{c.k}</span>
              ))}
              {v.celdas.map((c) => (
                <b key={c.k} style={{ fontSize: font.md, color: c.tono ? tono[c.tono] : color.ink }}>
                  {c.v}
                </b>
              ))}
            </div>}
          </div>
        ))}
      </div>
    </div>
  )
}

/** El buscador del grupo Manual (el del ERP: SKU, código o palabras del nombre). */
/** Una variante encontrada. `hay: null` = un insumo: se pide por su unidad. */
export type FilaBuscador = { vid: string; pid: string; name: string; talle: string; hay: number | null; foto: string | null; enLista: boolean; insumo?: boolean }

export function BuscadorManual({ sentido, buscar, onAgregar, onCerrar, placeholder = 'Buscar producto…', cierraAlElegir = false }: {
  sentido: 'llevar' | 'devolver'
  placeholder?: string
  /** Pedir (Bruno 30-dic-2026): se elige con «+» y las opciones se cierran. */
  cierraAlElegir?: boolean
  buscar: (q: string) => { filas: FilaBuscador[]; cortado: boolean }
  onAgregar: (vid: string) => void
  /** Sin él, el buscador está siempre abierto. */
  onCerrar?: () => void
}) {
  const [q, setQ] = useState('')
  const r = q.trim().length >= 2 ? buscar(q) : null
  const porProducto = new Map<string, { name: string; foto: string | null; insumo?: boolean; vars: NonNullable<typeof r>['filas'] }>()
  for (const f of r?.filas ?? []) {
    const p = porProducto.get(f.pid) ?? { name: f.name, foto: f.foto, insumo: f.insumo, vars: [] }
    p.vars.push(f)
    porProducto.set(f.pid, p)
  }
  const donde = sentido === 'llevar' ? 'en el depósito' : 'en el local'
  return (
    <div style={{ padding: `${space[3]}px ${space[4]}px`, borderTop: `1px solid ${color.bg2}`, display: 'flex', flexDirection: 'column', gap: space[2] }}>
      <div style={{ display: 'flex', gap: space[2] }}>
        <input className="mo-input" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} aria-label={placeholder.replace('…', '')} style={{ flex: 1 }} />
        {onCerrar && (
          <Button variant="ghost" onClick={onCerrar}>
            Cerrar
          </Button>
        )}
      </div>
      {r && !r.filas.length && (
        <div style={{ fontSize: font.sm, color: color.mut }}>
          Ningún producto coincide con «{q.trim()}» con stock {donde}.
        </div>
      )}
      {[...porProducto].map(([pid, p]) => (
        <div key={pid} style={{ display: 'flex', gap: space[3], alignItems: 'center', flexWrap: 'wrap' }}>
          <FotoProducto src={p.foto} nombre={p.name} size={30} insumo={p.insumo} />
          <span style={{ flex: '1 1 180px' }}>
            <b style={{ fontSize: font.base }}>{p.name}</b>
            {/* El stock en un solo renglón, ⛔ repetido al lado de cada botón (Bruno 30-dic-2026: «nubla la vista»). */}
            {cierraAlElegir && !p.insumo && (
              <span style={{ display: 'block', fontSize: font.xs, color: color.mut2 }}>
                Depósito: {!p.vars.some((v) => v.hay) ? <span style={{ color: color.warningInk }}>sin stock</span> : p.vars.map((v, i) => <span key={v.vid}>{i > 0 && ' · '}{p.vars.length > 1 && `${v.talle} `}{v.hay ? v.hay : <span style={{ color: color.warningInk }}>sin stock</span>}</span>)}
              </span>
            )}
          </span>
          <span style={{ display: 'inline-flex', gap: space[cierraAlElegir ? 2 : 3], flexWrap: 'wrap' }}>
          {p.vars.map((v) => (
            <span key={v.vid} style={{ display: 'inline-flex', gap: space[1], alignItems: 'center', fontSize: font.sm, color: color.mut }}>
              {!cierraAlElegir && `${v.talle}: ${v.hay} ${donde}`}
              <Button
                size="sm"
                variant="outline"
                disabled={v.enLista}
                title={v.enLista ? 'Ya está en la lista' : undefined}
                aria-label={cierraAlElegir ? `Agregar ${v.name} ${v.talle}` : undefined}
                onClick={() => {
                  onAgregar(v.vid)
                  if (cierraAlElegir) setQ('')
                }}
                style={cierraAlElegir ? { height: 36, padding: '0 12px', fontSize: font.md } : undefined}
              >
                {cierraAlElegir ? <>{v.talle} <b style={{ fontSize: 18, marginLeft: 6 }}>+</b></> : 'Agregar'}
              </Button>
            </span>
          ))}
          </span>
        </div>
      ))}
      {r?.cortado && <div style={{ fontSize: font.xs, color: color.mut2 }}>Hay más: sumá otra palabra.</div>}
    </div>
  )
}
