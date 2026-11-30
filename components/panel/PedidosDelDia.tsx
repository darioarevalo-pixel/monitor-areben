'use client'

/**
 * La solapa «Pedidos» del panel de WhatsApp (Darío 15-nov, página https://claude.ai/artifact/F9adDHTnQkLiZH6Z3DuMJD y
 * `~/Downloads/plan-ficha-cliente-erp.md` § Solapa «Hoy»). «Hoy» se partió en dos: Pedidos (lo operativo) y Agenda (a quién
 * escribirle, `AgendaDelDia.tsx`).
 *
 * Tres bloques, un color por paso, lo viejo en rojo:
 *   - **Nuevos**: Sin cliente (ERP) → Sin pago (los pedidos del catálogo de hoy y ayer). En «Sin pago» ⛔ hay grupo
 *     «Contactados»: la marca «Sin contactar» va primero y se va sola cuando le escribís desde la compu; el ✓ queda sólo para
 *     lo escrito desde el celular (u otro número).
 *   - **Retenidos**: listos sin pagar y sin cuenta corriente (ERP, `PreparadosSinPagar`).
 *   - **Entregas** (Logística): Armando · Despachar · Retiro · Seguimiento.
 *
 * ⏭️ Falta del lado del ERP (Bruno): una lista de TODOS los pedidos abiertos + los cerrados de 60 días, con su pago. Con eso
 * entran el buscador, «Pagados» (para enviar a preparación), «Sin pago» leído del ERP y «Cerrados hoy». Hasta entonces «Sin
 * pago» son los pedidos del catálogo, que ⛔ sabe si pagó.
 *
 * El número de la solapa cuenta sólo lo que te necesita: ⛔ «Armando» ni los ya contactados.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { color, radius, space } from '@/components/ui/tokens'
import { Button, Icono } from '@/components/ui'
import { telefonoDeCliente } from '@/lib/crm/panel'
import { telDelChat } from '@/lib/crm/telefono.core.js'
import { type EscritosHoy } from '@/lib/crm/escritos'
import { armarFilasPedidos, claveContacto, leerContactados, linksDePedidos, marcarContactado, traerPedidosCatalogo, type FilaPedido, type LinkPedido, type PedidoCatalogo, type ResultadoCatalogo, type UltimosMios } from '@/lib/crm/pedidos-catalogo'
import { claveContactoErp, comoCatalogo, comoRetenido, comoSinCliente, guardarCopia, leerCopia, repartirPedidos } from '@/lib/crm/pedidos-etapas'
import { codigoPedido } from '@/lib/erp/codigos.core.js'
import { tomar } from '@/lib/crm/precarga'
import { enviarMedicion, marca } from '@/lib/medir'
import { enGrupoDeposito, estadoDeposito, faltanUnidades, formaCorta, pasoPanel, pendientesLogistica, TRANSPORTE, type PendienteLogistica, type Resultado } from '@/lib/crm/logistica'
import { leerPedidosAbiertos, PEDIDOS_CAMBIARON, type PedidoAbierto } from '@/lib/erp/cliente'
import { HojaPedido, PedidosSinCliente, PreparadosSinPagar } from './PedidosMayoristas'
import { Bloque, BotonLink, Cuando, Paso, Renglon, plataPedido as plata } from './pasos-pedido'

/**
 * Los pedidos del catálogo de hoy y ayer (Darío, 20-oct-2026). Ver `lib/crm/pedidos-catalogo.ts`.
 *
 * 🔑 Se pide al montar y cada 2 minutos mientras el panel está abierto. Lo último que llegó queda
 * en `memoriaPedidos`, afuera del componente: volver de la ficha no lo deja en blanco.
 */
const CADA_PEDIDOS_MS = 2 * 60_000
const memoriaPedidos: { r: ResultadoCatalogo | null } = { r: null }

function usePedidosCatalogo(): ResultadoCatalogo | null {
  const [r, setR] = useState<ResultadoCatalogo | null>(memoriaPedidos.r)
  useEffect(() => {
    let vivo = true
    let primera = true
    const pedir = async () => {
      // La primera, la que `precargarPanel` ya largó al abrir el panel (`lib/crm/precarga.ts`).
      const x = primera ? await tomar('catalogo', traerPedidosCatalogo, (y) => y.t === 'ok') : await traerPedidosCatalogo()
      primera = false
      // Un error pasajero no borra lo que ya se estaba viendo.
      if (x.t === 'error' && memoriaPedidos.r?.t === 'ok') return
      memoriaPedidos.r = x
      if (vivo) setR(x)
    }
    pedir()
    const id = setInterval(pedir, CADA_PEDIDOS_MS)
    return () => {
      vivo = false
      clearInterval(id)
    }
  }, [])
  return r
}

/**
 * 💾 Los pedidos abiertos del ERP: TODA la solapa menos Entregas, en una sola consulta (Darío 30-nov). Se piden al montar, cada 2
 * minutos y en el acto cuando la hoja guarda algo (`PEDIDOS_CAMBIARON`). Lo último que llegó queda en memoria y en la compu
 * (`guardarCopia`): al abrir se ve al instante, y un error pasajero ⛔ borra lo que se estaba viendo.
 */
const COPIA_ABIERTOS = 'panel:pedidos-abiertos:v1'
const COPIA_LOGISTICA = 'panel:logistica-pendientes:v1'
const memoriaAbiertos: { r: PedidoAbierto[] | null } = { r: null }

function usePedidosAbiertos(): { pedidos: PedidoAbierto[] | null; error: string | null; releer: () => void } {
  const [pedidos, setPedidos] = useState<PedidoAbierto[] | null>(() => memoriaAbiertos.r ?? leerCopia<PedidoAbierto[]>(COPIA_ABIERTOS))
  const [error, setError] = useState<string | null>(null)
  const pedirRef = useRef<() => Promise<void>>(async () => {})
  useEffect(() => {
    let vivo = true
    const pedir = async () => {
      try {
        const r = await leerPedidosAbiertos()
        const lista = r.prendido ? r.pedidos : []
        memoriaAbiertos.r = lista
        guardarCopia(COPIA_ABIERTOS, lista)
        if (vivo) {
          setPedidos(lista)
          setError(null)
        }
      } catch (e) {
        if (vivo) setError(e instanceof Error ? e.message : 'No se pudieron leer los pedidos.')
      }
    }
    pedirRef.current = pedir
    pedir()
    const id = setInterval(pedir, CADA_PEDIDOS_MS)
    window.addEventListener(PEDIDOS_CAMBIARON, pedir)
    return () => {
      vivo = false
      clearInterval(id)
      window.removeEventListener(PEDIDOS_CAMBIARON, pedir)
    }
  }, [])
  const releer = useCallback(() => void pedirRef.current(), [])
  return { pedidos, error, releer }
}

/**
 * Los pedidos tildados «Contactado» a mano. Se leen con los pedidos (al montar y cada 2 minutos),
 * así lo que se tildó en otra compu aparece solo. Si una lectura falla, queda lo último que se vio.
 */
const memoriaContactados: { s: Set<string> | null } = { s: null }

function useContactados(): [Set<string> | null, (clave: string, marcado: boolean) => Promise<boolean>] {
  const [s, setS] = useState<Set<string> | null>(memoriaContactados.s)
  useEffect(() => {
    let vivo = true
    let primera = true
    const pedir = async () => {
      const x = primera ? await tomar('contactados', leerContactados, (y) => !!y) : await leerContactados()
      primera = false
      if (!x) return
      memoriaContactados.s = x
      if (vivo) setS(x)
    }
    pedir()
    const id = setInterval(pedir, CADA_PEDIDOS_MS)
    return () => {
      vivo = false
      clearInterval(id)
    }
  }, [])
  const tildar = useCallback(async (clave: string, marcado: boolean) => {
    // Se ve al instante; si el servidor no lo guarda, vuelve a como estaba.
    const antes = memoriaContactados.s
    const ya = new Set(antes || [])
    if (marcado) ya.add(clave)
    else ya.delete(clave)
    memoriaContactados.s = ya
    setS(ya)
    const r = await marcarContactado(clave, marcado)
    memoriaContactados.s = r || antes
    setS(memoriaContactados.s)
    return !!r
  }, [])
  return [s, tildar]
}

/**
 * Los pedidos de Logística con algún paso pendiente (Darío, 22-oct-2026): forma de entrega, datos,
 * etiqueta o seguimiento. Como los del catálogo, se piden al montar y cada 2 minutos.
 */
type ResultadoLogistica = Resultado<{ count: number; by_step: Record<string, number>; orders: PendienteLogistica[] }>
const memoriaLogistica: { r: ResultadoLogistica | null } = { r: null }

function usePendientesLogistica(): { r: ResultadoLogistica | null; actualizar: () => void; actualizando: boolean } {
  const [r, setR] = useState<ResultadoLogistica | null>(() => {
    if (memoriaLogistica.r) return memoriaLogistica.r
    const copia = leerCopia<{ count: number; by_step: Record<string, number>; orders: PendienteLogistica[] }>(COPIA_LOGISTICA)
    return copia ? { t: 'ok', datos: copia } : null
  })
  const [actualizando, setActualizando] = useState(false)
  /**
   * «↻ Actualizar» (Darío, 25-oct-2026): consultar en el momento, sin esperar los 2 minutos — lo que
   * puede apurar es un pedido que acaba de entrar a Logística. Igual que el refresco solo, un error
   * no borra lo que ya se veía.
   */
  const actualizar = useCallback(async () => {
    setActualizando(true)
    const x = await pendientesLogistica()
    setActualizando(false)
    if (x.t === 'error' && memoriaLogistica.r?.t === 'ok') return
    memoriaLogistica.r = x
    if (x.t === 'ok') guardarCopia(COPIA_LOGISTICA, x.datos)
    setR(x)
  }, [])
  useEffect(() => {
    let vivo = true
    let primera = true
    const pedir = async () => {
      const x = primera ? await tomar('logistica', pendientesLogistica, (y) => y.t === 'ok') : await pendientesLogistica()
      primera = false
      if (x.t === 'error' && memoriaLogistica.r?.t === 'ok') return
      memoriaLogistica.r = x
      if (x.t === 'ok') guardarCopia(COPIA_LOGISTICA, x.datos)
      if (vivo) setR(x)
    }
    pedir()
    const id = setInterval(pedir, CADA_PEDIDOS_MS)
    return () => {
      vivo = false
      clearInterval(id)
    }
  }, [])
  return { r, actualizar, actualizando }
}

/**
 * Los links del catálogo, por el número que guarda el catálogo (`claveLink`). Se piden de nuevo sólo si cambian los números.
 * 🔴 «M-0112» va como «112»: el catálogo guarda `pedido:112` y con «0112» ⛔ lo encontraba (Darío 30-nov).
 */
export const claveLink = (gn: string | null | undefined): string => {
  const n = numeroErp(gn)
  return n != null ? String(n) : String(gn ?? '').replace(/\D/g, '')
}
function useLinks(claves: string[]): Record<string, LinkPedido> {
  const numeros = [...new Set(claves.filter(Boolean))].sort().join(',')
  const [links, setLinks] = useState<Record<string, LinkPedido>>({})
  useEffect(() => {
    if (!numeros) return
    let vivo = true
    linksDePedidos(numeros.split(',')).then((l) => vivo && setLinks(l))
    return () => {
      vivo = false
    }
  }, [numeros])
  return links
}


const CUADRADO = { width: 32, minWidth: 32, height: 32, padding: 0, display: 'grid', placeItems: 'center', borderRadius: radius.md } as const

function BotonChat({ tel, nombre, onAbrir, buscando }: { tel: string; nombre: string; onAbrir: () => void; buscando?: boolean }) {
  return (
    <button
      type="button"
      disabled={!tel}
      onClick={onAbrir}
      title={tel ? 'Abrir el chat' : buscando ? 'Buscando el teléfono…' : 'No tiene teléfono cargado, así que no puedo abrir el chat'}
      aria-label={`Abrir el chat de ${nombre}`}
      style={{ ...CUADRADO, border: tel ? 0 : `1px solid ${color.line2}`, background: tel ? color.whatsapp : 'none', color: tel ? color.sideActiveInk : color.mut2, cursor: tel ? 'pointer' : 'default', opacity: tel ? 1 : 0.5 }}
    >
      <Icono nombre="whatsapp" size={16} />
    </button>
  )
}

/** La marca «Sin contactar», ámbar: lo primero que se ve en «Sin pago». */
function SinContactar() {
  return <span style={{ fontSize: 11, fontWeight: 600, padding: '1px 7px', borderRadius: 999, whiteSpace: 'nowrap', border: `1px solid ${color.warningBorder}`, background: color.warningBg, color: color.warningInk }}>Sin contactar</span>
}

/**
 * Un pedido de «Sin pago». El ✓ sólo aparece si WhatsApp Web ⛔ vio que le escribiste (desde el celular u otro número): lo
 * que vio WhatsApp ya saca la marca solo.
 */
function FilaSinPago({ p, link, onAbrir, onFicha, onTildar }: { p: FilaPedido; link?: LinkPedido; onAbrir: (id: number, tel: string) => void; onFicha: (id: number, tel: string) => void; onTildar: (p: FilaPedido) => void }) {
  const nombre = p.cliente || 'Sin nombre'
  return (
    <Renglon
      nombre={nombre}
      chico={p.hablado}
      onTocar={p.telefono ? () => onFicha(0, p.telefono) : undefined}
      tituloTocar="Ver la ficha"
      detalle={<>{!p.hablado && <SinContactar />}{p.id != null && p.id !== '' && <>{codigoPedido(Number(p.id))} · </>}{plata(p.total)} · <Cuando iso={p.fecha} /></>}
      botones={<>
        {(link || p.link) && <BotonLink l={link ?? { link: p.link as string, total: p.total }} />}
        {!p.auto && (
          <button
            type="button"
            aria-pressed={p.marcado}
            onClick={() => onTildar(p)}
            title={p.marcado ? 'Desmarcar' : 'Marcar como contactado (le escribiste desde el celular)'}
            aria-label={p.marcado ? `Desmarcar a ${nombre}` : `Marcar a ${nombre} como contactado`}
            style={{ ...CUADRADO, border: `1px solid ${p.marcado ? color.success : color.line}`, background: p.marcado ? color.successBg : color.bg2, color: p.marcado ? color.successInk : color.mut2, fontSize: 15, fontWeight: 700, cursor: 'pointer' }}
          >
            ✓
          </button>
        )}
        <BotonChat tel={p.telefono} nombre={nombre} onAbrir={() => onAbrir(0, p.telefono)} />
      </>}
    />
  )
}

/** El paso de Entregas de un pedido de Logística: todo lo pendiente cae en alguno. */
export type PasoEntrega = 'armando' | 'despachar' | 'retiro' | 'seguimiento'
export function pasoEntrega(p: PendienteLogistica): PasoEntrega {
  if (p.next_step?.code === 'seguimiento' && p.dispatch_option?.code !== TRANSPORTE && p.status.code >= 3) return 'seguimiento'
  if (enGrupoDeposito(p)) return 'armando'
  if (pasoPanel(p) === 'despachar' && p.dispatch_option?.code === 2) return 'retiro'
  return 'despachar'
}

/** Lo que dice el renglón: una palabra, lo que falta o la forma de entrega. */
function detalleEntrega(p: PendienteLogistica, paso: PasoEntrega): React.ReactNode {
  if (paso === 'armando') {
    const u = p.units?.total ? `${p.units.scanned}/${p.units.total}` : estadoDeposito(p)
    return <>{u} · <Cuando iso={p.status.since ?? p.sold_at} /></>
  }
  if (paso === 'seguimiento') return <>{formaCorta(p) ?? 'Despachado'}</>
  const falta = pasoPanel(p)
  const aviso = p.next_step?.code === 'datos' ? 'Faltan datos' : falta === 'forma' ? 'Falta la forma de entrega' : falta === 'em' ? 'Falta el EM' : falta === 'etiqueta' ? 'Falta la etiqueta' : null
  const faltan = faltanUnidades(p)
  return <>
    {aviso ? <span style={{ color: color.warningInk, fontWeight: 600 }}>{aviso}</span> : formaCorta(p)}
    {faltan > 0 && <span style={{ color: color.warningInk, fontWeight: 600 }}>· faltan {faltan}</span>}
  </>
}

/**
 * Un pedido de Entregas. 🔴 Logística puede traerlo sin teléfono (Darío, 3-nov-2026: el botón verde no hacía nada): se lo
 * busca en la ficha del cliente.
 */
/** «M-0112» ⇒ 112: el número del pedido nacido en el ERP (los de GN son sólo dígitos). */
export const numeroErp = (gn: string | null | undefined): number | null => {
  const m = /^M-0*(\d+)$/.exec(String(gn ?? '').trim())
  return m ? Number(m[1]) : null
}

export function FilaLogistica({ p, onAbrir, onFicha, link, paso = pasoEntrega(p), telErp = null }: { p: PendienteLogistica; onAbrir: (id: number, tel: string) => void; onFicha: (id: number, tel: string) => void; link?: LinkPedido; paso?: PasoEntrega; /** El del pedido en el ERP: Logística a veces lo manda sin teléfono (Lucila, 17-nov). */ telErp?: string | null }) {
  const id = Number(p.gn_client_id) || 0
  // Logística a veces deja vacío el del cliente y lo trae en el envío (Trickssi, 17-nov); si tampoco, el del pedido del ERP.
  const telPedido = telDelChat(p.client_phone) || telDelChat(p.shipping?.phone ?? null) || telDelChat(telErp)
  const [telFicha, setTelFicha] = useState<string | null>(null)
  useEffect(() => {
    if (telPedido || !id) return
    let vivo = true
    telefonoDeCliente(id).then((t) => vivo && setTelFicha(t))
    return () => {
      vivo = false
    }
  }, [telPedido, id])
  const tel = telPedido || telFicha || ''
  const nombre = p.client_name || 'Sin nombre'
  return (
    <Renglon
      nombre={nombre}
      onTocar={id || tel ? () => onFicha(id, tel) : undefined}
      tituloTocar="Ver la ficha"
      detalle={detalleEntrega(p, paso)}
      botones={<>
        {link && <BotonLink l={link} />}
        <BotonChat tel={tel} nombre={nombre} buscando={!telPedido && !!id && telFicha === null} onAbrir={() => onAbrir(id, tel)} />
      </>}
    />
  )
}

const VISIBLES_PREPARACION = 3

/** «Pagado» · «Cuenta corriente»: por qué ya se puede enviar a preparar. */
const motivoListo = (p: PedidoAbierto) => (p.pago === 'pagado' ? 'Pagado' : 'Cuenta corriente')

/** Los de «Sin pago» con su ✓: el de un pedido del ERP va por número; el viejo (teléfono + hora del catálogo) también vale. */
function filasSinPago(lista: PedidoCatalogo[], today: Date, ultimos: UltimosMios | null, escritos: EscritosHoy, contactados: Set<string> | null): FilaPedido[] {
  return armarFilasPedidos(lista, false, today, ultimos, escritos, contactados)
    .map((f) => {
      if (f.id == null || f.id === '') return f
      const marcado = f.marcado || !!contactados?.has(claveContactoErp(Number(f.id)))
      return { ...f, key: `m:${f.id}`, marcado, hablado: f.auto || marcado }
    })
    .sort((a, b) => Number(a.hablado) - Number(b.hablado) || b.fecha.localeCompare(a.fecha))
}
const claveTilde = (p: FilaPedido) => (p.id == null || p.id === '' ? claveContacto(p) : claveContactoErp(Number(p.id)))

export function PedidosDelDia({
  today,
  escritos,
  ultimos,
  onAbrirChat,
  onVerFicha,
  puedeAbrirChat,
  onPendientes,
}: {
  today: Date
  escritos?: EscritosHoy
  ultimos?: UltimosMios | null
  onAbrirChat: (id: number, tel: string) => void
  onVerFicha: (id: number, tel: string) => void
  puedeAbrirChat: boolean
  /** Lo que te necesita (sin «En preparación» ni lo ya contactado): el número de la solapa. */
  onPendientes?: (n: number) => void
}) {
  const { pedidos, error: errorErp, releer } = usePedidosAbiertos()
  const catalogo = usePedidosCatalogo()
  const [contactados, tildarContactado] = useContactados()
  const { r: logistica, actualizar, actualizando } = usePendientesLogistica()
  const ordenes = useMemo(() => (logistica?.t === 'ok' ? logistica.datos.orders : []), [logistica])
  const porPasoErp = useMemo(() => repartirPedidos(pedidos ?? []), [pedidos])

  // «Sin pago»: los del ERP + los del catálogo que ⛔ llegaron a entrar (sin número), para que ninguno se pierda.
  const filas = useMemo(() => {
    const sueltos = catalogo?.t === 'ok' ? catalogo.datos.pedidos.filter((p) => p.id == null || p.id === '') : []
    return filasSinPago([...porPasoErp.sinPago.map(comoCatalogo), ...sueltos], today, ultimos ?? null, escritos ?? new Set(), contactados)
  }, [porPasoErp, catalogo, today, ultimos, escritos, contactados])
  const [avisoTilde, setAvisoTilde] = useState('')
  const onTildar = (p: FilaPedido) => {
    setAvisoTilde('')
    tildarContactado(claveTilde(p), !p.marcado).then((ok) => {
      if (!ok) setAvisoTilde('No se pudo guardar el ✓. Probá de nuevo.')
    })
  }

  const [hoja, setHoja] = useState<string | null>(null)
  const links = useLinks([...porPasoErp.sinPago.map((p) => String(p.numero)), ...ordenes.map((o) => claveLink(o.gn_number))])
  const linkDe = (p: PendienteLogistica) => links[claveLink(p.gn_number)]

  // ⏱️ Cuánto tarda en aparecer, medido adentro de WhatsApp (Darío 18-nov: ~15 s). Ver `lib/medir.ts`.
  const [desde] = useState(marca)
  const [hitos] = useState(() => new Map<string, number>())
  const [deCopia] = useState(() => pedidos != null)
  useEffect(() => {
    if (pedidos && !hitos.has('erp')) hitos.set('erp', Math.round(marca() - desde))
    if (logistica && !hitos.has('entregas')) hitos.set('entregas', Math.round(marca() - desde))
  }, [pedidos, logistica, hitos, desde])
  const todo = !!logistica && !!pedidos
  useEffect(() => {
    if (todo) enviarMedicion('pedidos', desde, { hitos: Object.fromEntries(hitos), deCopia }, `pedidos-${desde}`)
  }, [todo, desde, hitos, deCopia])

  // 🔑 Un pedido, un lugar (Darío 30-nov): el Retenido (listo, debe, sin cuenta) ⛔ sale a despachar hasta pagar; Logística igual
  // lo trae entre los pendientes, y se veía dos veces.
  const porPaso = useMemo(() => {
    const retenidos = new Set(porPasoErp.retenidos.map((p) => p.numero))
    const g: Record<PasoEntrega, PendienteLogistica[]> = { armando: [], despachar: [], retiro: [], seguimiento: [] }
    for (const o of ordenes) {
      const paso = pasoEntrega(o)
      if (paso !== 'seguimiento' && retenidos.has(numeroErp(o.gn_number) ?? 0)) continue
      g[paso].push(o)
    }
    return g
  }, [ordenes, porPasoErp])
  const logisticaPorNumero = useMemo(() => {
    const m = new Map<number, PendienteLogistica>()
    for (const o of ordenes) {
      const n = numeroErp(o.gn_number)
      if (n != null) m.set(n, o)
    }
    return m
  }, [ordenes])
  const telefonoErp = useMemo(() => new Map((pedidos ?? []).map((p) => [p.numero, p.telefono])), [pedidos])

  /**
   * «En preparación»: los enviados a preparar del ERP —con lo que dice Logística si ya lo tiene— y lo que Logística arma que no
   * es del ERP. 🔑 El enviado que Logística todavía ⛔ tomó se ve igual (Darío 30-nov: «un pedido enviado a preparar no aparece»).
   * El que Logística ya pasó a Despachar o Retiro se ve allá, ⛔ en los dos.
   */
  const enPreparacion = useMemo(() => {
    const out: Array<{ k: string; erp?: PedidoAbierto; log?: PendienteLogistica }> = []
    const vistos = new Set<number>()
    for (const p of porPasoErp.deposito) {
      const o = logisticaPorNumero.get(p.numero)
      vistos.add(p.numero)
      if (o && pasoEntrega(o) !== 'armando') continue
      out.push({ k: p.id, erp: p, log: o })
    }
    for (const o of porPaso.armando) {
      const n = numeroErp(o.gn_number)
      if (n != null && vistos.has(n)) continue
      out.push({ k: `l:${o.id}`, log: o })
    }
    return out
  }, [porPasoErp, porPaso, logisticaPorNumero])
  const [verMas, setVerMas] = useState(false)

  const sinContactar = filas.filter((p) => !p.hablado).length
  const pendientes = porPasoErp.sinCliente.length + sinContactar + porPasoErp.paraPreparar.length + porPasoErp.retenidos.length + porPaso.despachar.length + porPaso.retiro.length + porPaso.seguimiento.length
  useEffect(() => {
    onPendientes?.(pendientes)
  }, [pendientes, onPendientes])

  const nuevos = porPasoErp.sinCliente.length + filas.length + porPasoErp.paraPreparar.length
  const plataNuevos = [...porPasoErp.sinCliente, ...porPasoErp.paraPreparar].reduce((a, p) => a + p.total, 0) + filas.reduce((a, p) => a + p.total, 0)
  const enDeposito = enPreparacion.length + porPasoErp.retenidos.length
  const enEntregas = porPaso.despachar.length + porPaso.retiro.length + porPaso.seguimiento.length
  const fila = (p: PendienteLogistica, paso: PasoEntrega) => <FilaLogistica key={p.id} p={p} paso={paso} onAbrir={onAbrirChat} onFicha={onVerFicha} link={linkDe(p)} telErp={telefonoErp.get(numeroErp(p.gn_number) ?? 0) ?? null} />
  const visibles = verMas ? enPreparacion : enPreparacion.slice(0, VISIBLES_PREPARACION)

  // Hasta tener los pedidos (de la copia o del servidor) se ve UN cartel, ⛔ los bloques llenándose de a uno.
  if (!pedidos)
    return (
      <div style={{ paddingBottom: space[3] }}>
        <Bloque titulo="Pedidos">
          <Aclaracion>{errorErp ? `No pude traer los pedidos. ${errorErp}` : 'Cargando los pedidos…'}</Aclaracion>
        </Bloque>
      </div>
    )

  return (
    <div style={{ paddingBottom: space[3] }}>
      {!puedeAbrirChat && (
        <div style={{ margin: space[3], marginBottom: 0, fontSize: 12, color: color.mut, background: color.bg2, border: `1px solid ${color.line2}`, borderRadius: radius.sm, padding: '6px 8px' }}>
          Estás viendo esta lista fuera de WhatsApp, así que el botón verde no abre el chat. Adentro del panel de la extensión sí.
        </div>
      )}
      {errorErp && <div style={{ margin: `${space[2]}px ${space[2]}px 0`, fontSize: 12, color: color.warningInk }}>No pude actualizar los pedidos: se ve lo último que llegó. {errorErp}</div>}

      <Bloque titulo="Nuevos" detalle={nuevos ? `${nuevos} · ${plata(plataNuevos)}` : '0'}>
        <PedidosSinCliente lista={porPasoErp.sinCliente.map(comoSinCliente)} onCambio={releer} siempre />
        <Paso titulo="Sin pago" tono="ambar" cuantos={filas.length} siempre>
          {filas.map((p) => <FilaSinPago key={p.key} p={p} link={p.id != null && p.id !== '' ? links[String(p.id)] : undefined} onAbrir={onAbrirChat} onFicha={onVerFicha} onTildar={onTildar} />)}
        </Paso>
        {avisoTilde && <Aclaracion>{avisoTilde}</Aclaracion>}
        <Paso titulo="Para enviar a preparar" tono="verde" cuantos={porPasoErp.paraPreparar.length} siempre>
          {porPasoErp.paraPreparar.map((p) => (
            <Renglon key={p.id} nombre={p.cliente || 'Sin nombre'} onTocar={() => setHoja(p.id)} tituloTocar={`Ver el pedido ${codigoPedido(p.numero)}`}
              detalle={<>{codigoPedido(p.numero)} · {plata(p.total)} · {motivoListo(p)} · <Cuando iso={p.recibido_en} /></>}
              botones={<BotonChat tel={p.telefono ?? ''} nombre={p.cliente || 'Sin nombre'} onAbrir={() => onAbrirChat(0, p.telefono ?? '')} />} />
          ))}
        </Paso>
      </Bloque>

      <Bloque titulo="En el depósito" detalle={String(enDeposito)}>
        <Paso titulo="En preparación" tono="gris" cuantos={enPreparacion.length} siempre>
          {visibles.map(({ k, erp, log }) =>
            log ? (
              fila(log, 'armando')
            ) : erp ? (
              <Renglon key={k} nombre={erp.cliente || 'Sin nombre'} onTocar={() => setHoja(erp.id)} tituloTocar={`Ver el pedido ${codigoPedido(erp.numero)}`}
                detalle={<>{codigoPedido(erp.numero)} · Enviado <Cuando iso={erp.a_preparar_en} />{logistica?.t === 'ok' && <span style={{ color: color.warningInk, fontWeight: 600 }}>· Logística todavía no lo tomó</span>}</>}
                botones={<BotonChat tel={erp.telefono ?? ''} nombre={erp.cliente || 'Sin nombre'} onAbrir={() => onAbrirChat(0, erp.telefono ?? '')} />} />
            ) : null,
          )}
          {enPreparacion.length > VISIBLES_PREPARACION && (
            <button
              type="button"
              aria-expanded={verMas}
              onClick={() => setVerMas((v) => !v)}
              style={{ display: 'block', width: '100%', height: 'auto', textAlign: 'left', background: color.surface, border: 0, borderTop: `1px solid ${color.line2}`, padding: `${space[2]}px ${space[3]}px`, fontSize: 12, fontWeight: 600, color: color.mut, cursor: 'pointer' }}
            >
              {verMas ? '▾ Ver menos' : `▸ ${enPreparacion.length - VISIBLES_PREPARACION} más`}
            </button>
          )}
        </Paso>
        <PreparadosSinPagar lista={porPasoErp.retenidos.map(comoRetenido)} onCambio={releer} comoPaso />
      </Bloque>

      {logistica?.t !== 'sin-permiso' && (
        <Bloque
          titulo="Entregas"
          detalle={logistica ? String(enEntregas) : '…'}
          accion={
            <Button size="sm" variant="ghost" disabled={actualizando} title="Consultar Logística ahora, sin esperar el refresco de cada 2 minutos" onClick={actualizar}>
              {actualizando ? 'Actualizando…' : '↻ Actualizar'}
            </Button>
          }
        >
          {!logistica && <Aclaracion>Cargando lo de Logística…</Aclaracion>}
          {logistica?.t === 'error' && <Aclaracion>No pude traer los pedidos de Logística. {logistica.motivo}</Aclaracion>}
          <Paso titulo="Despachar" tono="azul" cuantos={porPaso.despachar.length} siempre>{porPaso.despachar.map((p) => fila(p, 'despachar'))}</Paso>
          <Paso titulo="Retiro" tono="verde" cuantos={porPaso.retiro.length} siempre>{porPaso.retiro.map((p) => fila(p, 'retiro'))}</Paso>
          <Paso titulo="Seguimiento" tono="celeste" cuantos={porPaso.seguimiento.length} siempre>{porPaso.seguimiento.map((p) => fila(p, 'seguimiento'))}</Paso>
        </Bloque>
      )}
      {hoja && <HojaPedido pedidoId={hoja} onCerrar={() => setHoja(null)} onHecho={() => releer()} />}
    </div>
  )
}

/** Un renglón gris adentro de un bloque: vacío, o un aviso. */
function Aclaracion({ children }: { children: React.ReactNode }) {
  return <div style={{ padding: `${space[2]}px ${space[3]}px`, fontSize: 12, color: color.mut2, borderTop: `1px solid ${color.line2}` }}>{children}</div>
}
