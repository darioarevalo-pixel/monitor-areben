'use client'

/**
 * ERP › Ventas — el PILOTO del diseño aprobado (Bruno, 18-oct; `~/Documents/erp-monitor/diseno.md` §3–§5 y §8): UNA lista
 * con todo lo que es venta (Caja, Tienda Nube, mayoristas, cambios y los pedidos de TN sin pagar), con vistas que ya dicen
 * cuántas hay, el resumen del filtro ARRIBA, columnas a elección (guardadas por usuario), tildar filas y la ficha AL
 * COSTADO. Núcleo puro: `lib/erp/ventas-lista.core.js`; servidor: `api/_erp-ventas.js`.
 *
 * 🔑 Botones (diseño §4): íconos A LA IZQUIERDA ($ cobro · lápiz editar · impresora · ⋯). La impresora (Bruno, 29-oct) reemplaza a
 * la factura: reimprime el ticket IDÉNTICO al del POS (`lib/erp/ticket-erp.ts`); facturar sigue en Ventas › Facturación. Desde la FILA, $ y Editar abren
 * SÓLO su ventana (⛔ la ficha detrás). Un botón sólo si la acción VIVE en el ERP: lo de afuera dice «↗».
 * 🔑 Las ventas de PRUEBA ⛔ llegan a esta lista (las saca el servidor, Bruno 23-nov): eran la copia de cada venta real de GN.
 */

import type { FallaParaCambiar } from '@/components/erp/CambioCaja'
import { MARCAS_CAMBIO_ENVIO, veCambioEnvio, veRetiro } from '@/lib/erp/cambio-envio.core.js'
import { MARCAS_FALLA_ENVIO, veFallaEnvio } from '@/lib/erp/falla-envio.core.js'
import { veRedespacho } from '@/lib/erp/redespacho.core.js'
import { veDevolucion } from '@/lib/erp/devolucion.core.js'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSesion } from '@/components/SesionProvider'
import {
  Button, EmptyState, Icono, MenuAcciones, Notice, Paginacion, color, font, space, weight, type AccionMenu,
} from '@/components/ui'
import { ListaTrabajo, IconoFila, type MovilColumna, type OrdenLista } from '@/components/ui/ListaTrabajo'
import { PanelColumnas } from '@/components/ui/PanelColumnas'
import { AccionSeleccion, BarraSeleccion } from '@/components/ui/FichaCostado'
import { BotonActualizar, BuscadorLista, ChipEstado, FiltroOpciones, VistasLista, cuandoCorto } from '@/components/ui/PiezasLista'
import { usePantallaAngosta } from '@/lib/movil'
import { buscarEnVentas, leerListaDeVentas, leerVentasAnteriores, leerPagosPosibles, ultimaListaDeVentas, type BusquedaDeVentas, type FilaVentaLista, type MarcaErp, type QueSabeElMotor } from '@/lib/erp/cliente'
import {
  COBRO, COLUMNAS, ESTADO, PERIODOS_VENTAS, TANDA_ANTERIORES, VISTAS, accionesDeFila, alternarColumna, busquedaDelServidor, contarVistas, filtrar, moverColumna,
  PEDIDO_VIEJO_DIAS, cambiaEnElLocal, mismoTramoDelMesPasado, normalizarPrefs, ordenar, plata, rangoDePeriodo, resumen, sumarDelServidor, variacion, vendidoPorDia,
} from '@/lib/erp/ventas-lista.core.js'
import { useRolVisto } from '@/lib/erp/ver-como'
import { ResumenVentas, type Comparacion } from './ResumenVentas'
import { guardarPrefsDeLista, leerPrefsDeLista } from '@/lib/erp/lista-prefs'
import { diaArgentino } from '@/lib/envios/portal.core.js'
import { FichaVenta } from './FichaVenta'
import { ModalImprimir } from './ModalImprimir'
import { NuevaVenta, type VentaGuardada } from './NuevaVenta'
import { VentanaCobro, VentanaCobroPedido, VentanaEditar } from './VentanasVenta'
import { useLineaErp } from '@/lib/erp/linea-erp'
import { usePuedeErp } from '@/lib/erp/usePuedeErp'
import { conMesesAnteriores } from '@/lib/erp/meses.core.js'

/** Filas por hoja (Bruno 29-oct: el mes de Zattia son ~1.250 y dibujarlas todas trababa la lista). */
const POR_HOJA = 50
const ANCHO_SELECT: React.CSSProperties = { cursor: 'pointer', width: 'auto', flex: '0 0 auto' }

export type Prefs = { orden: string[]; visibles: string[] }
type Ventana = { tipo: 'cobro' | 'editar' | 'imprimir'; fila: FilaVentaLista; desdeFicha: boolean } | null

/** El `Select` del kit es de ancho 100% (formularios): en la barra cada desplegable mide lo suyo, ⛔ una fila entera. */

/**
 * 📱 Qué es cada columna en la tarjeta del celular (artifact aprobado 29-oct): el dato grande es el TOTAL. El origen ⛔ entra:
 * «Caja · Zattia» con su sigla se comía el cobro en 390 px (medido en prod, 29-oct), y el cobro es lo que se mira.
 */
const MOVIL: Record<string, MovilColumna> = { c: 'titulo', total: 'dato', n: 'chico', h: 'chico', p: 'chico' }

/** «Sin factura» son casi todas (se factura en Gestión Nube): en rojo ⛔ alarmaba nada (Darío 19-nov). */
const SIN_ROJO = ['sinfactura']

const ORIGENES: Array<[string, string]> = [['', 'Todos los orígenes'], ['caja', 'Caja'], ['tn', 'Tienda Nube'], ['mayorista', 'Mayorista'], ['ml', 'Mercado Libre']]

/** El CSV de las elegidas, para Excel en castellano (`;`, coma decimal, BOM). */
function bajarCsv(filas: FilaVentaLista[]) {
  const c = (x: unknown) => `"${String(x ?? '').replace(/"/g, '""')}"`
  const renglones = [['Nº', 'Fecha', 'Cliente', 'Origen', 'Estado', 'Cobro', 'Total', 'Pendiente', 'Factura', 'Vendió', 'Nota'].map(c).join(';')]
  for (const f of filas) {
    renglones.push([f.ref, cuandoCorto(f.pedidoEn), f.cliente, f.origenTexto, ESTADO[f.estadoVisto ?? f.estadoKey]?.[1] ?? f.estadoKey, COBRO[f.cobroKey]?.[1] ?? f.cobroKey,
      String(f.total).replace('.', ','), String(f.saldo).replace('.', ','), f.factura?.numero ?? '', f.vendio, f.nota?.texto ?? ''].map(c).join(';'))
  }
  const url = URL.createObjectURL(new Blob(['﻿' + renglones.join('\r\n')], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `ventas-${diaArgentino(Date.now())}.csv`
  a.click()
  URL.revokeObjectURL(url)
}

/** Qué ventas de la lista tienen un «Pago posible»: se lee sólo si alguna espera su diferencia. */
function usePagosPosiblesDeLaLista(marca: MarcaErp, esperan: string, version: number): Set<string> {
  const [leidas, setLeidas] = useState<{ clave: string; ids: Set<string> } | null>(null)
  const clave = esperan ? `${marca}|${esperan}|${version}` : ''
  useEffect(() => {
    if (!clave) return
    let vivo = true
    leerPagosPosibles(marca).then((r) => { if (vivo) setLeidas({ clave, ids: new Set(r.ventas) }) }).catch(() => { /* la ficha lo vuelve a leer */ })
    return () => { vivo = false }
  }, [clave, marca])
  return useMemo(() => (clave && leidas?.clave === clave ? leidas.ids : new Set<string>()), [clave, leidas])
}

export function VentasErp({ irACaja, abrir, alAbrir }: {
  /** `factura`: el id de la venta; `cambio`: su NÚMERO (la pantalla Cambio la busca por número). */
  irACaja: (que: 'cambio' | 'factura', ventaId?: string, falla?: FallaParaCambiar | null) => void
  /** Desde la búsqueda global (⌘K): la venta que se abre sola cuando llega la lista (en su período). */
  abrir?: { id: string; numero: number; periodo: string } | null
  alAbrir?: () => void
}) {
  const { marca: delShell, perfil } = useSesion()
  // «Nueva venta» (Bruno 10-nov) ocupa la pantalla entera de Ventas mientras está abierta.
  const [nuevaAbierta, setNuevaAbierta] = useState(false)
  // «Ver la venta» desde la venta recién guardada: se abre su ficha cuando llega la lista.
  const verDespues = useRef<VentaGuardada | null>(null)
  const marca: MarcaErp = delShell === 'bdi' ? 'bdi' : 'zattia'
  const usuario = perfil?.name ?? null
  const [periodo, setPeriodo] = useState(abrir?.periodo ?? 'todas')
  // 🎯 Bruno 10-nov: «no veo como ir para atras en los meses» ⇒ los meses de antes, en el mismo selector (`meses.core.js`).
  const [periodos] = useState(() => conMesesAnteriores(PERIODOS_VENTAS, diaArgentino(Date.now())))
  const abrirRef = useRef({ abrir, alAbrir })
  useEffect(() => { abrirRef.current = { abrir, alAbrir } })
  const [leidos, setDatos] = useState<{ filas: FilaVentaLista[]; puede: QueSabeElMotor; tnLeidaEn: string | null; clave: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [vista, setVista] = useState('todas')
  const [q, setQ] = useState('')
  const [origen, setOrigen] = useState('')
  const linea = useLineaErp()
  const [orden, setOrden] = useState<OrdenLista>(null)
  // Lo guardado por usuario (la sección es sólo de navegador: `localStorage` existe; si falla, las de siempre).
  const [prefs, setPrefsState] = useState<Prefs>(() => normalizarPrefs(typeof window === 'undefined' ? null : leerPrefsDeLista('erp-ventas', usuario)))
  const [seleccion, setSeleccion] = useState<Set<string>>(new Set())
  const [ficha, setFicha] = useState<{ fila: FilaVentaLista; accion?: 'anular' | 'cambiar' | 'cobrar'; vez?: number } | null>(null)
  const [ventana, setVentana] = useState<Ventana>(null)
  // Sube con cada guardado: la ficha abierta se vuelve a leer.
  const [version, setVersion] = useState(0)
  // 🔑 Bruno 9-dic («el buscador quedó raro»): lo escrito se busca TAMBIÉN en el servidor, en todas las fechas, por producto
  // y por DNI / CUIT. Llega después de lo cargado (~0,3 s): las del período aparecen al instante y las demás se suman.
  const [servidor, setServidor] = useState<(BusquedaDeVentas & { clave: string }) | null>(null)

  const setPrefs = (p: Prefs) => { setPrefsState(p); guardarPrefsDeLista('erp-ventas', usuario, p) }

  // Cada lectura tiene su clave (marca · período · vuelta): mientras la de los datos ⛔ es la pedida, se está leyendo.
  const [vuelta, setVuelta] = useState(0)
  const clave = `${marca}|${linea}|${periodo}|${vuelta}`
  useEffect(() => {
    let vivo = true
    const r = rangoDePeriodo(periodo, diaArgentino(Date.now()))
    // La primera lectura toma la que Inicio ya tiene en vuelo; la de después de guardar algo (`vuelta` > 0) pide una nueva.
    leerListaDeVentas(marca, r.desde, r.hasta, linea, { reusar: vuelta === 0 })
      .then((d) => {
        if (!vivo) return
        setDatos({ filas: d.filas, puede: d.puede, tnLeidaEn: d.tnLeidaEn ?? null, clave })
        // Lo tildado ⛔ sobrevive a una lectura nueva: puede haber cambiado (una anulada ya no se exporta igual).
        setSeleccion(new Set())
        setError(null)
        const recien = verDespues.current
        if (recien) {
          verDespues.current = null
          const f = d.filas.find((x: FilaVentaLista) => x.id === recien.id)
          if (f) setFicha({ fila: f })
          else setAviso(`La venta #${recien.numero} no está en ${periodo === 'todas' ? 'las más nuevas' : periodos.find(([k]) => k === periodo)?.[1].toLowerCase() ?? 'este período'}: buscala por su número.`)
        }
        const { abrir: pedida, alAbrir: soltar } = abrirRef.current
        if (pedida) {
          const f = d.filas.find((x: FilaVentaLista) => x.id === pedida.id)
          if (f) setFicha({ fila: f })
          else setAviso(`La venta #${pedida.numero} no está en ${periodo === 'todas' ? 'las más nuevas: buscala por su número' : periodos.find(([k]) => k === periodo)?.[1].toLowerCase() ?? 'este período'}.`)
          soltar?.()
        }
      })
      .catch((e) => { if (vivo) { setError(e instanceof Error ? e.message : 'No se pudieron leer las ventas.'); setDatos((x) => (x ? { ...x, clave } : x)) } })
    return () => { vivo = false }
  }, [marca, linea, periodo, clave, periodos, vuelta])
  const cargar = () => setVuelta((n) => n + 1)
  // «Todas las fechas» lee el MES (el resumen es del mes) y lo de antes, de a tandas: `todas` ⇒ el resumen mira el mes.
  const todas = periodo === 'todas'
  const delMes = periodo === 'mes' || todas

  // 🎯 Darío 19-nov: lo vendido es de Admin (vos y Bruno); el resto entra a trabajar sus pestañas. «Ver como» lo respeta.
  const rolVisto = useRolVisto()
  const esAdmin = !!perfil?.admin && !rolVisto
  // «Este mes» contra el mes pasado al MISMO día: la misma lista, leída una vez por marca y línea.
  const [hoy] = useState(() => diaArgentino(Date.now()))
  const [mesPasado, setMesPasado] = useState<{ filas: FilaVentaLista[]; clave: string } | null>(null)
  const claveAntes = `${marca}|${linea}|${hoy}`
  useEffect(() => {
    if (!esAdmin || !delMes || mesPasado?.clave === claveAntes) return
    let vivo = true
    const r = mismoTramoDelMesPasado(hoy)
    leerListaDeVentas(marca, r.desde, r.hasta, linea).then((d) => { if (vivo) setMesPasado({ filas: d.filas, clave: claveAntes }) }).catch(() => {})
    return () => { vivo = false }
  }, [esAdmin, delMes, marca, linea, hoy, claveAntes, mesPasado?.clave])
  // ⚡ Mientras se lee, la última lista de este período (en memoria) se muestra YA, con ↻ girando (Bruno 23-nov: «que se vea
  // lo más rápido posible»). Sin una en memoria queda la de antes, como siempre.
  const datos = useMemo(() => {
    if (leidos?.clave === clave) return leidos
    const r = rangoDePeriodo(periodo, hoy)
    const previa = ultimaListaDeVentas(marca, r.desde, r.hasta, linea)
    return previa ? { filas: previa.filas, puede: previa.puede, tnLeidaEn: previa.tnLeidaEn ?? null, clave: `previa|${clave}` } : leidos
  }, [leidos, clave, periodo, marca, linea, hoy])
  const cargando = datos?.clave !== clave

  // Las ANTERIORES al mes (Bruno 9-dic, «la vista general de ventas sin filtro»): si el mes trae menos de una tanda, se completa
  // sola; después, «Ver más». Se tiran con cada lectura nueva del mes (`clave`).
  const [anteriores, setAnteriores] = useState<{ clave: string; filas: FilaVentaLista[]; hayMas: boolean } | null>(null)
  const [leyendoMas, setLeyendoMas] = useState(false)
  const pedirAnteriores = useCallback((previas: FilaVentaLista[], limite: number) => {
    const desde = rangoDePeriodo('todas', diaArgentino(Date.now())).desde
    const antes = previas.length ? previas.map((f) => f.ocurridaEn).sort()[0] : `${desde}T03:00:00.000Z`
    return leerVentasAnteriores(marca, antes, limite, linea)
      .then((d) => setAnteriores({ clave, filas: [...previas, ...d.filas], hayMas: d.hayMas }))
      .catch((e) => setError(e instanceof Error ? e.message : 'No se pudieron leer las ventas.'))
  }, [marca, linea, clave])
  const mesLeido = todas && leidos?.clave === clave ? leidos.filas.filter((f) => f.kind === 'venta' && !f.fueraDelPeriodo).length : null
  const deAntes = useMemo(() => (!todas ? null : anteriores?.clave === clave ? anteriores
    : mesLeido != null && mesLeido >= TANDA_ANTERIORES ? { clave, filas: [] as FilaVentaLista[], hayMas: true } : null), [todas, anteriores, clave, mesLeido])
  useEffect(() => {
    if (mesLeido == null || mesLeido >= TANDA_ANTERIORES || anteriores?.clave === clave) return
    pedirAnteriores([], Math.max(TANDA_ANTERIORES - mesLeido, 50))
  }, [mesLeido, anteriores?.clave, clave, pedirAnteriores])
  const verMas = () => { setLeyendoMas(true); pedirAnteriores(deAntes?.filas ?? [], TANDA_ANTERIORES).finally(() => setLeyendoMas(false)) }
  // Una vieja con algo pendiente (una diferencia, una devolución) ya vino con el mes: ⛔ dos veces.
  const cargadas = useMemo(() => {
    const ya = new Set((datos?.filas ?? []).map((f) => f.id))
    return [...(datos?.filas ?? []), ...(deAntes?.filas ?? []).filter((f) => !ya.has(f.id))]
  }, [datos, deAntes])

  useEffect(() => {
    const texto = q.trim()
    if (!busquedaDelServidor(texto)) return
    let vivo = true
    const t = setTimeout(() => {
      const r = rangoDePeriodo(periodo, diaArgentino(Date.now()))
      buscarEnVentas(marca, texto, r.desde, r.hasta, linea)
        .then((d) => { if (vivo) setServidor({ ...d, clave: `${clave}|${texto}` }) })
        .catch((e) => {
          if (!vivo) return
          setServidor({ ids: [], filas: [], cortado: false, clave: `${clave}|${texto}` })
          setError(e instanceof Error ? e.message : 'No se pudo buscar.')
        })
    }, 350)
    return () => { vivo = false; clearTimeout(t) }
  }, [q, marca, linea, periodo, clave])

  const puede = datos?.puede ?? { editar: false, notas: false, cobrar: false }
  // 10-nov (caminado con «Ver como»): `puede` dice qué sabe hacer el MOTOR; lo que puede el ROL es `rol` ⇒ Consulta y Depósito
  // veían Editar, Hacer cambio y Anular… que el servidor les frenaba con 403 al guardar.
  const rol = usePuedeErp(marca)
  // Lo que filtran el buscador, el origen y la línea: sobre eso se cuentan las vistas y se arma el resumen.
  const delServidor = servidor && servidor.clave === `${clave}|${q.trim()}` ? servidor : null
  const buscando = !!busquedaDelServidor(q.trim()) && !delServidor
  const base = useMemo(() => {
    const deLinea = (f: FilaVentaLista) => !linea || f.linea === linea
    const origenes = origen ? [origen] : []
    const locales = filtrar(cargadas, { q, origenes }).filter(deLinea)
    return sumarDelServidor(locales, cargadas.filter(deLinea), delServidor, origenes).filter(deLinea)
  }, [cargadas, q, origen, linea, delServidor])
  // 🔑 Bruno 9-dic: al buscar ⛔ se separa por mes («a inicio de mes no tenés ninguna»): entran todas las fechas juntas.
  const buscandoTodo = !!busquedaDelServidor(q.trim())
  const conteo = useMemo(() => contarVistas(base), [base])
  const filas: FilaVentaLista[] = useMemo(() => ordenar(filtrar(base, { vista }), orden), [base, vista, orden])
  // Lo vendido mira el período entero (con el origen y la línea elegidos): ⛔ cambia con la pestaña ni con lo que se busca.
  const delPeriodo = useMemo(() => filtrar(datos?.filas ?? [], { origenes: origen ? [origen] : [] }).filter((f: FilaVentaLista) => !linea || f.linea === linea), [datos, origen, linea])
  const res = useMemo(() => resumen(delPeriodo), [delPeriodo])
  const dias = useMemo(() => {
    const r = rangoDePeriodo(periodo, hoy)
    // «Este mes» se dibuja entero: los días que faltan quedan como una raya.
    const fin = delMes ? new Date(Date.UTC(+hoy.slice(0, 4), +hoy.slice(5, 7), 0)).toISOString().slice(0, 10) : r.hasta
    return vendidoPorDia(delPeriodo, r.desde, fin, (iso: string) => diaArgentino(Date.parse(iso)))
  }, [delPeriodo, periodo, delMes, hoy])
  const comparacion = useMemo((): Comparacion | null => {
    if (!delMes || mesPasado?.clave !== claveAntes) return null
    const antes = resumen(filtrar(mesPasado.filas, { origenes: origen ? [origen] : [] }).filter((f: FilaVentaLista) => !linea || f.linea === linea)).vendido
    const r = mismoTramoDelMesPasado(hoy)
    const mes = new Date(`${r.desde}T12:00:00Z`).toLocaleString('es-AR', { month: 'long', timeZone: 'UTC' })
    return { pct: variacion(res.vendido, antes), antes, mes, dia: +r.hasta.slice(8, 10) }
  }, [delMes, mesPasado, claveAntes, origen, linea, res.vendido, hoy])
  // La hoja vuelve a la 1 con cada filtro, orden o lectura nueva (el resumen y las vistas siguen contando TODAS).
  const filtro = `${clave}|${q}|${origen}|${vista}|${JSON.stringify(orden)}`
  const [hojaDe, setHojaDe] = useState({ filtro, n: 1 })
  const paginas = Math.max(1, Math.ceil(filas.length / POR_HOJA))
  const hoja = hojaDe.filtro === filtro ? Math.min(hojaDe.n, paginas) : 1
  const setHoja = (n: number) => setHojaDe({ filtro, n })
  const deLaHoja = useMemo(() => filas.slice((hoja - 1) * POR_HOJA, hoja * POR_HOJA), [filas, hoja])
  const elegidas = filas.filter((f) => seleccion.has(f.id))
  const vendedores = useMemo(() => [...new Set((datos?.filas ?? []).map((f) => f.vendio).filter((x) => x && x !== '—' && x !== 'Tienda Nube' && x !== 'Sistema anterior'))].sort(), [datos])
  const nombrePeriodo = periodos.find(([k]) => k === periodo)?.[1] ?? ''

  const abrirFicha = (fila: FilaVentaLista, accion?: 'anular' | 'cambiar' | 'cobrar') => { setVentana(null); setAviso(null); setFicha((f) => ({ fila, accion, vez: (f?.vez ?? 0) + (accion ? 1 : 0) })) }
  // «Cambiar producto» (Bruno 13-dic): lo de Tienda Nube se cambia EN el pedido (la ficha abre su ventana); lo demás va al cambio de
  // la Caja con la venta ya cargada (antes abría la búsqueda vacía: «una ventana de cambios de no sé dónde»).
  // Una online entregada o retirada también va a la Caja (Bruno 17-dic); la de prueba abre la ficha, que dice por qué ⛔.
  const conEnvio = MARCAS_CAMBIO_ENVIO.includes(marca) && veCambioEnvio(perfil)
  const conFalla = MARCAS_FALLA_ENVIO.includes(marca) && veFallaEnvio(perfil)
  // El REDESPACHO (Bruno 21-dic): sale de los cambios con envío ⇒ hace falta verlos.
  const conRedespacho = conEnvio && veRedespacho(perfil)
  const conDevolucion = veDevolucion(perfil)
  const cambiarProducto = (f: FilaVentaLista) => ((f.origen === 'tn' && (!cambiaEnElLocal(f) || f.prueba || conEnvio)) || f.kind === 'pedido' ? abrirFicha(f, 'cambiar') : irACaja('cambio', f.numero != null ? String(f.numero) : undefined))
  // La diferencia de un «Cambiar producto» (Bruno 15-dic) se cobra o se devuelve en la ficha, ⛔ en el «Registrar cobro» de una cuenta.
  const abrirVentana = (tipo: 'cobro' | 'editar' | 'imprimir', fila: FilaVentaLista, desdeFicha: boolean) => (tipo === 'cobro' && fila.diferencia ? abrirFicha(fila, 'cobrar') : setVentana({ tipo, fila, desdeFicha }))
  const cerrarVentana = () => setVentana(null)
  const despuesDeGuardar = (texto: string) => { setAviso(texto); setVentana(null); setVersion((v) => v + 1); cargar() }

  // 📱 En el celular la tarjeta lleva lo de MOVIL aunque en la compu esa columna esté escondida (las columnas son de la compu).
  const angosta = usePantallaAngosta()
  const columnas = (angosta ? prefs.orden : prefs.visibles).map((k) => {
    const [titulo, ancho, ordena] = COLUMNAS[k]
    return { key: k, titulo: k === 'h' ? 'Fecha' : titulo, ancho, ordena, derecha: k === 'total', movil: MOVIL[k] ?? 'oculta' }
  })

  // «Pendientes» muestra lo que falta (o sobró, con −) al lado del Total.
  if (vista === 'saldo') {
    const i = columnas.findIndex((c) => c.key === 'total')
    columnas.forEach((c) => { if (c.key === 'total') c.ancho = '88px'; if (c.key === 'e') c.ancho = '136px'; if (c.key === 'o') c.ancho = 'minmax(132px, 1.3fr)' })
    columnas.splice(i < 0 ? columnas.length : i + 1, 0, { key: 'pend', titulo: 'Pendiente', ancho: '92px', ordena: false, derecha: true, movil: MOVIL.total ?? 'oculta' })
  }
  // Las que tienen un pago de Mercado Pago que podría ser el suyo (`diferencia-posibles`).
  const esperan = (datos?.filas ?? []).filter((f) => (f.diferencia?.pendiente ?? 0) > 0).map((f) => f.id).join(',')
  const conPago = usePagosPosiblesDeLaLista(marca, rol('cobrar') ? esperan : '', version)

  const celda = (f: FilaVentaLista, k: string): React.ReactNode => {
    if (k === 'n') return <b style={{ color: f.kind === 'pedido' ? color.mut : color.ink }}>{f.ref}</b>
    // Al buscar entran todas las fechas: la de OTRO año lleva el año (dd/mm/aa), ⛔ la hora.
    if (k === 'h' && f.deOtraFecha && f.pedidoEn.slice(0, 4) !== hoy.slice(0, 4)) return <span style={{ color: color.mut }}>{new Date(Date.parse(f.pedidoEn) - 3 * 3600_000).toISOString().slice(0, 10).split('-').reverse().map((x, i) => (i === 2 ? x.slice(2) : x)).join('/')}</span>
    if (k === 'h') return <span style={{ color: color.mut }}>{cuandoCorto(f.pedidoEn)}</span>
    if (k === 'c') {
      return (
        <span title={f.clienteDe === 'falta' ? (f.kind === 'pedido' ? 'El nombre aparece al cobrarse.' : 'El nombre aparece al día siguiente.') : f.cliente}>
          <span style={{ color: f.clienteDe === 'falta' ? color.mut2 : color.ink, fontStyle: f.clienteDe === 'falta' ? 'italic' : undefined }}>{f.cliente}</span>
        </span>
      )
    }
    if (k === 'o') {
      // Darío 19-nov: la sigla repetía lo que dice el texto («CJ Caja · BDI»). Queda el texto solo.
      return <span style={{ color: color.ink2 }} title={f.origenTexto}>{f.origenTexto}</span>
    }
    if (k === 'e') {
      // Un pedido colgado hace días: a cobrar o a cancelar ya (lo que marcaba la pestaña «Pedidos sin pagar»).
      const viejo = f.kind === 'pedido' && (f.dias ?? 0) >= PEDIDO_VIEJO_DIAS
      return (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <ChipEstado mapa={ESTADO} k={f.estadoVisto ?? f.estadoKey} />
          {f.entregadoSinCobrar && <span title="Entregado sin cobrar." style={{ fontSize: font.xs, fontWeight: weight.semibold, color: 'var(--mo-danger-ink)', whiteSpace: 'nowrap' }}>entregado</span>}
          {f.paraCancelar && <span title={`${f.dias} días sin pagar.`} style={{ fontSize: font.xs, fontWeight: weight.semibold, color: 'var(--mo-danger-ink)', whiteSpace: 'nowrap' }}>para cancelar</span>}
          {f.paraDesarmar && <span title="Pago anulado con el pedido preparado." style={{ fontSize: font.xs, fontWeight: weight.semibold, color: 'var(--mo-danger-ink)', whiteSpace: 'nowrap' }}>para desarmar</span>}
          {viejo && !f.entregadoSinCobrar && !f.paraCancelar && !f.paraDesarmar && <span title={`${f.dias} días sin pagar.`} style={{ fontSize: font.xs, fontWeight: weight.semibold, color: 'var(--mo-warning-ink)', whiteSpace: 'nowrap' }}>{f.dias} días</span>}
        </span>
      )
    }
    // «Pago posible» va EN LUGAR de «Pendiente»: las dos juntas ⛔ entran en el monitor de Bruno (1333 px), y el monto está al lado.
    if (k === 'p') return conPago.has(f.id) && f.cobroKey === 'saldo' ? <ChipEstado mapa={{ posible: ['info', 'Pago posible'] }} k="posible" /> : <ChipEstado mapa={COBRO} k={f.cobroKey} />
    if (k === 'pend') return <b style={{ color: f.diferencia && f.diferencia.pendiente < 0 ? 'var(--mo-info)' : 'var(--mo-warning-ink)' }}>{f.diferencia && f.diferencia.pendiente < 0 ? `− ${plata(-f.diferencia.pendiente)}` : plata(f.saldo)}</b>
    if (k === 'total') return <b>{plata(f.total)}</b>
    if (k === 'fac') return f.factura ? <span style={{ color: color.ink2 }}>{f.factura.numero}{f.factura.de === 'gn' && <span style={{ marginLeft: 4, fontSize: font.xs, color: color.mut2 }}>Sistema anterior</span>}</span> : <span style={{ color: color.mut2 }}>—</span>
    if (k === 'ven') return <span style={{ color: color.ink2 }}>{f.vendio}</span>
    if (k === 'nota') return f.nota ? <span style={{ color: 'var(--mo-warning-ink)' }} title={`Nota · ${f.nota.de}`}>{f.nota.texto}</span> : <span style={{ color: color.mut2 }}>—</span>
    if (k === 'linea') return <span style={{ color: color.ink2 }}>{{ bdi: 'BDI', zattia: 'Zattia', stunned: 'Stunned' }[f.linea] ?? f.linea}</span>
    return null
  }

  // 🎯 Bruno 2-dic: la impresora abre el modal «Imprimir» (PDF · Ticket · Ticket de regalo); el ticket sigue siendo el del POS.
  const imprimir = (f: FilaVentaLista) => { if (f.kind !== 'pedido') abrirVentana('imprimir', f, false) }

  const acciones = (f: FilaVentaLista) => {
    const a = accionesDeFila(f, puede)
    const cobra = rol('cobrar'), edita = rol('editar-venta')
    const menu: AccionMenu[] = f.kind === 'pedido'
      ? [
          { key: 'ficha', label: 'Ver venta', icono: 'abrir', onClick: () => abrirFicha(f) },
          ...(cobra ? [{ key: 'cobrar', label: 'Cobrar', icono: 'pesos' as const, onClick: () => abrirVentana('cobro', f, false) }] : []),
          { key: 'tn', label: 'Ver el pedido en Tienda Nube ↗', icono: 'abrir', onClick: () => f.link && window.open(f.link, '_blank', 'noopener'), disabled: !f.link },
        ]
      : [
          { key: 'ficha', label: 'Ver venta', icono: 'abrir', onClick: () => abrirFicha(f) },
          ...(cobra ? [{ key: 'cobro', label: 'Registrar cobro', icono: 'pesos' as const, onClick: () => abrirVentana('cobro', f, false), disabled: !(f.saldo > 0), hint: f.saldo > 0 ? undefined : 'No tiene saldo.' }] : []),
          ...(edita ? [{ key: 'editar', label: 'Editar', icono: 'lapiz' as const, onClick: () => abrirVentana('editar', f, false), disabled: f.anulada }] : []),
          // Bruno 23-nov: «que esté en los 3 puntitos como opción facturar… si alguien me pide facturar una venta x». Lo mismo
          // que el ⋯ de la ficha: el flujo de la Caja (A/B, la clienta en el momento) con esa venta elegida.
          ...(rol('facturar-venta') && !f.facturada && !f.anulada && f.tipo === 'venta' ? [{ key: 'fac', label: 'Facturar', icono: 'factura' as const, onClick: () => irACaja('factura', f.id) }] : []),
          { key: 'imprimir', label: 'Imprimir', icono: 'impresora', onClick: () => imprimir(f) },
          ...(rol('cambiar') ? [{ key: 'cambio', label: 'Cambiar producto', icono: 'cambios' as const, onClick: () => cambiarProducto(f), disabled: f.anulada }] : []),
          ...(f.link ? [{ key: 'tn', label: 'Ver el pedido en Tienda Nube ↗', icono: 'abrir' as const, onClick: () => window.open(f.link!, '_blank', 'noopener') }] : []),
          ...(rol('anular') ? [{ key: 'anular', label: 'Cancelar', icono: 'anular' as const, tone: 'danger' as const, onClick: () => abrirFicha(f, 'anular'), disabled: f.anulada }] : []),
        ]
    return (
      <>
        {/* 🎯 Bruno 2-dic: el $ abre el modal «Cobros» (⛔ lleva a la pantalla Cobros): ver si está cobrada y cobrar ahí mismo. */}
        <IconoFila label={f.kind === 'pedido' && !cobra ? 'Sin permiso para cobrar.' : a.cobro.label} verde={a.cobro.verde} apagado={!a.cobro.activo || (f.kind === 'pedido' && !cobra)} onClick={() => (f.kind !== 'pedido' || cobra) && abrirVentana('cobro', f, false)}><Icono nombre="pesos" size={16} /></IconoFila>
        <IconoFila label={edita ? a.editar.label : 'Sin permiso para editar.'} apagado={!a.editar.activo || !edita} onClick={() => edita && abrirVentana('editar', f, false)}><Icono nombre="lapiz" size={16} /></IconoFila>
        <IconoFila label={f.kind === 'pedido' ? 'Un pedido sin pagar no tiene ticket' : 'Imprimir'} apagado={f.kind === 'pedido'} onClick={() => imprimir(f)}><Icono nombre="impresora" size={16} /></IconoFila>
        <MenuAcciones acciones={menu} etiqueta={`Más acciones de la venta ${f.ref}`} vertical alinear="izquierda" />
      </>
    )
  }

  if (nuevaAbierta) {
    return (
      <NuevaVenta marca={marca} onCerrar={() => setNuevaAbierta(false)} onGuardada={() => cargar()}
        onVer={(v) => { verDespues.current = v; setNuevaAbierta(false); cargar() }}
        onFacturar={(v) => { setNuevaAbierta(false); irACaja('factura', v.id) }} />
    )
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: space[4] }}>
      {/* El título «Ventas» lo pone el menú del ERP (`Erp.tsx`) arriba de las pestañas. Sin subtítulo (Darío 19-nov: decía lo obvio). */}

      {error && <Notice tone="danger" onClose={() => setError(null)}>{error}</Notice>}
      {/* Con la ficha abierta el aviso sale adentro de ella (reporte #a7ad2959): acá quedaba tapado. */}
      {aviso && !ficha && <Notice tone="success" onClose={() => setAviso(null)}>{aviso}</Notice>}

      {esAdmin && (
        <ResumenVentas
          titulo={`Vendido · ${(todas ? 'este mes' : nombrePeriodo).toLowerCase()}`} vendido={res.vendido} comparacion={comparacion} dias={dias} hoy={hoy}
          datos={[{ valor: res.ventas.toLocaleString('es-AR'), despues: res.ventas === 1 ? 'venta' : 'ventas' }, { antes: 'Ticket promedio', valor: plata(res.ticket) }]}
          lateral={{ titulo: 'Pendiente de cobro', valor: res.porCobrar, tono: 'aviso', nota: res.sinPagar ? `y ${plata(res.sinPagar)} reservado sin pagar` : undefined }}
        />
      )}

      <div style={{ background: color.surface, border: `1px solid ${color.line}`, borderRadius: 14, overflow: 'hidden' }}>
        <VistasLista vistas={conEnvio ? VISTAS : VISTAS.filter(([k]) => k !== 'cambios')} valor={vista} conteo={conteo} sinRojo={SIN_ROJO} onCambio={(k) => { setVista(k); setSeleccion(new Set()) }} />
        <div style={{ display: 'flex', gap: space[2], flexWrap: 'wrap', alignItems: 'center', padding: 12 }}>
          <BuscadorLista
            valor={q} onCambio={setQ} etiqueta="Buscar en las ventas" placeholder="Número, cliente, DNI / CUIT, producto o factura"
            filtrosActivos={(!todas && !buscandoTodo ? 1 : 0) + (origen ? 1 : 0)}
            filtros={<>
              <FiltroOpciones etiqueta="Período" style={ANCHO_SELECT} opciones={periodos} valor={periodo} onCambio={(k) => { setFicha(null); setPeriodo(k) }} />
              <FiltroOpciones etiqueta="Origen" style={ANCHO_SELECT} opciones={ORIGENES} valor={origen} onCambio={setOrigen} />
              {/* 📱 En el celular «Actualizar» va en la hoja: al lado del buscador y de «Filtros» quedaba solo en un renglón. */}
              {angosta && <Button variant="outline" disabled={cargando} onClick={() => cargar()}>{cargando ? 'Leyendo…' : 'Actualizar'}</Button>}
            </>}
          />
          {!angosta && <PanelColumnas
            columnas={prefs.orden.map((k) => ({ key: k, titulo: COLUMNAS[k][0], visible: prefs.visibles.includes(k), fija: COLUMNAS[k][3] }))}
            onAlternar={(k) => setPrefs(alternarColumna(prefs, k))}
            onMover={(k, d) => setPrefs(moverColumna(prefs, k, d))}
            onRestablecer={() => setPrefs({ ...normalizarPrefs(null) })}
          />}
          {/* Darío 19-nov: «Actualizar» es un ícono solo (gira mientras lee) y la acción principal, «+ Venta» en índigo. */}
          {!angosta && <BotonActualizar cargando={cargando} onClick={() => cargar()} />}
          {rol('nueva-venta') && <Button variant="solid" tone="brand" onClick={() => setNuevaAbierta(true)} style={{ marginLeft: angosta ? undefined : 'auto', gap: 6, height: 36 }}><Icono nombre="mas" size={16} />Venta</Button>}
        </div>
        <ListaTrabajo
          columnas={columnas} filas={deLaHoja} claveDe={(f) => f.id} celda={celda} acciones={acciones} anchoAcciones={120}
          seleccion={seleccion} onSeleccion={setSeleccion} orden={orden} onOrden={setOrden}
          activa={ficha?.fila.id ?? null} onAbrir={(f) => abrirFicha(f)} etiquetaFila={(f) => `la venta ${f.ref}`}
          vacio={!cargando && datos ? (
            <div style={{ padding: space[6] }}>
              <EmptyState title={vista === 'cambios' ? 'Ningún cambio en curso.' : vista === 'todas' ? 'Sin ventas en este período.' : 'Sin ventas.'} />
              {vista !== 'todas' && <div style={{ textAlign: 'center' }}><Button variant="outline" onClick={() => setVista('todas')}>Ver todas</Button></div>}
            </div>
          ) : null}
        />
        {paginas > 1 && (
          <div style={{ padding: '0 16px 8px' }}>
            <Paginacion pagina={hoja} paginas={paginas} total={filas.length} onCambiar={setHoja} singular="venta" plural="ventas" />
          </div>
        )}
        <div style={{ padding: '8px 16px', fontSize: font.sm, color: color.mut, borderTop: `1px solid ${color.bg2}` }}>
          {cargando && !datos ? 'Leyendo…' : buscandoTodo
            ? `${filas.length.toLocaleString('es-AR')} ${filas.length === 1 ? 'venta' : 'ventas'}${delServidor?.cortado ? ' · las más nuevas' : ''}`
            : todas ? `${filas.length.toLocaleString('es-AR')} ${filas.length === 1 ? 'venta' : 'ventas'}`
            : `${filas.length.toLocaleString('es-AR')} de ${(conteo.todas ?? 0).toLocaleString('es-AR')}`}
          {buscando && ' · Buscando…'}
          {filas.some((f) => f.kind === 'pedido') && ' · Pedidos sin pagar: todos los abiertos, de cualquier fecha.'}
          {todas && !buscandoTodo && deAntes?.hayMas && (
            <Button variant="outline" disabled={leyendoMas} onClick={verMas} style={{ marginLeft: 12, height: 30 }}>{leyendoMas ? 'Leyendo…' : 'Ver más'}</Button>
          )}
        </div>
      </div>

      <BarraSeleccion cuantas={elegidas.length} onSoltar={() => setSeleccion(new Set())}>
        <span style={{ color: '#cbd5e1', fontVariantNumeric: 'tabular-nums' }}>{plata(elegidas.reduce((a, f) => a + f.total, 0))}</span>
        <AccionSeleccion icono="bajar" onClick={() => bajarCsv(elegidas)}>Exportar</AccionSeleccion>
      </BarraSeleccion>

      {ficha && (
        <FichaVenta
          // La fila RELEÍDA de la lista, ⛔ la del click: recién anulada seguía diciendo «Retirada · Cobrada» (prueba del corte, 28-oct).
          // `vez`: una acción del ⋯ sobre la venta que YA está abierta la vuelve a disparar (la ficha sólo la lee al montarse).
          key={`${ficha.fila.id}:${ficha.vez ?? 0}`} marca={marca} fila={base.find((f) => f.id === ficha.fila.id) ?? ficha.fila} accionInicial={ficha.accion} puede={puede} conEnvio={conEnvio} conFalla={conFalla} conRedespacho={conRedespacho} conDevolucion={conDevolucion} conRetiro={conEnvio && veRetiro(perfil)}
          onCerrar={() => { setFicha(null); setAviso(null) }} hecho={aviso} cerrarHecho={() => setAviso(null)} onCambio={(t) => { setAviso(t); setVersion((v) => v + 1); cargar() }}
          abrirVentana={(tipo) => abrirVentana(tipo, ficha.fila, true)} irACaja={irACaja}
          version={version}
        />
      )}
      {ventana?.tipo === 'cobro' && (ventana.fila.kind === 'pedido'
        ? // Cobrado, el pedido pasa a ser una VENTA (otro id): la ficha del pedido se cierra, si no quedaba «sin pagar» y con «Cobrar».
          <VentanaCobroPedido marca={marca} fila={ventana.fila} onCerrar={cerrarVentana} onHecho={(t) => { setFicha(null); despuesDeGuardar(t) }} />
        : <VentanaCobro marca={marca} fila={ventana.fila} puede={puede} onCerrar={cerrarVentana} onHecho={despuesDeGuardar} />)}
      {ventana?.tipo === 'imprimir' && <ModalImprimir marca={marca} fila={ventana.fila} onCerrar={cerrarVentana} />}
      {ventana?.tipo === 'editar' && <VentanaEditar marca={marca} fila={ventana.fila} puede={puede} vendedores={vendedores} onCerrar={cerrarVentana} onHecho={despuesDeGuardar} irACaja={(que, id) => (que === 'cambio' ? cambiarProducto(ventana.fila) : irACaja(que, id))} abrirCobro={() => setVentana({ ...ventana, tipo: 'cobro' })} anular={() => abrirFicha(ventana.fila, 'anular')} />}
    </div>
  )
}
