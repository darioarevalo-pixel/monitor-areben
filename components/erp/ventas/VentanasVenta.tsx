'use client'

/**
 * Las dos ventanas de una venta (diseño §5): REGISTRAR COBRO de una venta con saldo y EDITAR lo que ⛔ mueve stock ni
 * plata. Desde la fila abren solas (⛔ la ficha detrás); desde la ficha, vuelven a la ficha.
 *
 * 🔑 Editar (contrato §16, `editarVenta`): cliente · quién vendió · entrega · datos para facturar (⛔ si ya está
 * facturada: va con nota de crédito) + la nota (`agregarNota`, editar = otra que reemplaza la última). Prendas, precios
 * y cobros con CANDADO: llevan a Hacer cambio / Registrar cobro / Anular, que dejan rastro.
 * 🔑 Cobrar (§15/§16): `registrarPagoACuenta` imputado a ESTA venta. Lo que pase el saldo va a la venta más vieja que
 * deba; sólo queda a favor si no debe nada (aprobado por Bruno y Darío, 18-oct).
 */

import type { FallaParaCambiar } from '@/components/erp/CambioCaja'
import { useEffect, useState } from 'react'
import { usePuedeErp } from '@/lib/erp/usePuedeErp'
import { Button, Field, Input, Modal, Notice, Select, color, font, space, weight } from '@/components/ui'
import {
  cobrarPedidoTn, cobrarVentaErp, editarVentaErp, guardarNotaDeVenta, leerCobrosDeVenta, leerExtraDeVenta, leerFichaDeVenta,
  type CambiosDeVenta, type CobroDeVenta, type ExtraDeVenta, type FilaVentaLista, type MarcaErp, type PedidoACobrar, type QueSabeElMotor,
} from '@/lib/erp/cliente'
import { paraEditar, parsearMonto } from '@/lib/compromisos/plata.core.js'
import { diaArgentino } from '@/lib/envios/portal.core.js'
import { COBRO, plata } from '@/lib/erp/ventas-lista.core.js'
import { ChipEstado, cuandoCorto } from '@/components/ui/PiezasLista'
import { CampoCuentaReal } from './CampoCuentaReal'
import { pideCuentaReal } from '@/lib/erp/cobro-destino.core.js'
import { useChequeDelCobro } from '@/components/erp/ventas/CamposCheque'

const ESPERA = 'Todavía no disponible.'

/** Lee lo de afuera de la venta (cuentas, lo editable, la nota vigente) para la ventana. */
function useExtra(marca: MarcaErp, id: string, activo: boolean) {
  const [extra, setExtra] = useState<ExtraDeVenta | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (!activo) return
    let vivo = true
    leerExtraDeVenta(marca, id).then((x) => vivo && setExtra(x)).catch((e) => vivo && setError(e instanceof Error ? e.message : 'No se pudo leer la venta.'))
    return () => { vivo = false }
  }, [marca, id, activo])
  return { extra, error }
}

/** Total · Cobrado · Pendiente arriba del modal (diseño «Cobros», 2-dic). */
function Tiles({ total, cobrado, pendiente }: { total: number; cobrado: number; pendiente: number }) {
  const tile = (titulo: string, valor: number, tono: 'neutro' | 'bien' | 'aviso') => (
    <div style={{ flex: '1 1 0', minWidth: 0, padding: '10px 12px', borderRadius: 10, border: `1px solid ${tono === 'bien' ? color.successBorder : tono === 'aviso' ? color.warningBorder : color.line}`, background: tono === 'bien' ? color.successBg : tono === 'aviso' ? color.warningBg : color.bg }}>
      <div style={{ fontSize: font.sm, color: tono === 'bien' ? color.successInk : tono === 'aviso' ? color.warningInk : color.mut }}>{titulo}</div>
      <div style={{ fontSize: font.xl, fontWeight: weight.bold, fontVariantNumeric: 'tabular-nums', color: tono === 'bien' ? color.successInk : tono === 'aviso' ? color.warningInk : color.ink }}>{plata(valor)}</div>
    </div>
  )
  return (
    <div style={{ display: 'flex', gap: space[2] }}>
      {tile('Total', total, 'neutro')}
      {tile('Cobrado', cobrado, pendiente > 0 ? 'neutro' : 'bien')}
      {tile('Pendiente', pendiente, pendiente > 0 ? 'aviso' : 'neutro')}
    </div>
  )
}

/** Los cobros de la venta: Fecha · Cuenta · Monto · Responsable. */
function TablaCobros({ cobros }: { cobros: CobroDeVenta[] | null }) {
  const th: React.CSSProperties = { padding: '8px 10px', fontSize: font.sm, fontWeight: weight.semibold, color: color.mut, textAlign: 'left', background: color.bg }
  const td: React.CSSProperties = { padding: '8px 10px', borderTop: `1px solid ${color.line}` }
  return (
    <div>
      <div style={{ fontSize: font.sm, fontWeight: weight.semibold, color: color.ink2, marginBottom: 6 }}>Cobros</div>
      <div style={{ border: `1px solid ${color.line}`, borderRadius: 10, overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: font.base }}>
          <thead><tr><th style={th}>Fecha</th><th style={th}>Cuenta</th><th style={{ ...th, textAlign: 'right' }}>Monto</th><th style={th}>Responsable</th></tr></thead>
          <tbody>
            {cobros == null ? <tr><td style={{ ...td, color: color.mut }} colSpan={4}>Leyendo…</td></tr>
              : !cobros.length ? <tr><td style={{ ...td, color: color.mut }} colSpan={4}>—</td></tr>
              : cobros.map((c, i) => (
                <tr key={i}>
                  <td style={{ ...td, whiteSpace: 'nowrap' }}>{cuandoCorto(c.fecha)}</td>
                  <td style={td}>{c.cuenta ?? '—'}</td>
                  <td style={{ ...td, textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{plata(c.monto)}</td>
                  <td style={{ ...td, color: color.ink2 }}>{c.usuario ?? '—'}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

/** Medios que ⛔ son un cobro: lo que quedó a cuenta y el saldo a favor usado. */
const NO_ES_COBRO = ['cuenta', 'saldo']

/**
 * 🎯 El modal «Cobros» de una VENTA (Bruno 2-dic: «el botón $ diga una sección de cobros y que vea si está cobrado o asignar un
 * cobro»). Arriba Total · Cobrado · Pendiente; los cobros (los de la venta + los imputados después); y, si queda Pendiente y el
 * rol cobra, Monto · Cuenta · Fecha y «Cobrar $ X» (`registrarPagoACuenta` imputado a ESTA venta).
 */
export function VentanaCobro({ marca, fila, puede, onCerrar, onHecho }: {
  marca: MarcaErp
  fila: FilaVentaLista
  puede: QueSabeElMotor
  onCerrar: () => void
  onHecho: (aviso: string) => void
}) {
  const cobra = usePuedeErp(marca)('cobrar')
  const conSaldo = fila.saldo > 0 && cobra && !fila.anulada
  const { extra, error: errLeer } = useExtra(marca, fila.id, conSaldo)
  const [cobros, setCobros] = useState<CobroDeVenta[] | null>(null)
  const [errCobros, setErrCobros] = useState<string | null>(null)
  useEffect(() => {
    let vivo = true
    Promise.all([leerFichaDeVenta(marca, fila.id), leerCobrosDeVenta(marca, fila.id)])
      .then(([f, d]) => {
        if (!vivo) return
        const deLaVenta = f.pagos.filter((p) => !NO_ES_COBRO.includes(String(p.medio))).map((p) => ({ fecha: f.venta.ocurridaEn, cuenta: p.cuenta ?? p.medio, monto: p.monto, usuario: f.venta.usuario ?? null }))
        setCobros([...deLaVenta, ...(d.cobros ?? [])])
      })
      .catch((e) => vivo && setErrCobros(e instanceof Error ? e.message : 'No se pudieron leer los cobros.'))
    return () => { vivo = false }
  }, [marca, fila.id])
  const [monto, setMonto] = useState(paraEditar(fila.saldo))
  const [cuenta, setCuenta] = useState('')
  const [hoyDia] = useState(() => diaArgentino(Date.now()))
  const [fecha, setFecha] = useState(hoyDia)
  const [error, setError] = useState<string | null>(null)
  const [trabajando, setTrabajando] = useState(false)
  // Una clave por ventana abierta: reintentar el MISMO cobro ⛔ lo duplica (el motor deduplica por `origen_ref`).
  const [ref] = useState(() => crypto.randomUUID())
  const n = parsearMonto(monto)
  const chq = useChequeDelCobro(marca, extra?.cuentas ?? [], cuenta)
  const cuentas = chq.cuentas
  const bloqueo = !conSaldo ? null : !puede.cobrar ? ESPERA : !fila.clienteId ? 'La venta no tiene cliente.' : null
  const resto = n != null && n > fila.saldo ? Math.round((n - fila.saldo) * 100) / 100 : 0
  const [cuentaReal, setCuentaReal] = useState('')
  const pide = pideCuentaReal({ cuenta: cuentas.find((c) => String(c.id) === cuenta), rutas: extra?.rutas, cuentasReales: extra?.cuentasReales, marca: fila.linea, canal: fila.canal, fecha })
  const faltaReal = pide && !cuentaReal
  const total = fila.total

  async function registrar() {
    if (n == null || n <= 0) return setError('Escribí el monto.')
    if (!cuenta) return setError('Elegí la cuenta.')
    if (faltaReal) return setError('Elegí a qué cuenta entró la plata.')
    if (chq.falta) return setError(chq.falta)
    setTrabajando(true)
    try {
      await cobrarVentaErp(marca, { ventaId: fila.id, clienteId: fila.clienteId!, linea: fila.linea, monto: n, saldo: fila.saldo, cuenta, ...(pide ? { cuentaReal } : {}), canal: fila.canal ?? null, fecha, ref, prueba: fila.prueba, ...chq.extra })
      onHecho(`Cobro de ${plata(n)} registrado.${chq.esCheque ? ' El cheque quedó en cartera.' : ''}`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo registrar el cobro.')
    } finally {
      setTrabajando(false)
    }
  }

  return (
    <Modal
      abierto onCerrar={onCerrar}
      titulo={<span style={{ display: 'flex', alignItems: 'center', gap: space[3], flexWrap: 'wrap' }}>Cobros · Venta {fila.ref}<ChipEstado mapa={COBRO} k={fila.cobroKey} /></span>}
      pie={<>
        <Button variant="outline" onClick={onCerrar}>{conSaldo ? 'Cancelar' : 'Cerrar'}</Button>
        {conSaldo && <Button disabled={!!bloqueo || trabajando || n == null || n <= 0 || !cuenta || faltaReal || !!chq.falta} onClick={() => void registrar()}>Cobrar {n != null && n > 0 ? plata(n) : ''}</Button>}
      </>}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: space[3] }}>
        <span style={{ color: color.mut, fontSize: font.sm }}>{fila.cliente}{fila.origenTexto ? ` · ${fila.origenTexto}` : ''}</span>
        <Tiles total={total} cobrado={Math.max(0, total - fila.saldo)} pendiente={fila.saldo} />
        {errCobros ? <Notice tone="danger">{errCobros}</Notice> : <TablaCobros cobros={cobros} />}
        {conSaldo && <>
          {bloqueo && <Notice tone="warning">{bloqueo}</Notice>}
          {(error || errLeer) && <Notice tone="danger" onClose={() => setError(null)}>{error || errLeer}</Notice>}
          <div style={{ display: 'flex', gap: space[3], flexWrap: 'wrap' }}>
            <Field label="Monto" style={{ flex: '1 1 140px' }}><Input inputMode="decimal" value={monto} onChange={(e) => setMonto(e.target.value)} /></Field>
            <Field label="Cuenta" style={{ flex: '1 1 200px' }}>
              <Select value={cuenta} onChange={(e) => setCuenta(e.target.value)}>
                <option value="">{extra ? 'Elegir…' : 'Leyendo…'}</option>
                {cuentas.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
              </Select>
            </Field>
            <Field label="Fecha"><Input type="date" value={fecha} max={hoyDia} onChange={(e) => setFecha(e.target.value)} /></Field>
          </div>
          {pide && <CampoCuentaReal cuentas={extra?.cuentasReales ?? []} valor={cuentaReal} onCambio={setCuentaReal} />}
          {chq.campos}
          {resto > 0 && <Notice tone="warning">{plata(resto)} de más: van a la venta más vieja que deba.</Notice>}
        </>}
      </div>
    </Modal>
  )
}

/**
 * 🎯 El modal «Cobros» de un PEDIDO de Tiendanube sin pagar (Bruno 2-dic; caso Stunned #168): productos · descuento · envío ·
 * cobrado · Pendiente, el tilde «Retira en el local · sin envío» y Monto · Cuenta · Fecha. Cobrar = la venta nace AHORA en la
 * cuenta elegida (motor `cobrarPedidoTN`), por el total del pedido o sin el envío. El monto ⛔ se tipea (es el del pedido, como
 * en la entrega de Logística) y la fecha es hoy: así el efectivo entra al cierre de la caja del local (Bruno 2-dic).
 */
export function VentanaCobroPedido({ marca, fila, onCerrar, onHecho }: {
  marca: MarcaErp
  fila: FilaVentaLista
  onCerrar: () => void
  onHecho: (aviso: string) => void
}) {
  const [datos, setDatos] = useState<{ pedido: PedidoACobrar; cuentas: Array<{ id: string; nombre: string; medio: string }> } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [sinEnvio, setSinEnvio] = useState(false)
  const [cuenta, setCuenta] = useState('')
  const [trabajando, setTrabajando] = useState(false)
  const [ref] = useState(() => crypto.randomUUID())
  const [hoyDia] = useState(() => diaArgentino(Date.now()))
  useEffect(() => {
    let vivo = true
    leerCobrosDeVenta(marca, fila.id).then((d) => {
      if (!vivo || !d.pedido) return
      setDatos({ pedido: d.pedido, cuentas: d.cuentas ?? [] })
      // Arranca como el pedido: retira ⇒ sin envío; la cuenta del medio que eligió en Tiendanube, si hay una con ese nombre.
      setSinEnvio(d.pedido.retira && d.pedido.envio > 0)
      const delMedio = (d.cuentas ?? []).find((c) => fila.medio && c.nombre.toLowerCase() === fila.medio.toLowerCase())
      if (delMedio) setCuenta(delMedio.id)
    }).catch((e) => vivo && setError(e instanceof Error ? e.message : 'No se pudo leer el pedido.'))
    return () => { vivo = false }
  }, [marca, fila.id, fila.medio])
  const p = datos?.pedido
  const pendiente = p ? Math.round((p.total - (sinEnvio ? p.envio : 0)) * 100) / 100 : fila.total
  const tachado = sinEnvio

  async function cobrar() {
    if (!cuenta) return setError('Elegí la cuenta.')
    setTrabajando(true); setError(null)
    try {
      const r = await cobrarPedidoTn(marca, { pedido: fila.id, cuenta, sinEnvio, ref })
      onHecho(`Cobro de ${plata(r.total)} registrado.${r.numero ? ` Venta #${r.numero}.` : ''}`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo cobrar el pedido.')
    } finally {
      setTrabajando(false)
    }
  }

  const renglon = (izq: React.ReactNode, der: React.ReactNode, extra?: React.CSSProperties) => (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: space[3], ...extra }}><span>{izq}</span><span style={{ fontVariantNumeric: 'tabular-nums' }}>{der}</span></div>
  )
  return (
    <Modal
      abierto onCerrar={onCerrar}
      titulo={<span style={{ display: 'flex', alignItems: 'center', gap: space[3], flexWrap: 'wrap' }}>Cobros · Pedido #{p?.numero ?? fila.ref.replace(/\D/g, '')}<ChipEstado mapa={COBRO} k="sinpagar" /></span>}
      pie={<>
        <Button variant="outline" onClick={onCerrar}>Cancelar</Button>
        <Button disabled={!p || !cuenta || trabajando} onClick={() => void cobrar()}>Cobrar {plata(pendiente)}</Button>
      </>}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: space[3] }}>
        <span style={{ color: color.mut, fontSize: font.sm }}>{[fila.cliente, 'Tiendanube', fila.medio].filter(Boolean).join(' · ')}</span>
        {error && <Notice tone="danger" onClose={() => setError(null)}>{error}</Notice>}
        {!p ? (!error && <span style={{ color: color.mut }}>Leyendo…</span>) : <>
          <div style={{ padding: '12px 14px', borderRadius: 10, background: color.bg, border: `1px solid ${color.line}`, display: 'flex', flexDirection: 'column', gap: 6, fontSize: font.base }}>
            {renglon(fila.unidades ? `${fila.unidades} ${fila.unidades === 1 ? 'producto' : 'productos'}` : 'Productos', plata(p.subtotal))}
            {p.descuento > 0 && renglon('Descuento', `− ${plata(p.descuento)}`, { color: color.successInk })}
            {p.envio > 0 && renglon('Envío', plata(p.envio), tachado ? { color: color.mut, textDecoration: 'line-through' } : undefined)}
            <div style={{ height: 1, background: color.line, margin: '2px 0' }} />
            {renglon('Cobrado', plata(0))}
            {renglon(<b>Pendiente</b>, <b>{plata(pendiente)}</b>, { color: color.warningInk, fontSize: font.md })}
          </div>
          {p.envio > 0 && (
            <label style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: font.base, cursor: 'pointer' }}>
              <input type="checkbox" checked={sinEnvio} onChange={(e) => setSinEnvio(e.target.checked)} style={{ width: 18, height: 18 }} />
              Retira en el local · sin envío
            </label>
          )}
          <div style={{ display: 'flex', gap: space[3], flexWrap: 'wrap' }}>
            <Field label="Monto" style={{ flex: '1 1 140px' }}><Input value={plata(pendiente)} disabled /></Field>
            <Field label="Cuenta" style={{ flex: '1 1 200px' }}>
              <Select value={cuenta} onChange={(e) => setCuenta(e.target.value)}>
                <option value="">Elegir…</option>
                {datos.cuentas.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
              </Select>
            </Field>
            <Field label="Fecha"><Input type="date" value={hoyDia} disabled /></Field>
          </div>
        </>}
      </div>
    </Modal>
  )
}

const CONDICIONES: Array<[string, string]> = [['5', 'Consumidor final'], ['6', 'Monotributo'], ['1', 'Responsable inscripto'], ['4', 'Exento']]

type PropsEditar = {
  marca: MarcaErp
  fila: FilaVentaLista
  puede: QueSabeElMotor
  vendedores: string[]
  onCerrar: () => void
  onHecho: (aviso: string) => void
  irACaja: (que: 'cambio' | 'factura', ventaId?: string, falla?: FallaParaCambiar | null) => void
  abrirCobro: () => void
  anular: () => void
}

/** Lee lo de hoy y recién ahí arma el formulario (los campos nacen con lo que la venta tiene). */
export function VentanaEditar(p: PropsEditar) {
  const { extra, error } = useExtra(p.marca, p.fila.id, true)
  if (!extra) {
    return (
      <Modal abierto onCerrar={p.onCerrar} titulo={`Editar la venta ${p.fila.ref}`} pie={<Button variant="outline" onClick={p.onCerrar}>Cancelar</Button>}>
        {error ? <Notice tone="danger">{error}</Notice> : <span style={{ color: color.mut }}>Leyendo…</span>}
      </Modal>
    )
  }
  return <FormEditar {...p} extra={extra} />
}

function FormEditar({ marca, fila, puede, vendedores, onCerrar, onHecho, irACaja, abrirCobro, anular, extra }: PropsEditar & { extra: ExtraDeVenta }) {
  // Lo de hoy: lo que se compara para mandar SÓLO lo que cambió.
  const hoy = {
    vendedor: extra.vendedor ?? '', entrega: extra.entrega?.tipo ?? '', direccion: extra.entrega?.direccion ?? '',
    facDoc: extra.facturar?.doc ?? '', facCond: extra.facturar ? String(extra.facturar.condicion_iva) : '', nota: extra.nota?.texto ?? fila.nota?.texto ?? '',
  }
  const [doc, setDoc] = useState('')
  const [vendedor, setVendedor] = useState(hoy.vendedor)
  const [entrega, setEntrega] = useState(hoy.entrega)
  const [direccion, setDireccion] = useState(hoy.direccion)
  const [facDoc, setFacDoc] = useState(hoy.facDoc)
  const [facCond, setFacCond] = useState(hoy.facCond)
  const [nota, setNota] = useState(hoy.nota)
  const [error, setError] = useState<string | null>(null)
  const [trabajando, setTrabajando] = useState(false)
  // 10-nov: los caminos de abajo, sólo los que el rol puede (el servidor frena igual; ⛔ un botón que termina en 403).
  const rol = usePuedeErp(marca)

  const cambios: CambiosDeVenta = {}
  if (vendedor.trim() !== hoy.vendedor) cambios.vendedor = vendedor.trim() || null
  if (entrega !== hoy.entrega || direccion.trim() !== hoy.direccion) cambios.entrega = entrega ? { tipo: entrega as 'retira' | 'envio' | 'cadete', ...(direccion.trim() ? { direccion: direccion.trim() } : {}) } : null
  if (!fila.facturada && (facDoc.trim() !== hoy.facDoc || facCond !== hoy.facCond)) cambios.facturar = facDoc.trim() && facCond ? { doc: facDoc.replace(/\D/g, ''), condicion_iva: Number(facCond) as 1 | 4 | 5 | 6 } : null
  const cambiaNota = nota.trim() !== hoy.nota.trim() && !!nota.trim()
  const cambiaCliente = !!doc.trim()
  const hayAlgo = Object.keys(cambios).length > 0 || cambiaNota || cambiaCliente
  const faltaDireccion = (entrega === 'envio' || entrega === 'cadete') && !direccion.trim()
  const bloqueoEditar = !puede.editar && (Object.keys(cambios).length > 0 || cambiaCliente) ? ESPERA : null
  const bloqueoNota = !puede.notas && cambiaNota ? ESPERA : null

  async function guardar() {
    setTrabajando(true)
    try {
      if (Object.keys(cambios).length || cambiaCliente) await editarVentaErp(marca, fila.id, cambios, cambiaCliente ? doc : null)
      if (cambiaNota) await guardarNotaDeVenta(marca, fila.id, nota.trim(), extra.nota?.id ?? null)
      onHecho('Cambios guardados.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar.')
    } finally {
      setTrabajando(false)
    }
  }

  const fila2: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: space[3] }
  return (
    <Modal
      abierto onCerrar={onCerrar} titulo={`Editar la venta ${fila.ref}`} ancho="ancho" cerrarConFondo={false}
      pie={<>
        <Button variant="outline" onClick={onCerrar}>Cancelar</Button>
        <Button disabled={!hayAlgo || trabajando || faltaDireccion || !!bloqueoEditar || !!bloqueoNota} onClick={() => void guardar()}>Guardar</Button>
      </>}
    >
      <p style={{ marginTop: 0, color: color.mut }}>{fila.cliente} · {cuandoCorto(fila.pedidoEn)}</p>
      {(bloqueoEditar || bloqueoNota) && <Notice tone="warning">{bloqueoEditar || bloqueoNota}</Notice>}
      {error && <Notice tone="danger" onClose={() => setError(null)}>{error}</Notice>}
      <div style={{ display: 'flex', flexDirection: 'column', gap: space[4] }}>
        <div style={fila2}>
          <Field label="Cliente" hint={`Hoy: ${fila.cliente}.`}>
            <Input inputMode="numeric" value={doc} onChange={(e) => setDoc(e.target.value)} placeholder="DNI o CUIT" />
          </Field>
          <Field label="Vendió">
            <Input list="erp-vendedores" value={vendedor} onChange={(e) => setVendedor(e.target.value)} placeholder={fila.vendio} />
            <datalist id="erp-vendedores">{vendedores.map((x) => <option key={x} value={x} />)}</datalist>
          </Field>
          <Field label="Entrega">
            <Select value={entrega} onChange={(e) => setEntrega(e.target.value)}>
              <option value="">Sin dato</option><option value="retira">Retira</option><option value="envio">Envío</option><option value="cadete">Cadete</option>
            </Select>
          </Field>
          {(entrega === 'envio' || entrega === 'cadete') && (
            <Field label="Dirección" required><Input value={direccion} onChange={(e) => setDireccion(e.target.value)} /></Field>
          )}
        </div>
        <div style={fila2}>
          <Field label="Datos para facturar · documento" hint={fila.facturada ? 'Ya está facturada: se cambia con nota de crédito.' : undefined}>
            <Input inputMode="numeric" disabled={fila.facturada} value={facDoc} onChange={(e) => setFacDoc(e.target.value)} placeholder="DNI o CUIT" />
          </Field>
          <Field label="Condición frente al IVA">
            <Select disabled={fila.facturada} value={facCond} onChange={(e) => setFacCond(e.target.value)}>
              <option value="">Sin dato</option>{CONDICIONES.map(([k, t]) => <option key={k} value={k}>{t}</option>)}
            </Select>
          </Field>
        </div>
        <Field label="Nota de la venta" hint={extra.nota ? `De ${extra.nota.de}.` : undefined}>
          <textarea className="mo-input mo-input--multi" style={{ width: '100%', boxSizing: 'border-box' }} value={nota} onChange={(e) => setNota(e.target.value)} />
        </Field>
        <div style={{ padding: '12px 14px', borderRadius: 10, background: color.bg, border: `1px dashed ${color.line2}`, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span style={{ fontWeight: weight.semibold }}>Para cambiar productos, precios o cobros:</span>
          <div style={{ display: 'flex', gap: space[2], flexWrap: 'wrap' }}>
            {rol('cambiar') && <Button size="sm" variant="outline" onClick={() => irACaja('cambio')}>Cambiar producto</Button>}
            {rol('cobrar') && <Button size="sm" variant="outline" disabled={!(fila.saldo > 0)} onClick={abrirCobro}>Registrar cobro</Button>}
            {rol('anular') && <Button size="sm" variant="outline" tone="danger" onClick={anular}>Cancelar</Button>}
          </div>
        </div>
      </div>
    </Modal>
  )
}
