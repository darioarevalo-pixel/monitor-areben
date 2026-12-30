'use client'

/**
 * El POS de la Caja (`/pos`, fase C, Bruno 5-oct): una pantalla con SOLO el cobro, sin el menú del
 * monitor, con el formato del POS de Gestión Nube. Izquierda: escanear o buscar, con las prendas en
 * tarjetas. Derecha, fija: el pedido, el total y «Continuar al cobro» (Alt+C).
 *
 * 🔑 **Lo usa sólo la cuenta que abrió la caja** (`puedeUsarPOS`, la MISMA regla que el servidor en
 * `confirmar` y `contar`: sin el servidor, se salta con `curl`). ⛔ Ni un admin. Se entra con
 * «Abrir POS» de la pestaña Caja, que queda como el informativo del turno. La caja se cierra desde
 * los dos lados: acá («Cerrar caja») y en la pestaña.
 *
 * ⛔ No es una ruta de Next: es una rama de `app/[[...seccion]]/page.tsx`, como el panel de WhatsApp
 * (cada ruta es una función y el tope de Hobby está lleno).
 *
/**
 * Caja (key `caja`, área Local, sólo Zattia): el POS propio del local.
 *
 * Se escanea ⇒ cada renglón dice cuántas QUEDAN en el local (o «ÚLTIMA») y cuántas hay en el Depósito ⇒ se
 * elige cómo paga ⇒ «paga con» y el vuelto ⇒ Confirmar: la venta viaja a Gestión Nube y sale el
 * ticket.
 *
 * 🔑 **El dinero lo calcula `lib/caja/core.core.js`, el MISMO que usa el servidor.** La pantalla
 * manda renglones, pagos y el total que vio la cajera; el servidor lo rearma y, si no coincide,
 * contesta 409 sin mandar nada a GN.
 *
 * 🔑 **El precio es el de la ETIQUETA** (`construirPrecios`, el mismo de Etiquetas y del chequeo de
 * exhibición), y la cajera lo puede cambiar como en el POS de GN. Sin precio ⛔ se cobra un cero: el
 * renglón pide que se escriba.
 *
 * 🔴 **El id de la venta nace con el carrito y se guarda con él** (localStorage): si se corta la
 * señal después de confirmar, el reintento lleva el MISMO id y GN ⛔ la duplica (contesta 409 =
 * «ya está»). Se renueva sólo cuando el servidor contestó.
 *
 * 🔴 **Con GN caído el ticket sale igual**, con el número provisorio, y la venta queda en
 * «Pendientes en Gestión Nube» con un cartel rojo hasta que llega.
 *
 * 🔑 **Por Transferencia, la venta ESPERA el pago** (F5): ⛔ sale a GN ni se imprime hasta que
 * aparece en Mercado Pago una transferencia del monto exacto. Cada venta que espera tiene su cartel
 * ámbar, que pregunta cada 5 s; con duda (dos pagos, dos ventas iguales) elige la cajera.
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useSesion } from '@/components/SesionProvider'
import type { Marca } from '@/lib/nav.datos'
import { useDatosMonitor } from '@/components/fundas/useDatosMonitor'
import { useTnPromo } from '@/components/productos/useTnImages'
import { esDeStunned, precioDeCaja, precioSinEspejo } from '@/lib/caja/precio'
import { traerAudit } from '@/lib/tn-audit'
import type { MarcaErp } from '@/lib/erp/cliente'
import type { Producto } from '@/lib/etl/tipos'
import type { ProductoFchk } from '@/lib/tncat/tipos'
import { avisar as avisarSiempre, prepararSonido, type Aviso } from '@/lib/sonido'
import { cobroDosMarcas, partesPorMarca, porQueSeparadas } from '@/lib/caja/dos-marcas.core.js'
import { ResumenDosMarcas } from '@/components/caja/ResumenDosMarcas'
import { NOMBRE_MEDIO, aPagarDe, montoAEsperar, msjOferta, ofertaDe, baseParaMonto, cobro, cuentaDeMedio, cuentaDeOferta, idsDeFeria, mediosOfertaAparte, nombreParaTicket, pagosDeMedio, pagosDeVarios, pctDeMedio, pctDePrenda, pctOfertaDeLinea, renglones, subtotal, subtotalDeFeria } from '@/lib/caja/core.core.js'
import { hoyIso, promosDeCreditoEnMostrador } from '@/lib/agenda'
import { useAgenda } from '@/store/useAgenda'
import { palabrasDeBusqueda } from '@/lib/caja/buscar.core.js'
import { avisoDeRenglon, faltaPreparar, stockSinReservasWeb } from '@/lib/caja/pedidos-web.core.js'
import { billetesDe } from '@/lib/caja/conteo.core.js'
import { aplicarPromos } from '@/lib/caja/promos.core.js'
import { cobroConGift, filasConGift, leerGift, leerSaldo, promosSinGift, repartirUso } from '@/lib/caja/gift-cobro.core.js'
import { normalizarCodigo, pareceGift } from '@/lib/caja/gift.core.js'
import { ModalGiftCard } from '@/components/caja/ModalGiftCard'
import { AvisoTarjeta, BotonGiftODni, type UsoDeSaldo } from '@/components/caja/GiftODni'
import { useLector } from '@/lib/caja/lector'
import { bikiniDePartes, conjuntosConPieza, gruposDelPedido, parteDe, rebajaDeBikini, rebajaEnPartes, renglonesParaMostrar, type ConjuntoCaja } from '@/lib/caja/conjuntos.core.js'
import { registrarRespuesta, repetida } from '@/lib/caja/repetida.core.js'
import { puedeUsarPOS } from '@/lib/caja/cierre.core.js'
import { imprimirDosTickets, imprimirSegun, imprimirTicket, numeroProvisorio, plata, ticketDeCambio, ticketDeVenta, unidadesDeRegalo, type ComprobanteCambio, type DatosTicket } from '@/lib/caja/ticket'
import { claveMail, claveVista, leerMail, vistaParaCliente } from '@/lib/caja/pantalla-cliente'
import { mailOk } from '@/lib/caja/mail'
import { CampoMail } from '@/components/caja/CampoMail'
import { useEsMovil } from '@/lib/caja/movil'
import { anotarError, escucharErrores } from '@/lib/errores/anotar'
import { useVentana } from '@/lib/ventana'
import { marcaDeCaja } from '@/lib/caja/marcas.core.js'
import { MARCA_CAJA, marcaParaPOS, storeCaja, useMarcaDeLaUrl, usarMarcaCaja } from '@/lib/caja/marca'
import {
  buscarNombre,
  buscarProducto,
  cancelarVenta,
  confirmarDosMarcas,
  confirmarVenta,
  elegirVariante,
  leerConfig,
  leerGiftCard,
  type GiftLeida,
  leerPendientes,
  leerTurno,
  leerPedidosWeb,
  reintentarPendientes,
  type Candidato,
  type Config,
  type ListaNombre,
  type PrendaSinStock,
  type ProductoLista,
  type PedidosWeb,
  type Rebaja,
  type Reglas,
  type Stock,
  type Turno,
  type Variante,
  type Venta,
  ventaLlego,
  numeroDeLaVenta,
  puestoCaja,
} from '@/lib/caja/cliente'
import { BandaCambio, ModalCobroCambio, ModalEncargada, ModalVentaOriginal, PedidoCambio } from '@/components/caja/partesCambio'
import { VentanaBikini, VentanaCambio, type Escaner } from '@/components/caja/VentanaBikini'
import { BandaFalla, PedidoFalla, RenglonesFalla } from '@/components/caja/partesFalla'
import { useAltoDeArriba } from '@/components/caja/useAltoDeArriba'
import { AparteDelCanje, BandaPublicidad, LineasPublicidad, type PublicidadUI } from '@/components/caja/partesPublicidad'
import { aFavorDeCanje, cubreTodo, descuentoDePublicidad, faltaEnPublicidad, MAX_PERSONA } from '@/lib/caja/publicidad.core.js'
import { FORMAS_CREDITO, esCredito, medioDeForma, respuestasDe, type FormaCaja } from '@/lib/caja/formas'
import { CuotasDeForma, FilaCredito } from '@/components/caja/TarjetasCredito'
import { cobroEnCero } from '@/lib/caja/cero.core.js'
import { repartoDeFundas } from '@/lib/caja/canje-fundas.core.js'
import { ModalPinYMotivo, ModalVentaEnCero } from '@/components/caja/VentaEnCero'
import { registrarFallaPOS } from '@/lib/caja/falla-pos'
import { puedeVerAlguna, SECCIONES_POSTVENTA } from '@/lib/permisos'
import { credencialConPrompt } from '@/lib/sesion'
import { numeroDeOrigen, useCambio } from '@/components/caja/useCambio'
import { ImpresionRapida } from '@/components/caja/ImpresionRapida'
import { BotonExhibido, PendienteDeExhibicion, useExhibicion } from '@/components/caja/PendienteDeExhibicion'
import { FranjaPuesto } from '@/components/caja/FranjaPuesto'
import { ModalPinEncargada, ModalSinStock } from '@/components/caja/ModalSinStock'
import { FacturarVenta } from '@/components/caja/FacturarVenta'
import { ModalRegalo, type RegaloAviso } from '@/components/caja/ModalRegalo'
import { RepartoRegalo, VentanaImprimir } from '@/components/caja/TicketsRegalo'
import { usePuedeErp } from '@/lib/erp/usePuedeErp'
import { Badge, Button, Card, Field, Icono, Input, Modal, Notice, SectionCard, color, font, radius, shadow, space, weight } from '@/components/ui'
import { useConfirmar } from '@/components/ui/Confirm'
import { ModalVarianteContext } from '@/components/ui/Modal'
import {
  CampoRebaja,
  EsperaTransferencia,
  FilaRenglon,
  FilaGiftCard,
  ElegirVariante,
  GrillaProductos,
  ListaPrendas,
  MEDIOS,
  PedidosWebSinArmar,
  ResumenCobro,
  TarjetaMedio,
  nombreEnTarjeta,
  SiNo,
  AvisoCierre,
  DeteccionTransferencias,
  IrA,
  ModalesTurno,
  UltimaVenta,
  VariosPagos,
  VentasDelTurno,
  aNumero,
  claveDe,
  claveDeRenglon,
  FilaBikini,
  horaAr,
  type PagoUI,
  type Renglon,
} from '@/components/caja/partes'

/**
 * `enviado`: con este id ya se pidió `confirmar` (auditoría A1). Si la respuesta se perdió, la venta
 * puede estar cobrada: «Vaciar pedido» ⛔ renueva el id, y un pedido distinto con él da 409 `yaCobrada`.
 */
/** `falla`: el pedido está en el estado «Falla» (Bruno, 25-nov): viaja con el carrito para que, al recargar, ⛔ vuelva como una venta. */
/** `publicidad`: el estado «Publicidad» (Bruno, 25-nov), con la persona y lo que tiene a favor tal como lo escribió la cajera. */
type Borrador = { id: string; renglones: Renglon[]; email: string; /** La nota de la venta (Bruno 7-dic): queda en la ficha del ERP. */ nota?: string; descuentoVenta?: Rebaja | null; enviado?: boolean; falla?: boolean; publicidad?: PublicidadUI | null; /** Los regalos que la clienta dijo que ⛔ quiere (Bruno 8-dic, la tote): el aviso ⛔ se vuelve a abrir en esta venta. */ regaloNo?: string[]; /** 🎁 Las gift cards con que paga, en el orden en que se escanearon. */ gift?: GiftUsada[] }
/** 🎁 Una gift card o 💳 un saldo a favor por DNI (`doc`) con que se paga («Gift card o DNI» del cobro). */
/** 🩱 La primera parte de una bikini, que espera la otra. */
type ParteEscaneada = { variante: Variante; stock: Stock; opciones: ConjuntoCaja[] }
type GiftUsada = UsoDeSaldo

/** V4: el borrador es de la marca de la pestaña (`storeCaja`). */
const claveCarrito = () => `caja:borrador:${storeCaja()}`

const nuevoId = () => crypto.randomUUID()

/**
 * 🔴 Los ids que esta computadora YA cobró (11-dic: «Con este número ya se cobró la venta provisoria 8D68F07E», tres
 * horas y 30 ventas después de cobrarla). Un borrador viejo —otra pestaña del POS que lo vuelve a guardar, o la
 * recarga que lo lee— traía el id de una venta cobrada. Un id que llegó a cobrarse ⛔ se reusa nunca: el 409 `yaCobrada`
 * queda para lo que es (la respuesta se perdió y el pedido cambió).
 */
const claveCobradas = () => `caja:cobradas:${storeCaja()}`
function cobradasAca(): string[] {
  try {
    const l = JSON.parse(localStorage.getItem(claveCobradas()) || '[]')
    return Array.isArray(l) ? l.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}
function anotarCobrada(id: string) {
  try {
    localStorage.setItem(claveCobradas(), JSON.stringify([id, ...cobradasAca().filter((x) => x !== id)].slice(0, 200)))
  } catch {
    /* sin localStorage: queda el 409 del servidor */
  }
}
const yaSeCobroAca = (id: string) => cobradasAca().includes(id)
/** Un número al texto que lee `aNumero`: el punto es de miles, la coma es decimal. */
const aTexto = (n: number) => String(n).replace('.', ',')
/** Los billetes redondos con que suele pagar, arriba de lo que va en efectivo (hasta tres). */
const billetesRapidos = (efectivo: number) => [...new Set([10000, 20000, 50000].map((b) => Math.ceil(efectivo / b) * b))].filter((v) => v > efectivo).slice(0, 3)
/** El instante de impresión: el ticket lo sella con la hora de Argentina. */
const ahora = () => Date.now()

function leerBorrador(): Borrador {
  try {
    const d = JSON.parse(localStorage.getItem(claveCarrito()) || 'null') as Borrador | null
    if (d && typeof d.id === 'string' && Array.isArray(d.renglones)) return { id: yaSeCobroAca(d.id) ? nuevoId() : d.id, renglones: d.renglones, email: d.email || '', descuentoVenta: d.descuentoVenta ?? null, enviado: d.enviado === true && !yaSeCobroAca(d.id), falla: d.falla === true, publicidad: d.publicidad && typeof d.publicidad === 'object' ? { persona: String(d.publicidad.persona ?? ''), aFavor: String(d.publicidad.aFavor ?? ''), canje: d.publicidad.canje && typeof d.publicidad.canje === 'object' && Number.isInteger(d.publicidad.canje.id) ? d.publicidad.canje : null } : null, gift: Array.isArray(d.gift) ? d.gift : [] }
  } catch {
    /* sin localStorage: el carrito vive en memoria */
  }
  return { id: nuevoId(), renglones: [], email: '' }
}
function guardarBorrador(b: Borrador) {
  try {
    localStorage.setItem(claveCarrito(), JSON.stringify(b))
  } catch {
    /* modo privado o cuota: sigue en memoria */
  }
}

/** Estable: con un `[]` nuevo en cada render se rearman los precios de las etiquetas. */
const SIN_PRODUCTOS: Producto[] = []

/** La última lista de pedidos web (W1), para mostrarla al cargar mientras llega la nueva. */
const clavePedidos = () => `caja:pedidos-web:${storeCaja()}`
/** «Con sonido / Sin sonido» de esta computadora (Bruno, 4-oct): el pitido y la voz de cada escaneo. */
const CLAVE_SONIDO = 'caja:sonido'

/** Un cartel rojo que se mostró queda guardado solo (Bruno, 16-dic). El que repite lo que contestó el servidor cuenta una vez. */
function useAnotarCartel(texto: string | null | undefined) {
  useEffect(() => {
    if (texto) anotarError({ tipo: 'cartel', pantalla: 'Caja', marca: storeCaja(), texto })
  }, [texto])
}

function POS() {
  useEffect(() => escucharErrores(() => (window.location.pathname.startsWith('/pos') ? { pantalla: 'Caja', marca: storeCaja() } : null)), [])
  const { perfil } = useSesion()
  // 🔑 Vista de celular (`lib/caja/movil.ts`): el MISMO cobro, otra presentación. ⛔ Imprime ticket: va por mail.
  const movil = useEsMovil()
  const [grilla, setGrilla] = useState<HTMLDivElement | null>(null)
  const [menuMovil, setMenuMovil] = useState(false)
  const imprimir: typeof imprimirTicket = (t, ms, que, reparto) => (movil ? Promise.resolve() : imprimirTicket(t, ms, que, reparto))
  const promos = useAgenda((st) => st.promos)
  const { datos, actualizar: actualizarDatos, origen: origenDatos } = useDatosMonitor()
  // 🔑 «Actualizar productos» (Bruno, 14-nov): un producto dado de alta en GN hoy ⛔ tenía precio hasta que
  // vencía el caché de 6 h (F5 lee el caché). Se baja en segundo plano: se sigue cobrando con lo de ahora.
  const [errorActualizar, setErrorActualizar] = useState<string | null>(null)
  const actualizandoProductos = origenDatos?.tipo === 'cache' && origenDatos.refrescando
  const actualizarProductos = useCallback(() => {
    setErrorActualizar(null)
    actualizarDatos().catch((e) => setErrorActualizar(e instanceof Error ? e.message : String(e)))
  }, [actualizarDatos])
  const tnIdx = useTnPromo(storeCaja())
  // 🔑 Stunned tiene SU Tienda Nube (16-oct): su precio sale de ahí, ⛔ de la de Zattia. En BDI es el mismo índice.
  const tnIdxStunned = useTnPromo(storeCaja() === 'zattia' ? 'stunned' : storeCaja())

  const [config, setConfig] = useState<Config | null>(null)
  const [errCarga, setErrCarga] = useState<string | null>(null)

  // Con sonido por defecto; cada computadora recuerda lo suyo. Sin sonido ⛔ pita ni habla: la pantalla
  // sigue diciendo todo (los avisos de la Caja ⛔ dependen del oído, la cajera la tiene delante).
  const [conSonido, setConSonido] = useState(true)
  useEffect(() => {
    void Promise.resolve().then(() => {
      try {
        if (localStorage.getItem(CLAVE_SONIDO) === 'no') setConSonido(false)
      } catch {
        /* sin localStorage: con sonido */
      }
    })
  }, [])
  const cambiarSonido = (si: boolean) => {
    setConSonido(si)
    try {
      localStorage.setItem(CLAVE_SONIDO, si ? 'si' : 'no')
    } catch {
      /* sin localStorage: dura hasta recargar */
    }
  }
  const avisar = (aviso: Aviso, voz?: string) => {
    if (conSonido) avisarSiempre(aviso, voz)
  }

  const [bor, setBor] = useState<Borrador>(() => ({ id: '', renglones: [], email: '' }))
  // 🔴 La PRENDA REPETIDA (Bruno, 14-oct): cuántas hay de cada prenda, AL INSTANTE. El lector que dispara dos
  // veces resuelve las dos búsquedas antes de que React pinte: contando sobre `bor` las dos veían «0 en el
  // pedido» y entraban las dos, calladas. `agregar` suma acá en el momento; cada pintada lo rearma de `bor`.
  const cantidades = useRef(new Map<string, number>())
  useEffect(() => {
    cantidades.current = new Map(bor.renglones.map((r) => [claveDe(r.variante), r.cantidad]))
  }, [bor.renglones])
  // 🩱 La parte de una bikini escaneada: se pide la otra (Bruno 22-nov: ⛔ se venden sueltas).
  const [otraParte, setOtraParte] = useState<ParteEscaneada | null>(null)
  // 🔴 AL INSTANTE (19-dic): las dos partes escaneadas seguidas se buscan a la vez, y la segunda llegaba con la pantalla sin pintar ⇒
  // reemplazaba a la primera, callada. Ésta es la que manda; el estado sólo dibuja la ventana.
  const parteEsperando = useRef<ParteEscaneada | null>(null)
  const [pidiendoParte, setPidiendoParte] = useState(false)
  const [pregunta, setPregunta] = useState<{ variante: Variante; stock: Stock; enPedido: number; quedaria: number; superaStock: boolean } | null>(null)
  // Se lee del aparato al montar, adentro de un async: `localStorage` ⛔ existe en el render del servidor.
  useEffect(() => {
    let vivo = true
    void (async () => {
      const b = leerBorrador()
      if (vivo) setBor(b)
    })()
    return () => {
      vivo = false
    }
  }, [])
  useEffect(() => {
    if (bor.id) guardarBorrador(bor)
  }, [bor])

  const [pagos, setPagos] = useState<PagoUI[]>([{ medio: null, base: '' }])
  // Las dos preguntas del crédito (null = ⛔ contestada todavía).
  const [seisCuotas, setSeisCuotas] = useState<boolean | null>(null)
  const [varios, setVarios] = useState(false)
  const [pagaCon, setPagaCon] = useState('')
  // 🎁 Regalo (Bruno, 13-oct): sale el ticket + el de cambio. La transferencia imprime al llegar ⇒ se
  // recuerda qué ventas en espera eran regalo.
  const [regalo, setRegalo] = useState(false)
  const regalos = useRef(new Map<string, number[]>())
  // En qué ticket de cambio va cada unidad (Bruno, 19-dic). `firma` = el pedido para el que se eligió: si cambia, vuelve a «todo en uno».
  const [repartoElegido, setRepartoElegido] = useState<{ firma: string; valor: number[] } | null>(null)
  const [eligiendoTicket, setEligiendoTicket] = useState<{ ticket: DatosTicket; soloRegalo: boolean } | null>(null)
  const [codigo, setCodigo] = useState('')
  // Cuántas búsquedas hay en vuelo. 🔴 El campo ⛔ se deshabilita mientras busca: el lector tipea el
  // código siguiente enseguida, y con el campo bloqueado ese escaneo se PERDÍA (visto en prod, 4-oct).
  const [buscando, setBuscando] = useState(0)
  const [aviso, setAviso] = useState<{ tono: 'danger' | 'warning' | 'success'; texto: string } | null>(null)
  // Paso «Validar transferencia» (Bruno, 12-oct; 13-oct: ⛔ «Confirmar», que se lee como el final): la venta guardada que espera el pago, en su modal.
  const [validando, setValidando] = useState<Venta | null>(null)
  const [candidatos, setCandidatos] = useState<{ lista: Candidato[]; mas: number } | null>(null)
  // La lista que aparece MIENTRAS se escribe (Bruno, 4-oct). `vuelta` numera cada búsqueda: sólo se
  // pinta la última (una respuesta lenta ⛔ pisa a la que ya llegó), y el Enter la anula.
  const [sugeridas, setSugeridas] = useState<(ListaNombre & { q: string }) | null>(null)
  const [verSinStock, setVerSinStock] = useState(false)
  // El producto cuyo modal «Elegir variante» está abierto.
  const [eligiendo, setEligiendo] = useState<ProductoLista | null>(null)
  const vuelta = useRef(0)
  const [enviando, setEnviando] = useState(false)
  const [ultima, setUltima] = useState<{ venta: Venta; ticket: DatosTicket; /** Zattia y Stunned juntas: la segunda venta. */ otra?: { venta: Venta; ticket: DatosTicket; regalo?: boolean }; regalo?: boolean; /** Es un CAMBIO (Bruno, 28-oct): la misma tarjeta que la venta. */ cambio?: { aFavor: number; desestimado?: number } } | null>(null)
  const [pendientes, setPendientes] = useState<Venta[]>([])
  const scanRef = useRef<HTMLInputElement>(null)

  // Con la ventana de la bikini abierta, el lector escribe en SU campo.
  const enfocar = () => setTimeout(() => (document.querySelector<HTMLElement>('[data-parte]') ?? scanRef.current)?.focus(), 0)

  // 🔑 Desde 2 caracteres con alguna LETRA (Bruno, 5-oct: «que no sea necesario apretar Enter»): el
  // lector tipea números y ⛔ tiene que abrir la lista.
  useEffect(() => {
    const n = ++vuelta.current
    const q = codigo.trim()
    if (q.length < 2 || !palabrasDeBusqueda(q).length) return
    const t = setTimeout(() => {
      buscarNombre(q)
        .then((r) => {
          if (vuelta.current !== n) return
          setSugeridas({ ...r, q })
          setVerSinStock(false)
        })
        .catch(() => {
          /* la lista es una ayuda: el Enter sigue buscando y avisa si falla */
        })
    }, 250)
    return () => clearTimeout(t)
  }, [codigo])

  useEffect(() => {
    leerConfig()
      .then(setConfig)
      .catch((e) => setErrCarga(e.message))
  }, [])

  /**
   * 🔑 A6 (Bruno, 12-oct): la configuración y la promo de crédito de HOY se vuelven a leer al abrir el
   * cobro y cuando el servidor rebota una venta. Antes se leían una vez al abrir la pantalla: una Caja
   * abierta desde ayer ofrecía la promo de ayer y la cajera chocaba con el rebote. Va por detrás (⛔ frena
   * «Cobrar») y, si falla, queda lo que había. Devuelve si algo cambió.
   */
  const refrescarReglas = useCallback(async () => {
    const antes = JSON.stringify([config?.reglas ?? null, useAgenda.getState().promos])
    const [nueva] = await Promise.all([leerConfig().catch(() => null), useAgenda.getState().cargar()])
    if (nueva) setConfig(nueva)
    return JSON.stringify([nueva?.reglas ?? config?.reglas ?? null, useAgenda.getState().promos]) !== antes
  }, [config])

  const refrescarPendientes = useCallback(() => {
    leerPendientes()
      .then((r) => setPendientes(r.ventas))
      .catch(() => {})
  }, [])
  useEffect(() => {
    refrescarPendientes()
    const t = setInterval(refrescarPendientes, 60_000)
    return () => clearInterval(t)
  }, [refrescarPendientes])

  // v2, W3: el turno propio. `undefined` = todavía ⛔ se leyó; `null` = ⛔ hay turno abierto (⛔ se cobra).
  const [turno, setTurno] = useState<Turno | null | undefined>(undefined)
  const [, setUltimosTurnos] = useState<Turno[]>([])
  const [errTurno, setErrTurno] = useState<string | null>(null)
  const refrescarTurno = useCallback(() => {
    leerTurno()
      .then((r) => {
        setTurno(r.turno)
        setUltimosTurnos(r.ultimos)
        setErrTurno(null)
      })
      .catch((e) => setErrTurno((e as Error).message))
  }, [])
  useEffect(() => {
    // Primero la fila sola (rápida) para dibujar el POS; la entera trae el resumen, que lee GN y tarda
    // de 1 a 10 s (medido el 13-oct). La liviana ⛔ pisa a la entera si llega después.
    leerTurno(true)
      .then((r) => setTurno((ya) => (ya === undefined ? r.turno : ya)))
      .catch(() => {})
    refrescarTurno()
  }, [refrescarTurno])

  // v2, W1: los pedidos web por empaquetar, cada 2 min. Si TN ⛔ contesta queda el error a la vista
  // (⛔ «0 pedidos»: un cero que ⛔ se midió afirma que ⛔ hay).
  const [pedidosWeb, setPedidosWeb] = useState<PedidosWeb | null>(null)
  const [errPedidos, setErrPedidos] = useState<string | null>(null)
  useEffect(() => {
    // La última lista queda en el aparato: TN tarda ~8 s en frío y, sin esto, el aviso del renglón
    // llegaba después del escaneo. Se usa al cargar mientras llega la nueva, y sólo si tiene menos de
    // 30 min (el cartel dice de qué hora es). Adentro de un async: `localStorage` ⛔ existe en el servidor.
    void Promise.resolve().then(() => {
      try {
        const d = JSON.parse(localStorage.getItem(clavePedidos()) || 'null') as PedidosWeb | null
        if (d && Date.now() - Date.parse(d.leidoEn) < 30 * 60_000) setPedidosWeb((ya) => ya ?? { ...d, guardada: true })
      } catch {
        /* sin localStorage: se espera la lectura */
      }
    })
    const leer = () =>
      leerPedidosWeb()
        .then((d) => {
          setPedidosWeb(d)
          setErrPedidos(null)
          try {
            localStorage.setItem(clavePedidos(), JSON.stringify(d))
          } catch {
            /* sin localStorage: la próxima carga espera la lectura */
          }
        })
        .catch((e) => setErrPedidos((e as Error).message))
    leer()
    const t = setInterval(leer, 120_000)
    return () => clearInterval(t)
  }, [])
  /** El aviso del renglón: null sin pedidos leídos (el cartel de arriba ya dice que ⛔ se leyeron). */
  const avisoWeb = useCallback(
    (v: Variante, stock: Stock, enCarrito: number) => {
      if (!pedidosWeb) return null
      const sku = v.sku ?? ''
      const porSku = faltaPreparar({ sku, vid: `${v.product_id}_${v.size_id}`, porSku: pedidosWeb.porSku, fuera: pedidosWeb.fuera })
      const libre = stockSinReservasWeb({ store: storeCaja(), enEvento: puestoCaja() === 'evento', stock, sku, porSku })
      return avisoDeRenglon({ sku, ...libre, enCarrito, porSku })
    },
    [pedidosWeb],
  )

  const reglas = config?.reglas ?? null
  // Lo que lee la gente de una cuenta: la forma de pago, ⛔ el nombre de la cuenta de GN.
  const nombreCuenta = useCallback((id: number) => nombreParaTicket(id, reglas), [reglas])
  // 🔑 La promo bancaria de crédito de HOY sale de la Agenda (la misma de la banda de promos). Con promo, el
  // descuento va sólo en la tarjeta Visa / Mastercard; Cabal, Amex y Naranja X son la otra (Darío, 29-dic; `lib/caja/formas.ts`).
  const promoCredito = useMemo(
    // La MISMA pregunta que hace el servidor antes de aceptar la cuenta del −10 % (A6).
    () => promosDeCreditoEnMostrador(promos, hoyIso(), storeCaja()),
    [promos],
  )
  const esEfectivo = useCallback((id: number) => !!reglas?.cuentas[id]?.efectivo, [reglas])

  /** El precio, la foto y las categorías de TN de un producto: la regla de su línea (`lib/caja/precio.ts`). */
  // 🔴 `skuVariante` (12-dic): una prenda de Stunned nacida en el ERP llega al espejo SIN el SKU del producto ⇒ sin él se
  // cobraba como Zattia y `matchTn` la cruzaba por NOMBRE con la de Zattia (REMERA STAR: $23.990 de RRE-0044 en vez de
  // $37.990 de STU-REM-0033). El de la variante decide la línea, como en el ticket (`esStunnedVariante`).
  const precioDeProducto = useCallback(
    (productId: number, skuVariante?: string | null) => {
      const p = datos?.allProductos.find((x) => String(x.id) === String(productId))
      if (!p) return precioSinEspejo(productId, config?.stunned_local)
      if (!tnIdx) return null
      return precioDeCaja(p, { store: storeCaja(), skuVariante: skuVariante ?? null, idx: tnIdx, idxStunned: tnIdxStunned, reglas, localStunned: config?.stunned_local ?? null })
    },
    [datos, tnIdx, tnIdxStunned, reglas, config?.stunned_local],
  )

  /** El precio de la etiqueta y la foto de un producto. */
  const precioYFoto = useCallback(
    (productId: number, skuVariante?: string | null): { precio: number | null; fueraDeTn: boolean; foto: string | null } => {
      const r = precioDeProducto(productId, skuVariante)
      return r ? { precio: r.precio, fueraDeTn: r.fueraDeTn, foto: r.foto } : { precio: null, fueraDeTn: false, foto: null }
    },
    [precioDeProducto],
  )

  /** ¿La prenda es de Stunned? La MISMA pregunta que el precio (`esDeStunned`: el SKU del producto o el de la variante). */
  const esStunnedVariante = useCallback(
    (v: Variante): boolean => esDeStunned(storeCaja(), { sku: datos?.allProductos.find((x) => String(x.id) === String(v.product_id))?.sku ?? null }, v.sku),
    [datos],
  )

  // ── El modo «Cambios» (Bruno, 27-oct): el cambio de las líneas que ya cortaron, en el POS. El estado y las cuentas viven en `useCambio`
  // (el mismo que usa erp › Caja › Cambio); acá sólo se decide en qué paso está y qué se muestra. ──
  const cambio = useCambio({
    store: storeCaja() as MarcaErp, config, precioDe: (v) => precioDeProducto(v.product_id, v.sku)?.precio ?? null, esStunned: esStunnedVariante, enOferta: (v) => !!precioDeProducto(v.product_id, v.sku)?.oferta,
    // «Última» también en lo que se lleva del cambio (Bruno 30-nov: «no aparece lo de ultima unidad como en la venta normal»).
    stockDe: async (v) => { const r = await elegirVariante(v); return 'candidatos' in r ? null : r.stock },
    alQuedarUltima: () => avisar('ojo', 'Última'),
    // El cobro del cambio, como el de una venta (Bruno 7-dic): las promos por categoría y la promo bancaria de hoy.
    categoriasDe: (id) => precioDeProducto(id)?.categorias ?? [],
    promoCreditoHoy: promoCredito.length > 0,
  })
  // El cambio como está pintado AHORA: dos escaneos seguidos llegan con la función de la pantalla de antes (`llego`).
  const cambioVivo = useRef(cambio)
  useLayoutEffect(() => { cambioVivo.current = cambio })
  const [enCambio, setEnCambio] = useState(false)
  const [pasoCambio, setPasoCambio] = useState<1 | 2>(1)
  const [verVentaOriginal, setVerVentaOriginal] = useState(false)
  const [pidePin, setPidePin] = useState(false)
  /** El CB de una venta de más de 30 días que sigue como cambio común: ya es un cambio común, va con el PIN de la encargada. */
  const [pidePinCB, setPidePinCB] = useState(false)
  const seguirComoComun = () => {
    setPidePinCB(false)
    try { cambio.seguirComun(); setAviso(null) } catch (e) { setAviso({ tono: 'danger', texto: (e as Error).message }) }
    enfocar()
  }
  const [sinStock, setSinStock] = useState<{ faltan: PrendaSinStock[]; error: string | null } | null>(null)
  const [cobrandoCambio, setCobrandoCambio] = useState(false)
  const salirDelCambio = () => {
    cambio.empezarDeNuevo()
    cambio.setError(null)
    setEnCambio(false)
    setPasoCambio(1)
    setVerVentaOriginal(false)
    setPidePin(false)
    setPidePinCB(false)
    setCobrandoCambio(false)
  }
  // El cambio quedó registrado: se sale del modo, sale su comprobante y queda la MISMA tarjeta que la venta (Bruno, 28-oct):
  // «Reimprimir ticket» es el comprobante y «Ticket de cambio» el de regalo de lo que se lleva, ⛔ el de la venta anterior.
  const cambioHecho = cambio.hecho
  useEffect(() => {
    if (!cambioHecho) return
    const c: ComprobanteCambio = cambioHecho.comprobante
    const ticket = ticketDeCambio(c, { nombreCuenta, politica: config?.politica_cambio ?? null, logo: config?.ticket_logo ?? null, logoStunned: config?.ticket_logo_stunned ?? null })
    const venta = {
      id: ticket.id, estado: 'en_erp', destino: 'erp', erp_numero: c.numero, gn_number: null, pagos: c.pagos, subtotal: c.subtotal, total: c.total,
      paga_con: null, email: null, usuario: null, intentos: 0, ultimo_error: null, reintentable: null, creada_en: new Date().toISOString(),
    } as unknown as Venta
    imprimir(ticket, ahora()).catch((e) => setAviso({ tono: 'danger', texto: `No se pudo imprimir el comprobante del cambio: ${(e as Error).message}` }))
    void Promise.resolve().then(() => {
      setEnCambio(false)
      setPasoCambio(1)
      setCobrandoCambio(false)
      setUltima({ venta, ticket, cambio: { aFavor: c.aFavor, desestimado: cambioHecho.desestimado } })
      if (cambioHecho.alDeposito?.length) setAviso({ tono: 'warning', texto: `Exclusivo online, no exhibir: ${cambioHecho.alDeposito.join(', ')}. Va a Devolución.` })
      cambio.setHecho(null)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- una vez por cambio registrado
  }, [cambioHecho])
  // Es un CAMBIO, ⛔ una devolución (Bruno, 27-oct): para seguir al cobro hay que llevarse algo; lo que sobra queda a favor.
  // 🔑 SÓLO MIRAR (Bruno 22-nov: «quiero entrar al POS, ver cómo se ven los productos, las ventas, las vistas»): sin caja abierta,
  // o con la caja de OTRA cuenta, el POS se ve entero pero ⛔ cobra, ⛔ registra un cambio y ⛔ toca la caja. Antes la pantalla ni se
  // dibujaba. El cobro lo sigue frenando el SERVIDOR (`confirmar`: 409 sinTurno / 403 otraCuenta); el cambio ⛔ pide caja allá
  // (erp › Caja › Cambio cobra sin ella) ⇒ acá se traba el botón. `undefined` = todavía ⛔ se leyó (⛔ se dibuja).
  const soloMirar = turno !== undefined && !puedeUsarPOS(turno, perfil)
  // ── El estado «Falla» (Bruno, 25-nov): la MISMA venta, en otro estado (`lib/caja/falla-pos.ts`). Se escanea normal, el total da
  // $0 y «Registrar falla» reemplaza a «Continuar al cobro»: ⛔ cobro, ⛔ comprobante, ⛔ mail, ⛔ descuento. Se ve con el permiso que
  // pide cargar una falla (`api/_fallas.js`: alguna de Post-venta). ──
  const enFalla = bor.falla === true
  const puedeFalla = puedeVerAlguna(perfil, storeCaja(), SECCIONES_POSTVENTA)
  const [registrandoFalla, setRegistrandoFalla] = useState(false)
  const [errorFalla, setErrorFalla] = useState<string | null>(null)
  useAnotarCartel(aviso?.tono === 'danger' ? aviso.texto : null)
  useAnotarCartel(errorFalla)
  useAnotarCartel(cambio.error)
  const cambioListoParaCobrar = !soloMirar && enCambio && pasoCambio === 2 && !cambio.faltaEscanear.length && !cambio.faltaLlevar.length && cambio.unidadesNuevas > 0 && !cambio.sinPrecio && cambio.devueltas.length > 0 && !cambio.problemaBikini
  /** «Siguiente →»: sin venta pide el PIN de la encargada; con venta pasa directo a lo que se lleva. */
  const siguienteDelCambio = () => {
    if (!cambio.devueltas.length) return
    if (cambio.sinPrecioDevuelta) return cambio.setError('Escribí lo que pagó la clienta por cada producto que devuelve.')
    cambio.setError(null)
    if (cambio.tipo === 'suelto') setPidePin(true)
    else setPasoCambio(2)
  }

  /** Las categorías de Tienda Nube del producto (las promos por categoría, W5). La de GN está vacía en el 85 %. */
  const categoriasDe = useCallback((productId: number, skuVariante?: string | null): string[] => precioDeProducto(productId, skuVariante)?.categorias ?? [], [precioDeProducto])

  // 🔑 La foto del COLOR (Bruno, 5-oct): Tienda Nube trae la foto de cada variante con su SKU, que es el
  // mismo de GN. Sin foto propia, la del producto.
  const [fotoSku, setFotoSku] = useState<Record<string, string>>({})
  // Y el NOMBRE del color de cada variante (la misma lectura): «Color · Talle» en «Elegir variante».
  const [colorSku, setColorSku] = useState<Record<string, string>>({})
  useEffect(() => {
    let vivo = true
    traerAudit<ProductoFchk>(storeCaja(), { variantes: true })
      .then((ps) => {
        const m: Record<string, string> = {}
        const cs: Record<string, string> = {}
        for (const p of ps)
          for (const v of p.variantes ?? []) {
            if (v.sku && v.image_url) m[v.sku.toLowerCase().trim()] = v.image_url
            if (v.sku && v.color) cs[v.sku.toLowerCase().trim()] = v.color
          }
        if (vivo) {
          setFotoSku(m)
          setColorSku(cs)
        }
      })
      .catch(() => {
        /* sin el detalle de TN, la foto del producto */
      })
    return () => {
      vivo = false
    }
  }, [])
  const fotoDe = useCallback(
    (v: Variante) => (v.sku && fotoSku[v.sku.toLowerCase().trim()]) || precioYFoto(v.product_id, v.sku).foto,
    [fotoSku, precioYFoto],
  )
  // «Exhibido» (Bruno, 26-dic): sólo el local de Zattia. Se vuelve a leer con cada venta y cuando una deja de esperar la transferencia.
  const exhibicion = useExhibicion(storeCaja() === 'zattia' && puestoCaja() === 'local', `${ultima?.venta.id ?? ''}:${ultima?.venta.estado ?? ''}:${pendientes.length}`)
  const llevaExhibido = (r: Renglon) => exhibicion.habilitado && !enCambio && !enFalla && bor.publicidad == null && !r.conjunto && !r.gift && !esStunnedVariante(r.variante)
  const colorDe = useCallback((v: Variante) => (v.sku && colorSku[v.sku.toLowerCase().trim()]) || null, [colorSku])
  // Robustez (auditoría, 11-oct): una prenda escaneada ANTES de que cargaran los precios quedaba sin
  // precio para siempre. Cuando llegan, se completa la que nunca tuvo uno (⛔ la que la cajera borró).
  useEffect(() => {
    const t = setTimeout(() => {
      setBor((b) => {
        let cambio = false
        const rs = b.renglones.map((r) => {
          if (r.precio != null || r.precioLista != null) return r
          const pf = precioYFoto(r.variante.product_id, r.variante.sku)
          if (pf.precio == null) return r
          cambio = true
          return { ...r, precio: pf.precio, precioLista: pf.precio, fueraDeTn: pf.fueraDeTn, foto: r.foto ?? pf.foto }
        })
        return cambio ? { ...b, renglones: rs } : b
      })
    }, 0)
    return () => clearTimeout(t)
  }, [precioYFoto])

  // 🔑 El punto de Gestión Nube de la cabecera: la ÚLTIMA respuesta que la pantalla ya tuvo de GN (⛔ se
  // le pregunta nada nuevo). El stock de una prenda leído en vivo o del espejo (`stock.fuente`), y la
  // venta que llegó o quedó pendiente. Antes de la primera señal, las cobradas sin llegar.
  const [gnSenal, setGnSenal] = useState<{ ok: boolean; que: string } | null>(null)
  // 🔑 Auditoría E (11-oct): el POS manda SOLO las cobradas que ⛔ llegaron a GN, al abrir y cada 3 min.
  // El respaldo de GitHub corre ~3 veces por día: con GN caído una venta quedaba horas afuera. El
  // servidor elige cuáles (las rechazadas y las recién tocadas ⛔) y ⛔ duplica (el id es el de GN).
  useEffect(() => {
    let vivo = true
    const vuelta = () =>
      reintentarPendientes()
        .then((r) => {
          if (!vivo || !r.intentadas) return
          if (r.llegaron) setGnSenal({ ok: true, que: `${r.llegaron === 1 ? 'llegó 1 venta pendiente' : `llegaron ${r.llegaron} ventas pendientes`}` })
          refrescarPendientes()
        })
        .catch(() => {
          /* sin turno, sin red o GN caído: la próxima vuelta reintenta y el cartel rojo sigue */
        })
    const t0 = setTimeout(vuelta, 5_000)
    const t = setInterval(vuelta, 3 * 60_000)
    return () => {
      vivo = false
      clearTimeout(t0)
      clearInterval(t)
    }
  }, [refrescarPendientes])

  function agregar(variante: Variante, stock: Stock) {
    // 🔑 Un ticket es de UNA marca (Bruno, 26-oct): con alguna línea de esta Caja en el ERP (`erp_lineas`, por su corte), la
    // prenda de la otra se cobra aparte. El servidor frena igual (`destinoPorCorte`).
    // 🔑 Bruno, 25-dic (`d59f1f3e`): con `dos_marcas` se cobran juntas (dos ventas por detrás), salvo lo que ⛔ se puede repartir.
    const otraMarca = bor.renglones.some((r) => esStunnedVariante(r.variante) !== esStunnedVariante(variante))
    const separadas = otraMarca && config?.dos_marcas ? porQueSeparadas({ falla: bor.falla, publicidad: bor.publicidad, giftCard: bor.gift?.some((g) => !g.doc) || bor.renglones.some((r) => r.gift), saldo: bor.gift?.some((g) => g.doc), descuento: bor.descuentoVenta }) : null
    if (separadas) {
      setAviso({ tono: 'warning', texto: separadas })
      return
    }
    if (!config?.dos_marcas && (config?.erp_lineas?.length || config?.stunned_erp) && otraMarca) {
      setAviso({ tono: 'warning', texto: `Un ticket es de una sola marca: este producto es de ${esStunnedVariante(variante) ? 'Stunned' : 'Zattia'} y la venta de ahora es de ${esStunnedVariante(variante) ? 'Zattia' : 'Stunned'}. Cobrá una y después la otra.` })
      return
    }
    const k = claveDe(variante)
    const enCarrito = (cantidades.current.get(k) ?? 0) + 1
    cantidades.current.set(k, enCarrito)
    // El de Stunned sale del ERP (`fuente: 'erp'`): ⛔ dice nada de GN.
    if (stock.fuente !== 'erp') setGnSenal(stock.fuente === 'vivo' ? { ok: true, que: 'el stock del último producto se leyó en vivo' } : { ok: false, que: `el stock del último producto es el de anoche${stock.motivo ? ` (${stock.motivo})` : ''}` })
    setBor((b) => {
      const i = b.renglones.findIndex((r) => !r.conjunto && claveDe(r.variante) === claveDe(variante))
      if (i >= 0) {
        const rs = b.renglones.slice()
        rs[i] = { ...rs[i], stock, cantidad: rs[i].cantidad + 1 }
        return { ...b, renglones: rs }
      }
      const pf0 = precioYFoto(variante.product_id, variante.sku)
      // 🔴 #cd9acd08 (Darío, 17-dic): el producto importado hoy ⛔ está en la lista de esta compu ⇒ sin precio. Va el del ERP que trajo el escaneo.
      const pf = pf0.precio == null && stock.precio && stock.precio > 0 ? { ...pf0, precio: stock.precio, fueraDeTn: false } : pf0
      return { ...b, renglones: [...b.renglones, { variante, stock, cantidad: 1, rebaja: null, ...pf, precioLista: pf.precio, foto: fotoDe(variante) }] }
    })
    const web = avisoWeb(variante, stock, enCarrito)
    // La Caja ⛔ frena (gana el local, Bruno 4-oct): avisa, y el pedido se resuelve después.
    if (web) {
      avisar('ojo', web.tipo === 'sin_stock' ? 'Comprada online' : 'Traer del depósito')
      setAviso({ tono: web.tipo === 'sin_stock' ? 'danger' : 'warning', texto: web.texto })
    } else if (stock.local - enCarrito <= 0) avisar('ojo', 'Última')
    else avisar('ok')
  }

  /**
   * Una prenda escaneada (o elegida de la lista). Si ya está en el pedido ⛔ se suma: se PREGUNTA (Bruno,
   * 14-oct, `lib/caja/repetida.core.js`). El «+» del renglón ⛔ pasa por acá: ése es a propósito.
   */
  function llego(variante: Variante, stock: Stock, conLector = false) {
    // En el modo «Cambios» la prenda va a la devolución (paso 1) o a lo que se lleva (paso 2), ⛔ al pedido de venta.
    if (enCambio) {
      try {
        // Se pinta en el momento: la otra parte de la bikini puede venir atrás y tiene que encontrar la ventana.
        const r = flushSync(() => {
          const c = cambioVivo.current
          const parte = c.llegoOtraParte(variante, stock)
          if (parte) return parte
          if (pasoCambio === 2) return c.sumarNueva(variante, stock, conLector)
          c.devolverPrenda(variante, conLector, stock)
          return 'ok'
        })
        cambio.setError(null)
        setAviso(null)
        // Lo que se lleva avisa «Última» como la venta (Bruno 30-nov); la bikini avisa al elegir la otra parte (`alQuedarUltima`).
        if (r === 'ultima') avisar('ojo', 'Última')
        else if (r === 'pregunta') avisar('mira')
        else avisar('ok')
      } catch (e) {
        avisar('no')
        setAviso({ tono: 'danger', texto: (e as Error).message })
      }
      return
    }
    // 🩱 Una parte de bikini ⛔ va sola al pedido: se elige la otra parte (el talle) y entran las dos atadas.
    // En «Falla» sí va sola (Bruno 8-dic: «la realidad es que puede anotarse una falla de una sola parte»): la falla es por prenda.
    // Con una esperando, ésta es la otra: entra con su talle real (Bruno 19-dic), ⛔ se elige en una lista.
    const primera = enFalla ? null : parteEsperando.current
    if (primera) {
      try {
        void elegirBikini(bikiniDePartes(primera.opciones, primera.variante, variante), { variante, stock })
      } catch (e) {
        avisar('no')
        setAviso({ tono: 'danger', texto: (e as Error).message })
      }
      return
    }
    const opciones = enFalla ? [] : conjuntosConPieza(config?.conjuntos, variante.product_id, variante.size_id)
    if (opciones.length) {
      avisar('mira')
      parteEsperando.current = { variante, stock, opciones }
      setOtraParte(parteEsperando.current)
      return
    }
    const rep = repetida({ enPedido: cantidades.current.get(claveDe(variante)) ?? 0, local: stock.local })
    if (!rep) return agregar(variante, stock)
    avisar('ojo', 'Ya está en el pedido')
    // Con una pregunta abierta, la segunda repetida ⛔ abre otra: es la misma duda.
    setPregunta((p) => p ?? { variante, stock, ...rep })
  }

  /** Lo que contestó la cajera queda en el renglón (`repetida`) y viaja con la venta. */
  function responder(si: boolean) {
    const p = pregunta
    if (!p) return
    setPregunta(null)
    if (si) agregar(p.variante, p.stock)
    const k = claveDe(p.variante)
    setBor((b) => ({ ...b, renglones: b.renglones.map((r) => (claveDe(r.variante) === k ? { ...r, repetida: registrarRespuesta(r.repetida, si ? 'si' : 'no') } : r)) }))
  }

  /**
   * 🩱 La bikini elegida entra al pedido: un renglón por parte, al precio de su parte (el de TN de la bikini repartido por costo, lo
   * arma el servidor), atados por `conjunto`. Lo escaneado ya trae su stock (`segunda`: la otra parte); la elegida a mano se lee.
   */
  async function elegirBikini(c: ConjuntoCaja, segunda?: { variante: Variante; stock: Stock }) {
    const ya = parteEsperando.current
    if (!ya) return
    // Se suelta ACÁ: lo próximo que llegue ya es de otra bikini.
    parteEsperando.current = null
    setPidiendoParte(true)
    try {
      const partes = await Promise.all(
        c.piezas.map(async (pz) => {
          if (pz.product_id === ya.variante.product_id && pz.size_id === ya.variante.size_id) return { pz, variante: ya.variante, stock: ya.stock }
          if (segunda) return { pz, ...segunda }
          const r = await elegirVariante({ product_id: pz.product_id, size_id: pz.size_id, product_name: pz.nombre ?? '', size_name: '', sku: null, barcode: null })
          if ('candidatos' in r) throw new Error(`No se encontró la otra parte de ${c.nombre}.`)
          return { pz, variante: r.variante, stock: r.stock }
        }),
      )
      setOtraParte((p) => (p === ya ? null : p))
      setBor((b) => {
        const rs = b.renglones.slice()
        for (const { pz, variante, stock } of partes) {
          const conjunto = { variant_id: c.variant_id, n: pz.n, nombre: c.nombre }
          const k = claveDeRenglon({ variante, conjunto })
          const i = rs.findIndex((r) => claveDeRenglon(r) === k)
          if (i >= 0) rs[i] = { ...rs[i], stock, cantidad: rs[i].cantidad + pz.cantidad }
          else rs.push({ variante, stock, cantidad: pz.cantidad, rebaja: null, precio: pz.precio, precioLista: pz.precio, fueraDeTn: false, foto: fotoDe(variante), conjunto })
        }
        return { ...b, renglones: rs }
      })
      const ultima = partes.find(({ stock, pz }) => stock.local - pz.cantidad <= 0)
      if (ultima) avisar('ojo', 'Última')
      else avisar('ok')
    } catch (e) {
      // Sigue faltando: la ventana queda abierta y vuelve a esperar la otra parte.
      parteEsperando.current ??= ya
      avisar('no')
      setAviso({ tono: 'danger', texto: (e as Error).message })
    } finally {
      setPidiendoParte(false)
      enfocar()
    }
  }

  // 🎁 La gift card entra por el buscador de siempre: se escanea y se abre su ventana (cargar o usar).
  const [giftLeida, setGiftLeida] = useState<{ codigo: string; gift: GiftLeida; producto: { product_id: number; size_id: number } } | null>(null)
  // El lector escribe los 13 símbolos de corrido; una persona tarda segundos y lo pegado entra de una vez.
  const { anotarTecla, fueElLector } = useLector()
  // 🎁 Las tarjetas de la venta recién cobrada: «Recibile la tarjeta» / «Devolvele la tarjeta», de a una. Con transferencia, cuando llega.
  const [avisoTarjetas, setAvisoTarjetas] = useState<{ fin: string; restante: number }[]>([])
  const tarjetasEnEspera = useRef(new Map<string, { fin: string; restante: number }[]>())
  const [giftTipeada, setGiftTipeada] = useState<{ codigo: string; error: string | null; enviando: boolean } | null>(null)
  async function autorizarGift(encargada: { persona: string; pin: string }) {
    if (!giftTipeada) return
    const { codigo } = giftTipeada
    setGiftTipeada({ codigo, error: null, enviando: true })
    try {
      const r = await leerGiftCard(codigo, encargada)
      setGiftTipeada(null)
      setGiftLeida({ codigo, ...r })
    } catch (e) {
      setGiftTipeada({ codigo, error: (e as Error).message, enviando: false })
    }
  }
  async function escanearGift(codigo: string, escaneado: boolean) {
    if (enCambio || enFalla || enPublicidad) throw new Error('La gift card se carga o se usa en una venta común.')
    if (bor.renglones.some((r) => r.gift === codigo) || (bor.gift ?? []).some((g) => g.codigo === codigo)) throw new Error('Esa gift card ya está en la venta.')
    if (!escaneado) return setGiftTipeada({ codigo, error: null, enviando: false })
    const r = await leerGiftCard(codigo)
    avisar('mira')
    setGiftLeida({ codigo, ...r })
  }
  function cargarGift(monto: number) {
    if (!giftLeida) return
    const { codigo, gift, producto } = giftLeida
    const variante: Variante = { ...producto, product_name: 'Gift card', size_name: gift.fin, sku: 'GIFTCARD', barcode: null }
    const stock = { local: 1, deposito: 0, fuente: 'erp' } as Stock
    setBor((b) => ({ ...b, renglones: [...b.renglones, { variante, stock, cantidad: 1, precio: monto, precioLista: monto, fueraDeTn: false, foto: null, rebaja: null, gift: codigo }] }))
    setGiftLeida(null)
    enfocar()
  }


  async function escanear(texto: string, elegida?: Variante) {
    const c = texto.trim()
    if (!c && !elegida) return
    const escaneado = fueElLector(c)
    prepararSonido()
    vuelta.current++
    setCodigo('')
    setAviso(null)
    setCandidatos(null)
    setBuscando((n) => n + 1)
    try {
      if (!elegida && storeCaja() === 'zattia' && pareceGift(c)) return await escanearGift(normalizarCodigo(c), escaneado)
      const r = await (elegida ? elegirVariante(elegida) : buscarProducto(c))
      if ('candidatos' in r) {
        if (parteEsperando.current || cambioVivo.current.preguntaBikini) throw new Error('Ese código es de varios productos.')
        setCandidatos({ lista: r.candidatos, mas: r.mas ?? 0 })
        avisar('mira')
      } else llego(r.variante, r.stock, escaneado && !elegida)
    } catch (e) {
      avisar('no')
      setAviso({ tono: 'danger', texto: (e as Error).message })
    } finally {
      setBuscando((n) => n - 1)
      enfocar()
    }
  }

  /** El lector dentro de la ventana de la bikini: el MISMO campo y la misma búsqueda del POS, así ⛔ se pierde lo que entra mientras abre. */
  const escaner: Escaner = {
    codigo, escribir: (t) => { anotarTecla(t); setCodigo(t) }, entrar: () => { void escanear(codigo) }, buscando: buscando > 0,
    error: aviso?.tono === 'danger' ? aviso.texto : null, fotoDe,
  }
  async function elegirCandidato(v: Variante) {
    setCandidatos(null)
    setEligiendo(null)
    await escanear('', v)
  }
  /** Una tarjeta de producto: con una sola variante va directo al pedido; si no, el modal. */
  function elegirProducto(p: ProductoLista) {
    if (p.variantes.length === 1) void elegirCandidato(p.variantes[0])
    else setEligiendo(p)
  }

  // 🩱 Las partes de una bikini van juntas: la cantidad se cambia en las dos y se sacan las dos (⛔ queda una sola en el pedido).
  const mismaBikini = (a: Renglon, b: Renglon) => !!a.conjunto && !!b.conjunto && a.conjunto.variant_id === b.conjunto.variant_id
  const cambiarRenglon = (i: number, cambio: Partial<Renglon>) =>
    setBor((b) => {
      const el = b.renglones[i]
      const cantidad = el?.conjunto && cambio.cantidad != null ? cambio.cantidad : null
      if (el?.conjunto && cambio.precio !== undefined) return b // el precio de la bikini es el de TN
      return { ...b, renglones: b.renglones.map((r, j) => (j === i ? { ...r, ...cambio } : cantidad != null && mismaBikini(r, el) ? { ...r, cantidad } : r)) }
    })
  const sacarRenglon = (i: number) =>
    setBor((b) => {
      const el = b.renglones[i]
      return { ...b, renglones: b.renglones.filter((r, j) => j !== i && !(el?.conjunto && mismaBikini(r, el))) }
    })
  // 🩱 Cada bikini en UN renglón en pantalla (Bruno 26-nov); el carrito sigue con un renglón por parte (lo que viaja ⛔ cambia).
  const grupos = gruposDelPedido(bor.renglones)
  const rebajarBikini = (indices: number[], rb: Rebaja | null) =>
    setBor((b) => {
      const reparto = rebajaEnPartes(rb, indices.map((j) => b.renglones[j]))
      return { ...b, renglones: b.renglones.map((r, j) => (indices.includes(j) ? { ...r, rebaja: reparto[indices.indexOf(j)] } : r)) }
    })
  const importeDe = (indices: number[]) => (filas && indices.every((j) => filas[j]) ? Math.round(indices.reduce((t, j) => t + Math.round(filas[j].importe * 100), 0)) / 100 : null)
  const promosDe = (indices: number[]) => {
    const ps = [...new Set(indices.flatMap((j) => (conPromo.items[j] as { promos?: string[] } | undefined)?.promos ?? []))]
    return ps.length ? ps : null
  }

  // ── El cobro: el mismo núcleo que el servidor ──
  const sinPrecio = bor.renglones.some((r) => !(r.precio && r.precio > 0))
  // Lo que viaja al servidor: el descuento A MANO y las categorías de Tienda Nube; la promo la aplica él.
  // y la LÍNEA (Stunned, por el SKU, como el precio): con reglas comerciales, cobra con las de su línea.
  // Con su OFERTA (Stunned en oferta en su tienda, 26-oct): paga el % de la oferta de la línea (`PCT_OFERTA_DE_LINEA`).
  const items = bor.renglones.map((r) => ({ product_id: r.variante.product_id, size_id: r.variante.size_id, cantidad: r.cantidad, precio: r.precio ?? 0, rebaja: r.rebaja ?? null, categorias: categoriasDe(r.variante.product_id, r.variante.sku), ...(r.conjunto ? { conjunto: r.conjunto } : {}), ...(esStunnedVariante(r.variante) ? { linea: 'stunned', ...(precioDeProducto(r.variante.product_id, r.variante.sku)?.oferta ? { oferta: true } : {}) } : {}), ...(r.gift ? { gift: r.gift } : {}) }))
  // 🎁 Lo que va a decir el ticket (cada bikini en una línea), para repartir los regalos ANTES de cobrar: así salen solos, también con transferencia.
  const renglonesRegalo = renglonesParaMostrar(bor.renglones.map((r, i) => ({ ...items[i], nombre: r.variante.product_name, talle: r.variante.size_name })))
    .map((r) => ({ nombre: r.nombre ?? '', talle: r.talle, cantidad: r.cantidad }))
  const firmaRegalo = JSON.stringify(renglonesRegalo)
  const repartoRegalo = repartoElegido?.firma === firmaRegalo ? repartoElegido.valor : unidadesDeRegalo(renglonesRegalo).map(() => 1)
  // 🔑 W5: las promos, con el MISMO núcleo que el servidor (`aplicarPromos`). La de compra la
  // reemplaza el descuento a mano a la venta (Bruno, 5-oct).
  const conPromoDe = (de: typeof items) => {
    try {
      return promosSinGift(de, (prendas) => aplicarPromos({ items: prendas, promos: reglas?.promos, feriaIds: idsDeFeria(reglas), hoy: hoyIso() }))
    } catch {
      return { items: de, venta: null, aplicadas: [], regalos: [] }
    }
  }
  // 🔑 Zattia y Stunned juntas (`dos-marcas.core.js`): cada marca con SUS promos, su % y su redondeo, como cobrada sola.
  const partesMarca = partesPorMarca(bor.renglones.map((r) => (esStunnedVariante(r.variante) ? 'stunned' : 'zattia')))
  const dosMarcas = !!config?.dos_marcas && partesMarca.length > 1
  const promosPorMarca = dosMarcas ? partesMarca.map((p) => conPromoDe(p.indices.map((i) => items[i]))) : []
  const conPromo = (() => {
    if (!dosMarcas) return conPromoDe(items)
    const juntos = items.slice()
    partesMarca.forEach((p, k) => p.indices.forEach((i, j) => { juntos[i] = promosPorMarca[k].items[j] }))
    const ventas = promosPorMarca.map((p) => p.venta).filter((v) => v != null)
    return {
      ...promosPorMarca[0],
      items: juntos,
      venta: ventas.length ? { ...ventas[0], nombre: ventas.map((v) => v.nombre).join(' y '), pesos: ventas.reduce((t, v) => t + v.pesos, 0) } : null,
      regalos: promosPorMarca.flatMap((p) => p.regalos),
    }
  })()
  // 🎁 El regalo por compra mayor a (Bruno 8-dic, la tote): la compra llega, ⛔ hay uno en el pedido y la clienta ⛔ dijo que no.
  // Al tocar «Continuar al cobro» se abre el aviso «¿Cuál le gusta?» (para que ⛔ se olviden de darlo).
  const regaloPendiente: RegaloAviso | null = enFalla ? null : (conPromo.regalos.find((g: { id: string; gana: boolean; enTicket: boolean }) => g.gana && !g.enTicket && !(bor.regaloNo ?? []).includes(g.id)) ?? null)
  const [eligiendoRegalo, setEligiendoRegalo] = useState<RegaloAviso | null>(null)
  const descuentoManual = bor.descuentoVenta ?? null
  const armado = (() => {
    try {
      if (!bor.renglones.length || sinPrecio) return { filas: null, error: null as string | null }
      return { filas: renglones(conPromo.items), error: null }
    } catch (e) {
      return { filas: null, error: (e as Error).message }
    }
  })()
  const filas = armado.filas
  // 🔑 «Publicidad» (Bruno, 25-nov, `lib/caja/publicidad.core.js`): lo a favor es el descuento a la venta en pesos, cortado en el
  // subtotal; reemplaza al descuento a mano y a la promo de compra. Si cubre todo, el total da $0 y ⛔ hay forma de pago.
  const enPublicidad = bor.publicidad != null
  useAltoDeArriba(grilla, enPublicidad)
  // El canje de bikinis (2-dic): lo a favor = lo que valen en este ticket las N bikinis más caras (la MISMA cuenta que el servidor).
  const canjePub = enPublicidad ? bor.publicidad?.canje ?? null : null
  // El canje de fundas de BDI (22-dic, `canje-fundas.core.js`): todas las fundas en $0; lo que ⛔ es funda, aparte.
  const canjeFundas = canjePub?.fundas != null && filas
    ? repartoDeFundas(canjePub.fundas, bor.renglones.map((r, i) => ({ nombre: r.variante.product_name, sku: r.variante.sku, cantidad: r.cantidad, importe: filas[i].importe, bonificar: r.bonificar })))
    : null
  const canjeLleva = canjeFundas ? { aFavor: canjeFundas.aFavor, lleva: canjeFundas.lleva } : canjePub && filas ? aFavorDeCanje(canjePub.bikinis, conPromo.items, filas) : null
  const aFavorN = canjePub ? (canjeLleva && canjeLleva.lleva > 0 ? canjeLleva.aFavor : null) : enPublicidad ? aNumero(bor.publicidad?.aFavor ?? '') : null
  const publicidadLista = enPublicidad && (bor.publicidad?.persona.trim().length ?? 0) >= 2 && (bor.publicidad?.persona.trim().length ?? 0) <= MAX_PERSONA && aFavorN != null && aFavorN > 0
  const subFilas = filas ? filas.reduce((t, f) => t + f.importe, 0) : null
  const publicidadCubre = publicidadLista && !!filas && cubreTodo({ aFavor: aFavorN as number }, filas)
  // La promo de compra va SIN la feria (A9): la prenda de feria tiene precio final. La a mano, sobre todo.
  const descuentoVenta: (Rebaja & { sinFeria?: boolean }) | null = enPublicidad
    ? publicidadLista && subFilas != null ? descuentoDePublicidad({ aFavor: aFavorN as number }, subFilas) : null
    : descuentoManual ?? (conPromo.venta ? { tipo: 'pesos', valor: conPromo.venta.pesos, sinFeria: true } : null)
  const usadoPublicidad = publicidadLista && descuentoVenta ? descuentoVenta.valor : null
  // PIN y motivo (Bruno, 22-dic): fundas de más, algo bonificado, o la persona y el monto a mano (las dos marcas). Vale para ESTE
  // pedido: si cambia lo que se lleva o lo que se bonifica, se vuelve a pedir.
  const pidePinPub = publicidadLista && (canjePub ? !!canjeFundas?.pidePin : true)
  const firmaPub = JSON.stringify([bor.publicidad?.persona, aFavorN, canjePub?.id ?? null, bor.renglones.map((r) => [r.variante.product_id, r.variante.size_id, r.cantidad, !!r.bonificar])])
  const [autorizoPub, setAutorizoPub] = useState<{ encargada: { persona: string; pin: string }; motivo: string; firma: string } | null>(null)
  const [pidePub, setPidePub] = useState(false)
  const faltaPinPub = pidePinPub && autorizoPub?.firma !== firmaPub
  const sobraPublicidad = usadoPublicidad != null && aFavorN != null ? Math.round((aFavorN - usadoPublicidad) * 100) / 100 : null
  /** Los renglones y la promo de compra de cada marca, para `cobroDosMarcas`. */
  const paraCobrar = (fs: NonNullable<typeof filas>) => partesMarca.map((p, k) => {
    const v = promosPorMarca[k]?.venta
    return { ...p, filas: p.indices.map((i) => fs[i]), descuentoVenta: v ? { tipo: 'pesos' as const, valor: v.pesos, sinFeria: true } : null }
  })
  // Lo que queda después de las rebajas a mano: es lo que decide si se ofrecen las 6 cuotas.
  const aPagar = (() => {
    if (!filas || !reglas) return null
    try {
      if (dosMarcas) return Math.round(paraCobrar(filas).reduce((t, p) => t + aPagarDe(p.filas, reglas, p.descuentoVenta), 0) * 100) / 100
      return aPagarDe(filas, reglas, descuentoVenta)
    } catch {
      return null
    }
  })()
  // 🎁 Lo que tapan las gift cards: de acá para abajo, las formas de pago cobran SÓLO la diferencia (la MISMA cuenta que el servidor).
  // 💳 El saldo a favor por DNI va en la MISMA lista, en el orden en que se agregó: tapa igual que una tarjeta (Bruno 18-dic).
  const usos = aPagar != null && bor.gift?.length ? repartirUso(bor.gift, aPagar).filter((x) => x.monto > 0) : []
  const docDe = (codigo: string) => bor.gift?.find((g) => g.codigo === codigo)?.doc
  const giftPagos = usos.filter((x) => !docDe(x.codigo))
  const saldoPago = (() => { const u = usos.find((x) => docDe(x.codigo)); return u ? { doc: docDe(u.codigo) as string, monto: u.monto } : null })()
  const usadoGift = Math.round(usos.reduce((s, x) => s + x.monto, 0) * 100) / 100
  const restoGift = (() => {
    if (!filas || !reglas || !usos.length) return null
    try {
      return filasConGift({ filas, usado: usadoGift, reglas, descuentoVenta })
    } catch {
      return null
    }
  })()
  const giftCubre = !!restoGift?.cubre
  // 🎁 La venta en $0 (Bruno 21-dic, `lib/caja/cero.core.js`): con el descuento a mano el total da $0 ⇒ ⛔ hay forma de pago; la
  // registra la encargada con su PIN y un motivo. La publicidad y la gift card tienen su camino.
  const enCero = (() => {
    if (enPublicidad || dosMarcas || usos.length || !filas || !reglas) return null
    try {
      return cobroEnCero({ filas, reglas, descuentoVenta })
    } catch {
      return null
    }
  })()
  const [pideCero, setPideCero] = useState(false)
  const filasC = restoGift ? restoGift.filas : filas
  const descuentoC = restoGift ? restoGift.descuentoVenta : descuentoVenta
  const aPagarC = aPagar != null ? Math.round((aPagar - usadoGift) * 100) / 100 : null
  const sinMedios = !!reglas && !reglas.medios
  const hayCredito = !giftCubre && pagos.some((p) => p.medio === 'credito')
  const preguntaCuotas = hayCredito && !!reglas?.medios && aPagarC != null && aPagarC > reglas.medios.credito.minSeisCuotas
  const respuestas = (forma: FormaCaja) => respuestasDe(forma, { promoCreditoHoy: promoCredito.length > 0, seisCuotas: seisCuotas === true })
  const cuentaDe = (forma: FormaCaja, rg: Reglas) => cuentaDeMedio(medioDeForma(forma), { reglas: rg, total: aPagarC ?? 0, ...respuestas(forma) })
  /** El % de Visa / Mastercard hoy: lo dicen la otra tarjeta de crédito («Sin descuento») y «Tarjetas y cuotas». */
  const pctVisa = (() => { try { return reglas?.medios ? (pctDeMedio('credito', reglas, cuentaDe('credito', reglas)) ?? 0) : 0 } catch { return 0 } })()
  // 🔑 Productos de feria trabados (Bruno, 5-oct): la MISMA regla que exige el servidor (`exigirFeria`).
  const feriaIds = useMemo(() => idsDeFeria(reglas), [reglas])
  const hayFeria = !!filasC && subtotalDeFeria(filasC, reglas) > 0
  // 🔑 «Varios pagos» con oferta (Bruno, 13-oct): ⛔ se traba. Si alguna forma de pago cobra la oferta APARTE
  // (a su cuenta de oferta), son DOS repartos —la oferta y el resto— y la oferta se puede partir entre esas
  // formas de pago (`pagosDeVarios`; el servidor lo vuelve a exigir con `exigirFeria`).
  const mediosAparte = hayFeria && reglas ? mediosOfertaAparte(reglas) : []
  const repartoOferta = mediosAparte.length > 0
  const subFeria = filasC ? subtotalDeFeria(filasC, reglas) : 0
  const hayResto = !!filasC && subFeria < subtotal(filasC)
  const mediosConOferta = hayFeria ? MEDIOS.filter((f) => ofertaDe(reglas)[medioDeForma(f)] !== 'no') : MEDIOS
  const pagosOferta = pagos.filter((p) => p.oferta)
  const pagosResto = pagos.filter((p) => !p.oferta)
  const variosIniciales = (medio: FormaCaja | null): PagoUI[] =>
    repartoOferta
      ? [{ medio: medio && mediosAparte.includes(medioDeForma(medio)) ? medioDeForma(medio) : null, base: '', oferta: true }, { medio: null, base: '', oferta: true }, ...(hayResto ? [{ medio: null, base: '' }] : [])]
      : [{ medio, base: '' }, { medio: null, base: '' }]
  // Si el pedido cambia de forma (entra o sale la oferta, o queda todo en oferta), el reparto se rearma.
  const formaVarios = `${repartoOferta}-${hayResto}`
  const [formaVista, setFormaVista] = useState(formaVarios)
  // Con las dos marcas ⛔ hay «Varios pagos»: si estaba prendido, se vuelve a elegir una sola forma de pago.
  if (dosMarcas && varios) {
    setVarios(false)
    setPagos([{ medio: null, base: '' }])
  }
  if (formaVista !== formaVarios) {
    setFormaVista(formaVarios)
    if (varios) setPagos(variosIniciales(null))
  }
  /** Los pagos de UNA forma de pago: con prendas de feria, la parte de feria va a su cuenta. */
  const pagosDe = (medio: FormaCaja, rg: Reglas) => (filasC ? pagosDeMedio(medioDeForma(medio), { filas: filasC, reglas: rg, total: aPagarC ?? 0, ...respuestas(medio) }) : [{ cuenta: cuentaDe(medio, rg) }])

  /** El total de cada forma de pago pagando todo con ella: lo que muestran las tarjetas. */
  const totalPorMedio = (() => {
    const m: Partial<Record<FormaCaja, number>> = {}
    if (!filasC?.length || !reglas?.medios) return m
    for (const medio of MEDIOS) {
      try {
        m[medio] = dosMarcas && filas ? cobroDosMarcas({ partes: paraCobrar(filas), medio: medioDeForma(medio), reglas, respuestas: respuestas(medio) }).c.total : cobro({ filas: filasC, pagos: pagosDe(medio, reglas), reglas, descuentoVenta: descuentoC }).total
      } catch {
        /* sin regla: la tarjeta muestra — */
      }
    }
    return m
  })()

  /** En el reparto de la oferta: lo que paga con una forma de pago ⇒ la parte de la oferta, a su cuenta de oferta. */
  const aBaseOferta = (medio: FormaCaja, monto: number): number | null => {
    if (!filasC || !reglas?.medios) return null
    try {
      return baseParaMonto({ filas: filasC, reglas, descuentoVenta: descuentoC, cuenta: cuentaDeOferta(medioDeForma(medio), reglas), monto })
    } catch {
      return null
    }
  }

  /** «Varios pagos»: lo que paga con una forma de pago ⇒ la parte del subtotal que reparte `cobro()`. */
  const aBase = (medio: FormaCaja, monto: number): number | null => {
    if (!filasC || !reglas?.medios) return null
    try {
      return baseParaMonto({ filas: filasC, reglas, descuentoVenta: descuentoC, cuenta: cuentaDe(medio, reglas), monto })
    } catch {
      return null
    }
  }

  const elCobro = (() => {
    if (armado.error) return { c: null, pedidos: [], error: armado.error }
    if (!filas || !filasC || !reglas?.medios) return { c: null, pedidos: [], error: null as string | null }
    try {
      const rg = reglas
      leerGift({ items, usadas: giftPagos, conDescuento: descuentoManual != null })
      leerSaldo({ items, saldo: saldoPago })
      const saldo = saldoPago?.monto ?? 0
      if (enCero) return { c: enCero, pedidos: [], error: null }
      if (restoGift?.cubre) return { c: cobroConGift({ filas, canjes: giftPagos, saldo, resto: restoGift, pagos: [], reglas: rg }), pedidos: [], error: null }
      if (pagos.some((p) => p.medio == null)) return { c: null, pedidos: [], error: null }
      if (dosMarcas) {
        const forma = pagos[0].medio as FormaCaja
        const r = cobroDosMarcas({ partes: paraCobrar(filas), medio: medioDeForma(forma), reglas: rg, respuestas: respuestas(forma) })
        return { c: r.c, pedidos: [], partes: r.partes, error: null }
      }
      // Un solo pago: el armado de la forma de pago (con la traba de feria). Varios: lo que repartió la cajera.
      const conBase = (lista: PagoUI[], a: (medio: FormaCaja, monto: number) => number | null) => lista.map((p) => ({ medio: medioDeForma(p.medio as FormaCaja), base: a(p.medio as FormaCaja, aNumero(p.base) ?? 0) ?? 0, respuestas: respuestas(p.medio as FormaCaja) }))
      const pedidos = !varios
        ? pagosDe(pagos[0].medio as FormaCaja, rg)
        : repartoOferta
          ? pagosDeVarios({ filas: filasC, reglas: rg, total: aPagarC ?? 0, ...respuestas('credito'), oferta: conBase(pagosOferta, aBaseOferta), resto: conBase(pagosResto, aBase) })
          : pagos.map((p, i) => {
            const cuenta = cuentaDe(p.medio as FormaCaja, rg)
            return i === pagos.length - 1 ? { cuenta } : { cuenta, base: aBase(p.medio as FormaCaja, aNumero(p.base) ?? 0) ?? 0 }
          })
      return { c: restoGift ? cobroConGift({ filas, canjes: giftPagos, saldo, resto: restoGift, pagos: pedidos, reglas: rg }) : cobro({ filas, pagos: pedidos, reglas: rg, descuentoVenta }), pedidos, error: null }
    } catch (e) {
      return { c: null, pedidos: [], error: (e as Error).message }
    }
  })()
  const c = elCobro.c
  const partesCobro = 'partes' in elCobro ? elCobro.partes ?? null : null
  /** Lo que la cajera cobra AHORA: el total menos lo que pagó la gift card. */
  const aCobrar = Math.round(((c?.total ?? 0) - usadoGift) * 100) / 100
  // Los pagos que eligió la cajera: los de las gift cards van adelante.
  const pagosC = c?.pagos.slice(usos.length) ?? null
  const pedidos = elCobro.pedidos
  const faltaContestar = preguntaCuotas && seisCuotas == null

  const enEfectivo = c ? c.pagos.filter((p) => esEfectivo(p.cuenta)).reduce((s, p) => s + p.monto, 0) : 0
  const pagaConN = aNumero(pagaCon)
  const vuelto = pagaConN != null && enEfectivo > 0 ? Math.round((pagaConN - enEfectivo) * 100) / 100 : null
  const emailOk = mailOk(bor.email)

  // 🔑 La pantalla de la clienta (rediseño, fase 3): se le publican los números del POS, ⛔ los recalcula.
  const vistaCliente = JSON.stringify(
    vistaParaCliente({
      // 🩱 La bikini en UN renglón también para la clienta (Bruno 26-nov).
      carrito: (bor.falla ? [] : grupos).map(({ indices, bikini }) => {
        const r = bor.renglones[indices[0]]
        return bikini
          ? { nombre: bikini.nombre ?? r.variante.product_name, talle: indices.map((j) => [parteDe(bor.renglones[j].variante.product_name), bor.renglones[j].variante.size_name].filter(Boolean).join(' ')).join(' / '), color: null, cantidad: bikini.cantidad, precio: bikini.precio, foto: r.foto }
          : { nombre: r.variante.product_name, talle: r.variante.size_name, color: colorDe(r.variante), cantidad: r.cantidad, precio: r.precio, foto: r.foto }
      }),
      filas: filas ? grupos.map(({ indices }) => ({ importe: importeDe(indices) ?? 0 })) : null,
      aPagar,
      cobro: c,
      gift: Math.round((usadoGift - (saldoPago?.monto ?? 0)) * 100) / 100,
      saldoFavor: saldoPago?.monto ?? 0,
      medio: !varios && pagos[0]?.medio ? NOMBRE_MEDIO[medioDeForma(pagos[0].medio)] : null,
      email: bor.email,
      ultima: ultima ? { numero: numeroDeLaVenta(ultima.venta), email: ultima.venta.email } : null,
    }),
  )
  useEffect(() => {
    try {
      localStorage.setItem(claveVista(), vistaCliente)
    } catch {
      /* sin localStorage: la pantalla de la clienta ⛔ se entera */
    }
  }, [vistaCliente])
  // Y el mail que escribe la clienta llega al campo «Mail para el ticket».
  useEffect(() => {
    const oir = (e: StorageEvent) => {
      if (e.key !== claveMail()) return
      const m = leerMail(e.newValue)
      if (m) setBor((b) => ({ ...b, email: m.no ? '' : m.email.trim() }))
    }
    window.addEventListener('storage', oir)
    return () => window.removeEventListener('storage', oir)
  }, [])
  // Con transferencia la venta ⛔ se finaliza al apretar: espera el pago (paso «Validar transferencia»).
  const porTransferencia = !giftCubre && pagos.some((p) => p.medio === 'transferencia')
  // Con varios pagos el botón dice lo que se VALIDA, ⛔ el total (reporte #e4f7f7f5): la misma cuenta que espera el servidor.
  const aValidar = porTransferencia && c && reglas ? montoAEsperar(c.pagos, reglas) || aCobrar : aCobrar
  const puedeConfirmar = !!turno && !!c && !enviando && emailOk && !faltaContestar && (vuelto == null || vuelto >= 0)

  /** El ticket de una venta ya guardada (la que esperaba la transferencia): el carrito ya ⛔ está. */
  function ticketGuardado(venta: Venta): DatosTicket {
    return ticketDeVenta(venta, config, nombreCuenta)
  }

  /** «Ticket de cambio»: con una unidad sale derecho; con más, se elige cuál va en cada ticket. */
  function ticketCambio(t: DatosTicket) {
    if (unidadesDeRegalo(t.renglones).length > 1) {
      setVerVentas(false)
      setEligiendoTicket({ ticket: t, soloRegalo: true })
      return
    }
    imprimir(t, ahora(), 'cambio').catch((e) => setAviso({ tono: 'danger', texto: `No se pudo imprimir el ticket de cambio: ${(e as Error).message}` }))
  }

  /** Llegó la transferencia y la venta salió a GN: recién ahora el ticket. */
  function llegoTransferencia(venta: Venta) {
    if (venta.juntas?.length) {
      void imprimirLasDos(venta.juntas, regalos.current.delete(venta.id))
      return
    }
    const ticket = ticketGuardado(venta)
    const reparto = regalos.current.get(venta.id)
    const regalo = regalos.current.delete(venta.id)
    const tarjetas = tarjetasEnEspera.current.get(venta.id)
    if (tarjetas) { tarjetasEnEspera.current.delete(venta.id); setAvisoTarjetas(tarjetas) }
    setUltima({ venta, ticket, regalo })
    avisar(ventaLlego(venta) ? 'ok' : 'ojo')
    imprimir(ticket, ahora(), regalo ? 'regalo' : 'ticket', reparto).catch((e) => setAviso({ tono: 'danger', texto: `No se pudo imprimir el ticket: ${(e as Error).message}` }))
    refrescarPendientes()
    refrescarTurno()
  }

  /**
   * «Cambiar forma de pago» (Bruno, 12-oct: no le anda internet y paga en efectivo): la venta que espera
   * la transferencia se cancela (`cambio_pago`) y sus prendas vuelven al carrito, con el stock leído de
   * nuevo; el precio que la cajera había cambiado a mano se conserva. Con otra venta en el carrito ⛔:
   * mezclaría dos clientas. Tira el error para que lo muestre la transferencia pendiente.
   */
  async function volverAlCarrito(venta: Venta) {
    if (bor.renglones.length) throw new Error('Hay otra venta en el carrito: cobrala o sacá sus productos antes de cambiar la forma de pago.')
    const guardados = venta.renglones ?? []
    if (!guardados.length) throw new Error('La venta no tiene los productos guardados: cancelala y escaneá de nuevo.')
    if (guardados.some((g) => g.gift)) throw new Error('La venta carga una gift card: cancelala y escaneá la tarjeta de nuevo.')
    const conGift = venta.pagos.filter((p) => p.gift).reduce((s, p) => s + p.monto, 0)
    // Primero las prendas, después cancelar: si una ⛔ se puede traer, la venta sigue esperando.
    const leidas = await Promise.all(
      guardados.map(async (g) => {
        const r = await elegirVariante({ product_id: g.product_id, size_id: g.size_id, product_name: g.nombre ?? '', size_name: g.talle ?? '', sku: g.sku ?? null, barcode: null })
        if (!('variante' in r)) throw new Error(`No se pudo traer ${g.nombre ?? 'un producto'}: cancelá la venta y escanealo de nuevo.`)
        return { g, ...r }
      }),
    )
    await cancelarVenta(venta.id, 'cambio_pago')
    const renglones = leidas.map(({ g, variante, stock }) => {
      const pf = precioYFoto(variante.product_id, variante.sku)
      const aMano = g.precio_lista != null
      return { variante, stock, cantidad: g.cantidad, rebaja: null, ...pf, precio: aMano ? g.precio : pf.precio, precioLista: aMano ? g.precio_lista : pf.precio, foto: fotoDe(variante) }
    })
    setBor({ id: nuevoId(), renglones, email: venta.email ?? '', descuentoVenta: null })
    limpiarCobro()
    setValidando(null)
    setEnCobro(true)
    const aparte = Math.round((venta.total - (venta.espera_monto ?? venta.total) - (venta.espera_monto != null ? conGift : 0)) * 100) / 100
    setAviso({
      tono: 'warning',
      texto: `La venta ${numeroProvisorio(venta.id)} se canceló y sus productos volvieron al carrito: elegí la forma de pago nueva.${aparte > 0 ? ` Ya se cobraron ${plata(aparte)} aparte: tenelo en cuenta al cobrar.` : ''}${conGift > 0 ? ' El saldo volvió a la gift card: escaneala de nuevo.' : ''}${venta.a_mano?.venta || venta.a_mano?.prendas ? ' Los descuentos a mano hay que cargarlos de nuevo.' : ''}`,
    })
    refrescarPendientes()
    refrescarTurno()
  }

  /** El cobro de la clienta anterior ⛔ queda (auditoría A11): forma de pago, «paga con», las preguntas del crédito. */
  function limpiarCobro() {
    setPagos([{ medio: null, base: '' }])
    setSeisCuotas(null)
    setVarios(false)
    setPagaCon('')
    setRegalo(false)
    setRepartoElegido(null)
  }

  async function confirmar(encargada?: { persona: string; pin: string }, cero?: { motivo: string }, publicidadAutorizada?: { encargada: { persona: string; pin: string }; motivo: string }) {
    // Con todo a favor (publicidad) ⛔ hay cobro: se registra con total $0 y sin pagos.
    if (!c && !publicidadCubre) return
    // La venta en $0 viaja SIEMPRE con su motivo (el PIN, en `encargada`): sin él, se vuelve a pedir.
    if (enCero && !cero) { setPideCero(true); return }
    const pub = publicidadAutorizada ?? (faltaPinPub ? null : autorizoPub)
    if (pidePinPub && !pub) { setPidePub(true); return }
    if (pidePinPub && pub && !encargada) encargada = pub.encargada
    if (dosMarcas) { await confirmarLasDos(encargada); return }
    setEnviando(true)
    setAviso(null)
    // Un id que esta computadora ya cobró ⛔ se manda: el pedido de ahora es otra venta.
    const id = yaSeCobroAca(bor.id) ? nuevoId() : bor.id
    setBor((b) => (b.enviado && b.id === id ? b : { ...b, id, enviado: true }))
    const conRegalo = regalo
    const reparto = repartoRegalo
    // 🎁 Al terminar (Bruno 18-dic): qué hacer con cada tarjeta, con el saldo que le queda (lo usado lo descontó la base al guardar).
    const tarjetasUsadas = (bor.gift ?? []).filter((g) => !g.doc).map((g) => ({ fin: g.fin, restante: Math.round((g.saldo - (giftPagos.find((x) => x.codigo === g.codigo)?.monto ?? 0)) * 100) / 100 }))
    let ventanaPin = false
    try {
      const r = await confirmarVenta({
        id,
        // El nombre, el talle y la foto van para el ticket por mail; la plata ⛔ los mira.
        items: bor.renglones.map((r, i) => ({ ...items[i], nombre: r.variante.product_name, talle: r.variante.size_name, sku: r.variante.sku ?? null, linea: esStunnedVariante(r.variante) ? 'stunned' : 'zattia', foto: r.foto, precioLista: r.precioLista ?? null, repetida: r.repetida ?? null, ...(llevaExhibido(r) && r.exhibido ? { exhibido: true } : {}) })),
        pagos: publicidadCubre || enCero ? [] : pedidos,
        ...(giftPagos.length ? { giftPagos } : {}),
        ...(saldoPago ? { saldoPago } : {}),
        total: publicidadCubre || enCero ? 0 : (c?.total ?? 0),
        ...(enCero && cero ? { cero } : {}),
        descuentoVenta: enPublicidad ? null : descuentoManual,
        publicidad: enPublicidad && bor.publicidad && aFavorN != null ? { ...(canjePub ? { canjeId: canjePub.id } : { persona: bor.publicidad.persona.trim(), aFavor: aFavorN }), ...(canjeFundas?.bonificados.length ? { bonificados: canjeFundas.bonificados } : {}), ...(pidePinPub && pub ? { motivo: pub.motivo } : {}) } : null,
        email: bor.email.trim() || null,
        nota: bor.nota?.trim() || null,
        pagaCon: enEfectivo > 0 ? pagaConN : null,
        ...(encargada ? { encargada } : {}),
      })
      anotarCobrada(r.venta.id)
      if (tarjetasUsadas.length) {
        if (r.venta.estado === 'esperando_pago') tarjetasEnEspera.current.set(r.venta.id, tarjetasUsadas)
        else setAvisoTarjetas(tarjetasUsadas)
      }
      setSinStock(null)
      // La venta quedó guardada (en GN, pendiente o esperando la transferencia): el carrito se cierra y nace otro id.
      setBor({ id: nuevoId(), renglones: [], email: '', descuentoVenta: null })
      limpiarCobro()
      setEnCobro(false)
      // El canje que ⛔ quedó entregado (la venta sí): que se vea.
      if (r.avisoCanje) setAviso({ tono: 'danger', texto: r.avisoCanje })
      if (r.venta.estado === 'esperando_pago') {
        // ⛔ ticket todavía: sale cuando llega la transferencia. El cobro pasa al paso «Validar
        // transferencia»; «Seguir vendiendo» la deja en el cartel ámbar de arriba.
        setUltima(null)
        if (conRegalo) regalos.current.set(r.venta.id, reparto)
        setValidando(r.venta)
        refrescarPendientes()
        refrescarTurno()
        return
      }
      // El ticket sale de la venta GUARDADA (sus renglones), ⛔ del carrito: A1 los mezclaba.
      const ticket = ticketGuardado(r.venta)
      setGnSenal(ventaLlego(r.venta) ? { ok: true, que: 'la última venta llegó' } : { ok: false, que: `la última venta quedó pendiente${r.venta.ultimo_error ? ` (${r.venta.ultimo_error})` : ''}` })
      setUltima({ venta: r.venta, ticket, regalo: conRegalo })
      avisar(ventaLlego(r.venta) ? 'ok' : 'ojo')
      imprimir(ticket, ahora(), conRegalo ? 'regalo' : 'ticket', reparto).catch((e) => setAviso({ tono: 'danger', texto: `No se pudo imprimir el ticket: ${(e as Error).message}` }))
      refrescarPendientes()
      refrescarTurno()
    } catch (e) {
      // ⛔ se renueva el id: el reintento tiene que llevar el MISMO, por si GN ya la tiene.
      avisar('no')
      // El ERP da sin stock alguna prenda (⛔ se guardó nada): la ventana del PIN, con el error si fue un PIN mal puesto.
      const rebote = (e as { datos?: { sinStock?: boolean; faltan?: PrendaSinStock[] } }).datos
      if (rebote?.sinStock) {
        ventanaPin = true
        setSinStock({ faltan: rebote.faltan ?? [], error: encargada ? (e as Error).message : null })
        return
      }
      // El PIN o el motivo de la publicidad ⛔ pasó (⛔ se guardó nada): se olvida, y el próximo intento lo vuelve a pedir.
      if ((e as { datos?: { pidePin?: boolean } }).datos?.pidePin) {
        setAutorizoPub(null)
        setAviso({ tono: 'danger', texto: (e as Error).message })
        return
      }
      // 🔴 A1: con este id ya se cobró OTRO pedido (la respuesta se había perdido). La cobrada pasa a
      // «Última venta» para reimprimir, y el carrito de ahora queda con un id nuevo: si es otra venta, se cobra.
      const yaCobrada = (e as { datos?: { yaCobrada?: boolean; venta?: Venta } }).datos
      if (yaCobrada?.yaCobrada && yaCobrada.venta) {
        anotarCobrada(yaCobrada.venta.id)
        setUltima({ venta: yaCobrada.venta, ticket: ticketGuardado(yaCobrada.venta) })
        setBor((b) => ({ ...b, id: nuevoId(), enviado: false }))
        setEnCobro(false)
        refrescarPendientes()
        refrescarTurno()
      }
      if ((e as { datos?: { sinTurno?: boolean } }).datos?.sinTurno) refrescarTurno()
      // A6: el servidor la rebotó (⛔ se guardó nada) ⇒ la Caja se pone al día sola y el carrito sigue.
      const rebotada = !yaCobrada?.yaCobrada && [400, 409].includes((e as { status?: number }).status ?? 0)
      if (rebotada && (await refrescarReglas())) {
        setAviso({ tono: 'danger', texto: 'Cambió la configuración de la Caja y ya se actualizó: el pedido sigue igual. Revisá el cobro y confirmá de nuevo.' })
        return
      }
      setAviso({ tono: 'danger', texto: (e as Error).message })
    } finally {
      setEnviando(false)
      // Con la ventana del PIN abierta, el foco ⛔ se va al lector de atrás.
      if (!ventanaPin) enfocar()
    }
  }

  /** Los tickets de las dos ventas, uno atrás del otro (`imprimirDosTickets`). En el celular ⛔ se imprime, como siempre. */
  async function imprimirLasDos(ventas: Venta[], conRegalo: boolean) {
    const [a, b] = ventas.map((venta) => ({ venta, ticket: ticketGuardado(venta), regalo: conRegalo }))
    setUltima({ ...a, otra: b })
    avisar(ventas.every(ventaLlego) ? 'ok' : 'ojo')
    refrescarPendientes()
    refrescarTurno()
    try {
      if (!movil) await imprimirDosTickets([a.ticket, b.ticket], ahora(), conRegalo)
    } catch (e) {
      setAviso({ tono: 'danger', texto: `No se pudo imprimir el ticket: ${(e as Error).message}` })
    }
  }

  /** 🔑 Zattia y Stunned juntas: UN cobro, DOS ventas. El servidor las guarda a las dos o a ninguna. */
  async function confirmarLasDos(encargada?: { persona: string; pin: string }) {
    if (!partesCobro) return
    setEnviando(true)
    setAviso(null)
    const conRegalo = regalo
    setBor((b) => ({ ...b, enviado: true }))
    let ventanaPin = false
    try {
      const r = await confirmarDosMarcas({
        id: bor.id,
        ventas: partesCobro.map((p) => ({
          linea: p.linea,
          items: p.indices.map((i) => { const x = bor.renglones[i]; return { ...items[i], nombre: x.variante.product_name, talle: x.variante.size_name, sku: x.variante.sku ?? null, linea: p.linea as 'zattia' | 'stunned', foto: x.foto, precioLista: x.precioLista ?? null, repetida: x.repetida ?? null, ...(llevaExhibido(x) && x.exhibido ? { exhibido: true } : {}) } }),
          pagos: p.pedidos,
          total: p.c.total,
        })),
        total: c?.total ?? 0,
        email: bor.email.trim() || null,
        nota: bor.nota?.trim() || null,
        pagaCon: enEfectivo > 0 ? pagaConN : null,
        ...(encargada ? { encargada } : {}),
      })
      anotarCobrada(bor.id)
      setSinStock(null)
      setBor({ id: nuevoId(), renglones: [], email: '', descuentoVenta: null })
      limpiarCobro()
      setEnCobro(false)
      if (r.espera) {
        setUltima(null)
        if (conRegalo) regalos.current.set(r.espera.id, [])
        setValidando(r.espera)
        refrescarPendientes()
        refrescarTurno()
        return
      }
      await imprimirLasDos(r.ventas, conRegalo)
    } catch (e) {
      avisar('no')
      const rebote = (e as { datos?: { sinStock?: boolean; faltan?: PrendaSinStock[] } }).datos
      if (rebote?.sinStock) {
        ventanaPin = true
        setSinStock({ faltan: rebote.faltan ?? [], error: encargada ? (e as Error).message : null })
        return
      }
      setAviso({ tono: 'danger', texto: (e as Error).message })
    } finally {
      setEnviando(false)
      if (!ventanaPin) enfocar()
    }
  }

  // ── Fase C: el POS ──
  const { confirmar: preguntar } = useConfirmar()
  const [enCobro, setEnCobro] = useState(false)
  // «Contar billetes», «Cargar salida» y «Cerrar turno» abren SÓLO su modal (Bruno, 5-oct: la tarjeta del
  // turno repetida arriba duplicaba la información de la pestaña).
  const [panelTurno, setPanelTurno] = useState<null | 'contar' | 'salida' | 'ingreso' | 'cerrar'>(null)
  const [cerradoAca, setCerradoAca] = useState<Turno | null>(null)
  // B1: la lista de ventas del turno, con «Reimprimir».
  const [verVentas, setVerVentas] = useState(false)
  const [imprimiendoRapido, setImprimiendoRapido] = useState(false)
  // «Facturar» (Bruno, 22-nov): la venta de la Caja que se factura, con la misma factura a pedido de Areben Gestión.
  const [facturando, setFacturando] = useState<Venta | null>(null)
  // La «Vista previa» (pos-mirar) ⛔ factura: guardar la clienta y la venta a su nombre ESCRIBE en la base real.
  const puedeFacturar = usePuedeErp(storeCaja() as MarcaErp)('facturar-venta') && !soloMirar

  // Sin el shell, las promos de la Agenda (la del crédito de hoy) las pide el POS.
  const cargarAgenda = useAgenda((st) => st.cargar)
  useEffect(() => {
    void cargarAgenda()
  }, [cargarAgenda])

  // La bikini cuenta UNA (Bruno 26-nov: «Pedido · 4 productos» con 2 bikinis ⛔).
  const prendas = grupos.reduce((s, g) => s + (g.bikini ? g.bikini.cantidad : bor.renglones[g.indices[0]].cantidad), 0)
  const puedeCobrar = !soloMirar && !enFalla && !enCero && bor.renglones.length > 0 && !sinPrecio && (!enPublicidad || (publicidadLista && !publicidadCubre))
  const puedeRegistrarCero = !soloMirar && !enFalla && !!enCero && bor.renglones.length > 0 && !sinPrecio && !enviando
  /** Publicidad que cubre toda la compra: «Registrar publicidad» en lugar del cobro (total $0, ⛔ forma de pago). */
  const puedeRegistrarPublicidad = !soloMirar && publicidadCubre && bor.renglones.length > 0 && !sinPrecio && !enviando
  // Si el pedido se vacía o queda una prenda sin precio, se vuelve al pedido.
  const mostrarCobro = enCobro && puedeCobrar
  // A6: al abrir el cobro, la config y la promo de crédito de HOY (una Caja abierta desde ayer traía las de ayer).
  const abrirCobro = useCallback(() => {
    if (faltaPinPub) {
      setPidePub(true)
      return
    }
    if (regaloPendiente) {
      setEligiendoRegalo(regaloPendiente)
      return
    }
    setEnCobro(true)
    void refrescarReglas()
  }, [refrescarReglas, regaloPendiente, faltaPinPub])
  // Alt+C: «Continuar al cobro», como el POS de GN.
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (!e.altKey || e.code !== 'KeyC') return
      // En el cambio, Alt+C va al cobro del cambio (cuando ya hay algo que se lleva).
      if (enCambio) {
        if (!cambioListoParaCobrar) return
        e.preventDefault()
        setCobrandoCambio(true)
        return
      }
      if (!puedeCobrar) return
      e.preventDefault()
      abrirCobro()
    }
    window.addEventListener('keydown', tecla)
    return () => window.removeEventListener('keydown', tecla)
  }, [puedeCobrar, abrirCobro, enCambio, cambioListoParaCobrar])

  // «Impresión rápida» (Darío, 29-dic): sólo la compu del local de Zattia. Alt+I la abre si ⛔ hay otra ventana delante.
  const puedeImprimirRapido = !movil && storeCaja() === 'zattia' && puestoCaja() === 'local'
  useEffect(() => {
    if (!puedeImprimirRapido) return
    const tecla = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.code !== 'KeyI') return
      e.preventDefault()
      if (!document.querySelector('[role="dialog"]')) setImprimiendoRapido(true)
    }
    window.addEventListener('keydown', tecla)
    return () => window.removeEventListener('keydown', tecla)
  }, [puedeImprimirRapido])

  /** «Publicidad» (Bruno, 25-nov): la venta de ahora pasa a tener una persona con plata a favor. Lo escaneado se queda. */
  function entrarAPublicidad() {
    setAviso(null)
    setEnCobro(false)
    setBor((b) => ({ ...b, publicidad: { persona: '', aFavor: '' }, descuentoVenta: null }))
  }
  const salirDePublicidad = () => {
    setEnCobro(false)
    setBor((b) => ({ ...b, publicidad: null }))
  }

  /** Entrar a «Falla»: con el pedido vacío (lo que ya está escaneado es una venta: ⛔ se convierte callado en falla). */
  function entrarAFalla() {
    if (bor.renglones.length > 0) {
      setAviso({ tono: 'warning', texto: 'Para pasar a falla, el pedido tiene que estar vacío: cobralo o vacialo.' })
      return
    }
    setErrorFalla(null)
    setAviso(null)
    setEnCobro(false)
    setBor((b) => ({ ...b, falla: true, descuentoVenta: null, email: '' }))
  }
  async function salirDeFalla() {
    // 🔴 21-dic (Bruno: «tenemos que solucionar urgente»): una falla cargada en Post-venta que el stock ⛔ deja descontar
    // (QUEDA_NEGATIVO: el libro tiene 0) trababa el POS entero: ⛔ salir, ⛔ ✕, y el pedido se guarda en el navegador ⇒ ni
    // recargando. Ahora se sale con confirmación: la falla queda en Post-venta › Fallas del local, sin descontar.
    const pendientes = bor.renglones.filter((r) => r.fallaId != null)
    if (pendientes.length > 0) {
      const nombres = pendientes.map((r) => `${r.variante.product_name} ${r.variante.size_name}`).join(', ')
      if (!(await preguntar({ titulo: 'Salir de falla', mensaje: `${nombres}: cargada en Post-venta, falta descontar el stock. Se ve en Post-venta › Fallas del local.`, ok: 'Salir de falla', tono: 'warning' }))) return
      setErrorFalla(null)
      setBor((b) => ({ ...b, renglones: [], falla: false }))
      return
    }
    if (bor.renglones.length > 0 && !(await preguntar({ titulo: 'Salir de falla', mensaje: `Se ${prendas === 1 ? 'saca el producto' : `sacan los ${prendas} productos`} del pedido. No se cargó ninguna falla.`, ok: 'Salir de falla', tono: 'warning' }))) return
    setErrorFalla(null)
    setBor((b) => ({ ...b, renglones: [], falla: false }))
  }
  /**
   * «Registrar falla»: cada renglón es una falla del local (`registrarFallaPOS`). Lo que anduvo sale del pedido; lo que ⛔ queda con
   * el error y, si ya se cargó en Post-venta, con su `fallaId` (el reintento sólo descuenta: ⛔ carga otra igual).
   */
  async function registrarFalla() {
    if (soloMirar || registrandoFalla || bor.renglones.length === 0) return
    const rs = bor.renglones
    if (!(await preguntar({ titulo: 'Registrar falla', mensaje: `${prendas === 1 ? 'El producto se carga' : `Los ${prendas} productos se cargan`} como falla y se ${prendas === 1 ? 'descuenta' : 'descuentan'} del stock. No se cobra ni sale comprobante.`, ok: 'Registrar falla', tono: 'danger' }))) return
    const cred = await credencialConPrompt('del Monitor')
    if (!cred) {
      setErrorFalla('Falta tu contraseña del Monitor: sin ella no se descuenta el stock.')
      return
    }
    setRegistrandoFalla(true)
    setErrorFalla(null)
    const ctx = { usuario: perfil?.name || '', cred }
    const quedan: Renglon[] = []
    const errores: string[] = []
    const ajustes: number[] = []
    let hechas = 0
    // 🔴 `finally`: si algo tira en el medio (se corta la red), «Registrar falla» ⛔ queda apagado para siempre y callado.
    let hecho = 0
    try {
      for (const r of rs) {
        hecho++
        const res = await registrarFallaPOS(storeCaja() as Marca, r, ctx)
        if (res.ok) {
          hechas += r.cantidad
          if (res.erpAjuste) ajustes.push(res.erpAjuste)
        } else {
          quedan.push({ ...r, fallaId: res.fallaId, fallaBarcode: res.barcode })
          errores.push(`${r.variante.product_name} ${r.variante.size_name}: ${res.error}`)
        }
      }
    } catch (e) {
      errores.push((e as Error).message || 'No se pudo: volvé a intentar.')
      // El que tiró y los que no llegaron a intentarse quedan en el pedido, como estaban.
      quedan.push(...rs.slice(Math.max(0, hecho - 1)))
    } finally {
      setRegistrandoFalla(false)
    }
    setBor((b) => ({ ...b, renglones: quedan, falla: quedan.length > 0 }))
    if (hechas > 0) {
      avisar('ok')
      setAviso({ tono: 'success', texto: `${hechas === 1 ? 'Falla registrada' : `${hechas} fallas registradas`}${ajustes.length ? ` · ajuste ${ajustes.map((a) => `A-${a}`).join(', ')} en Areben Gestión` : ''}. Se ve en Post-venta › Fallas del local.` })
    }
    if (errores.length) {
      avisar('no')
      setErrorFalla(`No se registró: ${errores.join(' · ')}`)
    }
  }

  async function vaciar() {
    if (!(await preguntar({ titulo: 'Vaciar pedido', mensaje: `Se ${prendas === 1 ? 'saca el producto' : `sacan los ${prendas} productos`} del pedido. No se cobró nada.`, ok: 'Vaciar pedido', tono: 'warning' }))) return
    // 🔑 A1: el id se renueva sólo si ⛔ se mandó nada con él. Si se mandó y la respuesta se perdió, la
    // venta puede estar cobrada: con el mismo id, el pedido nuevo da 409 y se ve cuál era.
    setBor((b) => ({ ...b, id: b.enviado ? b.id : nuevoId(), renglones: [], email: '', descuentoVenta: null, gift: [] }))
    limpiarCobro()
    setEnCobro(false)
    enfocar()
  }

  const marco = (hijos: React.ReactNode) => <div style={{ minHeight: '100vh', background: color.bg, padding: space[4], display: 'grid', placeItems: 'start center' }}>{hijos}</div>
  if (errCarga) return marco(<Notice tone="danger">{errCarga}</Notice>)
  if (turno === undefined) return marco(errTurno ? <Notice tone="danger">No se pudo leer la caja: {errTurno}</Notice> : <span style={{ color: color.mut }}>Abriendo la caja…</span>)
  const mirarJSX = soloMirar && (
    <div style={{ display: 'grid', gap: space[2] }}>
      {cerradoAca && <AvisoCierre t={cerradoAca} />}
      <Notice tone="warning">
        {turno
          ? `Vista previa: la caja la abrió ${turno.abierto_por ?? 'otra cuenta'} y cobra sólo esa cuenta.`
          : 'Vista previa: sin caja abierta, no se puede cobrar. Para cobrar, abrí la caja desde la pestaña Caja.'}
      </Notice>
    </div>
  )
  const sinLlegar = pendientes.filter((v) => v.estado !== 'esperando_pago').length
  const rechazadas = pendientes.filter((v) => v.estado !== 'esperando_pago' && v.reintentable === false).length
  const gnOk = gnSenal ? gnSenal.ok : sinLlegar === 0
  // 🔴 La caja del EVENTO sólo vende Stunned, al ERP: ahí ⛔ hay Gestión Nube que nombrar (Bruno 29-oct: «que sea conectado o algo así»).
  const enEvento = puestoCaja() === 'evento'
  // Con la marca ya en el ERP, las ventas van ahí: el cartel de la cabecera lo nombra (Bruno, 22-dic).
  const sistema = enEvento || (config?.erp_lineas ?? []).includes(storeCaja()) ? 'Areben Gestión' : 'Gestión Nube'
  const gnPorque = enEvento ? (sinLlegar ? `${sinLlegar} cobradas sin llegar a Areben Gestión.` : 'Sin ventas pendientes.') : gnSenal ? `${sistema}: ${gnSenal.que}.` : sinLlegar ? `${sistema}: ${sinLlegar} cobradas sin llegar.` : `${sistema}: sin ventas pendientes.`
  const subtotalFilas = filas ? filas.reduce((s, f) => s + f.importe, 0) : null


  // Las piezas que comparten la PC y el celular: ⛔ se escriben dos veces.
  const esperasJSX = (
pendientes
            .filter((v) => v.estado === 'esperando_pago' && v.id !== validando?.id)
            .map((v) => (
              <EsperaTransferencia key={v.id} venta={v} reglas={reglas} onLlego={llegoTransferencia} onCambio={refrescarPendientes} compacta onVer={() => setValidando(v)} />
            ))
  )
  // El precio LOCAL de Stunned del ERP (28-oct) ⛔ se pudo leer: la Caja cobra el de Tienda Nube, y lo dice.
  const avisoPrecioLocalJSX = config?.stunned_local_error || config?.conjuntos_error ? (
    <>
      {config?.stunned_local_error && <Notice tone="warning">{config.stunned_local_error}</Notice>}
      {config?.conjuntos_error && <Notice tone="warning">{config.conjuntos_error}</Notice>}
    </>
  ) : null
  const avisoSinLlegarJSX =
    sinLlegar > 0 && (
            <Notice tone="danger">
              Cobradas sin llegar a {sistema}: {sinLlegar}.{' '}
              {rechazadas > 0
                ? `${rechazadas === 1 ? 'Una la rechazó' : `${rechazadas} las rechazó`} {sistema}: revisar desde la pestaña Caja.`
                : 'Se reintentan solas cada 3 min mientras el POS está abierto.'}
            </Notice>
    )
  const tarjetaUltima = (u: NonNullable<typeof ultima>, conOtra: boolean) => (
            <UltimaVenta
              key={u.venta.id}
              venta={u.venta}
              nombreCuenta={nombreCuenta}
              esEfectivo={esEfectivo}
              regalo={u.regalo}
              cambio={u.cambio}
              onReimprimir={movil ? undefined : () => imprimir(u.ticket, ahora())}
              onFacturar={puedeFacturar ? () => setFacturando(u.venta) : undefined}
              onTicketCambio={movil ? undefined : () => ticketCambio(u.ticket)}
              onOtra={conOtra ? () => {
                setUltima(null)
                enfocar()
              } : undefined}
            />
  )
  const filaResumen = ({ indices, bikini }: (typeof grupos)[number]) => {
                      const r = bor.renglones[indices[0]]
                      const imp = importeDe(indices)
                      return (
                        <div key={bikini ? `k${bikini.variant_id}` : r.gift ?? claveDe(r.variante)} style={{ display: 'flex', justifyContent: 'space-between', gap: space[2] }}>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: weight.semibold, color: color.ink, textTransform: 'uppercase' }}>
                              {bikini ? bikini.nombre ?? r.variante.product_name : r.variante.product_name} {!bikini && feriaIds.has(Number(r.variante.product_id)) && <Badge tone="warning">Oferta</Badge>}
                            </div>
                            <div style={{ color: color.mut }}>
                              {bikini ? indices.map((j) => [parteDe(bor.renglones[j].variante.product_name), bor.renglones[j].variante.size_name].filter(Boolean).join(' ')).join(' / ') : r.variante.size_name} · ×{bikini ? bikini.cantidad : r.cantidad}
                            </div>
                          </div>
                          <b style={{ color: color.ink, fontVariantNumeric: 'tabular-nums' }}>{imp != null ? plata(imp) : '—'}</b>
                        </div>
                      )
                    }
  const ultimaJSX = ultima && (ultima.otra
    ? <div style={{ display: 'grid', gap: space[2] }}>{tarjetaUltima(ultima, false)}{tarjetaUltima(ultima.otra, true)}</div>
    : tarjetaUltima(ultima, true))
  const modalesTurnoJSX = (
    <>
      {facturando && <FacturarVenta store={storeCaja() as MarcaErp} venta={facturando} onCerrar={() => setFacturando(null)} />}
      {eligiendoTicket && (
        <VentanaImprimir
          titulo={eligiendoTicket.soloRegalo ? 'Ticket de cambio' : `Imprimir · Venta ${eligiendoTicket.ticket.numero != null ? `#${eligiendoTicket.ticket.numero}` : numeroProvisorio(eligiendoTicket.ticket.id)}`}
          opciones={eligiendoTicket.soloRegalo ? ['regalo'] : undefined}
          ticket={eligiendoTicket.ticket}
          onImprimir={(que, reparto) => imprimirSegun(que, eligiendoTicket.ticket, reparto, `venta-${eligiendoTicket.ticket.numero ?? numeroProvisorio(eligiendoTicket.ticket.id)}.pdf`)}
          onCerrar={() => { setEligiendoTicket(null); enfocar() }}
        />
      )}
      {verVentas && (
        <VentasDelTurno
          nombreCuenta={nombreCuenta}
          onCerrar={() => setVerVentas(false)}
          onFacturar={puedeFacturar ? (v) => { setVerVentas(false); setFacturando(v) } : undefined}
          onImprimir={movil ? undefined : (v) => { setVerVentas(false); setEligiendoTicket({ ticket: ticketGuardado(v), soloRegalo: false }) }}
          onTicketCambio={movil ? undefined : (v) => ticketCambio(ticketGuardado(v))}
        />
      )}

      {turno && <ModalesTurno
        que={panelTurno}
        turno={turno}
        billetes={billetesDe(config?.reglas)}
        onCerrar={() => setPanelTurno(null)}
        onCambio={(t) => {
          setPanelTurno(null)
          setTurno(t)
        }}
        onCerrado={(t) => {
          setCerradoAca(t)
          setPanelTurno(null)
          setTurno(null)
        }}
      />}
    </>
  )
  // 🔴 La prenda repetida (Bruno, 14-oct), «Validar transferencia» y el cobro: UNA sola vez, para los dos formatos.
  const modalesJSX = (
    <>
      {/* Acá, ⛔ en `modalesCambioJSX`: la vista de celular ⛔ monta ése. */}
      {pideCero && enCero && (
        <ModalVentaEnCero store={storeCaja() as MarcaErp} trabajando={enviando} onCerrar={() => setPideCero(false)}
          onRegistrar={(encargada, motivo) => { setPideCero(false); void confirmar(encargada, { motivo }) }} />
      )}
      {pidePub && enPublicidad && (
        <ModalPinYMotivo titulo="Autoriza la encargada" boton={publicidadCubre ? 'Registrar publicidad' : 'Autorizar'} store={storeCaja() as MarcaErp} trabajando={enviando} onCerrar={() => setPidePub(false)}
          onRegistrar={(encargada, motivo) => {
            setPidePub(false)
            setAutorizoPub({ encargada, motivo, firma: firmaPub })
            if (publicidadCubre) void confirmar(undefined, undefined, { encargada, motivo })
            else { setEnCobro(true); void refrescarReglas() }
          }}>
          {canjeFundas ? (
            <>
              {canjeFundas.deMas > 0 && <div>{`Acordado: ${canjePub?.fundas} fundas. Se lleva ${canjeFundas.lleva}: ${canjeFundas.deMas} de más en $0.`}</div>}
              {canjeFundas.bonificados.length > 0 && <div>{`Bonificado: ${canjeFundas.bonificados.map((i) => bor.renglones[i].variante.product_name).join(', ')}.`}</div>}
            </>
          ) : `${bor.publicidad?.persona.trim()} tiene ${plata(aFavorN ?? 0)} a favor.`}
        </ModalPinYMotivo>
      )}
      {sinStock && (
        <ModalSinStock
          faltan={sinStock.faltan}
          error={sinStock.error}
          enviando={enviando}
          onCerrar={() => setSinStock(null)}
          onAutorizar={(encargada) => { void confirmar(encargada) }}
        />
      )}
          {eligiendoRegalo && (
            <ModalRegalo
              regalo={eligiendoRegalo}
              fotoDe={(id) => precioYFoto(id).foto}
              onCerrar={() => { setEligiendoRegalo(null); enfocar() }}
              onNoQuiere={() => {
                const id = eligiendoRegalo.id
                setBor((b) => ({ ...b, regaloNo: [...(b.regaloNo ?? []), id] }))
                setEligiendoRegalo(null)
                enfocar()
              }}
              onAgregar={async (v) => {
                try {
                  const r = await elegirVariante(v)
                  if ('candidatos' in r) return 'No se encontró el producto.'
                  agregar(r.variante, r.stock)
                  setEligiendoRegalo(null)
                  enfocar()
                  return null
                } catch (e) {
                  return (e as Error).message
                }
              }}
            />
          )}
          {otraParte && (
            <VentanaBikini e={escaner} escaneada={otraParte.variante} opciones={otraParte.opciones} ocupado={pidiendoParte} onElegir={(c) => void elegirBikini(c)}
              onCerrar={() => { parteEsperando.current = null; setAviso(null); setOtraParte(null); enfocar() }} />
          )}

          {/* 🔴 La prenda repetida (Bruno, 14-oct): el foco y el Enter van a «No» — el lector que disparó dos
              veces manda su Enter acá —, y cerrar con Escape o el fondo también es «No». */}
          {pregunta && (
            <Modal
              abierto
              onCerrar={() => responder(false)}
              titulo="Este producto ya está en el pedido"
              pie={
                <>
                  <Button variant="outline" onClick={() => responder(true)}>
                    Sí, se lleva otra
                  </Button>
                  <Button variant="solid" tone="brand" onClick={() => responder(false)} data-foco>
                    No, era la misma
                  </Button>
                </>
              }
            >
              <div style={{ display: 'grid', gap: space[3] }}>
                <div style={{ fontSize: font.lg, fontWeight: weight.semibold }}>
                  {pregunta.variante.product_name} · {pregunta.variante.size_name}
                </div>
                <div>
                  Ya hay {pregunta.enPedido} en el pedido. ¿La clienta se lleva {pregunta.quedaria} iguales, o se escaneó dos veces la misma?
                </div>
                {pregunta.superaStock && <Notice tone="danger">En el local quedan {pregunta.stock.local}: casi seguro es el mismo producto.</Notice>}
              </div>
            </Modal>
          )}

          {validando && (
            <Modal abierto onCerrar={() => setValidando(null)} titulo="Validar transferencia" ancho="xl" cerrarConFondo={false}>
              <EsperaTransferencia
                venta={validando}
                reglas={reglas}
                onLlego={(v) => {
                  // «¡Listo! Venta cobrada» (Bruno 10-dic) se ve un momento; el ticket sale ya.
                  llegoTransferencia(v)
                  setTimeout(() => setValidando((x) => (x && x.id === v.id ? null : x)), 1500)
                }}
                onCambio={() => {
                  setValidando(null)
                  refrescarPendientes()
                }}
                onSeguir={() => setValidando(null)}
                onCambiarPago={volverAlCarrito}
              />
            </Modal>
          )}

          {giftTipeada && (
            <ModalPinEncargada boton="Autorizar" error={giftTipeada.error} enviando={giftTipeada.enviando} onAutorizar={(e) => { void autorizarGift(e) }} onCerrar={() => { setGiftTipeada(null); enfocar() }}>
              El número de la gift card se escribió a mano. Con la tarjeta en la mano, escaneala; si el lector no la lee, autoriza la encargada.
            </ModalPinEncargada>
          )}
          {avisoTarjetas[0] && <AvisoTarjeta tarjeta={avisoTarjetas[0]} onCerrar={() => { setAvisoTarjetas((l) => l.slice(1)); enfocar() }} />}
          {giftLeida && (
            <ModalGiftCard
              gift={giftLeida.gift}
              cargarBloqueado={dosMarcas ? 'Gift card no válida para venta mixta (Zattia - Stunned): cobralas por separado.' : bor.gift?.some((g) => !g.doc) ? 'Una gift card no se paga con otra gift card.' : bor.gift?.length ? 'Una gift card no se paga con saldo a favor.' : descuentoManual ? 'La venta tiene un descuento a mano: sacalo para cargar la gift card.' : bor.renglones.some((r) => esStunnedVariante(r.variante)) ? 'Los productos de Stunned se cobran aparte.' : null}
              onCargar={cargarGift}
              onCerrar={() => {
                setGiftLeida(null)
                enfocar()
              }}
            />
          )}
          {mostrarCobro && (
            <Modal
              abierto
              onCerrar={() => setEnCobro(false)}
              titulo="Cobro de la venta"
              ancho="xl"
              cerrarConFondo={false}
              pie={
                <>
                  <Button variant="outline" onClick={() => setEnCobro(false)}>
                    Volver
                  </Button>
                  {!movil && (
<Button
                    variant={regalo ? 'solid' : 'outline'}
                    tone={regalo ? 'brand' : undefined}
                    aria-pressed={regalo}
                    onClick={() => setRegalo((r) => !r)}
                    iconLeft={regalo ? <Icono nombre="check" /> : undefined}
                    title="Imprime el ticket y el ticket de cambio (sin precios)"
                  >
                    Regalo
                  </Button>
)}
                  <Button size="lg" tone="success" variant="solid" disabled={!puedeConfirmar} loading={enviando} onClick={() => { void confirmar() }} iconLeft={<Icono nombre="check" />}>
                    {porTransferencia ? 'Validar transferencia' : 'Finalizar venta'} {c ? plata(aValidar) : ''}
                  </Button>
                </>
              }
            >
              <div className="cobro-grid">
                {/* Izquierda: el resumen, como el de GN. */}
                <div style={{ display: 'grid', gap: space[3], alignContent: 'start', border: `1px solid ${color.line}`, borderRadius: radius.lg, padding: space[4], background: color.surface }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                    <b style={{ fontSize: font.lg, color: color.ink }}>Resumen de la venta</b>
                    <span style={{ color: color.mut, fontSize: font.sm }}>{prendas === 1 ? '1 producto' : `${prendas} productos`}</span>
                  </div>
                  <div style={{ background: color.bg, borderRadius: radius.md, padding: `${space[2]}px ${space[3]}px`, color: color.ink2, fontSize: font.sm, overflowWrap: 'anywhere' }}>
                    Cliente: {bor.email.trim() || 'Consumidor final'}
                  </div>
                  <Field label="Nota (opcional)">
                    <Input value={bor.nota ?? ''} onChange={(e) => setBor((b) => ({ ...b, nota: e.target.value }))} maxLength={300} autoComplete="off" />
                  </Field>
                  {!emailOk && (
                    <Field label="El mail está incompleto: corregilo o cobrá sin mail">
                      <CampoMail valor={bor.email} onCambio={(m) => setBor((b) => ({ ...b, email: m }))} sinMail />
                    </Field>
                  )}
                  {dosMarcas ? (
                    <ResumenDosMarcas partes={partesMarca} cobradas={partesCobro} total={c?.total ?? aPagar}
                      renglones={(linea) => grupos.filter(({ indices }) => partesMarca.find((p) => p.linea === linea)?.indices.includes(indices[0])).map(filaResumen)}
                      subtotalDe={(p) => p.indices.reduce((t, k) => t + (filas?.[k]?.importe ?? 0), 0)} />
                  ) : (
                  <div style={{ display: 'grid', gap: space[2], fontSize: font.sm }}>{grupos.map(filaResumen)}</div>
                  )}
                  {regalo && !movil && !dosMarcas && <RepartoRegalo titulo renglones={renglonesRegalo} valor={repartoRegalo} onCambio={(valor) => setRepartoElegido({ firma: firmaRegalo, valor })} />}
                  {!dosMarcas && <div style={{ borderTop: `1px solid ${color.line}`, paddingTop: space[2] }}>
                    {c ? (
                      <ResumenCobro c={c} nombreCuenta={nombreCuenta} />
                    ) : (
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: font.md }}>
                        <span>Subtotal</span>
                        <span>{aPagar != null ? plata(aPagar) : '—'}</span>
                      </div>
                    )}
                  </div>}
                </div>

                {/* Derecha: las formas de pago, con la cuenta debajo (Bruno, 5-oct). */}
                <div style={{ display: 'grid', gap: space[3], alignContent: 'start', border: `1px solid ${color.line}`, borderRadius: radius.lg, padding: space[4], background: color.surface }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: space[2], flexWrap: 'wrap' }}>
                    <div>
                      <b style={{ fontSize: font.lg, color: color.ink }}>Formas de pago</b>
                      <div style={{ color: color.mut, fontSize: font.sm }}>{varios ? 'Repartir lo que paga entre formas de pago' : 'Elegir con qué paga el total'}</div>
                    </div>
                    {!sinMedios && !dosMarcas && (
                      <Button
                        variant={varios ? 'soft' : 'outline'}
                        tone={varios ? 'brand' : 'neutral'}
                        size="sm"
                        aria-pressed={varios}
                        onClick={() => {
                          setVarios(!varios)
                          setPagos(varios ? [{ medio: null, base: '' }] : variosIniciales(pagos[0].medio))
                        }}
                      >
                        Varios pagos
                      </Button>
                    )}
                  </div>
                  {(bor.gift ?? []).map((g) => (
                    <div key={g.codigo} style={{ display: 'flex', alignItems: 'center', gap: space[2], background: color.successBg, borderRadius: radius.md, padding: `${space[2]}px ${space[3]}px`, fontSize: font.md, color: color.ink }}>
                      <span style={{ flex: 1, minWidth: 0 }}>
                        <b>{g.doc ? `Saldo a favor · ${g.nombre}` : `Gift card ${g.fin}`}</b>
                        <span style={{ color: color.mut, fontSize: font.sm }}> · saldo {plata(g.saldo)}</span>
                      </span>
                      <b style={{ fontVariantNumeric: 'tabular-nums' }}>−{plata(usos.find((x) => x.codigo === g.codigo)?.monto ?? 0)}</b>
                      <Button size="sm" variant="ghost" onClick={() => setBor((b) => ({ ...b, gift: (b.gift ?? []).filter((x) => x.codigo !== g.codigo) }))}>Sacar</Button>
                    </div>
                  ))}
                  {usos.length > 0 && <Notice tone={giftCubre ? 'success' : 'warning'}>{giftCubre ? `${giftPagos.length ? 'La gift card' : 'El saldo a favor'} cubre toda la compra.` : `Pendiente ${plata(aPagarC ?? 0)}`}</Notice>}
                  {giftCubre ? null : sinMedios ? (
                    <Notice tone="danger">Formas de pago sin cargar: correr sql/migrate-caja-medios.sql.</Notice>
                  ) : (
                    // Con «Varios pagos» las cuatro tarjetas siguen a la vista, apagadas (prototipo del 6-oct):
                    // las formas de pago se eligen en cada fila de abajo.
                    <div style={{ display: 'grid', gap: space[2] }}>
                    {hayFeria && (
                      <Notice tone="warning">
                        Hay productos en oferta. {msjOferta(reglas)}.{repartoOferta && hayResto ? ' Lo que no está en oferta se paga con cualquier forma de pago, en «Varios pagos».' : ''}
                      </Notice>
                    )}
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: space[2] }}>
                      {(() => {
                      const tarjeta = (medio: FormaCaja) => {
                        const md = medioDeForma(medio)
                        const activa = !varios && pagos[0].medio === medio
                        // Lo que dice cada tarjeta con oferta sale de la configuración (Bruno, 12-oct: «es dinámico, obvio»).
                        const modoOferta = hayFeria ? ofertaDe(reglas)[md] : null
                        const trabada = modoOferta === 'no'
                        const apagada = trabada || varios
                        // Con la oferta aparte el % ⛔ vale para todo: se aclara abajo en vez de ir al lado del nombre.
                        const conAclaracion = !!modoOferta && modoOferta !== 'descuento'
                        const cuenta = reglas?.medios ? (() => { try { return cuentaDe(medio, reglas) } catch { return 0 } })() : 0
                        // El % que se dice: el de las reglas comerciales si la Caja cobra con ellas (`pctDeMedio`), si no el de la cuenta.
                        // Si TODAS las prendas pagan el % de su campaña, ése es el que se dice; si es mixta, los dos (abajo).
                        const pctsDeCampania = items.map((x) => pctDePrenda(reglas, md, x.product_id))
                        const todasConPct = pctsDeCampania.length > 0 && pctsDeCampania.every((p) => p != null)
                        const regla = cuenta && reglas?.cuentas[cuenta] ? { ...reglas.cuentas[cuenta], descuento: todasConPct ? (pctsDeCampania[0] as number) : (pctDeMedio(md, reglas, cuenta) ?? 0) } : undefined
                        return (
                          <TarjetaMedio
                            key={medio}
                            medio={medio}
                            activa={activa}
                            apagada={apagada}
                            pct={trabada || conAclaracion ? 0 : (regla?.descuento ?? 0)}
                            monto={!trabada && totalPorMedio[medio] != null ? plata(totalPorMedio[medio]) : '—'}
                            title={trabada ? msjOferta(reglas) : varios ? 'Con «Varios pagos», la forma de pago se elige en cada pago' : undefined}
                            onElegir={() => setPagos([{ medio, base: '' }])}
                          >
                              {esCredito(medio) ? <CuotasDeForma forma={medio} pct={trabada ? 0 : (regla?.descuento ?? 0)} pctPromo={trabada ? 0 : pctVisa} /> : regla?.nombre !== nombreEnTarjeta(medio) && <span style={{ fontSize: font.xs, color: color.mut }}>{regla?.nombre ?? '—'}</span>}
                              {trabada ? (
                                <span style={{ fontSize: font.xs, color: color.warningInk, fontWeight: weight.bold }}>No aplica a productos en oferta</span>
                              ) : (
                                <>
                                  {conAclaracion && regla && regla.descuento > 0 && <span style={{ fontSize: font.xs, color: color.successInk, fontWeight: weight.semibold }}>{regla.descuento}% de descuento (sin la oferta)</span>}
                                  {(() => {
                                    const conPct = items.find((x) => 'oferta' in x && x.oferta && pctOfertaDeLinea('stunned', md, x.product_id) != null)
                                    const p = conPct ? pctOfertaDeLinea('stunned', md, conPct.product_id) : null
                                    return p != null && p !== regla?.descuento ? <span style={{ fontSize: font.xs, color: color.successInk, fontWeight: weight.semibold }}>{p}% en Stunned en oferta</span> : null
                                  })()}
                                  {(() => {
                                    const conPct = items.find((x) => pctDePrenda(reglas, md, x.product_id) != null)
                                    const p = conPct ? pctDePrenda(reglas, md, conPct.product_id) : null
                                    return conPct && p != null && p !== regla?.descuento ? <span style={{ fontSize: font.xs, color: color.successInk, fontWeight: weight.semibold }}>{p > 0 ? `${p}% en` : 'Sin descuento en'} {reglas?.pctDePrendas?.[String(conPct.product_id)]?.nombre}</span> : null
                                  })()}
                                  {modoOferta === 'recargo' && <span style={{ fontSize: font.xs, color: color.warningInk, fontWeight: weight.semibold }}>+{ofertaDe(reglas).recargo}% en productos en oferta</span>}
                                </>
                              )}
                          </TarjetaMedio>
                        )
                      }
                      return (
                        <>
                          {MEDIOS.filter((m) => !esCredito(m)).map(tarjeta)}
                      {/* 🎁 Bruno 18-dic: usar la gift card o el saldo a favor es una forma de pago más, «Gift card o DNI». */}
                      {storeCaja() === 'zattia' && !dosMarcas && !enCambio && !enFalla && !enPublicidad && (
                        <BotonGiftODni yaUsadas={(bor.gift ?? []).map((g) => g.codigo)} onUsar={(u) => setBor((b) => ({ ...b, gift: [...(b.gift ?? []), u] }))} />
                      )}
                          <FilaCredito pctPromo={pctVisa}>{FORMAS_CREDITO.map(tarjeta)}</FilaCredito>
                        </>
                      )
                      })()}
                    </div>
                    {varios &&
                      (repartoOferta ? (
                        <>
                          <VariosPagos
                            titulo="La oferta"
                            pagos={pagosOferta}
                            setPagos={(p) => setPagos([...p, ...pagosResto])}
                            montos={pagosC?.slice(0, pagosOferta.length).map((p) => p.monto) ?? null}
                            subtotal={subFeria}
                            aBase={aBaseOferta}
                            medios={mediosAparte}
                            minimo={1}
                          />
                          {hayResto && (
                            <VariosPagos
                              titulo="El resto"
                              pagos={pagosResto}
                              setPagos={(p) => setPagos([...pagosOferta, ...p])}
                              montos={pagosC?.slice(pagosOferta.length).map((p) => p.monto) ?? null}
                              subtotal={filasC ? Math.round((subtotal(filasC) - subFeria) * 100) / 100 : null}
                              aBase={aBase}
                              medios={MEDIOS}
                              minimo={1}
                            />
                          )}
                        </>
                      ) : (
                        <VariosPagos pagos={pagos} setPagos={setPagos} montos={pagosC?.map((p) => p.monto) ?? null} subtotal={filasC ? subtotal(filasC) : null} aBase={aBase} medios={mediosConOferta} />
                      ))}
                    </div>
                  )}

                  {!sinMedios && preguntaCuotas && (
                    <div style={{ display: 'grid', gap: space[2] }}>
                      {preguntaCuotas && <SiNo pregunta="¿En 6 cuotas?" valor={seisCuotas} onCambio={setSeisCuotas} />}
                    </div>
                  )}

                  {porTransferencia && <DeteccionTransferencias admin={false} />}
                  {elCobro.error && <Notice tone="warning">{elCobro.error}</Notice>}

                  {c && enEfectivo > 0 && (
                    <div style={{ display: 'flex', gap: space[4], alignItems: 'end', flexWrap: 'wrap', background: color.bg, borderRadius: radius.lg, padding: space[3] }}>
                      <Field label={`Paga con (efectivo: ${plata(enEfectivo)})`}>
                        <Input inputMode="decimal" autoComplete="off" value={pagaCon} onChange={(e) => setPagaCon(e.target.value)} placeholder="$" style={{ fontSize: font.xl, fontWeight: weight.bold, height: 46, width: 180 }} />
                      </Field>
                      {/* Atajos del billete con que paga: sólo escriben el «Paga con», el vuelto lo saca la cuenta de siempre. */}
                      <div style={{ display: 'flex', gap: space[1.5], flexWrap: 'wrap' }}>
                        <Button size="sm" variant="outline" onClick={() => setPagaCon(aTexto(enEfectivo))}>
                          Justo
                        </Button>
                        {billetesRapidos(enEfectivo).map((b) => (
                          <Button key={b} size="sm" variant="outline" onClick={() => setPagaCon(aTexto(b))}>
                            {plata(b)}
                          </Button>
                        ))}
                      </div>
                      {vuelto != null && (
                        <div style={{ fontSize: font['3xl'], fontWeight: weight.heavy, fontVariantNumeric: 'tabular-nums', color: vuelto < 0 ? color.danger : color.successInk }}>
                          {vuelto < 0 ? `Faltan ${plata(-vuelto)}` : `Vuelto ${plata(vuelto)}`}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </Modal>
          )}
    </>
  )
  const buscadorJSX = (
    <>
              {/* 🔴 Sin <form>: el Enter del lector lo toma el campo. Con un form, el botón «Agregar» en
                  `loading` (deshabilitado) hacía que el navegador IGNORE el Enter, y el segundo escaneo
                  quedaba escrito sin entrar (visto en prod, 4-oct). */}
              <div style={{ display: 'flex', gap: space[2] }}>
                <label className="pos-buscar">
                <Icono nombre="lupa" size={20} />
                <Input
                  ref={scanRef}
                  autoFocus
                  value={codigo}
                  onChange={(e) => {
                    anotarTecla(e.target.value)
                    setCodigo(e.target.value)
                  }}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter') return
                    e.preventDefault()
                    // Con la lista de ESTE texto a la vista y un solo producto, el Enter abre «Elegir
                    // variante». Si no (el lector, o la lista todavía ⛔ llegó), busca por código primero.
                    const una = sugeridas && sugeridas.q === codigo.trim() && sugeridas.conStock.length === 1 && !sugeridas.sinStock.length && !sugeridas.masCon
                    if (una) elegirProducto(sugeridas.conStock[0])
                    else escanear(codigo)
                  }}
                  placeholder={movil ? 'Nombre o código del producto' : 'Código de barras, SKU o nombre y talle'}
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  aria-label="Código de barras, SKU o nombre y talle"
                  className="pos-scan"
                  style={{ fontSize: 17, width: '100%', height: 52, paddingLeft: 44, borderRadius: radius.xl }}
                />
                </label>
                <Button tone="brand" variant="solid" onClick={() => escanear(codigo)} loading={buscando > 0} style={{ height: 52 }}>
                  Agregar
                </Button>
              </div>
              {aviso && (
                <div style={{ marginTop: space[3] }}>
                  <Notice tone={aviso.tono}>
                    {aviso.texto}
                    {/* Devuelve otra cosa que la del CB (Bruno 24-dic): seguir como cambio común. El CB se cancela al registrar, ⛔ acá. */}
                    {enCambio && cambio.retiro && cambio.otraCosa && (
                      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: space[3], marginTop: space[2] }}>
                        <Button variant="solid" tone="brand" onClick={() => { if (cambio.venta?.fueraDePlazo) { cambio.setError(null); setPidePinCB(true) } else seguirComoComun() }}>Seguir como cambio común</Button>
                        <span>El CB-{cambio.retiro.numero} se cancela al registrar el cambio.</span>
                      </div>
                    )}
                  </Notice>
                </div>
              )}
              {/* Sin lista a la vista: qué se puede hacer acá (prototipo del 5-oct). */}
              {!movil && !(sugeridas && sugeridas.q === codigo.trim()) && !candidatos && !aviso && (
                <div style={{ display: 'grid', justifyItems: 'center', textAlign: 'center', gap: space[1.5], padding: `${space[6]}px ${space[4]}px ${space[5]}px`, color: color.mut, fontSize: font.base }}>
                  {/* El lector de códigos (el ícono del prototipo; el kit ⛔ lo tiene). */}
                  <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ color: color.mut2 }}>
                    <path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M7 8v8M11 8v8M14 8v8M17 8v8" />
                  </svg>
                  <strong style={{ color: color.ink2, fontSize: font.lg }}>Escanear la etiqueta o escribir el nombre</strong>
                  <span>La lista aparece sola desde 2 letras. Con el lector, Enter agrega.</span>
                </div>
              )}
              {sugeridas && sugeridas.q === codigo.trim() && !candidatos && (
                <GrillaProductos
                  feria={feriaIds}
                  con={sugeridas.conStock}
                  masCon={sugeridas.masCon}
                  sin={sugeridas.sinStock}
                  masSin={sugeridas.masSin}
                  verSin={verSinStock}
                  onVerSin={() => setVerSinStock(true)}
                  precioYFoto={precioYFoto}
                  onElegir={elegirProducto}
                />
              )}
              {eligiendo && (
                <ElegirVariante
                  producto={eligiendo}
                  precio={precioYFoto(eligiendo.product_id, eligiendo.variantes?.[0]?.sku).precio}
                  fotoDe={fotoDe}
                  colorDe={colorDe}
                  feria={feriaIds.has(Number(eligiendo.product_id))}
                  onElegir={elegirCandidato}
                  onCerrar={() => {
                    setEligiendo(null)
                    enfocar()
                  }}
                />
              )}
              {candidatos && (
                <ListaPrendas
                  grilla
                  titulo="Ese código es de varios productos: elegí cuál."
                  con={candidatos.lista}
                  masCon={candidatos.mas}
                  sin={[]}
                  masSin={0}
                  verSin={false}
                  onVerSin={() => {}}
                  precioYFoto={precioYFoto}
                  onElegir={elegirCandidato}
                />
              )}
              {!enCambio && !enFalla && !enPublicidad && <PendienteDeExhibicion ex={exhibicion} productos={datos?.allProductos ?? SIN_PRODUCTOS} fotoDe={fotoDe} onCerrar={enfocar} />}
    </>
  )
  const renglonesJSX = (
    <>
              {bor.renglones.length === 0 ? (
                <div style={{ padding: `${space[6]}px 0`, textAlign: 'center', color: color.mut, fontSize: font.base }}>Pedido vacío: escanear o buscar un producto.</div>
              ) : (
                grupos.map(({ indices, bikini }) => {
                  if (bikini) {
                    const partes = indices.map((j) => bor.renglones[j])
                    return (
                      <FilaBikini
                        key={`k${bikini.variant_id}`}
                        nombre={bikini.nombre ?? partes[0].variante.product_name}
                        partes={partes}
                        precio={bikini.precio}
                        importe={importeDe(indices)}
                        promos={promosDe(indices)}
                        rebaja={rebajaDeBikini(partes)}
                        tactil={movil}
                        onCantidad={(n) => (n <= 0 ? sacarRenglon(indices[0]) : cambiarRenglon(indices[0], { cantidad: n }))}
                        onRebaja={(rb) => rebajarBikini(indices, rb)}
                        onSacar={() => sacarRenglon(indices[0])}
                        avisos={partes.map((p) => avisoWeb(p.variante, p.stock, p.cantidad))}
                        mirandoWeb={!pedidosWeb && !errPedidos}
                      />
                    )
                  }
                  const i = indices[0]
                  const r = bor.renglones[i]
                  if (r.gift) return <FilaGiftCard key={r.gift} r={r} onSacar={() => sacarRenglon(i)} />
                  return (
                  <FilaRenglon
                    key={claveDe(r.variante)}
                    r={r}
                    feria={feriaIds.has(Number(r.variante.product_id))}
                    tactil={movil}
                    cargandoPrecios={!datos || !tnIdx || !tnIdxStunned}
                    onCantidad={(n) => (n <= 0 ? sacarRenglon(i) : cambiarRenglon(i, { cantidad: n }))}
                    onPrecio={(p) => cambiarRenglon(i, { precio: p })}
                    onRebaja={(rb) => cambiarRenglon(i, { rebaja: rb })}
                    exhibido={llevaExhibido(r) ? <BotonExhibido marcado={!!r.exhibido} tactil={movil} onCambio={(si) => cambiarRenglon(i, { exhibido: si })} /> : null}
                    importe={filas?.[i]?.importe ?? null}
                    promos={(conPromo.items[i] as { promos?: string[] } | undefined)?.promos ?? null}
                    onSacar={() => sacarRenglon(i)}
                    avisoWeb={avisoWeb(r.variante, r.stock, r.cantidad)}
                    mirandoWeb={!pedidosWeb && !errPedidos}
                  />
                  )
                })
              )}
              {giftPagos.length > 0 && !enCobro && (
                <div style={{ marginTop: space[2] }}>
                  <Notice tone="success">Paga con gift card {plata(usadoGift)}. {giftCubre ? 'Cubre toda la compra.' : `Pendiente ${plata(aPagarC ?? 0)}`}</Notice>
                </div>
              )}
    </>
  )
  const modalesCambioJSX = (
    <>
      {verVentaOriginal && <ModalVentaOriginal store={storeCaja() as MarcaErp} c={cambio} e={escaner} onCerrar={() => { setVerVentaOriginal(false); enfocar() }} onRetiro={() => { setVerVentaOriginal(false); setPasoCambio(1); enfocar() }} />}
      {pidePinCB && (
        <ModalEncargada c={cambio} porque={`La venta ${cambio.origen ? numeroDeOrigen(cambio.origen) : ''} pasó los 30 días para el cambio.`}
          onCerrar={() => { setPidePinCB(false); cambio.setEncargada({ persona: '', pin: '' }); cambio.setError(null) }} onListo={seguirComoComun} />
      )}
      {pidePin && (
        <ModalEncargada
          c={cambio}
          onCerrar={() => { setPidePin(false); cambio.setError(null) }}
          onListo={() => { setPidePin(false); cambio.setError(null); setPasoCambio(2); enfocar() }}
        />
      )}
      {cobrandoCambio && <ModalCobroCambio c={cambio} nombreCuenta={nombreCuenta} onCerrar={() => setCobrandoCambio(false)} />}
      <VentanaCambio c={cambio} e={{ ...escaner, error: escaner.error ?? cambio.error }} onListo={() => { setAviso(null); enfocar() }} />
    </>
  )

  // ── Vista de CELULAR (Bruno, 27-oct): lo mismo, en una columna. Arriba una fila, en el medio buscar y el pedido,
  // abajo el total y «Continuar al cobro». El cobro, «Validar transferencia», la prenda repetida y los turnos son
  // los MISMOS diálogos de la PC (`Modal`): ⛔ se reescribe plata. ⛔ Imprime nada: el ticket va por mail.
  if (movil) {
    const opcion = (texto: string, accion: () => void, peligro = false) => (
      <Button
        key={texto}
        variant="outline"
        tone={peligro ? 'danger' : undefined}
        size="lg"
        fullWidth
        onClick={() => {
          setMenuMovil(false)
          accion()
        }}
      >
        {texto}
      </Button>
    )
    return (
      <ModalVarianteContext.Provider value="pos">
        <style>{`
          .pm { height: 100dvh; display: flex; flex-direction: column; background: var(--mo-canvas); }
          .pm-top { display: flex; align-items: center; gap: ${space[2]}px; min-height: 56px; padding: ${space[2]}px max(${space[3]}px, env(safe-area-inset-right, 0px)) ${space[2]}px max(${space[3]}px, env(safe-area-inset-left, 0px)); padding-top: max(${space[2]}px, env(safe-area-inset-top, 0px)); background: ${color.sideBg}; color: ${color.sideInk}; flex: none; }
          .pm-ic { width: 44px; height: 44px; border-radius: ${radius.lg}px; border: 1px solid ${color.sideLine}; background: transparent; color: ${color.sideInk}; display: grid; place-items: center; flex: none; cursor: pointer; padding: 0; }
          .pm-gn { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; color: ${color.sideInk2}; white-space: nowrap; flex: none; }
          .pm-gn::before { content: ""; width: 9px; height: 9px; border-radius: 50%; background: #17b26a; }
          .pm-gn.off::before { background: var(--mo-warning-solid); }
          .pm-scroll { flex: 1; min-height: 0; overflow-y: auto; display: grid; gap: ${space[3]}px; align-content: start; padding: ${space[3]}px max(${space[3]}px, env(safe-area-inset-right, 0px)) ${space[3]}px max(${space[3]}px, env(safe-area-inset-left, 0px)); }
          .pm-barra { flex: none; display: flex; align-items: center; gap: ${space[3]}px; background: ${color.surface}; border-top: 1px solid ${color.line}; padding: ${space[2]}px max(${space[3]}px, env(safe-area-inset-right, 0px)) max(${space[2]}px, env(safe-area-inset-bottom, 0px)) max(${space[3]}px, env(safe-area-inset-left, 0px)); }
        `}</style>
        <div className="pm">
          <header className="pm-top">
            <IrA href="/caja" className="pm-ic" aria-label="Volver" title="Volver" style={{ height: 44 }}>
              <Icono nombre="atras" size={22} />
            </IrA>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flex: 1, minWidth: 0, fontWeight: weight.bold, fontSize: font.md }}>
              <b style={{ width: 28, height: 28, borderRadius: radius.pill, background: MARCA_CAJA.acento, color: MARCA_CAJA.acentoBg, display: 'grid', placeItems: 'center', fontSize: font.sm, flex: 'none' }}>{MARCA_CAJA.nombre[0]}</b>
              <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>Caja {MARCA_CAJA.nombre}</span>
            </span>
            <span className={`pm-gn${gnOk ? '' : ' off'}`} title={gnPorque} role="status">
              {enEvento ? (gnOk ? 'Conectado' : 'Sin conexión') : gnOk ? sistema : `${sistema} sin respuesta`}
            </span>
            <button type="button" className="pm-ic" onClick={() => setMenuMovil(true)} aria-label="Más opciones" title="Más opciones" style={{ height: 44 }}>
              <Icono nombre="puntos" size={22} />
            </button>
          </header>

          {modalesTurnoJSX}

          {/* La franja de pedidos web sin armar queda fija (Bruno: está bien así). */}
          <div style={{ flex: 'none' }}>
            <PedidosWebSinArmar datos={pedidosWeb} error={errPedidos} />
          </div>

          <div className="pm-scroll">
            {mirarJSX}
            {esperasJSX}
            {avisoPrecioLocalJSX}
            {avisoSinLlegarJSX}
            {ultimaJSX}
            {modalesJSX}
            {enFalla && <BandaFalla onSalir={() => void salirDeFalla()} trabajando={registrandoFalla} />}
            {enPublicidad && bor.publicidad && <BandaPublicidad p={bor.publicidad} onCambio={(p) => setBor((b) => ({ ...b, publicidad: p }))} onSalir={salirDePublicidad} trabajando={enviando} canjeLleva={canjeLleva} fundas={canjeFundas} />}
            <div>{buscadorJSX}</div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: space[2] }}>
              <h2 style={{ margin: 0, fontSize: font.lg, fontWeight: weight.bold, color: color.ink }}>{`Pedido · ${prendas === 1 ? '1 producto' : `${prendas} productos`}`}</h2>
              <Button size="sm" variant="ghost" onClick={vaciar} disabled={bor.renglones.length === 0} style={{ height: 44 }}>
                Vaciar pedido
              </Button>
            </div>
            <Card style={{ padding: `0 ${space[3]}px` }}>
              {enFalla ? <RenglonesFalla renglones={bor.renglones} onCantidad={(i, n) => cambiarRenglon(i, { cantidad: n })} onSacar={sacarRenglon} trabajando={registrandoFalla} /> : renglonesJSX}
            </Card>
            {enFalla && errorFalla && <Notice tone="danger">{errorFalla}</Notice>}
            {!enFalla && sinPrecio && <Notice tone="warning">Producto sin precio: escribirlo en el renglón.</Notice>}
            {enFalla ? (
              <span style={{ color: color.mut, fontSize: font.sm }}>Sin mail, sin descuento y sin forma de pago: no se cobra.</span>
            ) : (
            <Card style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: space[2], padding: space[3] }}>
              <Field label="Mail para el ticket (opcional)">
                <CampoMail valor={bor.email} onCambio={(m) => setBor((b) => ({ ...b, email: m }))} />
              </Field>
              {enPublicidad ? (
                <>
                <LineasPublicidad persona={bor.publicidad?.persona ?? ''} usado={usadoPublicidad} sobra={sobraPublicidad} />
                {canjeFundas && <AparteDelCanje otros={canjeFundas.otros.map((i) => ({ i, nombre: bor.renglones[i].variante.product_name, importe: filas![i].importe, bonificar: !!bor.renglones[i].bonificar }))} onBonificar={(i, si) => cambiarRenglon(i, { bonificar: si })} trabajando={enviando} />}
                </>
              ) : (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: space[2], flexWrap: 'wrap' }}>
                <span style={{ color: color.mut }}>Descuento</span>
                {dosMarcas ? <span style={{ color: color.mut, fontSize: font.sm }}>No válido para venta mixta (Zattia - Stunned)</span> : <CampoRebaja valor={descuentoManual} onCambio={(rb) => setBor((b) => ({ ...b, descuentoVenta: rb }))} />}
              </div>
              )}
              {!enPublicidad && !descuentoManual && conPromo.venta && (
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: space[2], fontSize: font.sm }}>
                  <Badge tone="success">{conPromo.venta.nombre}</Badge>
                  <b style={{ color: color.successInk, fontVariantNumeric: 'tabular-nums' }}>−{plata(conPromo.venta.pesos)}</b>
                </div>
              )}
              {regaloPendiente && <Notice tone="success">{regaloPendiente.nombre}: elige cuál al tocar «Continuar al cobro».</Notice>}
            </Card>
            )}
          </div>

          <div className="pm-barra">
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: font.sm, color: color.mut }}>{prendas === 0 ? 'Sin productos' : prendas === 1 ? '1 producto' : `${prendas} productos`}</div>
              <div style={{ fontSize: font['2xl'], fontWeight: weight.heavy, color: color.brand, fontVariantNumeric: 'tabular-nums', lineHeight: 1.1 }}>
                {enFalla || bor.renglones.length === 0 ? plata(0) : mostrarCobro && c ? plata(aCobrar) : aPagarC != null ? plata(aPagarC) : '—'}
              </div>
            </div>
            {enFalla ? (
              <Button size="lg" tone="danger" variant="solid" disabled={bor.renglones.length === 0 || registrandoFalla || soloMirar} onClick={() => void registrarFalla()} style={{ height: 52 }}>
                {registrandoFalla ? 'Registrando…' : 'Registrar falla'}
              </Button>
            ) : publicidadCubre ? (
              <Button size="lg" tone="success" variant="solid" disabled={!puedeRegistrarPublicidad} onClick={() => void confirmar()} style={{ height: 52 }}>
                {enviando ? 'Registrando…' : 'Registrar publicidad'}
              </Button>
            ) : enCero ? (
              <Button size="lg" tone="success" variant="solid" disabled={!puedeRegistrarCero} onClick={() => setPideCero(true)} style={{ height: 52 }}>
                {enviando ? 'Registrando…' : 'Registrar venta en $0'}
              </Button>
            ) : (
            <Button size="lg" tone="success" variant="solid" disabled={!puedeCobrar} onClick={abrirCobro} style={{ height: 52 }}>
              Continuar al cobro
            </Button>
            )}
          </div>
        </div>

        <Modal abierto={menuMovil} onCerrar={() => setMenuMovil(false)} titulo={`Caja ${MARCA_CAJA.nombre}`}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: space[2] }}>
            {opcion('Ventas', () => setVerVentas(true))}
            {puedeFalla && !enPublicidad && opcion(enFalla ? 'Salir de falla' : 'Falla', () => (enFalla ? void salirDeFalla() : entrarAFalla()))}
            {!enFalla && !dosMarcas && opcion(enPublicidad ? 'Salir de publicidad' : 'Publicidad', () => (enPublicidad ? salirDePublicidad() : entrarAPublicidad()))}
            {!soloMirar && opcion('Contar billetes', () => setPanelTurno('contar'))}
            {!soloMirar && opcion('+ Ingreso', () => setPanelTurno('ingreso'))}
            {!soloMirar && opcion('+ Salida', () => setPanelTurno('salida'))}
            {opcion(conSonido ? 'Con sonido' : 'Sin sonido', () => cambiarSonido(!conSonido))}
            {!soloMirar && opcion('Cerrar caja', () => setPanelTurno('cerrar'), true)}
          </div>
        </Modal>
      </ModalVarianteContext.Provider>
    )
  }

  return (
    // 🔑 Todos los diálogos que se abren desde el POS —también los del turno y la calculadora, que se arman
    // en otros archivos— toman el aspecto de la Caja (`Modal` con `variante="pos"`, opt-in).
    <ModalVarianteContext.Provider value="pos">
    <div style={{ minHeight: '100vh', background: 'var(--mo-canvas)' }}>
      {/* La izquierda se estira; la derecha (el pedido) queda fija a la vista, con el total siempre abajo.
          En el teléfono, una abajo de la otra. La cabecera mide 56 px: el pedido se calcula contra eso. */}
      <style>{`
        .pos-top { display: flex; align-items: center; flex-wrap: wrap; gap: ${space[2]}px ${space[3]}px; min-height: 56px; padding: ${space[2]}px ${space[4]}px; background: ${color.sideBg}; color: ${color.sideInk}; }
        .pos-top .pos-tbtn { height: 36px; padding: 0 ${space[3]}px; border-radius: ${radius.md}px; border: 1px solid ${color.sideLine}; background: transparent; color: ${color.sideInk}; font-size: ${font.base}px; font-weight: ${weight.semibold}; white-space: nowrap; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: ${space[2]}px; }
        .pos-top .pos-tbtn:hover { background: ${color.sideHover}; }
        .pos-top .pos-tbtn.icono { width: 36px; padding: 0; }
        .pos-top .pos-tbtn[aria-pressed="true"] { color: ${color.sideAccent}; border-color: ${color.sideAccent}; }
        .pos-top .pos-tbtn.peligro { color: ${color.dangerBorder}; border-color: ${color.dangerBorder}; }
        .pos-gn { display: inline-flex; align-items: center; gap: 7px; font-size: 12.5px; color: ${color.sideInk2}; white-space: nowrap; }
        .pos-gn::before { content: ""; width: 8px; height: 8px; border-radius: 50%; background: #17b26a; box-shadow: 0 0 0 3px rgba(23,178,106,.22); }
        .pos-gn.off::before { background: var(--mo-warning-solid); box-shadow: 0 0 0 3px rgba(220,104,3,.25); }
        .pos-grid { display: grid; grid-template-columns: minmax(0, 1fr) 400px; gap: ${space[4]}px; padding: ${space[4]}px; align-items: start; }
        .pos-scan { border: 1.5px solid ${color.line2} !important; }
        .pos-scan:focus { border-color: ${color.brandSolid} !important; box-shadow: 0 0 0 4px ${color.brandRing} !important; }
        .pos-alt { font-size: ${font.xs}px; font-weight: ${weight.semibold}; background: rgba(255,255,255,.22); border-radius: 5px; padding: 1px 6px; margin-left: ${space[1]}px; }
        .pos-der { position: sticky; top: ${space[4]}px; max-height: calc(100vh - var(--pos-arriba, 56px) - ${2 * space[4]}px); display: flex; flex-direction: column; min-height: 0; }
        .pos-renglones { flex: 1; min-height: 0; overflow: auto; }
        .caja-tarjeta { transition: border-color .12s, box-shadow .12s; }
        .caja-tarjeta:hover, .caja-tarjeta:focus-visible { border-color: ${color.brandBorder} !important; box-shadow: ${shadow.md}; }
        .caja-fila-credito { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: ${space[2]}px; }
        .caja-tarjeta:nth-child(3):has(+ .caja-credito) { grid-column: 1 / -1; }
        .caja-tarjetas-info { width: 100%; border-collapse: collapse; font-size: ${font.base}px; color: ${color.ink}; }
        .caja-tarjetas-info td { padding: 5px 6px; border-top: 1px solid ${color.line}; }
        .caja-tarjetas-info tr:first-child td { border-top: 0; }
        .caja-tarjetas-info td:nth-child(n+3) { white-space: nowrap; }
        .caja-tarjetas-info td:nth-child(3) { font-weight: ${weight.semibold}; }
        .caja-tarjetas-info b { color: ${color.successInk}; }
        @media (max-width: 700px) {
          .caja-tarjetas-info td:nth-child(2) { max-width: 92px; }
          .caja-fila-credito > .caja-tarjeta { flex-direction: column; align-items: flex-start !important; gap: ${space[2]}px !important; }
          .caja-fila-credito > .caja-tarjeta > span:nth-child(2) { flex: 1 1 auto !important; align-content: start; }
        }
        .caja-sacar:hover { background: ${color.dangerBg} !important; color: ${color.danger} !important; }
        .pos-buscar { position: relative; flex: 1; min-width: 0; }
        .pos-buscar svg { position: absolute; left: 14px; top: 50%; transform: translateY(-50%); color: ${color.mut}; pointer-events: none; }
        .cobro-grid { display: grid; grid-template-columns: minmax(260px, 340px) minmax(0, 1fr); gap: ${space[4]}px; }
        @media (max-width: 1100px) { .pos-grid { grid-template-columns: minmax(0, 1fr) 350px; } .pos-turno { display: none; } }
        @media (max-width: 900px) { .cobro-grid { grid-template-columns: 1fr; } }
        @media (max-width: 860px) { .pos-grid { grid-template-columns: 1fr; } .pos-der { position: static; max-height: none; } }
      `}</style>
      {/* El PUESTO (29-oct): la caja del local o la del evento (components/caja/FranjaPuesto.tsx). */}
      <FranjaPuesto config={config} />
      <header className="pos-top">
        <IrA href="/caja" className="pos-tbtn icono" aria-label="Volver" title="Volver" style={{ height: 36 }}>
          <Icono nombre="atras" size={18} />
        </IrA>
        {/* El chip de la marca (prototipo del 5-oct): sale de la configuración (`lib/caja/marca.ts`). */}
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, height: 28, padding: '0 11px 0 5px', borderRadius: radius.pill, background: MARCA_CAJA.acentoBg, color: MARCA_CAJA.acento, fontWeight: weight.bold, fontSize: font.base, whiteSpace: 'nowrap' }}>
          <b style={{ width: 19, height: 19, borderRadius: radius.pill, background: MARCA_CAJA.acento, color: MARCA_CAJA.acentoBg, display: 'grid', placeItems: 'center', fontSize: font.xs }}>{MARCA_CAJA.nombre[0]}</b>
          Caja {MARCA_CAJA.nombre}
        </span>
        <span className="pos-turno" style={{ fontSize: font.base, color: color.sideInk2, whiteSpace: 'nowrap' }}>
          {turno ? `caja abierta desde ${horaAr(turno.abierto_en)} · ${turno.abierto_por ?? ''}` : 'sin caja abierta'}{soloMirar ? ' · vista previa' : ''}
        </span>
        <span className={`pos-gn${gnOk ? '' : ' off'}`} title={gnPorque} role="status">
          {enEvento ? (gnOk ? 'Conectado' : 'Sin conexión') : gnOk ? sistema : `${sistema} sin respuesta`}
        </span>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: space[2], flexWrap: 'wrap', alignItems: 'center' }}>
          <button
            type="button"
            className="pos-tbtn icono"
            onClick={() => cambiarSonido(!conSonido)}
            aria-pressed={conSonido}
            aria-label={conSonido ? 'Con sonido' : 'Sin sonido'}
            title={conSonido ? 'Con sonido' : 'Sin sonido'}
            style={{ height: 36 }}
          >
            <Icono nombre={conSonido ? 'sonido' : 'silencio'} size={18} />
          </button>
          {/* El cambio en el POS (Bruno, 27-oct): con alguna línea de esta Caja vendiendo por el ERP (`erp_lineas`, su corte). */}
          {(config?.erp_lineas?.length ?? 0) > 0 && (
            <button type="button" className="pos-tbtn" onClick={() => (enCambio ? salirDelCambio() : (cambio.setError(null), setEnCambio(true)))} aria-pressed={enCambio} disabled={enFalla || enPublicidad} style={{ height: 36 }}>
              ⇄ Cambios
            </button>
          )}
          {/* La Falla del POS (Bruno, 25-nov): un estado de la venta, como el Cambio. */}
          {puedeFalla && (
            <button type="button" className="pos-tbtn" onClick={() => (enFalla ? void salirDeFalla() : entrarAFalla())} aria-pressed={enFalla} disabled={enCambio || enPublicidad || registrandoFalla} style={{ height: 36 }}>
              Falla
            </button>
          )}
          {/* «Publicidad» (Bruno, 25-nov; ⛔ «Canje»): la persona y lo que tiene a favor, descontado del total. */}
          <button type="button" className="pos-tbtn" onClick={() => (enPublicidad ? salirDePublicidad() : entrarAPublicidad())} aria-pressed={enPublicidad} disabled={enCambio || enFalla || enviando || dosMarcas} style={{ height: 36 }}>
            Publicidad
          </button>
          {puedeImprimirRapido && (
            <button type="button" className="pos-tbtn" onClick={() => setImprimiendoRapido(true)} title="Imprimir etiquetas" style={{ height: 36 }}>
              <Icono nombre="impresora" size={16} /> Impresión rápida <span className="pos-alt">Alt+I</span>
            </button>
          )}
          <button
            type="button"
            className="pos-tbtn"
            onClick={actualizarProductos}
            disabled={actualizandoProductos}
            title={errorActualizar ? `No se pudo actualizar: ${errorActualizar}` : 'Trae los productos y precios cargados hoy en Gestión Nube'}
            style={{ height: 36 }}
          >
            {actualizandoProductos ? 'Actualizando…' : errorActualizar ? 'Actualizar productos ⚠' : 'Actualizar productos'}
          </button>
          <button type="button" className="pos-tbtn" onClick={() => setVerVentas(true)} style={{ height: 36 }}>
            Ventas
          </button>
          {!soloMirar && (
            <>
          <button type="button" className="pos-tbtn" onClick={() => setPanelTurno('contar')} style={{ height: 36 }}>
            Contar billetes
          </button>
          <button type="button" className="pos-tbtn" onClick={() => setPanelTurno('salida')} style={{ height: 36 }}>
            + Salida
          </button>
          <button type="button" className="pos-tbtn" onClick={() => setPanelTurno('ingreso')} style={{ height: 36 }}>
            + Ingreso
          </button>
          <button type="button" className="pos-tbtn peligro" onClick={() => setPanelTurno('cerrar')} style={{ height: 36 }}>
            Cerrar caja
          </button>
            </>
          )}
        </div>
      </header>
      {imprimiendoRapido && <ImpresionRapida datos={datos} fotoDe={fotoDe} onCerrar={() => { setImprimiendoRapido(false); enfocar() }} />}

      {modalesTurnoJSX}

      {enFalla && <BandaFalla onSalir={() => void salirDeFalla()} trabajando={registrandoFalla} />}
      {enPublicidad && bor.publicidad && <BandaPublicidad p={bor.publicidad} onCambio={(p) => setBor((b) => ({ ...b, publicidad: p }))} onSalir={salirDePublicidad} trabajando={enviando} canjeLleva={canjeLleva} fundas={canjeFundas} />}
      {enCambio && (
        <BandaCambio paso={pasoCambio} c={cambio} onBuscar={() => setVerVentaOriginal(true)} onSiguiente={siguienteDelCambio} onVolver={() => setPasoCambio(1)} onSalir={salirDelCambio} />
      )}
      <div className="pos-grid" ref={setGrilla}>
        <div style={{ display: 'grid', gap: space[3], minWidth: 0 }}>
          {mirarJSX}
          {esperasJSX}
          {avisoPrecioLocalJSX}
          {avisoSinLlegarJSX}
          <PedidosWebSinArmar datos={pedidosWeb} error={errPedidos} />

          {ultimaJSX}

          {modalesJSX}
          {modalesCambioJSX}
          <SectionCard title={enCambio ? (pasoCambio === 1 ? 'Lo que devuelve' : 'Lo que se lleva') : enFalla ? 'Productos con falla' : 'Escanear o buscar'} actions={<span style={{ fontSize: font.sm, color: color.mut }}>Variantes: ↑/↓ y Enter</span>}>
            {buscadorJSX}
          </SectionCard>
        </div>

        <div className="pos-der">
          {enCambio ? (
            <PedidoCambio
              paso={pasoCambio}
              c={cambio}
              onCobro={() => setCobrandoCambio(true)}
              puedeCobrar={cambioListoParaCobrar}
              fotoDe={(productId, sku) => fotoDe({ product_id: productId, sku } as Variante)}
              precioDe={(v) => precioDeProducto(v.product_id, v.sku)?.precio ?? null}
              avisoWeb={avisoWeb}
              mirandoWeb={!pedidosWeb && !errPedidos}
            />
          ) : enFalla ? (
            <PedidoFalla
              renglones={bor.renglones}
              onCantidad={(i, n) => cambiarRenglon(i, { cantidad: n })}
              onSacar={sacarRenglon}
              onVaciar={vaciar}
              onRegistrar={() => void registrarFalla()}
              trabajando={registrandoFalla}
              bloqueado={soloMirar}
              error={errorFalla}
            />
          ) : (
          <>
          {/* El pedido (prototipo del 5-oct): los renglones se desplazan y el pie —mail, total y «Continuar al
              cobro»— queda siempre a la vista. */}
          <Card style={{ padding: 0, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: space[3], padding: `${space[3]}px ${space[4]}px`, borderBottom: `1px solid ${color.line}` }}>
              <h2 style={{ margin: 0, fontSize: font.lg, fontWeight: weight.bold, color: color.ink }}>{`Pedido · ${prendas === 1 ? '1 producto' : `${prendas} productos`}`}</h2>
              <Button size="sm" variant="ghost" onClick={vaciar} disabled={bor.renglones.length === 0}>
                Vaciar pedido
              </Button>
            </div>
            <div className="pos-renglones" style={{ padding: `0 ${space[4]}px` }}>
              {renglonesJSX}
            </div>
            {/* El pie SIEMPRE a la vista (prototipo del 6-oct): con el pedido vacío, TOTAL $0 y el cobro apagado. */}
            <div style={{ flexShrink: 0, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: space[2], padding: `${space[3]}px ${space[4]}px ${space[4]}px`, borderTop: `1px solid ${color.line}`, background: color.bg }}>
                <Field label="Mail para el ticket (opcional)">
                  <CampoMail valor={bor.email} onCambio={(m) => setBor((b) => ({ ...b, email: m }))} />
                </Field>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: font.md, color: color.ink2 }}>
                  <span>Subtotal</span>
                  <b style={{ fontVariantNumeric: 'tabular-nums' }}>{bor.renglones.length === 0 ? plata(0) : subtotalFilas != null ? plata(subtotalFilas) : '—'}</b>
                </div>
                {enPublicidad ? (
                  <>
                <LineasPublicidad persona={bor.publicidad?.persona ?? ''} usado={usadoPublicidad} sobra={sobraPublicidad} />
                {canjeFundas && <AparteDelCanje otros={canjeFundas.otros.map((i) => ({ i, nombre: bor.renglones[i].variante.product_name, importe: filas![i].importe, bonificar: !!bor.renglones[i].bonificar }))} onBonificar={(i, si) => cambiarRenglon(i, { bonificar: si })} trabajando={enviando} />}
                </>
                ) : (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: space[2], flexWrap: 'wrap' }}>
                  <span style={{ color: color.mut }}>Descuento</span>
                  {dosMarcas ? <span style={{ color: color.mut, fontSize: font.sm }}>No válido para venta mixta (Zattia - Stunned)</span> : <CampoRebaja valor={descuentoManual} onCambio={(rb) => setBor((b) => ({ ...b, descuentoVenta: rb }))} />}
                </div>
                )}
                {!enPublicidad && !descuentoManual && conPromo.venta && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: space[2], fontSize: font.sm }}>
                    <Badge tone="success">{conPromo.venta.nombre}</Badge>
                    <b style={{ color: color.successInk, fontVariantNumeric: 'tabular-nums' }}>−{plata(conPromo.venta.pesos)}</b>
                  </div>
                )}
                {regaloPendiente && <Notice tone="success">{regaloPendiente.nombre}: elige cuál al tocar «Continuar al cobro».</Notice>}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', paddingTop: space[2], borderTop: `1px dashed ${color.line2}` }}>
                  <span style={{ fontWeight: weight.heavy, fontSize: font.md, letterSpacing: '.05em', color: color.ink }}>TOTAL</span>
                  <span style={{ fontSize: 36, fontWeight: weight.heavy, letterSpacing: '-.02em', lineHeight: 1, color: color.brand, fontVariantNumeric: 'tabular-nums' }}>
                    {bor.renglones.length === 0 ? plata(0) : mostrarCobro && c ? plata(aCobrar) : aPagarC != null ? plata(aPagarC) : '—'}
                  </span>
                </div>
                {!mostrarCobro && <span style={{ color: color.mut, fontSize: font.sm }}>{publicidadCubre ? (canjeFundas ? null : 'Si se lleva más, se cobra la diferencia.') : enCero ? 'Sin forma de pago: autoriza la encargada.' : 'El descuento de la forma de pago se ve al cobrar.'}</span>}
                {sinPrecio && <Notice tone="warning">Producto sin precio: escribirlo en el renglón.</Notice>}
                {enPublicidad && !publicidadLista && <span style={{ color: color.mut, fontSize: font.sm }}>{canjePub ? (canjePub.fundas != null ? 'Escaneá las fundas acordadas.' : 'Escaneá las bikinis acordadas.') : faltaEnPublicidad(bor.publicidad?.persona, aFavorN)}</span>}
                {publicidadCubre ? (
                  <Button size="lg" tone="success" variant="solid" fullWidth disabled={!puedeRegistrarPublicidad} onClick={() => void confirmar()} style={{ height: 52 }}>
                    {enviando ? 'Registrando…' : 'Registrar publicidad'}
                  </Button>
                ) : enCero ? (
                  <Button size="lg" tone="success" variant="solid" fullWidth disabled={!puedeRegistrarCero} onClick={() => setPideCero(true)} style={{ height: 52 }}>
                    {enviando ? 'Registrando…' : 'Registrar venta en $0'}
                  </Button>
                ) : !mostrarCobro && (
                  <Button size="lg" tone="success" variant="solid" fullWidth disabled={!puedeCobrar} onClick={abrirCobro} style={{ height: 52 }}>
                    Continuar al cobro <span className="pos-alt">Alt+C</span>
                  </Button>
                )}
              </div>
          </Card>
          </>
          )}
        </div>
      </div>
    </div>
    </ModalVarianteContext.Provider>
  )
}

/**
 * El POS de la marca de la Caja (V4, 12-oct): la de `?marca=` (la pone «Abrir POS» de la pestaña) o la del
 * shell; ⛔ fuerza Zattia. El precio sale de los datos de la marca del monitor ⇒ ⛔ se monta antes de que
 * la sesión esté en ESA marca: cargaría los datos de la otra (el payload de BDI pesa ~15 MB) y los precios
 * saldrían de ahí. `key` = la marca: cambiarla arma un POS nuevo, con SU borrador.
 */
export function CajaPOS() {
  const { marca, setMarca } = useSesion()
  const quiere = marcaParaPOS(useMarcaDeLaUrl(), marca)
  useEffect(() => {
    if (marca !== quiere) setMarca(quiere as Marca)
  }, [marca, quiere, setMarca])
  useVentana(`Caja ${marcaDeCaja(quiere)?.nombre ?? ''}`.trim(), 'caja')
  if (marca !== quiere) return <div style={{ minHeight: '100vh', background: color.bg, padding: space[4], color: color.mut }}>Abriendo la caja…</div>
  usarMarcaCaja(quiere)
  return <POS key={quiere} />
}
