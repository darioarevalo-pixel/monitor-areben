'use client'

/**
 * La preparación con el lector, con la forma del POS (Bruno y Darío, 12-dic-2026; antes «el armado», Darío 12-oct-2026):
 * la barra oscura, la franja de pasos (Lista → Preparar/Recibir → Cerrar → Transferida), a la izquierda el escaneo y los
 * productos, a la derecha el resumen con Finalizar. El cierre es un paso de la pantalla, ⛔ una ventana.
 *
 * Se escanea en la compu cada producto que se junta. La pantalla lo cuenta CONTRA la lista congelada al empezar, lo dice
 * en voz alta y, al terminar, el Monitor transfiere en Areben Gestión **sólo lo escaneado** (`api/_repo-armado.js`).
 *
 * 🔑 Lo que no se adivina (mismas lecciones que Conteo, `docs/secciones/conteo.md`):
 * - **Lo que no va, frena la pantalla** (cartel rojo a pantalla completa): una prenda que sobra o que
 *   no está en la lista no puede quedar en la pila por no haber oído el pitido.
 * - El cartel rojo ⛔ no es el `Modal` del kit: el Enter del lector lo cerraba solo. Lo que se escanea
 *   con el cartel abierto no se cuenta, y el cartel lo dice.
 * - Lo escaneado vive en el aparato (localStorage) y se sube a la base cada pocos segundos: si se
 *   cierra la pestaña o se corta internet, no se pierde.
 */

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { avisoBolsa, GRUPOS_REPOSICION, GRUPO_EXHIBICION, guardarEtiquetaPedido, leerEtiquetaPedido, tituloDeLinea, textoPedidos, tituloEtiquetaPedido, type NroPedido } from '@/lib/reposicion/paraPedido'
import { modeloDe, ordenarModelo } from '@/lib/reposicion/grupos'
import { buildEtiquetasPdf, buildPedidoPdf, buildUbicacionPdf, imprimirPdf } from '@/lib/etiquetas/pdf'
import {
  cancelarArmado,
  destino,
  transferidoDe,
  ErrorArmado,
  faltaExhib,
  frase,
  guardarArmado,
  leerArmadoHoy,
  leerCodigo,
  motivoRechazo,
  sumarDeMasArmado,
  storeDeLinea,
  resumenArmado,
  talle,
  transferirArmado,
  type Armado,
  type ExhibArmado,
  type InsumosMarcados,
  type Lectura,
  type LineaPedido,
  type MotivoFaltante,
  type Prenda,
  type Rechazado,
  cierraSinEscanear,
  noEncontradas,
  numeroMayorista,
  vaAlDeposito,
} from '@/lib/reposicion/armado'
import { codigoPedido } from '@/lib/erp/mayorista.core.js'
import { esLugar } from '@/lib/reposicion/exhibicion'
import { conTitulos, eligeOrden, ordenarLista, tieneDosGrupos, type OrdenLista } from '@/lib/reposicion/orden'
import { leerEncargadas } from '@/lib/erp/cliente'
import { avisar, prepararSonido } from '@/lib/sonido'
import { bolsaDeLectura } from '@/lib/reposicion/solicitud'
import type { RepoItem } from '@/lib/reposicion/tipos'
import { aVarianteEti } from '@/lib/reposicion/etiquetasExhibir'
import type { VarianteEti } from '@/lib/etiquetas/tipos'
import type { Producto } from '@/lib/etl/tipos'
import type { Escaneo } from '@/lib/reposicion/escaneo'
import { BotonEtiquetasExhibir, ImpresionRapida, useEtiquetasArmado, type EtiquetasArmado } from './EtiquetasArmado'
import { BarraRepo, ChipMarca, FotoProducto, IconoInfo, OrdenarPor, Pasos, Pastilla } from './partes'
import { Button, Field, Input, Modal, Notice, Select, color, font, space, useConfirmar, useToast } from '@/components/ui'

type Guardado = 'ok' | 'guardando' | 'error'
/** `deMas`: la prenda que sobra o no está pedida, y su código: con el PIN de la encargada se lleva igual (Bruno 30-nov). */
type Cartel = { titulo: string; texto: string; nombre?: string; foto?: string | null; deMas?: { prenda: Prenda; codigo: string } }

const claveLocal = (id: string) => `monitor_repo_armado_${id}`
const claveModelo = (id: string) => `monitor_repo_armado_modelo_${id}`
const SIN_MODELO = 'Otros'
/** El modelo de iPhone de una funda (sin el color), o «Otros». */
const modeloFunda = (l: Pick<LineaPedido, 'size'>) => modeloDe(l.size) ?? SIN_MODELO

/**
 * La etiqueta de depósito de UNA funda (nombre, modelo, código de barras y SKU), apenas se escanea
 * (Darío, 10-nov-2026: «escaneás una funda y te abre la ventana de impresión»). Un marco por
 * impresión: dos seguidas en el mismo se pisan y sale una sola.
 */
let nImpresion = 0
async function imprimirEtiquetaFunda(v: VarianteEti) {
  const pdf = await buildEtiquetasPdf([v], 'dep', { precioDe: () => 0, promoDe: () => null, fpLines: [] })
  nImpresion = (nImpresion + 1) % 6
  imprimirPdf(pdf, `eti-funda-${nImpresion}`)
}

/** El lugar y la etiqueta de cada funda para la pared, como los espera el servidor. */
const exhibDe = (pedido: LineaPedido[]): ExhibArmado => Object.fromEntries(pedido.flatMap((l) => (l.exhib ? [[l.vid, { lugar: l.exhib.lugar, etiqueta: l.exhib.etiqueta }]] : [])))

function leerLocal(id: string): { escaneos: Record<string, number>; faltantes: Record<string, MotivoFaltante>; exhib?: ExhibArmado; insumos?: InsumosMarcados } | null {
  try {
    const raw = localStorage.getItem(claveLocal(id))
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

export function ArmadoLector({ armado, inv, allProductos, campaniaEtiqueta, escaneo, orden, onOrden, fotoDe, onSalir, onTerminado }: {
  armado: Armado
  /** Todo el inventario de la línea: para nombrar una prenda que no está en la lista. */
  inv: RepoItem[]
  /** Los productos del ETL: el precio de respaldo de las etiquetas (como en Etiquetas). */
  allProductos: Producto[]
  /** La campaña cuyas prendas salen con su etiqueta propia (Configurar), o `null`. */
  campaniaEtiqueta: string | null
  /** Configurar › Escaneo: Origen (se prepara) o Destino (se recibe). Cambia cómo se llama, ⛔ cómo funciona. */
  escaneo: Escaneo
  /** «Ordenar por»: cómo se muestra la lista. Lo tiene la pantalla de arriba, que también imprime. */
  orden: OrdenLista
  onOrden: (o: OrdenLista) => void
  /** La foto de Tienda Nube del producto. */
  fotoDe: (it: { sku?: string; name: string }) => string | null
  /** Volver a la lista sin cerrar la preparación (sigue abierta). */
  onSalir: () => void
  /** Se transfirió o se descartó: la pantalla de arriba vuelve a leer la preparación y el stock. `fin` = cómo quedó. */
  onTerminado: (transferido: boolean, fin?: Armado) => void
}) {
  const toast = useToast()
  const { confirmar } = useConfirmar()
  // La lista puede cambiar desde otra compu (cantidades, Darío 17-oct-2026): se vuelve a mirar cada 15 s.
  const [pedidoLeido, setPedido] = useState(armado.pedido)
  const pedidoRef = useRef(JSON.stringify(armado.pedido))
  useEffect(() => {
    if (armado.sentido !== 'llevar') return
    const r = setInterval(() => {
      void leerArmadoHoy(armado.linea, armado.sentido)
        .then((a) => {
          if (!a || a.id !== armado.id || a.estado !== 'en_curso') return
          const j = JSON.stringify(a.pedido)
          if (j === pedidoRef.current) return
          pedidoRef.current = j
          setPedido(a.pedido)
        })
        .catch(() => {})
    }, 15_000)
    return () => clearInterval(r)
  }, [armado.id, armado.linea, armado.sentido])
  const inicial = useMemo(() => leerLocal(armado.id), [armado.id])
  const [escaneos, setEscaneos] = useState<Record<string, number>>(() => inicial?.escaneos ?? armado.escaneos ?? {})
  const [faltantes, setFaltantes] = useState<Record<string, MotivoFaltante>>(() => inicial?.faltantes ?? armado.faltantes ?? {})
  // BDI, las fundas para la pared: el lugar que pone el Depósito y con cuál salió la etiqueta. Manda lo de esta compu.
  const [exhib, setExhib] = useState<ExhibArmado>(() => inicial?.exhib ?? {})
  // Los insumos que pidió el Local (30-dic-2026): ⛔ tienen código, se marcan a mano. Sin ninguno, ⛔ viaja nada.
  const insumos = armado.insumos ?? []
  const [marcados, setMarcados] = useState<InsumosMarcados | undefined>(() => (armado.insumos?.length ? (inicial?.insumos ?? Object.fromEntries(armado.insumos.filter((i) => i.listo).map((i) => [i.id, true]))) : undefined))
  const pedido = useMemo(() => pedidoLeido.map((l) => (l.exhib && exhib[l.vid] ? { ...l, exhib: { ...l.exhib, ...exhib[l.vid] } } : l)), [pedidoLeido, exhib])
  const [guardado, setGuardado] = useState<Guardado>('ok')
  // La última que SUMÓ: un cartel rojo no la borra, así se sigue viendo dónde iba.
  const [ultima, setUltima] = useState<Extract<Lectura, { tipo: 'suma' }> | null>(null)
  const [bolsa, setBolsa] = useState<{ va: ReturnType<typeof bolsaDeLectura> } | null>(null)
  const [cartel, setCartel] = useState<Cartel | null>(null)
  const [extra, setExtra] = useState(0)
  const [escuchando, setEscuchando] = useState(false)
  // «cerrar» = Finalizar; «seguir» = Transferir y continuar (la limpieza grande, en tandas del carro).
  const [terminar, setTerminar] = useState<false | 'cerrar' | 'seguir'>(false)
  // Lo ya transferido en tandas anteriores: no se puede restar ni se vuelve a mandar.
  const [transferido, setTransferido] = useState<Record<string, number>>(() => transferidoDe(armado.transfer))
  const devolucion = vaAlDeposito(armado.sentido)
  // Lo de un pedido mayorista de Stunned: todo a una bolsa con su número (Bruno 28-dic-2026).
  const mayorista = numeroMayorista(armado.sentido)
  const codigoMayorista = mayorista != null ? codigoPedido(mayorista) : null
  const inputRef = useRef<HTMLInputElement>(null)
  // La Zebra está en la compu del depósito (tanda 4, Darío 12-oct-2026): etiquetas para exhibir e
  // impresión rápida, sólo en la reposición.
  // ⛔ Las etiquetas son de la ropa de Zattia (precio + formas de pago en la Zebra): BDI no las usa.
  const bdi = armado.linea === 'bdi'
  const etZ = useEtiquetasArmado(allProductos, campaniaEtiqueta)
  const et = bdi ? null : etZ
  const ubicDe = useMemo(() => Object.fromEntries(inv.map((it) => [it.vid, it.ubic || ''])) as Record<string, string>, [inv])
  const [rapida, setRapida] = useState(false)
  // 🔑 BDI, la devolución grande de fundas (Darío, 10-nov-2026): Lorena escanea en el depósito UN
  // modelo por vez, y cada funda escaneada imprime su etiqueta al toque (sin juntar de a 10 para
  // después buscar cuál es cuál). Lo de otro modelo frena, como lo que no está pedido.
  const fundas = bdi && devolucion
  const [modelo, setModeloSt] = useState<string | null>(() => {
    if (!fundas) return null
    try {
      return localStorage.getItem(claveModelo(armado.id))
    } catch {
      return null
    }
  })
  const setModelo = (m: string | null) => {
    setModeloSt(m)
    try {
      if (m) localStorage.setItem(claveModelo(armado.id), m)
      else localStorage.removeItem(claveModelo(armado.id))
    } catch {
      /* sin almacenamiento: se elige de nuevo */
    }
    setTimeout(() => inputRef.current?.focus(), 0)
  }
  const [imprimir, setImprimir] = useState(true)
  const imprimirFunda = (l: LineaPedido) => {
    if (!imprimir) return
    if (!l.barcode) return toast.aviso(`${l.name} ${talle(l.size)}: no tiene código de barras en Areben Gestión. No se imprime.`)
    imprimirEtiquetaFunda(varDeLinea(l)).catch((e) => toast.error('No se pudo imprimir la etiqueta: ' + (e as Error).message))
  }
  // Lo de un pedido sale con su etiqueta al escanear, para pegarla ahí mismo (Darío, 15-dic-2026: «se confunden de bolsas»).
  const imprimirPedido = (l: LineaPedido, numero: NroPedido) => {
    buildPedidoPdf({ numero, name: l.name, size: talle(l.size) }).then((pdf) => imprimirPdf(pdf)).catch((e) => toast.error('No se pudo imprimir la etiqueta: ' + (e as Error).message))
  }
  const [etiquetaPedido, setEtiquetaPedido] = useState(leerEtiquetaPedido)
  const conEtiquetaPedido = pedido.some((l) => l.nros?.length)
  const conExhibicion = pedido.some((l) => l.exhib)
  const ponerLugar = (l: LineaPedido, texto: string) => setExhib((x) => ({ ...x, [l.vid]: { lugar: texto.toUpperCase().trim(), etiqueta: l.exhib?.etiqueta ?? '' } }))
  /** La etiqueta de ubicación (50 × 25). Queda anotado con qué lugar salió: si después cambia, se pide de nuevo. */
  const imprimirUbicacion = (l: LineaPedido) => {
    const lugar = l.exhib?.lugar ?? ''
    if (!esLugar(lugar)) return toast.aviso(`Falta el lugar de ${l.name} · ${talle(l.size)}.`)
    nImpresion = (nImpresion + 1) % 6
    const marco = `eti-ubicacion-${nImpresion}`
    buildUbicacionPdf({ lugar, name: l.name, size: talle(l.size) })
      .then((pdf) => {
        imprimirPdf(pdf, marco)
        setExhib((x) => ({ ...x, [l.vid]: { lugar: x[l.vid]?.lugar ?? lugar, etiqueta: lugar } }))
      })
      .catch((e) => toast.error('No se pudo imprimir la etiqueta: ' + (e as Error).message))
  }
  // Al cerrar la ventana de impresión, el lector vuelve a escuchar solo.
  useEffect(() => {
    if (!fundas && !conEtiquetaPedido && !conExhibicion) return
    const volver = () => setTimeout(() => inputRef.current?.focus(), 0)
    window.addEventListener('focus', volver)
    return () => window.removeEventListener('focus', volver)
  }, [fundas, conEtiquetaPedido, conExhibicion])
  const varsInv = useMemo(() => inv.map(aVarianteEti), [inv])

  // ── Guardar: en el aparato al instante, en la base cada 1,5 s ──────────────────────────────
  const pendiente = useRef(false)
  const t = useRef<ReturnType<typeof setTimeout> | null>(null)
  const estadoRef = useRef({ escaneos, faltantes, exhib, insumos: marcados })
  useEffect(() => {
    estadoRef.current = { escaneos, faltantes, exhib, insumos: marcados }
  }, [escaneos, faltantes, exhib, marcados])

  const subir = useCallback(async () => {
    if (!pendiente.current) return
    pendiente.current = false
    setGuardado('guardando')
    try {
      await guardarArmado(armado.linea, armado.id, estadoRef.current.escaneos, estadoRef.current.faltantes, estadoRef.current.exhib, estadoRef.current.insumos)
      setGuardado(pendiente.current ? 'guardando' : 'ok')
    } catch {
      pendiente.current = true
      setGuardado('error')
    }
  }, [armado.id, armado.linea])

  const primera = useRef(true)
  useEffect(() => {
    if (primera.current) {
      primera.current = false
      return
    }
    try {
      localStorage.setItem(claveLocal(armado.id), JSON.stringify({ escaneos, faltantes, exhib, insumos: marcados }))
    } catch {
      /* sin almacenamiento: queda la base */
    }
    pendiente.current = true
    setGuardado('guardando')
    if (t.current) clearTimeout(t.current)
    t.current = setTimeout(() => void subir(), 1500)
  }, [escaneos, faltantes, exhib, marcados, armado.id, subir])
  // Al salir de la pantalla, lo que quedó sin subir se sube.
  useEffect(() => () => void subir(), [subir])
  // Si falló, reintenta solo cada 10 s.
  useEffect(() => {
    if (guardado !== 'error') return
    const r = setInterval(() => void subir(), 10_000)
    return () => clearInterval(r)
  }, [guardado, subir])

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  const seguirTrasCartel = () => {
    setCartel(null)
    setExtra(0)
    setTimeout(() => inputRef.current?.focus(), 0)
  }

  // ── El lector ─────────────────────────────────────────────────────────────────────────────
  const onCodigo = (codigo: string) => {
    if (!codigo.trim()) return
    prepararSonido()
    if (cartel) {
      // Con el cartel abierto no se cuenta nada: es la prenda que hay que separar, más ésta.
      setExtra((n) => n + 1)
      avisar('no')
      return
    }
    const l = leerCodigo(pedido, escaneos, codigo, inv)
    if (fundas && (l.tipo === 'suma' || l.tipo === 'sobra') && modeloFunda(l.linea) !== modelo) {
      setExtra(0)
      setCartel({ titulo: 'Es de otro modelo', texto: `Esta funda es de ${modeloFunda(l.linea)}. Ahora estás con ${modelo}: separala.`, nombre: `${l.linea.name} · ${talle(l.linea.size)}`, foto: fotoDe(l.linea) })
      avisar('no', 'Otro modelo')
      return
    }
    if (l.tipo === 'suma') return sumarLectura(l)
    setExtra(0)
    // Lo que sobra o no está pedido se puede llevar igual con el PIN de la encargada (Bruno 30-nov): sólo en la reposición.
    if (l.tipo === 'sobra') {
      setCartel({ titulo: 'Artículo excedente', texto: `Este producto ya está completo: se ${l.linea.cant === 1 ? 'pidió 1' : `pidieron ${l.linea.cant}`}.`, nombre: `${l.linea.name}${talle(l.linea.size) ? ` ${talle(l.linea.size)}` : ''}`, foto: fotoDe(l.linea), ...(devolucion ? {} : { deMas: { prenda: l.linea, codigo } }) })
      avisar('no', 'Excedente')
    } else if (l.tipo === 'no-pedida') {
      setCartel({ titulo: 'Artículo NO solicitado', texto: `Este producto no se encuentra en la ${devolucion ? 'devolución' : 'reposición'} de hoy.`, nombre: l.nombre, foto: fotoDe({ sku: l.prenda.sku, name: l.prenda.name }), ...(devolucion ? {} : { deMas: { prenda: l.prenda, codigo } }) })
      avisar('no', 'No solicitado')
    } else {
      setCartel({ titulo: 'Código desconocido', texto: `«${codigo.trim()}» no corresponde a ningún producto.` })
      avisar('no', 'Código desconocido')
    }
  }

  /** Un producto que suma a la lista (escaneado, o de más ya autorizado). */
  const sumarLectura = (l: Extract<Lectura, { tipo: 'suma' }>) => {
    setUltima(l)
    // Devolución: a qué bolsa va (la primera de un producto abre su bolsa) o suelta al carro.
    setBolsa(devolucion && !codigoMayorista ? { va: bolsaDeLectura(pedido, { ...escaneos, [l.linea.vid]: l.n }, l.linea) } : null)
    setEscaneos((e) => ({ ...e, [l.linea.vid]: l.n }))
    // Si estaba anotada como «no estaba», apareció: se saca la marca.
    if (faltantes[l.linea.vid]) setFaltantes(({ [l.linea.vid]: _, ...resto }) => resto)
    avisar(l.pedido || l.exhibir || l.soloAlarma ? 'mira' : l.faltan > 0 ? 'ok' : 'suma', frase(l))
    if (fundas) imprimirFunda(l.linea)
    if (l.nro && etiquetaPedido) imprimirPedido(l.linea, l.nro)
    if (l.linea.exhib) imprimirUbicacion(l.linea)
  }

  // ── De más con el PIN de la encargada (Bruno 30-nov) ──────────────────────────────────────
  const [deMas, setDeMas] = useState<NonNullable<Cartel['deMas']> | null>(null)
  /** El servidor verificó el PIN y sumó el renglón: la prenda entra como un escaneo más. */
  const llevadaDeMas = (a: Armado, codigo: string) => {
    setDeMas(null)
    setCartel(null)
    setExtra(0)
    pedidoRef.current = JSON.stringify(a.pedido)
    setPedido(a.pedido)
    const l = leerCodigo(a.pedido, escaneos, codigo, inv)
    if (l.tipo === 'suma') sumarLectura(l)
    setTimeout(() => inputRef.current?.focus(), 0)
  }

  // Caja cerrada de vidrios (BDI): no tiene etiqueta, se suma entera sin escanear (hasta lo pedido).
  const sumarCaja = (l: LineaPedido) => {
    if (!l.caja) return
    const n = Math.min(l.cant, (escaneos[l.vid] || 0) + l.caja)
    setEscaneos((e) => ({ ...e, [l.vid]: n }))
    if (faltantes[l.vid]) setFaltantes(({ [l.vid]: _, ...resto }) => resto)
    avisar(n >= l.cant ? 'suma' : 'ok')
    setTimeout(() => inputRef.current?.focus(), 0)
  }

  // BDI: una funda cuya etiqueta del local no tiene código se suma a mano (y se imprime la suya).
  const sumarUna = (l: LineaPedido) => {
    const n = escaneos[l.vid] || 0
    if (n >= l.cant) return
    setEscaneos((e) => ({ ...e, [l.vid]: n + 1 }))
    if (faltantes[l.vid]) setFaltantes(({ [l.vid]: _, ...resto }) => resto)
    setUltima({ tipo: 'suma', linea: l, n: n + 1, faltan: l.cant - n - 1 } as Extract<Lectura, { tipo: 'suma' }>)
    avisar(n + 1 >= l.cant ? 'suma' : 'ok')
    imprimirFunda(l)
    setTimeout(() => inputRef.current?.focus(), 0)
  }

  const sacarUna = (l: LineaPedido) => setEscaneos((e) => {
    const n = Math.max(transferido[l.vid] || 0, (e[l.vid] || 0) - 1)
    const { [l.vid]: _, ...resto } = e
    return n > 0 ? { ...resto, [l.vid]: n } : resto
  })

  const r = resumenArmado(pedido, escaneos)
  const modelos = useMemo(() => {
    if (!fundas) return []
    const m = new Map<string, { pedidas: number; escaneadas: number }>()
    for (const l of pedido) {
      const k = modeloFunda(l)
      const x = m.get(k) || { pedidas: 0, escaneadas: 0 }
      x.pedidas += l.cant
      x.escaneadas += Math.min(l.cant, escaneos[l.vid] || 0)
      m.set(k, x)
    }
    return [...m.entries()].map(([nombre, x]) => ({ nombre, ...x })).sort((a, b) => (a.nombre === SIN_MODELO ? 1 : b.nombre === SIN_MODELO ? -1 : ordenarModelo(a.nombre, b.nombre)))
  }, [fundas, pedido, escaneos])
  const delModelo = fundas ? pedido.filter((l) => modeloFunda(l) === modelo) : pedido
  const abiertas = delModelo.filter((l) => (escaneos[l.vid] || 0) < l.cant)
  const completas = delModelo.filter((l) => (escaneos[l.vid] || 0) >= l.cant)
  const rModelo = fundas ? modelos.find((m) => m.nombre === modelo) : undefined
  const yaTransferidas = Object.values(transferido).reduce((x, n) => x + n, 0)
  const porTransferir = r.escaneadas - yaTransferidas

  const onDescartar = async () => {
    const ok = await confirmar({
      titulo: '¿Descartar esta preparación?',
      tono: 'danger',
      ok: 'Descartar preparación',
      // Salió de un pedido: vuelve a «Para preparar» como se mandó (Bruno 12-dic-2026).
      mensaje: armado.enviado ? 'Se pierde lo escaneado y no se transfiere nada. El pedido vuelve a «Para preparar».' : 'Se pierde lo escaneado y no se transfiere nada.',
    })
    if (!ok) return
    try {
      await cancelarArmado(armado.linea, armado.id)
      try {
        localStorage.removeItem(claveLocal(armado.id))
      } catch {
        /* nada */
      }
      onTerminado(false)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const [verCompletas, setVerCompletas] = useState(false)
  const titulo = codigoMayorista ? `Mayorista ${codigoMayorista}` : devolucion ? 'Devolución' : escaneo === 'destino' ? 'Recibir' : 'Preparación'
  const camino = devolucion ? 'Local → Depósito' : conExhibicion ? 'Depósito → Local y Exhibición' : 'Depósito → Local'
  const finalizar = () => {
    // Sin su lugar o sin su etiqueta, la funda ⛔ sale del Depósito (Bruno 23-dic-2026).
    const falta = faltaExhib(pedido, escaneos)
    if (!falta) return setTerminar('cerrar')
    setVerCompletas(true)
    toast.aviso(falta)
  }
  // Por grupo, por posición o por variante, lo que se elija (`orden.ts`).
  const ordenar = (ls: LineaPedido[]) => (devolucion ? ls : ordenarLista(ls, orden, (l) => ubicDe[l.vid] || l.ubic || ''))
  const grupos = devolucion ? [] : [...GRUPOS_REPOSICION, GRUPO_EXHIBICION].map((g) => ({ titulo: g.titulo, lineas: pedido.filter((l) => tituloDeLinea(l) === g.titulo) })).filter((g) => g.lineas.length)
  const cuenta = (ls: LineaPedido[]) => ({ e: ls.reduce((s, l) => s + Math.min(l.cant, escaneos[l.vid] || 0), 0), p: ls.reduce((s, l) => s + l.cant, 0) })
  const [info, setInfo] = useState(false)
  const props = { escaneos, faltantes, transferido, onSacar: sacarUna, onCaja: sumarCaja, et: devolucion ? null : et, ubicDe, fotoDe, titulos: !devolucion && conTitulos(pedido, orden), onLugar: ponerLugar, onUbicacion: imprimirUbicacion, alLector: () => inputRef.current?.focus() }

  return (
    <div>
      <style>{`
        .repo-grid { display: grid; grid-template-columns: minmax(0, 1fr) 360px; gap: ${space[4]}px; align-items: start; }
        .repo-grid > aside { position: sticky; top: ${space[3]}px; }
        @media (max-width: 900px) { .repo-grid { grid-template-columns: 1fr; } .repo-grid > aside { position: static; } }
      `}</style>
      <BarraRepo
        izquierda={
          <>
            <button type="button" className="repo-tbtn" onClick={onSalir} disabled={!!terminar}>
              ← Volver
            </button>
            <div style={{ lineHeight: 1.2 }}>
              <div style={{ fontSize: font.xl, fontWeight: 800, color: color.sideActiveInk }}>{titulo}</div>
              <div style={{ fontSize: font.sm, color: guardado === 'error' ? color.sideWarn : color.sideInk2 }}>
                {camino} · {guardado === 'ok' ? '✓ Guardado' : guardado === 'guardando' ? 'Guardando…' : 'Sin conexión: guardado en esta compu'}
              </div>
            </div>
          </>
        }
        derecha={
          <>
            {!devolucion && et && (
              <button type="button" className="repo-tbtn" aria-pressed={rapida} onClick={() => setRapida((x) => !x)}>
                Impresión rápida
              </button>
            )}
            <button type="button" className="repo-tbtn icono" onClick={() => setInfo(true)} aria-label="Cómo se prepara" title="Cómo se prepara">
              <IconoInfo />
            </button>
          </>
        }
      />
      <Pasos nombres={['Lista', escaneo === 'destino' ? 'Recibir' : 'Preparar', 'Cerrar', 'Transferida']} actual={terminar === 'cerrar' ? 2 : 1} hecho={false} />

      <div className="repo-grid">
        <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: space[3] }}>
          {terminar ? (
            <Terminar
              key={terminar}
              abierto
              seguir={terminar === 'seguir'}
              transferido={transferido}
              armado={{ ...armado, pedido }}
              marcados={marcados}
              escaneos={escaneos}
              faltantes={faltantes}
              setEscaneos={setEscaneos}
              setFaltantes={setFaltantes}
              fotoDe={fotoDe}
              ubicDe={ubicDe}
              onCerrar={() => {
                setTerminar(false)
                setTimeout(() => inputRef.current?.focus(), 0)
              }}
              onTanda={(t, nueva) => {
                setTransferido(transferidoDe(t))
                setTerminar(false)
                const n = numeroTransferencia(t)
                if (nueva) toast.ok(`${t.tandas?.at(-1)?.unidades ?? ''} productos transferidos al ${destino(armado.sentido)}${n ? ` · Transferencia ${n}` : ''}`)
                else toast.ok(`Ya estaba transferido${n ? ` · Transferencia ${n}` : ''}`)
                setTimeout(() => inputRef.current?.focus(), 0)
              }}
              onTransferido={(t) => {
                try {
                  localStorage.removeItem(claveLocal(armado.id))
                } catch {
                  /* nada */
                }
                onTerminado(true, { ...armado, pedido, transfer: t ?? armado.transfer })
              }}
              onSinConfirmar={() => onTerminado(false)}
            />
          ) : (
            <>
              {fundas && (
                <SelectorModelo
                  modelos={modelos}
                  modelo={modelo}
                  onElegir={setModelo}
                  imprimir={imprimir}
                  setImprimir={(v) => {
                    setImprimir(v)
                    setTimeout(() => inputRef.current?.focus(), 0)
                  }}
                />
              )}
              {fundas && !modelo ? (
                <div style={{ padding: space[4], border: `1px dashed ${color.line}`, borderRadius: 'var(--mo-r-xl)', textAlign: 'center', color: color.mut, fontSize: font.md }}>Elegí el modelo con el que vas a trabajar.</div>
              ) : (
                <input
                  ref={inputRef}
                  className="mo-input"
                  type="text"
                  // Un campo de texto suelto con foco lo toman por usuario/contraseña los gestores de claves
                  // (Darío, 12-oct-2026): `name` propio y las marcas de cada gestor para que lo ignoren.
                  name="codigo-prenda"
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  data-1p-ignore=""
                  data-lpignore="true"
                  data-bwignore="true"
                  data-form-type="other"
                  placeholder="Escanear producto…"
                  aria-label="Código de barras a escanear"
                  onFocus={() => setEscuchando(true)}
                  onBlur={() => setEscuchando(false)}
                  onKeyDown={(e) => {
                    // Con el cartel rojo: Escape o espacio lo cierran (Darío, 12-oct-2026). ⛔ Enter no: el
                    // lector manda Enter después de cada código y lo cerraría sin que nadie lo lea.
                    if (cartel && (e.key === 'Escape' || e.key === ' ')) {
                      e.preventDefault()
                      e.currentTarget.value = ''
                      seguirTrasCartel()
                      return
                    }
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      const v = e.currentTarget.value
                      e.currentTarget.value = ''
                      onCodigo(v)
                    }
                  }}
                  style={{ height: 52, fontSize: 18, borderWidth: 3, borderColor: escuchando ? color.successBorder : color.line }}
                />
              )}
              {!escuchando && !cartel && (!fundas || modelo) && (
                <button
                  type="button"
                  onClick={() => inputRef.current?.focus()}
                  style={{ display: 'block', width: '100%', height: 'auto', padding: space[2], border: `1px dashed ${color.warningInk}`, borderRadius: 8, background: 'transparent', color: color.warningInk, fontSize: font.md, cursor: 'pointer' }}
                >
                  Lector inactivo: hacé clic acá para seguir.
                </button>
              )}

              {conEtiquetaPedido && (
                <label style={{ alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: font.sm, color: color.ink2, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={etiquetaPedido}
                    onChange={(e) => {
                      setEtiquetaPedido(e.target.checked)
                      guardarEtiquetaPedido(e.target.checked)
                      // ⛔ Sacarle el foco al lector: el próximo código tiene que entrar igual.
                      setTimeout(() => inputRef.current?.focus(), 0)
                    }}
                    style={{ accentColor: 'var(--mo-brand-solid)', width: 16, height: 16 }}
                  />
                  Imprimir la etiqueta de pedido al escanear
                </label>
              )}

              {rapida && !devolucion && et && (
                <ImpresionRapida
                  vars={varsInv}
                  et={et}
                  onCerrar={() => {
                    setRapida(false)
                    setTimeout(() => inputRef.current?.focus(), 0)
                  }}
                />
              )}

              <UltimaLectura l={ultima} mayorista={codigoMayorista} pared={ultima?.linea.exhib ? pedido.find((x) => x.vid === ultima.linea.vid) ?? null : null} onUbicacion={imprimirUbicacion} et={devolucion ? null : et} bolsa={bolsa} foto={ultima ? fotoDe(ultima.linea) : null} onEtiquetaPedido={imprimirPedido} sola={etiquetaPedido} />

              <section style={{ background: color.surface, border: `1px solid ${color.line}`, borderRadius: 12, overflow: 'hidden' }}>
                <header style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: space[2], padding: `${space[3]}px ${space[4]}px`, borderBottom: `1px solid ${color.line}` }}>
                  <b style={{ fontSize: font.lg }}>Productos</b>
                  <span style={{ fontSize: font.sm, color: color.mut }}>
                    {fundas && rModelo ? `${modelo}: ${rModelo.escaneadas} de ${rModelo.pedidas} escaneados` : `${r.escaneadas} de ${r.pedidas} escaneados`}
                  </span>
                  {!devolucion && eligeOrden(pedido) && (
                    <span style={{ marginLeft: 'auto' }}>
                      <OrdenarPor
                        orden={orden}
                        conGrupo={tieneDosGrupos(pedido)}
                        onOrden={(o) => {
                          onOrden(o)
                          setTimeout(() => inputRef.current?.focus(), 0)
                        }}
                      />
                    </span>
                  )}
                </header>
                {abiertas.length > 0 ? (
                  <>
                    <div style={{ padding: `${space[2]}px ${space[4]}px 0`, fontSize: font.xs, fontWeight: 800, color: color.mut, letterSpacing: '.04em' }}>FALTAN · {abiertas.length}</div>
                    <Renglones lineas={ordenar(abiertas)} {...props} onSumar={fundas ? sumarUna : undefined} />
                  </>
                ) : (
                  <div style={{ padding: space[4], color: color.successInk, fontWeight: 600 }}>Está todo escaneado: tocá Finalizar.</div>
                )}
                {completas.length > 0 && (
                  <>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => setVerCompletas((x) => !x)}
                      aria-expanded={verCompletas}
                      style={{ height: 'auto', display: 'block', width: '100%', textAlign: 'left', border: 0, borderTop: `1px solid ${color.line}`, background: 'transparent', cursor: 'pointer', padding: `${space[2]}px ${space[4]}px`, fontSize: font.xs, fontWeight: 800, color: color.successInk, letterSpacing: '.04em' }}
                    >
                      {verCompletas ? '▾' : '▸'} COMPLETAS · {completas.length}
                    </button>
                    {verCompletas && <Renglones lineas={ordenar(completas)} {...props} />}
                  </>
                )}
              </section>

              {insumos.length > 0 && (
                <section aria-label="Insumos" style={{ background: color.surface, border: `1px solid ${color.line}`, borderRadius: 12, overflow: 'hidden' }}>
                  <header style={{ display: 'flex', alignItems: 'baseline', gap: space[2], padding: `${space[3]}px ${space[4]}px`, borderBottom: `1px solid ${color.line}` }}>
                    <b style={{ fontSize: font.lg }}>Insumos</b>
                    <span style={{ fontSize: font.sm, color: color.mut }}>{insumos.filter((i) => marcados?.[i.id]).length} de {insumos.length} marcados</span>
                  </header>
                  {insumos.map((i) => (
                    <label key={i.id} style={{ display: 'flex', alignItems: 'center', gap: space[3], padding: `${space[2]}px ${space[4]}px`, minHeight: 48, borderBottom: `1px solid ${color.bg2}`, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={!!marcados?.[i.id]}
                        onChange={(e) => {
                          const v = e.target.checked
                          setMarcados((m) => ({ ...m, [i.id]: v }))
                          // ⛔ Sacarle el foco al lector: el próximo código tiene que entrar igual.
                          setTimeout(() => inputRef.current?.focus(), 0)
                        }}
                        style={{ accentColor: 'var(--mo-brand-solid)', width: 20, height: 20, margin: 0 }}
                      />
                      <FotoProducto src={null} nombre={i.nombre} insumo />
                      <span style={{ flex: 1, minWidth: 0 }}><b>{i.nombre}</b> <span style={{ color: color.mut }}>· {i.unidad}</span></span>
                      <b style={{ fontSize: font.lg }}>{i.cant}</b>
                    </label>
                  ))}
                </section>
              )}

              {/* Con tandas ya transferidas no se puede descartar: esos productos ya cambiaron de depósito. */}
              {yaTransferidas === 0 && (
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <Button variant="ghost" tone="danger" onClick={() => void onDescartar()}>
                    Descartar preparación
                  </Button>
                </div>
              )}
            </>
          )}
        </div>

        <aside style={{ background: color.surface, border: `1px solid ${color.line}`, borderRadius: 12, padding: space[4], display: 'flex', flexDirection: 'column', gap: space[3] }}>
          <div>
            <b style={{ fontSize: font.lg }}>
              {titulo} · {camino}
            </b>
            <div style={{ fontSize: font.sm, color: color.mut }}>
              {armado.persona || 'Sin empezar'} · desde las {new Date(armado.creado_en).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}
            </div>
          </div>
          {grupos.length > 1 &&
            grupos.map((g) => {
              const c = cuenta(g.lineas)
              return (
                <div key={g.titulo} style={{ display: 'flex', justifyContent: 'space-between', fontSize: font.base }}>
                  <span>{g.titulo}</span>
                  <b>
                    {c.e} de {c.p}
                  </b>
                </div>
              )
            })}
          {yaTransferidas > 0 && (
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: font.base, color: color.mut }}>
              <span>Ya transferidos</span>
              <b>{yaTransferidas}</b>
            </div>
          )}
          <div style={{ borderTop: `1px solid ${color.line}`, paddingTop: space[3] }}>
            <div style={{ fontSize: font.xs, fontWeight: 800, color: color.mut, letterSpacing: '.04em' }}>ESCANEADOS</div>
            <div style={{ fontSize: 34, fontWeight: 800, lineHeight: 1.1 }}>
              {r.escaneadas} <span style={{ fontSize: font.lg, fontWeight: 600, color: color.mut }}>de {r.pedidas}</span>
            </div>
            <div style={{ height: 6, background: color.bg2, borderRadius: 3, overflow: 'hidden', marginTop: space[2] }}>
              <div style={{ width: `${r.pedidas ? Math.round((r.escaneadas / r.pedidas) * 100) : 0}%`, height: '100%', background: 'var(--mo-brand-solid)' }} />
            </div>
          </div>
          {!terminar && devolucion && (
            <Button variant="outline" onClick={() => setTerminar('seguir')} disabled={porTransferir <= 0} title="Transfiere lo escaneado hasta ahora y la lista sigue abierta" style={{ height: 44 }}>
              Transferir y continuar
            </Button>
          )}
          {!terminar && (
            <Button variant="solid" tone="brand" onClick={finalizar} disabled={codigoMayorista != null && r.escaneadas === 0 && !Object.keys(faltantes).length} style={{ height: 52, fontSize: font.lg }}>
              Finalizar
            </Button>
          )}
        </aside>
      </div>

      {cartel && <CartelFreno cartel={cartel} extra={extra} foto={cartel.foto ?? null} onSeguir={seguirTrasCartel} onLlevarIgual={cartel.deMas ? () => setDeMas(cartel.deMas!) : undefined} />}
      {deMas && (
        <ModalDeMas
          armado={armado}
          nombre={`${deMas.prenda.name}${talle(deMas.prenda.size) ? ` ${talle(deMas.prenda.size)}` : ''}`}
          prenda={deMas.prenda}
          onCerrar={() => setDeMas(null)}
          onListo={(a) => llevadaDeMas(a, deMas.codigo)}
        />
      )}
      <Modal abierto={info} onCerrar={() => setInfo(false)} titulo={`Cómo se prepara · ${titulo}`} pie={<Button variant="solid" tone="brand" onClick={() => setInfo(false)}>Listo</Button>}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: space[2], fontSize: font.base, color: color.ink2 }}>
          {devolucion ? (
            <>
              <p style={{ margin: 0 }}>
                {codigoMayorista ? <>Van todos en <b>una bolsa con el número {codigoMayorista}</b>, al Depósito.</> : <b>Retirar solo de la reserva, nunca la exhibida.</b>}
              </p>
              {!bdi && !codigoMayorista && (
                <p style={{ margin: 0 }}>
                  <b>En bolsa</b>: va en la bolsa de su producto, con la etiqueta de 10 × 15. <b>Libre</b>: al carro.
                </p>
              )}
              <p style={{ margin: 0 }}>
                <b>Transferir y continuar</b>: transfiere lo escaneado hasta ahora y la lista sigue abierta.
              </p>
            </>
          ) : (
            <>
              <p style={{ margin: 0 }}>
                <b style={{ color: color.successInk }}>Pedido</b>: va a la bolsa de pedidos, no al local.
              </p>
              <p style={{ margin: 0 }}>
                <b style={{ color: color.warningInk }}>Para exhibir</b>: la primera va con alarma, etiqueta de precio y etiqueta de formas de pago.
              </p>
              <p style={{ margin: 0 }}>
                <b style={{ color: color.brand }}>Con alarma, sin precio</b>: todas con alarma, ninguna con etiqueta de precio.
              </p>
            </>
          )}
          {conExhibicion && (
            <p style={{ margin: 0 }}>
              <b style={{ color: color.warningInk }}>Exhibición</b>: cada funda va con la etiqueta de su lugar, que sale al escanearla. Si cambia el lugar, se imprime de nuevo.
            </p>
          )}
          <p style={{ margin: 0 }}>Lo que no va frena la pantalla con un aviso rojo: separalo.</p>
        </div>
      </Modal>
    </div>
  )
}

/** La prenda del pedido con la forma que piden las etiquetas. */
const varDeLinea = (l: LineaPedido): VarianteEti => ({ id: l.vid, pid: l.pid, name: l.name, size: l.size, sku: l.sku, barcode: l.barcode, stock: 0 })

/** El número que muestra una transferencia: el del documento de Areben Gestión (T-n) o el de antes. */
function numeroTransferencia(t: { tandas?: { erp?: number | string | null; transfer_id?: string | number | null }[]; erp?: number | string | null; transfer_id?: string | number | null } | null | undefined): string {
  if (!t) return ''
  const ultima = t.tandas?.at(-1)
  const erp = ultima?.erp ?? t.erp
  if (erp) return `T-${erp}`
  return String(ultima?.transfer_id ?? t.transfer_id ?? '')
}

function UltimaLectura({ l, mayorista, pared, onUbicacion, et, bolsa, foto, onEtiquetaPedido, sola }: { l: Extract<Lectura, { tipo: 'suma' }> | null; /** El número de la bolsa de un pedido mayorista. */ mayorista: string | null; /** Una funda para la pared: su renglón de AHORA, con el lugar que tenga. */ pared: LineaPedido | null; onUbicacion: (l: LineaPedido) => void; et: EtiquetasArmado | null; bolsa: { va: ReturnType<typeof bolsaDeLectura> } | null; foto: string | null; onEtiquetaPedido: (l: LineaPedido, numero: NroPedido) => void; /** La etiqueta ya salió sola al escanear. */ sola: boolean }) {
  if (!l)
    return <div style={{ padding: space[4], border: `1px solid ${color.line}`, borderRadius: 'var(--mo-r-xl)', textAlign: 'center', color: color.mut, fontSize: font.md, background: color.surface }}>Escaneá el primer producto.</div>
  const ok = l.faltan === 0
  // «Para exhibir» en amarillo; «con alarma, sin precio» en índigo, para no confundirlas (Darío, 12-oct-2026).
  // «Pedido» en verde y grande: no es un detalle del producto, cambia adónde va (1-nov-2026).
  const borde = l.pedido ? color.successInk : l.exhibir ? color.warningInk : l.soloAlarma ? color.brand : ok ? color.successBorder : color.line
  const fondo = l.pedido ? color.successBg : l.exhibir ? color.warningBg : l.soloAlarma ? color.brandBg : color.surface
  return (
    <div role="status" style={{ padding: space[4], borderRadius: 'var(--mo-r-xl)', border: `2px solid ${borde}`, background: fondo, display: 'flex', gap: space[4], alignItems: 'center' }}>
      <FotoProducto src={foto} nombre={l.linea.name} size={96} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: font.xs, fontWeight: 800, color: color.mut, letterSpacing: '.04em' }}>ÚLTIMO ESCANEADO</div>
        {mayorista && <div style={{ fontSize: 28, fontWeight: 800, color: color.brand }}>A la bolsa {mayorista}</div>}
        {bolsa && (
          // Devolución (Darío, 15-oct-2026): lo que va en bolsa, a la bolsa de SU producto; el resto, libre al carro.
          <div style={{ fontSize: 28, fontWeight: 800, color: bolsa.va ? color.brand : color.ink2 }}>{bolsa.va ? `${bolsa.va.nueva ? 'Bolsa nueva' : 'A la bolsa'} ${bolsa.va.bolsa}` : 'Libre al carro'}</div>
        )}
        {l.pedido && <div style={{ fontSize: 28, fontWeight: 800, color: color.successInk }}>{avisoBolsa(l.nro ? [l.nro] : undefined)}</div>}
        {l.nro && (
          <div style={{ display: 'flex', alignItems: 'center', gap: space[3], flexWrap: 'wrap', margin: `${space[2]}px 0` }}>
            <div role="img" aria-label={`Etiqueta de 50 × 25 ${typeof l.nro === 'string' ? l.nro : `del pedido #${l.nro}`}`} style={{ width: 200, height: 100, boxSizing: 'border-box', background: '#fff', color: '#000', border: `1px solid ${color.line2}`, borderRadius: 4, padding: '8px 10px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', overflow: 'hidden', flex: 'none' }}>
              <div style={{ fontSize: 24, fontWeight: 800, lineHeight: 1, whiteSpace: 'nowrap' }}>{tituloEtiquetaPedido(l.nro).titulo}</div>
              {tituloEtiquetaPedido(l.nro).nota && <div style={{ fontSize: 13, fontWeight: 800, lineHeight: 1 }}>{tituloEtiquetaPedido(l.nro).nota}</div>}
              <div style={{ fontSize: 13, fontWeight: 700, lineHeight: 1.15 }}>{l.linea.name}</div>
              <div style={{ fontSize: 13, lineHeight: 1 }}>{talle(l.linea.size)}</div>
            </div>
            <Button variant="outline" onMouseDown={(e) => e.preventDefault()} onClick={() => onEtiquetaPedido(l.linea, l.nro!)}>
              {sola ? 'Imprimir de nuevo' : 'Imprimir etiqueta'}
            </Button>
          </div>
        )}
        {pared?.exhib && (
          <div style={{ display: 'flex', alignItems: 'center', gap: space[3], flexWrap: 'wrap', margin: `${space[2]}px 0` }}>
            <div role="img" aria-label={`Etiqueta de ubicación ${pared.exhib.lugar || 'sin lugar'}`} style={{ width: 200, height: 100, boxSizing: 'border-box', background: '#fff', color: '#000', border: `1px solid ${color.line2}`, borderRadius: 4, padding: '6px 10px', display: 'flex', flexDirection: 'column', justifyContent: 'center', overflow: 'hidden', flex: 'none' }}>
              <div style={{ fontSize: 42, fontWeight: 800, lineHeight: 1 }}>{pared.exhib.lugar || '—'}</div>
              <div style={{ fontSize: 13, fontWeight: 700, lineHeight: 1.15, marginTop: 4, whiteSpace: 'nowrap', overflow: 'hidden' }}>{pared.name}</div>
              <div style={{ fontSize: 13, lineHeight: 1.15 }}>{talle(pared.size)}</div>
            </div>
            <Button variant="outline" onMouseDown={(e) => e.preventDefault()} onClick={() => onUbicacion(pared)}>
              {textoUbicacion(pared)}
            </Button>
          </div>
        )}
        {l.soloAlarma && <div style={{ fontSize: font.lg, fontWeight: 800, color: color.brand }}>Con alarma · sin etiqueta de precio</div>}
        {l.exhibir && <div style={{ fontSize: font.lg, fontWeight: 800, color: color.warningInk }}>Para exhibir: alarma y etiquetas</div>}
        <div style={{ fontSize: 22, fontWeight: 700, color: color.ink }}>
          {l.linea.name} {talle(l.linea.size) && <span style={{ fontWeight: 400 }}>· {talle(l.linea.size)}</span>}{pared?.exhib && ` → ${pared.exhib.lugar || 'falta el lugar'}`}
        </div>
        <div style={{ fontSize: font.lg, color: ok ? color.successInk : color.ink2, fontWeight: 600 }}>{ok ? `✓ Completa (${l.linea.cant})` : `${l.n} / ${l.linea.cant}`}</div>
        {l.exhibir && et && (
          <div style={{ marginTop: space[2] }}>
            <BotonEtiquetasExhibir v={varDeLinea(l.linea)} et={et} />
          </div>
        )}
      </div>
    </div>
  )
}

const textoUbicacion = (l: LineaPedido) => (l.exhib?.etiqueta && l.exhib.etiqueta === l.exhib.lugar ? 'Imprimir de nuevo' : 'Imprimir etiqueta')

/** Los renglones de la preparación: posición, foto, producto con sus marcas, lo escaneado y lo que se puede hacer a mano. */
function Renglones({ lineas, escaneos, faltantes, transferido, onSacar, onCaja, onSumar, et, ubicDe, fotoDe, titulos, onLugar, onUbicacion, alLector }: {
  lineas: LineaPedido[]
  escaneos: Record<string, number>
  faltantes: Record<string, MotivoFaltante>
  transferido: Record<string, number>
  onSacar: (l: LineaPedido) => void
  onCaja: (l: LineaPedido) => void
  onSumar?: (l: LineaPedido) => void
  et: EtiquetasArmado | null
  ubicDe: Record<string, string>
  fotoDe: (it: { sku?: string; name: string }) => string | null
  /** Ordenado por grupo: cada uno con su título. Por posición ⛔: saldrían repetidos. */
  titulos: boolean
  /** Exhibición (BDI): el lugar se escribe acá, en el Depósito, y la etiqueta sale con ese lugar. */
  onLugar: (l: LineaPedido, texto: string) => void
  onUbicacion: (l: LineaPedido) => void
  alLector: () => void
}) {
  return (
    <div>
      {lineas.map((l, i) => {
        const n = escaneos[l.vid] || 0
        const grupo = tituloDeLinea(l)
        const reponer = l.cant > (l.paraPedido || 0)
        return (
          <Fragment key={l.vid}>
            {titulos && (i === 0 || tituloDeLinea(lineas[i - 1]) !== grupo) && (
              <div style={{ padding: `${space[2]}px ${space[4]}px 0`, fontWeight: 800, fontSize: font.sm, color: grupo === 'Pedidos' ? color.successInk : l.exhib ? color.warningInk : color.brand }}>{grupo}</div>
            )}
            <div data-renglon={l.vid} style={{ display: 'flex', alignItems: 'center', gap: space[3], padding: `${space[2]}px ${space[4]}px`, borderBottom: `1px solid ${color.bg2}`, flexWrap: 'wrap' }}>
              <span title="Posición" style={{ width: 44, textAlign: 'center', fontWeight: 800, fontSize: font.sm, color: color.ink2 }}>{ubicDe[l.vid] || l.ubic || '—'}</span>
              <FotoProducto src={fotoDe(l)} nombre={l.name} />
              <div style={{ flex: '1 1 220px', minWidth: 0 }}>
                <b>{l.name}</b> <span style={{ color: color.mut }}>· {talle(l.size) || 'Única'}</span>
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center', marginTop: 2 }}>
                  <span style={{ fontSize: font.xs, color: color.mut2, marginRight: 4 }}>{l.sku || 'sin SKU'}</span>
                  {(l.paraPedido || 0) > 0 && <ChipMarca m="pedido" texto={textoPedidos(l.nros) || `${l.paraPedido} para pedido`} title="Las primeras que se escanean van a la bolsa de pedidos" />}
                  {l.exhibir && reponer && <ChipMarca m="exhibir" />}
                  {l.soloAlarma && reponer && <ChipMarca m="alarma" title="Todas con alarma, ninguna con etiqueta de precio" />}
                  {l.bolsa && <Pastilla tono="br" title="Va en la bolsa de su producto">En bolsa</Pastilla>}
                  {faltantes[l.vid] === 'no-estaba' && <Pastilla tono="da">No encontrada</Pastilla>}
                  {l.exhibir && reponer && et && <BotonEtiquetasExhibir v={varDeLinea(l)} et={et} size="sm" />}
                </div>
              </div>
              {l.exhib && (
                <input
                  className="mo-input"
                  value={l.exhib.lugar}
                  maxLength={3}
                  placeholder="Lugar"
                  aria-label={`Lugar de ${l.name} ${talle(l.size)}`}
                  onChange={(e) => onLugar(l, e.target.value)}
                  // Enter vuelve al lector: el próximo código ⛔ puede caer en el lugar.
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); alLector() } }}
                  style={{ width: 66, height: 32, textAlign: 'center', padding: 0, fontWeight: 800, borderColor: esLugar(l.exhib.lugar) ? undefined : color.dangerBorder }}
                />
              )}
              <b style={{ fontSize: font.lg, minWidth: 54, textAlign: 'right', color: n >= l.cant ? color.successInk : n > 0 ? color.ink : color.mut2 }}>
                {n}/{l.cant}
              </b>
              <span style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                {l.exhib && n > 0 && (
                  <Button size="sm" variant="outline" onMouseDown={(e) => e.preventDefault()} onClick={() => onUbicacion(l)} aria-label={`${textoUbicacion(l)} de ubicación de «${l.name}»`}>
                    {textoUbicacion(l)}
                  </Button>
                )}
                {l.caja && n < l.cant && (
                  <Button size="sm" variant="outline" onMouseDown={(e) => e.preventDefault()} onClick={() => onCaja(l)} title="La caja cerrada no tiene etiqueta: suma la caja entera" aria-label={`Sumar una caja cerrada de «${l.name}»`}>
                    Caja cerrada (+{Math.min(l.caja, l.cant - n)})
                  </Button>
                )}
                {onSumar && n < l.cant && (
                  <Button size="sm" variant="outline" onMouseDown={(e) => e.preventDefault()} onClick={() => onSumar(l)} title="Para una funda sin código de barras: la suma e imprime su etiqueta" aria-label={`Sumar una de «${l.name}» sin escanear`}>
                    +1 sin código
                  </Button>
                )}
                {n > (transferido[l.vid] || 0) && (
                  <Button size="sm" variant="ghost" onMouseDown={(e) => e.preventDefault()} onClick={() => onSacar(l)} title="Restar uno (escaneo por error)" aria-label={`Restar uno de «${l.name}»`}>
                    −1
                  </Button>
                )}
              </span>
            </div>
          </Fragment>
        )
      })}
    </div>
  )
}

/** BDI: el modelo con el que se trabaja, con lo escaneado de cada uno, y si imprime al escanear. */
function SelectorModelo({ modelos, modelo, onElegir, imprimir, setImprimir }: {
  modelos: { nombre: string; pedidas: number; escaneadas: number }[]
  modelo: string | null
  onElegir: (m: string) => void
  imprimir: boolean
  setImprimir: (v: boolean) => void
}) {
  return (
    <div style={{ marginBottom: space[3] }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: space[3], flexWrap: 'wrap', marginBottom: space[2] }}>
        <b style={{ fontSize: font.md, color: color.ink }}>Modelo</b>
        <label style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6, fontSize: font.sm, color: color.ink2, cursor: 'pointer' }}>
          <input type="checkbox" checked={imprimir} onChange={(e) => setImprimir(e.target.checked)} style={{ accentColor: 'var(--mo-brand-solid)', width: 16, height: 16 }} />
          Imprimir la etiqueta al escanear
        </label>
      </div>
      <div style={{ display: 'flex', gap: space[2], flexWrap: 'wrap' }}>
        {modelos.map((m) => {
          const elegido = m.nombre === modelo
          const listo = m.escaneadas >= m.pedidas
          return (
            <Button key={m.nombre} size="sm" variant={elegido ? 'solid' : 'outline'} tone={elegido ? 'brand' : 'neutral'} onMouseDown={(e) => e.preventDefault()} onClick={() => onElegir(m.nombre)}>
              {m.nombre} · {listo ? '✓' : `${m.escaneadas}/${m.pedidas}`}
            </Button>
          )
        })}
      </div>
      {imprimir && (
        <div style={{ fontSize: font.sm, color: color.mut, marginTop: space[2] }}>
          Cada funda abre la ventana de impresión: la primera vez, elegí la Zebra. Después, Enter.
        </div>
      )}
    </div>
  )
}

/**
 * Llevar igual lo que sobra o no estaba pedido: la encargada elige su usuario y pone su PIN (Bruno 30-nov). El PIN lo verifica el
 * servidor, que suma el renglón y deja quién autorizó.
 */
function ModalDeMas({ armado, nombre, prenda, onCerrar, onListo }: { armado: Armado; nombre: string; prenda: Prenda; onCerrar: () => void; onListo: (a: Armado) => void }) {
  const marca = storeDeLinea(armado.linea)
  const [personas, setPersonas] = useState<{ usuario: string; nombre: string }[] | null>(null)
  const [persona, setPersona] = useState('')
  const [pin, setPin] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [trabajando, setTrabajando] = useState(false)
  useEffect(() => {
    let vivo = true
    leerEncargadas(marca).then((r) => vivo && setPersonas(r.encargadas ?? [])).catch(() => vivo && setPersonas([]))
    return () => { vivo = false }
  }, [marca])
  const falta = !persona.trim() || pin.length !== 4
  const autorizar = async () => {
    if (falta || trabajando) return
    setTrabajando(true)
    setError(null)
    try {
      const r = await sumarDeMasArmado(armado.linea, armado.id, prenda, persona.trim(), pin)
      onListo(r.armado)
    } catch (e) {
      setError((e as Error).message)
      setPin('')
    } finally {
      setTrabajando(false)
    }
  }
  return (
    <Modal abierto onCerrar={onCerrar} titulo="Llevar igual" cerrarConFondo={false}
      pie={
        <>
          <Button variant="outline" onClick={onCerrar}>Cancelar</Button>
          <Button variant="solid" tone="brand" disabled={falta} loading={trabajando} onClick={() => void autorizar()}>Autorizar</Button>
        </>
      }>
      <form onSubmit={(ev) => { ev.preventDefault(); void autorizar() }} style={{ display: 'grid', gap: space[3] }}>
        <div style={{ fontSize: font.lg, fontWeight: 600 }}>{nombre}</div>
        <span style={{ color: color.mut }}>Se agrega 1 a la reposición de hoy. Lo autoriza la encargada con su PIN.</span>
        <Field label="Encargada">
          {personas && personas.length > 0
            ? <Select value={persona} onChange={(ev) => setPersona(ev.target.value)}><option value="">Elegir…</option>{personas.map((p) => <option key={p.usuario} value={p.usuario}>{p.nombre}</option>)}</Select>
            : <Input value={persona} onChange={(ev) => setPersona(ev.target.value)} placeholder="Su usuario del monitor" autoComplete="off" />}
        </Field>
        <Field label="PIN de 4 dígitos">
          <Input type="password" inputMode="numeric" maxLength={4} value={pin} onChange={(ev) => setPin(ev.target.value.replace(/\D/g, '').slice(0, 4))} autoComplete="off" autoFocus style={{ letterSpacing: '0.4em', width: 120 }} />
        </Field>
        {error && <Notice tone="danger">{error}</Notice>}
      </form>
    </Modal>
  )
}

function CartelFreno({ cartel, extra, foto, onSeguir, onLlevarIgual }: { cartel: Cartel; extra: number; foto: string | null; onSeguir: () => void; onLlevarIgual?: () => void }) {
  return (
    <div
      role="alertdialog"
      aria-label={cartel.titulo}
      onMouseDown={(e) => e.preventDefault()}
      style={{ position: 'fixed', inset: 0, zIndex: 1000, background: color.danger, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: space[4] }}
    >
      <div style={{ maxWidth: 600, textAlign: 'center' }}>
        {foto ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={foto} alt="" style={{ width: 120, height: 120, objectFit: 'cover', borderRadius: 14, border: '3px solid #fff' }} />
        ) : (
          <div style={{ fontSize: 56, lineHeight: 1 }}>✋</div>
        )}
        <div style={{ fontSize: 32, fontWeight: 800, marginTop: space[3] }}>{cartel.titulo}</div>
        {cartel.nombre && <div style={{ fontSize: font.md, marginTop: space[2], opacity: 0.85 }}>{cartel.nombre}</div>}
        <div style={{ fontSize: font.lg, marginTop: space[3] }}>{cartel.texto}</div>
        {extra > 0 && (
          <div style={{ fontSize: font.md, marginTop: space[3], padding: space[3], background: 'rgba(0,0,0,.2)', borderRadius: 'var(--mo-r-xl)' }}>
            {extra === 1 ? '1 lectura' : `${extra} lecturas`} con este aviso abierto: no {extra === 1 ? 'se contó' : 'se contaron'}. Volvé a escanear.
          </div>
        )}
        <div style={{ marginTop: space[5] }}>
          <Button variant="solid" tone="neutral" size="lg" onMouseDown={(e) => e.preventDefault()} onClick={onSeguir}>
            Continuar
          </Button>
          {onLlevarIgual && (
            <Button variant="outline" tone="neutral" size="lg" onMouseDown={(e) => e.preventDefault()} onClick={onLlevarIgual} style={{ marginLeft: space[3], background: 'rgba(255,255,255,.15)', color: '#fff' }}>
              Llevar igual (PIN)
            </Button>
          )}
          <div style={{ fontSize: font.sm, marginTop: space[2], opacity: 0.85 }}>o apretá Esc o la barra espaciadora</div>
        </div>
      </div>
    </div>
  )
}

/** Un paso de la preparación en la misma pantalla (Cerrar, Transferida): ⛔ una ventana encima. */
function Paso({ titulo, pie, children }: { titulo: string; pie: React.ReactNode; children: React.ReactNode }) {
  return (
    <section style={{ background: color.surface, border: `1px solid ${color.line}`, borderRadius: 12, padding: space[4], display: 'flex', flexDirection: 'column', gap: space[3] }}>
      <b style={{ fontSize: font.xl }}>{titulo}</b>
      <div>{children}</div>
      <div style={{ display: 'flex', gap: space[2], justifyContent: 'flex-end', flexWrap: 'wrap', borderTop: `1px solid ${color.line}`, paddingTop: space[3] }}>{pie}</div>
    </section>
  )
}

/**
 * Cerrar: por cada renglón incompleto se pregunta «¿no estaba, o lo dejás para después?», y recién
 * con todo contestado se transfiere. Si Areben Gestión rechaza renglones (no movió nada), se muestran y se
 * pueden sacar para transferir el resto.
 */
function Terminar({ abierto, seguir, transferido, armado, marcados, escaneos, faltantes, setEscaneos, setFaltantes, fotoDe, ubicDe, onCerrar, onTanda, onTransferido, onSinConfirmar }: {
  abierto: boolean
  /** «Transferir y continuar»: no pregunta por lo que falta y el armado sigue abierto. */
  seguir: boolean
  transferido: Record<string, number>
  armado: Armado
  /** Los insumos marcados a mano. */
  marcados?: InsumosMarcados
  escaneos: Record<string, number>
  faltantes: Record<string, MotivoFaltante>
  setEscaneos: React.Dispatch<React.SetStateAction<Record<string, number>>>
  setFaltantes: React.Dispatch<React.SetStateAction<Record<string, MotivoFaltante>>>
  fotoDe: (it: { sku?: string; name: string }) => string | null
  ubicDe: Record<string, string>
  onCerrar: () => void
  /** `nueva` = false: no salió nada nuevo (la tanda ya estaba hecha y su respuesta se había perdido). */
  onTanda: (t: NonNullable<Armado['transfer']>, nueva: boolean) => void
  onTransferido: (t: Armado['transfer'] | null) => void
  /** Quedó sin confirmar: se vuelve a la lista, que deja transferir de nuevo. */
  onSinConfirmar: () => void
}) {
  // Lo escaneado puede ir a dos lados: al Local y, las fundas para la pared de BDI, a Exhibición.
  const escaneadas = armado.pedido.filter((l) => (escaneos[l.vid] || 0) > 0)
  const conPared = escaneadas.some((l) => l.exhib)
  const adonde = !conPared ? `al ${destino(armado.sentido)}` : escaneadas.some((l) => !l.exhib) ? 'al Local y a Exhibición' : 'a Exhibición'
  const [enviando, setEnviando] = useState(false)
  const [rechazados, setRechazados] = useState<Rechazado[]>([])
  const [error, setError] = useState<string | null>(null)
  const [hecho, setHecho] = useState<Armado['transfer'] | null>(null)
  // Quedó sin confirmar: ⛔ se reintenta desde acá; en la lista se puede transferir de nuevo.
  const [sinConfirmar, setSinConfirmar] = useState(false)
  const incompletas = seguir ? [] : armado.pedido.filter((l) => (escaneos[l.vid] || 0) < l.cant)
  const sinMarcar = (armado.insumos ?? []).filter((i) => !marcados?.[i.id])
  const sinContestar = incompletas.filter((l) => !faltantes[l.vid])
  const r = resumenArmado(armado.pedido, escaneos)
  const porTransferir = r.escaneadas - Object.values(transferido).reduce((x, n) => x + n, 0)
  const porVid = useMemo(() => Object.fromEntries(armado.pedido.map((l) => [l.vid, l])), [armado.pedido])

  const transferir = async (esc = escaneos, fal = faltantes) => {
    setEnviando(true)
    setError(null)
    setRechazados([])
    try {
      const d = await transferirArmado(armado.linea, armado.id, esc, fal, seguir, exhibDe(armado.pedido), marcados)
      if (seguir) onTanda(d.transfer, !!d.tanda)
      else setHecho(d.transfer ?? {})
    } catch (e) {
      if (e instanceof ErrorArmado && e.status === 422 && Array.isArray(e.datos.rechazados)) setRechazados(e.datos.rechazados as Rechazado[])
      // 🔴 Sin respuesta clara (internet, servidor cortado, «ya se cerró»): puede haber salido igual.
      // Antes de mostrar un error se mira cómo quedó el armado, para que nadie la repita a mano en
      // otra pantalla creyendo que falló (revisión del 12-oct-2026).
      const incierto = e instanceof ErrorArmado && ![400, 422, 429].includes(e.status)
      if (!incierto || !(await verComoQuedo(e as Error))) setError((e as Error).message)
    } finally {
      setEnviando(false)
    }
  }

  /** Mira el armado en el servidor. `true` si ya se resolvió qué mostrar (hecho o sin confirmar). */
  const verComoQuedo = async (e: Error): Promise<boolean> => {
    let a: Armado | null
    try {
      a = await leerArmadoHoy(armado.linea, armado.sentido)
    } catch {
      setError(`${e.message} No se sabe si la transferencia salió: cuando vuelva la conexión, tocá de nuevo «Transferir» (no se repite: si ya salió, avisa).`)
      return true
    }
    if (!a || a.id !== armado.id) return false
    if (a.estado === 'transferido') {
      setHecho(a.transfer ?? {})
      return true
    }
    if (a.estado === 'revisar' || a.estado === 'transfiriendo') {
      setSinConfirmar(true)
      return true
    }
    // En curso: si una tanda de «Transferir y continuar» salió y su respuesta se perdió, ya figura.
    if (seguir && a.transfer && (a.transfer.unidades ?? 0) > Object.values(transferido).reduce((x, n) => x + n, 0)) {
      onTanda(a.transfer, true)
      return true
    }
    return false
  }

  if (!abierto) return null
  if (sinConfirmar)
    return (
      <Paso titulo="Transferencia sin confirmar" pie={<Button variant="solid" tone="brand" onClick={onSinConfirmar}>Volver a la lista</Button>}>
        <p style={{ fontSize: font.md, margin: 0 }}>
          Areben Gestión no confirmó la transferencia: <b>puede haberse hecho</b>. En la lista podés transferir de nuevo: sigue la misma transferencia, no la duplica.
        </p>
      </Paso>
    )

  const sacarRechazadas = () => {
    const esc = { ...escaneos }
    const fal = { ...faltantes }
    for (const x of rechazados) {
      delete esc[x.vid]
      fal[x.vid] = 'rechazada'
    }
    setEscaneos(esc)
    setFaltantes(fal)
    void transferir(esc, fal)
  }

  if (hecho) {
    const n = hecho.unidades ?? r.escaneadas
    if (!n)
      return (
        <Paso titulo="Preparación cerrada" pie={<Button variant="solid" tone="brand" onClick={() => onTransferido(hecho)} style={{ height: 44 }}>Volver</Button>}>
          <p style={{ fontSize: font.lg, margin: 0 }}>✓ No se transfirió ningún producto. No encontrados: {noEncontradas({ pedido: armado.pedido, escaneos, faltantes })}.</p>
        </Paso>
      )
    const num = conPared ? (hecho.tandas ?? []).map((t) => numeroTransferencia({ tandas: [t] })).filter(Boolean).join(' y ') : numeroTransferencia(hecho)
    return (
      <Paso titulo="Transferencia realizada" pie={<Button variant="solid" tone="brand" onClick={() => onTransferido(hecho)} style={{ height: 44 }}>Volver</Button>}>
        <p style={{ fontSize: font.lg, margin: 0 }}>
          ✓ {n} {n === 1 ? 'producto transferido' : 'productos transferidos'} {adonde}
          {num ? ` · Transferencia ${num}` : ''}.
        </p>
      </Paso>
    )
  }

  return (
    <Paso
      titulo={seguir ? 'Transferir y continuar' : incompletas.length ? `Sin escanear · ${incompletas.length}` : 'Todo escaneado'}
      pie={
        <>
          <Button variant="ghost" onClick={onCerrar} disabled={enviando}>
            Volver al escaneo
          </Button>
          {rechazados.length > 0 ? (
            <Button variant="solid" tone="brand" onClick={sacarRechazadas} loading={enviando}>
              Excluirlas y transferir
            </Button>
          ) : (
            <Button variant="solid" tone="brand" onClick={() => void transferir()} loading={enviando} disabled={sinContestar.length > 0 || (porTransferir <= 0 && (seguir || (r.escaneadas === 0 && !cierraSinEscanear(armado.sentido, armado.pedido, faltantes))))}>
              {porTransferir > 0 ? `Transferir ${porTransferir} ${porTransferir === 1 ? 'producto' : 'productos'}` : 'Cerrar preparación'}
            </Button>
          )}
        </>
      }
    >
      <p style={{ fontSize: font.md, marginTop: 0 }}>
        {seguir ? (
          <>
            Se transfieren {adonde} los <b>{porTransferir}</b> productos escaneados desde la última transferencia. La lista sigue abierta.
          </>
        ) : (
          <>
            <b>{r.escaneadas}</b> / {r.pedidas} productos escaneados. Se transfieren {adonde} solo los escaneados
            {r.escaneadas > porTransferir ? ` (${r.escaneadas - porTransferir} ya transferidos)` : ''}.
          </>
        )}
      </p>

      {!seguir && sinMarcar.length > 0 && (
        <p style={{ fontSize: font.md, margin: `${space[2]}px 0` }}>
          <b>Insumos sin marcar</b>: {sinMarcar.map((i) => `${i.cant} ${i.nombre}`).join(' · ')}. Quedan pendientes.
        </p>
      )}

      {incompletas.length > 0 && (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: space[2], flexWrap: 'wrap', margin: `${space[3]}px 0` }}>
            <span style={{ flex: '1 1 200px' }} />
            {incompletas.length > 1 && (
              <>
                <span style={{ fontSize: font.sm, color: color.mut }}>Todas:</span>
                <Button size="sm" variant="ghost" onClick={() => setFaltantes((f) => ({ ...f, ...Object.fromEntries(incompletas.map((l) => [l.vid, 'no-estaba' as const])) }))}>
                  No encontradas
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setFaltantes((f) => ({ ...f, ...Object.fromEntries(incompletas.map((l) => [l.vid, 'despues' as const])) }))}>
                  Pendientes
                </Button>
              </>
            )}
          </div>
          {incompletas.map((l) => {
            const n = escaneos[l.vid] || 0
            const m = faltantes[l.vid]
            const elegir = (v: MotivoFaltante) => setFaltantes((f) => ({ ...f, [l.vid]: v }))
            return (
              <div key={l.vid} style={{ display: 'flex', alignItems: 'center', gap: space[2], flexWrap: 'wrap', padding: `${space[2]}px 0`, borderBottom: `1px solid ${color.bg2}` }}>
                <span title="Posición" style={{ width: 44, textAlign: 'center', fontWeight: 800, fontSize: font.sm, color: color.ink2 }}>{ubicDe[l.vid] || l.ubic || '—'}</span>
                <FotoProducto src={fotoDe(l)} nombre={l.name} />
                <span style={{ flex: '1 1 220px', fontSize: font.md }}>
                  {l.name} {talle(l.size) && <span style={{ color: color.mut }}>· {talle(l.size)}</span>}{l.exhib && <b> · {l.exhib.lugar || 'sin lugar'}</b>}
                  <span style={{ color: color.danger, marginLeft: 8, fontWeight: 700 }}>faltan {l.cant - n}</span>
                </span>
                <Button size="sm" variant={m === 'no-estaba' ? 'solid' : 'outline'} tone={m === 'no-estaba' ? 'danger' : 'neutral'} onClick={() => elegir('no-estaba')}>
                  No encontrada
                </Button>
                <Button size="sm" variant={m === 'despues' ? 'solid' : 'outline'} tone={m === 'despues' ? 'brand' : 'neutral'} onClick={() => elegir('despues')}>
                  Pendiente
                </Button>
              </div>
            )
          })}
          {sinContestar.length > 0 && (
            <p style={{ fontSize: font.sm, color: color.mut, marginTop: space[2] }}>Indicá qué pasó con {sinContestar.length === 1 ? 'el que queda' : `los ${sinContestar.length} que quedan`}.</p>
          )}
        </>
      )}

      {error && (
        <div style={{ marginTop: space[3] }}>
          <Notice tone="danger" icon="⚠">
            {error}
            {rechazados.length > 0 && (
              <ul style={{ margin: `${space[2]}px 0 0`, paddingLeft: 18 }}>
                {rechazados.map((x) => (
                  <li key={x.vid}>
                    <b>
                      {porVid[x.vid]?.name ?? x.vid} {talle(porVid[x.vid]?.size || '')}
                    </b>
                    : {motivoRechazo(x.reason)}
                  </li>
                ))}
              </ul>
            )}
            {rechazados.length > 0 && <div style={{ marginTop: space[2] }}>Separalos: hay una diferencia de stock.</div>}
          </Notice>
        </div>
      )}
    </Paso>
  )
}
