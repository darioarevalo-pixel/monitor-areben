'use client'

/**
 * «Nueva solicitud» con la forma del POS (Bruno 12-dic): un campo grande para buscar, «¿Ya tenés los productos?
 * Escanealos», «¿No lo encontrás? Cargalo sin código», «Agregar desde una orden recibida», y a la derecha el Motivo
 * (obligatorio) con «Guardar». El lado de cada producto lo pone el stock (`origenDe`): quien pide ⛔ lo elige.
 *
 * Usa el borrador de siempre (`lib/sesionfotos/draft.ts`). Lo escaneado nace preparado; si al guardar un lado quedó todo
 * escaneado, ese lado se cierra con su salida (como en el prototipo).
 */

import { useMemo, useState } from 'react'
import {
  agregarManual, buscarConResto, escanearDraft, expandirProductos, procesarDraft, quitarManual, quitarPendiente, quitarProd, setVarQty,
  tildarVariantes, toggleVar, traerProducto, traerVariante, vidsAusentes, draftVacio, type Draft,
} from '@/lib/sesionfotos/draft'
import { origenDe } from '@/lib/sesionfotos/core'
import { pareceCodigo } from '@/lib/sesionfotos/codigo'
import { conEstadoPos, type SolicitudPos } from '@/lib/sesionfotos/pos'
import type { Origen } from '@/lib/sesionfotos/tipos'
import type { SeleccionFotos } from '@/lib/sesionfotos/puente'
import type { Producto, Variante } from '@/lib/etl/tipos'
import type { ItemBanco } from '@/lib/sesionfotos/banco'
import { DESTINO_DEFAULT, MOTIVO_DEFAULT, motivosDe, PRESET_FOTOS } from '@/components/solicitudes/preset'
import { BarraRepo } from '@/components/reposicion/partes'
import { color } from '@/components/ui'
import { AgregarDesdeOC } from '../AgregarDesdeOC'
import { FotoProducto } from '@/components/reposicion/partes'
import { ahora, BotonGrande, Etiqueta, HayMas, IconoInfo, Iniciales, PastillaLado, sonar, TINTA_LADO, Vacio, type FotoDe } from './partes'

const nuevoId = () => `${ahora().toString(36)}${Math.random().toString(36).slice(2, 6)}`
const hoyISO = () => new Date(ahora() - 3 * 3600_000).toISOString().slice(0, 10)

export function NuevaPos({
  linea,
  usuario,
  variantes,
  productos,
  huerfanas,
  mapaBc,
  prioridad,
  desdePuente,
  fotoDe,
  onGuardar,
  onCancelar,
  onInfo,
}: {
  linea: string
  usuario: string
  variantes: Variante[]
  productos: Producto[]
  huerfanas: Variante[]
  mapaBc: Record<string, string>
  prioridad: Origen
  desdePuente: SeleccionFotos | null
  fotoDe: FotoDe
  onGuardar: (s: SolicitudPos) => Promise<boolean>
  onCancelar: () => void
  onInfo: () => void
}) {
  const [draft, setDraft] = useState<Draft>(() => {
    const d = draftVacio(motivosDe(PRESET_FOTOS)[0] || MOTIVO_DEFAULT, DESTINO_DEFAULT, desdePuente?.disparador ?? null)
    return desdePuente?.pids.length ? tildarVariantes(expandirProductos(d, desdePuente.pids, variantes, productos), desdePuente.vids) : d
  })
  const [ausentes] = useState(() => (desdePuente?.vids.length ? vidsAusentes(tildarVariantes(expandirProductos(draftVacio(), desdePuente.pids, variantes, productos), desdePuente.vids), desdePuente.vids).length : 0))
  const [q, setQ] = useState('')
  const [modoEsc, setModoEsc] = useState(false)
  const [msg, setMsg] = useState<{ t: string; c: string } | null>(null)
  const [sinCodigo, setSinCodigo] = useState(false)
  const [scDesc, setScDesc] = useState('')
  const [scCant, setScCant] = useState('1')
  const [motivo, setMotivo] = useState('')
  const [guardando, setGuardando] = useState(false)

  const { lista: res, mas } = useMemo(() => (modoEsc || /^\d{6,}$/.test(q.trim()) ? { lista: [], mas: 0 } : buscarConResto(variantes, q, new Set(draft.prods.map((p) => p.pid)))), [q, modoEsc, variantes, draft.prods])
  const porVid = useMemo(() => new Map(variantes.map((v) => [v.id, v])), [variantes])

  const leer = (code: string) => {
    if (!code) return
    const { draft: d, resultado: r } = escanearDraft(draft, code, mapaBc, variantes, prioridad, productos)
    setDraft(d)
    setQ('')
    if (r.tipo === 'variante') {
      sonar('ok')
      setMsg({ t: `✓ Agregado: ${r.nombre} · ${r.size} (x${r.qty}) → ${r.origen === 'deposito' ? 'Depósito' : 'Local'}`, c: color.successInk })
    } else {
      sonar('mira')
      setMsg({ t: `Nuevo (sin cargar): ${r.barcode}. Se vincula solo cuando se cargue el producto.`, c: color.warningInk })
    }
  }

  // Las cuentas del resumen: el lado de cada uno es el que va a guardar `procesarDraft` (el stock, `origenDe`).
  let dep = 0
  let loc = 0
  let esc = 0
  for (const p of draft.prods)
    for (const v of p.variantes.filter((x) => x.sel)) {
      const n = Math.max(1, Number(v.qty) || 1)
      if (origenDe(v, n, prioridad, v.origenManual) === 'deposito') dep += n
      else loc += n
      esc += Math.min(Number(v.escaneado) || 0, n)
    }
  for (const pn of draft.pendientes || []) {
    if (pn.origenManual === 'local') loc += pn.qty
    else dep += pn.qty
    esc += pn.qty
  }
  for (const m of draft.manuales || []) dep += m.qty
  const tot = dep + loc
  const falta = !motivo.trim() ? 'Falta el motivo.' : !tot ? 'Falta agregar productos.' : ''

  const guardar = async () => {
    if (falta || guardando) return
    const sol = procesarDraft({ ...draft, desc: motivo.trim() }, prioridad, { id: nuevoId(), fecha: hoyISO(), creado: ahora(), creadoPor: usuario })
    if (!sol) return
    setGuardando(true)
    try {
      await onGuardar(conEstadoPos(sol as SolicitudPos))
    } finally {
      setGuardando(false)
    }
  }

  const agregarDeOC = (items: ItemBanco[]): number => {
    let d = draft
    let n = 0
    for (const it of items) {
      if (!it.pid) continue
      const antes = d.prods.find((p) => p.pid === it.pid)?.variantes.find((v) => v.vid === it.vid)?.sel
      d = traerVariante(d, String(it.pid), it.vid, variantes, productos)
      const ahora = d.prods.find((p) => p.pid === it.pid)?.variantes.find((v) => v.vid === it.vid)?.sel
      if (ahora && !antes) n++
    }
    setDraft(d)
    return n
  }

  return (
    <>
      <BarraRepo
        izquierda={
          <>
            <button type="button" className="repo-tbtn" onClick={onCancelar}>
              ← Volver
            </button>
            <div style={{ display: 'grid', lineHeight: 1.25 }}>
              <b style={{ fontSize: 15, color: color.sideActiveInk }}>Nueva solicitud</b>
              <span style={{ fontSize: 12, color: color.sideInk2 }}>{linea === 'stunned' ? 'Stunned' : linea === 'bdi' ? 'BDI' : 'Zattia'}</span>
            </div>
          </>
        }
        derecha={
          <button type="button" className="repo-tbtn icono" onClick={onInfo} aria-label="Cómo se usa" title="Cómo se usa">
            <IconoInfo />
          </button>
        }
      />
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, maxWidth: 1400, width: '100%', boxSizing: 'border-box', margin: '0 auto', padding: '16px 0', alignItems: 'flex-start' }}>
        <section style={{ flex: '999 1 560px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
          {ausentes > 0 && (
            <div className="sfp-card" style={{ padding: '12px 16px', fontSize: 13.5, color: color.warningInk, background: color.warningBg, borderColor: color.warningBorder }}>
              {ausentes} {ausentes === 1 ? 'variante no entró' : 'variantes no entraron'} al borrador: sin stock.
            </div>
          )}
          <div className="sfp-card" style={{ padding: 16, display: 'grid', gap: 10 }}>
            <label style={{ display: 'block', position: 'relative' }}>
              <span style={{ position: 'absolute', left: -9999 }}>{modoEsc ? 'Escanear productos' : 'Buscar productos'}</span>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true" style={{ position: 'absolute', left: 14, top: 16, color: color.mut2 }}>
                <circle cx="11" cy="11" r="7" />
                <path d="M20 20l-4-4" />
              </svg>
              <input
                type="text"
                autoComplete="off"
                spellCheck={false}
                data-1p-ignore=""
                autoFocus
                placeholder={modoEsc ? 'Escaneá los productos que ya tenés…' : 'Buscar por nombre o SKU…'}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return
                  const v = q.trim()
                  if (v && (modoEsc || pareceCodigo(v) || /^\d{6,}$/.test(v))) leer(v)
                }}
                style={{ width: '100%', height: 52, boxSizing: 'border-box', padding: '0 14px 0 44px', font: 'inherit', fontSize: 17, border: `2px solid ${color.brandSolid}`, borderRadius: 12, outline: 'none' }}
              />
            </label>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
              <button type="button" className="sfp-bg" style={{ padding: 0 }} onClick={() => { setModoEsc(!modoEsc); setQ(''); setMsg(null) }}>
                {modoEsc ? 'Volver a buscar' : '¿Ya tenés los productos? Escanealos'}
              </button>
              {!sinCodigo && (
                <button type="button" className="sfp-bg" style={{ padding: 0 }} onClick={() => setSinCodigo(true)}>
                  ¿No lo encontrás? Cargalo sin código
                </button>
              )}
              <AgregarDesdeOC comoLink linea={linea} variantes={variantes} huerfanas={huerfanas} onAgregar={agregarDeOC} />
            </div>
            {msg && <div style={{ fontSize: 13.5, fontWeight: 600, color: msg.c }}>{msg.t}</div>}
            {res.map((r) => (
              <div key={r.pid} style={{ display: 'flex', gap: 12, alignItems: 'center', padding: '10px 0', borderTop: `1px solid ${color.bg2}` }}>
                <FotoProducto src={fotoDe({ sku: r.vars[0]?.sku, nombre: r.name })} nombre={r.name} size={44} />
                <b style={{ fontSize: 14, flex: '1 1 0', minWidth: 120 }}>
                  {r.name} {r.yaEsta && <Etiqueta tono="ok">✓ ya está</Etiqueta>}
                </b>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end', alignItems: 'center', flex: '0 1 auto', maxWidth: '62%' }}>
                  {r.vars.map((v) => {
                  const vv = porVid.get(v.vid)
                  return (
                    <button key={v.vid} type="button" className="sfp-tal" onClick={() => setDraft((d) => traerVariante(d, r.pid, v.vid, variantes, productos))} title={`Depósito ${vv?.deposito || 0} · Local ${vv?.local || 0}`}>
                      {v.size} ({v.stock})
                    </button>
                  )
                })}
                  <button type="button" className="sfp-bg" onClick={() => setDraft((d) => traerProducto(d, r.pid, variantes, productos))}>
                    Cargar producto
                  </button>
                </div>
              </div>
            ))}
            {mas > 0 && <HayMas n={mas} />}
            {!modoEsc && q.trim().length >= 2 && !/^\d{6,}$/.test(q.trim()) && !res.length && <div className="sfp-k">Ningún producto con stock coincide con «{q.trim()}».</div>}
            {sinCodigo && (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', padding: 10, background: '#f8fafc', borderRadius: 10 }}>
                <input className="sfp-in" style={{ flex: '1 1 220px' }} placeholder="Descripción (ej. Remera estampa X)" value={scDesc} onChange={(e) => setScDesc(e.target.value)} />
                <input className="sfp-in" type="number" min={1} style={{ width: 80 }} value={scCant} onChange={(e) => setScCant(e.target.value)} aria-label="Cantidad" />
                <button
                  type="button"
                  className="sfp-b"
                  onClick={() => {
                    if (!scDesc.trim()) return setMsg({ t: 'Falta la descripción.', c: color.dangerInk })
                    setDraft((d) => agregarManual(d, nuevoId(), scDesc.trim(), Number(scCant) || 1))
                    setScDesc('')
                    setScCant('1')
                    setMsg(null)
                  }}
                >
                  + Agregar
                </button>
              </div>
            )}
          </div>

          <div className="sfp-card" style={{ overflow: 'hidden' }}>
            <div style={{ padding: '12px 16px', borderBottom: '1px solid #e0e7ff', background: '#f8f9ff', display: 'flex', gap: 8, alignItems: 'center' }}>
              <b style={{ color: '#3730a3' }}>Agregados</b>
              <Etiqueta tono="br">{tot} u.</Etiqueta>
            </div>
            {!tot && !draft.prods.length && <Vacio dibujo="bolsa">Sin productos agregados.</Vacio>}
            {draft.prods.map((p) => (
              <div key={p.pid} className="sfp-fila" style={{ flexWrap: 'nowrap' }}>
                <FotoProducto src={fotoDe({ sku: p.variantes[0]?.sku, nombre: p.name })} nombre={p.name} size={44} />
                <b style={{ fontSize: 14, flex: '1 1 0', minWidth: 120 }}>{p.name}</b>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end', alignItems: 'center', flex: '0 1 auto', maxWidth: '62%' }}>
                  {p.variantes.map((v) => (
                  <span key={v.vid} style={{ display: 'inline-flex', gap: 4, alignItems: 'center', padding: '2px 4px 2px 8px', borderRadius: 8, border: `1px solid ${v.sel ? color.brandSolid : color.line}`, background: v.sel ? color.brandBg : '#fff' }}>
                    <button type="button" onClick={() => setDraft((d) => toggleVar(d, p.pid, v.vid, !v.sel))} title={`Depósito ${v.deposito} · Local ${v.local}${v.sku ? ` · ${v.sku}` : ''}`} style={{ border: 0, background: 'transparent', font: 'inherit', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', color: color.ink2, height: 28 }}>
                      {v.size} <span style={{ fontWeight: 500, color: color.mut }}>({v.deposito + v.local})</span>
                    </button>
                    {v.sel && <input className="sfp-in" type="number" min={1} value={v.qty} onChange={(e) => setDraft((d) => setVarQty(d, p.pid, v.vid, e.target.value))} style={{ width: 46, height: 26, padding: '0 4px' }} aria-label={`Cantidad de ${p.name} ${v.size}`} />}
                    {(Number(v.escaneado) || 0) > 0 && <Etiqueta tono="ok">preparado</Etiqueta>}
                  </span>
                ))}
                </div>
                <button type="button" className="sfp-bg" style={{ color: color.dangerInk }} onClick={() => setDraft((d) => quitarProd(d, p.pid))} aria-label={`Sacar «${p.name}»`} title="Sacar producto">
                  ×
                </button>
              </div>
            ))}
            {(draft.pendientes || []).map((pn) => (
              <div key={pn.barcode} className="sfp-fila" style={{ background: '#fffcf5' }}>
                <Iniciales nombre="?" />
                <span style={{ flex: '1 1 200px', fontSize: 13.5 }}>
                  <b>{pn.barcode}</b> <Etiqueta tono="wa">nuevo, sin cargar</Etiqueta> <span className="sfp-k">se vincula solo cuando se cargue</span>
                </span>
                <b>× {pn.qty}</b>
                <button type="button" className="sfp-bg" style={{ color: color.dangerInk }} onClick={() => setDraft((d) => quitarPendiente(d, pn.barcode))} aria-label={`Sacar «${pn.barcode}»`}>
                  ×
                </button>
              </div>
            ))}
            {(draft.manuales || []).map((m) => (
              <div key={m.mid} className="sfp-fila" style={{ background: '#fffcf5' }}>
                <Iniciales nombre="?" />
                <span style={{ flex: '1 1 200px', fontSize: 13.5 }}>
                  <b>{m.desc}</b> <Etiqueta tono="ne">sin código</Etiqueta>
                </span>
                <b>× {m.qty}</b>
                <button type="button" className="sfp-bg" style={{ color: color.dangerInk }} onClick={() => setDraft((d) => quitarManual(d, m.mid))} aria-label={`Sacar «${m.desc}»`}>
                  ×
                </button>
              </div>
            ))}
          </div>
        </section>

        <aside className="sfp-card" style={{ flex: '1 1 340px', maxWidth: 400, position: 'sticky', top: 72, overflow: 'hidden' }}>
          <div style={{ padding: 16, display: 'grid', gap: 12 }}>
            <label style={{ display: 'grid', gap: 4, fontSize: 13, fontWeight: 600, color: color.ink }}>
              Motivo
              <textarea className="sfp-in" rows={3} placeholder="Sesión de fotos del Drop 3 · video para redes · evento en el local…" value={motivo} onChange={(e) => setMotivo(e.target.value)} style={{ height: 'auto', padding: '8px 10px', resize: 'vertical', borderColor: color.brandSolid }} />
            </label>
          </div>
          <div style={{ borderTop: '1px solid #e0e7ff', background: '#f8f9ff', padding: 16, display: 'grid', gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 13.5 }}>
              <PastillaLado o="deposito" />
              <b style={{ color: TINTA_LADO.deposito }}>{dep} u.</b>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 13.5 }}>
              <PastillaLado o="local" />
              <b style={{ color: TINTA_LADO.local }}>{loc} u.</b>
            </div>
            {esc > 0 && <div className="sfp-k">{esc >= tot ? `Las ${tot} u. se escanearon: salen ya preparadas.` : `${esc} de ${tot} u. se escanearon: ésas salen preparadas.`}</div>}
            <BotonGrande texto={guardando ? 'Guardando…' : 'Guardar'} onClick={() => void guardar()} off={!!falta || guardando} />
            {falta && (
              <div className="sfp-k" style={{ textAlign: 'center' }}>
                {falta}
              </div>
            )}
            <button type="button" className="sfp-b" style={{ justifyContent: 'center' }} onClick={onCancelar}>
              Cancelar
            </button>
          </div>
        </aside>
      </div>
    </>
  )
}
