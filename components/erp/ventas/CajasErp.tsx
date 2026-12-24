'use client'

/**
 * ERP › Ventas › Cajas, rediseño del 10-dic con el molde de Ventas (diseño aprobado: https://claude.ai/artifact/2jTKva1pNmNgMnMdaPTKUR;
 * palabras en AREBEN-COMUN §5, filas de Cajas del 10-dic): cada turno de la Caja (POS) del período, de SÓLO LECTURA salvo el
 * arqueo del sobre. Arriba, sólo Admin, «Caja abierta» con el «Efectivo en la caja» EN VIVO y «Diferencias del mes».
 * Pestañas Todas · Con diferencia · Por revisar · Verificadas. Clic ⇒ la caja en VENTANA (el efectivo y las formas de pago a
 * la izquierda; el sobre, la apertura y el cierre a la derecha). Abrir, contar y cerrar siguen en la Caja (POS).
 * Núcleo: `lib/erp/cajas.core.js`; servidor: `action=turnos` / `action=turno` de `api/_caja.js`.
 *
 * 🧾 ARQUEO DE CAJA (Bruno, 30-oct): cada cierre tiene el código de su sobre (impreso en el ticket del cierre, con barras).
 * En la barra de la lista, sólo Admin, «Código de la caja»: se escanea o se tipea y abre DIRECTO la revisión, en su propia
 * ventana («Revisar Caja Z-0105»). La Caja del local es UNA para Zattia y Stunned (un cajón): es lo único del ERP que ⛔ se
 * separa por línea (Bruno, 30-oct).
 * 🔑 Una diferencia del cierre de menos de $ 1.000 ⛔ es alerta (`UMBRAL_CAJA`): en gris, fuera de «Con diferencia».
 */

import { parsearMonto } from '@/lib/compromisos/core'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useSesion } from '@/components/SesionProvider'
import { Button, EmptyState, Input, MenuAcciones, MoneyText, Notice, Select, color, font, space, weight } from '@/components/ui'
import { Icono } from '@/components/ui/Icono'
import { ListaTrabajo, type MovilColumna, type OrdenLista } from '@/components/ui/ListaTrabajo'
import { PanelColumnas } from '@/components/ui/PanelColumnas'
import { DatoFicha, DatosFicha, FichaCostado } from '@/components/ui/FichaCostado'
import { BotonActualizar, ChipEstado, VistasLista, cuandoCorto } from '@/components/ui/PiezasLista'
import { arquearSobre, leerCajaAbierta, leerCajaDelSobre, leerTurnosCaja, recalcularCierre, type EfectivoCierre, type MarcaErp } from '@/lib/erp/cliente'
import { esAdmin } from '@/lib/permisos'
import { usePuedeErp } from '@/lib/erp/usePuedeErp'
import { billetesDe } from '@/lib/caja/conteo.core.js'
import {
  PERIODOS_CAJA, VISTAS_CAJA, alternarColumnaCaja, armarFilasCajas, billetesQueNoCoinciden, cajaDelCodigo, columnasCaja, contarVistasCaja, esAlerta, filtrarCaja, moverColumna,
  normalizarPrefsCaja, ordenarCaja, rangoCaja, responsableDe, resumenCaja,
} from '@/lib/erp/cajas.core.js'
import { guardarPrefsDeLista, leerPrefsDeLista } from '@/lib/erp/lista-prefs'
import { diaArgentino } from '@/lib/envios/portal.core.js'
import { conMesesAnteriores } from '@/lib/erp/meses.core.js'
import { useRolVisto } from '@/lib/erp/ver-como'
import { usePantallaAngosta } from '@/lib/movil'
import { Monto } from './ResumenVentas'

type FilaCaja = ReturnType<typeof armarFilasCajas>[number]
type Prefs = { orden: string[]; visibles: string[] }
type Recalculo = Awaited<ReturnType<typeof recalcularCierre>>

const ANCHO_SELECT: React.CSSProperties = { cursor: 'pointer', width: 'auto', flex: '0 0 auto' }
const COLUMNAS = columnasCaja()
/** 📱 Qué es cada columna en la tarjeta del celular; la que no está, `oculta`. */
const MOVIL: Record<string, MovilColumna> = { codigo: 'titulo', dif: 'dato', abrio: 'chico', arqueo: 'chico' }
/** La Caja del local es UNA para Zattia y Stunned (Bruno, 30-oct): ⛔ «Caja Zattia». */
const NOMBRE: Record<MarcaErp, string> = { bdi: 'Caja BDI', zattia: 'Caja del local' }
/** Se corrigió una venta de la caja cerrada y el ajuste falló (Bruno 24-dic). */
const AJUSTE = { sin: ['warning', 'Sin ajustar'] } as const
/** El sobre (Bruno 10-dic): Abierta · Por revisar · Verificado · Con diferencia. */
const SOBRE = { abierta: ['action', 'Abierta'], sin_recibir: ['warning', 'Por revisar'], lista: ['success', 'Verificado'], diferencia: ['danger', 'Con diferencia'] } as const
const GRILLA_REVISION: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'minmax(0, 1.3fr) minmax(0, .8fr) 72px auto', alignItems: 'center', gap: 10 }
const pesos = (n: number | null | undefined) => (n == null ? '' : `$ ${n.toLocaleString('es-AR', { maximumFractionDigits: 2 })}`)
/** La diferencia con signo: + sobra, − falta. */
const conSigno = (n: number) => `${n > 0 ? '+ ' : n < 0 ? '− ' : ''}$ ${Math.abs(n).toLocaleString('es-AR', { maximumFractionDigits: 2 })}`
const hora = (iso: string) => cuandoCorto(iso).slice(6)
const nombreCaja = (f: FilaCaja, marca: MarcaErp) => (f.codigo ? `Caja ${f.codigo}` : NOMBRE[marca])

/** La diferencia como se lee: «—» si dio justo; gris si es menos de $ 1.000; rojo si faltó, ámbar si sobró. */
function Diferencia({ n }: { n: number | null }) {
  if (!n) return <span style={{ color: color.mut2 }}>—</span>
  const alerta = esAlerta(n)
  return <span style={{ fontVariantNumeric: 'tabular-nums', fontWeight: alerta ? weight.semibold : undefined, color: !alerta ? color.mut : n < 0 ? 'var(--mo-danger-ink)' : 'var(--mo-warning-ink)' }}>{conSigno(n)}</span>
}

const renglon = (t: string, v: React.ReactNode, fuerte = false) => (
  <div key={t} style={{ display: 'flex', justifyContent: 'space-between', gap: space[2], padding: fuerte ? '8px 0 4px' : '4px 0', borderTop: fuerte ? `1px solid ${color.line}` : undefined, fontWeight: fuerte ? 700 : undefined }}>
    <span style={{ color: fuerte ? color.ink : color.mut }}>{t}</span><span style={{ fontVariantNumeric: 'tabular-nums' }}>{v}</span>
  </div>
)

function bajarCsv(filas: FilaCaja[], marca: MarcaErp) {
  const c = (x: unknown) => `"${String(x ?? '').replace(/"/g, '""')}"`
  const renglones = [['Nº de caja', 'Apertura', 'Cierre', 'Responsable', 'Ventas', 'Cambio inicial', 'Esperado', 'Contado', 'Diferencia', 'Nota', 'Sobre', 'Verificado', 'Nota del sobre'].map(c).join(';')]
  for (const f of filas) renglones.push([f.codigo ?? '', f.abiertoEn, f.cerradoEn ?? '', responsableDe(f), f.ventas ?? '', f.fondo, f.esperado ?? '', f.contado ?? '', f.diferencia ?? '', f.nota ?? '',
    SOBRE[f.sobreEstado][1], f.arqueo?.contado ?? '', f.arqueo?.nota ?? ''].map(c).join(';'))
  const url = URL.createObjectURL(new Blob(['﻿' + renglones.join('\r\n')], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `cajas-${marca}-${diaArgentino(Date.now())}.csv`
  a.click()
  URL.revokeObjectURL(url)
}

type Abierta = { clave: string; esperado: number | null; ventas: number | null; error: string | null }

export function CajasErp() {
  const { marca: delShell, perfil } = useSesion()
  const marca: MarcaErp = delShell === 'bdi' ? 'bdi' : 'zattia'
  const usuario = perfil?.name ?? null
  const rolVisto = useRolVisto()
  const admin = esAdmin(perfil) && !rolVisto
  const puedeErp = usePuedeErp(marca)
  const angosta = usePantallaAngosta()
  const lista = 'erp-cajas'
  const [periodo, setPeriodo] = useState('mes')
  // 🎯 Bruno 10-nov: «no veo como ir para atras en los meses» ⇒ los meses de antes, en el mismo selector (`meses.core.js`).
  const [periodos] = useState(() => conMesesAnteriores(PERIODOS_CAJA, diaArgentino(Date.now())))
  const [vista, setVista] = useState('todas')
  const [orden, setOrden] = useState<OrdenLista>(null)
  const [prefs, setPrefsState] = useState<Prefs>(() => normalizarPrefsCaja(typeof window === 'undefined' ? null : leerPrefsDeLista(lista, usuario)))
  const [datos, setDatos] = useState<{ clave: string; filas: FilaCaja[] } | null>(null)
  const [abierta, setAbierta] = useState<Abierta | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [ficha, setFicha] = useState<string | null>(null)
  /** La caja que se está revisando (su id): se abre la ventana de la revisión. `escaneada`: al cerrar, ⛔ vuelve a la caja. */
  const [revisar, setRevisar] = useState<{ id: string; escaneada: boolean } | null>(null)
  const [sucio, setSucio] = useState(false)
  const [preguntaSalir, setPreguntaSalir] = useState(false)
  const [vuelta, setVuelta] = useState(0)
  const [arqueoNo, setArqueoNo] = useState<string | null>(null)
  const [codigo, setCodigo] = useState('')
  const [buscando, setBuscando] = useState(false)
  /** La caja de un sobre de OTRO período (buscada por el código): se arquea igual, ⛔ entra a la lista. */
  const [suelta, setSuelta] = useState<FilaCaja | null>(null)
  /** «Recalcular» (en el ⋯): lo que cambiaría, de la caja abierta en la ventana. */
  const [recalculo, setRecalculo] = useState<{ id: string; vista: Recalculo | null; leyendo: boolean; error: string | null; guardado: boolean } | null>(null)

  const setPrefs = (p: Prefs) => { setPrefsState(p); guardarPrefsDeLista(lista, usuario, p) }

  const [hoy] = useState(() => diaArgentino(Date.now()))
  const rango = rangoCaja(periodo, hoy)
  const clave = `${marca}|${rango.desde}|${rango.hasta}|${vuelta}`
  useEffect(() => {
    let vivo = true
    leerTurnosCaja(marca, rango.desde, rango.hasta)
      .then((d) => { if (vivo) { setDatos({ clave, filas: armarFilasCajas(d.turnos, marca) }); setArqueoNo(d.arqueo && !d.arqueo.disponible ? d.arqueo.error ?? 'El arqueo de caja todavía no está disponible.' : null); setError(null) } })
      .catch((e) => { if (vivo) { setError(e instanceof Error ? e.message : 'No se pudieron leer las cajas.'); setDatos((x) => (x ? { ...x, clave } : x)) } })
    return () => { vivo = false }
  }, [marca, rango.desde, rango.hasta, clave])
  // El esperado de la caja abierta lo calcula la Caja en vivo (lee GN): por separado, para ⛔ demorar la lista.
  const claveAbierta = `${marca}|${vuelta}`
  useEffect(() => {
    let vivo = true
    leerCajaAbierta(marca)
      .then((d) => { if (vivo) setAbierta({ clave: claveAbierta, esperado: d.turno?.resumen?.efectivo?.esperado ?? null, ventas: d.turno?.resumen?.ventas ?? null, error: null }) })
      .catch((e) => { if (vivo) setAbierta({ clave: claveAbierta, esperado: null, ventas: null, error: e instanceof Error ? e.message : 'No se pudo leer la caja abierta.' }) })
    return () => { vivo = false }
  }, [marca, claveAbierta])
  const cargando = datos?.clave !== clave
  const enVivo = abierta?.clave === claveAbierta ? abierta : null

  const todas = useMemo(() => datos?.filas ?? [], [datos])
  const conteo = useMemo(() => contarVistasCaja(todas), [todas])
  const res = useMemo(() => resumenCaja(todas), [todas])
  const filas = useMemo(() => ordenarCaja(filtrarCaja(todas, vista), orden), [todas, vista, orden])
  const abiertaFila = todas.find((f) => f.abierta) ?? null
  const buscar = (id: string | null) => (id ? todas.find((f) => f.id === id) ?? (suelta?.id === id ? suelta : null) : null)
  const fichaFila = buscar(ficha)
  const revisada = admin && revisar ? buscar(revisar.id) : null

  /** Abrir una caja. Escaneada ⇒ directo a la revisión (Bruno, 30-oct), sin pasar por la caja. */
  function abrir(f: FilaCaja, escaneada = false) {
    setAviso(null)
    setRecalculo(null)
    if (escaneada && admin && !f.abierta && !arqueoNo) { setFicha(null); empezarRevision(f.id, true); return }
    setFicha(f.id)
  }
  function empezarRevision(id: string, escaneada: boolean) {
    setSucio(false)
    setPreguntaSalir(false)
    setRevisar({ id, escaneada })
  }
  /** Cerrar la revisión: con algo cargado pregunta «¿Salir sin guardar?» (Bruno 10-dic). */
  function cerrarRevision(forzar = false) {
    if (sucio && !forzar) { setPreguntaSalir(true); return }
    setRevisar(null)
    setSucio(false)
    setPreguntaSalir(false)
  }
  async function abrirSobre() {
    const t = codigo.trim()
    if (!t) return
    const enLista = cajaDelCodigo(todas, t, marca)
    if (enLista) { abrir(enLista, true); setCodigo(''); return }
    setBuscando(true)
    try {
      const r = await leerCajaDelSobre(marca, t)
      const [f] = armarFilasCajas([r.turno], marca)
      setSuelta(f)
      abrir(f, true)
      setCodigo('')
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se encontró la caja de ese sobre.')
    } finally {
      setBuscando(false)
    }
  }
  /** Lo que vuelve del arqueo reemplaza la fila (en la lista o la suelta): ⛔ hace falta releer todo. */
  function alArquear(turno: Record<string, unknown>) {
    const [f] = armarFilasCajas([turno], marca)
    setDatos((d) => (d ? { ...d, filas: d.filas.map((x) => (x.id === f.id ? f : x)) } : d))
    setSuelta((x) => (x?.id === f.id ? f : x))
    setRevisar(null)
    setSucio(false)
    setFicha(null)
    if (f.sobreEstado === 'lista') setAviso(`${nombreCaja(f, marca)} verificada.`)
  }
  async function correrRecalculo(f: FilaCaja, guardar: boolean) {
    setRecalculo((r) => ({ id: f.id, vista: r?.id === f.id ? r.vista : null, leyendo: true, error: null, guardado: false }))
    try {
      const r = await recalcularCierre(marca, { id: f.id, guardar })
      if (guardar && r.turno) {
        const [nueva] = armarFilasCajas([r.turno], marca)
        setDatos((d) => (d ? { ...d, filas: d.filas.map((x) => (x.id === nueva.id ? nueva : x)) } : d))
        setSuelta((x) => (x?.id === nueva.id ? nueva : x))
        setRecalculo({ id: f.id, vista: null, leyendo: false, error: null, guardado: true })
      } else setRecalculo({ id: f.id, vista: r, leyendo: false, error: null, guardado: false })
    } catch (e) {
      setRecalculo({ id: f.id, vista: null, leyendo: false, error: e instanceof Error ? e.message : 'No se pudo recalcular.', guardado: false })
    }
  }

  const columnas = (angosta ? prefs.orden : prefs.visibles).map((k) => {
    const [titulo, normal, ordena] = COLUMNAS[k]
    const ancho = k === 'dif' && filas.some((f) => f.sinAjustar) ? '200px' : normal // entra «Sin ajustar» al lado del importe
    return { key: k, titulo, ancho, ordena, derecha: ['ventas', 'esp', 'cont', 'dif', 'fondo'].includes(k), movil: MOVIL[k] ?? 'oculta' }
  })
  const plata = (n: number | null) => (n == null ? <span style={{ color: color.mut2 }}>—</span> : <MoneyText value={n} />)

  const celda = (f: FilaCaja, k: string): React.ReactNode => {
    if (k === 'codigo') return f.codigo ? <b style={{ color: color.ink, fontVariantNumeric: 'tabular-nums' }}>{f.codigo}</b> : <span style={{ color: color.mut2 }}>—</span>
    if (k === 'abrio') return <span style={{ color: color.ink2 }}>{cuandoCorto(f.abiertoEn)}</span>
    if (k === 'cerro') return f.cerradoEn ? <span style={{ color: color.ink2 }}>{cuandoCorto(f.cerradoEn)}</span> : <span style={{ color: color.mut2 }}>—</span>
    if (k === 'quien') return <span style={{ color: color.ink2 }} title={responsableDe(f)}>{responsableDe(f)}</span>
    if (k === 'ventas') return f.ventas == null ? <span style={{ color: color.mut2 }}>—</span> : <span>{f.ventas}</span>
    if (k === 'esp') return plata(f.esperado)
    if (k === 'cont') return plata(f.contado)
    if (k === 'dif') return f.sinAjustar ? <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><ChipEstado mapa={AJUSTE} k="sin" /><Diferencia n={f.diferencia} /></span> : <Diferencia n={f.diferencia} />
    if (k === 'fondo') return plata(f.fondo)
    if (k === 'nota') return <span title={f.nota ?? undefined} style={{ color: f.nota ? color.ink2 : color.mut2 }}>{f.nota ?? '—'}</span>
    if (k === 'arqueo') return <ChipEstado mapa={SOBRE} k={f.sobreEstado} />
    return null
  }

  const verRecalculo = recalculo && fichaFila && recalculo.id === fichaFila.id ? recalculo : null
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: space[4] }}>
      {error && <Notice tone="danger" onClose={() => setError(null)}>{error}</Notice>}
      {aviso && <Notice tone="success" onClose={() => setAviso(null)}>{aviso}</Notice>}
      {admin && arqueoNo && <Notice tone="warning">{arqueoNo}</Notice>}

      {admin && (
        <section aria-label="Caja abierta" style={{ display: 'flex', flexWrap: 'wrap', gap: '16px 24px', padding: '18px 22px', borderRadius: 16, background: color.surface, border: `1px solid ${color.line}`, color: color.ink }}>
          <div style={{ flex: '1.4 1 260px', display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
            <div style={{ fontSize: font.sm, fontWeight: weight.medium, color: color.mut }}>
              Caja abierta{abiertaFila ? ` · ${hora(abiertaFila.abiertoEn)} · ${abiertaFila.abiertoPor ?? '—'}` : ''}
            </div>
            {abiertaFila && enVivo?.esperado != null ? <Monto valor={enVivo.esperado} size={30} /> : <b style={{ fontSize: 30 }}>{abiertaFila && !enVivo ? '…' : '—'}</b>}
            <div style={{ fontSize: font.sm, color: color.mut }}>
              Efectivo en la caja{abiertaFila && enVivo?.ventas != null ? ` · ${enVivo.ventas} ${enVivo.ventas === 1 ? 'venta' : 'ventas'}` : ''}
            </div>
          </div>
          <div style={{ flex: '1 1 200px', display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0, borderLeft: angosta ? undefined : `1px solid ${color.line}`, paddingLeft: angosta ? 0 : 22 }}>
            <div style={{ fontSize: font.sm, fontWeight: weight.medium, color: color.mut }}>Diferencias del mes</div>
            <b style={{ fontSize: 24, fontVariantNumeric: 'tabular-nums', color: res.diferencia < 0 ? 'var(--mo-danger-ink)' : res.diferencia > 0 ? 'var(--mo-warning-ink)' : color.ink }}>{res.conDiferencia ? conSigno(res.diferencia) : '—'}</b>
            <div style={{ fontSize: font.sm, color: color.mut }}>
              <b style={{ color: color.ink }}>{res.conDiferencia}</b> de {res.cierres} {res.cierres === 1 ? 'cierre' : 'cierres'}{res.codigos.length ? ` · ${res.codigos.length === 1 ? 'la ' : ''}${res.codigos.join(', ')}` : ''}
            </div>
          </div>
        </section>
      )}

      <div style={{ background: color.surface, border: `1px solid ${color.line}`, borderRadius: 14, overflow: 'hidden' }}>
        <VistasLista vistas={VISTAS_CAJA} valor={vista} conteo={conteo} onCambio={setVista} />
        <div style={{ display: 'flex', gap: space[2], flexWrap: 'wrap', alignItems: 'center', padding: 12 }}>
          {admin && !arqueoNo && (
            <form onSubmit={(e) => { e.preventDefault(); void abrirSobre() }} style={{ display: 'flex', gap: space[2], alignItems: 'center', flex: '1 1 280px' }}>
              <Input id="erp-cajas-sobre" aria-label="Código de la caja" placeholder="Código de la caja" value={codigo}
                onChange={(e) => setCodigo(e.target.value)} style={{ maxWidth: 260 }} autoComplete="off" />
              <Button type="submit" variant="solid" tone="brand" disabled={!codigo.trim() || buscando}>{buscando ? 'Buscando…' : 'Revisar'}</Button>
            </form>
          )}
          <Select aria-label="Período" style={ANCHO_SELECT} value={periodo} onChange={(e) => setPeriodo(e.target.value)}>
            {periodos.map(([k, t]) => <option key={k} value={k}>{t}</option>)}
          </Select>
          {!angosta && <PanelColumnas
            columnas={prefs.orden.map((k) => ({ key: k, titulo: COLUMNAS[k][0], visible: prefs.visibles.includes(k), fija: COLUMNAS[k][3] }))}
            onAlternar={(k) => setPrefs(alternarColumnaCaja(prefs, k))}
            onMover={(k, d) => setPrefs(moverColumna(prefs, k, d))}
            onRestablecer={() => setPrefs({ ...normalizarPrefsCaja(null) })}
          />}
          <BotonActualizar cargando={cargando} onClick={() => setVuelta((n) => n + 1)} />
          <span style={{ flex: '1 1 0' }} />
          <Button variant="outline" disabled={!filas.length} onClick={() => bajarCsv(filas, marca)}>Exportar</Button>
        </div>
        <ListaTrabajo
          columnas={columnas} filas={filas} claveDe={(f) => f.id} celda={celda} orden={orden} onOrden={setOrden}
          activa={fichaFila?.id ?? null} onAbrir={(f) => abrir(f)} etiquetaFila={(f) => (f.codigo ? `la caja ${f.codigo}` : `la caja del ${cuandoCorto(f.abiertoEn)}`)}
          vacio={!cargando && datos ? <div style={{ padding: space[6] }}><EmptyState title="No hubo cajas en el período." /></div> : null}
        />
        <div style={{ padding: '8px 16px', fontSize: font.sm, color: color.mut, borderTop: `1px solid ${color.bg2}` }}>
          {cargando && !datos ? 'Leyendo…' : `${filas.length.toLocaleString('es-AR')} de ${todas.length.toLocaleString('es-AR')}`}
        </div>
      </div>

      <FichaCostado abierta={!!fichaFila && !revisada} ventana onCerrar={() => { setFicha(null); setRecalculo(null) }} etiqueta="Ficha de la caja"
        titulo={fichaFila ? `${nombreCaja(fichaFila, marca)} · ${cuandoCorto(fichaFila.abiertoEn)}` : ''}
        // «Revisar» y el ⋯ en la línea del título (Bruno 10-dic: le molestaba la franja de arriba sólo para ellos).
        acciones={fichaFila && admin && !fichaFila.abierta && !arqueoNo ? (
          <>
            <Button variant="solid" tone="brand" disabled={fichaFila.sobre == null} onClick={() => empezarRevision(fichaFila.id, false)}>{fichaFila.arqueo ? 'Revisar de nuevo' : 'Revisar'}</Button>
            <MenuAcciones etiqueta={`Más acciones de ${nombreCaja(fichaFila, marca)}`} vertical
              acciones={[{ key: 'recalcular', label: 'Recalcular', icono: 'actualizar', onClick: () => void correrRecalculo(fichaFila, false), disabled: !!verRecalculo?.leyendo }]} />
          </>
        ) : undefined}>
        {fichaFila && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: space[4] }}>
            {fichaFila.sinAjustar && !verRecalculo && (
              <Notice tone="warning">
                Sin ajustar: se corrigió {fichaFila.sinAjustar.ventas.map((n) => `la venta #${n}`).join(' y ')} y el cierre quedó como estaba.{' '}
                {puedeErp('corregir-medio') && <Button variant="outline" onClick={() => void correrRecalculo(fichaFila, false)}>Ajustar</Button>}
              </Notice>
            )}
            {verRecalculo && <Recalculado r={verRecalculo} onGuardar={() => void correrRecalculo(fichaFila, true)} onCancelar={() => setRecalculo(null)} />}
            <div style={{ display: 'grid', gridTemplateColumns: angosta ? 'minmax(0, 1fr)' : 'minmax(0, 1fr) minmax(0, 1fr)', gap: space[6] }}>
              <section>
                <h3 style={{ margin: '0 0 8px', fontSize: font.md }}>El efectivo</h3>
                {fichaFila.efectivo ? (
                  <>
                    {([['Cambio inicial', fichaFila.efectivo.fondo], ['Ventas en efectivo', fichaFila.efectivo.cobrado], ['Esperando transferencia', fichaFila.efectivo.deEspera], ['Cobrado en el sistema anterior', fichaFila.efectivo.cobradoGN], ['Tienda Nube', fichaFila.efectivo.cobradoERP ?? 0], ['Ingresos', fichaFila.efectivo.aportes], ['Salidas', -fichaFila.efectivo.salidas]] as Array<[string, number]>)
                      .filter(([, n]) => n).map(([t, n]) => renglon(t, <MoneyText value={n} />))}
                    {renglon('Esperado', <MoneyText value={fichaFila.efectivo.esperado} />, true)}
                    {fichaFila.contado != null && renglon('Contado', <MoneyText value={fichaFila.contado} />)}
                    {fichaFila.diferencia != null && renglon('Diferencia', <Diferencia n={fichaFila.diferencia} />)}
                  </>
                ) : <span style={{ color: color.mut }}>{fichaFila.abierta ? 'Caja abierta.' : 'Sin detalle del efectivo.'}</span>}
                {fichaFila.porForma.length > 0 && (
                  <>
                    <h3 style={{ margin: '18px 0 8px', fontSize: font.md }}>Formas de pago</h3>
                    {fichaFila.porForma.map((x, i) => <div key={i}>{renglon(`${x.nombre} · ${x.cobros} ${x.cobros === 1 ? 'cobro' : 'cobros'}`, <MoneyText value={x.monto} />)}</div>)}
                  </>
                )}
              </section>
              <section style={{ display: 'flex', flexDirection: 'column', gap: space[4] }}>
                {!fichaFila.abierta && !arqueoNo && <SobreDeLaCaja f={fichaFila} marca={marca} />}
                <DatosFicha>
                  <DatoFicha titulo="Apertura">{cuandoCorto(fichaFila.abiertoEn)} · {fichaFila.abiertoPor ?? '—'}</DatoFicha>
                  <DatoFicha titulo="Cierre">{fichaFila.cerradoEn ? `${cuandoCorto(fichaFila.cerradoEn)} · ${fichaFila.cerradoPor ?? '—'}` : 'Todavía abierta'}</DatoFicha>
                  <DatoFicha titulo="Ventas">{fichaFila.ventas ?? '—'}{fichaFila.total != null ? ` · ${pesos(fichaFila.total)}` : ''}</DatoFicha>
                  <DatoFicha titulo="Diferencia"><Diferencia n={fichaFila.diferencia} /></DatoFicha>
                </DatosFicha>
                {fichaFila.nota && <DatoFicha titulo="Nota">{fichaFila.nota}</DatoFicha>}
                {fichaFila.recalculado && (
                  <span style={{ color: color.mut, fontSize: font.sm }}>Recalculado · {fichaFila.recalculado.por ?? '—'} · {cuandoCorto(fichaFila.recalculado.en)} · esperado {pesos(fichaFila.recalculado.antes.esperado)} → {pesos(fichaFila.recalculado.despues.esperado)}</span>
                )}
              </section>
            </div>
          </div>
        )}
      </FichaCostado>

      <FichaCostado abierta={!!revisada} ventana onCerrar={() => cerrarRevision()} etiqueta="Revisión de la caja" titulo={revisada ? `Revisar ${nombreCaja(revisada, marca)}` : ''}>
        {revisada && (
          <RevisionDeLaCaja key={revisada.id} f={revisada} marca={marca} onGuardado={alArquear} onSucio={setSucio}
            preguntaSalir={preguntaSalir} onSalir={() => { const volver = !revisar?.escaneada; cerrarRevision(true); if (!volver) setFicha(null) }} onVolver={() => setPreguntaSalir(false)} />
        )}
      </FichaCostado>
    </div>
  )
}

/** El sobre, a la derecha de la ventana: lo esperado, lo verificado, los billetes que ⛔ coincidieron, quién y cuándo. */
function SobreDeLaCaja({ f, marca }: { f: FilaCaja; marca: MarcaErp }) {
  const a = f.arqueo
  const malos = a?.billetes || a?.esperados ? billetesQueNoCoinciden(a.esperados ?? {}, a.billetes ?? {}) : []
  return (
    <div style={{ border: `1px solid ${color.line}`, borderRadius: 12, padding: space[3], display: 'flex', flexDirection: 'column', gap: space[1] }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: space[2] }}>
        <b style={{ fontSize: font.md }}>{nombreCaja(f, marca)}</b>
        <ChipEstado mapa={SOBRE} k={f.sobreEstado} />
      </div>
      {renglon('Esperado', f.sobre == null ? '—' : <MoneyText value={f.sobre} />)}
      {a && (
        <>
          {renglon('Verificado', <MoneyText value={a.contado} />)}
          {malos.map((m) => (
            <div key={m.valor} style={{ display: 'flex', justifyContent: 'space-between', gap: space[2] }}>
              <span>{pesos(m.valor)} · {m.verificado} de {m.esperado}</span>
              <b style={{ color: m.verificado < m.esperado ? 'var(--mo-danger-ink)' : 'var(--mo-warning-ink)' }}>{conSigno((m.verificado - m.esperado) * m.valor)}</b>
            </div>
          ))}
          {!malos.length && a.diferencia !== 0 && renglon('Diferencia', conSigno(a.diferencia), true)}
          <div style={{ color: color.mut, fontSize: font.sm }}>{a.por ?? '—'} · {cuandoCorto(a.en)}{a.nota ? ` · «${a.nota}»` : ''}</div>
        </>
      )}
    </div>
  )
}

/** Los renglones del efectivo que se comparan al recalcular (los mismos de «El efectivo»). */
const RENGLONES_EFECTIVO: Array<[string, (e: EfectivoCierre) => number]> = [
  ['Ventas en efectivo', (e) => e.cobrado], ['Esperando transferencia', (e) => e.deEspera], ['Cobrado en el sistema anterior', (e) => e.cobradoGN],
  ['Tienda Nube', (e) => e.cobradoERP ?? 0], ['Ingresos', (e) => e.aportes], ['Salidas', (e) => -e.salidas],
]

/**
 * 🔄 RECALCULAR (Bruno, 31-oct; en el ⋯ desde el 10-dic): una venta corregida después de cerrar (el medio de un pedido web,
 * una anulada en Gestión Nube) deja la caja con una diferencia que ya no es. Muestra qué cambia con lo de hoy y «Guardar» lo
 * escribe. Lo contado y el sobre ⛔ cambian; lo anterior queda anotado.
 */
function Recalculado({ r, onGuardar, onCancelar }: {
  r: { vista: Recalculo | null; leyendo: boolean; error: string | null; guardado: boolean }; onGuardar: () => void; onCancelar: () => void
}) {
  const v = r.vista
  const cambios = v && v.efectivoAntes ? RENGLONES_EFECTIVO.map(([t, de]) => [t, de(v.efectivoAntes!), de(v.efectivoDespues)] as const).filter(([, a, d]) => a !== d) : []
  const fila = (t: string, a: number, d: number, fuerte = false, fmt: (n: number) => string = pesos) => (
    <div key={t} style={{ display: 'flex', justifyContent: 'space-between', gap: space[2], padding: '4px 0', fontWeight: fuerte ? 700 : undefined }}>
      <span style={{ color: fuerte ? undefined : color.mut }}>{t}</span><span>{fmt(a)} → {fmt(d)}</span>
    </div>
  )
  if (r.guardado) return <Notice tone="success" onClose={onCancelar}>Cierre recalculado.</Notice>
  if (r.error) return <Notice tone="danger" onClose={onCancelar}>{r.error}</Notice>
  if (!v) return <span style={{ color: color.mut }}>Recalculando…</span>
  if (!v.cambia) return <Notice tone="neutral" onClose={onCancelar}>El cierre ya está al día: no hay nada que recalcular.</Notice>
  return (
    <div style={{ border: `1px solid ${color.line}`, borderRadius: 12, padding: space[3], display: 'flex', flexDirection: 'column', gap: space[1] }}>
      <h3 style={{ margin: '0 0 4px', fontSize: font.md }}>Recalculado</h3>
      {cambios.map(([t, a, d]) => fila(t, a, d))}
      {fila('Esperado', v.antes.esperado, v.despues.esperado, true)}
      {fila('Diferencia', v.antes.diferencia, v.despues.diferencia, true, (n) => (n ? conSigno(n) : '$ 0'))}
      <span style={{ color: color.mut, fontSize: font.sm }}>Lo contado y el sobre quedan como están.</span>
      <div style={{ display: 'flex', gap: space[2], marginTop: space[2] }}>
        <Button variant="solid" tone="brand" disabled={r.leyendo} onClick={onGuardar}>{r.leyendo ? 'Guardando…' : 'Guardar'}</Button>
        <Button variant="ghost" disabled={r.leyendo} onClick={onCancelar}>Cancelar</Button>
      </div>
    </div>
  )
}

/** Un renglón de la revisión: el billete (o el monto, sin conteo de billetes) y cuánto se tiene que verificar. */
type RenglonRevision = { clave: string; valor: number | null; esperado: number }

/**
 * 🧾 LA REVISIÓN DE LA CAJA (Bruno, 30-oct; rediseño 10-dic), en su propia ventana: cada billete con lo esperado, se carga lo
 * verificado a mano o con el ✓ («Coincide»). Arriba, la tilda «Todo verificado» carga cada billete con lo esperado y ⛔ guarda:
 * se ve el total y se aprieta «Guardar»; si un billete ⛔ da, la tilda se destilda sola. El ✓ ⛔ mueve el foco; Enter en el
 * campo pasa al siguiente y ⛔ guarda nunca (la pistola manda Enter). Si alguno ⛔ coincide, la «Nota» es obligatoria.
 * Con algo cargado, cerrar pregunta «¿Salir sin guardar?». Sin conteo de billetes en el cierre, un solo renglón con el monto.
 */
function RevisionDeLaCaja({ f, marca, onGuardado, onSucio, preguntaSalir, onSalir, onVolver }: {
  f: FilaCaja; marca: MarcaErp; onGuardado: (t: Record<string, unknown>) => void; onSucio: (s: boolean) => void
  preguntaSalir: boolean; onSalir: () => void; onVolver: () => void
}) {
  const porBillete = !!f.billetesSobre?.length
  const base: RenglonRevision[] = porBillete
    ? (f.billetesSobre ?? []).map((b) => ({ clave: String(b.valor), valor: b.valor, esperado: b.esperado }))
    : [{ clave: 'monto', valor: null, esperado: f.sobre ?? 0 }]
  const [extras, setExtras] = useState<number[]>([])
  const renglones = [...base, ...extras.map((v) => ({ clave: String(v), valor: v, esperado: 0 }))]
  const anterior = f.arqueo?.billetes
  const [valores, setValoresState] = useState<Record<string, string>>({})
  const [nota, setNota] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const caja = useRef<HTMLDivElement>(null)
  const libres = porBillete ? billetesDe().filter((v) => !renglones.some((r) => r.valor === v)).sort((a, b) => b - a) : []
  const setValores = (fn: (v: Record<string, string>) => Record<string, string>) => {
    setValoresState((v) => {
      const n = fn(v)
      onSucio(Object.values(n).some((x) => x.trim() !== ''))
      return n
    })
  }
  const esperadoTexto = (r: RenglonRevision) => (r.valor == null ? String(r.esperado).replace('.', ',') : String(r.esperado))

  const leer = (r: RenglonRevision): number | null => {
    const t = (valores[r.clave] ?? '').trim()
    if (!t) return null
    const n = r.valor == null ? parsearMonto(t) : Number(t)
    return Number.isFinite(n) && n >= 0 && (r.valor == null || Number.isInteger(n)) ? n : null
  }
  const hechos = renglones.filter((r) => leer(r) != null).length
  const completo = hechos === renglones.length
  const verificado = renglones.reduce((s, r) => s + (leer(r) ?? 0) * (r.valor ?? 1), 0)
  const conDif = renglones.some((r) => { const n = leer(r); return n != null && Math.abs(n - r.esperado) > 0.005 })
  const esperado = f.sobre ?? 0
  const todoVerificado = completo && !conDif

  async function guardar() {
    setGuardando(true)
    try {
      const verificados = porBillete ? Object.fromEntries(renglones.map((r) => [String(r.valor), leer(r) ?? 0])) : undefined
      const r = await arquearSobre(marca, { id: f.id, ...(verificados ? { verificados } : { contado: verificado }), nota: conDif ? nota.trim() : null, corregir: !!f.arqueo })
      onGuardado(r.turno)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar la revisión.')
      setGuardando(false)
    }
  }
  const siguiente = (i: number) => caja.current?.querySelectorAll<HTMLInputElement>('input[data-renglon]')[i + 1]?.focus()

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: space[3], maxWidth: 640, width: '100%', margin: '0 auto' }}>
      <label style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '14px 16px', border: '1.5px solid var(--mo-brand-border, #c7d2fe)', background: 'var(--mo-brand-bg)', borderRadius: 12, cursor: 'pointer', fontWeight: weight.semibold, fontSize: 15 }}>
        <input type="checkbox" checked={todoVerificado} style={{ width: 22, height: 22, accentColor: 'var(--mo-brand-solid)' }}
          onChange={(e) => { const si = e.target.checked; setValores(() => (si ? Object.fromEntries(renglones.map((r) => [r.clave, esperadoTexto(r)])) : {})) }} />
        Todo verificado
      </label>
      {anterior && <span style={{ color: color.mut, fontSize: font.sm }}>Corrigiendo la revisión de {f.arqueo?.por ?? '—'} · {cuandoCorto(f.arqueo?.en ?? '')}</span>}
      <div ref={caja} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div style={{ ...GRILLA_REVISION, padding: '0 10px' }}>
          {[porBillete ? 'Denominación' : '', 'Esperado', 'Verificado', ''].map((t, i) => <span key={i} style={{ fontSize: font.sm, fontWeight: weight.semibold, color: color.mut, textAlign: i === 1 || i === 2 ? 'center' : undefined }}>{t}</span>)}
        </div>
        {renglones.map((r, i) => {
          const n = leer(r)
          const estado = n == null ? null : Math.abs(n - r.esperado) > 0.005 ? 'dif' : 'ok'
          const d = n == null ? 0 : n - r.esperado
          return (
            <div key={r.clave} style={{ ...GRILLA_REVISION, padding: '8px 10px', borderRadius: 10, border: `1px solid ${estado === 'ok' ? color.successBorder : estado === 'dif' ? color.warningBorder : color.line}`, background: estado === 'ok' ? color.successBg : estado === 'dif' ? color.warningBg : undefined }}>
              <b style={{ fontVariantNumeric: 'tabular-nums' }}>{r.valor == null ? 'Monto' : pesos(r.valor)}</b>
              <span style={{ textAlign: 'center', color: color.mut, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{r.valor == null ? pesos(r.esperado) : r.esperado}</span>
              <Input data-renglon aria-label={r.valor == null ? 'Verificado del monto' : `Verificado de ${pesos(r.valor)}`} inputMode={r.valor == null ? 'decimal' : 'numeric'} autoComplete="off"
                value={valores[r.clave] ?? ''} onChange={(e) => { const t = e.target.value; setValores((v) => ({ ...v, [r.clave]: t })) }}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); siguiente(i) } }}
                style={{ textAlign: 'center', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }} />
              <Button variant={estado === 'ok' ? 'solid' : 'outline'} tone={estado === 'ok' ? 'success' : 'neutral'} aria-label="Coincide" title="Coincide"
                onClick={() => setValores((v) => ({ ...v, [r.clave]: esperadoTexto(r) }))}
                style={{ width: 38, padding: 0, justifyContent: 'center' }}><Icono nombre="check" size={18} /></Button>
              {estado === 'dif' && (
                <span style={{ gridColumn: '1 / -1', fontSize: font.sm, fontWeight: 600, color: 'var(--mo-warning-ink)', fontVariantNumeric: 'tabular-nums' }}>
                  {r.valor == null ? conSigno(d) : `${d > 0 ? '+' : '−'}${Math.abs(d)} · ${conSigno(d * r.valor)}`}
                </span>
              )}
            </div>
          )
        })}
      </div>
      {libres.length > 0 && (
        <Select aria-label="Otro billete" value="" style={{ cursor: 'pointer', width: 'auto', alignSelf: 'flex-start' }}
          onChange={(e) => { const v = Number(e.target.value); if (v) setExtras((x) => [...x, v]) }}>
          <option value="">+ Otro billete</option>
          {libres.map((v) => <option key={v} value={v}>{pesos(v)}</option>)}
        </Select>
      )}
      <div style={{ borderTop: `1px solid ${color.line}`, paddingTop: space[3], display: 'flex', flexDirection: 'column', gap: space[2] }}>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}><span style={{ color: color.mut }}>Esperado</span><MoneyText value={esperado} /></div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}><span>Verificado</span><MoneyText value={verificado} /></div>
        <div style={{ textAlign: 'center', fontSize: font.sm, color: completo && conDif ? 'var(--mo-warning-ink)' : color.mut, fontWeight: completo ? weight.semibold : undefined, fontVariantNumeric: 'tabular-nums' }}>
          {!completo ? `${hechos} de ${renglones.length}` : conDif ? `Con diferencia · ${conSigno(verificado - esperado)}` : 'Verificado'}
        </div>
        {completo && conDif && <Input aria-label="Nota" placeholder="Nota" value={nota} onChange={(e) => setNota(e.target.value)} />}
        {error && <Notice tone="danger" onClose={() => setError(null)}>{error}</Notice>}
        {preguntaSalir && (
          <div role="alertdialog" aria-label="¿Salir sin guardar?" style={{ display: 'flex', alignItems: 'center', gap: space[2], flexWrap: 'wrap', padding: '10px 12px', borderRadius: 10, background: color.warningBg }}>
            <span style={{ marginRight: 'auto' }}>¿Salir sin guardar?</span>
            <Button variant="outline" onClick={onSalir}>Salir</Button>
            <Button variant="solid" tone="brand" onClick={onVolver}>Volver</Button>
          </div>
        )}
        <Button variant="solid" tone="brand" fullWidth disabled={guardando || !completo || (conDif && !nota.trim())} onClick={() => void guardar()}>
          {guardando ? 'Guardando…' : 'Guardar'}
        </Button>
      </div>
    </div>
  )
}
