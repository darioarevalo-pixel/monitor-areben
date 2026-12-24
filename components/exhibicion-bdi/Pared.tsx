'use client'

import { Fragment } from 'react'
import { Button, Badge, Card, Chips, color, font, space, weight } from '@/components/ui'
import type { ParedBdi } from '@/lib/exhibicion-bdi/cliente'
import { COLS, FILAS, LUGARES } from '@/lib/exhibicion-bdi/reglas.core.js'
import { cambioDeLugar, lugaresDelFiltro, type FilaCambio, type FiltroPared } from '@/lib/exhibicion-bdi/vista'
import { usePantallaAngosta } from '@/lib/movil'
import { EtiquetaEstado, EtiquetaMotivo, FotoFunda, type Buscador } from './partes'

type Acciones = { onElegir: (lugar: string) => void; onAjuste: (lugar: string) => void; onDeshacer: (id: string) => void }

export function Pared({ pared, filas, b, filtro, onFiltro, lugar, onLugar, ocupado, ...acciones }: {
  pared: ParedBdi; filas: FilaCambio[]; b: Buscador; filtro: FiltroPared; onFiltro: (f: FiltroPared) => void
  lugar: string; onLugar: (l: string) => void; ocupado: boolean
} & Acciones) {
  const angosta = usePantallaAngosta()
  const van = lugaresDelFiltro(pared, filas, filtro)
  const n = (f: FiltroPared) => lugaresDelFiltro(pared, filas, f).size
  const funda = new Map(pared.lugares.map((l) => [l.lugar, l.funda]))
  const proximas = new Set(pared.proximas)
  const cambiadas = new Set(pared.recientes.map((c) => c.lugar))
  /** El punto de cada lugar: rojo con cambio, ámbar en 2 semanas, verde recién cambiada. */
  const punto = (l: string) => (cambioDeLugar(filas, l) ? color.danger : proximas.has(l) ? 'var(--mo-warning-solid)' : cambiadas.has(l) ? color.success : null)
  const guia: React.CSSProperties = { display: 'grid', placeItems: 'center', fontSize: font.sm, color: color.mut, background: color.bg2 }

  return (
    <>
      <div style={{ marginBottom: space[3] }}>
        <Chips<FiltroPared> value={filtro} onChange={onFiltro} opciones={[
          { key: 'todas', label: 'Todas', n: n('todas') },
          { key: 'nueva', label: pared.coleccion, n: n('nueva') },
          { key: 'cambio', label: 'Con cambio', n: n('cambio') },
          { key: 'proximas', label: 'Próximas · 2 semanas', n: n('proximas') },
          { key: 'cambiadas', label: 'Cambiadas · 7 días', n: n('cambiadas') },
        ]} />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: angosta ? 'minmax(0, 1fr)' : 'minmax(0, 1fr) 320px', gap: space[4], alignItems: 'start' }}>
        <Card style={{ padding: 0, overflowX: 'auto' }}>
          <div style={{ display: 'grid', gridTemplateColumns: `22px repeat(${COLS}, minmax(44px, 1fr))`, minWidth: 880, gap: 1, background: color.line2 }}>
            <span style={guia} />
            {Array.from({ length: COLS }, (_, c) => <span key={c} style={guia}>{c + 1}</span>)}
            {[...FILAS].map((fila) => (
              <Fragment key={fila}>
                <span style={guia}>{fila}</span>
                {Array.from({ length: COLS }, (_, c) => {
                  const l = fila + (c + 1)
                  if (!LUGARES.includes(l)) return <span key={l} style={{ background: color.bg2 }} />
                  const f = funda.get(l) ?? null
                  const nombre = b.diseno(f)?.nombre ?? (f ? 'Sin stock' : 'Vacío')
                  const texto = `${l} ${nombre}${f ? ` ${b.variante(f)?.celular ?? ''}` : ''}`.trim()
                  const p = punto(l)
                  return (
                    <button key={l} type="button" aria-pressed={l === lugar} aria-label={texto} title={texto} onClick={() => onLugar(l)}
                      style={{ position: 'relative', height: 'auto', aspectRatio: '3 / 4', padding: 3, border: 0, borderRadius: 0, cursor: 'pointer', background: color.surface, opacity: van.has(l) ? 1 : 0.25, outline: l === lugar ? `3px solid ${color.brandSolid}` : undefined, outlineOffset: -3 }}>
                      {f ? <FotoFunda src={b.foto(f)} nombre={nombre} /> : <span style={{ fontSize: font.sm, color: color.mut2 }}>{l}</span>}
                      {p && <span aria-hidden style={{ position: 'absolute', right: 3, top: 3, width: 12, height: 12, borderRadius: '50%', border: `2px solid ${color.surface}`, background: p }} />}
                    </button>
                  )
                })}
              </Fragment>
            ))}
          </div>
        </Card>
        <Ficha pared={pared} filas={filas} b={b} lugar={lugar} proxima={proximas.has(lugar)} fija={!angosta} ocupado={ocupado} {...acciones} />
      </div>
    </>
  )
}

function Ficha({ pared, filas, b, lugar, proxima, fija, ocupado, onElegir, onAjuste, onDeshacer }: {
  pared: ParedBdi; filas: FilaCambio[]; b: Buscador; lugar: string; proxima: boolean; fija: boolean; ocupado: boolean
} & Acciones) {
  const f = pared.lugares.find((l) => l.lugar === lugar)?.funda ?? null
  const d = b.diseno(f), v = b.variante(f)
  const c = cambioDeLugar(filas, lugar)
  const otros = f ? pared.lugares.filter((l) => l.lugar !== lugar && l.funda?.p === f.p).map((l) => l.lugar) : []
  const entra = c?.entra ? { d: b.diseno(c.entra), v: b.variante(c.entra) } : null
  const sePuedeElegir = pared.puede.editar && (!c || c.estado === 'pendiente')
  const deshacible = c?.id && c.estado === 'pendiente' && c.motivo !== 'fallado' && c.motivo !== 'faltante' ? c.id : null
  const datos: [string, React.ReactNode][] = d
    ? [['Exhibición', v?.exh ?? 0], ['Depósito', v?.dep ?? 0], ['Local', v?.loc ?? 0], ['Vendidas en 30 días', v?.v30 ?? 0], ['Diseño en Depósito', d.total], ['Celulares con stock', d.celulares], ['Otros lugares', otros.join(' · ') || '—']]
    : []
  return (
    <Card style={{ padding: space[4], ...(fija ? { position: 'sticky', top: space[3] } : null) }}>
      <div aria-live="polite">
        <div style={{ display: 'flex', gap: space[3], marginBottom: space[3] }}>
          {f && <FotoFunda src={b.foto(f)} nombre={d?.nombre ?? ''} ancho={72} />}
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: font.sm, color: color.mut }}>Lugar {lugar}</div>
            <h2 style={{ margin: 0, fontSize: font.xl, lineHeight: 1.25 }}>{f ? d?.nombre ?? 'Sin stock' : 'Vacío'}</h2>
            {v && <div>{v.celular}</div>}
            {v && <div style={{ fontSize: font.sm, color: color.mut }}>{v.sku ?? 'Sin SKU'}</div>}
          </div>
        </div>
        {datos.length > 0 && (
          <dl style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: `${space[1]}px ${space[3]}px`, margin: `0 0 ${space[3]}px` }}>
            {datos.map(([t, n]) => (
              <Fragment key={t}>
                <dt style={{ color: color.mut }}>{t}</dt>
                <dd style={{ margin: 0, textAlign: 'right', fontWeight: weight.semibold, fontVariantNumeric: 'tabular-nums' }}>{n}</dd>
              </Fragment>
            ))}
          </dl>
        )}
        {c && (
          <div style={{ borderTop: `1px solid ${color.line}`, paddingTop: space[3], marginBottom: space[3] }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: space[2], marginBottom: space[2] }}><EtiquetaMotivo c={c} /><EtiquetaEstado c={c} /></div>
            {entra ? (
              <div style={{ display: 'flex', gap: space[2], alignItems: 'center' }}>
                <FotoFunda src={b.foto(c.entra)} nombre={entra.d?.nombre ?? ''} ancho={36} />
                <div>
                  <div style={{ fontSize: font.sm, color: color.mut }}>Se exhibe</div>
                  <div style={{ fontWeight: weight.semibold }}>{entra.d?.nombre ?? 'Sin stock'}</div>
                  {entra.v && <div>{entra.v.celular} · {entra.v.dep} en Depósito</div>}
                </div>
              </div>
            ) : <div>Ningún reemplazo de ese color cumple las reglas.</div>}
          </div>
        )}
        {!c && proxima && <div style={{ marginBottom: space[3] }}><Badge tone="warning" subtle>Stock bajo en 2 semanas</Badge></div>}
      </div>
      {pared.puede.editar && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: space[2] }}>
          {sePuedeElegir && <Button disabled={ocupado} {...(c && !c.entra ? { variant: 'solid' as const, tone: 'brand' as const } : {})} onClick={() => onElegir(lugar)}>{c && !c.entra ? 'Elegir reemplazo' : f || c ? 'Cambiar funda' : 'Elegir funda'}</Button>}
          {deshacible && <Button disabled={ocupado} onClick={() => onDeshacer(deshacible)}>Deshacer</Button>}
          {f && <Button disabled={ocupado} tone="danger" onClick={() => onAjuste(lugar)}>Nuevo ajuste</Button>}
        </div>
      )}
    </Card>
  )
}
