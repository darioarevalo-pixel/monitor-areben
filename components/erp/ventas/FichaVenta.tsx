'use client'

/**
 * La FICHA de una venta, al costado de la lista (diseño §5): número grande (total o saldo), chips, botones (principal +
 * Editar + Hacer cambio + ⋯), datos, nota, prendas y totales, e HISTORIAL. Anular (con motivo) y la nota de crédito de
 * una anulada facturada son las de siempre (`anularVenta`, `notaDeCreditoDeVenta`), mudadas del buscador viejo.
 * Un pedido de TN sin pagar ⛔ es venta todavía: su ficha dice eso, hace cuánto entró, el medio, lo que retiene, y lleva
 * a Cobranzas (cobrarlo) o a Tienda Nube (cancelarlo) — lo que era la pestaña «Pedidos sin pagar» (19-oct).
 */

import { useEffect, useState } from 'react'
import { Button, Field, Input, MenuAcciones, Modal, Notice, Select, color, font, space, useConfirmar, weight, type AccionMenu } from '@/components/ui'
import { DatoFicha, DatosFicha, FichaCostado, Historial, type HechoHistorial, type PieFicha } from '@/components/ui/FichaCostado'
import { usePantallaAngosta } from '@/lib/movil'
import { ChipEstado, cuandoCorto } from '@/components/ui/PiezasLista'
import {
  anularVenta, corregirMedioDeVenta, corregirMontoDeVenta, corregirPrecioDeVenta, leerExtraDeVenta, leerFichaDeVenta, notaDeCreditoDeVenta,
  type ExtraDeVenta, type FichaDeVenta, type FilaVentaLista, type MarcaErp, type QueSabeElMotor,
} from '@/lib/erp/cliente'
import { COBRO, ESTADO, historialDeVenta, plata } from '@/lib/erp/ventas-lista.core.js'
import { NOMBRE_DEPOSITO } from '@/lib/erp/stock.core.js'
import { MOTIVO_MINIMO } from '@/lib/erp/venta.core.js'
import { textoDeVuelta } from '@/lib/erp/desarme.core.js'
import { rutaVigente } from '@/motor/cuentas/cuentas.mjs'
import { DesarmeVenta } from './DesarmeVenta'
import { CorregirProductos } from './CorregirProductos'
import { usePuedeErp } from '@/lib/erp/usePuedeErp'

/** Los medios en que entra plata (`MEDIOS_COBRO` del motor, `correccion-medio.mjs`), con el nombre de la pantalla. */
const MEDIOS_CORREGIR = [['efectivo', 'Efectivo'], ['debito', 'Débito'], ['credito', 'Crédito'], ['transferencia', 'Transferencia'], ['mp', 'Mercado Pago'], ['pagonube', 'Pago Nube']] as const

const COBRO_EN_ENTREGA = { efectivo: 'Efectivo', transferencia: 'Transferencia', ya_pagado: 'Ya estaba pagado', partido: 'Efectivo + transferencia' } as const
const ENTREGA: Record<string, string> = { retira: 'Retira', envio: 'Envío', cadete: 'Cadete' }
const LINEA: Record<string, string> = { bdi: 'BDI', zattia: 'Zattia', stunned: 'Stunned' }

export function FichaVenta({ marca, fila, accionInicial, puede, onCerrar, onCambio, abrirVentana, irACaja, version }: {
  marca: MarcaErp
  fila: FilaVentaLista
  accionInicial?: 'anular'
  puede: QueSabeElMotor
  onCerrar: () => void
  onCambio: (aviso: string) => void
  abrirVentana: (tipo: 'cobro' | 'editar') => void
  irACaja: (que: 'cambio' | 'factura', ventaId?: string) => void
  version: number
}) {
  const [ficha, setFicha] = useState<FichaDeVenta | null>(null)
  const [extra, setExtra] = useState<ExtraDeVenta | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [anulando, setAnulando] = useState(accionInicial === 'anular')
  const [corrigiendo, setCorrigiendo] = useState(false)
  const [corrigiendoProductos, setCorrigiendoProductos] = useState(false)
  // Corregir el MEDIO (29-oct, Bruno: lo hace el local): eligió «Efectivo» en Tienda Nube y pagó con tarjeta ⇒ el cierre de la
  // Caja esperaría ese efectivo. ⛔ Mueve plata ni cambia el monto: cambia por dónde entró.
  const [medioAbierto, setMedioAbierto] = useState(false)
  const [medioNuevo, setMedioNuevo] = useState('')
  const [motivoMedio, setMotivoMedio] = useState('')
  // Corregir el MONTO de un cobro (Bruno 13-dic, Tablero 2529): la #32623 cobró $45.000 y entraron $42.500.
  const [montoAbierto, setMontoAbierto] = useState(false)
  const [montoNuevo, setMontoNuevo] = useState('')
  const [motivoMonto, setMotivoMonto] = useState('')
  const [cuentaReal, setCuentaReal] = useState('')
  const puedeErp = usePuedeErp(marca)
  const [precios, setPrecios] = useState<Record<number, string>>({})
  const [motivoPrecio, setMotivoPrecio] = useState('')
  const [motivo, setMotivo] = useState('')
  const [forma, setForma] = useState<'plata' | 'saldo'>('plata')
  const [cliDoc, setCliDoc] = useState('')
  const [cliNombre, setCliNombre] = useState('')
  const [trabajando, setTrabajando] = useState(false)
  const { confirmar } = useConfirmar()
  const esPedido = fila.kind === 'pedido'

  useEffect(() => {
    if (esPedido) return
    let vivo = true
    // ⚡ 23-nov (Bruno: «la ficha abre muy lento… 5 s»): la ficha se muestra apenas llega la venta; el historial, GN y las
    // cuentas (`venta-extra`) se completan cuando llegan. Antes esperaba a las DOS: en BDI ~0,9 s la venta y ~2,1 s lo otro.
    const fallo = (e: unknown) => { if (vivo) setError(e instanceof Error ? e.message : 'No se pudo leer la venta.') }
    leerFichaDeVenta(marca, fila.id).then((f) => { if (vivo) { setFicha(f); setError(null) } }).catch(fallo)
    leerExtraDeVenta(marca, fila.id).then((x) => { if (vivo) setExtra(x) }).catch(fallo)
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
  // §17: sin plata pagada ⛔ hay qué elegir (va «plata» con 0). Saldo a favor sin clienta en la venta ⇒ se pide.
  const hayQueElegir = !!dev && dev.pagadoEnPlata > 0
  const formaElegida = hayQueElegir ? forma : 'plata'
  const pideClienta = formaElegida === 'saldo' && !ficha?.cliente
  const faltaClienta = pideClienta && !(cliDoc.trim() && cliNombre.trim())
  const confirmarAnular = () => correr(async () => {
    const r = await anularVenta(marca, fila.id, motivo, { forma: formaElegida }, pideClienta ? { doc: cliDoc.trim(), nombre: cliNombre.trim() } : undefined)
    setAnulando(false)
    setMotivo('')
    const plataTexto = r.devolucion?.monto
      ? r.devolucion.forma === 'saldo' ? ` Quedaron ${plata(r.devolucion.monto)} de saldo a favor.` : ` Devolvé ${plata(r.devolucion.monto)} (${r.devolucion.pagos.map((p) => p.medio ?? 'pago').join(', ')}).`
      : ''
    const vueltaTexto = r.vuelta === 'a_desarmar' ? ' Queda «A desarmar».' : r.vuelta === 'a_recibir' ? ' Queda «A recibir».' : ''
    onCambio(`Venta ${fila.ref} anulada.${plataTexto}${vueltaTexto}${r.ncPendiente ? ' Tenía factura: falta la nota de crédito.' : ''}`)
  }, 'No se pudo anular.')

  // Precio vigente de cada línea = el de la última corrección (el motor las guarda aparte: la venta ⛔ se edita).
  const corr = extra?.correcciones
  const vigente = (n: number, original: number) => {
    for (let i = (corr?.correcciones.length ?? 0) - 1; i >= 0; i--) {
      const l = corr!.correcciones[i].lineas.find((x) => x.n === n)
      if (l) return l.precio_despues
    }
    return original
  }
  const abrirCorregir = () => {
    setPrecios(Object.fromEntries((ficha?.lineas ?? []).filter((l) => !l.devuelta).map((l) => [l.n, String(vigente(l.n, l.precio))])))
    setMotivoPrecio('')
    setCorrigiendo(true)
  }
  const nuevos = (ficha?.lineas ?? []).filter((l) => !l.devuelta).map((l) => ({ n: l.n, precio: Number(String(precios[l.n] ?? '').replace(',', '.')), antes: vigente(l.n, l.precio) }))
  const cambian = nuevos.filter((x) => Number.isFinite(x.precio) && x.precio >= 0 && x.precio !== x.antes)
  const preciosMalos = nuevos.some((x) => !Number.isFinite(x.precio) || x.precio < 0)
  const confirmarCorregir = () => correr(async () => {
    const r = await corregirPrecioDeVenta(marca, fila.id, motivoPrecio, cambian.map((x) => ({ n: x.n, precio: x.precio })))
    setCorrigiendo(false)
    const d = r.correccion.diferencia
    if (r.correccion.cuenta?.length) { onCambio('Precio corregido y cargado en la cuenta.'); return }
    onCambio(d === 0 ? 'Precio corregido.' : d > 0 ? `Precio corregido: faltan cobrar ${plata(d)}.` : `Precio corregido: sobran ${plata(-d)}.`)
  }, 'No se pudo corregir el precio.')

  // Adónde fue la plata: la cuenta REAL que dice la ruta de ERP › Cuentas para el medio en este canal (⛔ las cuentas de GN), u
  // otra elegida como excepción (Bruno 29-oct: el TN #135 eligió efectivo y transfirió al alias del local).
  const cuentasReales = extra?.cuentasReales ?? []
  const nombreReal = (id: string | null | undefined) => { const c = cuentasReales.find((x) => x.id === id); return c ? [c.banco, c.nombre, c.titular && c.titular !== 'areben' ? `de ${c.titular[0].toUpperCase()}${c.titular.slice(1)}` : null].filter(Boolean).join(' · ') : null }
  const deLaRuta = medioNuevo ? (rutaVigente(extra?.rutas ?? [], { marca: fila.linea, canal: fila.canal ?? '', medio: medioNuevo, en: fila.ocurridaEn }) as { cuenta_real_id: string | null } | null) : null
  const faltaCuenta = deLaRuta?.cuenta_real_id == null && !cuentaReal && cuentasReales.length > 0 && !!medioNuevo

  const confirmarMedio = () => correr(async () => {
    const r = await corregirMedioDeVenta(marca, fila.id, { medio: medioNuevo, motivo: motivoMedio, ...(cuentaReal ? { cuentaReal } : {}) })
    setMedioAbierto(false)
    onCambio(`Venta ${fila.ref}: el cobro de ${plata(r.correccion.monto)} pasó de ${r.correccion.cuenta_antes} a ${r.correccion.cuenta_despues}.`)
  }, 'No se pudo corregir la forma de pago.')

  const cobrosEnPlata = (ficha?.pagos ?? []).filter((p) => p.medio !== 'cuenta' && p.medio !== 'saldo' && p.medio !== 'entrega')
  const montoLeido = Number(String(montoNuevo).replace(/\./g, '').replace(',', '.'))
  const confirmarMonto = () => correr(async () => {
    const r = await corregirMontoDeVenta(marca, fila.id, { monto: montoLeido, motivo: motivoMonto })
    setMontoAbierto(false)
    onCambio(`Venta ${fila.ref}: el cobro pasó de ${plata(r.correccion.monto_antes)} a ${plata(r.correccion.monto_despues)}.`)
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

  const titulo = `${esPedido ? `Pedido ${fila.ref}` : `Venta ${fila.ref}`} · ${cuandoCorto(fila.pedidoEn)}`
  const debe = fila.saldo > 0 && !esPedido
  const v = ficha?.venta
  const menu: AccionMenu[] = esPedido ? [] : [
    ...(puedeErp('facturar-venta') && ficha?.facturada && v?.estado === 'anulada' && !ficha.acreditadaEntera ? [{ key: 'nc', label: 'Hacer nota de crédito', icono: 'factura' as const, tone: 'danger' as const, onClick: () => void hacerNC() }] : []),
    ...(puedeErp('facturar-venta') && !fila.facturada && !fila.anulada && fila.tipo === 'venta' ? [{ key: 'fac', label: 'Facturar', icono: 'factura' as const, onClick: () => irACaja('factura', fila.id) }] : []),
    // Corregir precio y forma de pago usan lo de `venta-extra` (correcciones, cuentas reales): esperan a que llegue.
    ...(puede.corregir && puedeErp('corregir-precio') && !fila.anulada && !fila.facturada && fila.tipo === 'venta' ? [{ key: 'precio', label: 'Corregir precio…', icono: 'lapiz' as const, disabled: !extra || !ficha, onClick: abrirCorregir }] : []),
    ...(puede.corregirProductos && puedeErp('corregir-precio') && !fila.anulada && !fila.facturada && fila.tipo === 'venta' && !['tn', 'ml', 'mayorista'].includes(fila.origen) ? [{ key: 'productos', label: 'Corregir productos…', icono: 'lapiz' as const, onClick: () => setCorrigiendoProductos(true) }] : []),
    ...(puedeErp('corregir-medio') && !fila.anulada && !fila.facturada && fila.tipo === 'venta' ? [{ key: 'medio', label: 'Corregir forma de pago…', icono: 'pesos' as const, disabled: !extra, onClick: () => { setMedioNuevo(''); setCuentaReal(''); setMotivoMedio(''); setMedioAbierto(true) } }] : []),
    ...(puedeErp('corregir-monto') && !fila.anulada && !fila.facturada && fila.tipo === 'venta' ? [{ key: 'monto', label: 'Corregir monto del cobro…', icono: 'pesos' as const, disabled: !ficha, onClick: () => { setMontoNuevo(''); setMotivoMonto(''); setMontoAbierto(true) } }] : []),
    ...(puedeErp('anular') ? [{ key: 'anular', label: 'Anular…', icono: 'anular' as const, tone: 'danger' as const, disabled: !!ficha?.puedeAnular || fila.anulada, hint: ficha?.puedeAnular ?? undefined, onClick: () => setAnulando(true) }] : []),
  ]
  // 📱 En el celular los botones de arriba bajan al pie: la principal es cobrar; lo demás, al «⋯».
  const angosta = usePantallaAngosta()
  const verEnTn: AccionMenu[] = fila.link ? [{ key: 'tn', label: 'Ver el pedido en Tienda Nube ↗', icono: 'abrir', onClick: () => window.open(fila.link!, '_blank', 'noopener') }] : []
  const pie: PieFicha = esPedido
    ? { principal: { label: 'Cobrar ↗', onClick: () => window.open('/cobranzas', '_blank', 'noopener') }, mas: verEnTn }
    : {
        principal: debe && puedeErp('cobrar') ? { label: 'Registrar cobro', onClick: () => abrirVentana('cobro') } : undefined,
        otra: puedeErp('editar-venta') ? { label: 'Editar', disabled: fila.anulada, onClick: () => abrirVentana('editar') } : undefined,
        mas: [...verEnTn, ...(puedeErp('cambiar') ? [{ key: 'cambio', label: 'Cambiar producto', icono: 'cambios' as const, disabled: fila.anulada, onClick: () => irACaja('cambio') }] : []), ...menu],
      }
  const hechos: HechoHistorial[] = ficha ? (historialDeVenta(ficha, { ...extra, tn: extra?.tn ?? undefined }) as HechoHistorial[]) : []
  const h3: React.CSSProperties = { margin: 0, fontSize: font.lg, fontWeight: weight.bold }
  const nota = extra?.nota ?? fila.nota
  // El importe de cada producto YA tiene restado su descuento (`nueva-venta.core.js`); el del pago (efectivo, transferencia…)
  // es aparte: base − monto de cada pago. Se detallan los dos.
  const descProductos = (ficha?.lineas ?? []).filter((l) => !l.devuelta).reduce((a, l) => a + l.descuento + l.rebaja, 0)
  const descPagos = (ficha?.pagos ?? []).filter((p) => p.base != null && p.base > p.monto).map((p) => ({ texto: `Descuento ${p.cuenta ?? p.medio ?? 'del pago'}${p.porcentaje ? ` ${p.porcentaje}%` : ''}`, monto: p.base! - p.monto }))
  const descuentos = descProductos + descPagos.reduce((a, d) => a + d.monto, 0)
  // 27-nov (Bruno, #7588: «la reparte entre los productos el envio»): el envío y el descuento de TN/GN viven en la venta, ⛔ en un
  // renglón ni en el pago ⇒ sin mostrarlos, los productos ⛔ llegaban al total. `resto` = lo que falta para cerrar: positivo es
  // un descuento (cupón, transferencia de TN), negativo un ajuste del mayorista. Sólo en una venta: un cambio cierra distinto.
  const envio = ficha?.envio ?? 0
  const sumaProductos = (ficha?.lineas ?? []).filter((l) => !l.devuelta).reduce((a, l) => a + l.importe, 0)
  const resto = v && v.tipo === 'venta' ? Math.round((sumaProductos - descPagos.reduce((a, d) => a + d.monto, 0) + envio - v.total) * 100) / 100 : 0
  const otroDesc = Math.abs(resto) >= 1 ? resto : 0

  return (
    <FichaCostado abierta ventana onCerrar={onCerrar} titulo={titulo} etiqueta={`Ficha de la venta ${fila.ref}`} pie={pie}>
      {error && <Notice tone="danger" onClose={() => setError(null)}>{error}</Notice>}

      <div style={{ display: 'flex', justifyContent: 'space-between', gap: space[3], alignItems: 'flex-start' }}>
        <div style={{ minWidth: 0 }}>
          <h2 style={{ margin: 0, fontSize: 22, fontWeight: weight.bold, overflowWrap: 'anywhere' }}>{fila.cliente}</h2>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
            <ChipEstado mapa={ESTADO} k={fila.estadoKey} /><ChipEstado mapa={COBRO} k={fila.cobroKey} />{fila.prueba && <ChipEstado mapa={{ p: ['warning', 'Prueba'] }} k="p" />}
          </div>
        </div>
        <div style={{ textAlign: 'right', flex: '0 0 auto' }}>
          <div style={{ fontSize: font.sm, color: color.mut }}>{debe || esPedido ? 'Pendiente' : 'Total'}</div>
          <div style={{ fontSize: 26, fontWeight: weight.bold, fontVariantNumeric: 'tabular-nums', color: debe || esPedido ? 'var(--mo-warning-ink)' : color.ink }}>{plata(debe || esPedido ? fila.saldo : fila.total)}</div>
        </div>
      </div>

      {!angosta && <div style={{ display: 'flex', gap: space[2], flexWrap: 'wrap', alignItems: 'center' }}>
        {debe && puedeErp('cobrar') && <Button onClick={() => abrirVentana('cobro')}>Registrar cobro</Button>}
        {esPedido && <Button onClick={() => window.open('/cobranzas', '_blank', 'noopener')}>Cobrar ↗</Button>}
        {fila.link && <Button variant="outline" onClick={() => window.open(fila.link!, '_blank', 'noopener')}>Ver el pedido en Tienda Nube ↗</Button>}
        {!esPedido && puedeErp('editar-venta') && <Button variant="outline" disabled={fila.anulada} onClick={() => abrirVentana('editar')}>Editar</Button>}
        {!esPedido && puedeErp('cambiar') && <Button variant="outline" disabled={fila.anulada} onClick={() => irACaja('cambio')}>Cambiar producto</Button>}
        {menu.length > 0 && <MenuAcciones acciones={menu} etiqueta={`Más acciones de la venta ${fila.ref}`} vertical />}
      </div>}

      {esPedido ? (
        <>
          {fila.entregadoSinCobrar && <Notice tone="danger"><b>Entregado sin cobrar</b>: ya no reserva stock.</Notice>}
          {fila.paraCancelar && <Notice tone="danger"><b>{fila.dias} días sin pagar</b>: cancelalo en Tienda Nube.</Notice>}
          {fila.paraDesarmar && <Notice tone="danger"><b>Pago anulado</b>: hay que desarmar el pedido.</Notice>}
          <DatosFicha>
            <DatoFicha titulo="Entró">{`${cuandoCorto(fila.pedidoEn)}${fila.dias != null ? ` · ${fila.dias === 0 ? 'hoy' : fila.dias === 1 ? 'hace 1 día' : `hace ${fila.dias} días`}` : ''}`}</DatoFicha>
            <DatoFicha titulo="Eligió pagar con">{fila.medio ?? '—'}</DatoFicha>
            <DatoFicha titulo="Tienda">{LINEA[fila.linea] ?? fila.linea}</DatoFicha>
          </DatosFicha>
          {!!fila.prendas?.length && (
            <section>
              <h3 style={h3}>{fila.entregadoSinCobrar ? 'Productos' : 'Productos reservados'}{fila.unidades != null && ` · ${fila.unidades}`}</h3>
              {fila.prendas.map((x, i) => (
                <div key={`${x.sku ?? x.nombre}-${i}`} style={{ display: 'flex', justifyContent: 'space-between', gap: space[3], padding: '10px 0', borderBottom: `1px solid ${color.bg2}` }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: weight.semibold }}>{x.nombre ?? x.sku ?? 'Sin nombre'}</div>
                    {x.sku && <div style={{ fontSize: font.sm, color: color.mut }}>{x.sku}</div>}
                  </div>
                  <span style={{ whiteSpace: 'nowrap', color: color.ink2 }}>{x.cantidad} u.</span>
                </div>
              ))}
            </section>
          )}
        </>
      ) : !ficha ? (
        <span style={{ color: color.mut }}>Leyendo…</span>
      ) : (
        <>
          {v?.prueba && <Notice tone="warning">Venta de prueba: no mueve el stock.</Notice>}
          {ficha?.sinCreditoGN && <Notice tone="neutral">Vendida a cuenta a un cliente sin crédito.</Notice>}
          {ficha.anulacion && <Notice tone="danger">Anulada el {cuandoCorto(ficha.anulacion.anuladaEn)} por {ficha.anulacion.usuario}: «{ficha.anulacion.motivo}».</Notice>}
          {ficha.anulacion && ficha.anulacion.vuelta !== 'ya' && dev && !dev.volvio && (
            <DesarmeVenta marca={marca} ficha={ficha} refVenta={fila.ref} onListo={onCambio} />
          )}

          {extra?.cobroEnEntrega?.porVerificar && <Notice tone="warning"><b>Transferencia</b> cobrada al entregar: falta validarla en Pagos recibidos.</Notice>}
          {/* Darío 19-nov: en la ventana, dos columnas. Izquierda lo que se vendió y cómo se pagó; derecha los datos y el historial. */}
          <div style={{ display: 'grid', gridTemplateColumns: angosta ? '1fr' : 'minmax(0, 1.25fr) minmax(0, 1fr)', gap: angosta ? space[5] : 32, alignItems: 'start' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: space[5], minWidth: 0 }}>
          <section>
            <h3 style={h3}>Productos</h3>
            {ficha.lineas.map((l) => (
              <div key={l.id} style={{ display: 'flex', justifyContent: 'space-between', gap: space[3], padding: '10px 0', borderBottom: `1px solid ${color.bg2}` }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: weight.semibold }}>{l.nombre ?? 'Sin nombre'}{l.devuelta && <span style={{ marginLeft: 6, color: 'var(--mo-warning-ink)', fontSize: font.sm }}>devuelta</span>}{l.agregada && <span style={{ marginLeft: 6, color: 'var(--mo-warning-ink)', fontSize: font.sm }}>agregada al corregir</span>}</div>
                  <div style={{ fontSize: font.sm, color: color.mut }}>{l.talleNombre ?? l.talle} · {l.cantidad} u.{l.cantidadOriginal != null ? ` (eran ${l.cantidadOriginal})` : ''}{l.descuento || l.rebaja ? ` · descuento ${plata(l.descuento + l.rebaja)}` : ''}</div>
                </div>
                <span style={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{plata(l.importe)}</span>
              </div>
            ))}
            {/* Darío 19-nov: el pago ⛔ se resta acá (va en «Forma de pago»); lo que se detalla es el DESCUENTO, si hubo. */}
            {(descuentos > 0 || envio > 0 || otroDesc !== 0) && <>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 0 0', color: color.mut }}><span>Subtotal</span><span style={{ fontVariantNumeric: 'tabular-nums' }}>{plata(v!.total + descuentos + otroDesc - envio)}</span></div>
              {descProductos > 0 && <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0 0', color: 'var(--mo-success-ink)' }}><span>Descuento en productos</span><span style={{ fontVariantNumeric: 'tabular-nums' }}>− {plata(descProductos)}</span></div>}
              {descPagos.map((d, i) => <div key={i} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0 0', color: 'var(--mo-success-ink)' }}><span>{d.texto}</span><span style={{ fontVariantNumeric: 'tabular-nums' }}>− {plata(d.monto)}</span></div>)}
              {otroDesc > 0 && <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0 0', color: 'var(--mo-success-ink)' }}><span>Descuento</span><span style={{ fontVariantNumeric: 'tabular-nums' }}>− {plata(otroDesc)}</span></div>}
              {otroDesc < 0 && <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0 0', color: color.mut }}><span>Ajuste</span><span style={{ fontVariantNumeric: 'tabular-nums' }}>+ {plata(-otroDesc)}</span></div>}
              {envio > 0 && <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0 0', color: color.mut }}><span>Envío</span><span style={{ fontVariantNumeric: 'tabular-nums' }}>+ {plata(envio)}</span></div>}
            </>}
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 0 0', fontWeight: weight.bold }}><span>Total</span><span>{plata(v!.total)}</span></div>
            {debe && <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0 0', fontWeight: weight.bold, color: 'var(--mo-warning-ink)' }}><span>Pendiente</span><span>{plata(fila.saldo)}</span></div>}
          </section>
          {nota ? (
            <div style={{ display: 'flex', gap: space[3], alignItems: 'flex-start', padding: '12px 14px', borderRadius: 10, background: 'var(--mo-warning-bg)', border: '1px solid var(--mo-warning-border)' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: font.sm, color: 'var(--mo-warning-ink)', fontWeight: weight.semibold }}>Nota · <span style={{ fontWeight: weight.normal }}>{nota.de}</span></div>
                <div style={{ color: color.ink, overflowWrap: 'anywhere' }}>{nota.texto}</div>
              </div>
              {!fila.anulada && <Button size="sm" variant="ghost" onClick={() => abrirVentana('editar')}>Editar</Button>}
            </div>
          ) : null /* Darío 19-nov: «Agregar nota» no se entendía; la nota se carga en Editar. */}

          {!!corr?.correcciones.length && (
            <Notice tone={corr.diferencia === 0 ? 'neutral' : 'warning'}>
              <b>Venta corregida</b>: total {plata(corr.total ?? v!.total)}{v?.totalOriginal != null && v.totalOriginal !== (corr.total ?? v.total) ? ` (era ${plata(v.totalOriginal)})` : ''}{corr.aCuenta ? ' · cargado en la cuenta.' : <> · cobrado {plata(corr.cobrado ?? 0)}.{' '}
              {corr.diferencia > 0 ? `Faltan cobrar ${plata(corr.diferencia)}.` : corr.diferencia < 0 ? `Sobran ${plata(-corr.diferencia)}: hay que devolverlos.` : 'Lo cobrado coincide.'}</>}
            </Notice>
          )}

          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: space[5], minWidth: 0 }}>
          <DatosFicha>
            {/* Darío 19-nov: Canal (era «Origen», que ya decía el canal y la línea) · Vendedor · Ubicación · Forma de pago. */}
            <DatoFicha titulo="Canal">{fila.origenTexto}</DatoFicha>
            <DatoFicha titulo="Vendedor">{extra?.vendedor || fila.vendio}</DatoFicha>
            <DatoFicha titulo="Ubicación">{NOMBRE_DEPOSITO[v!.deposito as keyof typeof NOMBRE_DEPOSITO] ?? v!.deposito}</DatoFicha>
            <DatoFicha titulo="Factura">{fila.factura ? `${fila.factura.numero}${fila.factura.de === 'gn' ? ' (GN)' : ''}` : 'Sin factura'}</DatoFicha>
            <DatoFicha titulo={ficha.pagos.length > 1 ? 'Formas de pago' : 'Forma de pago'}>
              {ficha.pagos.length ? ficha.pagos.map((p, i) => (
                <div key={i}>{p.medio === 'cuenta' ? 'A cuenta' : p.cuenta ?? p.medio ?? 'Pago'}{ficha.pagos.length > 1 && <span style={{ color: color.mut }}> · {plata(p.monto)}</span>}</div>
              )) : '—'}
            </DatoFicha>
            {extra?.entrega && <DatoFicha titulo="Entrega">{[ENTREGA[extra.entrega.tipo], extra.entrega.direccion].filter(Boolean).join(' · ')}</DatoFicha>}
            {extra?.cobroEnEntrega && <DatoFicha titulo="Contraentrega">{[extra.cobroEnEntrega.formaPago ? COBRO_EN_ENTREGA[extra.cobroEnEntrega.formaPago] : null, extra.cobroEnEntrega.entrego, extra.cobroEnEntrega.fecha ? cuandoCorto(extra.cobroEnEntrega.fecha) : null].filter(Boolean).join(' · ')}</DatoFicha>}
            {extra?.gnNumero && <DatoFicha titulo="Sistema anterior">{`venta ${extra.gnNumero}`}</DatoFicha>}
          </DatosFicha>

          <section style={{ display: 'flex', flexDirection: 'column', gap: space[3] }}>
            <h3 style={h3}>Historial</h3>
            <Historial hechos={hechos} cuandoTexto={cuandoCorto} />
            {extra?.motor && <span style={{ fontSize: font.sm, color: color.mut2 }}>No se pudo leer el historial.</span>}
            {!puede.editar && !extra?.motor && <span style={{ fontSize: font.sm, color: color.mut2 }}>Editar todavía no está disponible.</span>}
          </section>
          </div>
          </div>
        </>
      )}

      <Modal
        abierto={anulando} onCerrar={() => setAnulando(false)} titulo={`Anular la venta ${fila.ref}`}
        pie={<>
          <Button variant="outline" onClick={() => setAnulando(false)}>Cancelar</Button>
          <Button tone="danger" disabled={trabajando || !ficha || motivo.trim().length < MOTIVO_MINIMO || !!ficha?.puedeAnular || faltaClienta} onClick={() => void confirmarAnular()}>Anular venta</Button>
        </>}
      >
        {ficha?.puedeAnular ? <Notice tone="warning">{ficha.puedeAnular}</Notice> : !dev ? <span style={{ color: color.mut }}>Leyendo…</span> : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: space[3], marginBottom: space[3] }}>
            <DatoFicha titulo="Los productos">{textoDeVuelta(dev.vueltaSiAnula, { deposito: NOMBRE_DEPOSITO[v!.deposito as keyof typeof NOMBRE_DEPOSITO] ?? v!.deposito, prueba: !!v?.prueba })}</DatoFicha>
            {hayQueElegir ? (
              <div role="radiogroup" aria-label="Cómo se devuelve lo pagado" style={{ display: 'flex', flexDirection: 'column', gap: space[2] }}>
                <span style={{ fontSize: font.sm, color: color.mut }}>Devolución</span>
                {([
                  ['plata', `Devolver la plata · ${plata(dev.pagadoEnPlata)}`, `Por la misma forma de pago con que pagó (${ficha!.pagos.filter((p) => p.medio !== 'cuenta' && p.medio !== 'saldo').map((p) => p.cuenta ?? p.medio).join(', ')}).`],
                  ['saldo', `Dejar saldo a favor · ${plata(dev.aLista)}`, 'A precio de lista, para usar en otra compra.'],
                ] as const).map(([k, t, d]) => (
                  <button
                    key={k} type="button" role="radio" aria-checked={forma === k} onClick={() => setForma(k)}
                    style={{ height: 'auto', textAlign: 'left', padding: '10px 12px', borderRadius: 10, cursor: 'pointer', background: forma === k ? color.brandBg : color.surface, border: `1px solid ${forma === k ? color.brandBorder : color.line}` }}
                  >
                    <div style={{ fontWeight: weight.semibold }}>{t}</div>
                    <div style={{ fontSize: font.sm, color: color.mut }}>{d}</div>
                  </button>
                ))}
              </div>
            ) : <DatoFicha titulo="Lo pagado">No entró plata: no hay nada que devolver.</DatoFicha>}
            {pideClienta && (
              <div style={{ display: 'flex', gap: space[2] }}>
                <Field label="Documento de la clienta" required><input className="mo-input" value={cliDoc} onChange={(e) => setCliDoc(e.target.value)} /></Field>
                <Field label="Nombre" required><input className="mo-input" value={cliNombre} onChange={(e) => setCliNombre(e.target.value)} /></Field>
              </div>
            )}
            <span style={{ fontSize: font.sm, color: color.ink2 }}>No se deshace.{ficha?.facturada && ' Tiene factura: después va la nota de crédito.'}</span>
          </div>
        )}
        <Field label="Motivo" required>
          <textarea className="mo-input mo-input--multi" style={{ width: '100%', boxSizing: 'border-box' }} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
        </Field>
      </Modal>
      <Modal
        abierto={corrigiendo} onCerrar={() => setCorrigiendo(false)} titulo={`Corregir el precio de la venta ${fila.ref}`}
        pie={<>
          <Button variant="outline" onClick={() => setCorrigiendo(false)}>Cancelar</Button>
          <Button disabled={trabajando || !cambian.length || preciosMalos || motivoPrecio.trim().length < MOTIVO_MINIMO} onClick={() => void confirmarCorregir()}>Corregir precio</Button>
        </>}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: space[3], marginBottom: space[3] }}>
          {fila.facturada && <Notice tone="neutral">Con factura no se puede: va nota de crédito.</Notice>}
          {(ficha?.lineas ?? []).filter((l) => !l.devuelta).map((l) => (
            <Field key={l.id} label={`${l.nombre ?? 'Sin nombre'} · variante ${l.talleNombre ?? l.talle} · ${l.cantidad} u.`} hint={`Ahora: ${plata(vigente(l.n, l.precio))}`}>
              <input className="mo-input" inputMode="decimal" value={precios[l.n] ?? ''} onChange={(e) => setPrecios({ ...precios, [l.n]: e.target.value })} />
            </Field>
          ))}
        </div>
        <Field label="Motivo" required>
          <textarea className="mo-input mo-input--multi" style={{ width: '100%', boxSizing: 'border-box' }} value={motivoPrecio} onChange={(e) => setMotivoPrecio(e.target.value)} />
        </Field>
      </Modal>
      {ficha && corrigiendoProductos && (
        <CorregirProductos marca={marca} fila={fila} ficha={ficha} abierto={corrigiendoProductos} onCerrar={() => setCorrigiendoProductos(false)}
          onListo={(aviso) => { setCorrigiendoProductos(false); onCambio(aviso) }} />
      )}
      <Modal
        abierto={medioAbierto} onCerrar={() => setMedioAbierto(false)} titulo={`Corregir la forma de pago de la venta ${fila.ref}`}
        pie={<>
          <Button variant="outline" onClick={() => setMedioAbierto(false)}>Cancelar</Button>
          <Button disabled={trabajando || !medioNuevo || faltaCuenta || motivoMedio.trim().length < MOTIVO_MINIMO} onClick={() => void confirmarMedio()}>Corregir forma de pago</Button>
        </>}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: space[3], marginBottom: space[3] }}>
          <Notice tone="neutral">
            Figura: {(ficha?.pagos ?? []).filter((p) => p.medio !== 'cuenta' && p.medio !== 'saldo').map((p) => `${p.cuenta ?? p.medio ?? 'pago'} ${plata(p.monto)}`).join(' · ') || '—'}.
            {(ficha?.pagos ?? []).some((p) => p.medio === 'efectivo') && ' Deja de sumar al efectivo de la caja.'}
          </Notice>
          <Field label="Forma de pago" required>
            <Select value={medioNuevo} onChange={(e) => { setMedioNuevo(e.target.value); setCuentaReal('') }}>
              <option value="">Elegí la forma de pago…</option>
              {MEDIOS_CORREGIR.map(([k, n]) => <option key={k} value={k}>{n}</option>)}
            </Select>
          </Field>
          {medioNuevo && cuentasReales.length > 0 && (
            <Field label="Cuenta" required>
              <Select value={cuentaReal} onChange={(e) => setCuentaReal(e.target.value)}>
                <option value="">{deLaRuta?.cuenta_real_id ? `${nombreReal(deLaRuta.cuenta_real_id) ?? 'La de la forma de pago'} (la de siempre)` : 'Elegí la cuenta…'}</option>
                {cuentasReales.filter((c) => c.id !== deLaRuta?.cuenta_real_id).map((c) => <option key={c.id} value={c.id}>{nombreReal(c.id)}{deLaRuta?.cuenta_real_id ? ' (excepción)' : ''}</option>)}
              </Select>
            </Field>
          )}
        </div>
        <Field label="Motivo" required>
          <textarea className="mo-input mo-input--multi" style={{ width: '100%', boxSizing: 'border-box' }} value={motivoMedio} onChange={(e) => setMotivoMedio(e.target.value)} />
        </Field>
      </Modal>
      <Modal
        abierto={montoAbierto} onCerrar={() => setMontoAbierto(false)} titulo={`Corregir el monto del cobro de la venta ${fila.ref}`}
        pie={<>
          <Button variant="outline" onClick={() => setMontoAbierto(false)}>Cancelar</Button>
          <Button disabled={trabajando || !(montoLeido > 0) || cobrosEnPlata.length !== 1 || motivoMonto.trim().length < MOTIVO_MINIMO} onClick={() => void confirmarMonto()}>Corregir monto</Button>
        </>}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: space[3], marginBottom: space[3] }}>
          <Notice tone="neutral">
            Figura: {cobrosEnPlata.map((p) => `${p.cuenta ?? p.medio ?? 'pago'} ${plata(p.monto)}`).join(' · ') || '—'}. El precio se corrige aparte.
          </Notice>
          {cobrosEnPlata.length > 1 && <Notice tone="warning">La venta tiene más de un cobro: todavía no disponible.</Notice>}
          <Field label="Monto" required>
            <Input inputMode="decimal" value={montoNuevo} onChange={(e) => setMontoNuevo(e.target.value)} style={{ maxWidth: 200 }} />
          </Field>
        </div>
        <Field label="Motivo" required>
          <textarea className="mo-input mo-input--multi" style={{ width: '100%', boxSizing: 'border-box' }} value={motivoMonto} onChange={(e) => setMotivoMonto(e.target.value)} />
        </Field>
      </Modal>
    </FichaCostado>
  )
}
