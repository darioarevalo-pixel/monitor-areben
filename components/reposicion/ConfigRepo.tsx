'use client'

/**
 * «Configurar» de Reposición (sólo Darío y Bruno), con la forma del POS (12-dic-2026): una ventana con el menú de secciones a
 * la izquierda. Es lo que antes era una sola tira (`ConfigZattia`) más la ventana aparte de BDI (`OpcionesBdi`, «Productos que
 * no se reponen y categorías»), y suma **Escaneo**: Origen o Destino por línea y por sentido (Bruno 12-dic).
 *
 * ⛔ La pantalla guarda la config ENTERA: un campo que `leerRepoConfig` no lee se borra (`docs/secciones/reposicion.md`).
 */

import { useMemo, useState, type ReactNode } from 'react'
import { useEtiquetasCampania } from '@/components/etiquetas/useEtiquetasCampania'
import { catsDisponibles } from '@/lib/reposicion/core'
import { conEscaneo, escaneoDe, type Escaneo } from '@/lib/reposicion/escaneo'
import { CAMPO_LINEA, cfgVentas, tallesDe, type CfgVentas, type FilaVentas, type LineaZ, type MarcaModo, type Modo } from '@/lib/reposicion/porVentas'
import { prenderProductos } from '@/lib/reposicion/sinReponer'
import { soloEnDeposito } from '@/lib/reposicion/paraPedido'
import { ponerEnPreparacion } from '@/lib/reposicion/enPreparacion'
import { ETIQUETA_LINEA } from '@/lib/lineas'
import type { RepoCfg, RepoItem } from '@/lib/reposicion/tipos'
import { Button, Modal, Select, color, font, space, weight } from '@/components/ui'

type Seccion = 'calculo' | 'escaneo' | 'campania' | 'excepciones' | 'online' | 'sinReponer' | 'sinPrecio' | 'productos'

const MODOS: { v: Modo; label: string }[] = [
  { v: 'ventas', label: 'Según ventas' },
  { v: 'exhibido', label: 'Todo exhibido' },
  { v: 'fija', label: 'Cantidad fija' },
  { v: 'online', label: 'Exclusivo online' },
]

type Param = keyof Pick<CfgVentas, 'minimo' | 'minimoBajo' | 'umbralSemana' | 'coberturaDias' | 'ventanaDias' | 'loteMin' | 'diasNuevo' | 'minimoModelo' | 'umbralModelo' | 'ventaDisenoMin' | 'reservaDeposito' | 'cajaTemplado' | 'diasPedidoTemplado' | 'umbralCaja' | 'minimoTemplado' | 'umbralAccesorio' | 'diasAccesorio'>

const INPUT_CANTIDAD: React.CSSProperties = { width: 56, padding: '3px 6px', border: `1px solid ${color.line2}`, borderRadius: 6, textAlign: 'center' }
const FILA: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 12, padding: '5px 8px', border: `1px solid ${color.bg2}`, borderRadius: 6, marginBottom: 4 }

export function ConfigRepo({ abierto, onClose, linea, cfg, guardarCfg, filas, inv, puede, shareStatus, hoy }: {
  abierto: boolean
  onClose: () => void
  linea: LineaZ
  cfg: RepoCfg
  guardarCfg: (c: RepoCfg) => void
  filas: FilaVentas[]
  inv: RepoItem[]
  puede: boolean
  shareStatus: { txt: string; color: string }
  hoy: string
}) {
  const bdi = linea === 'bdi'
  const cv = cfgVentas(cfg, linea)
  const guardar = (v: CfgVentas) => guardarCfg({ ...cfg, [CAMPO_LINEA[linea]]: v })
  const [seccion, setSeccion] = useState<Seccion>('calculo')

  const productos = useMemo(() => {
    const m = new Map<string, string>()
    filas.forEach((f) => m.set(f.it.pid, f.it.name))
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1], 'es'))
  }, [filas])
  const nombreDe = (pid: string) => productos.find(([p]) => p === pid)?.[1] ?? `Producto ${pid}`
  const exclusivos = Object.keys(cv.modosProd).filter((pid) => cv.modosProd[pid].modo === 'online')
  const excepciones = Object.keys(cv.modosProd).filter((pid) => cv.modosProd[pid].modo !== 'online').length + (bdi ? 0 : Object.keys(cv.modosCat).length)

  const nav: { k: Seccion; t: string; n?: number }[] = bdi
    ? [
        { k: 'calculo', t: 'Cálculo' },
        { k: 'escaneo', t: 'Escaneo' },
        { k: 'productos', t: 'Productos', n: cfg.apagados.length },
        { k: 'excepciones', t: 'Excepciones', n: excepciones },
      ]
    : [
        { k: 'calculo', t: 'Cálculo' },
        { k: 'escaneo', t: 'Escaneo' },
        { k: 'campania', t: 'Etiqueta de campaña' },
        { k: 'excepciones', t: 'Excepciones', n: excepciones },
        { k: 'online', t: 'Exclusivo online', n: exclusivos.length },
        { k: 'sinReponer', t: 'Sin reponer', n: cfg.apagados.length },
        { k: 'sinPrecio', t: 'Sin etiqueta de precio', n: Object.keys(cv.sinPrecio).length },
      ]

  const props = { cv, guardar, puede, productos, nombreDe, filas }
  return (
    <Modal abierto={abierto} onCerrar={onClose} titulo={`Configurar reposición de ${ETIQUETA_LINEA[linea]}`} ancho="xl" pie={<Button variant="solid" tone="brand" onClick={onClose}>Listo</Button>}>
      <div style={{ fontSize: 12, color: color.mut, marginBottom: 10 }}>
        {puede ? 'Los cambios se aplican para todo el equipo.' : 'Solo Darío y Bruno pueden editar.'} <span style={{ color: shareStatus.color }}>{shareStatus.txt}</span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(170px, 210px) 1fr', gap: space[4], minHeight: 420 }}>
        <nav aria-label="Secciones" style={{ display: 'flex', flexDirection: 'column', gap: 2, borderRight: `1px solid ${color.line}`, paddingRight: space[3] }}>
          {nav.map((s) => (
            <button
              key={s.k}
              type="button"
              aria-current={seccion === s.k ? 'page' : undefined}
              onClick={() => setSeccion(s.k)}
              style={{ height: 36, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '0 10px', border: 0, borderRadius: 8, cursor: 'pointer', textAlign: 'left', fontSize: font.base, fontWeight: weight.semibold, background: seccion === s.k ? color.brandBg : 'transparent', color: seccion === s.k ? color.brand : color.ink2 }}
            >
              {s.t}
              {!!s.n && <span style={{ fontSize: font.xs, color: color.mut2 }}>{s.n}</span>}
            </button>
          ))}
        </nav>
        <div style={{ minWidth: 0 }}>
          {seccion === 'calculo' && <Calculo {...props} bdi={bdi} />}
          {seccion === 'escaneo' && <SeccionEscaneo linea={linea} cfg={cfg} guardarCfg={guardarCfg} puede={puede} />}
          {seccion === 'campania' && <Campania cfg={cfg} guardarCfg={guardarCfg} puede={puede} abierto={abierto} />}
          {seccion === 'excepciones' && <Excepciones {...props} bdi={bdi} />}
          {seccion === 'online' && <ExclusivoOnline {...props} exclusivos={exclusivos} solo={linea === 'zattia'} />}
          {seccion === 'sinReponer' && <SinReponer solo={linea === 'stunned'} apagados={cfg.apagados.map(String)} nombreDe={nombreDe} puede={puede} prender={(pid) => guardarCfg(prenderProductos(cfg, [pid]))} />}
          {seccion === 'sinPrecio' && <SinPrecio {...props} />}
          {seccion === 'productos' && <ProductosBdi inv={inv} cfg={cfg} guardarCfg={guardarCfg} puede={puede} hoy={hoy} />}
        </div>
      </div>
    </Modal>
  )
}

const Titulo = ({ children }: { children: ReactNode }) => <div style={{ fontSize: font.md, fontWeight: weight.bold, margin: '0 0 6px' }}>{children}</div>
const Ayuda = ({ children }: { children: ReactNode }) => <div style={{ fontSize: 11.5, color: color.mut2, marginBottom: 10 }}>{children}</div>
const Rotulo = ({ children }: { children: ReactNode }) => <div style={{ fontSize: font.xs, fontWeight: weight.bold, color: color.mut, letterSpacing: '.04em', textTransform: 'uppercase', margin: '14px 0 6px' }}>{children}</div>

type PropsSec = { cv: CfgVentas; guardar: (v: CfgVentas) => void; puede: boolean; productos: [string, string][]; nombreDe: (pid: string) => string; filas: FilaVentas[] }

function Calculo({ cv, guardar, puede, bdi }: PropsSec & { bdi: boolean }) {
  const setParam = (k: Param, v: string) => {
    const n = parseInt(v, 10)
    if (!Number.isFinite(n) || n < 0) return
    guardar({ ...cv, [k]: n })
  }
  const param = (k: Param, label: string) => (
    <label key={k} style={{ fontSize: 12, color: color.ink2, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, border: `1px solid ${color.bg2}`, borderRadius: 7, padding: '5px 8px' }}>
      <span>{label}</span>
      <input type="number" min={0} defaultValue={cv[k]} disabled={!puede} onChange={(e) => setParam(k, e.target.value)} style={{ width: 60, padding: '4px 6px', border: `1px solid ${color.line2}`, borderRadius: 6, textAlign: 'center' }} />
    </label>
  )
  const grilla = (hijos: ReactNode) => <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(250px,1fr))', gap: 8 }}>{hijos}</div>
  return (
    <>
      <Titulo>Cálculo</Titulo>
      <Rotulo>Stock ideal en el local</Rotulo>
      {grilla(
        <>
          {param('minimoBajo', 'Mínimo, baja venta')}
          {param('minimo', 'Mínimo, con venta')}
          {param('umbralSemana', 'Con venta desde (por semana)')}
          {param('coberturaDias', 'Días de reserva')}
          {param('loteMin', 'Reposición mínima')}
        </>,
      )}
      <Rotulo>Ventas</Rotulo>
      {grilla(
        <>
          {param('ventanaDias', 'Días de ventas analizados')}
          {param('diasNuevo', 'Días como producto nuevo')}
        </>,
      )}
      {bdi && (
        <>
          <Rotulo>Fundas</Rotulo>
          {grilla(
            <>
              {param('minimoModelo', 'Mínimo, modelos de venta alta')}
              {param('umbralModelo', 'Modelo de venta alta desde (fundas por semana)')}
              {param('ventaDisenoMin', 'Y el diseño vendió al menos (en los días analizados)')}
              {param('reservaDeposito', 'Reserva en el depósito (venta online)')}
            </>,
          )}
          <Rotulo>Vidrios</Rotulo>
          {grilla(
            <>
              {param('minimoTemplado', 'Vidrios: mínimo en el local')}
              {param('cajaTemplado', 'Vidrios: unidades por caja')}
              {param('diasPedidoTemplado', 'Vidrios: pedir caja cuando quedan (días de venta)')}
              {param('umbralCaja', 'Vidrios: por caja desde (por semana)')}
            </>,
          )}
          <Rotulo>Accesorios</Rotulo>
          {grilla(
            <>
              {param('umbralAccesorio', 'Accesorios: cubrir días de venta desde (por semana)')}
              {param('diasAccesorio', 'Accesorios: días de venta en el local')}
            </>,
          )}
        </>
      )}
    </>
  )
}

/** Escaneo: dónde se escanea, por línea y por sentido (Bruno 12-dic-2026). */
function SeccionEscaneo({ linea, cfg, guardarCfg, puede }: { linea: LineaZ; cfg: RepoCfg; guardarCfg: (c: RepoCfg) => void; puede: boolean }) {
  const fila = (sentido: 'llevar' | 'devolver', titulo: string, camino: string) => {
    const e = escaneoDe(cfg, linea, sentido)
    return (
      <div style={{ ...FILA, padding: '10px 12px', fontSize: font.base }}>
        <span style={{ flex: '1 1 200px' }}>
          <b>{titulo}</b> <span style={{ color: color.mut }}>· {camino}</span>
        </span>
        <span role="group" aria-label={`Escaneo de ${titulo}`} style={{ display: 'flex', gap: 2, background: color.bg2, padding: 2, borderRadius: 8 }}>
          {(['origen', 'destino'] as Escaneo[]).map((v) => (
            <button
              key={v}
              type="button"
              disabled={!puede}
              aria-pressed={e === v}
              onClick={() => guardarCfg(conEscaneo(cfg, linea, sentido, v))}
              style={{ height: 28, padding: '0 12px', border: 0, borderRadius: 6, fontWeight: weight.semibold, fontSize: font.sm, cursor: puede ? 'pointer' : 'default', background: e === v ? color.surface : 'transparent', color: e === v ? color.ink : color.mut, boxShadow: e === v ? '0 1px 2px rgba(0,0,0,.08)' : 'none' }}
            >
              {v === 'origen' ? 'Origen' : 'Destino'}
            </button>
          ))}
        </span>
      </div>
    )
  }
  return (
    <>
      <Titulo>Escaneo</Titulo>
      <Ayuda>Origen: se escanea al preparar y se transfiere lo escaneado. Destino: se prepara con el 80 mm y se escanea al recibir. Mientras viaja, el stock sigue en el origen.</Ayuda>
      {fila('llevar', 'Reposición', 'Depósito → Local')}
      {fila('devolver', 'Devolución', 'Local → Depósito')}
    </>
  )
}

/** La campaña cuyos productos «para exhibir» salen con su etiqueta propia (Darío, 12-oct-2026). */
function Campania({ cfg, guardarCfg, puede, abierto }: { cfg: RepoCfg; guardarCfg: (c: RepoCfg) => void; puede: boolean; abierto: boolean }) {
  const { campanias } = useEtiquetasCampania('zattia', '', abierto)
  const actual = cfg.campaniaEtiqueta ?? null
  return (
    <>
      <Titulo>Etiqueta de campaña</Titulo>
      <Ayuda>Los productos para exhibir que estén en esta campaña salen con su etiqueta, con el precio de la campaña. El resto, con precio y formas de pago.</Ayuda>
      <Select value={actual ?? ''} disabled={!puede} onChange={(e) => guardarCfg({ ...cfg, campaniaEtiqueta: e.target.value || null })} aria-label="Campaña con etiqueta propia" style={{ maxWidth: 360 }}>
        <option value="">Ninguna</option>
        {actual && !campanias.some((c) => c.id === actual) && <option value={actual}>Campaña terminada</option>}
        {campanias.map((c) => (
          <option key={c.id} value={c.id}>
            {c.nombre}
          </option>
        ))}
      </Select>
    </>
  )
}

function Excepciones({ cv, guardar, puede, productos, nombreDe, filas, bdi }: PropsSec & { bdi: boolean }) {
  const [buscar, setBuscar] = useState('')
  const setModo = (tipo: 'modosCat' | 'modosProd', clave: string, m: MarcaModo | null) => {
    const next = { ...cv[tipo] }
    if (m) next[clave] = m
    else delete next[clave]
    guardar({ ...cv, [tipo]: next })
  }
  const categoriasLibres = [...new Set(filas.map((f) => f.it.cat).filter((c) => c && !cv.modosCat[c]))].sort((a, b) => a.localeCompare(b, 'es'))
  const encontrados = buscar.trim().length >= 2 ? productos.filter(([pid, n]) => !cv.modosProd[pid] && n.toLowerCase().includes(buscar.toLowerCase())).slice(0, 20) : []

  const filaModo = (tipo: 'modosCat' | 'modosProd', clave: string, nombre: string) => {
    const m = cv[tipo][clave]
    const talles = tallesDe(filas, tipo, clave)
    return (
      <div key={clave} style={FILA}>
        <span style={{ flex: '1 1 180px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{nombre}</span>
        <Select
          value={m?.modo ?? 'ventas'}
          disabled={!puede}
          onChange={(e) => {
            const modo = e.target.value as Modo
            setModo(tipo, clave, modo === 'ventas' && tipo === 'modosCat' ? null : { ...(m || {}), modo, n: modo === 'fija' ? (m?.n ?? cv.minimo) : undefined })
          }}
          style={{ width: 150 }}
          aria-label={`Modo de ${nombre}`}
        >
          {MODOS.map((o) => (
            <option key={o.v} value={o.v}>
              {o.label}
            </option>
          ))}
        </Select>
        {m?.modo === 'fija' && talles.length === 0 && (
          <input type="number" min={0} defaultValue={m.n ?? cv.minimo} disabled={!puede} onChange={(e) => setModo(tipo, clave, { ...m, n: Math.max(0, parseInt(e.target.value, 10) || 0) })} aria-label="Cantidad" style={INPUT_CANTIDAD} />
        )}
        {/* Con talles de letra, una cantidad por talle (Darío, 7-dic-2026: bikinis S 4 · M 4 · L 2). */}
        {m?.modo === 'fija' &&
          talles.map((t) => (
            <label key={t} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: color.mut }}>
              {t}
              <input
                type="number"
                min={0}
                defaultValue={m.porTalle?.[t] ?? m.n ?? cv.minimo}
                disabled={!puede}
                onChange={(e) => setModo(tipo, clave, { ...m, porTalle: { ...(m.porTalle || {}), [t]: Math.max(0, parseInt(e.target.value, 10) || 0) } })}
                aria-label={`Cantidad talle ${t}`}
                style={INPUT_CANTIDAD}
              />
            </label>
          ))}
        {m && (
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: color.mut }}>
            hasta
            <input type="date" defaultValue={m.hasta ?? ''} disabled={!puede} onChange={(e) => setModo(tipo, clave, { ...m, hasta: e.target.value || undefined })} style={{ padding: '2px 4px', border: `1px solid ${color.line2}`, borderRadius: 6 }} />
          </label>
        )}
        {m && puede && (
          <Button size="sm" variant="ghost" onClick={() => setModo(tipo, clave, null)}>
            Sacar
          </Button>
        )}
      </div>
    )
  }

  return (
    <>
      <Titulo>Excepciones</Titulo>
      {/* «Por categoría» vuelve el 7-dic-2026 (Darío) para las bikinis (cantidad fija por talle). */}
      {!bdi && (
        <>
          <Rotulo>Por categoría</Rotulo>
          {Object.keys(cv.modosCat).map((cat) => filaModo('modosCat', cat, cat))}
          {puede && categoriasLibres.length > 0 && (
            <Select value="" onChange={(e) => e.target.value && setModo('modosCat', e.target.value, { modo: 'fija', n: cv.minimo })} aria-label="Agregar categoría" style={{ margin: '4px 0 6px', maxWidth: 360 }}>
              <option value="">Agregar categoría…</option>
              {categoriasLibres.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          )}
        </>
      )}
      <Rotulo>Por producto</Rotulo>
      {!bdi && <Ayuda>OUTLET y ACCESORIO ya van como «Todo exhibido».</Ayuda>}
      {Object.keys(cv.modosProd)
        .filter((pid) => cv.modosProd[pid].modo !== 'online')
        .map((pid) => filaModo('modosProd', pid, nombreDe(pid)))}
      {puede && (
        <>
          <input className="mo-input" value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar producto…" style={{ margin: '6px 0' }} />
          {encontrados.map(([pid, n]) => (
            <div key={pid} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, padding: '3px 8px' }}>
              <span style={{ flex: 1 }}>{n}</span>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setModo('modosProd', pid, { modo: 'exhibido' })
                  setBuscar('')
                }}
              >
                Agregar
              </Button>
            </div>
          ))}
        </>
      )}
    </>
  )
}

/** Bruno, 1-nov-2026: lo que se decide no exhibir en el local pero se vende por la tienda. */
function ExclusivoOnline({ cv, guardar, puede, productos, nombreDe, filas, exclusivos, solo }: PropsSec & { exclusivos: string[]; /** Zattia: entran solos al quedar el local en 0. */ solo: boolean }) {
  const [buscar, setBuscar] = useState('')
  // Los que ya tienen otra marca a mano no se pisan con el botón: se cambian de a uno.
  const candidatos = soloEnDeposito(filas).filter((pid) => !cv.modosProd[pid])
  const encontrados = buscar.trim().length >= 2 ? productos.filter(([pid, n]) => cv.modosProd[pid]?.modo !== 'online' && n.toLowerCase().includes(buscar.trim().toLowerCase())).slice(0, 20) : []
  const sumar = (pids: string[]) => {
    const next = { ...cv.modosProd }
    pids.forEach((pid) => (next[pid] = { modo: 'online' }))
    guardar({ ...cv, modosProd: next })
  }
  const sacar = (pid: string) => {
    const next = { ...cv.modosProd }
    delete next[pid]
    guardar({ ...cv, modosProd: next })
  }
  return (
    <>
      <Titulo>Exclusivo online</Titulo>
      <Ayuda>No se exhiben en el local. Sólo se lleva lo vendido, y lo que quede en el local se devuelve.{solo && ' Se suman solos cuando una devolución deja el local en 0.'}</Ayuda>
      {!exclusivos.length && <div style={{ fontSize: 12, color: color.mut2, marginBottom: 6 }}>Ninguno.</div>}
      {exclusivos.map((pid) => (
        <div key={pid} style={FILA}>
          <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{nombreDe(pid)}</span>
          {puede && (
            <Button size="sm" variant="ghost" onClick={() => sacar(pid)}>
              Sacar
            </Button>
          )}
        </div>
      ))}
      {puede && (
        <>
          {candidatos.length > 0 && (
            <div style={{ margin: '6px 0' }}>
              <Button size="sm" variant="outline" onClick={() => sumar(candidatos)}>
                Agregar los que hoy están sólo en el depósito ({candidatos.length})
              </Button>
            </div>
          )}
          <input className="mo-input" value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar producto…" style={{ margin: '6px 0' }} />
          {encontrados.map(([pid, n]) => (
            <div key={pid} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, padding: '3px 8px' }}>
              <span style={{ flex: 1 }}>{n}</span>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  sumar([pid])
                  setBuscar('')
                }}
              >
                Agregar
              </Button>
            </div>
          ))}
        </>
      )}
    </>
  )
}

/** Los apagados de la reposición: en Stunned se apagan solos cuando una devolución deja el local en 0 (12-dic-2026). */
function SinReponer({ solo, apagados, nombreDe, puede, prender }: { solo: boolean; apagados: string[]; nombreDe: (pid: string) => string; puede: boolean; prender: (pid: string) => void }) {
  return (
    <>
      <Titulo>Sin reponer</Titulo>
      <Ayuda>{solo ? 'Se apagan solos cuando una devolución deja el local en 0, y no' : 'No'} se piden al depósito hasta que los vuelvas a reponer.</Ayuda>
      {!apagados.length && <div style={{ fontSize: 12, color: color.mut2, marginBottom: 6 }}>Ninguno.</div>}
      {apagados.map((pid) => (
        <div key={pid} style={FILA}>
          <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{nombreDe(pid)}</span>
          {puede && (
            <Button size="sm" variant="ghost" onClick={() => prender(pid)}>
              Volver a reponer
            </Button>
          )}
        </div>
      ))}
    </>
  )
}

/** Darío, 12-oct-2026: las bikinis a «todo a $5.000» van sin etiqueta de precio, y cada unidad con alarma. */
function SinPrecio({ cv, guardar, puede, productos, nombreDe }: PropsSec) {
  const [buscar, setBuscar] = useState('')
  const encontrados = buscar.trim().length >= 2 ? productos.filter(([pid, n]) => !cv.sinPrecio[pid] && n.toLowerCase().includes(buscar.trim().toLowerCase())) : []
  const set = (pids: string[], v: { hasta?: string; exhibe?: boolean } | null) => {
    const next = { ...cv.sinPrecio }
    // Se suma a lo que ya tenía: cambiar la fecha ⛔ le saca «la de exhibir» (y al revés).
    pids.forEach((pid) => (v ? (next[pid] = { ...next[pid], ...v }) : delete next[pid]))
    guardar({ ...cv, sinPrecio: next })
  }
  return (
    <>
      <Titulo>Sin etiqueta de precio</Titulo>
      <Ayuda>Al escanear, cada unidad se marca «con alarma, sin etiqueta de precio». Con «Exhibir con etiquetas», si el local está en 0 la primera va para exhibir (alarma y etiquetas).</Ayuda>
      {Object.keys(cv.sinPrecio).length > 1 && puede && (
        <div style={{ marginBottom: 6 }}>
          <Button size="sm" variant="ghost" onClick={() => set(Object.keys(cv.sinPrecio), null)}>
            Sacar todos ({Object.keys(cv.sinPrecio).length})
          </Button>
        </div>
      )}
      {Object.entries(cv.sinPrecio).map(([pid, m]) => (
        <div key={pid} style={FILA}>
          <span style={{ flex: '1 1 180px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{nombreDe(pid)}</span>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: color.mut }}>
            hasta
            <input type="date" defaultValue={m.hasta ?? ''} disabled={!puede} onChange={(e) => set([pid], { hasta: e.target.value || undefined })} style={{ padding: '2px 4px', border: `1px solid ${color.line2}`, borderRadius: 6 }} />
          </label>
          {/* 🩱 Las bikinis nuevas (Bruno 30-nov): todas con alarma y sin precio, salvo la de exhibir. */}
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: color.mut }}>
            <input type="checkbox" checked={!!m.exhibe} disabled={!puede} onChange={(e) => set([pid], { exhibe: e.target.checked || undefined })} />
            Exhibir con etiquetas
          </label>
          {puede && (
            <Button size="sm" variant="ghost" onClick={() => set([pid], null)}>
              Sacar
            </Button>
          )}
        </div>
      ))}
      {puede && (
        <>
          <input className="mo-input" value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar producto…" style={{ margin: '6px 0' }} />
          {encontrados.length > 1 && (
            <div style={{ padding: '3px 8px' }}>
              <Button
                size="sm"
                variant="solid"
                tone="brand"
                onClick={() => {
                  set(encontrados.map(([pid]) => pid), {})
                  setBuscar('')
                }}
              >
                Agregar los {encontrados.length}
              </Button>
            </div>
          )}
          {encontrados.slice(0, 40).map(([pid, n]) => (
            <div key={pid} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, padding: '3px 8px' }}>
              <span style={{ flex: 1 }}>{n}</span>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  set([pid], {})
                  setBuscar('')
                }}
              >
                Agregar
              </Button>
            </div>
          ))}
        </>
      )}
    </>
  )
}

/**
 * BDI › Productos (lo que era «Productos que no se reponen y categorías», Darío 12-oct-2026): los productos que no se reponen
 * (los respeta `porVentas.ts`), «En preparación» (Darío 6-dic) y las categorías a ignorar al agrupar (las lee Conteo, `catsOff`).
 */
function ProductosBdi({ inv, cfg, guardarCfg, puede, hoy }: { inv: RepoItem[]; cfg: RepoCfg; guardarCfg: (c: RepoCfg) => void; puede: boolean; hoy: string }) {
  const [buscar, setBuscar] = useState('')
  const catsDisp = useMemo(() => catsDisponibles(inv), [inv])
  const offSet = new Set((cfg.catsOff || []).map((s) => s.toLowerCase()))
  const toggleCatOff = (cat: string) => {
    const l = cat.toLowerCase()
    guardarCfg({ ...cfg, catsOff: offSet.has(l) ? cfg.catsOff.filter((x) => x.toLowerCase() !== l) : [...cfg.catsOff, cat] })
  }
  const toggleApagar = (pid: string) => guardarCfg({ ...cfg, apagados: cfg.apagados.includes(pid) ? cfg.apagados.filter((x) => x !== pid) : [...cfg.apagados, pid] })
  const productos = useMemo(() => {
    const m = new Map<string, { pid: string; name: string; local: number; dep: number }>()
    inv.forEach((it) => {
      const p = m.get(it.pid) ?? { pid: it.pid, name: it.name, local: 0, dep: 0 }
      p.local += it.local
      p.dep += it.deposito
      m.set(it.pid, p)
    })
    return [...m.values()].filter((p) => p.local + p.dep > 0).sort((a, b) => a.name.localeCompare(b.name, 'es'))
  }, [inv])
  const q = buscar.toLowerCase().trim()
  const apagados = productos.filter((p) => cfg.apagados.includes(p.pid))
  const prep = cfg.enPreparacion ?? {}
  const encontrados = q.length >= 2 ? productos.filter((p) => !cfg.apagados.includes(p.pid) && !prep[p.pid] && p.name.toLowerCase().includes(q)).slice(0, 30) : []
  const fila = (p: { pid: string; name: string; local: number; dep: number }, off: boolean) => (
    <div key={p.pid} style={{ ...FILA, flexWrap: 'nowrap', justifyContent: 'space-between' }}>
      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {p.name} <span style={{ color: color.mut2 }}>· Local {p.local} · Depósito {p.dep}</span>
      </span>
      {puede && (
        <span style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
          {!off && (
            <Button size="sm" variant="ghost" onClick={() => guardarCfg(ponerEnPreparacion(cfg, [{ pid: p.pid, nombre: p.name }], hoy))} title="Se está etiquetando: no va al local hasta «Listo para local»">
              En preparación
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => toggleApagar(p.pid)}>
            {off ? 'Volver a reponer' : 'No reponer'}
          </Button>
        </span>
      )}
    </div>
  )
  return (
    <>
      <Titulo>Productos</Titulo>
      <Rotulo>No se reponen</Rotulo>
      {apagados.length ? apagados.map((p) => fila(p, true)) : <div style={{ fontSize: 12, color: color.mut2, marginBottom: 6 }}>Ninguno.</div>}
      {puede && (
        <>
          <Rotulo>Se reponen</Rotulo>
          <input className="mo-input" value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar producto…" style={{ margin: '6px 0' }} />
          {encontrados.map((p) => fila(p, false))}
        </>
      )}
      {catsDisp.length > 0 && (
        <>
          <Rotulo>Categorías a ignorar al agrupar</Rotulo>
          <Ayuda>Para productos con varias categorías en Tienda Nube. Las de promoción ya se ignoran.</Ayuda>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {catsDisp.map((c) => {
              const off = offSet.has(c.toLowerCase())
              return (
                <button
                  key={c}
                  disabled={!puede}
                  onClick={() => toggleCatOff(c)}
                  style={{ height: 'auto', fontSize: 12, border: `1px solid ${off ? color.dangerBorder : color.successBorder}`, background: off ? color.dangerBg : color.successBg, color: off ? color.dangerInk : color.successInk, borderRadius: 14, padding: '3px 10px', cursor: puede ? 'pointer' : 'default', textDecoration: off ? 'line-through' : 'none' }}
                >
                  {c}
                </button>
              )
            })}
          </div>
        </>
      )}
    </>
  )
}
