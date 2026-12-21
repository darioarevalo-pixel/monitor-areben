'use client'

/**
 * Una solicitud con la forma del POS (prototipo https://claude.ai/artifact/FGRbnZ8rGw4UxqbMAXS87S): pasos Pendiente →
 * Preparada → Cerrada, el campo grande del lector, un bloque por lado y el resumen fijo con el botón principal.
 *
 * - Lo escaneado vive en una copia de trabajo que se guarda sola (`useAutosave`, el de siempre) y se MEZCLA con la base
 *   (`mezclarConteos`): el Local y el Depósito pueden preparar a la vez sin pisarse.
 * - Lo demás (cerrar un lado con su salida, agregar, cambiar, sacar, cerrar la recepción) es una acción sobre la solicitud
 *   re-leída (`useAccionesPos`).
 * - Las reglas son de `lib/sesionfotos/pos.ts`: acá ⛔ se reescribe ninguna.
 */

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  agregarProducto, bloqueoRenglon, cambiarCantidadPos, cerrarRecepcion, destinoPara, enSalida, escanearPrep, escanearRec, estadoLado,
  estadoPara, estadoPos, hayRecepcion, ajustarPrep, ladoDe, ladosConItems, PALABRAS, paraFaltantes, porRecibir,
  puedeEliminar, recibirUno, reiniciarRecepcion, resumenCierre, sacarPos, sacarRecibido, sinDevolver, topePrep,
  type QuienPos, type SolicitudPos,
} from '@/lib/sesionfotos/pos'
import { destinoDe } from '@/lib/sesionfotos/pos.core.js'
import { buscarProductos } from '@/lib/sesionfotos/draft'
import { itemDeVariante } from '@/lib/sesionfotos/core'
import { MOTIVOS_CAMBIO, type ItemSolicitud, type Origen } from '@/lib/sesionfotos/tipos'
import { clasificarRespaldos, eliminarRespaldo, type Respaldo } from '@/lib/sesionfotos/respaldo'
import { imprimirTicket80 } from '@/lib/sesionfotos/ticket'
import { reporteFaltantesPDF, reportePDF, textoReporteFaltantes } from '@/lib/sesionfotos/pdf'
import type { Variante } from '@/lib/etl/tipos'
import { etiquetaDeItem } from '@/lib/sesionfotos/etiqueta'
import type { VarianteEti } from '@/lib/etiquetas/tipos'
import { buildEtiquetasPdf, imprimirPdf } from '@/lib/etiquetas/pdf'
import { BarraRepo } from '@/components/reposicion/partes'
import { Modal, color, useConfirmar, useToast } from '@/components/ui'
import { AvisoGuardado, unaSola, useAutosave } from '../autosave'
import type { AccionesPos } from './useAccionesPos'
import { abrirBases, accionSobre, anotarBase, guardarConteos } from './guardado'
import { FotoProducto } from '@/components/reposicion/partes'
import { ahora, BotonGrande, CampoEscaneo, CartelRojo, COLOR_ESTADO, cuando, Etiqueta, IconoImpresora, IconoInfo, LADO, PastillaLado, Segmento, sonar, type FotoDe, type Tono } from './partes'

type Modo = 'preparar' | 'recibir'
const ORDEN = [
  ['pendiente', PALABRAS.pendiente],
  ['preparada', PALABRAS.preparada],
  ['cerrada', PALABRAS.cerrada],
] as const

const salidasTxt = (s: SolicitudPos, o: Origen) =>
  ladoDe(s, o)
    .salidas.flatMap((t) => t.docs.map((d) => `S-${d.numero ?? '?'}`))
    .join(' · ')
const detLado = (s: SolicitudPos, o: Origen) => {
  const l = ladoDe(s, o)
  return [salidasTxt(s, o), [l.por, cuando(l.ts)].filter(Boolean).join(' ')].filter(Boolean).join(' · ')
}

export function SolicitudPos({
  s0,
  quien,
  usuario,
  linea,
  mapaBc,
  catalogoListo,
  variantes,
  prioridad,
  puedeEditarMotivo,
  puedeSacar,
  modoInicial,
  acciones,
  fotoDe,
  persistir,
  onVolver,
  onInfo,
}: {
  s0: SolicitudPos
  quien: QuienPos
  usuario: string
  linea: string
  mapaBc: Record<string, string>
  catalogoListo: boolean
  variantes: Variante[]
  prioridad: Origen
  puedeEditarMotivo: boolean
  puedeSacar: boolean
  modoInicial?: Modo
  acciones: AccionesPos
  fotoDe: FotoDe
  persistir: (mutar: (l: SolicitudPos[]) => SolicitudPos[], opts?: { silencioso?: boolean }) => Promise<boolean>
  onVolver: () => void
  onInfo: () => void
}) {
  const { confirmar, pedirTexto } = useConfirmar()
  const toast = useToast()

  // ── la copia de trabajo y su guardado ──
  const [work, setWork] = useState<SolicitudPos>(s0)
  // Cómo estaba al abrirla (`s0` cambia con cada relectura de la lista).
  const [inicial] = useState(s0)
  useEffect(() => abrirBases([inicial]), [inicial])
  const persistUno = useCallback((w: SolicitudPos, opts?: { silencioso?: boolean }) => guardarConteos([w], [inicial], persistir, opts), [persistir, inicial])
  const [alAbrir] = useState(() => clasificarRespaldos([s0]))
  const auto = useAutosave(work, inicial, persistUno as (w: SolicitudPos, o?: { silencioso?: boolean }) => Promise<boolean>, unaSola, alAbrir.iguales)
  const [pendientes, setPendientes] = useState<Respaldo[]>(alAbrir.distintos)
  const bloqueado = auto.sinGuardar || pendientes.length > 0
  /** Una acción sobre la fresca, con lo escaneado de acá adentro. Deja la copia de trabajo igual a lo guardado. */
  const accion = async (fn: (x: SolicitudPos) => SolicitudPos): Promise<SolicitudPos | null> => {
    const r = await accionSobre(acciones, work, inicial, fn)
    if (r) setWork(r)
    return r
  }

  const s = work
  const soloMira = !quien.prepara.length && !quien.recibe
  const lados = ladosConItems(s)
  const total = estadoPos(s)
  const ev = estadoPara(s, quien.vis)
  // Cerrada sin que saliera nada (las viejas que se cerraron sin preparar): se ve lo pedido, ⛔ una recepción vacía.
  const sinSalida = total === 'cerrada' && !(s.items || []).some((i) => enSalida(s, i) > 0)
  const [fase, setFase] = useState<Modo>(modoInicial ?? (ev === 'pendiente' || sinSalida ? 'preparar' : 'recibir'))
  const [iniPrep, setIniPrep] = useState(modoInicial === 'preparar')
  const [iniRec, setIniRec] = useState(modoInicial === 'recibir')
  const dev = fase === 'recibir'
  const visPrep = lados.filter((o) => quien.prepara.includes(o))
  const abiertosVis = visPrep.filter((o) => !ladoDe(s, o).cerrada)
  const enPrep = !soloMira && !dev && total === 'pendiente' && abiertosVis.length > 0 && iniPrep
  const enRec = !soloMira && quien.recibe && dev && ev === 'preparada' && iniRec
  const visRec = quien.vis.length === 2 ? undefined : quien.vis
  const [destinoElegido, setDestino] = useState<Origen>('deposito')
  const destino = destinoPara(quien.vis, quien.administracion, destinoElegido)

  const [ultimo, setUltimo] = useState<{ vid: string; sobra?: boolean } | null>(null)
  const [cartel, setCartel] = useState<{ titulo: string; texto: string } | null>(null)
  const [foco, setFoco] = useState(0)
  const [completos, setCompletos] = useState<Partial<Record<Origen, boolean>>>({})
  const [menu, setMenu] = useState(false)
  const [menuRenglon, setMenuRenglon] = useState<string | null>(null)
  // Un menú ⋯ a la vez; se cierra tocando afuera o con Escape.
  const hayMenu = menu || menuRenglon != null
  useEffect(() => {
    if (!hayMenu) return
    const cerrar = () => {
      setMenu(false)
      setMenuRenglon(null)
    }
    const afuera = (e: PointerEvent) => {
      const t = e.target as Element | null
      if (!t?.closest('.sfp-menu, [data-menu-boton]')) cerrar()
    }
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') cerrar()
    }
    document.addEventListener('pointerdown', afuera)
    document.addEventListener('keydown', tecla)
    return () => {
      document.removeEventListener('pointerdown', afuera)
      document.removeEventListener('keydown', tecla)
    }
  }, [hayMenu])
  const [hist, setHist] = useState(false)
  const [imprimir, setImprimir] = useState(false)
  const [cambio, setCambio] = useState<{ it: ItemSolicitud; sacar: boolean; n: string; motivo: string; nota: string } | null>(null)
  const [agregarQ, setAgregarQ] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const pide = quien.pide && total !== 'cerrada'

  const tope = (i: ItemSolicitud) => (dev ? enSalida(s, i) : topePrep(s, i))
  const val = (i: ItemSolicitud) => (dev ? Number((s.devuelto || {})[i.vid]) || 0 : Number((s.verif || {})[i.vid]) || 0)
  const noEnc = (i: ItemSolicitud) => Number((s.noEncontrado || {})[i.vid]) || 0
  const parcial = (o: Origen) => total !== 'cerrada' && !ladoDe(s, o).cerrada && estadoLado(s, o).estado === 'a_medias'

  // La etiqueta de una prenda que volvió sin código: se imprime y se sigue escaneando (el foco vuelve al campo).
  const imprimirEtiqueta = async (v: VarianteEti) => {
    try {
      const pdf = await buildEtiquetasPdf([v], 'dep', { precioDe: () => 0, promoDe: () => null, fpLines: [] })
      imprimirPdf(pdf, 'eti-sesion-fotos')
    } catch (e) {
      toast.error('No se pudo imprimir la etiqueta: ' + (e as Error).message)
    }
    setFoco((f) => f + 1)
  }

  // ── escanear ──
  const leer = (code: string) => {
    if (bloqueado) {
      sonar('no')
      toast.error('Mirá el aviso de arriba antes de seguir.')
      return
    }
    if (!dev) {
      const { sol, resultado: r } = escanearPrep(s, code, mapaBc, abiertosVis)
      if (r.tipo === 'no-esta') {
        sonar('no')
        setCartel({ titulo: PALABRAS.noEstaEnLista, texto: `«${code}»: producto o talle equivocado.` })
        return
      }
      if (r.tipo === 'ya-completo') {
        sonar('no')
        setUltimo({ vid: r.item.vid, sobra: true })
        return
      }
      setWork(sol)
      setUltimo({ vid: r.item.vid })
      sonar(r.ladoCompleto ? 'fin' : 'ok')
      return
    }
    const { sol, resultado: r } = escanearRec(s, code, mapaBc, destino, { por: usuario, ts: ahora() })
    if (r.tipo === 'no-esta') {
      sonar('no')
      setCartel({ titulo: PALABRAS.noEstaEnLista, texto: `«${code}»: producto o talle equivocado.` })
      return
    }
    if (r.tipo === 'ya-completo') {
      sonar('no')
      setUltimo({ vid: r.item.vid, sobra: true })
      return
    }
    setWork(sol)
    setUltimo({ vid: r.item.vid })
    const listo = porRecibir(sol, visRec) === 0
    sonar(listo ? 'fin' : 'ok')
    if (r.cerro) toast.ok('Volvió todo: solicitud cerrada.')
    else if (listo) toast.ok(`${PALABRAS.recibido}.`)
  }

  const mas = (it: ItemSolicitud, d: 1 | -1) => {
    if (bloqueado) return
    if (!dev) return setWork(ajustarPrep(s, it.vid, d))
    if (d > 0) setWork(recibirUno(s, it, destino, { por: usuario, ts: ahora() }).sol)
    else setWork(sacarRecibido(s, it.vid))
  }

  // ── cerrar la preparación de un lado ──
  const cerrarLado = async (o: Origen) => {
    const { salen, noEncontrados } = resumenCierre(s, o)
    const ok = await confirmar({
      titulo: `¿Cerrar la preparación del ${LADO[o]}?`,
      ok: PALABRAS.cerrarPreparacion,
      mensaje: `${salen ? `${salen} ${salen === 1 ? 'producto' : 'productos'} → ${PALABRAS.salida} en Areben Gestión` : 'Sin salida: nada escaneado'}${noEncontrados ? ` · ${noEncontrados} ${PALABRAS.noEncontrado.toLowerCase()}` : ''}`,
    })
    if (!ok) return
    setOcupado(true)
    try {
      const fresca = await accion((x) => x)
      if (!fresca) return
      const r = await acciones.cerrarLado(fresca, o, usuario)
      if ('error' in r) {
        toast.error(r.error)
        return
      }
      anotarBase(r.sol)
      setWork(r.sol)
      setIniPrep(false)
      setUltimo(null)
      const nNe = r.noEncontrados.reduce((a, i) => a + (Number((r.sol.noEncontrado || {})[i.vid]) || 0) - (Number((fresca.noEncontrado || {})[i.vid]) || 0), 0)
      const docs = r.docs.map((d) => `S-${d.numero ?? '?'}`).join(' · ')
      toast.ok(`Preparación del ${LADO[o]} cerrada${docs ? ` · ${PALABRAS.salida} ${docs}` : ''}.${nNe ? ` ${nNe} ${PALABRAS.noEncontrado.toLowerCase()}: Administración verifica el stock.` : ''}`)
    } finally {
      setOcupado(false)
    }
  }

  const cerrarRec = async () => {
    const recib = (s.items || []).reduce((a, i) => a + (Number((s.devuelto || {})[i.vid]) || 0), 0)
    const faltan = porRecibir(s)
    const ok = await confirmar({ titulo: '¿Cerrar la recepción?', ok: PALABRAS.cerrarRecepcion, mensaje: `${recib} recibidos · ${faltan} ${PALABRAS.sinDevolver.toLowerCase()}` })
    if (!ok) return
    let error: string | null = null
    const r = await accion((x) => {
      const c = cerrarRecepcion(x, { por: usuario, ts: ahora() })
      if ('error' in c) {
        error = c.error
        return x
      }
      return c.sol
    })
    if (error) return toast.error(error)
    if (!r) return
    setIniRec(false)
    setUltimo(null)
    toast.ok(`Solicitud cerrada.${faltan ? ` ${faltan} ${PALABRAS.sinDevolver.toLowerCase()}: los sigue Administración.` : ''}`)
  }

  // ── el botón principal ──
  const nPrepAb = (s.items || []).filter((i) => abiertosVis.includes(i.origen)).reduce((a, i) => a + val(i), 0)
  let prin: { txt: string; fn?: () => void; off?: boolean; listo?: boolean; sub?: string } | null = null
  if (soloMira) prin = null
  // Las viejas con venta en Gestión Nube ⛔ guardaron cuánto salió de cada producto: salieron y se cerraron.
  else if (sinSalida) prin = lados.some((o) => ladoDe(s, o).cerrada) ? { txt: PALABRAS.recibido, listo: true } : { txt: 'Sin salida', off: true }
  else if (total === 'cerrada') {
    const n = sinDevolver(s).reduce((a, x) => a + x.falta, 0)
    prin = n ? { txt: `${n} ${PALABRAS.sinDevolver.toLowerCase()}`, off: true, sub: quien.administracion && s.lados ? `Se reciben desde «${PALABRAS.sinDevolver}».` : undefined } : { txt: PALABRAS.recibido, listo: true }
  } else if (ev === 'cerrada') prin = { txt: PALABRAS.recibido, listo: true }
  else if (!dev) {
    if (!visPrep.length) prin = null
    else if (!abiertosVis.length) prin = { txt: PALABRAS.listaParaEntregar, listo: true, sub: `Entregar a ${s.creadoPor || 'quien la pidió'}${visPrep.map((o) => salidasTxt(s, o)).filter(Boolean).length ? ` · ${visPrep.map((o) => salidasTxt(s, o)).filter(Boolean).join(' · ')}` : ''}` }
    else if (!iniPrep) prin = { txt: nPrepAb > 0 ? PALABRAS.seguirPreparando : PALABRAS.preparar, fn: () => { setIniPrep(true); setUltimo(null); setFoco((f) => f + 1) } }
    else if (abiertosVis.length === 1) prin = { txt: PALABRAS.cerrarPreparacion, fn: () => void cerrarLado(abiertosVis[0]), off: bloqueado || ocupado }
  } else if (porRecibir(s, visRec) === 0) prin = { txt: PALABRAS.recibido, listo: true }
  else if (!iniRec) prin = { txt: hayRecepcion(s) ? PALABRAS.seguirRecibiendo : PALABRAS.recibir, fn: () => { setIniRec(true); setUltimo(null); setFoco((f) => f + 1) } }
  else if (!quien.administracion) prin = null
  else if (total !== 'preparada') prin = { txt: PALABRAS.cerrarRecepcion, off: true, sub: `Falta ${lados.filter((o) => !ladoDe(s, o).cerrada).map((o) => LADO[o]).join(' y ')}.` }
  else prin = { txt: PALABRAS.cerrarRecepcion, fn: () => void cerrarRec(), off: bloqueado }

  // ── lo que se ve ──
  const sectores = soloMira ? lados : dev ? lados.filter((o) => (s.items || []).some((i) => i.origen === o && enSalida(s, i) > 0)) : visPrep.length ? visPrep : lados.filter((o) => quien.vis.includes(o))
  const ul = ultimo ? (s.items || []).find((i) => i.vid === ultimo.vid) : null
  const noEncLista = (s.items || []).filter((i) => noEnc(i) > 0 && (soloMira || quien.administracion || quien.vis.includes(i.origen)))
  const sinDev = sinDevolver(s)
  const recibidoPor: Partial<Record<Origen, number>> = {}
  for (const it of s.items || []) {
    const n = Math.min(Number((s.devuelto || {})[it.vid]) || 0, enSalida(s, it))
    for (let u = 0; u < n; u++) {
      const d = destinoDe(s, it, u) as Origen
      recibidoPor[d] = (recibidoPor[d] || 0) + 1
    }
  }
  const nRec = (recibidoPor.deposito || 0) + (recibidoPor.local || 0)
  const delGrande = (s.items || []).filter((i) => (dev || soloMira || quien.vis.includes(i.origen)) && (!dev || enSalida(s, i) > 0))
  const tTot = delGrande.reduce((a, i) => a + tope(i), 0)
  const tHecho = delGrande.reduce((a, i) => a + Math.min(val(i), tope(i)), 0)
  // El pie del resumen: índigo mientras falta, verde al completar (la barrita de avance va adentro).
  const pieListo = !sinSalida && tTot > 0 && tHecho >= tTot
  const pie = { ...(pieListo ? COLOR_ESTADO.cerrada : COLOR_ESTADO.preparada), listo: pieListo }

  const resultados = useMemo(() => (agregarQ && agregarQ.trim().length >= 2 ? buscarProductos(variantes, agregarQ, new Set((s.items || []).map((i) => String(i.pid)))) : []), [agregarQ, variantes, s.items])
  const agregar = async (pid: string, nombre: string, vid: string) => {
    const v = variantes.find((x) => x.id === vid)
    if (!v) return
    const item = itemDeVariante({ vid: v.id, sid: v.sid, size: v.size || '—', sku: v.sku || '', local: v.local || 0, deposito: v.deposito || 0 }, pid, nombre, 1, prioridad)
    let reabre = false
    const r = await accion((x) => {
      const a = agregarProducto(x, item, { por: usuario, ts: ahora() })
      reabre = a.reabre
      return a.sol
    })
    if (!r) return
    const o = (r.items.find((i) => i.vid === item.vid) || item).origen
    toast.ok(`Agregado: ${nombre} · ${item.variante} → ${LADO[o]}.${reabre ? ` Se reabrió la preparación de ${LADO[o]}.` : ''}`)
  }

  const confirmarCambio = async () => {
    if (!cambio || !cambio.motivo) return
    const motivo = cambio.motivo + (cambio.nota.trim() ? ` · ${cambio.nota.trim()}` : '')
    const datos = { por: usuario, ts: ahora(), motivo }
    const it = cambio.it
    setCambio(null)
    await accion((x) => (cambio.sacar ? sacarPos(x, it.vid, { ...datos, fecha: new Date().toISOString().slice(0, 10) }) : cambiarCantidadPos(x, it.vid, Number(cambio.n), datos)))
  }

  const editarMotivo = async () => {
    setMenu(false)
    const v = await pedirTexto('Motivo', s.descripcion || '', { titulo: 'Editar motivo', ok: 'Guardar' })
    if (v == null || !v.trim() || v.trim() === s.descripcion) return
    await accion((x) => ({ ...x, descripcion: v.trim(), cambios: [...(x.cambios || []), { ts: ahora(), por: usuario, accion: 'editó', detalle: `Motivo: «${x.descripcion || ''}» → «${v.trim()}»` }] }))
  }
  const reiniciar = async () => {
    setMenu(false)
    const ok = await confirmar({ titulo: '¿Empezar la recepción de nuevo?', tono: 'danger', ok: 'Empezar de nuevo', mensaje: 'Se elimina todo lo escaneado en la recepción.' })
    if (ok) await accion((x) => reiniciarRecepcion(x, { por: usuario, ts: ahora() }))
  }
  const eliminar = async () => {
    setMenu(false)
    const ok = await confirmar({ titulo: 'Eliminar del historial', tono: 'danger', ok: 'Eliminar', mensaje: `Se elimina la solicitud «${s.descripcion || s.id}» del historial compartido. No hay papelera.` })
    if (!ok) return
    if (await persistir((l) => l.filter((x) => x.id !== s.id))) onVolver()
  }

  const textoSinDevolver = () => {
    try {
      return textoReporteFaltantes(paraFaltantes(s))
    } catch {
      return ''
    }
  }

  return (
    <>
      <BarraRepo
        izquierda={
          <>
            <button type="button" className="repo-tbtn" onClick={onVolver}>
              ← Volver
            </button>
            <div style={{ display: 'grid', minWidth: 0, lineHeight: 1.25 }}>
              <b style={{ fontSize: 15, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', color: color.sideActiveInk }}>{s.descripcion || 'Sin motivo'}</b>
              <span style={{ fontSize: 12, color: color.sideInk2 }}>
                Pedida el {s.fecha.split('-').reverse().join('/')}
                {s.creadoPor ? ` por ${s.creadoPor}` : ''} · {linea === 'stunned' ? 'Stunned' : linea === 'bdi' ? 'BDI' : 'Zattia'}
              </span>
            </div>
          </>
        }
        derecha={
          <>
            <span style={{ fontSize: 12, color: auto.sinGuardar ? color.sideDanger : color.sideOk }}>{auto.sinGuardar ? '● Sin guardar' : '✓ Guardado'}</span>
            <button type="button" className="repo-tbtn icono" onClick={() => setImprimir(true)} aria-label="Imprimir" title="Imprimir">
              <IconoImpresora />
            </button>
            <div style={{ position: 'relative' }}>
              <button type="button" className="repo-tbtn icono" data-menu-boton="" onClick={() => { setMenuRenglon(null); setMenu((m) => !m) }} aria-label="Más acciones" aria-expanded={menu}>
                ⋯
              </button>
              {menu && (
                <div className="sfp-menu">
                  <button type="button" className="sfp-bg" onClick={() => { setHist(true); setMenu(false) }}>
                    Historial de cambios ({(s.cambios || []).length})
                  </button>
                  {puedeEditarMotivo && total !== 'cerrada' && (
                    <button type="button" className="sfp-bg" onClick={() => void editarMotivo()}>
                      Editar motivo
                    </button>
                  )}
                  {dev && ev === 'preparada' && hayRecepcion(s) && (
                    <button type="button" className="sfp-bg" onClick={() => void reiniciar()}>
                      Empezar la recepción de nuevo
                    </button>
                  )}
                  {puedeEliminar(s, quien.admin) && (
                    <button type="button" className="sfp-bg" style={{ color: color.dangerInk }} onClick={() => void eliminar()}>
                      Eliminar solicitud
                    </button>
                  )}
                </div>
              )}
            </div>
            <button type="button" className="repo-tbtn icono" onClick={onInfo} aria-label="Cómo se usa" title="Cómo se usa">
              <IconoInfo />
            </button>
          </>
        }
      />

      {/* los pasos */}
      <nav aria-label="Pasos" style={{ background: '#f8f9ff', borderBottom: '1px solid #e0e7ff', margin: '0 -16px', padding: '10px 16px', display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
        {ORDEN.map(([k, t], i) => {
          const idx = ORDEN.findIndex(([x]) => x === ev)
          const hecho = i < idx || ev === 'cerrada'
          const act = i === idx && ev !== 'cerrada'
          return (
            <span key={k} aria-current={act ? 'step' : undefined} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700, color: act ? color.brand : hecho ? color.successInk : color.mut2 }}>
              <span style={{ width: 22, height: 22, borderRadius: '50%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, boxSizing: 'border-box', border: `1.5px solid ${act ? color.brandSolid : hecho ? color.successInk : color.line2}`, background: act ? color.brandSolid : hecho ? color.successBg : '#fff', color: act ? '#fff' : hecho ? color.successInk : color.mut2 }}>
                {hecho ? '✓' : i + 1}
              </span>
              {t}
              {i < ORDEN.length - 1 && <span style={{ color: color.line2, margin: '0 6px' }}>—</span>}
            </span>
          )
        })}
      </nav>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, maxWidth: 1400, width: '100%', boxSizing: 'border-box', margin: '0 auto', padding: '16px 0', alignItems: 'flex-start' }}>
        <section style={{ flex: '999 1 560px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <AvisoGuardado
            sinGuardar={auto.sinGuardar}
            guardando={auto.guardando}
            onReintentar={auto.reintentar}
            pendientes={pendientes}
            onRecuperar={() => {
              const r = pendientes[0]
              setPendientes([])
              if (r) setWork(r.sol as SolicitudPos)
            }}
            onEliminar={() => {
              pendientes.forEach((r) => eliminarRespaldo(r.sol.id))
              anotarBase(work)
              setPendientes([])
            }}
          />

          {!soloMira && ev === 'preparada' && (
            <Segmento<Modo>
              valor={fase}
              onChange={(f) => {
                setFase(f)
                setUltimo(null)
                setFoco((x) => x + 1)
              }}
              opciones={[{ v: 'preparar', txt: PALABRAS.preparacion }, { v: 'recibir', txt: PALABRAS.recepcion }]}
            />
          )}

          {soloMira && (
            <div className="sfp-card" style={{ padding: '14px 16px', display: 'grid', gap: 8 }}>
              {lados.map((o) => {
                const l = ladoDe(s, o)
                const el = estadoLado(s, o)
                const [t, tono]: [string, Tono] = total === 'cerrada' ? [PALABRAS.cerrada, 'ne'] : l.cerrada ? [PALABRAS.preparada, 'br'] : parcial(o) ? [`${el.hecho} de ${el.total}`, 'wa'] : [PALABRAS.sinPreparar, 'wa']
                return (
                  <div key={o} style={{ display: 'flex', gap: 10, alignItems: 'baseline', flexWrap: 'wrap', fontSize: 13.5 }}>
                    <span style={{ width: 80 }}>
                      <PastillaLado o={o} />
                    </span>
                    <Etiqueta tono={tono}>{t}</Etiqueta>
                    {l.cerrada && <span className="sfp-k">{detLado(s, o)}</span>}
                  </div>
                )
              })}
            </div>
          )}

          {(enPrep || enRec) && (
            <div className="sfp-card" style={{ padding: 16, display: 'grid', gap: 12 }}>
              {enRec && quien.administracion && (
                <div style={{ display: 'grid', gap: 6, justifyItems: 'start', fontSize: 12, fontWeight: 600, color: color.ink2 }}>
                  {PALABRAS.destino}
                  <Segmento ancho={260} valor={destinoElegido} onChange={setDestino} opciones={[{ v: 'deposito', txt: 'Depósito' }, { v: 'local', txt: 'Local' }]} />
                </div>
              )}
              {enRec && !quien.administracion && (
                <div className="sfp-k">
                  {PALABRAS.destino}: <b>{LADO[destino]}</b>
                </div>
              )}
              <CampoEscaneo
                placeholder={!catalogoListo ? 'Leyendo…' : dev ? 'Escanear lo que vuelve…' : 'Escanear producto…'}
                onLeer={leer}
                disabled={bloqueado || !!cartel || ocupado}
                foco={foco}
              />
              {ul ? (
                <div style={{ display: 'flex', gap: 14, alignItems: 'center', padding: 14, borderRadius: 12, border: `2px solid ${ultimo?.sobra ? color.dangerInk : color.brandSolid}`, background: ultimo?.sobra ? color.dangerBg : '#f8f9ff' }}>
                  <FotoProducto src={fotoDe({ sku: ul.sku, nombre: ul.nombre })} nombre={ul.nombre} size={64} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: ultimo?.sobra ? 20 : 11.5, fontWeight: 800, color: ultimo?.sobra ? color.dangerInk : color.brand, letterSpacing: '.04em' }}>{ultimo?.sobra ? 'PRODUCTO EXCEDENTE' : 'ÚLTIMO ESCANEADO'}</div>
                    <div style={{ fontSize: 17, fontWeight: 700 }}>
                      {ul.nombre} · {ul.variante}
                    </div>
                    {ultimo?.sobra && (
                      <div style={{ fontSize: 14, fontWeight: 700, color: color.dangerInk }}>
                        {tope(ul) === 1 ? 'Ya estaba completo: 1 de 1.' : `Ya estaban los ${tope(ul)} de ${tope(ul)}.`} Este no se sumó.
                      </div>
                    )}
                    <div className="sfp-k">
                      {dev ? `Entra a ${LADO[destino]}` : LADO[ul.origen]} · {ul.sku || 'sin código'}
                    </div>
                  </div>
                  <div style={{ textAlign: 'center', minWidth: 72 }}>
                    <div className="sfp-sec">{dev ? 'RECIBIDO' : 'PREPARADO'}</div>
                    <div style={{ fontSize: 26, fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>
                      {Math.min(val(ul), tope(ul))}/{tope(ul)}
                    </div>
                  </div>
                </div>
              ) : (
                <div style={{ padding: 14, border: `1px dashed ${color.line2}`, borderRadius: 12, textAlign: 'center', color: color.mut, fontSize: 13.5 }}>
                  {dev ? 'Escaneá lo que vuelve de la sesión.' : nPrepAb > 0 ? 'Escaneá el siguiente producto.' : 'Escaneá el primer producto.'}
                </div>
              )}
            </div>
          )}

          {sectores.map((o) => {
            const l = ladoDe(s, o)
            const its = (s.items || []).filter((i) => i.origen === o && (!dev || enSalida(s, i) > 0))
            const tot = its.reduce((a, i) => a + tope(i), 0)
            const hechos = its.reduce((a, i) => a + Math.min(val(i), tope(i)), 0)
            const faltan = its.filter((i) => val(i) < tope(i) || (!dev && noEnc(i) > 0))
            const listos = its.filter((i) => !faltan.includes(i))
            const verEstado = !dev && total !== 'cerrada' && !(enPrep && !l.cerrada) && !parcial(o)
            const fila = (i: ItemSolicitud) => {
              const n = Math.min(val(i), tope(i))
              const t = tope(i)
              const ne = !dev && noEnc(i) > 0
              const conMenu = pide && !dev && !bloqueoRenglon(s, i)
              // En la recepción, el «⋯» sólo imprime la etiqueta de la prenda que volvió sin código (Lorena #7a889c11): secundario a propósito.
              const eti = dev && enRec ? etiquetaDeItem(i, variantes) : null
              return (
                <div key={i.vid} className="sfp-fila" style={{ padding: '8px 16px', background: ultimo?.vid === i.vid ? color.brandBg : n > 0 && n < t ? '#fffcf5' : '#fff' }}>
                  <FotoProducto src={i.manual ? null : fotoDe({ sku: i.sku, nombre: i.nombre })} nombre={i.nombre} size={40} />
                  <div style={{ flex: '1 1 120px', minWidth: 0 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 700 }}>
                      {i.nombre} <span style={{ fontWeight: 500, color: color.ink2 }}>· {i.variante}</span>
                    </div>
                    <div className="sfp-k">
                      {i.manual ? 'sin código' : `${i.sku || ''}${i.barcode ? ` · ${i.barcode}` : ''}`} {i.manual && <Etiqueta tono="ne">a mano</Etiqueta>} {i.nuevo && !i.manual && <Etiqueta tono="wa">sin cargar</Etiqueta>} {ne && <Etiqueta tono="da">{PALABRAS.noEncontrado}</Etiqueta>}
                    </div>
                  </div>
                  {i.manual && (enPrep || enRec) && (
                    <>
                      <button type="button" className="sfp-b" style={{ width: 30, height: 30, padding: 0, justifyContent: 'center' }} onClick={() => mas(i, -1)} aria-label={`Restar 1 a «${i.nombre}»`}>
                        −
                      </button>
                      <button type="button" className="sfp-b" style={{ width: 30, height: 30, padding: 0, justifyContent: 'center' }} onClick={() => mas(i, 1)} aria-label={`Agregar 1 a «${i.nombre}»`}>
                        +
                      </button>
                    </>
                  )}
                  <b style={{ minWidth: 54, textAlign: 'right', fontSize: 16, fontVariantNumeric: 'tabular-nums', color: ne ? color.dangerInk : n >= t ? color.successInk : n > 0 ? color.warningInk : color.ink2 }}>
                    {sinSalida ? `${i.qty} u.` : `${n}/${ne ? i.qty : t}`}
                  </b>
                  {eti && (
                    <div style={{ position: 'relative' }}>
                      <button type="button" className="sfp-bg" data-menu-boton="" onClick={() => { setMenu(false); setMenuRenglon(menuRenglon === i.vid ? null : i.vid) }} aria-label={`Más acciones de «${i.nombre}»`}>
                        ⋯
                      </button>
                      {menuRenglon === i.vid && (
                        <div className="sfp-menu" style={{ top: 32, minWidth: 200 }}>
                          <button type="button" className="sfp-bg" onClick={() => { setMenuRenglon(null); void imprimirEtiqueta(eti) }}>
                            Imprimir etiqueta
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                  {conMenu && (
                    <div style={{ position: 'relative' }}>
                      <button type="button" className="sfp-bg" data-menu-boton="" onClick={() => { setMenu(false); setMenuRenglon(menuRenglon === i.vid ? null : i.vid) }} aria-label={`Más acciones de «${i.nombre}»`}>
                        ⋯
                      </button>
                      {menuRenglon === i.vid && (
                        <div className="sfp-menu" style={{ top: 32, minWidth: 200 }}>
                          {!i.manual && (
                            <button type="button" className="sfp-bg" onClick={() => { setMenuRenglon(null); setCambio({ it: i, sacar: false, n: String(i.qty), motivo: '', nota: '' }) }}>
                              Cambiar cantidad
                            </button>
                          )}
                          {puedeSacar && enSalida(s, i) === 0 && (
                            <button type="button" className="sfp-bg" style={{ color: color.dangerInk }} onClick={() => { setMenuRenglon(null); setCambio({ it: i, sacar: true, n: '', motivo: '', nota: '' }) }}>
                              Sacar de la solicitud
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )
            }
            // La banda: ámbar mientras falta algo, verde cuando está todo (sin salida, neutra).
            const banda = sinSalida ? { background: '#fff', borderBottom: `1px solid ${color.bg2}` } : hechos >= tot && tot > 0 ? { background: COLOR_ESTADO.cerrada.bg, borderBottom: `1px solid ${COLOR_ESTADO.cerrada.borde}` } : { background: COLOR_ESTADO.pendiente.bg, borderBottom: `1px solid ${COLOR_ESTADO.pendiente.borde}` }
            return (
              <div key={o} className="sfp-card">
                <div style={{ padding: '12px 16px', display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', borderRadius: '14px 14px 0 0', ...banda }}>
                  <PastillaLado o={o} grande />
                  <span style={{ fontSize: 13, fontWeight: 700, color: hechos >= tot ? color.successInk : color.warningInk }}>
                    {sinSalida ? `${its.reduce((a, i) => a + i.qty, 0)} u.` : `${hechos} de ${tot} ${dev ? 'recibidos' : 'preparados'}`}
                  </span>
                  <div style={{ flex: 1 }} />
                  {verEstado && (
                    <>
                      <Etiqueta tono={l.cerrada ? 'br' : 'wa'}>{l.cerrada ? PALABRAS.preparada : PALABRAS.sinPreparar}</Etiqueta>
                      {l.cerrada && <span className="sfp-k">{detLado(s, o)}</span>}
                    </>
                  )}
                  {enPrep && abiertosVis.length > 1 && !l.cerrada && (
                    <button type="button" className="sfp-b" style={{ height: 30 }} onClick={() => void cerrarLado(o)} disabled={bloqueado || ocupado}>
                      {PALABRAS.cerrarPreparacion}
                    </button>
                  )}
                </div>
                {faltan.map(fila)}
                {!faltan.length && <div style={{ padding: '12px 16px', color: color.successInk, fontWeight: 600, fontSize: 13.5 }}>{dev ? 'Volvió todo.' : 'Está todo preparado.'}</div>}
                {listos.length > 0 && (
                  <>
                    <button type="button" onClick={() => setCompletos((c) => ({ ...c, [o]: !c[o] }))} style={{ width: '100%', height: 34, textAlign: 'left', border: 0, borderTop: `1px solid ${COLOR_ESTADO.cerrada.borde}`, background: COLOR_ESTADO.cerrada.bg, padding: '0 16px', fontSize: 12, fontWeight: 800, color: color.successInk, letterSpacing: '.04em', cursor: 'pointer', borderRadius: completos[o] ? 0 : '0 0 14px 14px' }}>
                      {completos[o] ? '▾' : '▸'} COMPLETOS · {listos.length}
                    </button>
                    {completos[o] && listos.map(fila)}
                  </>
                )}
              </div>
            )
          })}

          {pide && !dev && (
            <div className="sfp-card" style={{ padding: '12px 16px' }}>
              {agregarQ == null ? (
                <button type="button" className="sfp-bg" onClick={() => setAgregarQ('')}>
                  Agregar productos
                </button>
              ) : (
                <>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <input className="sfp-in" style={{ flex: 1, height: 44, fontSize: 15 }} placeholder="Buscar por nombre o SKU…" value={agregarQ} onChange={(e) => setAgregarQ(e.target.value)} autoFocus />
                    <button type="button" className="sfp-b" onClick={() => setAgregarQ(null)}>
                      Cerrar
                    </button>
                  </div>
                  {resultados.map((r) => (
                    <div key={r.pid} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '8px 0', borderTop: `1px solid ${color.bg2}`, flexWrap: 'wrap', marginTop: 8 }}>
                      <FotoProducto src={fotoDe({ sku: r.vars[0]?.sku, nombre: r.name })} nombre={r.name} size={40} />
                      <b style={{ fontSize: 13.5, flex: '1 1 160px' }}>
                        {r.name} {r.yaEsta && <Etiqueta tono="ok">✓ ya está</Etiqueta>}
                      </b>
                      {r.vars.map((v) => {
                        const vv = variantes.find((x) => x.id === v.vid)
                        return (
                          <button key={v.vid} type="button" className="sfp-tal" onClick={() => void agregar(r.pid, r.name, v.vid)} title={`Depósito ${vv?.deposito || 0} · Local ${vv?.local || 0}`}>
                            {v.size} ({v.stock})
                          </button>
                        )
                      })}
                    </div>
                  ))}
                  {agregarQ.trim().length >= 2 && !resultados.length && <div className="sfp-k" style={{ marginTop: 8 }}>Ningún producto con stock coincide con «{agregarQ.trim()}».</div>}
                </>
              )}
            </div>
          )}

          {noEncLista.length > 0 && (
            <div className="sfp-card" style={{ padding: '14px 16px' }}>
              <b>
                {PALABRAS.noEncontrado} ({noEncLista.reduce((a, i) => a + noEnc(i), 0)})
              </b>
              {noEncLista.map((i) => (
                <div key={i.vid} style={{ fontSize: 13, marginTop: 6 }}>
                  • {i.nombre} · {i.variante} · {LADO[i.origen]}
                  {noEnc(i) > 1 ? ` · ${noEnc(i)} u.` : ''}
                </div>
              ))}
            </div>
          )}

          {sinDev.length > 0 && (
            <div className="sfp-card" style={{ padding: '14px 16px', borderColor: color.dangerBorder }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <b style={{ color: color.dangerInk }}>
                  {PALABRAS.sinDevolver} ({sinDev.reduce((a, x) => a + x.falta, 0)})
                </b>
                <div style={{ flex: 1 }} />
                <button type="button" className="sfp-b" style={{ height: 30 }} onClick={() => { const t = textoSinDevolver(); if (t) window.open(`https://wa.me/?text=${encodeURIComponent(t)}`, '_blank', 'noopener') }}>
                  Enviar a Marketing
                </button>
                <button type="button" className="sfp-b" style={{ height: 30 }} onClick={() => { const t = textoSinDevolver(); if (t) void navigator.clipboard.writeText(t).then(() => toast.ok('Lista copiada.')) }}>
                  Copiar
                </button>
                <button type="button" className="sfp-b" style={{ height: 30 }} onClick={() => void reporteFaltantesPDF(paraFaltantes(s)).catch((e: Error) => toast.error(e.message))}>
                  PDF
                </button>
              </div>
              {sinDev.map((i) => (
                <div key={i.vid} style={{ fontSize: 13, marginTop: 6 }}>
                  • {i.nombre} · {i.variante} · {i.falta} u.
                </div>
              ))}
            </div>
          )}
        </section>

        {/* el resumen fijo */}
        <aside className="sfp-card sfp-resumen" style={{ flex: '1 1 340px', maxWidth: 400, position: 'sticky', top: 72, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
          <div className="sfp-resumen-det" style={{ padding: 16, display: 'grid', gap: 6, fontSize: 13.5 }}>
            {lados
              .filter((o) => soloMira || quien.administracion || quien.vis.includes(o))
              .map((o) => {
                const l = ladoDe(s, o)
                const its = (s.items || []).filter((i) => i.origen === o && (!dev || enSalida(s, i) > 0))
                const t = its.reduce((a, i) => a + tope(i), 0)
                const h = its.reduce((a, i) => a + Math.min(val(i), tope(i)), 0)
                // Recibiendo, un lado sin nada en la salida ⛔ se muestra («0 de 0»).
                if (dev && !t) return null
                return (
                  <div key={o}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <PastillaLado o={o} />
                      <b style={{ fontVariantNumeric: 'tabular-nums', color: h >= t ? color.successInk : color.ink }}>
                        {sinSalida ? `${its.reduce((a, i) => a + i.qty, 0)} u.` : `${h} de ${t}`}
                      </b>
                    </div>
                    <div className="sfp-k">{l.cerrada ? [PALABRAS.preparada, detLado(s, o)].filter(Boolean).join(' · ') : total === 'cerrada' ? '' : parcial(o) ? 'Falta cerrar la preparación' : PALABRAS.sinPreparar}</div>
                  </div>
                )
              })}
            {nRec > 0 && (dev || total === 'cerrada') && (
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Recibido</span>
                  <b>{(['deposito', 'local'] as Origen[]).filter((o) => recibidoPor[o]).map((o) => `${LADO[o]} ${recibidoPor[o]}`).join(' · ')}</b>
                </div>
                {s.recibio && <div className="sfp-k">{[s.recibio.por, cuando(s.recibio.ts)].filter(Boolean).join(' ')}</div>}
              </div>
            )}
          </div>
          <div style={{ borderTop: `1px solid ${pie.borde}`, background: pie.bg, padding: 16, display: 'grid', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
              <span className="sfp-sec" style={{ color: pie.tinta }}>{sinSalida ? 'UNIDADES' : dev ? 'RECIBIDO' : 'PREPARADO'}</span>
              <span style={{ fontSize: 30, fontWeight: 800, fontVariantNumeric: 'tabular-nums', color: pie.tinta }}>
                {sinSalida ? (s.items || []).reduce((x, i) => x + i.qty, 0) : `${tHecho} de ${tTot}`}
              </span>
            </div>
            {!sinSalida && tTot > 0 && (
              <div style={{ height: 8, borderRadius: 99, background: pie.borde, overflow: 'hidden' }}>
                <div style={{ height: '100%', borderRadius: 99, width: `${Math.round((Math.min(tHecho, tTot) / tTot) * 100)}%`, background: pie.listo ? '#067647' : '#4f46e5' }} />
              </div>
            )}
            {prin && <BotonGrande texto={ocupado ? 'Cerrando…' : prin.txt} onClick={prin.fn} off={prin.off || !prin.fn} listo={prin.listo} />}
            {prin?.sub && (
              <div className="sfp-k" style={{ textAlign: 'center' }}>
                {prin.sub}
              </div>
            )}
          </div>
        </aside>
      </div>

      {cartel && (
        <CartelRojo
          titulo={cartel.titulo}
          texto={cartel.texto}
          onCerrar={() => {
            setCartel(null)
            setFoco((f) => f + 1)
          }}
        />
      )}

      <Modal abierto={hist} onCerrar={() => setHist(false)} titulo={`Historial de cambios (${(s.cambios || []).length})`} pie={<button type="button" className="sfp-bp" onClick={() => setHist(false)}>Cerrar</button>}>
        {!(s.cambios || []).length ? (
          <div className="sfp-k">Sin cambios.</div>
        ) : (
          [...(s.cambios || [])].reverse().map((c, k) => (
            <div key={k} style={{ fontSize: 13, marginTop: 6, color: color.ink2 }}>
              • {cuando(c.ts)} · {c.por} {c.accion} {c.detalle}
              {c.motivo ? ` · «${c.motivo}»` : ''}
            </div>
          ))
        )}
      </Modal>

      <Modal
        abierto={!!cambio}
        onCerrar={() => setCambio(null)}
        titulo={cambio?.sacar ? 'Sacar de la solicitud' : 'Cambiar cantidad'}
        pie={
          <>
            <button type="button" className="sfp-b" onClick={() => setCambio(null)}>
              Cancelar
            </button>
            <button type="button" className="sfp-bp" onClick={() => void confirmarCambio()} disabled={!cambio?.motivo}>
              {cambio?.sacar ? 'Sacar' : 'Guardar'}
            </button>
          </>
        }
      >
        {cambio && (
          <div style={{ display: 'grid', gap: 12 }}>
            <div style={{ fontWeight: 600 }}>
              {cambio.it.nombre} · {cambio.it.variante}
            </div>
            {!cambio.sacar && (
              <label style={{ display: 'grid', gap: 4, fontSize: 12, fontWeight: 600, color: color.ink2 }}>
                Nueva cantidad
                <input className="sfp-in" type="number" min={Math.max(1, enSalida(s, cambio.it))} value={cambio.n} onChange={(e) => setCambio({ ...cambio, n: e.target.value })} style={{ width: 100 }} />
              </label>
            )}
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {MOTIVOS_CAMBIO.map((m) => (
                <button key={m} type="button" className="sfp-b" aria-pressed={cambio.motivo === m} onClick={() => setCambio({ ...cambio, motivo: m })} style={{ height: 32, borderColor: cambio.motivo === m ? color.brandSolid : undefined, background: cambio.motivo === m ? color.brandBg : '#fff' }}>
                  {m}
                </button>
              ))}
            </div>
            <input className="sfp-in" placeholder="Nota (opcional)" value={cambio.nota} onChange={(e) => setCambio({ ...cambio, nota: e.target.value })} />
          </div>
        )}
      </Modal>

      <ModalImprimir abierto={imprimir} onCerrar={() => setImprimir(false)} s={s} vis={quien.vis} onError={(m) => toast.error(m)} />
    </>
  )
}

/** Imprimir: Ticket 80 mm (sólo el lado de quien mira) · Reporte de cada lado · Sin devolver. Lo que no aplica ⛔ aparece. */
function ModalImprimir({ abierto, onCerrar, s, vis, onError }: { abierto: boolean; onCerrar: () => void; s: SolicitudPos; vis: Origen[]; onError: (m: string) => void }) {
  const lados = ladosConItems(s).filter((o) => vis.includes(o))
  const ops: Array<{ k: string; txt: string; det: string; fn: () => Promise<void> }> = [
    { k: 'ticket', txt: 'Ticket 80 mm', det: vis.length === 1 ? `Lo de ${LADO[vis[0]]}.` : 'Todos los productos pedidos.', fn: () => imprimirTicket80({ ...s, items: (s.items || []).filter((i) => vis.includes(i.origen)) }) },
    ...lados.map((o) => ({ k: o, txt: `Reporte · ${LADO[o]}`, det: `A4, lo de ${LADO[o]}.`, fn: () => reportePDF(s, o) })),
    ...(sinDevolver(s).length ? [{ k: 'sindev', txt: PALABRAS.sinDevolver, det: 'A4, lo que no volvió.', fn: () => reporteFaltantesPDF(paraFaltantes(s)) }] : []),
  ]
  const [elegido, setElegido] = useState('ticket')
  return (
    <Modal
      abierto={abierto}
      onCerrar={onCerrar}
      titulo={`Imprimir · ${s.descripcion || 'Solicitud'}`}
      pie={
        <>
          <button type="button" className="sfp-b" onClick={onCerrar}>
            Cancelar
          </button>
          <button
            type="button"
            className="sfp-bp"
            onClick={() => {
              const o = ops.find((x) => x.k === elegido)
              onCerrar()
              if (o) void o.fn().catch((e: Error) => onError(e.message))
            }}
          >
            Imprimir
          </button>
        </>
      }
    >
      <div style={{ display: 'grid', gap: 6 }}>
        {ops.map((o) => (
          <button key={o.k} type="button" onClick={() => setElegido(o.k)} aria-pressed={elegido === o.k} style={{ display: 'flex', height: 'auto', padding: '10px 12px', borderRadius: 10, cursor: 'pointer', textAlign: 'left', background: elegido === o.k ? color.brandBg : '#fff', border: `1.5px solid ${elegido === o.k ? color.brandSolid : color.line}` }}>
            <span style={{ display: 'grid' }}>
              <b style={{ fontSize: 14 }}>{o.txt}</b>
              <span className="sfp-k">{o.det}</span>
            </span>
          </button>
        ))}
      </div>
    </Modal>
  )
}



