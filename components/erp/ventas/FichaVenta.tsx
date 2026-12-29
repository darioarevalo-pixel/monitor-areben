'use client'

/**
 * La FICHA de una venta, al costado de la lista (diseño §5): número grande (total o saldo), chips, botones (principal +
 * Editar + Hacer cambio + ⋯), datos, nota, prendas y totales, e HISTORIAL. Anular (con motivo) y la nota de crédito de
 * una anulada facturada son las de siempre (`anularVenta`, `notaDeCreditoDeVenta`), mudadas del buscador viejo.
 * Un pedido de TN sin pagar ⛔ es venta todavía: su ficha dice eso, hace cuánto entró, el medio, lo que retiene, y lleva
 * a Cobranzas (cobrarlo) o a Tienda Nube (cancelarlo) — lo que era la pestaña «Pedidos sin pagar» (19-oct).
 */

import { tomarPrecargaFicha } from '@/lib/erp/ficha-precarga'
import type { FallaParaCambiar } from '@/components/erp/CambioCaja'
import { useEffect, useState } from 'react'
import { Button, Field, Input, MenuAcciones, Modal, Notice, Select, color, font, space, useConfirmar, weight, type AccionMenu } from '@/components/ui'
import { FichaCostado, type HechoHistorial, type PieFicha } from '@/components/ui/FichaCostado'
import { usePantallaAngosta } from '@/lib/movil'
import { useLugarReporte } from '@/lib/reportes/lugar'
import { cuandoCorto } from '@/components/ui/PiezasLista'
import {
  leerHistorialDePedido, registrarDevolucion, corregirMedioDeVenta, corregirMontoDeVenta, leerExtraDeVenta, leerFichaDeVenta, notaDeCreditoDeVenta,
  accionDevolucion, accionFallaEnvio, accionNoEncontrado, cancelarCambioEnvio, type CambioEnvio, type CancelacionHecha, type Devolucion, type FallaEnvio, type Redespacho, type ExtraDeVenta, type FichaDeVenta, type FilaVentaLista, type IncidenciaNoEncontrado, type MarcaErp, type QueSabeElMotor,
} from '@/lib/erp/cliente'
import { COBRO, ESTADO, cambiaEnElLocal, descuentoDeLinea, historialDePedido, historialDeVenta, plata } from '@/lib/erp/ventas-lista.core.js'
import { NOMBRE_DEPOSITO } from '@/lib/erp/stock.core.js'
import { cuentasParaElegir, MOTIVO_MINIMO, seOfreceLaForma } from '@/lib/erp/venta.core.js'
import { rutaVigente } from '@/motor/cuentas/cuentas.mjs'
import { DesarmeVenta } from './DesarmeVenta'
import { AjusteDeCaja } from './AjusteDeCaja'
import { avisoSinAjustar } from '@/lib/erp/ajuste-cierre.core.js'
import { DatoTicketMail } from './DatoTicketMail'
import { CancelarVenta } from './CancelarVenta'
import { NoEncontrado } from './NoEncontrado'
import { CorregirCuenta } from './CorregirCuenta'
import { VentanaCobros } from './VentanaCobros'
import { ConectarPago, PagoDeCorreccion, usePagoDeCorreccion } from './PagoDeCorreccion'
import { BotonesDiferencia, Encargada, PagosDiferencia, TarjetaCambio, VentanaDiferencia, noEsEste, usePagosPosibles, type QueVentana } from './DiferenciaVenta'
import { descuentosDeDiferencias } from '@/lib/erp/diferencia.core.js'
import { CambiarProductoTN, ChipsVar, Cu, Funda, I, Miniatura, useFotoTN } from './CambiarProductoTN'
import { DondeCambia, TarjetaEnvio, VentanaEnvio, type FallaParaEnviar } from './CambioEnvio'
import { CargarFoto, ClientaFalla, CompletarDevolucion, EnviarPropuesta, RegistrarFalla, ResponderFalla, RevisarFalla, TarjetaFalla, type VentanaFalla } from './FallaEnvio'
import { botonFalla, hechosDeFalla } from '@/lib/erp/falla-envio.core.js'
import { BotonesEnvio, CuentaEnvio, VentanaPlataEnvio, noEsEsteEnvio, usePagosPosiblesEnvio, type BotonEnvio, type QuePlata } from './CambioEnvioPlata'
import { botonCambioEnvio, esperaPagoCambio, hechosDeCambioEnvio, ofreceRetiro, puedeNoVolver } from '@/lib/erp/cambio-envio.core.js'
import { RecibirEscaneando } from '../posventa/RecibirEscaneando'
import { EtiquetaRedespacho, NoVolvioRedespacho, PrepararRedespacho, ReclamoRedespacho, TarjetaRedespacho, VentanaRedespacho, type VentanaRed } from './Redespacho'
import { aRedespacho, esRedespacho, hechosDeRedespacho } from '@/lib/erp/redespacho.core.js'
import { NuevaDevolucion, TarjetaDevolucion, VentanasDevolucion, type VentanaDev } from './Devolucion'
import { botonDevolucion, CERRADAS_DEVOLUCION, hechosDeDevolucion } from '@/lib/erp/devolucion.core.js'
import './cambio-tn.css'
import { usePuedeErp } from '@/lib/erp/usePuedeErp'
import { NOMBRE_MEDIO } from '@/lib/erp/cobros.core.js'

/** `pagonube` → «Pago Nube» (varios, separados por coma). */
const nombreMedio = (m: string) => m.split(', ').map((x) => (NOMBRE_MEDIO as Record<string, string>)[x] ?? x).join(', ')

/** Los medios en que entra plata (`MEDIOS_COBRO` del motor, `correccion-medio.mjs`), con el nombre de la pantalla. */
const MEDIOS_CORREGIR = [['efectivo', 'Efectivo'], ['debito', 'Débito'], ['credito', 'Crédito'], ['transferencia', 'Transferencia'], ['mp', 'Mercado Pago'], ['pagonube', 'Pago Nube']] as const

/** Las de un cambio: las cuatro con las que cobra la Caja. */
const MEDIOS_CAMBIO = ['efectivo', 'debito', 'credito', 'transferencia']

const COBRO_EN_ENTREGA = { efectivo: 'Efectivo', transferencia: 'Transferencia', ya_pagado: 'Ya estaba pagado', partido: 'Efectivo + transferencia' } as const
const ENTREGA: Record<string, string> = { retira: 'Retira', envio: 'Envío', cadete: 'Cadete' }
const LINEA: Record<string, string> = { bdi: 'BDI', zattia: 'Zattia', stunned: 'Stunned' }

/** El tono de un chip (`ESTADO`, `COBRO`) en la clase de la maqueta (`t-ok`, `c-ok`…). */
/** Los estados en que el pedido de Tienda Nube ya ⛔ se puede cambiar (`ESTADO`). */
const EMPAQUETADO = ['listo_retira', 'listo_envio']
/** Al lado del botón apagado (Bruno 24-dic: parecía colgada). */
const FaltaMotivo = () => <span role="note" style={{ marginRight: 'auto', alignSelf: 'center', fontSize: 13, fontWeight: 600, color: 'var(--mo-warning-ink)' }}>Falta el motivo.</span>
const SALIDO = ['retirado', 'despachado', 'entregado']
const TONO: Record<string, string> = { success: 'ok', warning: 'wa', brand: 'br', action: 'br', danger: 'ro', neutral: 'ne', info: 'in' }
type Hecho = HechoHistorial & { sale?: string[]; entra?: string[] }
/** El ícono y el color de cada hecho del historial, como la maqueta v6.6. */
function iconoDe(h: Hecho): [string, string] {
  if (h.titulo.startsWith('A cobrar')) return ['sube', 'wa']
  if (h.titulo.startsWith('A devolver') || h.titulo.startsWith('Diferencia devuelta')) return ['baja', 'in']
  const k: Record<string, [string, string]> = {
    ventas: ['check', 'br'], 'tienda-nube': ['bolsa', 'in'], efectivo: ['tarjeta', TONO[h.tono] ?? 'ok'], factura: ['factura', 'ne'], envios: ['caja', TONO[h.tono] ?? 'ne'],
    cambios: ['cambio', 'br'], lapiz: ['lapiz', 'br'], nota: ['lapiz', 'wa'], anular: ['x', 'ro'], sacar: ['x', 'ne'], deposito: ['ajuste', 'am'], pesos: ['regalo', 'pk'], alertas: ['campana', 'ro'], reloj: ['reloj', 'wa'],
  }
  return k[h.icono] ?? ['check', TONO[h.tono] ?? 'ne']
}
/** «iPhone 16 Pro Max - Gris» ⇒ los valores de la variante (modelo, color, talle). */
const valoresDe = (t: string) => String(t || '').split(/\s+[-/·]\s+|\s*\/\s*|\s*·\s*/).map((x) => x.trim()).filter(Boolean)
const iniciales = (n: string) => String(n || '').split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase() || '?'
/** Un dato de la ficha en su tarjeta, con el ícono en su cuadradito de color. */
const Dato = ({ k, tono, titulo, children }: { k: string; tono: string; titulo: string; children: React.ReactNode }) => (
  <div className="dato"><Cu k={k} tono={tono} tam="s" /><span style={{ minWidth: 0 }}><span className="k">{titulo}</span><span className="v" title={typeof children === 'string' ? children : undefined}>{children}</span></span></div>
)

/** El historial (la maqueta v6.6): ícono por hecho, lo que salió → lo que entró y Antes → Ahora. Lo usan la venta y el pedido. */
function ListaHechos({ hechos }: { hechos: Hecho[] }) {
  return (
    <ol className="hist">
      {hechos.map((h, i) => {
        const [k, tono] = iconoDe(h)
        return (
          <li key={i}>
            <div className="col"><Cu k={k} tono={tono} tam="s" /><span className="ln" /></div>
            <div className="tx" style={{ minWidth: 0 }}>
              <span><span className="t">{h.titulo}</span><span className="w">{cuandoCorto(h.cuando)}</span></span>
              {h.detalle && <span className="d">{h.detalle}</span>}
              {h.sale || h.entra ? (
                <span className="adx">
                  {(h.sale ?? []).map((x, j) => <span key={`s${j}`} className="pill t-ro" style={{ textDecoration: 'line-through' }}>{x}</span>)}
                  <span style={{ color: 'var(--mo-mut2)' }}><I k="flecha" c="ic14" /></span>
                  {(h.entra?.length ? h.entra : ['—']).map((x, j) => <span key={`e${j}`} className="pill t-ok">{x}</span>)}
                  {h.antes != null && <span className="d" style={{ marginLeft: 4 }}><s>{h.antes}</s> → {h.despues}</span>}
                </span>
              ) : h.antes != null ? (
                <span className="d"><s>{h.antes}</s> → <b style={{ color: 'var(--mo-ink)', fontWeight: 500 }}>{h.despues}</b></span>
              ) : null}
            </div>
          </li>
        )
      })}
    </ol>
  )
}

export function FichaVenta({ marca, fila, accionInicial, puede, conEnvio = false, conFalla = false, conRedespacho = false, conDevolucion = false, conRetiro = false, onCerrar, onCambio, hecho = null, cerrarHecho, abrirVentana, irACaja, version }: {
  marca: MarcaErp
  fila: FilaVentaLista
  accionInicial?: 'anular' | 'cambiar' | 'cobrar'
  puede: QueSabeElMotor
  /** 🔒 ¿Ve el cambio con envío? (Bruno 17-dic: sólo él, hasta que se pueda terminar). */
  conEnvio?: boolean
  /** La falla de una clienta, con envío (Tablero 2557 parte 6): abierta al equipo desde el 21-dic (`veFallaEnvio`). */
  conFalla?: boolean
  /** 🔒 El REDESPACHO (Bruno 21-dic, punto 1010): todavía MAQUETA, sin tabla ni API ⇒ apagado en producción. */
  conRedespacho?: boolean
  /** El cambio que se retira en el local (Bruno 22-dic). */
  conRetiro?: boolean
  /** 🔒 La DEVOLUCIÓN de una compra ya recibida (Bruno 21-dic): todavía MAQUETA, sin tabla ni API ⇒ apagada en producción. */
  conDevolucion?: boolean
  onCerrar: () => void
  onCambio: (aviso: string) => void
  /** El aviso de lo recién hecho, adentro de la ficha (reporte #a7ad2959 de Darío): en la lista quedaba tapado. */
  hecho?: string | null
  cerrarHecho?: () => void
  abrirVentana: (tipo: 'cobro' | 'editar') => void
  irACaja: (que: 'cambio' | 'factura', ventaId?: string, falla?: FallaParaCambiar | null) => void
  version: number
}) {
  const [ficha, setFicha] = useState<FichaDeVenta | null>(null)
  const [extra, setExtra] = useState<ExtraDeVenta | null>(null)
  /** El historial del PEDIDO sin pagar (Bruno 13-dic): entró, cada «Cambiar producto» y sus Alertas de stock. */
  const [histPedido, setHistPedido] = useState<Hecho[] | null>(null)
  const fotoDe = useFotoTN(fila.linea)
  const [error, setError] = useState<string | null>(null)
  const [anulando, setAnulando] = useState(accionInicial === 'anular')
  // Corregir el MEDIO (29-oct, Bruno: lo hace el local): eligió «Efectivo» en Tienda Nube y pagó con tarjeta ⇒ el cierre de la
  // Caja esperaría ese efectivo. ⛔ Mueve plata ni cambia el monto: cambia por dónde entró.
  const [medioAbierto, setMedioAbierto] = useState(false)
  const [cuentaAbierta, setCuentaAbierta] = useState(false)
  const [medioNuevo, setMedioNuevo] = useState('')
  const [personaMedio, setPersonaMedio] = useState('')
  const [pinMedio, setPinMedio] = useState('')
  const [motivoMedio, setMotivoMedio] = useState('')
  // Corregir el MONTO de un cobro (Bruno 13-dic, Tablero 2529): la #32623 cobró $45.000 y entraron $42.500.
  const [montoAbierto, setMontoAbierto] = useState(false)
  const [montoNuevo, setMontoNuevo] = useState('')
  const [motivoMonto, setMotivoMonto] = useState('')
  const [cuentaReal, setCuentaReal] = useState('')
  // «Cobros» (Bruno 21-dic): la ventana con lo cobrado; desde ahí se abren las correcciones (antes, en el «⋯»). Productos y precio
  // pasaron a «Editar». En un cambio de la Caja, la bonificación y el cobro también van por «Editar»; cambiarle la FORMA de pago
  // todavía ⛔ (el motor corrige el monto, ⛔ el medio).
  const [cobrosAbierto, setCobrosAbierto] = useState(false)
  const [conectando, setConectando] = useState(false)
  const puedeErp = usePuedeErp(marca)
  const [trabajando, setTrabajando] = useState(false)
  const { confirmar } = useConfirmar()
  const esPedido = fila.kind === 'pedido'
  // «Reportar un problema» (Bruno 13-dic): con la ficha abierta, el reporte dice cuál es.
  useLugarReporte(esPedido ? `Pedido ${fila.ref}` : `Venta ${fila.numero ?? fila.ref}`, 'detalle')
  // «Cambiar producto» de Tienda Nube (Bruno 13-dic): una venta de la tienda o un pedido sin pagar se cambian EN el pedido de TN
  // (`CambiarProductoTN`); el resto sigue yendo a la Caja.
  const [cambiandoTN, setCambiandoTN] = useState(false)
  const [eliminando, setEliminando] = useState<IncidenciaNoEncontrado['productos'][number] | null>(null)
  const pedidoTN: { tienda: string; tnId: number } | null = (() => {
    const [t, id] = esPedido ? fila.id.split(':').slice(1) : fila.origen === 'tn' ? String(ficha?.venta?.origenRef ?? '').split(':') : []
    return t && /^\d+$/.test(id ?? '') ? { tienda: t, tnId: Number(id) } : null
  })()
  // Entregada o retirada (Bruno 17-dic): la clienta ya lo tiene ⇒ el cambio es en la Caja con esta venta, ⛔ en el pedido.
  const enElLocal = cambiaEnElLocal(fila)
  // Entregada: «En el local» (la Caja) o «Con envío» (Bruno 17-dic, Tablero 2557). A quien ⛔ lo ve le abre la Caja, como siempre.
  const eligeDonde = conEnvio && enElLocal && !!pedidoTN && !fila.prueba
  const [donde, setDonde] = useState<'pregunta' | 'envio' | 'retira' | null>(null)
  // El REDESPACHO se guarda como un cambio con envío (motivo «Redespacho»): tiene su tarjeta propia, ⛔ la del cambio.
  const cambiosEnvio = extra?.cambiosEnvio?.filter((c) => !esRedespacho(c))
  const enCambio = cambiosEnvio?.find((c) => c.estado === 'en_curso') ?? null
  // Cancelados con plata adentro (Bruno 17-dic): siguen a la vista hasta que Administración la devuelve. Los que ya salieron quedan siempre.
  const conPlata = cambiosEnvio?.filter((c) => c.estado === 'cerrado' || (c.estado === 'cancelado' && (c.plata?.a_devolver ?? 0) > 0)) ?? []
  // El que ya salió cobrado con comprobante también espera su pago.
  const esperaPago = enCambio ?? conPlata.find((c) => c.estado === 'cerrado' && esperaPagoCambio(c)) ?? null
  const posiblesEnvio = usePagosPosiblesEnvio(marca, esperaPago, puedeErp('cobrar'), version)
  const [ventanaEnvio, setVentanaEnvio] = useState<{ que: QuePlata; id: string } | null>(null)
  /** «Enviar otro» de una falla (parte 6c): abre «Cambiar producto» con la falla. */
  const [enviarFalla, setEnviarFalla] = useState<FallaParaEnviar | null>(null)
  const cambioAbierto = ventanaEnvio ? cambiosEnvio?.find((c) => c.id === ventanaEnvio.id) ?? null : null
  // ⚡ La ficha queda con lo que devolvió el guardado: releerla entera tarda (la venta, Tienda Nube y las cuentas).
  const conCambio = (aviso: string, c: CambioEnvio) => {
    setExtra((x) => (x ? { ...x, cambiosEnvio: [...(x.cambiosEnvio ?? []).filter((k) => k.id !== c.id), c] } : x))
    setVentanaEnvio(null)
    onCambio(aviso)
  }
  const aLaCaja = () => irACaja('cambio', fila.numero != null ? String(fila.numero) : undefined)
  // La FALLA (Bruno 18/19/20-dic, Tablero 2557 parte 6): una venta online entregada; la abre el Local, la revisa Administración.
  const [ventanaFalla, setVentanaFalla] = useState<{ que: 'donde' | 'registrar' | VentanaFalla; id?: string } | null>(null)
  const fallas = extra?.fallasEnvio ?? []
  const fallaAbierta = ventanaFalla?.id ? fallas.find((f) => f.id === ventanaFalla.id) ?? null : null
  const conFallaHecha = (aviso: string, f: FallaEnvio) => {
    setExtra((x) => (x ? { ...x, fallasEnvio: [f, ...(x.fallasEnvio ?? []).filter((k) => k.id !== f.id)] } : x))
    setVentanaFalla(null)
    onCambio(aviso)
  }
  // El REDESPACHO (Bruno 21-dic): volver a mandar lo mismo; entrada propia, ⛔ dentro de «Cambiar producto».
  const [ventanaRed, setVentanaRed] = useState<{ que: 'nuevo' | VentanaRed; id?: string } | null>(null)
  // `extra.redespachos`: los de la maqueta (su servidor de prueba); los de verdad salen de los cambios.
  const redespachos: Redespacho[] = [...(extra?.redespachos ?? []), ...(extra?.cambiosEnvio ?? []).filter(esRedespacho).map((c) => aRedespacho(c) as Redespacho)]
  const redAbierto = ventanaRed?.id ? redespachos.find((r) => r.id === ventanaRed.id) ?? null : null
  const conRed = (aviso: string, r: Redespacho, c?: CambioEnvio) => {
    setExtra((x) => (!x ? x : c ? { ...x, cambiosEnvio: [...(x.cambiosEnvio ?? []).filter((k) => k.id !== c.id), c] }
      : { ...x, redespachos: [r, ...(x.redespachos ?? []).filter((k) => k.id !== r.id)] }))
    setVentanaRed(null)
    onCambio(aviso)
  }
  // La DEVOLUCIÓN (Bruno 21-dic): `extra.devoluciones`, hoy sólo la maqueta (su servidor de prueba).
  const [ventanaDev, setVentanaDev] = useState<{ que: 'nueva' | VentanaDev; id?: string } | null>(null)
  const devoluciones = extra?.devoluciones ?? []
  const devAbierta = ventanaDev?.id ? devoluciones.find((d) => d.id === ventanaDev.id) ?? null : null
  const conDev = (aviso: string, d: Devolucion) => {
    setExtra((x) => (x ? { ...x, devoluciones: [d, ...(x.devoluciones ?? []).filter((k) => k.id !== d.id)] } : x))
    setVentanaDev(null)
    onCambio(aviso)
  }
  const cambiar = () => (eligeDonde ? setDonde('pregunta') : pedidoTN && !enElLocal ? setCambiandoTN(true) : aLaCaja())
  // Empaquetado (Bruno 13-dic: «Candado, como la maqueta»): Tienda Nube ⛔ deja editar el pedido; ya salido, tampoco.
  // Desde «Cambiar producto» de la lista: la ventana de Tienda Nube se abre sola apenas se sabe el pedido (una vez).
  const [autoCambio, setAutoCambio] = useState(accionInicial === 'cambiar')
  // Una venta de prueba es la copia de una del sistema anterior: la Caja ⛔ la ofrece y el servidor la frena con estas palabras.
  const cerradoTN = !pedidoTN ? null : enElLocal ? (fila.prueba ? 'Venta de prueba: buscala con su número del sistema anterior.' : null) : EMPAQUETADO.includes(fila.estadoKey) ? 'Empaquetado: desempaquetar primero.' : SALIDO.includes(fila.estadoKey) ? 'El pedido ya salió.' : null
  const queDonde = donde ?? (autoCambio && eligeDonde && !!extra && !enCambio && !fila.anulada ? 'pregunta' : null)
  const cerrarDonde = () => { setDonde(null); setAutoCambio(false) }
  const ventanaTN = cambiandoTN || (autoCambio && !!pedidoTN && !enElLocal && !cerradoTN && !fila.anulada)
  // La DIFERENCIA de un «Cambiar producto» (Bruno 14/16-dic, maqueta v11): se cobra o se devuelve acá, en la forma de la ficha.
  const dif = !fila.anulada ? extra?.diferencia ?? null : null
  const faltaDif = dif ? dif.pendiente : fila.diferencia?.pendiente ?? 0
  const cobraDif = puedeErp('cobrar')
  const posibles = usePagosPosibles(marca, fila.id, dif, cobraDif, version)
  const [ventanaDif, setVentanaDif] = useState<QueVentana | null>(null)
  // Desde el $ de la lista: «Registrar cobro» se abre solo apenas llega la diferencia (una vez).
  const [autoCobro, setAutoCobro] = useState(accionInicial === 'cobrar')
  const queDif: QueVentana | null = ventanaDif ?? (autoCobro && dif?.estado === 'a_cobrar' && cobraDif ? 'cobrar' : null)
  const abrirDif = (q: QueVentana) => setVentanaDif(q)
  const cerrarDif = () => { setVentanaDif(null); setAutoCobro(false) }
  const noEs = (p: Parameters<typeof noEsEste>[2]) => correr(async () => { await noEsEste(marca, fila.id, p); onCambio('Pago descartado.') }, 'No se pudo guardar.')

  useEffect(() => {
    if (!esPedido) return
    let vivo = true
    leerHistorialDePedido(marca, fila.id).then((x) => { if (vivo) setHistPedido(historialDePedido(x) as Hecho[]) }).catch(() => { if (vivo) setHistPedido([]) })
    return () => { vivo = false }
  }, [marca, fila.id, esPedido, version])

  useEffect(() => {
    if (esPedido) return
    let vivo = true
    // ⚡ 23-nov (Bruno: «la ficha abre muy lento… 5 s»): la ficha se muestra apenas llega la venta; el historial, GN y las
    // cuentas (`venta-extra`) se completan cuando llegan. Antes esperaba a las DOS: en BDI ~0,9 s la venta y ~2,1 s lo otro.
    const fallo = (e: unknown) => { if (vivo) setError(e instanceof Error ? e.message : 'No se pudo leer la venta.') }
    // Desde el panel de Posventa vienen precargadas (se toman una vez, la primera lectura); desde Ventas, ⛔: se lee como siempre.
    const pre = version === 0 ? tomarPrecargaFicha(marca, fila.id) : null
    ;(pre?.venta ?? leerFichaDeVenta(marca, fila.id)).then((f) => { if (vivo) { setFicha(f); setError(null) } }).catch(fallo)
    ;(pre?.extra ?? leerExtraDeVenta(marca, fila.id)).then((x) => { if (vivo) setExtra(x) }).catch(fallo)
    return () => { vivo = false }
  }, [marca, fila.id, esPedido, version])

  async function correr(fn: () => Promise<void>, fallo: string) {
    setTrabajando(true)
    try {
      await fn()
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : fallo)
    } finally {
      setTrabajando(false)
    }
  }

  const dev = ficha?.devolucion ?? null
  // «Cancelar» (Bruno 14-dic): lo que pasó, corto. Una venta de Tienda Nube se cancela A MANO en Tienda Nube (Administración).
  const cancelada = (r: CancelacionHecha) => {
    setAnulando(false)
    const partes = [`Venta ${fila.ref} cancelada.`]
    if (r.pendiente) partes.push(`Pendiente de devolución: ${plata(r.pendiente.monto)}.`)
    else if (r.devolucion?.monto) partes.push(r.devolucion.forma === 'saldo' ? `Quedaron ${plata(r.devolucion.monto)} de saldo a favor.` : `Devolvé ${plata(r.devolucion.monto)} (${r.devolucion.pagos.map((p) => p.medio ?? 'pago').join(', ')}).`)
    if (r.salidaSinCargar) partes.push(`Falta cargar en la Caja la salida de ${plata(r.salidaSinCargar)}.`)
    if (avisoSinAjustar(r.cajas)) partes.push(avisoSinAjustar(r.cajas).trim())
    if (r.tiendaNube) partes.push('Falta cancelarlo en Tienda Nube.')
    if (r.pendiente) partes.push(r.pendiente.tarea ? `${r.pendiente.tarea.error} Avisale a Administración.` : 'Administración tiene la tarea.')
    if (r.ajuste && 'numero' in r.ajuste) partes.push(`Ajuste de stock ${r.ajuste.numero}.`)
    if (r.ajuste && 'error' in r.ajuste) partes.push(`El ajuste de stock no se hizo: ${r.ajuste.error}`)
    const alertas = r.alertas.filter((a) => 'titulo' in a).length
    if (alertas) partes.push(alertas === 1 ? 'Alerta de stock abierta.' : `${alertas} alertas de stock abiertas.`)
    if (r.vuelta === 'a_desarmar') partes.push('Queda «A desarmar».')
    if (r.ncPendiente) partes.push('Tenía factura: falta la nota de crédito.')
    onCambio(partes.join(' '))
  }
  /** Cancelar la falla: como el cambio, pregunta antes (Bruno 20-dic: «que respete la estetica»). */
  async function cancelarFalla(f: FallaEnvio) {
    const ok = await confirmar({ titulo: `¿Cancelar la falla de la venta ${fila.ref}?`, mensaje: `${f.lineas.map((l) => l.nombre).join('\n')}\nFalla → Cancelada`, ok: 'Cancelar falla', cancelar: 'Volver', tono: 'danger' })
    if (!ok) return
    await correr(async () => {
      const r = await accionFallaEnvio('falla-cancelar', marca, { id: f.id, ref: `cancelar-${f.id}` })
      conFallaHecha('Falla cancelada.', r.falla)
    }, 'No se pudo cancelar la falla.')
  }
  async function cancelarDev(d: Devolucion) {
    const ok = await confirmar({ titulo: `¿Cancelar la devolución de la venta ${fila.ref}?`, mensaje: `${d.lineas.map((l) => l.nombre).join('\n')}\nDevolución → Cancelada`, ok: 'Cancelar devolución', cancelar: 'Volver', tono: 'danger' })
    if (!ok) return
    await correr(async () => {
      const r = await accionDevolucion('devolucion-cancelar', marca, { id: d.id, ref: `cancelar-${d.id}` })
      conDev('Devolución cancelada.', r.devolucion)
    }, 'No se pudo cancelar la devolución.')
  }
  async function cancelarEnvio() {
    if (!enCambio) return
    const ok = await confirmar({ titulo: `¿Cancelar ${enCambio.camino === 'retira' ? 'la solicitud' : 'el cambio'} de la venta ${fila.ref}?`, mensaje: `${enCambio.entra.map((x) => x.nombre).join('\n')}\nReservado → Disponible${enCambio.plata?.pagado.total ? `\nPagado ${plata(enCambio.plata.pagado.total)} → Pendiente de devolución` : ''}`, ok: enCambio.camino === 'retira' ? 'Cancelar solicitud' : 'Cancelar cambio', cancelar: 'Volver', tono: 'danger' })
    if (!ok) return
    await correr(async () => {
      const r = await cancelarCambioEnvio(marca, enCambio.id), debe = r.cambio.plata?.a_devolver ?? 0
      conCambio(`${enCambio.camino === 'retira' ? `Solicitud de la venta ${fila.ref} cancelada.` : `Cambio de la venta ${fila.ref} cancelado.`}${debe > 0 ? ` Pendiente de devolución: ${plata(debe)}.` : ''}`, r.cambio)
    }, 'No se pudo cancelar el cambio.')
  }
  async function cancelarRed(r: Redespacho) {
    const ok = await confirmar({ titulo: `¿Cancelar el redespacho de la venta ${fila.ref}?`, mensaje: `${r.lineas.map((l) => l.nombre).join('\n')}\nReservado → Disponible`, ok: 'Cancelar redespacho', cancelar: 'Volver', tono: 'danger' })
    if (!ok) return
    await correr(async () => {
      const x = await cancelarCambioEnvio(marca, r.id)
      conRed(`Redespacho de la venta ${fila.ref} cancelado.`, aRedespacho(x.cambio) as Redespacho, x.cambio)
    }, 'No se pudo cancelar el redespacho.')
  }
  const pendienteDev = dev?.pendiente && !dev.pendiente.registradaEn ? dev.pendiente : null
  async function registrarDev() {
    if (!pendienteDev) return
    const ok = await confirmar({ titulo: '¿Registrar la devolución?', mensaje: `${plata(pendienteDev.monto)}${pendienteDev.medio ? ` · ${nombreMedio(pendienteDev.medio)}` : ''}\nPendiente de devolución → Devuelta`, ok: 'Registrar devolución' })
    if (!ok) return
    await correr(async () => {
      const r = await registrarDevolucion(marca, fila.id)
      onCambio(`Devolución de ${plata(r.monto)} registrada.`)
    }, 'No se pudo registrar la devolución.')
  }

  const corr = extra?.correcciones

  // Adónde fue la plata: la cuenta REAL que dice la ruta de ERP › Cuentas para el medio en este canal (⛔ las cuentas de GN), u
  // otra elegida como excepción (Bruno 29-oct: el TN #135 eligió efectivo y transfirió al alias del local).
  const cuentasReales = extra?.cuentasReales ?? []
  const nombreReal = (id: string | null | undefined) => { const c = cuentasReales.find((x) => x.id === id); return c ? [c.banco, c.nombre, c.titular && c.titular !== 'areben' ? `de ${c.titular[0].toUpperCase()}${c.titular.slice(1)}` : null].filter(Boolean).join(' · ') : null }
  const deLaRuta = medioNuevo ? (rutaVigente(extra?.rutas ?? [], { marca: fila.linea, canal: fila.canal ?? '', medio: medioNuevo, en: fila.ocurridaEn }) as { cuenta_real_id: string | null } | null) : null
  const faltaCuenta = deLaRuta?.cuenta_real_id == null && !cuentaReal && cuentasReales.length > 0 && !!medioNuevo

  // Un cambio de la Caja (Bruno 23-dic, la 33395): la diferencia se cobró en el cambio ⇒ se corrige ahí. El Local, con el PIN de la encargada.
  const esCambioCaja = fila.tipo === 'cambio' && fila.origen === 'caja'
  const cc = extra?.cobroCambio ?? null
  const cobroDelCambio = esCambioCaja && cc && cc.pagos.filter((p) => p.monto > 0).length === 1 ? cc.pagos.find((p) => p.monto > 0)! : null
  const pinDelMedio = esCambioCaja && !puedeErp('corregir-monto')
  const faltaPin = pinDelMedio && (!personaMedio || !/^\d{4}$/.test(pinMedio))
  const efectivoAntes = cobroDelCambio?.medio === 'efectivo' ? cobroDelCambio.monto : 0
  const efectivoDespues = medioNuevo === 'efectivo' ? cobroDelCambio?.monto ?? 0 : 0
  // A Transferencia: el pago de Mercado Pago que entró (Bruno 23-dic). Con la plata en OTRA cuenta (la excepción) ⛔ está en Mercado Pago.
  const cobrosDelMedio = (ficha?.pagos ?? []).filter((p) => p.monto > 0 && !['cuenta', 'saldo', 'entrega', 'gift'].includes(p.medio ?? ''))
  const pideMp = medioAbierto && medioNuevo === 'transferencia' && !cuentaReal && cobrosDelMedio.length === 1
  const pagoMp = usePagoDeCorreccion({ marca, ventaId: fila.id, monto: cobrosDelMedio[0]?.monto ?? 0, activo: pideMp })
  const abrirMedio = () => { pagoMp.limpiar(); setCobrosAbierto(false); setMedioNuevo(''); setCuentaReal(''); setMotivoMedio(''); setPersonaMedio(''); setPinMedio(''); setMedioAbierto(true) }

  const confirmarMedio = () => correr(async () => {
    const r = await corregirMedioDeVenta(marca, fila.id, { medio: medioNuevo, motivo: motivoMedio, ...(cuentaReal ? { cuentaReal } : {}), ...(pagoMp.pago ? { pagoMp: pagoMp.pago } : pagoMp.sinPago && pideMp ? { sinPago: true } : {}), ...(pinDelMedio ? { encargada: { persona: personaMedio, pin: pinMedio } } : {}) })
    setMedioAbierto(false)
    onCambio(`${esCambioCaja ? 'Cambio' : 'Venta'} ${fila.ref}: el cobro de ${plata(r.correccion.monto)} pasó de ${r.correccion.cuenta_antes} a ${r.correccion.cuenta_despues}.${avisoSinAjustar(r.cajas)}`)
  }, 'No se pudo corregir la forma de pago.')

  const cobrosEnPlata = (ficha?.pagos ?? []).filter((p) => p.medio !== 'cuenta' && p.medio !== 'saldo' && p.medio !== 'entrega')
  const montoLeido = Number(String(montoNuevo).replace(/\./g, '').replace(',', '.'))
  const confirmarMonto = () => correr(async () => {
    const r = await corregirMontoDeVenta(marca, fila.id, { monto: montoLeido, motivo: motivoMonto })
    setMontoAbierto(false)
    onCambio(`Venta ${fila.ref}: el cobro pasó de ${plata(r.correccion.monto_antes)} a ${plata(r.correccion.monto_despues)}.${avisoSinAjustar(r.cajas)}`)
  }, 'No se pudo corregir el monto.')

  async function hacerNC() {
    const ok = await confirmar({
      titulo: `¿Hacer la nota de crédito de la venta ${fila.ref}?`,
      mensaje: `Total ${plata(fila.total)}\nNo se puede eliminar.`,
      ok: 'Hacer nota de crédito', tono: 'danger',
    })
    if (!ok) return
    await correr(async () => {
      const r = await notaDeCreditoDeVenta(marca, fila.id)
      onCambio(`Nota de crédito ${r.autorizada.numero} autorizada (CAE ${r.autorizada.cae})${r.ambiente !== 'produccion' ? ', de prueba' : ''}.${r.sinAtar ? ` ${r.sinAtar}` : ''}`)
    }, 'No se pudo hacer la nota de crédito.')
  }

  const debe = fila.saldo > 0 && !esPedido && !faltaDif
  // Lo que se corrige desde «Cobros», con los MISMOS permisos que tenían en el «⋯».
  const accionesCobros = {
    ...(debe && puedeErp('cobrar') ? { registrar: () => { setCobrosAbierto(false); abrirVentana('cobro') } } : {}),
    ...(esCambioCaja
      ? (puedeErp('corregir-medio') && !fila.anulada && !fila.facturada && cobroDelCambio ? { forma: abrirMedio } : {})
      : puedeErp('corregir-medio') && !fila.anulada && !fila.facturada && fila.tipo === 'venta' && extra ? { forma: abrirMedio } : {}),
    ...(puedeErp('corregir-medio') && !fila.anulada && cobrosDelMedio.length === 1 ? { pago: () => { setCobrosAbierto(false); setConectando(true) } } : {}),
    ...(puedeErp('corregir-monto') && !fila.anulada && !fila.facturada && fila.tipo === 'venta' && ficha ? { monto: () => { setCobrosAbierto(false); setMontoNuevo(''); setMotivoMonto(''); setMontoAbierto(true) } } : {}),
    // Con factura se corrige SÓLO la cuenta donde entró la plata (Bruno 17-dic, Stunned #150).
    ...(puedeErp('corregir-medio') && !fila.anulada && fila.facturada && fila.tipo === 'venta' && extra?.cobros?.length && cuentasReales.length ? { cuenta: () => { setCobrosAbierto(false); setCuentaAbierta(true) } } : {}),
  }
  const v = ficha?.venta
  const menu: AccionMenu[] = esPedido ? [] : [
    ...(puedeErp('facturar-venta') && ficha?.facturada && v?.estado === 'anulada' && !ficha.acreditadaEntera ? [{ key: 'nc', label: 'Hacer nota de crédito', icono: 'factura' as const, tone: 'danger' as const, onClick: () => void hacerNC() }] : []),
    ...(puedeErp('facturar-venta') && !fila.facturada && !fila.anulada && fila.tipo === 'venta' ? [{ key: 'fac', label: 'Facturar', icono: 'factura' as const, onClick: () => irACaja('factura', fila.id) }] : []),
    // «Facturar a otra empresa» (Darío 21-dic): la misma ventana de Facturar, que con la venta ya facturada lo ofrece.
    ...(puedeErp('facturar-venta') && fila.facturada && !fila.anulada && fila.tipo === 'venta' ? [{ key: 'fac-otra', label: 'Facturar a otra empresa', icono: 'factura' as const, onClick: () => irACaja('factura', fila.id) }] : []),
  ]
  // «Cancelar» (Bruno 14-dic): rojo de borde y separado; se apaga si el pedido ya salió (es una devolución) o si ⛔ se puede anular.
  const frenoCancelar = fila.anulada ? null : ficha?.puedeAnular ?? (SALIDO.includes(fila.estadoKey) ? 'El pedido ya salió.' : null)
  const faltaEncontrar = extra?.noEncontrado?.estado === 'abierta'
  const noEncontrados = faltaEncontrar ? extra!.noEncontrado!.productos.filter((p) => p.estado === 'falta') : []
  const puedeCancelar = !esPedido && puedeErp('anular') && !fila.anulada
  const puedeRegistrarDev = !!pendienteDev && puedeErp('registrar-devolucion')
  // 📱 En el celular los botones de arriba bajan al pie: la principal es cobrar; lo demás, al «⋯».
  const angosta = usePantallaAngosta()
  const verEnTn: AccionMenu[] = fila.link ? [{ key: 'tn', label: 'Ver el pedido en Tienda Nube ↗', icono: 'abrir', onClick: () => window.open(fila.link!, '_blank', 'noopener') }] : []
  const pasoEnvio = enCambio ? (botonCambioEnvio(enCambio) as BotonEnvio | null) : null
  // «Registrar falla»: una venta online ya entregada o retirada (la misma que se cambia con envío). El plazo de 6 meses lo dice la ventana.
  const registraFalla = conFalla && !esPedido && enElLocal && !!pedidoTN && !fila.anulada && puedeErp('cambiar')
  const pasosFalla = fallas.map((f) => ({ f, b: botonFalla(f) as { abre: VentanaFalla; t: string; pide: string } | null })).filter((x) => x.b && puedeErp(x.b.pide))
  const masFalla: AccionMenu[] = [
    ...pasosFalla.map(({ f, b }) => ({ key: `falla-${f.id}`, label: b!.t, icono: 'cambios' as const, onClick: () => setVentanaFalla({ que: b!.abre, id: f.id }) })),
    ...(registraFalla ? [{ key: 'falla', label: 'Registrar falla', icono: 'cambios' as const, onClick: () => setVentanaFalla({ que: 'registrar' }) }] : []),
  ]
  // Una venta online con envío que ya salió (o volvió), sin otro redespacho en curso.
  const retiraLaVenta = esPedido ? null : extra?.tn ? extra.tn.envioTipo === 'pickup' : extra?.entrega ? extra.entrega.tipo === 'retira' : null
  // Sólo un pedido que SALIÓ y ⛔ se entregó (Bruno 21-dic: «la opcion redespacho solo aparece si el pedido no se entrego»). El servidor lo vuelve a
  // mirar con el Correo (`fechasDe`): lo que volvió también dice «ENTREGADO».
  const redespacha = conRedespacho && !esPedido && !!pedidoTN && !fila.anulada && fila.estadoKey === 'despachado' && retiraLaVenta !== true && !redespachos.some((r) => r.estado === 'en_curso') && puedeErp('cambiar')
  const masRed: AccionMenu[] = redespacha ? [{ key: 'redespacho', label: 'Redespachar', icono: 'envios' as const, onClick: () => setVentanaRed({ que: 'nuevo' }) }] : []
  // Una venta online de Tienda Nube, sin otra devolución abierta. El plazo de 30 días desde que la recibió lo dice la ventana.
  const devuelve = conDevolucion && !esPedido && !!pedidoTN && !fila.anulada && !devoluciones.some((d) => !CERRADAS_DEVOLUCION.includes(d.estado)) && puedeErp('cambiar')
  const pasosDev = devoluciones.map((d) => ({ d, b: botonDevolucion(d) as { abre: VentanaDev; t: string; pide: string } | null })).filter((x) => x.b && puedeErp(x.b.pide))
  const masDev: AccionMenu[] = [
    ...pasosDev.map(({ d, b }) => ({ key: `dev-${d.id}`, label: b!.t, icono: 'pesos' as const, onClick: () => setVentanaDev({ que: b!.abre, id: d.id }) })),
    ...(devuelve ? [{ key: 'devolucion', label: 'Devolución', icono: 'envios' as const, onClick: () => setVentanaDev({ que: 'nueva' }) }] : []),
  ]
  const cambiosVistos = [...(enCambio ? [enCambio] : []), ...conPlata]
  const masEnvio: AccionMenu[] = [
    ...cambiosVistos.filter((c) => c.plata?.favor?.estado === 'a_decidir' && puedeErp('cobrar')).map((c) =>
      ({ key: `envio-favor-${c.id}`, label: `Saldo a favor · ${plata(c.plata!.favor!.lista)}`, icono: 'pesos' as const, onClick: () => setVentanaEnvio({ que: 'favor', id: c.id }) })),
    ...(enCambio && puedeNoVolver(enCambio) && puedeErp('registrar-devolucion') ? [{ key: 'envio-novolvio', label: 'No volvió', icono: 'envios' as const, onClick: () => setVentanaEnvio({ que: 'novolvio', id: enCambio.id }) }] : []),
    ...cambiosVistos.filter((c) => (c.plata?.pendiente_devolucion ?? 0) > 0 && puedeErp('registrar-devolucion'))
      .map((c) => ({ key: `envio-devuelta-${c.id}`, label: `Registrar devolución · ${plata(c.plata!.pendiente_devolucion)}`, icono: 'pesos' as const, onClick: () => setVentanaEnvio({ que: 'devuelta', id: c.id }) })),
  ]
  const pie: PieFicha = esPedido
    ? { principal: puedeErp('cobrar') ? { label: 'Cobrar', onClick: () => abrirVentana('cobro') } : undefined, mas: [...verEnTn, ...(puedeErp('cambiar') && pedidoTN ? [{ key: 'cambio', label: 'Cambiar producto', icono: 'cambios' as const, disabled: !!cerradoTN, hint: cerradoTN ?? undefined, onClick: cambiar }] : [])] }
    : {
        principal: debe && puedeErp('cobrar') ? { label: 'Registrar cobro', onClick: () => abrirVentana('cobro') }
          : pasoEnvio?.abre && puedeErp(pasoEnvio.pide!) ? { label: pasoEnvio.t!, disabled: !!pasoEnvio.traba, onClick: () => setVentanaEnvio({ que: pasoEnvio.abre!, id: enCambio!.id }) }
          : dif?.estado === 'a_cobrar' && cobraDif ? { label: 'Registrar cobro', onClick: () => abrirDif('cobrar') }
          : dif?.estado === 'a_devolver' && cobraDif ? { label: 'Devolver la plata', onClick: () => abrirDif('plata') }
          : dif?.estado === 'pendiente_devolucion' && puedeErp('registrar-devolucion') ? { label: 'Registrar devolución', onClick: () => abrirDif('devuelta') } : undefined,
        otra: puedeErp('editar-venta') ? { label: 'Editar', disabled: fila.anulada, onClick: () => abrirVentana('editar') } : undefined,
        mas: [...verEnTn, { key: 'cobros', label: 'Cobros', icono: 'pesos' as const, disabled: !ficha, onClick: () => setCobrosAbierto(true) }, ...masEnvio, ...masFalla, ...masRed, ...masDev, ...(dif?.estado === 'a_devolver' && cobraDif ? [{ key: 'saldo', label: `Dejar saldo a favor · ${plata(dif.favor!.lista)}`, icono: 'pesos' as const, onClick: () => abrirDif('saldo') }] : []), ...(puedeErp('cambiar') && !enCambio ? [{ key: 'cambio', label: 'Cambiar producto', icono: 'cambios' as const, disabled: fila.anulada || (!esPedido && fila.origen === 'tn' && !ficha) || !!cerradoTN, hint: cerradoTN ?? undefined, onClick: cambiar }] : []), ...menu,
          ...(puedeRegistrarDev ? [{ key: 'devolucion', label: 'Registrar devolución', icono: 'pesos' as const, onClick: () => void registrarDev() }] : []),
          ...(puedeCancelar ? [{ key: 'cancelar', label: 'Cancelar', icono: 'anular' as const, tone: 'danger' as const, disabled: !ficha || !dev || !!frenoCancelar, hint: frenoCancelar ?? undefined, onClick: () => setAnulando(true) }] : [])],
      }
  const hechos: Hecho[] = ficha ? ([...historialDeVenta(ficha, { ...extra, tn: extra?.tn ?? undefined }), ...hechosDeCambioEnvio(cambiosEnvio, { plata, deposito: (d: string) => NOMBRE_DEPOSITO[d as keyof typeof NOMBRE_DEPOSITO] ?? d, cuando: cuandoCorto }), ...hechosDeFalla(fallas, { plata }), ...hechosDeRedespacho(redespachos, { plata }), ...hechosDeDevolucion(devoluciones, { plata })] as Hecho[]).sort((a, b) => Date.parse(a.cuando) - Date.parse(b.cuando)) : []
  const nota = extra?.nota ?? fila.nota
  // El importe de cada producto YA tiene restado su descuento (`nueva-venta.core.js`); el del pago (efectivo, transferencia…)
  // es aparte: base − monto de cada pago. Se detallan los dos.
  const descProductos = (ficha?.lineas ?? []).filter((l) => !l.devuelta).reduce((a, l) => a + descuentoDeLinea(l), 0)
  const descPagos = (ficha?.pagos ?? []).filter((p) => p.base != null && p.base > p.monto).map((p) => ({ texto: `Descuento ${p.cuenta ?? p.medio ?? 'del pago'}${p.porcentaje ? ` ${p.porcentaje}%` : ''}`, monto: p.base! - p.monto }))
  const descuentos = descProductos + descPagos.reduce((a, d) => a + d.monto, 0)
  // 27-nov (Bruno, #7588: «la reparte entre los productos el envio»): el envío y el descuento de TN/GN viven en la venta, ⛔ en un
  // renglón ni en el pago ⇒ sin mostrarlos, los productos ⛔ llegaban al total. `resto` = lo que falta para cerrar: positivo es
  // un descuento (cupón, transferencia de TN), negativo un ajuste del mayorista. Sólo en una venta: un cambio cierra distinto.
  const envio = ficha?.envio ?? 0
  const sumaProductos = (ficha?.lineas ?? []).filter((l) => !l.devuelta).reduce((a, l) => a + l.importe, 0)
  const resto = v && v.tipo === 'venta' ? Math.round((sumaProductos - descPagos.reduce((a, d) => a + d.monto, 0) + envio - v.total) * 100) / 100 : 0
  // La bonificación y el descuento de la forma de pago de la DIFERENCIA van con su nombre; lo que queda es el «Descuento» de siempre.
  const difDesc = dif ? descuentosDeDiferencias(extra?.correcciones?.correcciones ?? [], dif.eventos) : null
  const otroResto = resto - (difDesc ? difDesc.bonificacion + difDesc.descuento : 0)
  const otroDesc = Math.abs(otroResto) >= 1 ? otroResto : 0

  // ── La forma de la maqueta v6.6 (Bruno 13-dic): cabecera de color, tarjetas con íconos, productos dibujados, historial con íconos. ──
  const tnNumero = esPedido ? fila.ref.replace(/^#/, '') : extra?.tn?.numero ?? null
  const retira = esPedido ? null : extra?.tn ? extra.tn.envioTipo === 'pickup' : extra?.entrega ? extra.entrega.tipo === 'retira' : null
  const estadoChip = ESTADO[(fila.estadoVisto ?? fila.estadoKey) as keyof typeof ESTADO]
  const cobroChip = COBRO[fila.cobroKey as keyof typeof COBRO]
  const descTotal = Math.round((descuentos + Math.max(otroDesc, 0) + (difDesc ? difDesc.bonificacion + difDesc.descuento : 0)) * 100) / 100
  // Lo que va grande arriba a la derecha: lo que falta cobrar, lo que sobró (con el Total chico abajo) o el Total.
  const grande: [string, number, string | undefined] = debe || esPedido ? ['Pendiente', fila.saldo, 'var(--mo-warning-ink)']
    : faltaDif > 0.01 ? ['Pendiente', fila.saldo > 0 ? fila.saldo : faltaDif, 'var(--mo-warning-ink)']
      : faltaDif < -0.01 ? [(dif ? dif.estado === 'pendiente_devolucion' : fila.diferencia?.pidePlata) ? 'Pendiente de devolución' : 'A devolver', -faltaDif, 'var(--mo-info)']
        : ['Total', fila.total, undefined]
  const conBorde = angosta ? 'var(--ctn-pad, 16px)' : '24px'
  const esFunda = fila.linea === 'bdi'
  const Producto = ({ nombre, sku, valores, cantidad, precio, marcas }: { nombre: string; sku?: string | null; valores: string[]; cantidad: number; precio?: number; marcas?: React.ReactNode }) => (
    <div className="prod">
      <Miniatura foto={fotoDe(nombre, sku)} w={34} si_no={esFunda ? <Funda valores={valores} w={34} /> : <Cu k="bolsa" tono="ne" tam="s" />} />
      <div className="x" style={{ minWidth: 0 }}>
        <div className="n">{nombre}</div>
        <div className="m"><ChipsVar valores={valores} />{cantidad > 1 && <span className="mini">× {cantidad}</span>}{marcas}</div>
      </div>
      {precio != null && <span className="pr">{plata(precio)}</span>}
    </div>
  )

  return (
    <FichaCostado abierta ventana sinMargen onCerrar={onCerrar} etiqueta={`Ficha de la venta ${fila.ref}`} pie={pie}
      titulo={<span className="ctn" style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}><Cu k="bolsa" tono="br" tam="s" /><b style={{ fontSize: 15, color: 'var(--mo-ink)' }}>{esPedido ? `Pedido ${fila.ref}` : `Venta ${fila.ref}`}</b><span>{cuandoCorto(fila.pedidoEn)}</span></span>}>
      <div className="ctn ficha-venta">
      {ventanaTN && pedidoTN && (
        <CambiarProductoTN marca={marca} tienda={pedidoTN.tienda} tnId={pedidoTN.tnId} ventaId={esPedido ? null : fila.id} ventaRef={fila.ref} eliminar={eliminando} noEncontrados={noEncontrados}
          onCerrar={() => { setCambiandoTN(false); setEliminando(null); setAutoCambio(false) }} onCambio={(texto) => { setCambiandoTN(false); setEliminando(null); setAutoCambio(false); onCambio(texto) }} />
      )}

      <div className="hero" style={angosta ? { padding: '16px' } : undefined}>
        <div className="quien">
          <span className="ava" aria-hidden>{iniciales(fila.cliente)}</span>
          <div style={{ minWidth: 0 }}>
            <h2 style={{ overflowWrap: 'anywhere' }}>{fila.cliente}</h2>
            <div className="fila">
              {fila.link && <a className="lnk" href={fila.link} target="_blank" rel="noopener noreferrer" title="Ver el pedido en Tienda Nube"><I k="bolsa" c="ic14" />{tnNumero ? `Pedido ${tnNumero}` : 'Tienda Nube'}<I k="afuera" c="ic14" /></a>}
              {retira === true && <span className="pill t-br"><I k="tienda" />Retira</span>}
              {retira === false && <span className="pill t-ne"><I k="camion" />{extra?.entrega?.tipo === 'cadete' ? 'Cadete' : 'Envío'}</span>}
              {estadoChip && <span className={`pill t-${TONO[estadoChip[0]] ?? 'ne'}`}><I k="caja" />{estadoChip[1]}</span>}
              {cobroChip && <span className={`pill t-${TONO[cobroChip[0]] ?? 'ne'}`}><I k={fila.cobroKey === 'a_devolver' ? 'reloj' : fila.cobroKey === 'a_favor' ? 'baja' : fila.diferencia ? 'sube' : 'check'} />{cobroChip[1]}</span>}
              {fila.prueba && <span className="pill t-wa">Prueba</span>}
            </div>
          </div>
        </div>
        <div className="tot">
          <div className="k">{grande[0]}</div>
          <div className="n num" style={grande[2] ? { color: grande[2] } : undefined}><small>$</small>{Math.round(grande[1]).toLocaleString('es-AR')}</div>
          {!!faltaDif && <div className="sub num">Total {plata(fila.total)}</div>}
          {!esPedido && descTotal >= 1 && <span className="pill t-ok"><I k="etiqueta" />− {plata(descTotal)}</span>}
        </div>
      </div>

      {hecho && (
        <div className="aviso hecho" role="status" style={angosta ? { margin: '16px 16px 0' } : undefined}><I k="check" c="ic16" /><span>{hecho}</span>
          {cerrarHecho && <button type="button" className="ib" aria-label="Cerrar el aviso" onClick={cerrarHecho}><I k="x" c="ic16" /></button>}</div>
      )}

      {/* Con un «Cambiar producto» la diferencia va arriba, en los botones y debajo del Total (Bruno 15-dic: «pierde la forma la ficha»). */}
      {dif || faltaDif ? null : !esPedido && corr?.correcciones.length && !corr.aCuenta && corr.diferencia > 0.01 ? (
        <div className="aviso" style={angosta ? { margin: '16px 16px 0' } : undefined}><Cu k="sube" tono="wa" tam="s" /><span>A cobrar</span><span className="num">{plata(corr.diferencia)}</span></div>
      ) : !esPedido && corr?.correcciones.length && !corr.aCuenta && corr.diferencia < -0.01 ? (
        <div className="aviso" style={{ background: 'var(--mo-info-bg)', borderColor: '#b9e6fe', color: 'var(--mo-info)', ...(angosta ? { margin: '16px 16px 0' } : {}) }}><Cu k="baja" tono="in" tam="s" /><span>A devolver</span><span className="num">{plata(-corr.diferencia)}</span></div>
      ) : null}

      {!angosta && <div className="acc">
        {debe && puedeErp('cobrar') && <button type="button" className="b p" onClick={() => abrirVentana('cobro')}><I k="plata" c="ic16" />Registrar cobro</button>}
        {cambiosVistos.map((c) => <BotonesEnvio key={c.id} c={c} puede={puedeErp} abrir={(que) => setVentanaEnvio({ que, id: c.id })} />)}
        {pasosFalla.map(({ f, b }) => <button key={f.id} type="button" className="b p" onClick={() => setVentanaFalla({ que: b!.abre, id: f.id })}><I k={b!.abre === 'revisar' ? 'check' : b!.abre === 'foto' ? 'camara' : b!.abre === 'ofrecer' ? 'pide' : 'plata'} c="ic16" />{b!.t}</button>)}
        {registraFalla && <button type="button" className="b suave" onClick={() => setVentanaFalla({ que: 'registrar' })}><I k="cambio" c="ic16" />Registrar falla</button>}
        {redespacha && <button type="button" className="b suave" onClick={() => setVentanaRed({ que: 'nuevo' })}><I k="camion" c="ic16" />Redespachar</button>}
        {pasosDev.map(({ d, b }) => <button key={d.id} type="button" className="b p" onClick={() => setVentanaDev({ que: b!.abre, id: d.id })}><I k={b!.abre === 'recibir' ? 'retorno' : b!.abre === 'etiqueta' ? 'etiqueta' : 'plata'} c="ic16" />{b!.t}</button>)}
        {devuelve && <button type="button" className="b suave" onClick={() => setVentanaDev({ que: 'nueva' })}><I k="retorno" c="ic16" />Devolución</button>}
        {dif && <BotonesDiferencia d={dif} cobra={cobraDif} registra={puedeErp('registrar-devolucion')} abrir={abrirDif} />}
        {esPedido && puedeErp('cobrar') && <button type="button" className="b p" onClick={() => abrirVentana('cobro')}><I k="plata" c="ic16" />Cobrar</button>}
        {/* Con un «Producto no encontrado» abierto, cambiar y cancelar van en su tarjeta: ⛔ dos veces. */}
        {!faltaEncontrar && puedeErp('cambiar') && !enCambio && (!esPedido || pedidoTN) && (cerradoTN ? <>
          <button type="button" className="b" disabled title={cerradoTN}><I k="candado" c="ic16" />Cambiar producto</button>
          {EMPAQUETADO.includes(fila.estadoKey) && <span className="pill t-ne" title={cerradoTN}><I k="caja" />Empaquetado</span>}
        </> : <button type="button" className="b suave" disabled={fila.anulada || (!esPedido && fila.origen === 'tn' && !ficha)} onClick={cambiar}><I k="cambio" c="ic16" />Cambiar producto</button>)}
        {!esPedido && puedeErp('editar-venta') && <button type="button" className="b" disabled={fila.anulada} onClick={() => abrirVentana('editar')}><I k="lapiz" c="ic16" />Editar</button>}
        {!esPedido && <button type="button" className="b" disabled={!ficha} onClick={() => setCobrosAbierto(true)}><I k="plata" c="ic16" />Cobros</button>}
        {menu.length > 0 && <MenuAcciones acciones={menu} etiqueta={`Más acciones de la venta ${fila.ref}`} vertical />}
        {puedeCancelar && !faltaEncontrar && <><span style={{ flex: 1 }} />
          <button type="button" className="b ro" disabled={!ficha || !dev || !!frenoCancelar} title={frenoCancelar ?? undefined} onClick={() => setAnulando(true)}><I k="anular" c="ic16" />Cancelar</button></>}
      </div>}

      <div className="fv-avisos" style={{ padding: `0 ${conBorde}` }}>
        {error && <Notice tone="danger" onClose={() => setError(null)}>{error}</Notice>}
        {extra?.noEncontrado && <NoEncontrado x={extra.noEncontrado} cliente={fila.cliente ?? null} marca={marca === 'bdi' ? 'BDI' : 'Zattia'} trabajando={trabajando}
          onEncontrado={(linea) => void correr(async () => { const r = await accionNoEncontrado('no-encontrado-encontrado', marca, { ventaId: fila.id, variante: linea }); setExtra((k) => (k ? { ...k, noEncontrado: r.incidencia } : k)) }, 'No se pudo guardar.')}
          onAvisada={() => void correr(async () => { const r = await accionNoEncontrado('no-encontrado-avisada', marca, { ventaId: fila.id }); setExtra((k) => (k ? { ...k, noEncontrado: r.incidencia } : k)) }, 'No se pudo guardar.')}
          onCambiar={puedeErp('cambiar') && pedidoTN && !cerradoTN && !fila.anulada ? cambiar : null}
          // Sólo si queda otro producto en el pedido: sacar el único es cancelar la venta.
          onEliminar={puedeErp('cambiar') && pedidoTN && !cerradoTN && !fila.anulada && !enElLocal && (ficha?.lineas.filter((l) => l.cantidad > 0).length ?? 0) > 1 ? (p) => { setEliminando(p); setCambiandoTN(true) } : null} onCancelar={puedeCancelar && !frenoCancelar ? () => setAnulando(true) : null} />}
        {esPedido && fila.entregadoSinCobrar && <Notice tone="danger"><b>Entregado sin cobrar</b>: ya no reserva stock.</Notice>}
        {esPedido && fila.paraCancelar && <Notice tone="danger"><b>{fila.dias} días sin pagar</b>: cancelalo en Tienda Nube.</Notice>}
        {esPedido && fila.paraDesarmar && <Notice tone="danger"><b>Pago anulado</b>: hay que desarmar el pedido.</Notice>}
        {!esPedido && ficha && <>
          {v?.prueba && <Notice tone="warning">Venta de prueba: no mueve el stock.</Notice>}
          {ficha.sinCreditoGN && <Notice tone="neutral">Vendida a cuenta a un cliente sin crédito.</Notice>}
          {ficha.anulacion && <Notice tone="danger">Anulada el {cuandoCorto(ficha.anulacion.anuladaEn)} por {ficha.anulacion.usuario}: «{ficha.anulacion.motivo}».</Notice>}
          {pendienteDev && (
            <div className="fv-devolver" role="region" aria-label="Falta devolver la plata">
              <div className="cab"><Cu k="reloj" tono="wa" tam="s" /><b>Falta devolver la plata</b><span className="num">{plata(pendienteDev.monto)}</span></div>
              <ol>
                {fila.origen === 'tn' && <li><span>Cancelá el pedido{tnNumero ? ` #${tnNumero}` : ''} en Tienda Nube.</span>
                  {fila.link && <button type="button" className="b" onClick={() => window.open(fila.link!, '_blank', 'noopener')}><I k="afuera" c="ic16" />Abrir en Tienda Nube</button>}</li>}
                <li><span>Devolvé {plata(pendienteDev.monto)}{pendienteDev.medio ? ` por ${nombreMedio(pendienteDev.medio)}` : ''}{fila.origen === 'tn' ? ' desde Tienda Nube' : ''}.</span></li>
                <li><span>Registrá la devolución: el cobro pasa a «Devuelta».</span>
                  {puedeRegistrarDev
                    ? <button type="button" className="b p" disabled={trabajando} onClick={() => void registrarDev()}><I k="baja" c="ic16" />Registrar devolución</button>
                    : <span className="quien">Lo hace Administración.</span>}</li>
              </ol>
            </div>
          )}
          {ficha.anulacion && ficha.anulacion.vuelta !== 'ya' && dev && !dev.volvio && (
            <DesarmeVenta marca={marca} ficha={ficha} refVenta={fila.ref} onListo={onCambio} />
          )}
          {extra?.cobroEnEntrega?.porVerificar && <Notice tone="warning"><b>Transferencia</b> cobrada al entregar: falta validarla en Pagos recibidos.</Notice>}
        </>}
      </div>

      {esPedido ? (
        <div className="fb" style={angosta ? { padding: 16 } : undefined}>
          <section>
            <div className="h3">{fila.entregadoSinCobrar ? 'Productos' : 'Productos reservados'}{fila.unidades != null && <span className="cnt">{fila.unidades}</span>}</div>
            {(fila.prendas ?? []).map((x, i) => (
              <Producto key={`${x.sku ?? x.nombre}-${i}`} nombre={x.nombre ?? x.sku ?? 'Sin nombre'} sku={x.sku} valores={x.sku ? [x.sku] : []} cantidad={x.cantidad} />
            ))}
          </section>
          <div className="datos">
            <div className="dato"><Cu k="bolsa" tono="in" tam="s" /><span style={{ minWidth: 0 }}><span className="k">Entró</span><span className="v">{`${cuandoCorto(fila.pedidoEn)}${fila.dias != null ? ` · ${fila.dias === 0 ? 'hoy' : fila.dias === 1 ? 'hace 1 día' : `hace ${fila.dias} días`}` : ''}`}</span></span></div>
            <div className="dato"><Cu k="tarjeta" tono="ok" tam="s" /><span style={{ minWidth: 0 }}><span className="k">Eligió pagar con</span><span className="v">{fila.medio ?? '—'}</span></span></div>
            <div className="dato"><Cu k="tienda" tono="vi" tam="s" /><span style={{ minWidth: 0 }}><span className="k">Tienda</span><span className="v">{LINEA[fila.linea] ?? fila.linea}</span></span></div>
          </div>
          {histPedido && histPedido.length > 0 && (
            <section style={{ gridColumn: '1 / -1' }}>
              <div className="h3">Historial</div>
              <ListaHechos hechos={histPedido} />
            </section>
          )}
        </div>
      ) : !ficha ? (
        <div style={{ padding: conBorde, color: color.mut }}>Leyendo…</div>
      ) : (
        <div className="fb" style={angosta ? { padding: 16 } : undefined}>
          <section style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div>
              <div className="h3">Productos <span className="cnt">{ficha.lineas.filter((l) => !l.devuelta).reduce((a, l) => a + l.cantidad, 0)}</span></div>
              {ficha.lineas.map((l) => (
                <Producto key={l.id} nombre={l.nombre ?? 'Sin nombre'} sku={l.sku} valores={valoresDe(l.talleNombre ?? l.talle)} cantidad={l.cantidad} precio={l.importe}
                  marcas={<>
                    {l.agregada && <span className="pill t-ok" title="Agregado" aria-label="Agregado"><I k="mas" /></span>}
                    {l.devuelta && <span className="mini">devuelta</span>}
                    {l.cantidadOriginal != null && <span className="mini">eran {l.cantidadOriginal}</span>}
                    {descuentoDeLinea(l) > 0 ? <span className="mini">descuento {plata(descuentoDeLinea(l))}</span> : null}
                  </>} />
              ))}
              {/* Darío 19-nov: el pago ⛔ se resta acá (va en «Forma de pago»); lo que se detalla es el DESCUENTO, si hubo. */}
              <div className="cuentas">
                {(descuentos > 0 || envio > 0 || otroDesc !== 0 || (!!difDesc && difDesc.bonificacion + difDesc.descuento > 0)) && <>
                  <div className="r"><span style={{ color: 'var(--mo-mut)' }}>Subtotal</span><span className="num">{plata(v!.total + descuentos + otroDesc + (difDesc ? difDesc.bonificacion + difDesc.descuento : 0) - envio)}</span></div>
                  {descProductos > 0 && <div className="r" style={{ color: 'var(--mo-success-ink)' }}><span style={{ display: 'flex', gap: 6, alignItems: 'center' }}><I k="etiqueta" c="ic14" />Descuento en productos</span><span className="num">− {plata(descProductos)}</span></div>}
                  {descPagos.map((d, i) => <div key={i} className="r" style={{ color: 'var(--mo-success-ink)' }}><span style={{ display: 'flex', gap: 6, alignItems: 'center' }}><I k="etiqueta" c="ic14" />{d.texto}</span><span className="num">− {plata(d.monto)}</span></div>)}
                  {otroDesc > 0 && <div className="r" style={{ color: 'var(--mo-success-ink)' }}><span style={{ display: 'flex', gap: 6, alignItems: 'center' }}><I k="etiqueta" c="ic14" />Descuento</span><span className="num">− {plata(otroDesc)}</span></div>}
                  {!!difDesc && difDesc.bonificacion > 0 && <div className="r" style={{ color: 'var(--mo-success-ink)' }}><span>Bonificación</span><span className="num">− {plata(difDesc.bonificacion)}</span></div>}
                  {!!difDesc && difDesc.descuento > 0 && <div className="r" style={{ color: 'var(--mo-success-ink)' }}><span>{difDesc.formas.join(' + ')} sobre la diferencia</span><span className="num">− {plata(difDesc.descuento)}</span></div>}
                  {otroDesc < 0 && <div className="r" style={{ color: 'var(--mo-mut)' }}><span>Ajuste</span><span className="num">+ {plata(-otroDesc)}</span></div>}
                  {envio > 0 && <div className="r" style={{ color: 'var(--mo-mut)' }}><span>Envío</span><span className="num">+ {plata(envio)}</span></div>}
                </>}
                <div className="r t"><span>Total</span><span className="num">{plata(v!.total)}</span></div>
                {debe && <div className="r" style={{ fontWeight: 700, color: 'var(--mo-warning-ink)' }}><span>Pendiente</span><span className="num">{plata(fila.saldo)}</span></div>}
                {dif && <PagosDiferencia d={dif} ficha={ficha} posibles={posibles} cobra={cobraDif} abrir={abrirDif} noEs={(p) => void noEs(p)} trabajando={trabajando} />}
              </div>
            </div>
            {dif && (
              <TarjetaCambio d={dif} ficha={ficha} correcciones={extra?.correcciones?.correcciones ?? []} puedeCambiar={puedeErp('cambiar') && !!pedidoTN} cobra={cobraDif}
                trabaProducto={EMPAQUETADO.includes(fila.estadoKey) ? 'Ya está preparado.' : SALIDO.includes(fila.estadoKey) ? 'Ya salió.' : null}
                trabaPlata={SALIDO.includes(fila.estadoKey) ? 'Ya salió.' : null} onProducto={cambiar} abrir={abrirDif} />
            )}
            {fallas.filter((f) => f.estado !== 'cancelada').map((f) => <TarjetaFalla key={f.id} f={f} nombre={fila.cliente ?? null} puede={puedeErp} abrir={(que) => setVentanaFalla({ que, id: f.id })} onCancelar={puedeErp('cambiar') ? () => void cancelarFalla(f) : null} />)}
            {devoluciones.filter((d) => d.estado !== 'cancelada').map((d) => <TarjetaDevolucion key={d.id} d={d} puede={puedeErp} abrir={(que) => setVentanaDev({ que, id: d.id })} onCancelar={puedeErp('cambiar') ? () => void cancelarDev(d) : null} />)}
            {redespachos.filter((r) => r.estado !== 'cancelado').map((r) => <TarjetaRedespacho key={r.id} r={r} puede={puedeErp} abrir={(que) => setVentanaRed({ que, id: r.id })} onCancelar={!extra?.redespachos?.includes(r) && puedeErp('cambiar') ? () => void cancelarRed(r) : null} />)}
            {cambiosVistos.map((c) => (
              <TarjetaEnvio key={c.id} c={c} trabajando={trabajando} puede={puedeErp} abrir={(que) => setVentanaEnvio({ que, id: c.id })} onCancelar={c === enCambio && !c.enviado_en && puedeErp('cambiar') ? () => void cancelarEnvio() : null}>
                {c.camino !== 'retira' && <CuentaEnvio c={c} posibles={c.id === esperaPago?.id ? posiblesEnvio : []} cobra={puedeErp('cobrar')} trabajando={trabajando} conectar={(p) => setVentanaEnvio({ que: { conectar: p }, id: c.id })}
                  noEs={(p) => void correr(async () => { const r = await noEsEsteEnvio(marca, c, p); conCambio('Pago descartado.', r.cambio) }, 'No se pudo guardar.')} />}
              </TarjetaEnvio>
            ))}
            {nota ? (
              <div style={{ display: 'flex', gap: space[3], alignItems: 'flex-start', padding: '12px 14px', borderRadius: 12, background: 'var(--mo-warning-bg)', border: '1px solid var(--mo-warning-border)' }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: font.sm, color: 'var(--mo-warning-ink)', fontWeight: weight.semibold }}>Nota · <span style={{ fontWeight: weight.normal }}>{nota.de}</span></div>
                  <div style={{ color: color.ink, overflowWrap: 'anywhere' }}>{nota.texto}</div>
                </div>
                {!fila.anulada && <Button size="sm" variant="ghost" onClick={() => abrirVentana('editar')}>Editar</Button>}
              </div>
            ) : null /* Darío 19-nov: «Agregar nota» no se entendía; la nota se carga en Editar. */}
            {!dif && !!corr?.correcciones.length && (corr.aCuenta || Math.abs(corr.diferencia) <= 0.01) && (
              <Notice tone="neutral">
                <b>Venta corregida</b>: total {plata(corr.total ?? v!.total)}{v?.totalOriginal != null && v.totalOriginal !== (corr.total ?? v.total) ? ` (era ${plata(v.totalOriginal)})` : ''}{corr.aCuenta ? ' · cargado en la cuenta.' : <> · cobrado {plata(corr.cobrado ?? 0)}. Lo cobrado coincide.</>}
              </Notice>
            )}
          </section>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20, minWidth: 0 }}>
            <div className="datos">
              {/* Darío 19-nov: Canal (era «Origen», que ya decía el canal y la línea) · Vendedor · Ubicación · Forma de pago. */}
              <Dato k="bolsa" tono="in" titulo="Canal">{fila.origenTexto}</Dato>
              <Dato k="tarjeta" tono="ok" titulo={ficha.pagos.length > 1 ? 'Formas de pago' : 'Forma de pago'}>
                {ficha.pagos.length ? ficha.pagos.map((p) => `${p.medio === 'cuenta' ? 'A cuenta' : p.cuenta ?? p.medio ?? 'Pago'}${ficha.pagos.length > 1 ? ` · ${plata(p.monto)}` : ''}`).join(' + ') : '—'}
              </Dato>
              <Dato k="deposito" tono="vi" titulo="Ubicación">{NOMBRE_DEPOSITO[v!.deposito as keyof typeof NOMBRE_DEPOSITO] ?? v!.deposito}</Dato>
              <Dato k="factura" tono="wa" titulo="Factura">{fila.factura ? `${fila.factura.numero}${fila.factura.de === 'gn' ? ' (GN)' : ''}` : 'Sin factura'}</Dato>
              {puedeErp('facturar-venta') && fila.origen === 'caja' && fila.tipo === 'venta' && !fila.anulada && <DatoTicketMail marca={marca} fila={fila} />}
              <Dato k="persona" tono="ne" titulo="Vendedor">{extra?.vendedor || fila.vendio}</Dato>
              {extra?.entrega && <Dato k={extra.entrega.tipo === 'retira' ? 'tienda' : 'camion'} tono="ne" titulo="Entrega">{[ENTREGA[extra.entrega.tipo], extra.entrega.direccion].filter(Boolean).join(' · ')}</Dato>}
              {extra?.cobroEnEntrega && <Dato k="billete" tono="ok" titulo="Contraentrega">{[extra.cobroEnEntrega.formaPago ? COBRO_EN_ENTREGA[extra.cobroEnEntrega.formaPago] : null, extra.cobroEnEntrega.entrego, extra.cobroEnEntrega.fecha ? cuandoCorto(extra.cobroEnEntrega.fecha) : null].filter(Boolean).join(' · ')}</Dato>}
              {extra?.gnNumero && <Dato k="factura" tono="ne" titulo="Sistema anterior">{`venta ${extra.gnNumero}`}</Dato>}
            </div>
            <section>
              <div className="h3">Historial</div>
              <ListaHechos hechos={hechos} />
              {extra?.motor && <span style={{ fontSize: font.sm, color: color.mut2 }}>No se pudo leer el historial.</span>}
              {!puede.editar && !extra?.motor && <span style={{ fontSize: font.sm, color: color.mut2 }}>Editar todavía no está disponible.</span>}
            </section>
          </div>
        </div>
      )}
      </div>

      {queDonde === 'pregunta' && <DondeCambia ventaRef={fila.ref} onLocal={() => { cerrarDonde(); aLaCaja() }} onEnvio={() => setDonde('envio')} onRetira={conRetiro && ofreceRetiro(fila.linea) ? () => setDonde('retira') : undefined} onCerrar={cerrarDonde} />}
      {/* Bruno 21-dic: la falla arranca SIEMPRE como falla; en el local o con envío se elige con la respuesta. */}
      <ClientaFalla.Provider value={fila.cliente ?? null}>
      {ventanaFalla?.que === 'registrar' && <RegistrarFalla marca={marca} ventaId={fila.id} ventaRef={fila.ref} onCerrar={() => setVentanaFalla(null)} onHecho={conFallaHecha} />}
      {ventanaFalla?.que === 'revisar' && fallaAbierta && <RevisarFalla f={fallaAbierta} ventaRef={fila.ref} onCerrar={() => setVentanaFalla(null)} onHecho={conFallaHecha} />}
      {ventanaFalla?.que === 'foto' && fallaAbierta && <CargarFoto f={fallaAbierta} ventaRef={fila.ref} onCerrar={() => setVentanaFalla(null)} onHecho={conFallaHecha} />}
      {ventanaFalla?.que === 'devolver' && fallaAbierta && <CompletarDevolucion f={fallaAbierta} ventaRef={fila.ref} onCerrar={() => setVentanaFalla(null)} onHecho={conFallaHecha} />}
      {ventanaFalla?.que === 'ofrecer' && fallaAbierta && <EnviarPropuesta f={fallaAbierta} ventaRef={fila.ref} admin={puedeErp('revisar-falla')} onCerrar={() => setVentanaFalla(null)} onHecho={conFallaHecha} />}
      {ventanaFalla?.que === 'responder' && fallaAbierta && <ResponderFalla f={fallaAbierta} ventaRef={fila.ref} admin={puedeErp('revisar-falla')} onCerrar={() => setVentanaFalla(null)}
        onEnviarOtro={() => { setVentanaFalla(null); setEnviarFalla({ id: fallaAbierta.id, lineas: fallaAbierta.lineas.map((l) => ({ linea_id: l.linea_id, cantidad: l.cantidad })), vuelve: (fallaAbierta.numeros as { vuelve?: boolean } | null)?.vuelve ?? null }) }}
        onCambiarEnLocal={() => { setVentanaFalla(null); irACaja('cambio', fila.numero != null ? String(fila.numero) : undefined, { id: fallaAbierta.id, lineas: fallaAbierta.lineas.map((l) => ({ linea_id: l.linea_id, cantidad: l.cantidad, nombre: l.nombre })) }) }}
        onHecho={conFallaHecha} />}
      {ventanaDev?.que === 'nueva' && <NuevaDevolucion marca={marca} ventaId={fila.id} ventaRef={fila.ref} onCerrar={() => setVentanaDev(null)} onHecho={conDev} />}
      {devAbierta && ventanaDev && ventanaDev.que !== 'nueva' && <VentanasDevolucion que={ventanaDev.que} d={devAbierta} ventaRef={fila.ref} onCerrar={() => setVentanaDev(null)} onHecho={conDev} />}
      </ClientaFalla.Provider>
      {ventanaRed?.que === 'nuevo' && <VentanaRedespacho marca={marca} ventaId={fila.id} ventaRef={fila.ref} onCerrar={() => setVentanaRed(null)} onHecho={conRed} />}
      {redAbierto && ventanaRed && ventanaRed.que !== 'nuevo' && (() => {
        const p = { r: redAbierto, marca, ventaRef: fila.ref, onCerrar: () => setVentanaRed(null), onHecho: conRed }
        return { etiqueta: <EtiquetaRedespacho {...p} />, preparar: <PrepararRedespacho {...p} />, recibir: <RecibirEscaneando marca={marca} origen="cambio" id={redAbierto.id} onCerrar={p.onCerrar} onHecho={(aviso, x) => conRed(aviso, aRedespacho(x.cambio!) as Redespacho, x.cambio)} />, novolvio: <NoVolvioRedespacho {...p} />, reclamo: <ReclamoRedespacho {...p} /> }[ventanaRed.que]
      })()}
      {(queDonde === 'envio' || queDonde === 'retira') && <VentanaEnvio retira={queDonde === 'retira'} marca={marca} linea={fila.linea} ventaId={fila.id} ventaRef={fila.ref} onCerrar={cerrarDonde} onHecho={(aviso, c) => { cerrarDonde(); conCambio(aviso, c) }} />}
      {enviarFalla && <VentanaEnvio marca={marca} linea={fila.linea} ventaId={fila.id} ventaRef={fila.ref} falla={enviarFalla} onCerrar={() => setEnviarFalla(null)} onHecho={(aviso, c) => {
        // La falla quedó resuelta con el cambio (lo hizo el motor); hasta releer la ficha, se ve así.
        const id = enviarFalla.id
        setExtra((x) => (x ? { ...x, fallasEnvio: (x.fallasEnvio ?? []).map((k) => (k.id === id ? { ...k, estado: 'resuelta' as const, respuesta: 'enviar' as const } : k)) } : x))
        setEnviarFalla(null); conCambio(aviso, c)
      }} />}
      {ventanaEnvio && cambioAbierto && <VentanaPlataEnvio que={ventanaEnvio.que} marca={marca} linea={fila.linea} c={cambioAbierto} ventaRef={fila.ref} cliente={fila.cliente} autoriza={puedeErp('autorizar-pin')} onCerrar={() => setVentanaEnvio(null)} onHecho={conCambio} />}
      {queDif && dif && ficha && (
        <VentanaDiferencia que={queDif} marca={marca} ventaId={fila.id} ventaRef={fila.ref} cliente={fila.cliente} d={dif} deposito={v!.deposito} autoriza={puedeErp('autorizar-pin')}
          correccion={extra?.correcciones?.correcciones.find((k) => k.id === dif.cambio.id)} onCerrar={cerrarDif} onHecho={(aviso) => { cerrarDif(); onCambio(aviso) }} />
      )}
      {anulando && ficha && dev && !fila.anulada && (
        <CancelarVenta marca={marca} ventaRef={fila.ref} pedido={tnNumero} ficha={ficha} dev={dev} cierre={extra?.cierre ?? null} noEncontrados={noEncontrados} onCerrar={() => setAnulando(false)} onListo={cancelada}
          renglon={(l, extra) => <Producto nombre={l.nombre ?? 'Sin nombre'} sku={l.sku} valores={valoresDe(l.talleNombre ?? l.talle)} cantidad={l.cantidad} precio={l.importe} marcas={extra} />}
          onCambiarProducto={pedidoTN && puedeErp('cambiar') && !cerradoTN ? () => { setAnulando(false); cambiar() } : null} />
      )}
      {cobrosAbierto && ficha && <VentanaCobros fila={fila} ficha={ficha} pagosMp={extra?.pagosMp ?? []} cc={esCambioCaja ? cc : null} acciones={accionesCobros} onCerrar={() => setCobrosAbierto(false)} />}
      {conectando && <ConectarPago marca={marca} ventaId={fila.id} de={`${esCambioCaja ? 'del cambio' : 'de la venta'} ${fila.ref}`} monto={cobrosDelMedio[0]?.monto ?? 0} antes={esCambioCaja ? 'Antes del cambio' : 'Antes de la venta'}
        onCerrar={() => setConectando(false)} onHecho={(aviso) => { setConectando(false); onCambio(aviso) }} />}
      {cuentaAbierta && extra?.cobros?.length ? (
        <CorregirCuenta marca={marca} ventaId={fila.id} ventaRef={fila.ref} cobros={extra.cobros} cuentas={cuentasReales} nombreDe={nombreReal}
          onCerrar={() => setCuentaAbierta(false)} onListo={(aviso) => { setCuentaAbierta(false); onCambio(aviso) }} />
      ) : null}
      <Modal
        abierto={medioAbierto} ancho={pideMp ? 'ancho' : 'normal'} onCerrar={() => setMedioAbierto(false)} titulo={`Corregir la forma de pago ${esCambioCaja ? 'del cambio' : 'de la venta'} ${fila.ref}`}
        pie={<>
          {medioNuevo && motivoMedio.trim().length < MOTIVO_MINIMO && <FaltaMotivo />}
          <Button variant="outline" onClick={() => setMedioAbierto(false)}>Cancelar</Button>
          <Button variant="solid" tone="brand" disabled={trabajando || !medioNuevo || faltaCuenta || faltaPin || pagoMp.falta || motivoMedio.trim().length < MOTIVO_MINIMO} onClick={() => void confirmarMedio()}>Corregir forma de pago</Button>
        </>}
      >
        {/* Con el pago (Bruno 23-dic: «se alarga la vista, no puedo ver el guardar»): los pagos van AL LADO, la ventana ⛔ se alarga. */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: space[4] }}>
        <div style={{ flex: '1 1 300px', minWidth: 0 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: space[3], marginBottom: space[3] }}>
          <Notice tone="neutral">
            Cobrado: {(ficha?.pagos ?? []).filter((p) => p.medio !== 'cuenta' && p.medio !== 'saldo').map((p) => `${p.cuenta ?? p.medio ?? 'pago'} ${plata(p.monto)}`).join(' · ') || '—'}.
            {!esCambioCaja && (!extra?.cierre || extra.cierre.abierta) && (ficha?.pagos ?? []).some((p) => p.medio === 'efectivo') && ' Deja de sumar al efectivo de la caja.'}
            {cc?.caja && (cc.caja.abierta || !extra?.cierre) && medioNuevo && efectivoAntes !== efectivoDespues && ` Caja ${cc.caja.codigo} · ${cc.caja.abierta ? 'Abierta' : 'Cerrada'}: Efectivo ${plata(efectivoAntes)} → ${plata(efectivoDespues)}.`}
          </Notice>
          <Field label="Forma de pago" required>
            <Select value={medioNuevo} onChange={(e) => { setMedioNuevo(e.target.value); setCuentaReal('') }}>
              <option value="">Elegí la forma de pago…</option>
              {MEDIOS_CORREGIR.filter(([k]) => (esCambioCaja ? MEDIOS_CAMBIO.includes(k) && k !== cobroDelCambio?.medio : seOfreceLaForma(k, cobrosDelMedio))).map(([k, n]) => <option key={k} value={k}>{n}</option>)}
            </Select>
          </Field>
          {medioNuevo && cuentasReales.length > 0 && (
            <Field label="Cuenta" required>
              <Select value={cuentaReal} onChange={(e) => setCuentaReal(e.target.value)}>
                <option value="">{deLaRuta?.cuenta_real_id ? `${nombreReal(deLaRuta.cuenta_real_id) ?? 'La de la forma de pago'} (la de siempre)` : 'Elegí la cuenta…'}</option>
                {cuentasParaElegir(cuentasReales, medioNuevo).filter((c) => c.id !== deLaRuta?.cuenta_real_id).map((c) => <option key={c.id} value={c.id}>{nombreReal(c.id)}{deLaRuta?.cuenta_real_id ? ' (excepción)' : ''}</option>)}
              </Select>
            </Field>
          )}
        </div>
        <Field label="Motivo" required>
          <textarea className="mo-input mo-input--multi" style={{ width: '100%', boxSizing: 'border-box' }} value={motivoMedio} onChange={(e) => setMotivoMedio(e.target.value)} />
        </Field>
        <div style={{ marginTop: space[3] }}><AjusteDeCaja cierre={extra?.cierre} efectivo={medioNuevo && cobrosDelMedio.length === 1 ? (medioNuevo === 'efectivo' ? cobrosDelMedio[0].monto : 0) : null} /></div>
        {pinDelMedio && <div className="ctn" style={{ marginTop: space[3] }}><Encargada marca={marca} persona={personaMedio} setPersona={setPersonaMedio} pin={pinMedio} setPin={setPinMedio} /></div>}
        </div>
        {pideMp && <div style={{ flex: '1 1 340px', minWidth: 0 }}><PagoDeCorreccion p={pagoMp} antes={esCambioCaja ? 'Antes del cambio' : 'Antes de la venta'} /></div>}
        </div>
      </Modal>
      <Modal
        abierto={montoAbierto} onCerrar={() => setMontoAbierto(false)} titulo={`Corregir el monto del cobro de la venta ${fila.ref}`}
        pie={<>
          {montoLeido > 0 && motivoMonto.trim().length < MOTIVO_MINIMO && <FaltaMotivo />}
          <Button variant="outline" onClick={() => setMontoAbierto(false)}>Cancelar</Button>
          <Button variant="solid" tone="brand" disabled={trabajando || !(montoLeido > 0) || cobrosEnPlata.length !== 1 || motivoMonto.trim().length < MOTIVO_MINIMO} onClick={() => void confirmarMonto()}>Corregir monto</Button>
        </>}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: space[3], marginBottom: space[3] }}>
          <Notice tone="neutral">
            Cobrado: {cobrosEnPlata.map((p) => `${p.cuenta ?? p.medio ?? 'pago'} ${plata(p.monto)}`).join(' · ') || '—'}. El precio se corrige aparte.
          </Notice>
          {cobrosEnPlata.length > 1 && <Notice tone="warning">La venta tiene más de un cobro: todavía no disponible.</Notice>}
          <Field label="Monto" required>
            <Input inputMode="decimal" value={montoNuevo} onChange={(e) => setMontoNuevo(e.target.value)} style={{ maxWidth: 200 }} />
          </Field>
        </div>
        <Field label="Motivo" required>
          <textarea className="mo-input mo-input--multi" style={{ width: '100%', boxSizing: 'border-box' }} value={motivoMonto} onChange={(e) => setMotivoMonto(e.target.value)} />
        </Field>
        <div style={{ marginTop: space[3] }}><AjusteDeCaja cierre={extra?.cierre} efectivo={montoLeido > 0 && cobrosEnPlata.length === 1 && cobrosEnPlata[0].medio === 'efectivo' ? montoLeido : null} /></div>
      </Modal>
    </FichaCostado>
  )
}
