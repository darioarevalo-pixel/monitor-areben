'use client'

/**
 * POSVENTA (Bruno 21-dic-2026; maqueta https://claude.ai/artifact/RhE5QPUjgGuvmYgu7tTMyc): las incidencias abiertas y los envíos que
 * esperamos (de clientes y de proveedores), juntas por pedido, con lo que dice el Correo de cada una. Lo que se carga a mano: «Nueva
 * incidencia». Las palabras son las A de la maqueta: falta verificarlas con Darío (⛔ están en AREBEN-COMUN todavía).
 * 🏁 Bruno 23-dic (maqueta v6): lo ven también Local y Depósito («asi tambien ven todas y no buscan una por una»), y «Recibir» es escaneando
 * (`RecibirEscaneando`), para lo de otras pantallas y para la incidencia que tiene «Productos a recibir». Bruno 30-dic: cargan y corrigen también Local y Depósito
 * (`posventa-cargar`); cerrar a mano, Administración.
 */
import { precargarFichaDeVenta } from '@/lib/erp/ficha-precarga'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Button, ButtonLink, EmptyState, Esqueleto, Field, Input, Modal, Notice, Select, color } from '@/components/ui'
import { FichaEnPanel, ARecibirEnPanel, ReclamoPanel, precargarVenta, puedeAbrirReclamo } from './ResolverPosventa'
import { useSesion } from '@/components/SesionProvider'
import { usePuedeErp } from '@/lib/erp/usePuedeErp'
import type { AccionVuelta } from '@/components/erp/stock/ARecibir'
import { RecibirEscaneando } from './RecibirEscaneando'
import { ProductosARecibir } from './ProductosARecibir'
import { accionPosventa, leerCodigoCorreo, leerPosventa, leerPosventaCerradas, type OrigenRecibir, type AbrirPosventa, type Incidencia, type LecturaCorreo, type MarcaErp } from '@/lib/erp/cliente'
import { CIERRE_TEXTO, PESTANIAS, RESPONSABLE_TEXTO, TIPO_TEXTO, TRANSPORTE_TEXTO, enPestania, estadoDe, filaDeIncidenciaCerrada, porPedido } from '@/lib/erp/posventa.core.js'
import { plata } from '@/lib/erp/ventas-lista.core.js'
import { PENDIENTE_DEVOLUCION } from '@/motor/venta/falla-envio.core.mjs'
import { CIERRES_DE, RESPONSABLES, TIPOS_DE, TRANSPORTES, antiguedad, codigoCorreo, enlaceAndreani, frenoCodigo } from '@/motor/posventa/incidencia.core.mjs'

type Envio = Exclude<Incidencia['envio'], 'revisar'>
/** Las filas de otras pantallas (parte 2): de dónde vienen y el botón que las abre allá. ⛔ Se cierran acá. */
const ORIGEN_TEXTO: Record<string, string> = { reclamo: 'Reclamos', cambio_envio: 'Cambio con envío', falla_envio: 'Falla con envío', a_recibir: 'Pedidos cancelados › A recibir', reclamo_tercero: 'Redespacho', devolucion: 'Devolución', no_encontrado: 'Preparación', cambio_producto: 'Cambiar producto' }
/** «Viene de»: pantalla · referencia · etapa; la etapa se omite si la pantalla o el estado ya la dicen (A recibir decía «A recibir» dos veces). */
const vieneDe = (i: Incidencia) => [ORIGEN_TEXTO[i.origen!], i.ref, i.etapa && !ORIGEN_TEXTO[i.origen!]?.endsWith(i.etapa) && i.etapa !== PENDIENTE_DEVOLUCION && estadoDe(i).clave !== 'en-curso' ? i.etapa : null].filter(Boolean).join(' · ')
const botonAbrir = (i: Incidencia) => (i.estado === 'cerrada' && i.abrir?.a === 'venta' ? 'Abrir la venta' : i.origen === 'falla_envio' && i.etapa === PENDIENTE_DEVOLUCION ? 'Completar devolución' : i.origen === 'falla_envio' ? i.boton ?? 'Revisar falla' : i.origen === 'cambio_envio' || i.origen === 'reclamo_tercero' || i.origen === 'devolucion' || i.origen === 'no_encontrado' || i.origen === 'cambio_producto' ? 'Abrir la venta' : i.origen === 'a_recibir' ? 'Abrir en A recibir' : 'Abrir en Reclamos')

/** El dibujo y los colores de cada tipo (maqueta v3). */
const PATH: Record<string, string> = {
  redespacho: 'M3 7h11v9H3z M14 10h4l3 3v3h-7 M7 16a2 2 0 1 0 0 4 2 2 0 0 0 0-4z M17 16a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  retorno: 'M9 14 4 9l5-5 M4 9h11a5 5 0 0 1 0 10h-3',
  cambio: 'M17 3l4 4-4 4 M21 7H8 M7 21l-4-4 4-4 M3 17h13',
  devolucion: 'M21 8 12 3 3 8v8l9 5 9-5z M3 8l9 5 9-5 M12 13v8',
  falla: 'M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z M12 9v4 M12 17h.01',
  pedido_proveedor: 'M16.5 9.4 7.5 4.2 M21 16V8l-9-5-9 5v8l9 5z M3.3 7 12 12l8.7-5 M12 22V12',
  pedido_cancelado: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M15 9l-6 6 M9 9l6 6',
  no_encontrado: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z M20 20l-4-4 M8.5 8.5l5 5 M13.5 8.5l-5 5',
  otro: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M12 8v5 M12 16h.01',
}
const TONO: Record<string, [string, string]> = {
  redespacho: ['#f4f3ff', '#5925dc'], retorno: ['#eff8ff', '#175cd3'], cambio: ['#ecfdf3', '#067647'], devolucion: ['#f0f9ff', '#026aa2'],
  falla: ['#fffaeb', '#b54708'], pedido_cancelado: ['#f2f4f7', '#344054'], pedido_proveedor: ['#fdf2fa', '#c11574'], no_encontrado: ['#fef3f2', '#d92d20'], otro: ['#f2f4f7', '#344054'],
}
/** Color y paso de la pista de cada estado. */
const ESTADO: Record<string, [string, string, number]> = {
  camino: ['#eff8ff', '#175cd3', 2], 'en-curso': ['#eff8ff', '#175cd3', 0], sucursal: ['#fffaeb', '#b54708', 3], vuelve: ['#fdf2fa', '#c11574', 3], entregado: ['#ecfdf3', '#067647', 3],
  demorado: ['#fef3f2', '#d92d20', 1], revisar: ['#fffaeb', '#b54708', 0], devolver: ['#fef3f2', '#d92d20', 0], cerrada: ['#ecfdf3', '#067647', 3], falta: ['#fef3f2', '#d92d20', 0], 'sin-datos': ['#f2f4f7', '#475467', 1],
}
const MARCA: Record<string, [string, string]> = { bdi: ['BDI', '#0ea5e9'], zattia: ['Zattia', '#ec4899'], stunned: ['Stunned', '#65a30d'] }
const INICIALES: Record<string, string> = { administracion: 'AD', deposito: 'DE', local: 'LO', bruno: 'BA' }
const ENVIO_OPC: Array<[Envio, string, string]> = [['recibir', 'retorno', 'A recibir de un cliente'], ['despachado', 'redespacho', 'Despachado a un cliente'], ['proveedor', 'pedido_proveedor', 'Pedido a proveedor']]

const mono: React.CSSProperties = { fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 12, color: color.mut }
const AR = 'America/Argentina/Buenos_Aires'
const dia = (t: number) => new Date(t).toLocaleDateString('es-AR', { timeZone: AR })
/** Como la maqueta: «hoy 16:40» si es de hoy; si no, «19/12». */
const corta = (iso: string | null | undefined, ahora: number) => {
  if (!iso) return ''
  const t = new Date(iso).getTime()
  if (dia(t) === dia(ahora)) return `hoy ${new Date(t).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: AR })}`
  return new Date(t).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', timeZone: AR })
}
/** «19/12 09:10», para la línea de tiempo del Correo. */
const larga = (iso: string) => new Date(iso).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: AR }).replace(',', '')
/** La fecha de abajo del estado (maqueta v3, columna `f`). */
function cuandoDe(i: Incidencia, clave: string, ahora: number) {
  const ult = i.correo?.historia?.[0]?.fecha
  if (clave === 'cerrada') return corta(i.cerrado_en ?? i.creado_en, ahora)
  if (i.envio === 'revisar') return `desde ${corta(i.desde ?? i.creado_en, ahora)}`
  if (clave === 'demorado' && i.ultimo_movimiento_en) return `último ${corta(i.ultimo_movimiento_en, ahora)}`
  if (ult) return corta(ult, ahora)
  if (clave === 'falta') return `cargada ${corta(i.creado_en, ahora)}`.replace(/ hoy \d\d:\d\d$/, ' hoy')
  return `cargado ${corta(i.creado_en, ahora)}`.replace(/ hoy \d\d:\d\d$/, ' hoy')
}
/** El botón de Andreani de la maqueta: píldora naranja. */
const ANDREANI: React.CSSProperties = { height: 34, fontSize: 13, borderRadius: 999, padding: '0 14px', color: '#c2410c', borderColor: '#fed7aa', background: '#fff7ed', fontWeight: 600 }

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

export default function PosventaErp({ marca, linea, puedeCargar, puedeCerrar, onIr, irACaja }: { marca: MarcaErp; linea: '' | 'zattia' | 'stunned'; puedeCargar: boolean; puedeCerrar: boolean; onIr?: (a: AbrirPosventa) => void; irACaja?: React.ComponentProps<typeof FichaEnPanel>['irACaja'] }) {
  // Bruno 21-dic: «ver y resolver ahi … lo mismo, pero centralizado» ⇒ la pantalla de origen se abre ACÁ (`ResolverPosventa`).
  // A recibir: Recibir / No volvió los hace quien desarma (Local y Depósito), igual que en Stock: sin permiso, apagados («Sin permiso»).
  const desarma = usePuedeErp(marca)('desarmar')
  const cambioEnFicha = useRef(false)
  const [resolver, setResolver] = useState<{ i: Incidencia; que: 'venta' | 'reclamo' | AccionVuelta } | null>(null)
  const [recibiendo, setRecibiendo] = useState<{ origen: OrigenRecibir; id: string } | null>(null)
  const [vuelta, setVuelta] = useState(0)
  const [hecho, setHecho] = useState<string | null>(null)
  const [todas, setTodas] = useState<Incidencia[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pestania, setPestania] = useState('todas')
  const [q, setQ] = useState('')
  const [abierta, setAbierta] = useState<string | null>(null)
  const [nueva, setNueva] = useState(false)
  const [ahora, setAhora] = useState(() => Date.now())
  const [faltan, setFaltan] = useState<string[]>([])
  // «Cerradas» (Bruno 21-dic): su propia lista, leída aparte para no demorar lo abierto.
  const [cerradas, setCerradas] = useState<Incidencia[] | null>(null)
  const [faltanCerradas, setFaltanCerradas] = useState<string[]>([])
  useEffect(() => {
    let vivo = true
    leerPosventaCerradas(marca).then((r) => { if (vivo) { setCerradas(r.cerradas); setFaltanCerradas(r.faltan ?? []) } }).catch(() => { if (vivo) setFaltanCerradas(['Cerradas']) })
    return () => { vivo = false }
  }, [marca, vuelta])
  const recibir = (r: { incidencias: Incidencia[]; faltan?: string[] }) => { setTodas(r.incidencias); setFaltan(r.faltan ?? []); setAhora(Date.now()); setError(null) }

  // Primero lo guardado (rápido); después, lo que hace rato no se le pregunta al Correo.
  useEffect(() => {
    let vivo = true
    leerPosventa(marca)
      .then((r) => { if (vivo) recibir(r); return leerPosventa(marca, true) })
      .then((r) => { if (vivo) recibir(r) })
      .catch((e) => { if (vivo) setError((e as Error).message) })
    return () => { vivo = false }
  }, [marca, vuelta])

  const enCerradas = pestania === 'cerradas'
  const lista = enCerradas ? cerradas : todas
  const deLinea = useMemo(() => (lista ?? []).filter((i) => !linea || i.marca === linea), [lista, linea])
  const cerradasDeLinea = useMemo(() => (cerradas ?? []).filter((i) => !linea || i.marca === linea), [cerradas, linea])
  const abiertasDeLinea = useMemo(() => (todas ?? []).filter((i) => !linea || i.marca === linea), [todas, linea])
  const buscadas = useMemo(() => {
    const t = q.trim().toLowerCase().replace(/^#/, '')
    return t ? deLinea.filter((i) => [i.pedido, i.cliente, i.proveedor, i.codigo, i.producto].join(' ').toLowerCase().includes(t)) : deLinea
  }, [deLinea, q])
  const grupos = porPedido(buscadas.filter((i) => enPestania(i, pestania, ahora))) as Array<{ clave: string; pedido: string | null; cliente: string | null; proveedor: string | null; marca: string; incidencias: Incidencia[] }>
  const tabs = PESTANIAS.map((p) => ({ ...p, n: (p.key === 'cerradas' ? cerradasDeLinea : abiertasDeLinea).filter((i) => enPestania(i, p.key, ahora)).length }))
  const actual = abierta ? (lista ?? []).find((i) => i.id === abierta) ?? null : null
  // Al abrir el detalle de un caso con venta, su ficha se empieza a leer ya (⛔ espera al botón).
  const ventaDelActual = actual?.abrir?.a === 'venta' ? actual.abrir.id : null
  useEffect(() => { if (ventaDelActual) { precargarVenta(marca, ventaDelActual).catch(() => {}); precargarFichaDeVenta(marca, ventaDelActual) } }, [marca, ventaDelActual])
  const alGuardar = (inc: Incidencia) => {
    setTodas((xs) => (inc.estado === 'abierta' ? [...(xs ?? []).filter((x) => x.id !== inc.id), inc] : (xs ?? []).filter((x) => x.id !== inc.id)))
    if (inc.estado === 'cerrada') setCerradas((xs) => [filaDeIncidenciaCerrada({ ...inc, cerrado_en: new Date().toISOString() }) as Incidencia, ...(xs ?? []).filter((x) => x.id !== inc.id)])
  }

  if (error && !todas) return <Notice tone="danger">{error}</Notice>
  return (
    <div style={{ display: 'grid', gap: 14 }}>
      {/* Maqueta v3: el buscador con lupa y el botón principal, a la derecha; las pestañas grandes con el número en cajita. */}
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
        <label style={{ position: 'relative', flex: '0 1 300px' }}>
          <svg viewBox="0 0 24 24" width={16} height={16} fill="none" stroke="currentColor" strokeWidth={2} style={{ position: 'absolute', left: 12, top: 13, color: color.mut }}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Pedido, cliente o seguimiento" aria-label="Buscar" style={{ height: 42, borderRadius: 12, paddingLeft: 38, fontSize: 15, width: '100%' }} />
        </label>
        {puedeCargar && <Button variant="solid" tone="brand" onClick={() => setNueva(true)} style={{ height: 42, borderRadius: 12, fontSize: 15 }}>
          <svg viewBox="0 0 24 24" width={16} height={16} fill="none" stroke="currentColor" strokeWidth={2.2} style={{ marginRight: 6 }}><path d="M12 5v14M5 12h14" /></svg>Nueva incidencia</Button>}
      </div>
      <div role="tablist" style={{ display: 'flex', gap: '4px 24px', flexWrap: 'wrap', borderBottom: '1px solid var(--mo-line)' }}>
        {tabs.map((t) => {
          const on = t.key === pestania
          const rojo = t.key === 'demorados' && t.n > 0
          return (
            <button key={t.key} type="button" role="tab" aria-selected={on} onClick={() => setPestania(t.key)}
              style={{ height: 'auto', border: 0, background: 'none', padding: '6px 0 12px', fontSize: 15, fontWeight: on ? 600 : 500, color: on ? 'var(--mo-brand)' : color.ink2, display: 'flex', alignItems: 'center', gap: 8, borderBottom: `2px solid ${on ? 'var(--mo-brand)' : 'transparent'}`, marginBottom: -1, cursor: 'pointer' }}>
              {t.label}
              <span style={{ fontSize: 11.5, fontWeight: 700, borderRadius: 7, padding: '1px 7px', background: rojo ? 'var(--mo-danger-bg)' : 'var(--mo-surface)', border: `1px solid ${rojo ? 'var(--mo-danger-border)' : 'var(--mo-line)'}`, color: rojo ? color.danger : color.mut }}>{t.n}</span>
            </button>
          )
        })}
      </div>
      {error && <Notice tone="danger">{error}</Notice>}
      {hecho && <Notice tone="success" onClose={() => setHecho(null)}>{hecho}</Notice>}
      {(enCerradas ? faltanCerradas : faltan).length > 0 && <Notice tone="warning">No se pudo leer: {(enCerradas ? faltanCerradas : faltan).join(' · ')}.</Notice>}
      {lista === null ? <Esqueleto forma="tarjetas" filas={4} />
        : !grupos.length ? <EmptyState title={enCerradas ? 'Sin incidencias cerradas.' : 'Sin incidencias.'} />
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
      {actual && <Detalle i={actual} grupo={(lista ?? []).filter((x) => x.id !== actual.id && x.marca === actual.marca && ((x.pedido && x.pedido === actual.pedido) || (x.proveedor && x.proveedor === actual.proveedor)))}
        marca={marca} puedeCargar={puedeCargar} puedeCerrar={puedeCerrar} ahora={ahora} onIr={onIr} onCerrar={() => setAbierta(null)} onGuardada={alGuardar} onOtra={setAbierta}
        desarma={desarma} onRecibir={(r) => { setRecibiendo(r); setAbierta(null) }} onResolver={(que) => { setResolver({ i: actual, que }); setAbierta(null) }} />}
      {recibiendo && <RecibirEscaneando marca={marca} origen={recibiendo.origen} id={recibiendo.id} onCerrar={() => setRecibiendo(null)}
        onHecho={(m) => { setRecibiendo(null); setHecho(m); setVuelta((n) => n + 1) }} />}
      {resolver?.que === 'venta' && resolver.i.abrir?.a === 'venta' && <FichaEnPanel marca={marca} abrir={resolver.i.abrir} irACaja={irACaja} onIr={onIr}
        // La lista se relee al cerrar SÓLO si en la ficha se guardó algo (21-dic: releerla siempre —dos lecturas, una al Correo— competía
        // en el servidor con la ficha siguiente, que llegó a tardar 7-18 s medido desde el usuario de Bruno).
        onCerrar={() => { setResolver(null); if (cambioEnFicha.current) { cambioEnFicha.current = false; setVuelta((n) => n + 1) } }}
        onCambio={(m) => { cambioEnFicha.current = true; setHecho(m) }} />}
      {resolver?.que === 'reclamo' && resolver.i.abrir?.a === 'reclamos' && resolver.i.abrir.id != null && <ReclamoPanel id={resolver.i.abrir.id}
        onCerrar={(cambio) => { setResolver(null); if (cambio) setVuelta((n) => n + 1) }} />}
      {resolver && resolver.que !== 'venta' && resolver.que !== 'reclamo' && <ARecibirEnPanel marca={marca} i={resolver.i} accion={resolver.que}
        onCerrar={() => setResolver(null)} onHecho={(m) => { setResolver(null); setHecho(m); setVuelta((n) => n + 1) }} />}
      {nueva && <NuevaIncidencia marca={marca} linea={linea} onCerrar={() => setNueva(false)} onGuardada={(inc) => { alGuardar(inc); setNueva(false) }} />}
    </div>
  )
}

function Fila({ i, ahora, onAbrir }: { i: Incidencia; ahora: number; onAbrir: () => void }) {
  const e = estadoDe(i, ahora)
  const dias = antiguedad(i, ahora)
  return (
    <div role="button" tabIndex={0} onClick={onAbrir} onKeyDown={(ev) => { if (ev.key === 'Enter') onAbrir() }}
      style={{ display: 'grid', gridTemplateColumns: '44px minmax(0,1.5fr) minmax(0,1.3fr) minmax(0,1fr) auto', gap: 14, alignItems: 'center', padding: '14px 16px', borderTop: '1px solid var(--mo-line)', cursor: 'pointer' }}>
      <Icono tipo={i.tipo} />
      <div style={{ minWidth: 0 }}><Tipo tipo={i.tipo} /><div style={{ fontSize: 13, color: color.ink2, marginTop: 4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{i.producto || i.motivo || ''}</div>
        {i.origen && <div style={{ fontSize: 12, color: color.mut, marginTop: 2 }}>{vieneDe(i)}</div>}</div>
      <div style={{ minWidth: 0 }}>
        {i.transporte ? <><div style={{ fontSize: 12.5, fontWeight: 600, color: color.ink2 }}>{TRANSPORTE_TEXTO[i.transporte]}</div>
          <div style={mono}>{i.codigo || '—'}</div></> : i.monto ? <div style={{ fontSize: 15, fontWeight: 700, color: color.ink }}>{plata(i.monto)}</div> : <div style={{ fontSize: 13, color: color.mut }}>—</div>}
        {i.transporte && <Pista clave={e.texto ? e.clave : "sin-datos"} />}
      </div>
      <div onClick={(ev) => { if (i.andreani) ev.stopPropagation() }}>
        {i.andreani ? <ButtonLink href={i.andreani} target="_blank" rel="noopener" variant="outline" style={ANDREANI}>Andreani ↗</ButtonLink> : e.texto ? <Estado clave={e.clave} texto={e.texto} /> : <span style={{ color: color.mut }}>—</span>}
        <div style={{ fontSize: 12, color: color.mut, marginTop: 4 }}>{cuandoDe(i, e.clave, ahora)}</div>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <div style={{ textAlign: 'right', fontSize: 12, color: color.mut }}><b style={{ display: 'block', fontSize: 18, lineHeight: 1.1, color: dias > 7 ? color.danger : color.ink }}>{dias}</b>días</div>
        <span title={i.responsable ? RESPONSABLE_TEXTO[i.responsable as keyof typeof RESPONSABLE_TEXTO] : undefined} style={{ width: 32, height: 32, borderRadius: '50%', display: 'grid', placeItems: 'center', fontSize: 12, fontWeight: 700, background: 'var(--mo-bg2)', color: color.ink2 }}>{(i.responsable && INICIALES[i.responsable]) || '—'}</span>
      </div>
    </div>
  )
}

function Detalle({ i, grupo, marca, puedeCargar: puedeCargarla, puedeCerrar: puedeCerrarla, ahora, onIr, onCerrar, onGuardada, onOtra, onResolver, onRecibir, desarma }: {
  i: Incidencia; grupo: Incidencia[]; marca: MarcaErp; puedeCargar: boolean; puedeCerrar: boolean; ahora: number; onIr?: (a: AbrirPosventa) => void; onCerrar: () => void; onGuardada: (i: Incidencia) => void; onOtra: (id: string) => void
  onResolver: (que: 'venta' | 'reclamo' | AccionVuelta) => void; onRecibir: (r: { origen: OrigenRecibir; id: string }) => void; desarma: boolean
}) {
  const { perfil } = useSesion()
  // Una fila de otra pantalla ⛔ se toca acá: se abre allá.
  const puedeCargar = puedeCargarla && !i.origen && i.estado !== 'cerrada'
  // Cerrarla a mano (sin escanear) es de Administración; quien carga corrige el código y los productos (Bruno 30-dic).
  const puedeCerrar = puedeCerrarla && puedeCargar
  // Lo que se recibe escaneando: lo de otra pantalla que ya se espera, o la cargada a mano con sus productos. Local, Depósito y Administración.
  const recibir = i.estado === 'cerrada' ? null : i.recibir ?? (!i.origen && i.envio === 'recibir' && i.lineas?.length ? { origen: 'incidencia' as const, id: i.id } : null)
  const botonRecibir = recibir && (desarma || puedeCerrarla) ? <Button variant="solid" tone="brand" onClick={() => onRecibir(recibir)}>Recibir</Button> : null
  const sinProductos = puedeCargar && i.envio === 'recibir' && !!i.lineas && !i.lineas.length && !!i.pedido
  const [prods, setProds] = useState<{ venta: string; lineas: string[] } | null>(null)
  const [cierre, setCierre] = useState<string | null>(null)
  const [nota, setNota] = useState('')
  const [codigo, setCodigo] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  const ref = useRef(`posventa-${crypto.randomUUID()}`)
  const e = estadoDe(i, ahora)
  const pideNota = cierre === 'no_volvio' || cierre === 'cerrada'
  const guardar = async (accion: 'posventa-cerrar' | 'posventa-codigo' | 'posventa-productos', body: Record<string, unknown>) => {
    setGuardando(true); setError(null)
    try {
      const r = await accionPosventa(accion, marca, { id: i.id, ref: ref.current, ...body })
      ref.current = `posventa-${crypto.randomUUID()}`
      onGuardada(r.incidencia)
      if (accion === 'posventa-cerrar') onCerrar(); else { setCodigo(null); setProds(null) }
    } catch (x) { setError((x as Error).message) } finally { setGuardando(false) }
  }
  const cierres = (i.origen ? [] : CIERRES_DE[i.envio as Envio]) as string[]
  const editable = puedeCargar && (i.transporte === 'correo' || i.transporte === 'andreani')
  // Maqueta v3: «Editar» a la izquierda (hoy edita el código, lo único que se corrige); a la derecha Cerrar incidencia · No volvió · el principal.
  // Lo de otra pantalla se resuelve ACÁ con la misma pantalla de allá: la ficha de la venta, o Recibir / No volvió de A recibir.
  const pie = i.estado === 'cerrada' ? <><Button variant="outline" onClick={onCerrar}>Cerrar</Button>
      {i.abrir?.a === 'venta' && <Button variant="solid" tone="brand" onClick={() => onResolver('venta')}>{botonAbrir(i)}</Button>}
      {i.abrir?.a === 'reclamos' && i.abrir.id != null && puedeAbrirReclamo(perfil, marca) && <Button variant="solid" tone="brand" onClick={() => onResolver('reclamo')}>Abrir el reclamo</Button>}</>
    : i.origen === 'a_recibir' && i.vuelta ? <><Button variant="outline" onClick={onCerrar}>Cerrar</Button>
      <Button variant="soft" tone="danger" disabled={!desarma} title={desarma ? undefined : 'Sin permiso'} onClick={() => onResolver('no_volvio')}>No volvió</Button><Button variant="solid" tone="brand" disabled={!desarma} title={desarma ? undefined : 'Sin permiso'} onClick={() => onResolver('recibir')}>Recibir</Button></>
    : i.abrir?.a === 'venta' ? <><Button variant="outline" onClick={onCerrar}>Cerrar</Button><Button variant={botonRecibir ? 'outline' : 'solid'} tone={botonRecibir ? 'neutral' : 'brand'} onClick={() => onResolver('venta')}>{botonAbrir(i)}</Button>{botonRecibir}</>
    : i.abrir?.a === 'reclamos' && i.abrir.id != null && puedeAbrirReclamo(perfil, marca) ? <><Button variant="outline" onClick={onCerrar}>Cerrar</Button><Button variant="solid" tone="brand" onClick={() => onResolver('reclamo')}>Abrir el reclamo</Button></>
    // El reclamo lo abre quien tiene Post-venta: a los demás ⛔ se les ofrece una pantalla que no ven.
    : i.origen ? <><Button variant="outline" onClick={onCerrar}>Cerrar</Button>{onIr && i.abrir && i.abrir.a !== 'reclamos' && <Button variant="solid" tone="brand" onClick={() => { onCerrar(); onIr(i.abrir!) }}>{botonAbrir(i)}</Button>}</>
    : !puedeCerrar ? <>{editable && i.codigo && <Button variant="outline" style={{ marginRight: 'auto' }} onClick={() => setCodigo(i.codigo ?? '')}>Editar</Button>}<Button variant="outline" onClick={onCerrar}>Cerrar</Button>{botonRecibir}</> : cierre ? (
    <><Button variant="outline" onClick={() => setCierre(null)}>Cancelar</Button>
      <Button variant="solid" tone={cierre === 'no_volvio' ? 'danger' : 'brand'} loading={guardando} disabled={pideNota && !nota.trim()} onClick={() => void guardar('posventa-cerrar', { cierre, nota: nota.trim() || null })}>{CIERRE_TEXTO[cierre as keyof typeof CIERRE_TEXTO]}</Button></>
  ) : (
    <>{editable && i.codigo && <Button variant="outline" style={{ marginRight: 'auto' }} onClick={() => setCodigo(i.codigo ?? '')}>Editar</Button>}
      <Button variant="outline" onClick={() => setCierre('cerrada')}>Cerrar incidencia</Button>
      {[...cierres].reverse().filter((c) => c !== 'cerrada' && !(c === 'recibido' && recibir)).map((c) => <Button key={c} variant={c === 'no_volvio' ? 'outline' : 'solid'} tone={c === 'no_volvio' ? 'danger' : 'brand'} onClick={() => setCierre(c)}>{CIERRE_TEXTO[c as keyof typeof CIERRE_TEXTO]}</Button>)}{botonRecibir}</>
  )
  const envios = [i, ...grupo].sort((x, y) => y.creado_en.localeCompare(x.creado_en))
  const dt: React.CSSProperties = { color: color.mut, fontSize: 13 }
  const dd: React.CSSProperties = { margin: 0, fontSize: 14, color: color.ink }
  return (
    <Modal abierto onCerrar={onCerrar} variante="pos" ancho="xl" titulo={<div style={{ display: 'flex', gap: 14, alignItems: 'center' }}><Icono tipo={i.tipo} tam={44} />
      <div><div style={{ fontSize: 19 }}>{TIPO_TEXTO[i.tipo as keyof typeof TIPO_TEXTO]}</div><div style={{ fontSize: 13, fontWeight: 400, color: color.mut }}>{i.proveedor ?? [i.pedido && `Pedido #${i.pedido}`, i.cliente].filter(Boolean).join(' · ')}</div></div></div>} pie={pie}>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: 24 }}>
        <div style={{ display: 'grid', gap: 16, alignContent: 'start' }}>
          <dl style={{ display: 'grid', gridTemplateColumns: '110px 1fr', gap: '8px 12px', margin: 0, alignItems: 'baseline' }}>
            <dt style={dt}>Marca</dt><dd style={dd}><Marca m={i.marca} /></dd>
            {i.origen && <><dt style={dt}>Viene de</dt><dd style={dd}>{vieneDe(i)}</dd></>}
            {i.producto && <><dt style={dt}>Producto</dt><dd style={dd}>{i.producto}</dd></>}
            {i.motivo && <><dt style={dt}>Motivo</dt><dd style={dd}>{i.motivo}</dd></>}
            {i.responsable && <><dt style={dt}>Responsable</dt><dd style={dd}>{RESPONSABLE_TEXTO[i.responsable as keyof typeof RESPONSABLE_TEXTO]}</dd></>}
            {i.nota && <><dt style={dt}>Nota</dt><dd style={{ ...dd, whiteSpace: 'pre-wrap' }}>{i.nota}</dd></>}
          </dl>
          {sinProductos && <div style={{ display: 'grid', gap: 10 }}>
            <ProductosARecibir marca={marca} linea={i.marca} pedido={i.pedido!} onCambio={setProds} />
            {!!prods?.lineas.length && <div><Button size="sm" variant="solid" tone="brand" loading={guardando} onClick={() => void guardar('posventa-productos', { venta_id: prods.venta, productos: prods.lineas.map((linea_id) => ({ linea_id })) })}>Guardar</Button></div>}
          </div>}
          {envios.length > 1 && (
            <div style={{ border: '1px solid var(--mo-line)', borderRadius: 14, padding: 14 }}>
              <h3 style={{ fontSize: 13, margin: 0, color: color.ink2 }}>Envíos del pedido</h3>
              {envios.map((o, k) => { const oe = estadoDe(o, ahora); return (
                <button key={o.id} type="button" onClick={() => o.id !== i.id && onOtra(o.id)} style={{ height: 'auto', display: 'flex', gap: 10, alignItems: 'center', width: '100%', padding: '9px 0', border: 0, borderTop: k ? '1px solid var(--mo-line)' : 0, background: 'transparent', cursor: o.id === i.id ? 'default' : 'pointer', textAlign: 'left', flexWrap: 'wrap' }}>
                  <Icono tipo={o.tipo} tam={32} /><b style={{ fontSize: 14, color: color.ink }}>{TIPO_TEXTO[o.tipo as keyof typeof TIPO_TEXTO]}</b>{o.codigo && <span style={mono}>{o.codigo}</span>}
                  <span style={{ marginLeft: 'auto' }}>{oe.texto && <Estado clave={oe.clave} texto={oe.texto} />}</span>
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
          {i.transporte && <h3 style={{ fontSize: 13, margin: 0, color: color.mut, fontWeight: 600 }}>{TRANSPORTE_TEXTO[i.transporte]}{i.codigo && <> · <span style={{ ...mono, fontWeight: 600 }}>{i.codigo}</span></>}</h3>}
          {e.texto && !i.andreani && <div><Estado clave={e.clave} texto={e.texto} /></div>}
          {i.correo?.historia?.length ? (
            <div style={{ position: 'relative', paddingLeft: 22, marginTop: 4 }}>
              <span style={{ position: 'absolute', left: 6, top: 6, bottom: 10, width: 2, background: 'var(--mo-line)' }} />
              {i.correo.historia.map((h, k) => (
                <div key={k} style={{ position: 'relative', paddingBottom: 14, fontSize: 14, color: color.ink }}>
                  <span style={{ position: 'absolute', left: -21, top: 4, width: 12, height: 12, borderRadius: '50%', background: k ? 'var(--mo-surface)' : 'var(--mo-brand)', border: `2px solid ${k ? 'var(--mo-line)' : 'var(--mo-brand)'}` }} />
                  {[h.historia, h.estado, h.planta].filter(Boolean).join(' · ')}
                  <small style={{ display: 'block', color: color.mut, fontSize: 12 }}>{larga(h.fecha)}</small>
                </div>))}
            </div>
          ) : i.transporte === 'correo' && i.codigo && i.correo_leido_en === null ? null : i.transporte === 'correo' && i.codigo ? <div style={{ fontSize: 13, color: color.mut }}>El Correo no encuentra ese código.</div> : null}
          {i.andreani && <div><ButtonLink href={i.andreani} target="_blank" rel="noopener" variant="outline" style={ANDREANI}>Andreani ↗</ButtonLink></div>}
          {e.clave === 'falta' && <Notice tone="danger">Falta el código de seguimiento.</Notice>}
          {e.clave === 'demorado' && <Notice tone="danger">{antiguedadSinPaso(i, ahora)} días sin movimiento.</Notice>}
          {editable && !cierre && (codigo === null
            ? !i.codigo && <div><Button variant="solid" tone="brand" onClick={() => setCodigo('')}>Cargar código</Button></div>
            : <CampoCodigo marca={marca} transporte={i.transporte!} valor={codigo} onCambio={setCodigo} pie={<>
              <Button size="sm" variant="outline" onClick={() => setCodigo(null)}>Cancelar</Button>
              <Button size="sm" variant="solid" tone="brand" loading={guardando} disabled={!!frenoCodigo(i.transporte, codigo, false)} onClick={() => void guardar('posventa-codigo', { codigo })}>Guardar</Button></>} />)}
          {error && <Notice tone="danger">{error}</Notice>}
        </div>
      </div>
    </Modal>
  )
}
const antiguedadSinPaso = (i: Incidencia, ahora: number) => (i.ultimo_movimiento_en ? Math.floor((ahora - new Date(i.ultimo_movimiento_en).getTime()) / 864e5) : 0)

/** El código de seguimiento con lo que se sabe de él al tipearlo: con Correo dice si la forma sirve; con Andreani, el enlace. */
function CampoCodigo({ marca, transporte, valor, onCambio, pie }: { marca: MarcaErp; transporte: string; valor: string; onCambio: (v: string) => void; pie?: React.ReactNode }) {
  const freno = valor.trim() ? frenoCodigo(transporte, valor, true) : null
  const k = transporte === 'correo' ? codigoCorreo(valor) : null
  const enlace = transporte === 'andreani' && !freno ? enlaceAndreani(valor.replace(/\s+/g, '')) : null
  // Maqueta v3: con Correo el código se le pregunta al Correo al tipearlo (sólo lectura, ⛔ guarda nada).
  const [lectura, setLectura] = useState<{ codigo: string; l: LecturaCorreo | null } | null>(null)
  const clave = k ? (k.clase === 'hc' ? k.pieza : k.id) : ''
  useEffect(() => {
    if (!clave) return
    let vivo = true
    const t = setTimeout(() => { leerCodigoCorreo(marca, clave).then((r) => { if (vivo) setLectura({ codigo: clave, l: r.lectura }) }).catch(() => { if (vivo) setLectura({ codigo: clave, l: null }) }) }, 500)
    return () => { vivo = false; clearTimeout(t) }
  }, [marca, clave])
  const leida = lectura && lectura.codigo === clave ? lectura.l : undefined
  const ult = leida?.historia?.[0]
  const caja = (ok: boolean): React.CSSProperties => ({ borderRadius: 12, padding: '12px 14px', fontSize: 13, display: 'flex', gap: 10, alignItems: 'flex-start', ...(ok ? { background: '#ecfdf3', border: '1px solid #abefc6', color: '#067647' } : { background: 'var(--mo-danger-bg)', border: '1px solid var(--mo-danger-border)', color: '#b42318' }) })
  const noEncuentra = (transporte === 'correo' && freno) || (k && leida === null)
  return (
    <div style={{ display: 'grid', gap: 10 }}>
      <Field label="Código de seguimiento" error={transporte === 'correo' ? undefined : freno ?? undefined}>
        <Input value={valor} onChange={(e) => onCambio(e.target.value)} invalid={!!freno} placeholder={transporte === 'andreani' ? '360002411329' : 'HC-585030905-AR'} autoComplete="off" autoFocus />
      </Field>
      {k && leida && <div style={caja(true)}><span>✓</span><div><b style={{ display: 'block', fontSize: 14 }}>Correo Argentino · {leida.pieza ?? clave}</b>{ult && [ult.historia, ult.planta, larga(ult.fecha)].filter(Boolean).join(' · ')}</div></div>}
      {k && leida === undefined && <div style={{ fontSize: 13, color: color.mut }}>✓ {k.clase === 'hc' ? k.pieza : clave}</div>}
      {noEncuentra && <div style={caja(false)}><span>×</span><div><b style={{ display: 'block', fontSize: 14 }}>El Correo no encuentra ese código.</b>HC-123456789-AR o el código largo de Tienda Nube.</div></div>}
      {enlace && <div><ButtonLink href={enlace} target="_blank" rel="noopener" variant="outline" style={ANDREANI}>Andreani ↗</ButtonLink></div>}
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
  const [prods, setProds] = useState<{ venta: string; lineas: string[] } | null>(null)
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
        ...(envio === 'recibir' && prods?.lineas.length ? { venta_id: prods.venta, productos: prods.lineas.map((linea_id) => ({ linea_id })) } : {}),
      })
      if (r.correo === 'no-encontrado') { setAviso('Guardada. El Correo no encuentra ese código todavía.'); onGuardada(r.incidencia); return }
      onGuardada(r.incidencia)
    } catch (x) { setError((x as Error).message) } finally { setGuardando(false) }
  }
  const opcion = (on: boolean): React.CSSProperties => ({ height: 'auto', padding: '10px 12px', borderRadius: 12, border: `1.5px solid ${on ? 'var(--mo-brand)' : 'var(--mo-line)'}`, background: on ? 'var(--mo-brand-bg)' : 'transparent', cursor: 'pointer', fontSize: 13, fontWeight: 600, color: color.ink, display: 'flex', alignItems: 'center', gap: 10, textAlign: 'left' })
  return (
    <Modal abierto onCerrar={onCerrar} variante="pos" ancho="xl" cerrarConFondo={false} titulo={<span style={{ fontSize: 19 }}>Nueva incidencia</span>}
      pie={aviso ? <Button variant="solid" tone="brand" onClick={onCerrar}>Listo</Button> : <><Button variant="outline" onClick={onCerrar}>Cancelar</Button><Button variant="solid" tone="brand" loading={guardando} disabled={!!falta} onClick={() => void guardar()}>Guardar</Button></>}>
      {aviso ? <Notice tone="warning">{aviso}</Notice> : (
        <div style={{ display: 'grid', gap: 14 }}>
          <Field label="Envío">
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', gap: 10 }}>
              {ENVIO_OPC.map(([k, t, l]) => <button key={k} type="button" style={{ ...opcion(envio === k), flexDirection: 'column', alignItems: 'flex-start', gap: 8, padding: 14, borderRadius: 14, minHeight: 96, fontSize: 14 }} onClick={() => elegirEnvio(k)}><Icono tipo={t} tam={36} />{l}</button>)}
            </div>
          </Field>
          <Field label="Transporte">
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {(TRANSPORTES as string[]).map((t) => <button key={t} type="button" style={opcion(transporte === t)} onClick={() => setTransporte(t)}>{TRANSPORTE_TEXTO[t as keyof typeof TRANSPORTE_TEXTO]}</button>)}
            </div>
          </Field>
          {conCodigo && <>
            <CampoCodigo marca={marca} transporte={transporte} valor={codigo} onCambio={setCodigo} />
            {transporte === 'correo' && !codigo.trim() && (
              <div><button type="button" aria-pressed={sinCodigo} onClick={() => setSinCodigo((x) => !x)}
                style={{ height: 'auto', border: 0, background: 'none', color: 'var(--mo-brand)', fontWeight: 600, padding: '0 0 4px', fontSize: 13, textDecoration: 'underline', cursor: 'pointer' }}>{sinCodigo ? '✓ ' : ''}Sin código todavía</button></div>
            )}
          </>}
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: 12 }}>
            {envio === 'proveedor'
              ? <div style={{ gridColumn: '1 / -1' }}><Field label="Proveedor" required><Input value={proveedor} onChange={(e) => setProveedor(e.target.value)} placeholder="Buscar proveedor" /></Field></div>
              : <><Field label="Pedido"><Input value={pedido} onChange={(e) => setPedido(e.target.value)} placeholder="#7632 · opcional" /></Field>
                <Field label="Cliente"><Input value={cliente} onChange={(e) => setCliente(e.target.value)} placeholder="Nombre" /></Field></>}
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
          {envio === 'recibir' && <ProductosARecibir marca={marca} linea={linea} pedido={pedido} onCambio={setProds} />}
          <Field label="Nota"><textarea value={nota} onChange={(e) => setNota(e.target.value)} rows={2} className="mo-input" style={{ width: '100%', height: 'auto' }} /></Field>
          {error && <Notice tone="danger">{error}</Notice>}
        </div>
      )}
    </Modal>
  )
}
