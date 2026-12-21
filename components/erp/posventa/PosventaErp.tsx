'use client'

/**
 * POSVENTA (Bruno 21-dic-2026; maqueta https://claude.ai/artifact/RhE5QPUjgGuvmYgu7tTMyc): las incidencias abiertas y los envíos que
 * esperamos (de clientes y de proveedores), juntas por pedido, con lo que dice el Correo de cada una. Lo que se carga a mano: «Nueva
 * incidencia». Las palabras son las A de la maqueta: falta verificarlas con Darío (⛔ están en AREBEN-COMUN todavía).
 * ⛔ Mueve stock ni plata: «Recibir» cierra la incidencia.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Button, ButtonLink, EmptyState, Esqueleto, Field, Input, Modal, Notice, Select, Tabs, color } from '@/components/ui'
import { accionPosventa, leerPosventa, type AbrirPosventa, type Incidencia, type MarcaErp } from '@/lib/erp/cliente'
import { CIERRE_TEXTO, PESTANIAS, RESPONSABLE_TEXTO, TIPO_TEXTO, TRANSPORTE_TEXTO, enPestania, estadoDe, porPedido } from '@/lib/erp/posventa.core.js'
import { CIERRES_DE, RESPONSABLES, TIPOS_DE, TRANSPORTES, antiguedad, codigoCorreo, enlaceAndreani, frenoCodigo } from '@/motor/posventa/incidencia.core.mjs'

type Envio = Exclude<Incidencia['envio'], 'revisar'>
/** Las filas de otras pantallas (parte 2): de dónde vienen y el botón que las abre allá. ⛔ Se cierran acá. */
const ORIGEN_TEXTO: Record<string, string> = { reclamo: 'Reclamos', cambio_envio: 'Cambio con envío', falla_envio: 'Falla con envío', a_recibir: 'Pedidos cancelados › A recibir' }
const botonAbrir = (i: Incidencia) => (i.origen === 'falla_envio' ? 'Revisar falla' : i.origen === 'cambio_envio' ? 'Abrir la venta' : i.origen === 'a_recibir' ? 'Abrir en A recibir' : 'Abrir en Reclamos')

/** El dibujo y los colores de cada tipo (maqueta v3). */
const PATH: Record<string, string> = {
  redespacho: 'M3 7h11v9H3z M14 10h4l3 3v3h-7 M7 16a2 2 0 1 0 0 4 2 2 0 0 0 0-4z M17 16a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  retorno: 'M9 14 4 9l5-5 M4 9h11a5 5 0 0 1 0 10h-3',
  cambio: 'm17 3 4 4-4 4 M21 7H8 m7 21-4-4 4-4 M3 17h13',
  devolucion: 'M21 8 12 3 3 8v8l9 5 9-5z m3 8 9 5 9-5 M12 13v8',
  falla: 'M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z M12 9v4 M12 17h.01',
  pedido_proveedor: 'M16.5 9.4 7.5 4.2 M21 16V8l-9-5-9 5v8l9 5z M3.3 7 12 12l8.7-5 M12 22V12',
  pedido_cancelado: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z m15 9-6 6 M9 9l6 6',
  otro: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M12 8v5 M12 16h.01',
}
const TONO: Record<string, [string, string]> = {
  redespacho: ['#f4f3ff', '#5925dc'], retorno: ['#eff8ff', '#175cd3'], cambio: ['#ecfdf3', '#067647'], devolucion: ['#f0f9ff', '#026aa2'],
  falla: ['#fffaeb', '#b54708'], pedido_cancelado: ['#f2f4f7', '#344054'], pedido_proveedor: ['#fdf2fa', '#c11574'], otro: ['#f2f4f7', '#344054'],
}
/** Color y paso de la pista de cada estado. */
const ESTADO: Record<string, [string, string, number]> = {
  camino: ['#eff8ff', '#175cd3', 2], sucursal: ['#fffaeb', '#b54708', 3], vuelve: ['#fdf2fa', '#c11574', 3], entregado: ['#ecfdf3', '#067647', 3],
  demorado: ['#fef3f2', '#d92d20', 1], revisar: ['#fffaeb', '#b54708', 0], falta: ['#fef3f2', '#d92d20', 0], 'sin-datos': ['#f2f4f7', '#475467', 0],
}
const MARCA: Record<string, [string, string]> = { bdi: ['BDI', '#0ea5e9'], zattia: ['Zattia', '#ec4899'], stunned: ['Stunned', '#65a30d'] }
const INICIALES: Record<string, string> = { administracion: 'AD', deposito: 'DE', local: 'LO', bruno: 'BA' }
const ENVIO_OPC: Array<[Envio, string, string]> = [['recibir', 'retorno', 'A recibir de un cliente'], ['despachado', 'redespacho', 'Despachado a un cliente'], ['proveedor', 'pedido_proveedor', 'Pedido a proveedor']]

const fecha = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Argentina/Buenos_Aires' }) : '')
const mono: React.CSSProperties = { fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 12, color: color.mut }

function Icono({ tipo, tam = 44 }: { tipo: string; tam?: number }) {
  const [bg, fg] = TONO[tipo] ?? TONO.otro
  return (
    <div style={{ width: tam, height: tam, borderRadius: 12, display: 'grid', placeItems: 'center', background: bg, color: fg, flex: 'none' }}>
      <svg viewBox="0 0 24 24" width={tam / 2} height={tam / 2} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d={PATH[tipo] ?? PATH.otro} /></svg>
    </div>
  )
}
function Tipo({ tipo }: { tipo: string }) {
  const [bg, fg] = TONO[tipo] ?? TONO.otro
  return <span style={{ display: 'inline-flex', fontSize: 12, fontWeight: 700, borderRadius: 999, padding: '3px 10px', background: bg, color: fg }}>{TIPO_TEXTO[tipo as keyof typeof TIPO_TEXTO] ?? tipo}</span>
}
function Estado({ clave, texto }: { clave: string; texto: string }) {
  const [bg, fg] = ESTADO[clave] ?? ESTADO['sin-datos']
  return <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 13, fontWeight: 600, borderRadius: 999, padding: '5px 12px', background: bg, color: fg, whiteSpace: 'nowrap' }}>
    <span style={{ width: 7, height: 7, borderRadius: '50%', background: 'currentColor' }} />{texto}</span>
}
function Pista({ clave }: { clave: string }) {
  const [, c, n] = ESTADO[clave] ?? ESTADO['sin-datos']
  return (
    <div style={{ display: 'flex', alignItems: 'center', marginTop: 8, maxWidth: 180 }}>
      {[0, 1, 2, 3].map((k) => (
        <span key={k} style={{ display: 'contents' }}>
          {k > 0 && <span style={{ flex: 1, height: 2, background: k <= n ? c : 'var(--mo-line)' }} />}
          <span style={{ width: 9, height: 9, borderRadius: '50%', flex: 'none', background: k <= n ? c : 'var(--mo-line)', boxShadow: k === n ? `0 0 0 4px ${c}33` : undefined }} />
        </span>
      ))}
    </div>
  )
}
const Marca = ({ m }: { m: string }) => (
  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600, fontSize: 12.5 }}>
    <span style={{ width: 8, height: 8, borderRadius: '50%', background: MARCA[m]?.[1] }} />{MARCA[m]?.[0] ?? m}
  </span>
)

export default function PosventaErp({ marca, linea, puedeCargar, onIr }: { marca: MarcaErp; linea: '' | 'zattia' | 'stunned'; puedeCargar: boolean; onIr?: (a: AbrirPosventa) => void }) {
  const [todas, setTodas] = useState<Incidencia[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [leyendo, setLeyendo] = useState(false)
  const [pestania, setPestania] = useState('todas')
  const [q, setQ] = useState('')
  const [abierta, setAbierta] = useState<string | null>(null)
  const [nueva, setNueva] = useState(false)
  const [ahora, setAhora] = useState(() => Date.now())
  const [faltan, setFaltan] = useState<string[]>([])
  const recibir = (r: { incidencias: Incidencia[]; faltan?: string[] }) => { setTodas(r.incidencias); setFaltan(r.faltan ?? []); setAhora(Date.now()); setError(null) }

  const actualizar = async () => {
    setLeyendo(true)
    try { recibir(await leerPosventa(marca, true)) } catch (e) { setError((e as Error).message) } finally { setLeyendo(false) }
  }
  // Primero lo guardado (rápido); después, lo que hace rato no se le pregunta al Correo.
  useEffect(() => {
    let vivo = true
    leerPosventa(marca)
      .then((r) => { if (vivo) recibir(r); return leerPosventa(marca, true) })
      .then((r) => { if (vivo) recibir(r) })
      .catch((e) => { if (vivo) setError((e as Error).message) })
    return () => { vivo = false }
  }, [marca])

  const deLinea = useMemo(() => (todas ?? []).filter((i) => !linea || i.marca === linea), [todas, linea])
  const buscadas = useMemo(() => {
    const t = q.trim().toLowerCase().replace(/^#/, '')
    return t ? deLinea.filter((i) => [i.pedido, i.cliente, i.proveedor, i.codigo, i.producto].join(' ').toLowerCase().includes(t)) : deLinea
  }, [deLinea, q])
  const grupos = porPedido(buscadas.filter((i) => enPestania(i, pestania, ahora))) as Array<{ clave: string; pedido: string | null; cliente: string | null; proveedor: string | null; marca: string; incidencias: Incidencia[] }>
  const tabs = PESTANIAS.map((p) => {
    const n = deLinea.filter((i) => enPestania(i, p.key, ahora)).length
    return { key: p.key, label: p.label, badge: <span style={{ color: p.key === 'demorados' && n ? color.danger : undefined }}>{n}</span> }
  })
  const actual = abierta ? (todas ?? []).find((i) => i.id === abierta) ?? null : null
  const alGuardar = (inc: Incidencia) => setTodas((xs) => (inc.estado === 'abierta' ? [...(xs ?? []).filter((x) => x.id !== inc.id), inc] : (xs ?? []).filter((x) => x.id !== inc.id)))

  if (error && !todas) return <Notice tone="danger">{error}</Notice>
  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar pedido, cliente o código" style={{ flex: '1 1 260px', maxWidth: 360 }} />
        <span style={{ flex: 1 }} />
        <Button variant="outline" size="sm" loading={leyendo} onClick={() => void actualizar()}>Actualizar</Button>
        {puedeCargar && <Button size="sm" onClick={() => setNueva(true)}>Nueva incidencia</Button>}
      </div>
      <Tabs variant="underline" items={tabs} value={pestania} onChange={setPestania} />
      {error && <Notice tone="danger">{error}</Notice>}
      {faltan.length > 0 && <Notice tone="warning">No se pudo leer: {faltan.join(' · ')}.</Notice>}
      {todas === null ? <Esqueleto forma="tarjetas" filas={4} />
        : !grupos.length ? <EmptyState title="Sin incidencias." />
          : grupos.map((g) => (
            <section key={g.clave} style={{ background: 'var(--mo-surface)', border: '1px solid var(--mo-line)', borderRadius: 16, overflow: 'hidden' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 16px', background: 'var(--mo-bg)', borderBottom: '1px solid var(--mo-line)', fontSize: 13, color: color.ink2, flexWrap: 'wrap' }}>
                <Marca m={g.marca} />·
                {g.proveedor ? <b style={{ color: color.ink }}>{g.proveedor}</b> : <><b style={{ color: color.ink }}>{g.pedido ? `Pedido #${g.pedido}` : 'Sin pedido'}</b>{g.cliente && <>· {g.cliente}</>}</>}
                {g.incidencias.length > 1 && <span>· {g.incidencias.length} envíos</span>}
              </div>
              {g.incidencias.map((i) => <Fila key={i.id} i={i} ahora={ahora} onAbrir={() => setAbierta(i.id)} />)}
            </section>
          ))}
      {actual && <Detalle i={actual} grupo={(todas ?? []).filter((x) => x.id !== actual.id && x.marca === actual.marca && ((x.pedido && x.pedido === actual.pedido) || (x.proveedor && x.proveedor === actual.proveedor)))}
        marca={marca} puedeCargar={puedeCargar} ahora={ahora} onIr={onIr} onCerrar={() => setAbierta(null)} onGuardada={alGuardar} onOtra={setAbierta} />}
      {nueva && <NuevaIncidencia marca={marca} linea={linea} onCerrar={() => setNueva(false)} onGuardada={(inc) => { alGuardar(inc); setNueva(false) }} />}
    </div>
  )
}

function Fila({ i, ahora, onAbrir }: { i: Incidencia; ahora: number; onAbrir: () => void }) {
  const e = estadoDe(i, ahora)
  const dias = antiguedad(i, ahora)
  const ultimo = i.correo?.historia?.[0]
  return (
    <div role="button" tabIndex={0} onClick={onAbrir} onKeyDown={(ev) => { if (ev.key === 'Enter') onAbrir() }}
      style={{ display: 'grid', gridTemplateColumns: '44px minmax(0,1.5fr) minmax(0,1.3fr) minmax(0,1fr) auto', gap: 14, alignItems: 'center', padding: '14px 16px', borderTop: '1px solid var(--mo-line)', cursor: 'pointer' }}>
      <Icono tipo={i.tipo} />
      <div style={{ minWidth: 0 }}><Tipo tipo={i.tipo} /><div style={{ fontSize: 13, color: color.ink2, marginTop: 4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{i.producto || i.motivo || ''}</div>
        {i.origen && <div style={{ fontSize: 12, color: color.mut, marginTop: 2 }}>{ORIGEN_TEXTO[i.origen]} · {i.ref} · {i.etapa}</div>}</div>
      <div style={{ minWidth: 0 }}>
        {i.transporte ? <><div style={{ fontSize: 12.5, fontWeight: 600, color: color.ink2 }}>{TRANSPORTE_TEXTO[i.transporte]}</div>
          <div style={mono}>{i.codigo || '—'}</div></> : <div style={{ fontSize: 13, color: color.mut }}>—</div>}
        {e.texto && <Pista clave={e.clave} />}
      </div>
      <div>
        {i.andreani ? <ButtonLink href={i.andreani} target="_blank" rel="noopener" size="sm" variant="outline">Andreani ↗</ButtonLink> : e.texto ? <Estado clave={e.clave} texto={e.texto} /> : <span style={{ color: color.mut }}>—</span>}
        {ultimo && <div style={{ fontSize: 12, color: color.mut, marginTop: 4 }}>{ultimo.planta} · {fecha(ultimo.fecha)}</div>}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <div style={{ textAlign: 'right', fontSize: 12, color: color.mut }}><b style={{ display: 'block', fontSize: 18, lineHeight: 1.1, color: e.clave === 'demorado' ? color.danger : color.ink }}>{dias}</b>días</div>
        <span title={i.responsable ? RESPONSABLE_TEXTO[i.responsable as keyof typeof RESPONSABLE_TEXTO] : undefined} style={{ width: 32, height: 32, borderRadius: '50%', display: 'grid', placeItems: 'center', fontSize: 12, fontWeight: 700, background: 'var(--mo-bg2)', color: color.ink2 }}>{(i.responsable && INICIALES[i.responsable]) || '—'}</span>
      </div>
    </div>
  )
}

function Detalle({ i, grupo, marca, puedeCargar: puedeCargarla, ahora, onIr, onCerrar, onGuardada, onOtra }: {
  i: Incidencia; grupo: Incidencia[]; marca: MarcaErp; puedeCargar: boolean; ahora: number; onIr?: (a: AbrirPosventa) => void; onCerrar: () => void; onGuardada: (i: Incidencia) => void; onOtra: (id: string) => void
}) {
  // Una fila de otra pantalla ⛔ se toca acá: se abre allá.
  const puedeCargar = puedeCargarla && !i.origen
  const [cierre, setCierre] = useState<string | null>(null)
  const [nota, setNota] = useState('')
  const [codigo, setCodigo] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  const ref = useRef(`posventa-${crypto.randomUUID()}`)
  const e = estadoDe(i, ahora)
  const pideNota = cierre === 'no_volvio' || cierre === 'cerrada'
  const guardar = async (accion: 'posventa-cerrar' | 'posventa-codigo', body: Record<string, unknown>) => {
    setGuardando(true); setError(null)
    try {
      const r = await accionPosventa(accion, marca, { id: i.id, ref: ref.current, ...body })
      ref.current = `posventa-${crypto.randomUUID()}`
      onGuardada(r.incidencia)
      if (accion === 'posventa-cerrar') onCerrar(); else setCodigo(null)
    } catch (x) { setError((x as Error).message) } finally { setGuardando(false) }
  }
  const cierres = (i.origen ? [] : CIERRES_DE[i.envio as Envio]) as string[]
  const pie = i.origen ? <><Button variant="outline" onClick={onCerrar}>Cerrar</Button>{onIr && i.abrir && <Button onClick={() => { onCerrar(); onIr(i.abrir!) }}>{botonAbrir(i)}</Button>}</>
    : !puedeCargar ? <Button variant="outline" onClick={onCerrar}>Cerrar</Button> : cierre ? (
    <><Button variant="outline" onClick={() => setCierre(null)}>Cancelar</Button>
      <Button tone={cierre === 'no_volvio' ? 'danger' : 'brand'} loading={guardando} disabled={pideNota && !nota.trim()} onClick={() => void guardar('posventa-cerrar', { cierre, nota: nota.trim() || null })}>{CIERRE_TEXTO[cierre as keyof typeof CIERRE_TEXTO]}</Button></>
  ) : (
    <>{cierres.filter((c) => c !== 'cerrada').map((c) => <Button key={c} variant={c === 'no_volvio' ? 'outline' : 'solid'} tone={c === 'no_volvio' ? 'danger' : 'brand'} onClick={() => setCierre(c)}>{CIERRE_TEXTO[c as keyof typeof CIERRE_TEXTO]}</Button>)}
      <Button variant="outline" onClick={() => setCierre('cerrada')}>Cerrar incidencia</Button></>
  )
  return (
    <Modal abierto onCerrar={onCerrar} ancho="ancho" titulo={<div style={{ display: 'flex', gap: 12, alignItems: 'center' }}><Icono tipo={i.tipo} tam={40} />
      <div><div>{TIPO_TEXTO[i.tipo as keyof typeof TIPO_TEXTO]}</div><div style={{ fontSize: 13, fontWeight: 400, color: color.mut }}>{i.proveedor ?? [i.pedido && `Pedido #${i.pedido}`, i.cliente].filter(Boolean).join(' · ')}</div></div></div>} pie={pie}>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: 24 }}>
        <div style={{ display: 'grid', gap: 14, alignContent: 'start' }}>
          <dl style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '8px 16px', margin: 0, fontSize: 13 }}>
            <dt style={{ color: color.mut }}>Marca</dt><dd style={{ margin: 0 }}><Marca m={i.marca} /></dd>
            {i.origen && <><dt style={{ color: color.mut }}>Viene de</dt><dd style={{ margin: 0 }}>{ORIGEN_TEXTO[i.origen]} · {i.ref} · {i.etapa}</dd></>}
            {i.producto && <><dt style={{ color: color.mut }}>Producto</dt><dd style={{ margin: 0 }}>{i.producto}</dd></>}
            {i.motivo && <><dt style={{ color: color.mut }}>Motivo</dt><dd style={{ margin: 0 }}>{i.motivo}</dd></>}
            {i.responsable && <><dt style={{ color: color.mut }}>Responsable</dt><dd style={{ margin: 0 }}>{RESPONSABLE_TEXTO[i.responsable as keyof typeof RESPONSABLE_TEXTO]}</dd></>}
            {i.nota && <><dt style={{ color: color.mut }}>Nota</dt><dd style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{i.nota}</dd></>}
            <dt style={{ color: color.mut }}>Cargada</dt><dd style={{ margin: 0 }}>{fecha(i.creado_en)}{i.usuario && <> · {i.usuario}</>}</dd>
          </dl>
          {grupo.length > 0 && (
            <div>
              <h3 style={{ fontSize: 13, margin: '0 0 8px' }}>Envíos del pedido</h3>
              {grupo.map((o) => { const oe = estadoDe(o, ahora); return (
                <button key={o.id} type="button" onClick={() => onOtra(o.id)} style={{ height: 'auto', display: 'flex', gap: 10, alignItems: 'center', width: '100%', padding: 8, border: '1px solid var(--mo-line)', borderRadius: 10, background: 'transparent', cursor: 'pointer', textAlign: 'left' }}>
                  <Icono tipo={o.tipo} tam={32} /><Tipo tipo={o.tipo} /><span style={{ flex: 1 }} />{oe.texto && <Estado clave={oe.clave} texto={oe.texto} />}
                </button>) })}
            </div>
          )}
          {cierre && (
            <Field label={pideNota ? 'Motivo' : 'Nota'} required={pideNota}>
              <textarea value={nota} onChange={(x) => setNota(x.target.value)} rows={3} style={{ width: '100%', height: 'auto' }} className="mo-input" />
            </Field>
          )}
        </div>
        <div style={{ display: 'grid', gap: 12, alignContent: 'start' }}>
          {i.transporte && <h3 style={{ fontSize: 14, margin: 0 }}>{TRANSPORTE_TEXTO[i.transporte]}{i.codigo && <> · <span style={mono}>{i.codigo}</span></>}</h3>}
          {e.texto && !i.andreani && <div><Estado clave={e.clave} texto={e.texto} /></div>}
          {i.andreani && <div><ButtonLink href={i.andreani} target="_blank" rel="noopener" size="sm" variant="outline">Andreani ↗</ButtonLink></div>}
          {e.clave === 'demorado' && <Notice tone="danger">{antiguedadSinPaso(i, ahora)} días sin movimiento.</Notice>}
          {i.correo?.historia?.length ? (
            <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 10, borderLeft: '2px solid var(--mo-line)', paddingLeft: 14 }}>
              {i.correo.historia.map((h, k) => (
                <li key={k} style={{ fontSize: 13, fontWeight: k ? 400 : 600 }}>
                  {[h.historia, h.estado].filter(Boolean).join(' · ')}
                  <div style={{ fontSize: 12, color: color.mut, fontWeight: 400 }}>{h.planta} · {fecha(h.fecha)}</div>
                </li>))}
            </ol>
          ) : i.transporte === 'correo' && i.codigo && i.correo_leido_en === null ? null : i.transporte === 'correo' && i.codigo ? <div style={{ fontSize: 13, color: color.mut }}>El Correo no encuentra ese código.</div> : null}
          {e.clave === 'falta' && <Notice tone="danger">Falta el código de seguimiento.</Notice>}
          {puedeCargar && (i.transporte === 'correo' || i.transporte === 'andreani') && !cierre && (codigo === null
            ? <div><Button size="sm" variant={i.codigo ? 'outline' : 'solid'} onClick={() => setCodigo(i.codigo ?? '')}>{i.codigo ? 'Cambiar código' : 'Cargar código'}</Button></div>
            : <CampoCodigo transporte={i.transporte} valor={codigo} onCambio={setCodigo} pie={<>
              <Button size="sm" variant="outline" onClick={() => setCodigo(null)}>Cancelar</Button>
              <Button size="sm" loading={guardando} disabled={!!frenoCodigo(i.transporte, codigo, false)} onClick={() => void guardar('posventa-codigo', { codigo })}>Guardar</Button></>} />)}
          {error && <Notice tone="danger">{error}</Notice>}
        </div>
      </div>
    </Modal>
  )
}
const antiguedadSinPaso = (i: Incidencia, ahora: number) => (i.ultimo_movimiento_en ? Math.floor((ahora - new Date(i.ultimo_movimiento_en).getTime()) / 864e5) : 0)

/** El código de seguimiento con lo que se sabe de él al tipearlo: con Correo dice si la forma sirve; con Andreani, el enlace. */
function CampoCodigo({ transporte, valor, onCambio, pie }: { transporte: string; valor: string; onCambio: (v: string) => void; pie?: React.ReactNode }) {
  const freno = valor.trim() ? frenoCodigo(transporte, valor, true) : null
  const k = transporte === 'correo' ? codigoCorreo(valor) : null
  const enlace = transporte === 'andreani' && !freno ? enlaceAndreani(valor.replace(/\s+/g, '')) : null
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      <Field label="Código de seguimiento" error={freno ?? undefined}>
        <Input value={valor} onChange={(e) => onCambio(e.target.value)} invalid={!!freno} placeholder={transporte === 'andreani' ? '360002411329' : 'HC-585030905-AR'} autoFocus style={{ fontFamily: 'ui-monospace, Menlo, monospace' }} />
      </Field>
      {k && <div style={{ fontSize: 12.5, color: color.success }}>✓ {k.clase === 'hc' ? k.pieza : 'Código de Tienda Nube'}</div>}
      {enlace && <div><ButtonLink href={enlace} target="_blank" rel="noopener" size="sm" variant="outline">Andreani ↗</ButtonLink></div>}
      {pie && <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>{pie}</div>}
    </div>
  )
}

function NuevaIncidencia({ marca, linea, onCerrar, onGuardada }: { marca: MarcaErp; linea: '' | 'zattia' | 'stunned'; onCerrar: () => void; onGuardada: (i: Incidencia) => void }) {
  const [envio, setEnvio] = useState<Envio>('recibir')
  const [tipo, setTipo] = useState<string>('retorno')
  const [transporte, setTransporte] = useState<string>('correo')
  const [codigo, setCodigo] = useState('')
  const [sinCodigo, setSinCodigo] = useState(false)
  const [pedido, setPedido] = useState('')
  const [cliente, setCliente] = useState('')
  const [proveedor, setProveedor] = useState('')
  const [producto, setProducto] = useState('')
  const [motivo, setMotivo] = useState('')
  const [responsable, setResponsable] = useState('administracion')
  const [nota, setNota] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  const ref = useRef(`posventa-${crypto.randomUUID()}`)
  const conCodigo = transporte === 'correo' || transporte === 'andreani'
  const frenoCod = conCodigo ? frenoCodigo(transporte, codigo, sinCodigo) : null
  const falta = frenoCod || (envio === 'proveedor' ? !proveedor.trim() : !pedido.trim() && !cliente.trim())
  const elegirEnvio = (e: Envio) => { setEnvio(e); setTipo((TIPOS_DE[e] as string[])[0]) }
  const guardar = async () => {
    setGuardando(true); setError(null)
    try {
      const r = await accionPosventa('posventa-cargar', marca, {
        linea: linea || null, ref: ref.current, envio, tipo, transporte, codigo: conCodigo ? codigo : null, sin_codigo: transporte === 'correo' && sinCodigo && !codigo.trim(),
        pedido, cliente, proveedor, producto, motivo, nota, responsable,
      })
      if (r.correo === 'no-encontrado') { setAviso('Guardada. El Correo no encuentra ese código todavía.'); onGuardada(r.incidencia); return }
      onGuardada(r.incidencia)
    } catch (x) { setError((x as Error).message) } finally { setGuardando(false) }
  }
  const opcion = (on: boolean): React.CSSProperties => ({ height: 'auto', padding: '10px 12px', borderRadius: 12, border: `1.5px solid ${on ? 'var(--mo-brand)' : 'var(--mo-line)'}`, background: on ? 'var(--mo-brand-bg)' : 'transparent', cursor: 'pointer', fontSize: 13, fontWeight: 600, color: color.ink, display: 'flex', alignItems: 'center', gap: 10, textAlign: 'left' })
  return (
    <Modal abierto onCerrar={onCerrar} ancho="ancho" cerrarConFondo={false} titulo="Nueva incidencia"
      pie={aviso ? <Button onClick={onCerrar}>Listo</Button> : <><Button variant="outline" onClick={onCerrar}>Cancelar</Button><Button loading={guardando} disabled={!!falta} onClick={() => void guardar()}>Guardar</Button></>}>
      {aviso ? <Notice tone="warning">{aviso}</Notice> : (
        <div style={{ display: 'grid', gap: 14 }}>
          <Field label="Envío">
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', gap: 8 }}>
              {ENVIO_OPC.map(([k, t, l]) => <button key={k} type="button" style={opcion(envio === k)} onClick={() => elegirEnvio(k)}><Icono tipo={t} tam={32} />{l}</button>)}
            </div>
          </Field>
          <Field label="Transporte">
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {(TRANSPORTES as string[]).map((t) => <button key={t} type="button" style={opcion(transporte === t)} onClick={() => setTransporte(t)}>{TRANSPORTE_TEXTO[t as keyof typeof TRANSPORTE_TEXTO]}</button>)}
            </div>
          </Field>
          {conCodigo && <>
            <CampoCodigo transporte={transporte} valor={codigo} onCambio={setCodigo} />
            {transporte === 'correo' && !codigo.trim() && (
              <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}><input type="checkbox" checked={sinCodigo} onChange={(e) => setSinCodigo(e.target.checked)} />Sin código todavía</label>
            )}
          </>}
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: 12 }}>
            {envio === 'proveedor'
              ? <Field label="Proveedor" required><Input value={proveedor} onChange={(e) => setProveedor(e.target.value)} /></Field>
              : <><Field label="Pedido"><Input value={pedido} onChange={(e) => setPedido(e.target.value)} placeholder="#7632" /></Field>
                <Field label="Cliente"><Input value={cliente} onChange={(e) => setCliente(e.target.value)} /></Field></>}
            {envio !== 'proveedor' && (
              <Field label="Tipo">
                <Select value={tipo} onChange={(e) => setTipo(e.target.value)}>
                  {(TIPOS_DE[envio] as string[]).map((t) => <option key={t} value={t}>{TIPO_TEXTO[t as keyof typeof TIPO_TEXTO]}</option>)}
                </Select>
              </Field>
            )}
            <Field label="Responsable">
              <Select value={responsable} onChange={(e) => setResponsable(e.target.value)}>
                {(RESPONSABLES as string[]).map((r) => <option key={r} value={r}>{RESPONSABLE_TEXTO[r as keyof typeof RESPONSABLE_TEXTO]}</option>)}
              </Select>
            </Field>
            <Field label="Producto"><Input value={producto} onChange={(e) => setProducto(e.target.value)} /></Field>
            <Field label="Motivo"><Input value={motivo} onChange={(e) => setMotivo(e.target.value)} /></Field>
          </div>
          <Field label="Nota"><textarea value={nota} onChange={(e) => setNota(e.target.value)} rows={2} className="mo-input" style={{ width: '100%', height: 'auto' }} /></Field>
          {error && <Notice tone="danger">{error}</Notice>}
        </div>
      )}
    </Modal>
  )
}
