'use client'

/**
 * Reposición **según ventas** de Zattia, Stunned y BDI, con la forma del POS (Bruno y Darío, 12-dic-2026; prototipo
 * https://claude.ai/artifact/At5PiVonU5wBjcN8T5ZgCg). Arriba la barra oscura; debajo **Reposición · Devolución · Historial**.
 *
 * - **Reposición** (depósito → local): la lista sale sola de `lib/reposicion/porVentas.ts`, en dos grupos — **Pedidos** (sólo
 *   Exclusivo online, cantidad fija) y **Reposición** — y «Agregar productos» arma el 3er grupo, **Manual** (sólo en la lista).
 * - **Devolución** (local → depósito) = la Reposición al revés (Bruno 12-dic: ⛔ solicitud): la lista sale sola con lo que
 *   supera el stock ideal en el local (`propuesta`), más «Agregar productos». Cada producto va En bolsa o Libre (Bruno 12-dic: «tiene que ser en bolsa»; era Empaquetado).
 *   🔑 Si una devolución deja un producto con el local en 0, pasa solo a Exclusivo online en Zattia, a «Sin reponer» en Stunned (`quedanEnCero`).
 * - 🔑 **Enviar a preparar** (Bruno 12-dic-2026: «administracion define la reposicion»): la lista queda fija en un pedido
 *   «Para preparar» (uno por línea y sentido; uno nuevo reemplaza al que no se empezó). En la pestaña **Para preparar** (el
 *   espacio de todos, las tres marcas) quien prepara aprieta **Preparar / Recibir** (Configurar › Escaneo: Origen o Destino) y
 *   abre la preparación con el lector (`ArmadoLector.tsx`), que transfiere en Areben Gestión (`api/_repo-armado.js`).
 *   Depósito y Local ven SÓLO esa pestaña (`soloParaPreparar`).
 * - **Imprimir** (el ícono): 80 mm, A4 y, en la Devolución, las etiquetas de 10 × 15 (`ModalImprimirRepo.tsx`).
 *
 * En BDI no hay selector de línea, ni «para exhibir», ni etiquetas, ni En bolsa / Libre: son de la ropa.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useSesion } from '@/components/SesionProvider'
import { pideDelLocal, puedeVer, soloParaPreparar } from '@/lib/permisos'
import { leerNoEncontrados } from '@/lib/alertas/cliente'
import { useTnPromo } from '@/components/productos/useTnImages'
import { useRecargarDatos } from '@/components/productos/BotonRecargar'
import { puedeEliminarTn } from '@/components/caducados/eliminarTn'
import { imagenDe, indexarTn, matchTn } from '@/lib/tn'
import { construirInv } from '@/lib/reposicion/inventario'
import { normNombre } from '@/lib/caducados'
import { aplicarCats } from '@/lib/reposicion/core'
import { CAMPO_LINEA, cfgVentas, decidirTodo, hoyAR, listaLlevar, type FilaVentas, type LineaZ } from '@/lib/reposicion/porVentas'
import { esStunned, ETIQUETA_LINEA } from '@/lib/lineas'
import { apagarProductos, localPorProducto, pasarAExclusivoOnline, quedanEnCero } from '@/lib/reposicion/sinReponer'
import { conIngresos, DIAS_AVISO, fechaCorta, listaPreparacion, listoParaLocal, porProveedor, type FilaPreparacion } from '@/lib/reposicion/enPreparacion'
import { filasDevolucionBdi, grupoBdi } from '@/lib/reposicion/devolucionBdi'
import { reposicionPDFFilas } from '@/lib/reposicion/pdf'
import { escaneoDe, escaneoPorDefecto } from '@/lib/reposicion/escaneo'
import { conTitulos, eligeOrden, guardarOrden, leerOrden, ordenarLista, tieneDosGrupos, type OrdenLista } from '@/lib/reposicion/orden'
import { agregar, buscarParaAgregar, filasManual, maximoAgregar, type Agregados } from '@/lib/reposicion/manual'
import { conBolsa, pedidoDevolucion, propuesta, ROTULO_PRIORIDAD, vendidasPorProducto, type GrupoPropuesta } from '@/lib/reposicion/solicitud'
import type { Producto } from '@/lib/etl/tipos'
import type { PapelRollo } from '@/lib/reposicion/rollo'
import { useReposicion } from './useReposicion'
import { ArmadoLector } from './ArmadoLector'
import { HistorialArmados } from './HistorialArmados'
import { ParaPreparar, useParaPreparar } from './ParaPreparar'
import { PedirLocal, prodDePedido, TextoMotivo, usePideLocal } from './PedirLocal'
import { losQueVan, repartir, sacarDelLocal, sumarLoDelLocal } from '@/lib/reposicion/pideLocal'
import { ConfigRepo } from './ConfigRepo'
import { ModalImprimirRepo } from './ModalImprimirRepo'
import { BuscadorFundas, useExhibicionRepo } from './GrupoExhibicion'
import { enRecorridoDePared, esExhib, esLugar, lugarMal, type LineaExhib } from '@/lib/reposicion/exhibicion'
import { BuscadorManual, ListaRepo, type GrupoLista, type ProdLista, type VarLista } from './ListaRepo'
import { BarraRepo, ChipMarca, IconoInfo, IconoMarca, PALABRA_MARCA, Pastilla, type Marca } from './partes'
import { empaquetados, imprimirEtiquetasDevolucion } from './etiquetasDevolucion'
import { avisoBolsa, GRUPO_EXHIBICION, tituloDeLinea, conCambios, descontarReservas, grupoDe, GRUPOS_REPOSICION, numerosDeFila, numerosEnPedidos, paraPedidoFila, pedidosDeLoQueSeLleva, reservadasEnPedidos, separarNegativos, sumarDeudaVieja, textoPedidos, unidadesEnPedidos, type NroPedido, type NegativoSinPedido } from '@/lib/reposicion/paraPedido'
import { cambiarCantidadesArmado, enviarAPreparar, leerHoy, leerPedidosSinArmar, pedidoDesde, prepararPedido, resolverArmado, resumenArmado, storeDeLinea, talle, trabado, type Armado, type LineaPedido, type Sentido, numeroMayorista, type PedidosSinArmar, type SentidoArmado } from '@/lib/reposicion/armado'
import { codigoPedido } from '@/lib/erp/mayorista.core.js'
import { cambiarCantidades, transferidoDe } from '@/lib/reposicion/armado.core.js'
import { Button, EmptyState, Esqueleto, Icono, Modal, Notice, SelectorLinea, TBody, THead, TableWrap, Td, Th, Tr, color, font, space, useConfirmar, useToast } from '@/components/ui'

type Pestana = Sentido | 'preparar' | 'pedir' | 'historial'

const SIN_PEDIDOS: PedidosSinArmar = { prendas: [], noLeidas: 0 }
const VACIO: Record<Sentido, Record<string, number>> = { llevar: {}, devolver: {} }
const veces = (n: number) => (n === 1 ? '1 vez' : `${n} veces`)

export function ReposicionZattia({ allProductos }: { allProductos: Producto[] }) {
  const { marca, perfil, setMarca } = useSesion()
  const toast = useToast()
  const { confirmar } = useConfirmar()
  const rep = useReposicion(marca)
  const { cfg } = rep
  const { recargar, cargando: recargando } = useRecargarDatos()
  // La misma regla que Caducados: configurar lo pueden Darío y Bruno.
  const puedeMarcar = puedeEliminarTn(perfil)

  const bdi = marca === 'bdi'
  // «Listo para local» en Zattia también lo toca Lorena, que sabe cuándo terminan de etiquetar (Darío, 16-dic-2026).
  const puedeListo = puedeMarcar || (!bdi && normNombre(perfil?.name) === 'LORENA REYES')
  // Depósito y Local: sólo «Para preparar» (Bruno 12-dic-2026: «no necesitan ver que tiene que reponer»).
  const solo = soloParaPreparar(perfil, bdi ? 'bdi' : 'zattia')
  // Stunned desde BDI cambia la marca y la pantalla se vuelve a montar: la línea elegida se pasa por la pestaña del navegador.
  const [linea, setLinea] = useState<LineaZ>(() => {
    if (bdi) return 'bdi'
    const pedida = typeof window !== 'undefined' ? window.sessionStorage.getItem('repo-linea') : null
    if (pedida) window.sessionStorage.removeItem('repo-linea')
    return pedida === 'stunned' ? 'stunned' : 'zattia'
  })
  const [vuelta, setVuelta] = useState(0)
  // «Pedir» es SÓLO del Local, y por ahora sólo de Zattia (Bruno 30-dic-2026).
  const puedePedir = linea === 'zattia' && pideDelLocal(perfil, 'zattia')
  /** Lo que pidió el Local a mano. */
  const delLocal = usePideLocal(linea, linea === 'zattia' && (!solo || puedePedir), vuelta)
  // Zattia · Stunned · BDI en un solo selector de la barra (12-dic-2026), sólo con las marcas que la cuenta ve.
  const lineasBarra = (['zattia', 'stunned', 'bdi'] as const).filter((l) => !!perfil && puedeVer(perfil, l === 'bdi' ? 'bdi' : 'zattia', 'reposicion'))
  const elegirLinea = (l: string) => {
    // La pestaña sigue al cambiar de marca (la pantalla se vuelve a montar).
    if (l === 'bdi' || bdi) window.sessionStorage.setItem('repo-tab', tab)
    if (l === 'bdi') return setMarca('bdi')
    if (bdi) {
      window.sessionStorage.setItem('repo-linea', l)
      return setMarca('zattia')
    }
    setLinea(l as LineaZ)
    limpiar()
    setBuscando(false)
  }
  // 🔑 Los productos con una revisión de stock ABIERTA en Alertas (Bruno 30-nov): llevan la marca «No encontrado».
  const [noEncontrados, setNoEncontrados] = useState<Record<string, { veces: number; desde: string | null }>>({})
  useEffect(() => {
    let vivo = true
    leerNoEncontrados(bdi ? 'bdi' : 'zattia', linea)
      .then((v) => vivo && setNoEncontrados(v))
      .catch(() => vivo && setNoEncontrados({}))
    return () => {
      vivo = false
    }
  }, [bdi, linea])
  // Las categorías y las fotos salen de la Tienda Nube DE LA LÍNEA: Stunned tiene la suya (`docs/lineas.md`).
  const tnIdx = useTnPromo(linea)
  const prodById = useMemo(() => Object.fromEntries(allProductos.map((p) => [String(p.id), p])) as Record<string, Producto>, [allProductos])
  const hoy = hoyAR()
  const cv = cfgVentas(cfg, linea)
  const vv = rep.vvPorDias[cv.ventanaDias]
  // Sólo las variantes de la línea elegida: la única marca de Stunned es el prefijo del SKU.
  const inv = useMemo(
    () => aplicarCats(construirInv(rep.rawInv, prodById, tnIdx ?? indexarTn([]), rep.s7, vv ?? {}), cfg.catsOff).filter((it) => esStunned(it.sku) === (linea === 'stunned')),
    [rep.rawInv, prodById, tnIdx, rep.s7, vv, cfg.catsOff, linea],
  )
  // «Ordenar por» (Bruno 15-dic-2026): el mismo en la preparación y los papeles; se recuerda en esta compu, uno POR MARCA.
  const [ordenes, setOrdenes] = useState<Partial<Record<LineaZ, OrdenLista>>>({})
  const ordenDe = (lin: LineaZ) => ordenes[lin] ?? leerOrden(lin)
  const elegirOrden = (lin: LineaZ, o: OrdenLista) => {
    setOrdenes((x) => ({ ...x, [lin]: o }))
    guardarOrden(lin, o)
  }
  // Los pedidos web sin preparar (Zattia 1-nov-2026, Stunned 12-nov): dicen qué negativos del Local son de un pedido. Se piden
  // A LA PAR del stock (15-dic-2026: antes salían después y la lista se reacomodaba). `undefined` = leyendo · `null` = no se
  // pudieron leer. Al actualizar valen los de la lectura anterior de la línea hasta que llegan los nuevos.
  const [lectura, setLectura] = useState<{ linea: LineaZ; clave: string; datos: PedidosSinArmar | null } | null>(null)
  const claveLectura = `${linea}|${rep.vuelta}`
  const pedidosLeidos = lectura && lectura.linea === linea ? lectura.datos : undefined
  const leyendoPedidos = lectura?.clave !== claveLectura
  useEffect(() => {
    if (!rep.vuelta) return
    let vivo = true
    leerPedidosSinArmar(linea)
      .then((d) => vivo && setLectura({ linea, clave: claveLectura, datos: d }))
      .catch(() => vivo && setLectura({ linea, clave: claveLectura, datos: null }))
    return () => {
      vivo = false
    }
  }, [linea, claveLectura, rep.vuelta])
  // Lo del Local (Pedido, negativos) es de Zattia y Stunned: en BDI el pedido sale del depósito.
  const pedidosWeb = bdi ? SIN_PEDIDOS : pedidosLeidos
  const enPedidos = useMemo(() => unidadesEnPedidos(inv, pedidosWeb?.prendas ?? []), [inv, pedidosWeb])
  const numeros = useMemo(() => numerosEnPedidos(inv, pedidosWeb?.prendas ?? []), [inv, pedidosWeb])
  // 🔑 Negativo sin pedido = error de stock, ⛔ se repone (Darío, 12-nov-2026): va a «A revisar».
  const reservadas = useMemo(() => reservadasEnPedidos(inv, pedidosWeb?.prendas ?? []), [inv, pedidosWeb])
  const { inv: invCalculo, revisar } = useMemo(
    () => {
      if (!pedidosWeb) return { inv, revisar: [] as NegativoSinPedido<(typeof inv)[number]>[] }
      const separar = (x: typeof inv) => separarNegativos(conCambios(descontarReservas(x, reservadas), numeros), enPedidos)
      // La deuda vieja ⛔ hace pedir de nuevo lo ya llevado, pero sigue en «A revisar».
      const real = separar(inv)
      const sinDeuda = sumarDeudaVieja(inv, pedidosWeb.prendas, pedidosWeb.llevado)
      return sinDeuda === inv ? real : { inv: separar(sinDeuda).inv, revisar: real.revisar }
    },
    [inv, reservadas, enPedidos, numeros, pedidosWeb],
  )
  // BDI: cada variante sabe cuánto tiene en pedidos sin preparar, y el depósito guarda al menos eso (`decidir`).
  const invBdi = useMemo(() => {
    if (!bdi || !pedidosLeidos) return invCalculo
    const res = reservadasEnPedidos(invCalculo, pedidosLeidos.prendas)
    return invCalculo.map((it) => ({ ...it, reservadoPedidos: res[it.vid] || 0 }))
  }, [bdi, pedidosLeidos, invCalculo])
  // Zattia: lo que entró de una compra está en preparación hasta «Listo para local». ⛔ Se guarda `cfgCalc`, siempre `cfg`.
  const cfgCalc = useMemo(() => (linea === 'zattia' ? conIngresos(cfg, rep.ingresos) : cfg), [linea, cfg, rep.ingresos])
  const filas = useMemo(() => decidirTodo(invBdi, cfgCalc, hoy, linea), [invBdi, cfgCalc, hoy, linea])
  const filaDe = useMemo(() => new Map(filas.map((f) => [f.it.vid, f])), [filas])
  const fotoDe = useCallback((it: { sku?: string; name: string }) => (tnIdx ? imagenDe({ sku: it.sku ?? null, name: it.name }, tnIdx) : null), [tnIdx])
  const ubicDe = useMemo(() => Object.fromEntries(inv.map((it) => [it.vid, it.ubic || ''])) as Record<string, string>, [inv])
  const llevar = useMemo(() => listaLlevar(filas), [filas])
  // Lo que se está etiquetando (BDI 6-dic-2026, Zattia 16-dic): en Zattia, sólo lo de la línea que todavía está en el depósito.
  const enPrep = useMemo(() => {
    if (bdi) return listaPreparacion(cfgCalc, hoy, (pid) => prodById[pid]?.name)
    const enDep = new Map(inv.filter((it) => it.deposito > 0).map((it) => [String(it.pid), it.name]))
    return listaPreparacion(cfgCalc, hoy, (pid) => enDep.get(pid)).filter((f) => enDep.has(f.pid))
  }, [bdi, cfgCalc, hoy, prodById, inv])
  const onListo = async (pids: string[], proveedor?: string) => {
    if (proveedor && !(await confirmar({ titulo: `${proveedor}: ¿listo para local?`, tono: 'brand', ok: 'Listo para local', mensaje: `${pids.length} ${pids.length === 1 ? 'producto pasa' : 'productos pasan'} a Reposición.` }))) return
    const hasta = bdi ? undefined : (rep.lastUpdate ?? undefined)
    if (!(await rep.cambiarCfg((c) => listoParaLocal(c, pids, hasta)))) toast.error('No se pudo guardar «Listo para local». Probá de nuevo.')
  }
  // BDI: la devolución sale de la lista que decidió Darío (4-nov-2026).
  const filasDevolver = useMemo(() => (bdi ? filasDevolucionBdi(filas) : filas), [bdi, filas])
  const vendidasProd = useMemo(() => (vv ? vendidasPorProducto(vv) : undefined), [vv])
  const propuestaDev = useMemo(() => propuesta(filasDevolver, {}, vendidasProd, bdi ? grupoBdi : undefined), [filasDevolver, vendidasProd, bdi])
  const exhibidos = useMemo(() => filas.filter((f) => f.d.modo.modo === 'exhibido'), [filas])
  const exclusivos = useMemo(() => filas.filter((f) => f.d.modo.modo === 'online'), [filas])

  const [tabElegida, setTab] = useState<Pestana>(() => {
    const t = typeof window !== 'undefined' ? window.sessionStorage.getItem('repo-tab') : null
    if (t) window.sessionStorage.removeItem('repo-tab')
    return t === 'devolver' || t === 'preparar' || t === 'historial' ? t : 'llevar'
  })
  const tab: Pestana = solo ? (tabElegida === 'pedir' && puedePedir ? 'pedir' : 'preparar') : tabElegida
  const sentido: Sentido = tab === 'devolver' ? 'devolver' : 'llevar'
  // Lo cambiado a mano sin la preparación abierta; abierta, manda la preparación (Darío, 17-oct-2026).
  const [corregidas, setCorregidas] = useState<Record<Sentido, Record<string, number>>>(VACIO)
  const [agregados, setAgregados] = useState<Record<Sentido, Agregados>>(VACIO)
  const [buscando, setBuscando] = useState(false)
  const [configOpen, setConfigOpen] = useState(false)
  const [infoOpen, setInfoOpen] = useState(false)
  /** Qué se imprime: la lista de la pestaña o un pedido de «Para preparar» (de cualquier línea). */
  const [imprimir, setImprimir] = useState<{ linea: LineaZ; sentido: SentidoArmado; pedido: LineaPedido[] } | null>(null)
  const [syncing, setSyncing] = useState(false)
  const limpiar = (s?: Sentido) => {
    setCorregidas((x) => (s ? { ...x, [s]: {} } : VACIO))
    setAgregados((x) => (s ? { ...x, [s]: {} } : VACIO))
    if (s !== 'devolver') {
      exhib.limpiar()
      setCargandoExhib(false)
    }
  }

  const [armados, setArmados] = useState<Record<Sentido, Armado | null>>({ llevar: null, devolver: null })
  /** El pedido «Para preparar» sin empezar de cada sentido (de esta línea). */
  const [pedidosEnv, setPedidosEnv] = useState<Record<Sentido, Armado | null>>({ llevar: null, devolver: null })
  // BDI: las fundas para la pared (Bruno 23-dic-2026). Con la preparación abierta mandan las de la preparación.
  const exhib = useExhibicionRepo({ activo: bdi && !solo, clave: rep.vuelta, enviadas: pedidosEnv.llevar?.pedido ?? [], ubicDe })
  const [cargandoExhib, setCargandoExhib] = useState(false)
  const abierto = (s: Sentido) => (armados[s]?.estado === 'en_curso' ? armados[s] : null)
  const armLlevar = abierto('llevar')
  const armDev = abierto('devolver')

  // ── Reposición ─────────────────────────────────────────────────────────────────────────────
  const lineaArmLlevar = useMemo(() => new Map((armLlevar?.pedido ?? []).map((l) => [l.vid, l])), [armLlevar])
  const calcLlevar = useMemo(() => new Set(llevar.map((f) => f.it.vid)), [llevar])
  /** Lo calculado: sin la preparación, la lista; con ella, lo que la preparación tiene (salvo lo Manual). */
  const baseLlevar = useMemo(() => {
    if (!armLlevar) return llevar
    const en = new Set(armLlevar.pedido.filter((l) => !l.manual && !l.exhib).map((l) => l.vid))
    return [...llevar.filter((f) => en.has(f.it.vid)), ...[...en].filter((v) => !calcLlevar.has(v)).flatMap((v) => (filaDe.get(v) ? [filaDe.get(v)!] : []))]
  }, [armLlevar, llevar, calcLlevar, filaDe])
  const manualSinArmado = useMemo(() => filasManual(filas, agregados.llevar, calcLlevar, cfg, linea, hoy), [filas, agregados.llevar, calcLlevar, cfg, linea, hoy])
  const manualLlevar: FilaVentas[] = useMemo(() => (armLlevar ? armLlevar.pedido.filter((l) => l.manual).flatMap((l) => (filaDe.get(l.vid) ? [filaDe.get(l.vid)!] : [])) : manualSinArmado), [armLlevar, filaDe, manualSinArmado])
  const cantLlevar = (f: FilaVentas, manual = false) => (armLlevar ? (lineaArmLlevar.get(f.it.vid)?.cant ?? 0) : manual ? (agregados.llevar[f.it.vid] ?? 0) : (corregidas.llevar[f.it.vid] ?? f.d.llevar))
  const paraPedido = (f: FilaVentas) => (armLlevar ? (lineaArmLlevar.get(f.it.vid)?.paraPedido ?? 0) : paraPedidoFila(f, enPedidos, cantLlevar(f), numeros))
  /** Las marcas de la variante: con la preparación abierta, las de la preparación (quedaron congeladas al abrirla). */
  const marcasLlevar = (f: FilaVentas, manual: boolean) => {
    const l = lineaArmLlevar.get(f.it.vid)
    const fm = manual && !armLlevar ? manualSinArmado.find((x) => x.it.vid === f.it.vid) : null
    const exhibir = l ? l.exhibir : (fm ?? f).d.exhibir
    const soloAlarma = l ? !!l.soloAlarma : (fm ?? f).d.soloAlarma
    const n = cantLlevar(f, manual)
    const pp = manual ? 0 : paraPedido(f)
    const out: { m: Marca; title: string; texto?: string }[] = []
    const nros = textoPedidos(armLlevar ? l?.nros : pedidosDeLoQueSeLleva(numerosDeFila(f, numeros), f.it.local, n))
    if (pp > 0) out.push({ m: 'pedido', ...(nros ? { texto: nros } : {}), title: `${pp} para pedido: las primeras que se escanean van a la bolsa de pedidos` })
    if (exhibir && n > pp) out.push({ m: 'exhibir', title: 'Local en 0: la primera va con alarma, etiqueta de precio y etiqueta de formas de pago' })
    if (soloAlarma && n > pp + (exhibir ? 1 : 0)) out.push({ m: 'alarma', title: 'Todas con alarma, ninguna con etiqueta de precio' })
    const ne = noEncontrados[f.it.vid]
    if (ne) out.push({ m: 'noEncontrado', title: `La preparación no lo encontró en el depósito ${veces(ne.veces)}: administración está revisando el stock.` })
    return out
  }

  // ── Devolución ─────────────────────────────────────────────────────────────────────────────
  const lineaArmDev = useMemo(() => new Map((armDev?.pedido ?? []).map((l) => [l.vid, l])), [armDev])
  const enPropuesta = useMemo(() => new Set(propuestaDev.flatMap((g) => g.variantes.map((v) => v.f.it.vid))), [propuestaDev])
  const gruposDev = useMemo(() => (armDev ? propuestaDev.map((g) => ({ ...g, variantes: g.variantes.filter((v) => lineaArmDev.has(v.f.it.vid)) })).filter((g) => g.variantes.length) : propuestaDev), [armDev, propuestaDev, lineaArmDev])
  // Con la preparación abierta, lo que ⛔ está en el cálculo de hoy: lo agregado a mano va a Manual; lo demás (la
  // devolución grande de BDI, una solicitud vieja, lo que dejó de sobrar) sigue en Devolución, ⛔ «Agregado a mano».
  const fueraDev: FilaVentas[] = useMemo(
    () => (armDev ? armDev.pedido.filter((l) => !enPropuesta.has(l.vid) && !l.manual).flatMap((l) => (filaDe.get(l.vid) ? [filaDe.get(l.vid)!] : [])) : []),
    [armDev, enPropuesta, filaDe],
  )
  const manualDev: FilaVentas[] = useMemo(
    () => (armDev ? armDev.pedido.filter((l) => !enPropuesta.has(l.vid) && l.manual).flatMap((l) => (filaDe.get(l.vid) ? [filaDe.get(l.vid)!] : [])) : filas.filter((f) => (agregados.devolver[f.it.vid] || 0) > 0 && !enPropuesta.has(f.it.vid))),
    [armDev, enPropuesta, filaDe, filas, agregados.devolver],
  )
  const cantDev = (vid: string, sobra: number) => (armDev ? (lineaArmDev.get(vid)?.cant ?? 0) : (corregidas.devolver[vid] ?? sobra))
  const bolsaDe = (p: { pid: string; name: string; sku?: string }): boolean | undefined => {
    if (bdi) return undefined
    if (armDev) return armDev.pedido.some((l) => l.pid === p.pid && l.bolsa)
    return conBolsa(p, cv.bolsaProd)
  }
  const sinBolsaBdi = (p: LineaPedido[]) => (bdi ? p.map(({ bolsa: _b, ...l }) => l) : p)
  const pedidoDev = () =>
    sinBolsaBdi(
      pedidoDevolucion(
        propuestaDev,
        corregidas.devolver,
        cv.bolsaProd,
        manualDev.map((f) => ({ f, cant: agregados.devolver[f.it.vid] || 0 })),
      ),
    )
  const pedidoLlevar = (enPedidosAhora: Record<string, number>, numerosAhora: Record<string, NroPedido[]>) => [...pedidoDesde(llevar, cantLlevar, true, enPedidosAhora, manualSinArmado, numerosAhora), ...enRecorridoDePared(exhib.lineas)]
  // Lo que pidió el Local (Bruno 30-dic-2026): se suma a la lista calculada. La misma orden ⛔ se repite; otra orden, se mandan los dos.
  const calculado = pedidoLlevar(enPedidos, numeros)
  const repartoLocal = repartir(delLocal.pedidos, calculado, (vid) => filaDe.get(vid)?.it.deposito ?? 0, numeros)
  const conLoDelLocal = (p: LineaPedido[], nros: Record<string, NroPedido[]>) => sumarLoDelLocal(p, delLocal.pedidos, repartir(delLocal.pedidos, p, (vid) => filaDe.get(vid)?.it.deposito ?? 0, nros), (vid, n) => (filaDe.get(vid) ? lineaNueva('llevar', filaDe.get(vid)!, n, true) : undefined))
  const pedidoActual = (s: Sentido): LineaPedido[] => abierto(s)?.pedido ?? (s === 'llevar' ? conLoDelLocal(calculado, numeros) : pedidoDev())

  // La info de Tienda Nube de la devolución: alta y precio promocional (Darío, 19-oct-2026).
  const infoTn = (g: { pid: string; name: string; sku?: string }) => {
    if (!tnIdx) return null
    const p = prodById[g.pid]
    const tn = matchTn({ sku: p?.sku ?? g.sku ?? null, name: p?.name ?? g.name }, tnIdx)
    if (!tn) return 'No está en Tienda Nube'
    const promo = !!tn.promo_price && tn.promo_price > 0 && (!tn.price || tn.promo_price < tn.price)
    return [tn.created_at ? `Alta en Tienda Nube ${new Date(tn.created_at).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit' })}` : null, promo ? 'en promo' : null].filter(Boolean).join(' · ')
  }

  const actualizar = async () => {
    if (syncing) return
    setSyncing(true)
    try {
      await Promise.all([rep.traer(), recargar()])
      limpiar()
    } finally {
      setSyncing(false)
    }
  }

  // ── La preparación ─────────────────────────────────────────────────────────────────────────
  const [preparando, setPreparando] = useState<Sentido | null>(null)
  /** Lo que el Local manda al Depósito por un pedido mayorista (Stunned): va aparte de la Devolución común. */
  const [mayorista, setMayorista] = useState<Armado | null>(null)
  const [abriendo, setAbriendo] = useState(false)
  const VACIOS = { armado: null, pedido: null }
  const traerArmados = async (l: LineaZ = linea) => {
    const [a, b] = await Promise.all([leerHoy(l, 'llevar').catch(() => VACIOS), leerHoy(l, 'devolver').catch(() => VACIOS)])
    setArmados({ llevar: a.armado, devolver: b.armado })
    setPedidosEnv({ llevar: a.pedido, devolver: b.pedido })
    return { llevar: a.armado, devolver: b.armado }
  }
  // Preparar un pedido de otra línea cambia la línea (y con BDI la marca, que vuelve a montar la pantalla): al llegar, se abre.
  const [alMontar] = useState<{ linea: string; sentido: Sentido } | null>(() => {
    const x = typeof window !== 'undefined' ? window.sessionStorage.getItem('repo-preparar') : null
    if (!x) return null
    window.sessionStorage.removeItem('repo-preparar')
    try {
      return JSON.parse(x)
    } catch {
      return null
    }
  })
  const abrirAlLlegar = useRef<{ linea: string; sentido: Sentido } | null>(alMontar)
  useEffect(() => {
    void (async () => {
      const a = await traerArmados(linea)
      const ir = abrirAlLlegar.current
      if (ir && ir.linea === linea) {
        abrirAlLlegar.current = null
        if (a[ir.sentido]?.estado === 'en_curso') setPreparando(ir.sentido)
      }
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linea])
  // «Para preparar»: los pedidos de las bases que la cuenta ve.
  const storesVistas = [...new Set(lineasBarra.map(storeDeLinea))]
  const pp = useParaPreparar(storesVistas.length ? storesVistas : [bdi ? 'bdi' : 'zattia'], vuelta)
  const [ocupado, setOcupado] = useState<string | null>(null)

  // ── Cambiar cantidades con la preparación abierta: se guardan en ella (Darío, 17-oct-2026) ──
  const cambiosCant = useRef<Record<Sentido, Record<string, LineaPedido>>>({ llevar: {}, devolver: {} })
  const timerCant = useRef<Record<Sentido, ReturnType<typeof setTimeout> | null>>({ llevar: null, devolver: null })
  const subirCantidades = async (s: Sentido, id: string) => {
    const cambios = Object.values(cambiosCant.current[s])
    cambiosCant.current[s] = {}
    if (!cambios.length) return
    try {
      const d = await cambiarCantidadesArmado(linea, id, cambios)
      setArmados((x) => ({ ...x, [s]: d.armado }))
      if (Object.keys(d.topes || {}).length) toast.aviso('No se puede pedir menos de lo que ya se escaneó.')
    } catch (e) {
      toast.error('No se pudo guardar la cantidad: ' + (e as Error).message)
      await traerArmados()
    }
  }
  const cambiarEnArmado = (s: Sentido, a: Armado, cambios: LineaPedido[]) => {
    // Se ve al instante; el servidor confirma (y no deja bajar de lo ya escaneado).
    const { pedido } = cambiarCantidades(a.pedido, cambios, a.escaneos, transferidoDe(a.transfer))
    setArmados((x) => ({ ...x, [s]: x[s] ? { ...x[s]!, pedido } : x[s] }))
    for (const c of cambios) cambiosCant.current[s][c.vid] = c
    if (timerCant.current[s]) clearTimeout(timerCant.current[s]!)
    timerCant.current[s] = setTimeout(() => void subirCantidades(s, a.id), 800)
  }
  /** El renglón de la preparación de una variante que todavía no está en ella. */
  const lineaNueva = (s: Sentido, f: FilaVentas, n: number, manual: boolean): LineaPedido | undefined => {
    if (s === 'llevar') return (manual ? pedidoDesde([], () => 0, true, {}, filasManual(filas, { [f.it.vid]: n }, new Set(), cfg, linea, hoy)) : pedidoDesde([f], () => n, true))[0]
    const [l] = sinBolsaBdi(pedidoDevolucion([], {}, cv.bolsaProd, [{ f, cant: n }]))
    if (l && !manual) delete l.manual
    return l
  }
  const onCant = (s: Sentido, f: FilaVentas, n: number, manual: boolean) => {
    const a = abierto(s)
    if (!a) {
      if (manual) setAgregados((x) => ({ ...x, [s]: agregar(x[s], f, n, s) }))
      else setCorregidas((x) => ({ ...x, [s]: { ...x[s], [f.it.vid]: Math.max(0, Math.min(maximoAgregar(f, s), n)) } }))
      return
    }
    const prev = a.pedido.find((l) => l.vid === f.it.vid)
    const base = prev ?? lineaNueva(s, f, Math.max(1, n), manual)
    if (base) cambiarEnArmado(s, a, [{ ...base, cant: Math.max(0, Math.min(maximoAgregar(f, s), n)) }])
  }
  const onBolsa = (pid: string, v: boolean) => {
    // Lo elegido queda recordado por producto, como siempre (Darío, 15-oct-2026).
    rep.guardarCfg({ ...cfg, [CAMPO_LINEA[linea]]: { ...cv, bolsaProd: { ...cv.bolsaProd, [pid]: v } } })
    if (armDev) cambiarEnArmado('devolver', armDev, armDev.pedido.filter((l) => l.pid === pid).map((l) => ({ ...l, bolsa: v })))
  }
  // Con la preparación abierta y la lista a la vista, se vuelve a mirar cada 20 s: lo cambiado en otra compu aparece solo.
  const idsAbiertos = `${armLlevar?.id ?? ''}|${armDev?.id ?? ''}`
  useEffect(() => {
    if (idsAbiertos === '|' || preparando) return
    const r = setInterval(() => {
      if (Object.keys(cambiosCant.current.llevar).length || Object.keys(cambiosCant.current.devolver).length) return
      void traerArmados()
    }, 20_000)
    return () => clearInterval(r)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsAbiertos, preparando, linea])
  // Mientras una está «transfiriendo», se vuelve a mirar cada 30 s: o termina, o a los 90 s queda trabada (12-oct-2026).
  const hayTransfiriendo = armados.llevar?.estado === 'transfiriendo' || armados.devolver?.estado === 'transfiriendo'
  useEffect(() => {
    if (!hayTransfiriendo) return
    const t = setInterval(() => void traerArmados(), 30_000)
    return () => clearInterval(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hayTransfiriendo, linea])
  // 🔴 Recién transferida, la lista sigue igual hasta que se actualiza el stock: prepararla de nuevo pediría dos veces lo mismo.
  const transferidoDespues = (a: Armado | null) => a?.estado === 'transferido' && !!a.cerrado_en && (!rep.lastUpdate || rep.lastUpdate.getTime() < new Date(a.cerrado_en).getTime())
  const esperandoStock = transferidoDespues(armados.llevar) || transferidoDespues(armados.devolver)

  const [ahora, setAhora] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setAhora(Date.now()), 60_000)
    return () => clearInterval(t)
  }, [])
  const edadMin = rep.lastUpdate ? Math.max(0, Math.round((ahora - rep.lastUpdate.getTime()) / 60000)) : null
  const antiguedad = edadMin == null ? '' : edadMin < 60 ? `hace ${edadMin} min` : edadMin < 1440 ? `hace ${Math.floor(edadMin / 60)} h` : `hace ${Math.floor(edadMin / 1440)} d`

  /** «Enviar a preparar» (Bruno 12-dic-2026): la lista queda fija en un pedido; uno nuevo reemplaza al que no se empezó. */
  const onEnviar = async (s: Sentido) => {
    if (abierto(s)) return
    const mal = s === 'llevar' ? lugarMal(exhib.lineas) : null
    if (mal) return toast.aviso(mal)
    let enPedidosAhora: Record<string, number> = {}
    let numerosAhora: Record<string, NroPedido[]> = {}
    if (s === 'llevar') {
      // La lista sale de los pedidos: hasta leerlos no se sabe qué negativo se lleva.
      if (leyendoPedidos) return toast.aviso('Leyendo los pedidos web. Probá de nuevo en unos segundos.')
      // «Pedido» (Zattia 1-nov-2026, Stunned 12-nov): al mandar se vuelven a leer, para congelar lo último.
      if (!bdi) {
        let aviso = ''
        try {
          const d = await leerPedidosSinArmar(linea)
          enPedidosAhora = unidadesEnPedidos(inv, d.prendas)
          numerosAhora = numerosEnPedidos(inv, d.prendas)
          if (d.noLeidas > 0) aviso = `No se pudieron leer ${d.noLeidas === 1 ? '1 pedido' : `${d.noLeidas} pedidos`}: esos productos no van a avisar «Pedido».`
        } catch {
          aviso = 'No se pudieron leer los pedidos web: ningún producto va a avisar «Pedido». Conviene reintentar.'
        }
        if (aviso && !(await confirmar({ titulo: 'Pedidos web sin leer', tono: 'warning', ok: 'Enviar igual', mensaje: aviso }))) return
      }
    }
    const base = s === 'llevar' ? pedidoLlevar(enPedidosAhora, numerosAhora) : pedidoDev()
    const pedido = s === 'llevar' ? conLoDelLocal(base, numerosAhora) : base
    const van = s === 'llevar' ? losQueVan(delLocal.pedidos, repartir(delLocal.pedidos, base, (vid) => filaDe.get(vid)?.it.deposito ?? 0, numerosAhora), base, numerosAhora) : []
    if (!pedido.length) return toast.aviso(s === 'llevar' ? 'No hay productos para reponer.' : 'No hay productos para devolver.')
    // Una lista con stock viejo pide lo que ya se movió ayer.
    if (edadMin != null && edadMin >= 360 && !(await confirmar({ titulo: `Stock desactualizado (${antiguedad})`, tono: 'warning', ok: 'Enviar igual', mensaje: 'Conviene actualizar el stock antes de enviar.' }))) return
    const ant = pedidosEnv[s]
    if (ant && !(await confirmar({ titulo: `¿Reemplazar el pedido de las ${hhmm(ant.enviado?.en ?? ant.creado_en)}?`, tono: 'brand', ok: 'Enviar de nuevo', mensaje: 'Todavía no se empezó a preparar. El nuevo lo reemplaza, con la lista de ahora.' }))) return
    setAbriendo(true)
    try {
      const d = await enviarAPreparar(linea, s, pedido, van)
      setPedidosEnv((x) => ({ ...x, [s]: d.pedido }))
      // Lo cambiado a mano ya quedó en el pedido.
      limpiar(s)
      setBuscando(false)
      setVuelta((v) => v + 1)
      const n = pedido.reduce((x, l) => x + l.cant, 0)
      toast.ok(`Enviado a preparar: ${n} ${n === 1 ? 'producto' : 'productos'}.`)
    } catch (e) {
      toast.error((e as Error).message)
      void traerArmados()
    } finally {
      setAbriendo(false)
    }
  }

  /** Preparar desde «Para preparar»: el pedido pasa a ser la preparación de siempre, en su línea. */
  const onPrepararPedido = async (a: Armado) => {
    setOcupado(a.id)
    try {
      const abierta = a.estado === 'para_preparar' ? (await prepararPedido(a.linea, a.id)).armado : a
      setVuelta((v) => v + 1)
      if (abierta.sentido !== 'llevar' && abierta.sentido !== 'devolver') {
        // De un mayorista: la pantalla pasa a Stunned (desde BDI cambia la marca y se toca de nuevo, ya «En preparación»).
        if (bdi) {
          window.sessionStorage.setItem('repo-tab', 'preparar')
          window.sessionStorage.setItem('repo-linea', a.linea)
          return setMarca('zattia')
        }
        if (a.linea !== linea) {
          setLinea(a.linea)
          limpiar()
        }
        return setMayorista(abierta)
      }
      const sentido = abierta.sentido
      if (a.linea === linea) {
        setArmados((x) => ({ ...x, [sentido]: abierta }))
        setPedidosEnv((x) => ({ ...x, [sentido]: null }))
        return setPreparando(sentido)
      }
      // Otra línea: se cambia y se abre al llegar.
      abrirAlLlegar.current = { linea: a.linea, sentido }
      if (storeDeLinea(a.linea) !== storeDeLinea(linea)) {
        window.sessionStorage.setItem('repo-preparar', JSON.stringify({ linea: a.linea, sentido }))
        window.sessionStorage.setItem('repo-tab', 'preparar')
        if (a.linea !== 'bdi') window.sessionStorage.setItem('repo-linea', a.linea)
        return setMarca(a.linea === 'bdi' ? 'bdi' : 'zattia')
      }
      setLinea(a.linea)
      limpiar()
    } catch (e) {
      toast.error((e as Error).message)
      setVuelta((v) => v + 1)
    } finally {
      setOcupado(null)
    }
  }

  const onResolver = async (a: Armado) => {
    try {
      await resolverArmado(a.linea, a.id, false)
      setVuelta((v) => v + 1)
      if (a.linea === linea) await traerArmados()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  /** 🔑 Devolución que deja el local en 0 ⇒ el producto pasa solo a Exclusivo online (Zattia, Bruno 25-dic-2026) o a «Sin reponer» (Stunned, 12-dic). */
  const alQuedarEnCero = async (fin: Armado) => {
    // ⛔ Lo de un mayorista: el Local lo manda porque se vendió, ⛔ porque deje de reponerse (Bruno 28-dic-2026).
    if (fin.sentido !== 'devolver') return
    const aOnline = linea === 'zattia'
    const pids = quedanEnCero(fin.pedido, transferidoDe(fin.transfer), localPorProducto(inv)).filter((pid) => (aOnline ? cv.modosProd[pid]?.modo !== 'online' : !cfg.apagados.includes(pid)))
    if (!pids.length) return
    const destino = aOnline ? 'Exclusivo online' : '«Sin reponer»'
    if (!(await rep.cambiarCfg((c) => (aOnline ? pasarAExclusivoOnline(c, pids) : apagarProductos(c, pids))))) {
      toast.error(`El local quedó en 0, pero no se pudo pasar a ${destino}. Hacelo en Configurar.`)
      return
    }
    toast.ok(pids.length === 1 ? `El local quedó en 0: el producto pasó a ${destino}.` : `El local quedó en 0: ${pids.length} productos pasaron a ${destino}.`)
  }

  // ── Imprimir ───────────────────────────────────────────────────────────────────────────────
  /** La posición de un renglón: la de hoy si es de esta línea; si no, la que quedó en el pedido al mandarlo. */
  const posDe = (lin: LineaZ, l: LineaPedido) => (lin === linea ? ubicDe[l.vid] : '') || l.ubic || ''
  /** Reposición: en el orden elegido, el mismo de la preparación (`orden.ts`). La Devolución, como viene. */
  const enRecorrido = (s: SentidoArmado, lin: LineaZ, pedido: LineaPedido[]) => (s === 'llevar' ? ordenarLista(pedido, ordenDe(lin), (l) => posDe(lin, l)) : pedido)
  const rotuloDe = (s: SentidoArmado) => { const n = numeroMayorista(s); return n != null ? `Mayorista ${codigoPedido(n)}` : s === 'devolver' ? 'Devolución' : 'Reposición' }
  const papelDe = (s: SentidoArmado, pedido: LineaPedido[], lin: LineaZ = linea): PapelRollo => {
    // Lo de un mayorista va todo en UNA bolsa, la del número: ⛔ «En bolsa / Libre» por renglón.
    const sinBolsa = lin === 'bdi' || numeroMayorista(s) != null
    const filasP = enRecorrido(s, lin, pedido).map((l) => {
      const marcas: string[] = []
      if (s === 'llevar') {
        if (l.paraPedido) marcas.push(avisoBolsa(l.nros))
        const ne = lin === linea ? noEncontrados[l.vid] : undefined
        if (ne) marcas.push(`No encontrado ${veces(ne.veces)}`)
        if (l.exhib) marcas.push(l.exhib.lugar ? `Exhibición ${l.exhib.lugar}` : 'Exhibición: falta el lugar')
        if (l.caja) marcas.push(`Caja cerrada de ${l.caja}`)
      } else if (!sinBolsa) marcas.push(l.bolsa ? 'En bolsa' : 'Libre')
      return { cant: l.cant, nombre: `${l.name} · ${talle(l.size) || 'Única'}`, posicion: s === 'llevar' ? posDe(lin, l) : '', sku: l.sku, marcas }
    })
    const suma = (fn: (l: LineaPedido) => number) => pedido.reduce((x, l) => x + fn(l), 0)
    const pie =
      s === 'llevar'
        ? suma((l) => l.paraPedido || 0) > 0
          ? [{ k: 'Pedidos', v: suma((l) => l.paraPedido || 0) }]
          : []
        : sinBolsa
          ? []
          : [
              { k: 'En bolsa', v: suma((l) => (l.bolsa ? l.cant : 0)) },
              { k: 'Libres', v: suma((l) => (l.bolsa ? 0 : l.cant)) },
            ]
    return { titulo: `${rotuloDe(s)} ${ETIQUETA_LINEA[lin]}`.toUpperCase(), filas: filasP, pie }
  }
  const imprimirA4 = (s: SentidoArmado, pedido: LineaPedido[], lin: LineaZ = linea) =>
    reposicionPDFFilas(
      // Al papel va sólo lo que se hace (Darío, 11-oct): ni stock ni ventas, ni «para exhibir» (lo avisa el escaneo).
      // Por posición o variante ⛔ hay títulos (saldrían repetidos): el pedido lo dice el renglón. Con el número, siempre.
      enRecorrido(s, lin, pedido).map((l) => ({ nota: l.exhib ? `Lugar: ${l.exhib.lugar || '______'}` : s === 'llevar' && l.paraPedido && (l.nros?.length || (ordenDe(lin) !== 'grupo' && tieneDosGrupos(pedido))) ? avisoBolsa(l.nros) : undefined, ubic: s === 'llevar' ? posDe(lin, l) : '', name: l.name, size: l.size, sku: l.sku, mover: l.cant, grupo: s === 'llevar' ? (conTitulos(pedido, ordenDe(lin)) ? tituloDeLinea(l) : undefined) : lin === 'bdi' ? 'Devolución' : l.bolsa ? 'En bolsa' : 'Libre' })),
      lin,
      lin === linea ? rep.lastUpdate : null,
      s === 'llevar' ? 'Reposición del local' : numeroMayorista(s) != null ? `${rotuloDe(s)} · Al Depósito` : 'Devolución al depósito',
    )

  if (rep.cargando && !rep.rawInv.length) return <Esqueleto forma="tabla" filas={8} />
  if (rep.error)
    return (
      <Notice tone="danger" icon="⚠">
        No se pudo cargar la reposición: {rep.error}{' '}
        <Button size="sm" variant="outline" tone="danger" onClick={() => void rep.traer()}>
          Reintentar
        </Button>
      </Notice>
    )

  const enPreparacion = mayorista ?? (preparando ? abierto(preparando) : null)
  if (enPreparacion)
    return (
      <ArmadoLector
        armado={enPreparacion}
        inv={inv}
        allProductos={allProductos}
        campaniaEtiqueta={cfg.campaniaEtiqueta ?? null}
        escaneo={escaneoDe(cfg, linea, enPreparacion.sentido)}
        orden={ordenDe(enPreparacion.linea)}
        onOrden={(o) => elegirOrden(enPreparacion.linea, o)}
        fotoDe={fotoDe}
        onSalir={() => {
          setPreparando(null)
          setMayorista(null)
          setVuelta((v) => v + 1)
          void traerArmados()
        }}
        onTerminado={(transferido, fin) => {
          setPreparando(null)
          setMayorista(null)
          setVuelta((v) => v + 1)
          void traerArmados()
          if (transferido && fin) void alQuedarEnCero(fin)
          // La transferencia ya está en Areben Gestión: el stock se lee de nuevo.
          if (transferido) void actualizar()
        }}
      />
    )

  // ── Lo que se muestra ──────────────────────────────────────────────────────────────────────
  const varLlevar = (f: FilaVentas, manual: boolean): VarLista => {
    const a = armLlevar
    const ya = a ? (a.escaneos?.[f.it.vid] || 0) + (transferidoDe(a.transfer)[f.it.vid] || 0) : 0
    const fija = !manual && grupoDe(paraPedido(f)) === 'pedidos'
    return {
      vid: f.it.vid,
      talle: talle(f.it.size) || 'Única',
      sku: f.it.sku,
      cant: cantLlevar(f, manual),
      max: maximoAgregar(f, 'llevar'),
      min: Math.min(ya, maximoAgregar(f, 'llevar')),
      fija,
      marcas: marcasLlevar(f, manual),
      motivo: manual ? 'Agregado a mano' : f.d.porque,
      celdas: [
        { k: 'Local', v: f.it.local, tono: f.it.local <= 1 ? 'da' : undefined },
        { k: 'Depósito', v: f.it.deposito },
        { k: 'Venta semanal', v: f.d.porSemana.toLocaleString('es-AR'), tono: f.d.vendidas ? 'ok' : undefined },
        { k: 'Stock ideal', v: f.d.objetivo ?? '—' },
      ],
    }
  }
  const prodsDe = <T,>(items: T[], filaDeItem: (x: T) => FilaVentas, varDe: (x: T) => VarLista, extra?: (f: FilaVentas, vars: VarLista[]) => Partial<ProdLista>): ProdLista[] => {
    const out: ProdLista[] = []
    for (const x of items) {
      const f = filaDeItem(x)
      const ult = out[out.length - 1]
      if (ult && ult.pid === f.it.pid) ult.vars.push(varDe(x))
      else out.push({ pid: f.it.pid, name: f.it.name, cat: f.it.cat, foto: fotoDe(f.it), nuevo: f.d.nuevo, vars: [varDe(x)] })
    }
    if (extra) for (const p of out) Object.assign(p, extra(filaDe.get(p.vars[0].vid)!, p.vars))
    return out
  }
  const ventaSemanal = (f: FilaVentas): ProdLista['venta'] => ({ k: 'Venta semanal', v: f.d.porSemana.toLocaleString('es-AR') })

  const gruposLlevar: GrupoLista[] = [
    ...GRUPOS_REPOSICION.map((g) => ({ g, filas: baseLlevar.filter((f) => cantLlevar(f) > 0 || armLlevar).filter((f) => grupoDe(paraPedido(f)) === g.clave) }))
      .filter((x) => x.filas.length)
      .map(({ g, filas: fs }) => ({
        clave: g.clave,
        titulo: g.titulo,
        ayuda: g.clave === 'pedidos' ? 'Exclusivo online: se repone sólo para el pedido' : undefined,
        prods: prodsDe(fs, (f) => f, (f) => varLlevar(f, false), (f) => ({ venta: ventaSemanal(f) })),
      })),
  ]
  const lineasExhib: LineaExhib[] = armLlevar ? armLlevar.pedido.filter(esExhib) : exhib.lineas
  const repetido = (l: LineaExhib) => lineasExhib.some((x) => x !== l && x.exhib.lugar === l.exhib.lugar)
  if (bdi && (lineasExhib.length || (cargandoExhib && !armLlevar)))
    gruposLlevar.push({
      ...GRUPO_EXHIBICION,
      // Un renglón por lugar: la misma funda puede ir a más de uno.
      prods: lineasExhib.map((l) => {
        const f = filaDe.get(`${l.pid}_${l.sid}`)
        return {
          pid: l.pid, name: l.name, cat: f?.it.cat ?? '', foto: fotoDe(l),
          vars: [{
            vid: l.vid, talle: talle(l.size) || 'Única', sku: l.sku, cant: 1, max: 1, min: 1, marcas: [],
            lugar: { valor: l.exhib.lugar, mal: !esLugar(l.exhib.lugar) || repetido(l), ...(armLlevar ? {} : { cambiar: (t: string) => exhib.ponerLugar(l.exhib.ref, t) }) },
            celdas: f ? [{ k: 'Local', v: f.it.local }, { k: 'Depósito', v: f.it.deposito }, { k: 'Venta semanal', v: f.d.porSemana.toLocaleString('es-AR') }] : [],
          }],
        }
      }),
      pie: armLlevar ? undefined : <BuscadorFundas inv={inv} lineas={lineasExhib} fotoDe={fotoDe} onAgregar={exhib.agregar} />,
    })
  const varDev = (f: FilaVentas, sobra: number, manual: boolean): VarLista => {
    const a = armDev
    const ya = a ? (a.escaneos?.[f.it.vid] || 0) + (transferidoDe(a.transfer)[f.it.vid] || 0) : 0
    const ne = noEncontrados[f.it.vid]
    return {
      vid: f.it.vid,
      talle: talle(f.it.size) || 'Única',
      sku: f.it.sku,
      cant: manual ? (armDev ? (lineaArmDev.get(f.it.vid)?.cant ?? 0) : agregados.devolver[f.it.vid] || 0) : cantDev(f.it.vid, sobra),
      max: maximoAgregar(f, 'devolver'),
      min: Math.min(ya, maximoAgregar(f, 'devolver')),
      marcas: ne ? [{ m: 'noEncontrado', title: `La preparación no lo encontró ${veces(ne.veces)}: administración está revisando el stock.` }] : [],
      motivo: manual ? 'Agregado a mano' : undefined,
      celdas: manual
        ? [
            { k: 'Local', v: f.it.local },
            { k: 'Stock ideal', v: f.d.objetivo ?? '—' },
            { k: 'Venta semanal', v: f.d.porSemana.toLocaleString('es-AR') },
          ]
        : [
            { k: 'Local', v: f.it.local },
            { k: 'Stock ideal', v: f.d.objetivo ?? '—' },
            { k: 'Sobran', v: sobra, tono: 'dev' },
          ],
    }
  }
  const prodDev = (g: GrupoPropuesta): ProdLista => {
    const f0 = g.variantes[0].f
    return {
      pid: g.pid,
      name: g.name,
      cat: g.cat,
      foto: fotoDe(f0.it),
      nuevo: f0.d.nuevo,
      info: [ROTULO_PRIORIDAD[g.prioridad], infoTn(g), g.semanas != null ? `${g.semanas.toLocaleString('es-AR')} semanas de stock` : null].filter(Boolean).join(' · '),
      venta: { k: `Vendidas en ${cv.ventanaDias} días`, v: String(g.vendidas) },
      bolsa: bolsaDe(g),
      vars: g.variantes.map((v) => varDev(v.f, v.sobra, false)),
    }
  }
  const prodsFueraDev = prodsDe(
    fueraDev,
    (f) => f,
    (f) => varDev(f, Math.max(0, f.it.local - (f.d.objetivo ?? 0)), false),
    (f) => ({ bolsa: bolsaDe(f.it) }),
  )
  // Lo Exclusivo online que quedó en el local va primero y en su grupo (Bruno 22-dic: «que en devolución siempre aparezcan»).
  const esOnline = (g: GrupoPropuesta) => g.variantes[0].f.d.modo.modo === 'online'
  const devOnline = gruposDev.filter(esOnline).map(prodDev), devResto = [...gruposDev.filter((g) => !esOnline(g)).map(prodDev), ...prodsFueraDev]
  const gruposDevLista: GrupoLista[] = [
    ...(devOnline.length ? [{ clave: 'online' as const, titulo: 'Exclusivo online', ayuda: 'No se exhibe en el local: vuelve al depósito', prods: devOnline }] : []),
    ...(devResto.length ? [{ clave: 'devolucion' as const, titulo: 'Devolución', ayuda: 'Lo que supera el stock ideal en el local', prods: devResto }] : []),
  ]

  const manuales = sentido === 'llevar' ? manualLlevar : manualDev
  const prodsManual = prodsDe(
    manuales,
    (f) => f,
    (f) => (sentido === 'llevar' ? varLlevar(f, true) : varDev(f, 0, true)),
    (f) => (sentido === 'llevar' ? { venta: ventaSemanal(f) } : { bolsa: bolsaDe(f.it) }),
  )
  const enLista = new Set([...(sentido === 'llevar' ? [...calcLlevar, ...Object.keys(agregados.llevar)] : [...enPropuesta, ...Object.keys(agregados.devolver)]), ...(abierto(sentido)?.pedido.map((l) => l.vid) ?? [])])
  const buscador = buscando ? (
    <BuscadorManual
      sentido={sentido}
      onCerrar={() => setBuscando(false)}
      buscar={(q) => {
        const r = buscarParaAgregar(filas, q, linea, sentido)
        return { cortado: r.cortado, filas: r.filas.map((f) => ({ vid: f.it.vid, pid: f.it.pid, name: f.it.name, talle: talle(f.it.size) || 'Única', hay: maximoAgregar(f, sentido), foto: fotoDe(f.it), enLista: enLista.has(f.it.vid) })) }
      }}
      onAgregar={(vid) => {
        const f = filaDe.get(vid)
        if (f) onCant(sentido, f, 1, true)
      }}
    />
  ) : null
  const grupoManual: GrupoLista[] = prodsManual.length || buscando ? [{ clave: 'manual', titulo: 'Manual', prods: prodsManual, pie: buscador }] : []
  // Lo del Local va pegado a Pedidos; lo que espera stock y los insumos, al final y fuera de la cuenta de productos.
  const vivos = sentido === 'llevar' && !armLlevar ? delLocal.pedidos.filter((p) => p.estado === 'pendiente' || p.estado === 'para_preparar') : []
  const grupoLocal = (clave: 'local' | 'insumos' | 'sinstock', titulo: string, prods: ProdLista[]): GrupoLista[] => (prods.length ? [{ clave, titulo, prods }] : [])
  const delCalculo = new Map(calculado.map((l) => [l.vid, l.cant]))
  const onSacarDelLocal = async (id: string, name: string) => {
    if (!(await confirmar({ titulo: `¿Sacar ${name}?`, tono: 'danger', ok: 'Sacar', mensaje: 'Lo pidió el Local. Lo va a ver como «Sacado por Administración».' }))) return
    try {
      await sacarDelLocal(linea, id)
    } catch (e) {
      toast.error((e as Error).message)
    }
    await delLocal.leer()
  }
  const totalDe = (vid: string) => (delCalculo.get(vid) ?? 0) + vivos.reduce((s, p) => s + (p.vid === vid ? (repartoLocal[p.id]?.va ?? 0) : 0), 0)
  // Lorena puede sacar lo que pidió el Local mientras ⛔ se envió; el Local lo ve (Bruno 30-dic-2026).
  const conSacar = (p: (typeof vivos)[number], x: ProdLista): ProdLista => ({ ...x, sacar: p.estado === 'pendiente' && 'x' })
  const prodLocal = (p: (typeof vivos)[number], n: number): ProdLista => conSacar(p, prodDePedido(p, n, p.tipo === 'insumo' ? null : fotoDe(p), <span style={{ display: 'inline-flex', gap: space[2], alignItems: 'center' }}><TextoMotivo p={p} />{p.tipo === 'producto' && totalDe(p.vid) > n && <Pastilla tono="br">En total {totalDe(p.vid)}</Pastilla>}</span>))
  const gLocal = grupoLocal('local', 'Pedido del Local', vivos.filter((p) => repartoLocal[p.id]?.va).map((p) => prodLocal(p, repartoLocal[p.id].va)))
  const gAparte = [
    ...grupoLocal('insumos', 'Insumos', vivos.filter((p) => p.tipo === 'insumo').map((p) => prodLocal(p, p.cant))),
    ...grupoLocal('sinstock', 'Sin stock en el Depósito', vivos.filter((p) => repartoLocal[p.id]?.espera).map((p) => conSacar(p, prodDePedido(p, repartoLocal[p.id].espera, fotoDe(p), <TextoMotivo p={p} />)))),
  ]
  const grupos = sentido === 'llevar' ? [...gruposLlevar.filter((g) => g.clave === 'pedidos'), ...gLocal, ...gruposLlevar.filter((g) => g.clave !== 'pedidos'), ...grupoManual] : [...gruposDevLista, ...grupoManual]

  const todas = grupos.flatMap((g) => g.prods.flatMap((p) => p.vars))
  const total = todas.reduce((s, v) => s + v.cant, 0)
  const variantes = todas.filter((v) => v.cant > 0).length
  const cuenta = (m: Marca) => todas.filter((v) => v.cant > 0 && v.marcas.some((x) => x.m === m)).length
  const totalPedidos = sentido === 'llevar' ? baseLlevar.reduce((s, f) => s + paraPedido(f), 0) : 0
  const nEmpaquetados = sentido === 'devolver' && !bdi ? empaquetados(pedidoActual('devolver')) : 0

  const a = abierto(sentido)
  const trabada = armados[sentido]?.estado === 'revisar' || armados[sentido]?.estado === 'transfiriendo'
  const hayCorregidas = !a && (Object.keys(corregidas[sentido]).length > 0 || Object.keys(agregados[sentido]).length > 0 || (sentido === 'llevar' && exhib.tocado))

  const pendientesPreparar = (pp.pedidos ?? []).filter((x) => x.estado !== 'transferido').length
  const pestanas: { key: Pestana; label: string; badge?: number }[] = [
    { key: 'llevar' as Pestana, label: 'Reposición', badge: armLlevar ? resumenArmado(armLlevar.pedido, {}).pedidas : llevar.reduce((s, f) => s + cantLlevar(f), 0) + exhib.lineas.length + Object.values(repartoLocal).reduce((s, r) => s + r.va, 0) },
    { key: 'devolver' as Pestana, label: 'Devolución', badge: armDev ? resumenArmado(armDev.pedido, {}).pedidas : propuestaDev.reduce((s, g) => s + g.variantes.reduce((x, v) => x + cantDev(v.f.it.vid, v.sobra), 0), 0) },
    { key: 'preparar' as Pestana, label: 'Para preparar', badge: pendientesPreparar },
    { key: 'pedir' as Pestana, label: 'Pedir' },
    { key: 'historial' as Pestana, label: 'Historial' },
  ].filter((t) => (t.key === 'pedir' ? puedePedir : !solo || t.key === 'preparar'))
  const pedidoEnv = pedidosEnv[sentido]
  const botonEnviar = a ? 'En preparación' : pedidoEnv ? 'Enviar de nuevo' : 'Enviar a preparar'
  /** El botón Preparar / Recibir de un pedido: el escaneo de su línea (la config de la otra marca no está leída: va por defecto). */
  const escaneoDePedido = (x: Armado) => (storeDeLinea(x.linea) === storeDeLinea(linea) ? escaneoDe(cfg, x.linea, x.sentido) : escaneoPorDefecto(x.linea, x.sentido))

  return (
    <>
      <BarraRepo
        izquierda={
          <>
            <Link href="/inicio" className="repo-tbtn" aria-label="Volver al monitor" style={{ textDecoration: 'none' }}>
              ‹ Monitor
            </Link>
            <div style={{ lineHeight: 1.2 }}>
              <div style={{ fontSize: font.xl, fontWeight: 800, color: color.sideActiveInk }}>Reposición</div>
              <div style={{ fontSize: font.sm, color: edadMin != null && edadMin >= 360 ? color.sideWarn : color.sideInk2 }}>
                {rep.lastUpdate ? `Stock ${antiguedad} · ${rep.lastUpdate.toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}` : 'Stock sin fecha de actualización'}
              </div>
            </div>
            {/* En «Para preparar» se ven las tres marcas: la barra queda igual, bloqueada (Bruno 12-dic: «la vista no puede cambiar tanto»). */}
            <SelectorLinea oscuro linea={linea} lineas={[...lineasBarra]} onChange={elegirLinea} bloqueado={tab === 'preparar'} />
            <nav className="repo-tabs" aria-label="Pestañas">
              {pestanas.map((t) => (
                <button key={t.key} type="button" aria-current={tab === t.key ? 'page' : undefined} onClick={() => { setTab(t.key); setBuscando(false) }}>
                  {t.label}
                  {!!t.badge && <span className="repo-tab-n">{t.badge.toLocaleString('es-AR')}</span>}
                </button>
              ))}
            </nav>
          </>
        }
        derecha={
          <>
            {!solo && (
              <button type="button" className="repo-tbtn icono" onClick={() => setInfoOpen(true)} aria-label="Cómo se calcula" title="Cómo se calcula">
                <IconoInfo />
              </button>
            )}
            {/* Configurar, sólo Darío y Bruno (Darío, 12-oct-2026). */}
            {puedeMarcar && (
              <button type="button" className="repo-tbtn" onClick={() => setConfigOpen(true)}>
                Configurar
              </button>
            )}
            <button type="button" className="repo-tbtn" onClick={() => void actualizar()} disabled={syncing || recargando} title="Vuelve a leer el stock y las ventas de Areben Gestión">
              {syncing || recargando ? 'Actualizando…' : 'Actualizar'}
            </button>
          </>
        }
      />

      {tab === 'preparar' ? (
        <ParaPreparar
          pedidos={pp.pedidos}
          error={pp.error}
          sinMayorista={pp.sinMayorista}
          escaneoDe={escaneoDePedido}
          ocupado={ocupado}
          onPreparar={(x) => void onPrepararPedido(x)}
          onImprimir={(x) => setImprimir({ linea: x.linea, sentido: x.sentido, pedido: x.pedido })}
          onResolver={onResolver}
        />
      ) : tab === 'pedir' ? (
        <PedirLocal key={linea} linea={linea} filas={filas} calculado={calculado} numeros={numeros} pedidos={delLocal.pedidos} insumos={delLocal.insumos} error={delLocal.error} fotoDe={fotoDe} alCambiar={delLocal.leer} />
      ) : tab === 'historial' ? (
        <HistorialArmados linea={linea} fotoDe={fotoDe} />
      ) : pedidosLeidos === undefined ? (
        // Sin los pedidos la lista ⛔ se dibuja: saldría sin el grupo Pedidos y con otras cantidades (Bruno, 14-dic-2026).
        <Esqueleto forma="tabla" filas={8} />
      ) : (
        <>
          <EstadoPreparacion armado={armados[sentido]} onResolver={(x) => void onResolver(x)} />
          {pedidoEnv && !a && (
            <div style={{ marginBottom: space[3] }}>
              <Notice tone="warning">
                <b>Para preparar</b> · enviado a las {hhmm(pedidoEnv.enviado?.en ?? pedidoEnv.creado_en)}
                {pedidoEnv.enviado?.por ? ` por ${pedidoEnv.enviado.por}` : ''} · {resumenArmado(pedidoEnv.pedido, {}).pedidas} productos.
              </Notice>
            </div>
          )}
          {sentido === 'llevar' && enPrep.length > 0 && <EnPreparacionCartel filas={enPrep} porCompra={!bdi} puede={puedeListo} listo={(pids, proveedor) => void onListo(pids, proveedor)} />}
          {sentido === 'llevar' && pedidosLeidos === null && (
            <div style={{ marginBottom: space[3] }}>
              <Notice tone="warning" icon="⚠">
                {bdi ? 'No se pudieron leer los pedidos web: la lista puede llevar fundas que son de un pedido.' : 'No se pudieron leer los pedidos web: la lista no separa lo que va a la bolsa.'}
              </Notice>
            </div>
          )}

          {sentido === 'llevar' && exhib.error && (
            <div style={{ marginBottom: space[3] }}>
              <Notice tone="warning" icon="⚠">No se pudo leer Exhibición: la lista puede no tener sus fundas. Actualizá antes de enviar.</Notice>
            </div>
          )}

          <div style={{ display: 'flex', alignItems: 'center', gap: space[2], flexWrap: 'wrap', marginBottom: space[3] }}>
            <span style={{ fontSize: font.md, color: color.ink2, marginRight: space[1] }}>
              <b>{total}</b> {total === 1 ? 'producto' : 'productos'} · {variantes} {variantes === 1 ? 'variante' : 'variantes'}
            </span>
            {totalPedidos > 0 && <ChipMarca m="pedido" texto={`${totalPedidos} para pedido`} title="Van a la bolsa de pedidos, no al local" />}
            {cuenta('exhibir') > 0 && <ChipMarca m="exhibir" texto={`${cuenta('exhibir')} para exhibir`} title="La primera va con alarma, etiqueta de precio y etiqueta de formas de pago" />}
            {cuenta('alarma') > 0 && <ChipMarca m="alarma" texto={`${cuenta('alarma')} con alarma, sin precio`} title="Todas con alarma, ninguna con etiqueta de precio" />}
            {sentido === 'devolver' && !bdi && nEmpaquetados > 0 && <Pastilla tono="dev">{nEmpaquetados} en bolsa</Pastilla>}
            {hayCorregidas && (
              <Button size="sm" variant="ghost" onClick={() => limpiar(sentido)}>
                ↺ Restablecer cantidades
              </Button>
            )}
            <span style={{ marginLeft: 'auto', display: 'flex', gap: space[2], alignItems: 'center' }}>
              <Button variant="outline" aria-label="Imprimir" title="Imprimir" disabled={!total} onClick={() => setImprimir({ linea, sentido, pedido: pedidoActual(sentido) })} style={{ height: 44, width: 44, padding: 0 }}>
                <Icono nombre="impresora" size={20} />
              </Button>
              {!trabada && (
                <Button
                  variant="solid"
                  tone="brand"
                  loading={abriendo}
                  onClick={() => void onEnviar(sentido)}
                  disabled={!!a || !total || esperandoStock}
                  title={a ? `${a.persona || 'Alguien'} la está preparando: se sigue desde «Para preparar»` : esperandoStock ? 'Actualizá el stock: la lista todavía no descuenta lo transferido' : undefined}
                  style={{ height: 44, minWidth: 170, fontSize: font.lg }}
                >
                  {botonEnviar}
                </Button>
              )}
            </span>
          </div>

          {sentido === 'llevar' && grupos.length > 0 && (
            <div aria-label="Qué dice cada ícono" style={{ display: 'flex', alignItems: 'center', gap: space[3], flexWrap: 'wrap', marginBottom: space[3], fontSize: font.sm, color: color.mut }}>
              {(bdi ? (['pedido', 'noEncontrado'] as Marca[]) : (['pedido', 'exhibir', 'alarma', 'noEncontrado'] as Marca[])).map((m) => (
                <span key={m} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <IconoMarca m={m} />
                  {PALABRA_MARCA[m]}
                </span>
              ))}
            </div>
          )}

          {!grupos.length && !gAparte.length ? (
            <EmptyState
              icon="🎉"
              title={sentido === 'llevar' ? 'No hay productos para reponer' : 'No hay productos para devolver'}
              hint={sentido === 'llevar' ? 'El local tiene su stock ideal, o lo que falta no está en el depósito.' : 'Nada en el local supera su stock ideal.'}
              dashed
            />
          ) : (
            <ListaRepo
              grupos={[...grupos, ...gAparte]}
              onCant={(vid, n) => {
                const f = filaDe.get(vid)
                if (!f) return
                const manual = grupos.find((g) => g.clave === 'manual')?.prods.some((p) => p.vars.some((v) => v.vid === vid)) ?? false
                onCant(sentido, f, n, manual)
              }}
              onBolsa={sentido === 'devolver' && !bdi ? onBolsa : undefined}
              onSacar={(pid, vid) => {
                const suyo = vivos.find((p) => p.id === pid)
                if (suyo) return void onSacarDelLocal(suyo.id, suyo.name)
                const pared = lineasExhib.find((l) => l.vid === vid)
                if (pared) return void exhib.sacar(pared.exhib.ref)
                for (const f of manuales.filter((x) => x.it.pid === pid)) onCant(sentido, f, 0, true)
              }}
            />
          )}
          {!buscando && !trabada && (
            <div style={{ marginTop: space[3], display: 'flex', gap: space[2], flexWrap: 'wrap' }}>
              <Button variant="outline" onClick={() => setBuscando(true)} title={sentido === 'llevar' ? 'Buscar un producto y agregarlo a la lista' : 'Buscar un producto del local y agregarlo a la devolución'}>
                + Agregar productos
              </Button>
              {sentido === 'llevar' && exhib.disponible && !cargandoExhib && !lineasExhib.length && !a && (
                <Button variant="outline" onClick={() => setCargandoExhib(true)} title="Fundas para la pared del local">
                  Exhibición
                </Button>
              )}
            </div>
          )}
          {sentido === 'llevar' && revisar.length > 0 && <RevisarNegativos filas={revisar} />}

          {exhibidos.length > 0 && (
            <p style={{ marginTop: space[4], fontSize: font.sm, color: color.mut }}>
              Todo exhibido, fuera de las listas: {new Set(exhibidos.map((f) => f.it.pid)).size} productos · {[...new Set(exhibidos.map((f) => f.d.modo.motivo))].join(' · ')}
            </p>
          )}
          {exclusivos.length > 0 && (
            <p style={{ marginTop: space[2], fontSize: font.sm, color: color.mut }}>Exclusivo online, sólo se lleva lo vendido: {new Set(exclusivos.map((f) => f.it.pid)).size} productos</p>
          )}
        </>
      )}

      {imprimir && (
        <ModalImprimirRepo
          titulo={`${rotuloDe(imprimir.sentido)} ${ETIQUETA_LINEA[imprimir.linea]}`}
          devolucion={imprimir.sentido !== 'llevar'}
          papel={papelDe(imprimir.sentido, imprimir.pedido, imprimir.linea)}
          onA4={() => imprimirA4(imprimir.sentido, imprimir.pedido, imprimir.linea)}
          etiquetas={imprimir.sentido === 'devolver' && imprimir.linea !== 'bdi' ? { n: empaquetados(imprimir.pedido), imprimir: () => imprimirEtiquetasDevolucion(imprimir.pedido, imprimir.linea) } : null}
          orden={imprimir.sentido === 'llevar' && eligeOrden(imprimir.pedido) ? { valor: ordenDe(imprimir.linea), conGrupo: tieneDosGrupos(imprimir.pedido), elegir: (o) => elegirOrden(imprimir.linea, o) } : null}
          onCerrar={() => setImprimir(null)}
        />
      )}

      <Modal abierto={infoOpen} onCerrar={() => setInfoOpen(false)} titulo="Cómo se calcula" pie={<Button variant="solid" tone="brand" onClick={() => setInfoOpen(false)}>Listo</Button>}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: space[3], fontSize: font.base, color: color.ink2 }}>
          {bdi ? (
            <>
              <p style={{ margin: 0 }}>
                <b>Stock ideal</b>: {cv.minimoBajo} por variante; {cv.minimoModelo} en los modelos que venden {cv.umbralModelo} o más fundas por semana, si el diseño vendió {cv.ventaDisenoMin} o más en {cv.ventanaDias} días; {cv.minimo} si el diseño vende {cv.umbralSemana} o más por semana. Lo que vende mucho suma reserva para {cv.coberturaDias} días.
              </p>
              <p style={{ margin: 0 }}>
                <b>Reposición</b>: lo que falta para llegar al stock ideal. Siempre quedan {cv.reservaDeposito} en el depósito para la venta online. Los vidrios, mínimo {cv.minimoTemplado}; los que venden {cv.umbralCaja} o más por semana van por caja de {cv.cajaTemplado}, cuando en el local quedan {cv.diasPedidoTemplado} días de venta o menos. Los accesorios que venden {cv.umbralAccesorio} o más por semana tienen en el local lo que se vende en {cv.diasAccesorio} días.
              </p>
              <p style={{ margin: 0 }}>
                <b>Devolución</b>: las fundas que vuelven al depósito. Los diseños que se cierran vuelven enteros; en los demás queda 1 por modelo.
              </p>
            </>
          ) : (
            <>
              <p style={{ margin: 0 }}>
                <b>Stock ideal</b>: {cv.minimoBajo} por variante (1 exhibida + reserva); {cv.minimo} si vende {cv.umbralSemana} o más por semana. Lo que vende mucho suma reserva para {cv.coberturaDias} días.
              </p>
              <p style={{ margin: 0 }}>
                <b>Reposición</b>: lo que falta para llegar al stock ideal. Si el local está en 0, la primera va <b>para exhibir</b> (alarma y etiquetas).
              </p>
              <p style={{ margin: 0 }}>
                <b>En preparación</b>: lo que entra de una compra no se repone hasta «Listo para local». Lo vendido en un pedido se repone igual.
              </p>
              <p style={{ margin: 0 }}>
                <b>Devolución</b>: sale sola: lo que supera el stock ideal en el local, primero lo que no se vende.
              </p>
            </>
          )}
          <p style={{ margin: 0 }}>
            <b>Agregar productos</b>: suma a la lista un producto que no salió en el cálculo. Las marcas salen de Configurar.
          </p>
          <p style={{ margin: 0 }}>Ventas: últimos {cv.ventanaDias} días y última semana.</p>
        </div>
      </Modal>

      <ConfigRepo abierto={configOpen} onClose={() => setConfigOpen(false)} linea={linea} cfg={cfg} guardarCfg={rep.guardarCfg} filas={filas} inv={inv} puede={puedeMarcar} shareStatus={rep.shareStatus} hoy={hoy} />
    </>
  )
}

/**
 * «En preparación»: lo que se está etiquetando y ⛔ va al local todavía. BDI (Darío 6-dic-2026): a mano, un renglón por
 * diseño. Zattia (Darío 16-dic-2026): lo que entra de una compra, solo, por proveedor; se libera entero o, abriéndolo, por
 * producto. «Listo para local» lo tocan Darío y Bruno, y en Zattia también Lorena: la reposición lo pide en el momento.
 */
export function EnPreparacionCartel({ filas, porCompra, puede, listo }: { filas: FilaPreparacion[]; porCompra: boolean; puede: boolean; listo: (pids: string[], proveedor?: string) => void }) {
  const [abierto, setAbierto] = useState<string | null>(null)
  const n = filas.length
  const renglon: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, fontSize: font.sm, padding: '4px 0', borderTop: `1px solid ${color.warningBorder}` }
  const desde = (f: { desde: string; dias: number }) => <span style={{ color: f.dias >= DIAS_AVISO ? color.dangerInk : color.mut2, whiteSpace: 'nowrap' }}>desde {fechaCorta(f.desde)}</span>
  const boton = (pids: string[], de: string, proveedor?: string) =>
    puede && (
      <Button size="sm" variant="outline" aria-label={`Listo para local: ${de}`} onClick={() => listo(pids, proveedor)}>
        Listo para local
      </Button>
    )
  const producto = (f: FilaPreparacion, sangria = 0) => (
    <div key={f.pid} style={{ ...renglon, paddingLeft: sangria }}>
      <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.nombre}</span>
      {!sangria && desde(f)}
      {boton([f.pid], f.nombre)}
    </div>
  )
  return (
    <div style={{ marginBottom: space[3], border: `1px solid ${color.warningBorder}`, background: color.warningBg, borderRadius: 8, padding: '10px 12px' }}>
      <div style={{ fontSize: font.md, color: color.warningInk, fontWeight: 600 }}>
        🏷️ {n} {porCompra ? (n === 1 ? 'producto' : 'productos') : n === 1 ? 'producto nuevo' : 'productos nuevos'} en preparación
      </div>
      <div style={{ fontSize: font.sm, color: color.ink2, margin: '2px 0 8px' }}>Todavía no van al local.{puede ? '' : ` Si alguno ya está listo, avisale a ${porCompra ? 'Lorena' : 'Darío'}.`}</div>
      {!porCompra
        ? filas.map((f) => producto(f))
        : porProveedor(filas).map((g) => (
            <div key={g.proveedor}>
              <div style={renglon}>
                <button
                  type="button"
                  aria-expanded={abierto === g.proveedor}
                  onClick={() => setAbierto(abierto === g.proveedor ? null : g.proveedor)}
                  style={{ flex: 1, minWidth: 0, minHeight: 32, height: 'auto', display: 'flex', alignItems: 'center', gap: 6, padding: 0, border: 0, background: 'none', color: color.ink, font: 'inherit', textAlign: 'left', cursor: 'pointer' }}
                >
                  <span aria-hidden>{abierto === g.proveedor ? '▾' : '▸'}</span>
                  <span>
                    <b>{g.proveedor}</b>{' '}
                    <span style={{ color: color.mut, whiteSpace: 'nowrap' }}>
                      {g.filas.length} {g.filas.length === 1 ? 'producto' : 'productos'}
                    </span>
                  </span>
                </button>
                {desde(g)}
                {boton(g.filas.map((f) => f.pid), g.proveedor, g.proveedor)}
              </div>
              {abierto === g.proveedor && g.filas.map((f) => producto(f, 18))}
            </div>
          ))}
    </div>
  )
}

/**
 * El Local en negativo sin un pedido sin preparar que lo explique (Darío, 12-nov-2026): ⛔ se repone, se cuenta. Sólo en
 * pantalla: ⛔ va a los papeles.
 */
function RevisarNegativos({ filas }: { filas: NegativoSinPedido<FilaVentas['it']>[] }) {
  const orden = [...filas].sort((a, b) => String(a.it.sku).localeCompare(String(b.it.sku), 'es', { numeric: true }))
  return (
    <div style={{ marginTop: space[5] }}>
      <h3 style={{ fontSize: font.md, fontWeight: 800, color: color.ink, margin: `0 0 ${space[1]}px` }}>A revisar · {filas.length}</h3>
      <p style={{ fontSize: font.sm, color: color.mut, margin: `0 0 ${space[2]}px` }}>Stock del local en negativo sin un pedido pendiente: no se repone. Contar el producto en el local y en el depósito, y corregir el stock.</p>
      <TableWrap>
        <THead>
          <Tr>
            <Th>Producto</Th>
            <Th width={150}>SKU</Th>
            <Th align="center" width={70}>
              Local
            </Th>
            <Th align="center" width={80}>
              Depósito
            </Th>
          </Tr>
        </THead>
        <TBody>
          {orden.map(({ it }) => (
            <Tr key={it.vid}>
              <Td wrap>
                <b style={{ color: color.ink }}>{it.name}</b>
                <span style={{ color: color.mut }}> · {talle(it.size) || 'Única'}</span>
              </Td>
              <Td style={{ fontSize: font.sm, color: color.mut }}>{it.sku || '—'}</Td>
              <Td align="center" style={{ color: color.danger, fontWeight: 700 }}>
                {it.local}
              </Td>
              <Td align="center">{it.deposito}</Td>
            </Tr>
          ))}
        </TBody>
      </TableWrap>
    </div>
  )
}

const hhmm = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }) : '')

/** Cómo quedó la preparación de hoy: en curso, transferida, o sin confirmar. */
function EstadoPreparacion({ armado, onResolver }: { armado: Armado | null; onResolver: (a: Armado) => void }) {
  if (!armado) return null
  const r = resumenArmado(armado.pedido, armado.escaneos || {})
  const quien = armado.persona ? ` · ${armado.persona}` : ''
  const ya = armado.transfer?.unidades ?? 0
  const box = { marginBottom: space[3] }
  if (armado.estado === 'en_curso')
    return (
      <div style={box}>
        <Notice tone="brand">
          Preparación en curso{quien} · {r.escaneadas} de {r.pedidas} productos escaneados{ya > 0 ? ` · ${ya} ya transferidos` : ''}
        </Notice>
      </div>
    )
  if (armado.estado === 'transferido') {
    const numeros = armado.transfer?.tandas?.map((t) => (t.erp ? `T-${t.erp}` : t.transfer_id)).filter(Boolean) ?? []
    const n = numeros.length ? numeros.join(', ') : armado.transfer?.erp ? `T-${armado.transfer.erp}` : armado.transfer?.transfer_id
    return (
      <div style={box}>
        <Notice tone="success" icon="✓">
          {armado.sentido === 'devolver' ? 'Devolución transferida' : 'Reposición transferida'} a las {hhmm(armado.cerrado_en)}
          {quien} · {ya || r.escaneadas} productos{n ? ` · Transferencia ${n}` : ''}. Actualizá el stock para ver la lista nueva.
        </Notice>
      </div>
    )
  }
  if (armado.estado === 'transfiriendo' && !trabado(armado))
    return (
      <div style={box}>
        <Notice tone="brand" icon="⏳">
          Transfiriendo{quien}…
        </Notice>
      </div>
    )
  // Transferir de nuevo retoma la MISMA transferencia: ⛔ la duplica.
  if (armado.estado === 'revisar' || armado.estado === 'transfiriendo')
    return (
      <div style={box}>
        <Notice tone="danger" icon="⚠">
          <div>
            <b>Transferencia sin confirmar{quien}.</b> Se puede transferir de nuevo: Areben Gestión sigue la misma transferencia, no la duplica.
          </div>
          <div style={{ display: 'flex', gap: space[2], marginTop: space[2], flexWrap: 'wrap' }}>
            <Button size="sm" variant="solid" tone="brand" onClick={() => onResolver(armado)}>
              Transferir de nuevo
            </Button>
          </div>
        </Notice>
      </div>
    )
  return null
}
