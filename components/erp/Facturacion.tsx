'use client'

/**
 * ERP › Ventas › Facturación, con el molde (🎨 Diseño 7; diseño §3–§4, tablero «Facturas» del v8): arriba el TOPE del mes
 * (lo que entró a cuentas de Areben) con lo facturado y lo pendiente; abajo UNA lista con tres vistas —Sin factura (se
 * tildan ⇒ «Facturar») · Facturas (GN + ERP) · Notas de crédito— de la marca del menú.
 *
 * 🎨 10-dic (Bruno, presentación; diseño https://claude.ai/artifact/2jTKva1pNmNgMnMdaPTKUR; palabras en AREBEN-COMUN §5):
 * arriba «Facturado · <mes>» contra el «Tope de facturación» (Abierto / Cerrado) y el «Pendiente»; en la barra «Proponer
 * hasta el pendiente», «Cerrar mes» y «Facturar» (el principal: abre lo mismo que antes «Facturar una venta», Bruno 10-dic);
 * una factura del ERP abre su VENTANA (datos y renglones a la izquierda, sus notas a la derecha) con «PDF» · «Nota de crédito».
 *
 * 🔴 Lo que se manda son IDS: el monto de cada factura lo rearma el servidor con los cobros, y el servidor rechaza un grupo
 * que pase lo pendiente. La pantalla sólo propone. ⛔ cambia qué se calcula (`leerMes`, `facturarVentas`, el lote).
 */

import { useTiendaErp } from '@/lib/erp/linea-erp'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSesion } from '@/components/SesionProvider'
import { Button, ConfirmDetalle, EmptyState, Input, MenuAcciones, Notice, color, font, space, useConfirmar, weight, type AccionMenu } from '@/components/ui'
import { ListaTrabajo, type ColumnaLista, type OrdenLista } from '@/components/ui/ListaTrabajo'
import { AccionSeleccion, BarraSeleccion, DatoFicha, DatosFicha, FichaCostado } from '@/components/ui/FichaCostado'
import { BuscadorLista, ChipEstado, VistasLista } from '@/components/ui/PiezasLista'
import { usePantallaAngosta } from '@/lib/movil'
import { cerrarMes, facturar, leerFacturas, leerMes, notaDeCredito, notaDeDebito, type MarcaErp, type MesFacturacion, type ResultadoLote, type VentaParaFacturar } from '@/lib/erp/cliente'
import { filasDeFacturacion, ordenarFilas, ventasConNC } from '@/lib/erp/facturacion-lista.core.js'
import { normal } from '@/lib/erp/stock-lista.core.js'
import { proponerLote } from '@/motor/arca/mes.core.js'
import { descargarFactura, numeroComprobante, renglonesDe, type FacturaEmitida } from '@/lib/arca/factura-pdf'
import { bajarFacturaTicket, vaEnTicket } from '@/lib/arca/factura-ticket'
import { EMISOR, faltanDelEmisor } from '@/motor/arca/emisor.core.js'
import { esDeVentaPropia } from '@/lib/erp/factura.core.js'

const NOMBRE_MARCA: Record<MarcaErp | 'stunned', string> = { zattia: 'Zattia', bdi: 'BDI', stunned: 'Stunned' }
const mesActual = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 7)
const pesos = (n: number) => n.toLocaleString('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 2 })
/** Las LISTAS van sin centavos, como Cajas (Bruno 10-dic); la ventana de la factura (Neto · IVA · Total) y ARCA, con `pesos`. */
const pesosCortos = (n: number) => n.toLocaleString('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 })
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
/** «2026-11» → «noviembre» (con el año si no es el de hoy). */
const nombreMes = (m: string) => `${MESES[Number(m.slice(5, 7)) - 1] ?? m}${m.slice(0, 4) === mesActual().slice(0, 4) ? '' : ` ${m.slice(0, 4)}`}`
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`
const dia = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '—')
/** Más de ~300 filas ⇒ de a tandas: `ListaTrabajo` ⛔ es virtual (BDI tuvo 355 sin factura en octubre). */
const TANDA = 300

type Fila = {
  id: string; vista: 'sin' | 'facturas' | 'notas'; ventaId: string; numero: string | null; cliente: string | null
  fecha: string | null; total: number; busca: string
  cuentas?: string[]; de?: 'gn' | 'erp'; comprobante?: string; cae?: string | null; estado?: string | null; emitida?: FacturaEmitida
}

const VISTAS = [['sin', 'Sin factura'], ['facturas', 'Facturas'], ['notas', 'Notas de crédito']] as const
const COLUMNAS_SIN: ColumnaLista[] = [
  { key: 'nro', titulo: 'Venta', ancho: '84px', movil: 'chico' },
  { key: 'fecha', titulo: 'Fecha', ancho: '88px', ordena: true, movil: 'chico' },
  { key: 'cliente', titulo: 'Cliente', ancho: 'minmax(180px, 1.6fr)', ordena: true, movil: 'titulo' },
  { key: 'cuentas', titulo: 'Cuenta', ancho: 'minmax(180px, 1.4fr)', movil: 'oculta' },
  { key: 'total', titulo: 'Monto', ancho: '128px', derecha: true, ordena: true, movil: 'dato' },
]
const COLUMNAS_FACT: ColumnaLista[] = [
  { key: 'comp', titulo: 'Comprobante', ancho: '200px', movil: 'chico' },
  { key: 'fecha', titulo: 'Fecha', ancho: '72px', ordena: true, movil: 'chico' },
  { key: 'nro', titulo: 'Venta', ancho: '84px', movil: 'oculta' },
  { key: 'cliente', titulo: 'Cliente', ancho: 'minmax(170px, 1.4fr)', ordena: true, movil: 'titulo' },
  { key: 'cae', titulo: 'CAE', ancho: '140px', movil: 'oculta' },
  { key: 'de', titulo: 'Emitida en', ancho: '150px', movil: 'oculta' },
  { key: 'total', titulo: 'Total', ancho: '128px', derecha: true, ordena: true, movil: 'dato' },
]

/** «DNI / CUIT» de la factura: el tipo de ARCA (80 CUIT, 96 DNI); consumidor final sin documento ⇒ «—». */
const documento = (f: FacturaEmitida) => (!f.doc_nro ? '—' : `${f.doc_tipo === 80 ? 'CUIT' : f.doc_tipo === 96 ? 'DNI' : ''} ${f.doc_nro}`.trim())

export function Facturacion({ onFacturar }: {
  /** «Facturar» (el botón principal de la barra): abre lo mismo que antes «Facturar una venta» (Bruno 10-dic). */
  onFacturar?: () => void
} = {}) {
  const { marca: delShell } = useSesion()
  const angosta = usePantallaAngosta()
  /** La factura abierta en su ventana (el id de la fila). */
  const [abierta, setAbierta] = useState<string | null>(null)
  const marca: MarcaErp = delShell === 'bdi' ? 'bdi' : 'zattia'
  // La tienda del menú: mirando Stunned, sólo sus ventas y facturas, y el lote sale con SU punto de venta (Bruno, 30-oct).
  const tienda = useTiendaErp()
  const { confirmar, pedirTexto } = useConfirmar()
  const [mes, setMes] = useState(mesActual)
  const [datos, setDatos] = useState<MesFacturacion | null>(null)
  const [facturas, setFacturas] = useState<FacturaEmitida[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [vista, setVista] = useState<string>('sin')
  const [q, setQ] = useState('')
  const [orden, setOrden] = useState<OrdenLista>(null)
  const [cuantas, setCuantas] = useState(TANDA)
  const [elegidas, setElegidas] = useState<Set<string>>(new Set())
  const [trabajando, setTrabajando] = useState(false)
  const [resultado, setResultado] = useState<ResultadoLote | null>(null)
  // Mes que ya terminó (hasta 10 días): las facturas salen con su último día, como servicios (Darío + el contador, 9-dic-2026).
  const [alCierre, setAlCierre] = useState(true)
  const [aviso, setAviso] = useState<string | null>(null)

  const leer = useCallback(async () => {
    try {
      const [d, f] = await Promise.all([leerMes(mes), leerFacturas(mes).catch(() => null)])
      setDatos(d)
      setFacturas(f ? f.facturas : null)
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo leer la facturación del mes.')
    }
  }, [mes])

  useEffect(() => {
    void (async () => {
      await leer()
    })()
  }, [leer])

  // Otro mes u otra vista: lo de antes se limpia en el MISMO cambio, ⛔ en un efecto (renders en cascada).
  function cambiarMes(m: string) {
    setMes(m)
    setDatos(null)
    setFacturas(null)
    setElegidas(new Set())
    setResultado(null)
  }
  function cambiarVista(v: string) {
    setVista(v)
    setOrden(null)
    setCuantas(TANDA)
  }

  // Lo elegido es de UNA marca: si cambia la del menú, la selección vieja ⛔ se manda (se filtra por las filas de ahora).
  const grupos = useMemo(
    () => (datos ? filasDeFacturacion({ marca, linea: tienda, ventas: datos.ventas, facturasGN: datos.facturasGN, facturas }) : { sin: [], facturas: [], notas: [] }),
    [datos, facturas, marca, tienda],
  ) as { sin: Fila[]; facturas: Fila[]; notas: Fila[] }
  const t = normal(q)
  const buscadas = useMemo(() => Object.fromEntries(VISTAS.map(([k]) => [k, t ? grupos[k].filter((f) => f.busca.includes(t)) : grupos[k]])) as Record<Fila['vista'], Fila[]>, [grupos, t])
  const conteo = Object.fromEntries(VISTAS.map(([k]) => [k, buscadas[k].length]))
  const enVista = (VISTAS.some(([k]) => k === vista) ? vista : 'sin') as Fila['vista']
  const todas = ordenarFilas(buscadas[enVista], orden) as Fila[]
  const filas = todas.slice(0, cuantas)

  const elegidasDeMarca = grupos.sin.filter((f) => elegidas.has(f.id))
  const sumaElegidas = elegidasDeMarca.reduce((a, f) => a + f.total, 0)
  const sumaSin = grupos.sin.reduce((a, f) => a + f.total, 0)
  const conNC = useMemo(() => ventasConNC(facturas), [facturas])
  const prueba = datos?.ambiente !== 'produccion'
  const pv = datos?.puntosDeVenta[tienda] ?? null
  const conCierre = !!datos?.cierre && alCierre
  const fechaLote = conCierre && datos?.cierre ? `${dia(datos.cierre.fecha)} (servicios)` : 'Hoy'
  // Por qué ⛔ se puede facturar lo elegido (null = se puede). Lo vuelve a frenar el servidor: esto es para decirlo antes.
  const freno = !datos ? 'Leyendo…'
    : !datos.ambiente ? 'Facturación no disponible.'
      : sumaElegidas > datos.pendiente + 0.005 ? `Pasa lo pendiente del mes (${pesosCortos(datos.pendiente)}).`
        : elegidasDeMarca.length > datos.porPedido ? `Hasta ${datos.porPedido} ventas por vez.`
          : null

  function proponer() {
    if (!datos) return
    const tope = Math.min(datos.porPedido, grupos.sin.length)
    const lote = proponerLote(grupos.sin.map((f) => ({ marca, ventaId: f.ventaId, fecha: f.fecha, monto: f.total, cuentas: f.cuentas ?? [] })), datos.pendiente) as VentaParaFacturar[]
    setElegidas(new Set(lote.slice(0, tope).map((v) => v.ventaId)))
    cambiarVista('sin')
  }

  async function mandar() {
    if (!datos || !elegidasDeMarca.length || freno) return
    const ok = await confirmar({
      titulo: `¿Facturar ${plural(elegidasDeMarca.length, 'venta', 'ventas')}?`,
      mensaje: (
        <div>
          <ConfirmDetalle label="Marca" valor={NOMBRE_MARCA[tienda]} />
          <ConfirmDetalle label="Ventas" valor={elegidasDeMarca.length} />
          <ConfirmDetalle label="Total" valor={pesos(sumaElegidas)} />
          <ConfirmDetalle label="Punto de venta" valor={pv ?? '—'} />
          <ConfirmDetalle label="Fecha" valor={fechaLote} />
          <p style={{ marginTop: space[3] }}>
            {prueba ? 'De prueba: sin validez fiscal.' : 'No se pueden eliminar.'}
          </p>
        </div>
      ),
      ok: `Facturar ${elegidasDeMarca.length}`,
      tono: prueba ? 'warning' : 'danger',
    })
    if (!ok) return
    setTrabajando(true)
    setResultado(null)
    try {
      setResultado(await facturar(mes, marca, tienda, elegidasDeMarca.map((f) => f.ventaId), conCierre))
      setElegidas(new Set())
      await leer()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo facturar.')
    } finally {
      setTrabajando(false)
    }
  }

  /** Con el MISMO aviso que facturar: en producción la NC es REAL y con CAE ⛔ se elimina. */
  async function anularConNC(f: FacturaEmitida) {
    const deVerdad = f.ambiente === 'produccion'
    // La de una factura con la fecha de cierre sale con esa misma fecha (resta en ese mes), si ARCA todavía la deja.
    const alCierreNC = !!datos?.cierre && String(f.fecha ?? '').slice(0, 10) === datos.cierre.fecha
    const ok = await confirmar({
      titulo: deVerdad ? 'Nota de crédito con ARCA' : 'Nota de crédito en el modo de prueba de ARCA',
      mensaje: (
        <div>
          <ConfirmDetalle label="Anula la factura" valor={numeroComprobante(f)} />
          <ConfirmDetalle label="Total" valor={pesos(f.total)} />
          <ConfirmDetalle label="Fecha" valor={alCierreNC && datos?.cierre ? `${dia(datos.cierre.fecha)} (servicios)` : 'Hoy'} />
          <p style={{ marginTop: space[3] }}>
            {deVerdad ? 'No se puede eliminar.' : 'De prueba: sin validez fiscal.'}
          </p>
        </div>
      ),
      ok: 'Nota de crédito',
      tono: deVerdad ? 'danger' : 'warning',
    })
    if (!ok) return
    setTrabajando(true)
    try {
      const r = await notaDeCredito(f.id, alCierreNC)
      setAviso(`Nota de crédito ${r.autorizada.numero} autorizada (CAE ${r.autorizada.cae}) por ${pesos(r.autorizada.total)}.`)
      await leer()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo hacer la nota de crédito.')
    } finally {
      setTrabajando(false)
    }
  }

  /** La nota de DÉBITO suma un importe a la factura (un recargo, una diferencia): pide el importe y confirma con el mismo aviso que la NC. */
  async function sumarConND(f: FacturaEmitida) {
    const texto = await pedirTexto('Importe con IVA', '', { titulo: 'Nota de débito', placeholder: 'Ej.: 1500', ok: 'Seguir' })
    if (texto === null) return
    const monto = Math.round(Number(texto.replace(/\./g, '').replace(',', '.')) * 100) / 100
    if (!(monto > 0)) { setError('Falta el importe.'); return }
    const deVerdad = f.ambiente === 'produccion'
    const ok = await confirmar({
      titulo: deVerdad ? 'Nota de débito con ARCA' : 'Nota de débito en el modo de prueba de ARCA',
      mensaje: (
        <div>
          <ConfirmDetalle label="Se suma a la factura" valor={numeroComprobante(f)} />
          <ConfirmDetalle label="Importe" valor={pesos(monto)} />
          <p style={{ marginTop: space[3] }}>
            {deVerdad ? 'No se puede eliminar.' : 'De prueba: sin validez fiscal.'}
          </p>
        </div>
      ),
      ok: 'Nota de débito',
      tono: deVerdad ? 'danger' : 'warning',
    })
    if (!ok) return
    setTrabajando(true)
    try {
      const r = await notaDeDebito(f.id, monto)
      setAviso(`Nota de débito ${r.autorizada.numero} autorizada (CAE ${r.autorizada.cae}) por ${pesos(r.autorizada.total)}.`)
      await leer()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo hacer la nota de débito.')
    } finally {
      setTrabajando(false)
    }
  }

  async function bajar(f: FacturaEmitida) {
    try {
      // La A, en formato ticket (Bruno 7-dic); la B, en A4.
      await (vaEnTicket(f) ? bajarFacturaTicket(f) : descargarFactura(f))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo hacer el PDF.')
    }
  }

  async function cerrar() {
    if (!datos) return
    const ok = await confirmar({
      titulo: `¿Cerrar ${nombreMes(mes)}?`,
      mensaje: (
        <div>
          <ConfirmDetalle label="Tope que queda fijo" valor={pesos(datos.techoCalculado)} />
          <p style={{ marginTop: space[3] }}>El tope queda fijo.</p>
        </div>
      ),
      ok: 'Cerrar mes',
      tono: 'warning',
    })
    if (!ok) return
    try {
      await cerrarMes(mes)
      await leer()
    } catch (e) {
      setError(e instanceof Error ? e.message : `No se pudo cerrar ${nombreMes(mes)}.`)
    }
  }

  function alternar(f: Fila) {
    if (f.vista !== 'sin') return
    setElegidas((s) => {
      const n = new Set(s)
      if (n.has(f.id)) n.delete(f.id)
      else n.add(f.id)
      return n
    })
  }

  /** La venta de un resultado, por su número (⛔ la clave interna). */
  const ventaDe = (id: string) => {
    const f = [...grupos.sin, ...grupos.facturas].find((x) => x.ventaId === id)
    return f?.numero ? `venta #${f.numero}` : f?.ventaId?.startsWith('pago:') ? 'pago a cuenta' : 'venta sin Nº'
  }
  const nombreVenta = (f: Fila) => (f.numero ? `#${f.numero}` : f.ventaId.startsWith('pago:') ? 'Pago' : f.ventaId)
  const celda = (f: Fila, k: string): React.ReactNode => {
    if (k === 'nro') return <span style={{ color: color.ink2, fontVariantNumeric: 'tabular-nums' }}>{nombreVenta(f)}</span>
    if (k === 'cliente') return f.cliente ? <b style={{ color: color.ink }} title={f.cliente}>{f.cliente}</b> : <span style={{ color: color.mut2 }}>Consumidor final</span>
    if (k === 'fecha') return <span style={{ color: color.ink2 }}>{dia(f.fecha)}</span>
    if (k === 'cuentas') return <span style={{ color: color.ink2 }} title={(f.cuentas ?? []).join(', ')}>{(f.cuentas ?? []).join(', ')}</span>
    if (k === 'comp') return <b style={{ color: color.ink }} title={f.comprobante}>{f.comprobante}</b>
    if (k === 'cae') return <span style={{ color: color.mut, fontVariantNumeric: 'tabular-nums' }}>{f.cae || '—'}</span>
    if (k === 'de') {
      if (f.de === 'gn') return <ChipEstado mapa={{ x: [f.estado && f.estado !== 'APROBADO' ? 'warning' : 'neutral', `Sistema anterior${f.estado && f.estado !== 'APROBADO' ? ` · ${f.estado.toLowerCase()}` : ''}`] }} k="x" />
      const anulada = f.vista === 'facturas' && conNC.has(`${marca}:${f.ventaId}`)
      return <ChipEstado mapa={{ x: anulada ? ['danger', 'Areben Gestión · anulada con nota de crédito'] : ['success', f.emitida?.ambiente === 'produccion' ? 'Areben Gestión' : 'Areben Gestión · de prueba'] }} k="x" />
    }
    if (k === 'total') return <span style={{ fontWeight: 600, color: f.total < 0 ? 'var(--mo-danger-ink)' : color.ink, fontVariantNumeric: 'tabular-nums' }}>{f.total < 0 ? `− ${pesosCortos(-f.total)}` : pesosCortos(f.total)}</span>
    return null
  }

  // Listas de REGISTRO: sólo «⋯», y sólo en lo que vive en el ERP (una factura de GN se mira en GN).
  const acciones = (f: Fila) => {
    const e = f.emitida
    if (!e) return null
    const faltan = faltanDelEmisor(EMISOR, e.marca) as string[]
    const menu: AccionMenu[] = [{
      key: 'pdf', label: 'PDF', icono: 'bajar', onClick: () => void bajar(e), disabled: faltan.length > 0,
      hint: faltan.length ? `Faltan datos del emisor: ${faltan.join(', ')}.` : 'Con el QR de ARCA.',
    }]
    if (f.vista === 'facturas' && !conNC.has(`${e.marca}:${e.venta_id}`)) {
      menu.push(esDeVentaPropia(e.venta_id)
        ? { key: 'nc', label: 'Nota de crédito desde Ventas', icono: 'anular', onClick: () => undefined, disabled: true, hint: 'Se hace desde la venta.' }
        : { key: 'nc', label: 'Nota de crédito', icono: 'anular', tone: 'danger', onClick: () => void anularConNC(e), disabled: trabajando, hint: 'Anula la factura entera con ARCA.' })
    }
    if (f.vista === 'facturas' && !esDeVentaPropia(e.venta_id)) {
      menu.push({ key: 'nd', label: 'Nota de débito', icono: 'lapiz', onClick: () => void sumarConND(e), disabled: trabajando, hint: 'Suma un importe a la factura con ARCA.' })
    }
    return <MenuAcciones acciones={menu} etiqueta={`Más acciones de ${f.comprobante}`} vertical alinear="izquierda" />
  }

  const pctTope = datos && datos.techo > 0 ? Math.round((datos.facturado / datos.techo) * 100) : null
  const sinCuenta = datos?.sinClasificar.filter((s) => s.cuenta !== '(cobro sin cuenta)') ?? []
  // La ventana: sólo las facturas del ERP (una de GN se mira en GN). Sus notas son las de la MISMA venta.
  const fichaFila = abierta ? [...grupos.facturas, ...grupos.notas].find((f) => f.id === abierta && f.emitida) ?? null : null
  const ficha = fichaFila?.emitida ?? null
  const notasDe = fichaFila ? [...grupos.facturas, ...grupos.notas].filter((f) => f.de === 'erp' && f.id !== fichaFila.id && f.ventaId === fichaFila.ventaId) : []
  const anuladaFicha = !!ficha && conNC.has(`${ficha.marca}:${ficha.venta_id}`)
  const nadaDe = (v: string) => (q ? `${v === 'sin' ? 'Ninguna venta coincide' : 'Ningún comprobante coincide'} con «${q}».` : v === 'sin' ? 'Todo facturado.' : v === 'facturas' ? 'Sin facturas.' : 'Sin notas de crédito.')
  const fila = (t: string, v: React.ReactNode, fuerte = false) => (
    <div key={t} style={{ display: 'flex', justifyContent: 'space-between', gap: space[3], padding: fuerte ? '8px 0 4px' : '4px 0', borderTop: fuerte ? `1px solid ${color.line}` : undefined, fontWeight: fuerte ? 700 : undefined, fontVariantNumeric: 'tabular-nums' }}>
      <span style={{ color: fuerte ? color.ink : color.mut, minWidth: 0, overflowWrap: 'anywhere' }}>{t}</span><span style={{ whiteSpace: 'nowrap' }}>{v}</span>
    </div>
  )
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: space[4] }}>
      {datos?.ambiente === 'homologacion' && <Notice tone="warning">Facturación de prueba: sin validez fiscal.</Notice>}
      {datos?.cierre && (
        <label style={{ display: 'flex', gap: space[2], alignItems: 'center', fontSize: font.md, color: color.ink }}>
          <input type="checkbox" checked={alCierre} onChange={(e) => setAlCierre(e.target.checked)} />
          Facturar con fecha {dia(datos.cierre.fecha)}, como servicios
        </label>
      )}
      {datos && !datos.ambiente && <Notice tone="warning">{datos.errorAmbiente}</Notice>}
      {error && <Notice tone="danger" onClose={() => setError(null)}>{error}</Notice>}
      {aviso && <Notice tone="success" onClose={() => setAviso(null)}>{aviso}</Notice>}
      {resultado && (
        <Notice tone={resultado.rechazadas.length || resultado.noSalen.length || resultado.sinAtar?.length ? 'warning' : 'success'} onClose={() => setResultado(null)}>
          {plural(resultado.autorizadas.length, 'factura autorizada', 'facturas autorizadas')}
          {resultado.rechazadas.length > 0 && ` · ${plural(resultado.rechazadas.length, 'rechazada', 'rechazadas')}: ${resultado.rechazadas.map((r) => `${ventaDe(r.ventaId)} (${r.motivos.join(', ')})`).join('; ')}`}
          {resultado.noSalen.length > 0 && ` · ${resultado.noSalen.length} quedaron sin factura: ${resultado.noSalen.map((r) => `${ventaDe(r.ventaId)} (${r.motivos.join(', ')})`).join('; ')}`}
          {(resultado.sinAtar?.length ?? 0) > 0 && ` · ${resultado.sinAtar?.join(' · ')}`}
        </Notice>
      )}

      {!datos && !error && <EmptyState title="Leyendo…" />}
      {datos && (
        <>
          <section aria-label={`Facturado · ${nombreMes(mes)}`} style={{ display: 'flex', flexWrap: 'wrap', gap: '16px 24px', padding: '18px 22px', borderRadius: 16, background: color.surface, border: `1px solid ${color.line}`, color: color.ink }}>
            <div style={{ flex: '1.4 1 300px', display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
              <div style={{ fontSize: font.sm, fontWeight: weight.medium, color: color.mut }}>Facturado · {nombreMes(mes)}</div>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
                <b style={{ fontSize: 30, fontVariantNumeric: 'tabular-nums' }}>{pesosCortos(datos.facturado)}</b>
                <span style={{ color: color.mut, fontSize: font.md }}>de {pesosCortos(datos.techo)}{pctTope != null ? ` · ${pctTope} %` : ''}</span>
              </div>
              <div role="img" aria-label={`${pctTope ?? 0} % del tope`} style={{ height: 10, borderRadius: 999, overflow: 'hidden', background: color.bg2 }}>
                <span style={{ display: 'block', height: '100%', width: `${Math.min(100, Math.max(pctTope ?? 0, datos.facturado > 0 ? 1.2 : 0))}%`, background: 'var(--mo-brand-solid)' }} />
              </div>
              <div style={{ fontSize: font.sm, color: color.mut }}>Tope de facturación · {datos.estado === 'cerrado' ? 'Cerrado' : 'Abierto'}</div>
            </div>
            <div style={{ flex: '1 1 200px', display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0, borderLeft: angosta ? undefined : `1px solid ${color.line}`, paddingLeft: angosta ? 0 : 22 }}>
              <div style={{ fontSize: font.sm, fontWeight: weight.medium, color: color.mut }}>Pendiente</div>
              <b style={{ fontSize: 24, fontVariantNumeric: 'tabular-nums', color: datos.pendiente < 0 ? 'var(--mo-danger-ink)' : color.ink }}>{pesosCortos(datos.pendiente)}</b>
            </div>
          </section>
          {sinCuenta.length > 0 && (
            <Notice tone="warning">Cuentas de cobro sin clasificar (no suman al tope): {sinCuenta.map((s) => `${s.cuenta} ${pesosCortos(s.monto)}`).join(' · ')}</Notice>
          )}

          <div style={{ background: color.surface, border: `1px solid ${color.line}`, borderRadius: 14, overflow: 'hidden' }}>
            <VistasLista vistas={VISTAS} valor={enVista} conteo={conteo} onCambio={cambiarVista} />
            <div style={{ display: 'flex', gap: space[2], flexWrap: 'wrap', alignItems: 'center', padding: 12 }}>
              <BuscadorLista valor={q} onCambio={(v) => { setQ(v); setCuantas(TANDA) }} etiqueta="Buscar en la facturación" placeholder="Buscar" />
              <Input type="month" value={mes} onChange={(e) => e.target.value && cambiarMes(e.target.value)} style={{ width: 170 }} aria-label="Mes" />
              {datos.estado !== 'cerrado' && <Button variant="outline" onClick={cerrar}>Cerrar mes</Button>}
              <span style={{ flex: '1 1 0' }} />
              {enVista === 'sin' && (
                <Button variant="outline" onClick={proponer} disabled={!grupos.sin.length || datos.pendiente <= 0}>Proponer hasta el pendiente</Button>
              )}
              {onFacturar && <Button variant="solid" tone="brand" onClick={onFacturar}>Facturar</Button>}
            </div>
            <ListaTrabajo
              columnas={enVista === 'sin' ? COLUMNAS_SIN : COLUMNAS_FACT} filas={filas} claveDe={(f) => f.id} celda={celda}
              acciones={enVista === 'sin' ? undefined : acciones} anchoAcciones={40}
              seleccion={enVista === 'sin' ? elegidas : undefined}
              onSeleccion={enVista === 'sin' ? setElegidas : undefined}
              orden={orden} onOrden={setOrden}
              activa={abierta}
              onAbrir={enVista === 'sin' ? alternar : (f) => { if (f.emitida) setAbierta(f.id) }}
              etiquetaFila={(f) => (f.vista === 'sin' ? `la venta ${nombreVenta(f)}` : `${f.comprobante}`)}
              vacio={<div style={{ padding: space[6] }}><EmptyState title={nadaDe(enVista)} /></div>}
            />
            {todas.length > filas.length && (
              <div style={{ padding: 12, textAlign: 'center', borderTop: `1px solid ${color.bg2}` }}>
                <Button variant="outline" onClick={() => setCuantas((n) => n + TANDA)}>Mostrar {Math.min(TANDA, todas.length - filas.length).toLocaleString('es-AR')} más</Button>
              </div>
            )}
            <div style={{ padding: '8px 16px', fontSize: font.sm, color: color.mut, borderTop: `1px solid ${color.bg2}` }}>
              {`${filas.length.toLocaleString('es-AR')} de ${todas.length.toLocaleString('es-AR')}`}{enVista === 'sin' && grupos.sin.length > 0 ? ` · ${pesosCortos(sumaSin)}` : ''}
            </div>
          </div>

          <BarraSeleccion cuantas={elegidasDeMarca.length} onSoltar={() => setElegidas(new Set())}>
            <span style={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{pesosCortos(sumaElegidas)}</span>
            {freno
              ? <span style={{ color: '#fbbf24', fontSize: font.sm }}>{freno}</span>
              : <AccionSeleccion icono="factura" onClick={() => void mandar()}>{trabajando ? 'Facturando…' : 'Facturar'}</AccionSeleccion>}
          </BarraSeleccion>

          <FichaCostado abierta={!!ficha} ventana onCerrar={() => setAbierta(null)} titulo={fichaFila?.comprobante ?? ''} etiqueta="Factura">
            {ficha && fichaFila && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: space[4] }}>
                <div style={{ display: 'flex', gap: space[2], justifyContent: 'flex-end', alignItems: 'center', flexWrap: 'wrap' }}>
                  <Button variant="outline" disabled={(faltanDelEmisor(EMISOR, ficha.marca) as string[]).length > 0} onClick={() => void bajar(ficha)}>PDF</Button>
                  {fichaFila.vista === 'facturas' && !anuladaFicha && !esDeVentaPropia(ficha.venta_id) && (
                    <Button variant="outline" tone="danger" disabled={trabajando} onClick={() => void anularConNC(ficha)}>Nota de crédito</Button>
                  )}
                  {fichaFila.vista === 'facturas' && !esDeVentaPropia(ficha.venta_id) && (
                    <MenuAcciones etiqueta={`Más acciones de ${fichaFila.comprobante}`} vertical
                      acciones={[{ key: 'nd', label: 'Nota de débito', icono: 'lapiz', onClick: () => void sumarConND(ficha), disabled: trabajando }]} />
                  )}
                </div>
                {anuladaFicha && fichaFila.vista === 'facturas' && <ChipEstado mapa={{ x: ['danger', 'Anulada con nota de crédito'] }} k="x" />}
                <div style={{ display: 'grid', gridTemplateColumns: angosta ? 'minmax(0, 1fr)' : 'minmax(0, 1fr) minmax(0, 1fr)', gap: space[6] }}>
                  <section style={{ display: 'flex', flexDirection: 'column', gap: space[3] }}>
                    <DatosFicha>
                      <DatoFicha titulo="Cliente">{fichaFila.cliente ?? 'Consumidor final'}</DatoFicha>
                      <DatoFicha titulo="DNI / CUIT">{documento(ficha)}</DatoFicha>
                      <DatoFicha titulo="CAE">{ficha.cae || '—'}</DatoFicha>
                      <DatoFicha titulo="Venta">{nombreVenta(fichaFila)}</DatoFicha>
                      <DatoFicha titulo="Marca">{NOMBRE_MARCA[(ficha.linea as MarcaErp | 'stunned') ?? ficha.marca] ?? NOMBRE_MARCA[ficha.marca]}</DatoFicha>
                    </DatosFicha>
                    <div>
                      {renglonesDe(ficha).map((r, i) => <div key={i}>{fila(`${r.cantidad > 1 ? `${r.cantidad} × ` : ''}${r.descripcion}`, `${r.importe < 0 ? '− ' : ''}${pesos(Math.abs(r.importe))}`)}</div>)}
                      {fila('Neto', pesos(ficha.neto), true)}
                      {fila('IVA', pesos(ficha.iva))}
                      {fila('Total', pesos(ficha.total), true)}
                    </div>
                  </section>
                  <section style={{ display: 'flex', flexDirection: 'column', gap: space[2] }}>
                    {notasDe.length ? notasDe.map((n) => (
                      <button key={n.id} type="button" onClick={() => setAbierta(n.id)}
                        style={{ height: 'auto', textAlign: 'left', display: 'flex', justifyContent: 'space-between', gap: space[2], padding: '10px 12px', border: `1px solid ${color.line}`, borderRadius: 10, background: color.surface, cursor: 'pointer', font: 'inherit', color: color.ink }}>
                        <span><b>{n.comprobante}</b> <span style={{ color: color.mut }}>· {dia(n.fecha)}</span></span>
                        <span style={{ fontVariantNumeric: 'tabular-nums', color: n.total < 0 ? 'var(--mo-danger-ink)' : color.ink }}>{n.total < 0 ? `− ${pesos(-n.total)}` : pesos(n.total)}</span>
                      </button>
                    )) : <span style={{ color: color.mut2 }}>—</span>}
                  </section>
                </div>
              </div>
            )}
          </FichaCostado>
        </>
      )}
    </div>
  )
}
