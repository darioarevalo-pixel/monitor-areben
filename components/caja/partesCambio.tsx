'use client'

/**
 * Las piezas del modo «Cambios» del POS (maqueta que aprobó Bruno el 27-oct: `maqueta-cambio-pos.html`). Todo el estado y las
 * cuentas viven en `useCambio`; acá sólo se dibuja. Estética del POS (tokens de `app/tokens.css`), ⛔ la del ERP.
 */

import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Badge, Button, Card, Field, Icono, Input, Modal, Notice, PasoCantidad, Select, color, font, radius, space, weight } from '@/components/ui'
import { CUENTA_SALDO } from '@/lib/caja/core.core.js'
import { plata } from '@/lib/caja/ticket'
import { leerEncargadas, type MarcaErp } from '@/lib/erp/cliente'
import { cuandoCorto } from '@/components/ui/PiezasLista'
import { FilaRenglon, ResumenCobro, SiNo, TarjetaMedio, VariosPagos, type Renglon } from '@/components/caja/partes'
import { TalleQueVuelve, type Escaner } from '@/components/caja/VentanaBikini'
import { VentanaTransferencia, hora } from '@/components/caja/EsperaTransferencia'
import { titularesDe } from '@/lib/caja/otra-cuenta.core.js'
import type { Cruce, PagoReciente, Stock, Variante } from '@/lib/caja/cliente'
import { FORMAS_CREDITO, esCredito, medioDeForma } from '@/lib/caja/formas'
import { CuotasDeForma, FilaCredito } from '@/components/caja/TarjetasCredito'
import { MEDIOS_CAMBIO, buscarVentasDelCambio, numeroDeOrigen, porLineas, type Cambio, type FilaVenta, type MedioCambio, type Origen, type VentaOriginal } from '@/components/caja/useCambio'

const tabular = { fontVariantNumeric: 'tabular-nums' as const }

/** La banda naranja de abajo de la cabecera: en qué paso está el cambio y qué sigue. */
export function BandaCambio({ paso, c, onBuscar, onSiguiente, onVolver, onSalir }: { paso: 1 | 2; c: Cambio; onBuscar: () => void; onSiguiente: () => void; onVolver: () => void; onSalir: () => void }) {
  const pasoStyle = (n: number) => ({ fontWeight: n === paso ? weight.bold : weight.medium, opacity: n === paso ? 1 : 0.7 })
  return (
    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: `${space[2]}px ${space[4]}px`, padding: `${space[2]}px ${space[4]}px`, background: color.warningBg, borderBottom: `1px solid ${color.warningBorder}`, color: color.warningInk }}>
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: space[2], fontSize: font.md }}>
        <span style={pasoStyle(1)}>1 Lo que devuelve</span>
        <span aria-hidden="true">▸</span>
        <span style={pasoStyle(2)}>2 Lo que se lleva</span>
      </span>
      <span style={{ flex: '1 1 260px', fontSize: font.base }}>
        {c.retiro ? <><b>CB-{c.retiro.numero} · Retira en el local</b>{paso === 1 && c.faltaEscanear.length > 0 && ' · Escanear lo que devuelve'}{paso === 2 && (c.faltaLlevar.length > 0 || !c.nuevas.length) && ' · Escanear lo que se lleva'}</> : c.cancela ? <><b>CB-{c.cancela.numero}</b> · Se cancela al registrar el cambio</> : paso === 1 ? 'Tocá o escaneá lo que la clienta devuelve, o buscá la venta original.' : 'Tocá o escaneá lo que se lleva.'}
      </span>
      <div style={{ display: 'flex', gap: space[2], flexWrap: 'wrap' }}>
        {paso === 1 ? (
          <>
            {/* Etiqueta rota (Bruno 24-dic): primero se escanea; a mano es un paso más, como en los demás cambios. */}
            {c.retiro && c.faltaEscanear.length > 0 && c.aMano !== 1 && <Button variant="ghost" onClick={() => c.setAMano(1)}>Elegir a mano</Button>}
            {/* Con productos ya devueltos de una venta de Areben Gestión, la próxima se SUMA al cambio (Bruno 7-dic). */}
            {!c.retiro && !c.cancela && <Button variant="outline" onClick={onBuscar}>{porLineas(c.origen) && c.devueltas.length ? 'Agregar otra venta' : 'Buscar la venta'}</Button>}
            <Button variant="solid" tone="brand" onClick={onSiguiente} disabled={!c.devueltas.length || c.faltaEscanear.length > 0 || c.trabajando}>Siguiente →</Button>
          </>
        ) : (
          <>
            {c.retiro && (c.faltaLlevar.length > 0 || !c.nuevas.length) && c.aMano !== 2 && <Button variant="ghost" onClick={() => c.setAMano(2)}>Elegir a mano</Button>}
            <Button variant="outline" onClick={onVolver}>← Lo que devuelve</Button>
          </>
        )}
        <Button variant="outline" tone="danger" onClick={onSalir}>Salir del cambio</Button>
      </div>
    </div>
  )
}

/** La venta que se está mirando en el modal, con sus productos. */
type Mirando = VentaOriginal & { total: number }

const rotuloDe = (o: Origen) => (o.tipo === 'gn' ? 'Gestión Nube' : 'Areben Gestión')

/**
 * «Venta original del cambio»: se busca por número de venta (de Gestión Nube o del ERP) o por cliente (las del ERP). Al elegir una,
 * cada producto muestra lo que se pagó y cuántas unidades se devuelven. Se toma lo pagado, ⛔ el precio de hoy.
 */
/**
 * La venta de la que devuelve. 🔑 Lo que vuelve se ESCANEA (Bruno 24-dic: «que se obligue a escanear cada parte, y sino tocando un boton,
 * pueda ser seleccionar manual, pero que sea un paso mas»): con la venta abierta el lector escribe acá; las cantidades, con «Elegir a mano».
 */
export function ModalVentaOriginal({ store, c, e, onCerrar, onRetiro }: { store: MarcaErp; c: Cambio; e: Escaner; onCerrar: () => void; onRetiro?: () => void }) {
  const [aMano, setAMano] = useState(false)
  const lector = useRef<HTMLInputElement>(null)
  // Entró lo escaneado: se cierra y lo que sigue se escanea en la pantalla del cambio.
  const habia = useRef(c.devueltas)
  useEffect(() => { if (habia.current !== c.devueltas) onCerrar() }, [c.devueltas, onCerrar])
  const [q, setQ] = useState('')
  const [lista, setLista] = useState<FilaVenta[] | null>(null)
  const [mirando, setMirando] = useState<Mirando | null>(null)
  const [cant, setCant] = useState<Record<string, number>>({})
  const [aviso, setAviso] = useState<string | null>(null)
  const [buscando, setBuscando] = useState(false)
  // Con la venta abierta (y después de cada lectura) el lector escribe acá: sin esto el primer escaneo se perdía.
  const leyendo = !!mirando && !aMano
  useEffect(() => { if (leyendo && !e.buscando && !buscando) lector.current?.focus() }, [leyendo, e.buscando, buscando])

  async function buscar() {
    setBuscando(true)
    setAviso(null)
    setMirando(null)
    try {
      const r = await buscarVentasDelCambio(store, q, { gn: c.erpLineas.length > 0, lineas: c.erpLineas })
      setLista(r.filas)
      setAviso(r.aviso)
    } catch (e) {
      setAviso(e instanceof Error ? e.message : 'No se pudo buscar.')
    } finally {
      setBuscando(false)
    }
  }

  /** La de más de 30 días que se quiere abrir: primero el PIN (Bruno 24-dic). */
  const [vencida, setVencida] = useState<FilaVenta | null>(null)

  /** El PIN es de ESA venta: al dejarla o abrir otra se borra, salvo que el cambio ya en curso lo necesite. */
  const olvidarPin = () => { if (!c.fueraDePlazo && c.tipo !== 'suelto') c.setEncargada({ persona: '', pin: '' }) }
  const cerrar = () => { olvidarPin(); onCerrar() }

  async function abrir(f: FilaVenta) {
    if (!f.fueraDePlazo) olvidarPin()
    setBuscando(true)
    try {
      const v = await f.abrir()
      if (f.retira) { c.abrirRetiro(v, f.retira); c.setError(null); onRetiro?.(); return }
      setMirando(v)
      setCant({})
      setAMano(false)
      setAviso(null)
    } catch (e) {
      setAviso(e instanceof Error ? e.message : 'No se pudo leer la venta.')
    } finally {
      setBuscando(false)
    }
  }

  function escanear() {
    if (!mirando || !e.codigo.trim()) return
    try {
      flushSync(() => c.tomarVenta(mirando))
      e.entrar()
    } catch (x) {
      setAviso(x instanceof Error ? x.message : 'No se pudo agregar.')
    }
  }

  function agregar() {
    if (!mirando) return
    try {
      c.devolverDeVenta(mirando, cant)
      c.setError(null)
      onCerrar()
    } catch (e) {
      setAviso(e instanceof Error ? e.message : 'No se pudo agregar.')
    }
  }

  return (
    <Modal abierto onCerrar={cerrar} titulo={porLineas(c.origen) && c.devueltas.length ? 'Agregar otra venta' : 'Venta original del cambio'} ancho="xl" cerrarConFondo={false}
      pie={mirando ? (
        <>
          <Button variant="outline" onClick={() => { setMirando(null); setAviso(null) }}>← Elegir otra venta</Button>
          {aMano
            ? <Button variant="solid" tone="brand" onClick={agregar} disabled={!Object.values(cant).some((n) => n > 0)}>Agregar a la devolución</Button>
            : <Button variant="ghost" onClick={() => setAMano(true)}>Elegir a mano</Button>}
        </>
      ) : <Button variant="outline" onClick={cerrar}>Cerrar</Button>}>
      {vencida && <ModalEncargada c={c} porque={`La venta #${vencida.numero} pasó los 30 días para el cambio.`} onCerrar={() => { setVencida(null); olvidarPin(); c.setError(null) }} onListo={() => { const f = vencida; setVencida(null); c.setError(null); void abrir(f) }} />}
      <div style={{ display: 'grid', gap: space[3] }}>
        {!mirando && (
          <>
            <form onSubmit={(e) => { e.preventDefault(); void buscar() }} style={{ display: 'flex', gap: space[2], alignItems: 'flex-end' }}>
              <Field label="Venta" style={{ flex: 1 }}>
                <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Número de venta, orden de Tienda Nube, cambio (CB) o cliente" autoFocus />
              </Field>
              <Button type="submit" variant="solid" tone="brand" loading={buscando}>Buscar</Button>
            </form>
            {aviso && <Notice tone="warning">{aviso}</Notice>}
            {lista && lista.length > 0 && (
              <div style={{ display: 'grid', gap: space[2] }}>
                {lista.map((f) => (
                  <button key={f.clave} type="button" onClick={() => { if (f.fueraDePlazo) { c.setError(null); setVencida(f) } else void abrir(f) }} style={{ height: 'auto', display: 'flex', alignItems: 'center', gap: space[3], textAlign: 'left', padding: `${space[2]}px ${space[3]}px`, border: `1px solid ${color.line}`, borderRadius: radius.lg, background: color.surface, cursor: 'pointer', color: color.ink }}>
                    <b style={{ minWidth: 64 }}>#{f.numero}</b>
                    {f.orden && <Badge tone="neutral">{f.orden}</Badge>}
                    <span style={{ flex: 1, minWidth: 0 }}>{f.cliente ?? 'Consumidor final'}</span>
                    {f.retira ? <Badge tone="success">CB-{f.retira.numero} · Retira en el local</Badge> : f.enCamino ? <Badge tone="warning">CB-{f.enCamino.numero} · Todavía no está en el local</Badge> : <Badge tone={f.rotulo === 'Areben Gestión' ? 'brand' : 'neutral'}>{f.rotulo}</Badge>}
                    {f.prueba && <Badge tone="warning">Prueba</Badge>}
                    {f.fueraDePlazo && <Badge tone="danger">Más de 30 días · PIN</Badge>}
                    <span style={{ color: color.mut, fontSize: font.sm }}>{f.fecha ? cuandoCorto(f.fecha) : ''}</span>
                    <b style={tabular}>{plata(f.total)}</b>
                  </button>
                ))}
              </div>
            )}
          </>
        )}
        {mirando && (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: space[2], flexWrap: 'wrap' }}>
              <b style={{ fontSize: font.lg }}>Venta {numeroDeOrigen(mirando.origen)}</b>
              <Badge tone="neutral">{rotuloDe(mirando.origen)}</Badge>
              <span style={{ color: color.mut }}>{(mirando.origen.tipo === 'erp' || mirando.origen.tipo === 'gn') && mirando.origen.cliente ? mirando.origen.cliente : 'Consumidor final'}</span>
              <span style={{ marginLeft: 'auto', ...tabular }}><b>{plata(mirando.total)}</b></span>
            </div>
            {!aMano && (
              <Input ref={lector} data-foco data-parte autoFocus value={e.codigo} onChange={(ev) => e.escribir(ev.target.value)} onKeyDown={(ev) => { if (ev.key === 'Enter') { ev.preventDefault(); escanear() } }}
                aria-label="Lo que devuelve" placeholder="Escanear lo que devuelve" autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} style={{ height: 52, fontSize: 17 }} />
            )}
            {!aMano && (e.error ?? c.error) && <Notice tone="danger">{e.error ?? c.error}</Notice>}
            <span style={{ color: color.mut, fontSize: font.sm }}>Se toma lo que pagó por cada producto. Al registrar el cambio sale su comprobante (no es factura).</span>
            {mirando.vendidas.map((l) => {
              const tope = Math.max(0, l.cantidad - l.cambiado - (l.enCamino?.cantidad ?? 0))
              return (
                <div key={l.clave} style={{ display: 'flex', alignItems: 'center', gap: space[3], padding: `${space[2]}px ${space[3]}px`, border: `1px solid ${color.line}`, borderRadius: radius.lg }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: weight.semibold }}>{l.nombre} · {l.talle}</div>
                    <div style={{ color: color.mut, fontSize: font.sm, ...tabular }}>{plata(l.precio)} c/u · vendió {l.cantidad} · ya cambiadas {l.cambiado}</div>
                  </div>
                  {l.enCamino && <Badge tone="warning">CB-{l.enCamino.numero} · Todavía no está en el local</Badge>}
                  {tope > 0
                    ? aMano && <PasoCantidad valor={cant[l.clave] || 0} onCambio={(n) => setCant((x) => ({ ...x, [l.clave]: Math.min(tope, n) }))} etiqueta="producto devuelto" etiquetaPlural="productos devueltos" />
                    : !l.enCamino && <Badge tone="neutral">Ya cambiada</Badge>}
                </div>
              )
            })}
            {aviso && <Notice tone="danger">{aviso}</Notice>}
          </>
        )}
      </div>
    </Modal>
  )
}

/**
 * «Autoriza la encargada»: un cambio sin venta pide el PIN (4 dígitos). La encargada se elige de la lista de quienes cobran en
 * la caja de la marca y tienen PIN (`vista=encargadas`, sin Admin ni las de la otra marca); si no se puede leer, se escribe su usuario.
 */
export function ModalEncargada({ c, porque = 'Un cambio sin venta lo autoriza la encargada con su PIN.', onCerrar, onListo }: { c: Cambio; porque?: string; onCerrar: () => void; onListo: () => void }) {
  const [personas, setPersonas] = useState<{ usuario: string; nombre: string }[] | null>(null)
  useEffect(() => {
    let vivo = true
    leerEncargadas('zattia').then((r) => vivo && setPersonas(r.encargadas ?? [])).catch(() => vivo && setPersonas([]))
    return () => { vivo = false }
  }, [])
  const e = c.encargada
  return (
    <Modal abierto onCerrar={onCerrar} titulo="Autoriza la encargada" cerrarConFondo={false}
      pie={
        <>
          <Button variant="outline" onClick={onCerrar}>Cancelar</Button>
          <Button variant="solid" tone="brand" disabled={!c.pinCompleto} loading={c.trabajando} onClick={() => { void c.probarPin().then((ok) => { if (ok) onListo() }) }}>Autorizar</Button>
        </>
      }>
      <form onSubmit={(ev) => { ev.preventDefault(); if (c.pinCompleto) void c.probarPin().then((ok) => { if (ok) onListo() }) }} style={{ display: 'grid', gap: space[3] }}>
        <span style={{ color: color.mut }}>{porque}</span>
        <Field label="Encargada">
          {/* 🔴 26-dic: mientras carga ya es el desplegable. Antes era un campo de texto que se cambiaba al llegar la lista y perdía el cursor. */}
          {!personas || personas.length > 0
            ? <Select value={e.persona} onChange={(ev) => c.setEncargada({ ...e, persona: ev.target.value })}><option value="">{personas ? 'Elegir…' : 'Cargando…'}</option>{(personas ?? []).map((p) => <option key={p.usuario} value={p.usuario}>{p.nombre}</option>)}</Select>
            : <Input value={e.persona} onChange={(ev) => c.setEncargada({ ...e, persona: ev.target.value })} placeholder="Su usuario del monitor" autoComplete="off" autoFocus />}
        </Field>
        <Field label="PIN de 4 dígitos">
          <Input type="password" inputMode="numeric" maxLength={4} value={e.pin} onChange={(ev) => c.setEncargada({ ...e, pin: ev.target.value.replace(/\D/g, '').slice(0, 4) })} autoComplete="off" style={{ letterSpacing: '0.4em', width: 120 }} />
        </Field>
        {c.error && <Notice tone="danger">{c.error}</Notice>}
      </form>
    </Modal>
  )
}

/**
 * Bruno (14-nov): lo que queda a favor se puede DESESTIMAR (la clienta deja los $200 y eso ⛔ traba el cambio). ⛔ se guarda
 * saldo ni se pide la clienta, pero SIEMPRE con el PIN de la encargada, y queda registrado en el cambio. Sin venta, la
 * encargada ya autorizó con su PIN al empezar: se usa ese.
 */
export function DesestimarSaldo({ c }: { c: Cambio }) {
  const [personas, setPersonas] = useState<{ usuario: string; nombre: string }[] | null>(null)
  const pidePin = c.desestima && c.tipo !== 'suelto'
  useEffect(() => {
    if (!pidePin || personas) return
    let vivo = true
    leerEncargadas('zattia').then((r) => vivo && setPersonas(r.encargadas ?? [])).catch(() => vivo && setPersonas([]))
    return () => { vivo = false }
  }, [pidePin, personas])
  if (!(c.aFavor > 0)) return null
  const e = c.encargada
  return (
    <div style={{ display: 'grid', gap: space[2] }}>
      <label style={{ display: 'flex', gap: space[1], alignItems: 'center' }}>
        <input type="checkbox" checked={c.desestima} disabled={!!c.espera} onChange={(ev) => c.setDesestima(ev.target.checked)} />
        La clienta deja los {plata(c.aFavor)}: desestimar el saldo (PIN de la encargada)
      </label>
      {pidePin && (
        <div style={{ display: 'flex', gap: space[2], flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <Field label="Encargada">
            {personas && personas.length > 0
              ? <Select value={e.persona} onChange={(ev) => c.setEncargada({ ...e, persona: ev.target.value })}><option value="">Elegir…</option>{personas.map((p) => <option key={p.usuario} value={p.usuario}>{p.nombre}</option>)}</Select>
              : <Input value={e.persona} onChange={(ev) => c.setEncargada({ ...e, persona: ev.target.value })} placeholder="Su usuario del monitor" autoComplete="off" />}
          </Field>
          <Field label="PIN de 4 dígitos">
            <Input type="password" inputMode="numeric" maxLength={4} value={e.pin} onChange={(ev) => c.setEncargada({ ...e, pin: ev.target.value.replace(/\D/g, '').slice(0, 4) })} autoComplete="off" style={{ letterSpacing: '0.4em', width: 120 }} />
          </Field>
        </div>
      )}
      {c.desestimaSaldo && c.faltaPin && <Notice tone="action">Para desestimar el saldo, la encargada elige su usuario y pone su PIN.</Notice>}
    </div>
  )
}

/**
 * 🎁 Bruno (21-dic): «Bonificar la diferencia» ⇒ la clienta se lleva lo nuevo sin pagar la diferencia. SIEMPRE con el PIN de la
 * encargada y el motivo (obligatorio, queda en la ficha del cambio). Sin venta, la encargada ya autorizó al empezar: se usa ese PIN.
 */
export function BonificarDiferencia({ c }: { c: Cambio }) {
  const [personas, setPersonas] = useState<{ usuario: string; nombre: string }[] | null>(null)
  const pidePin = c.bonificaDif && c.tipo !== 'suelto'
  useEffect(() => {
    if (!pidePin || personas) return
    let vivo = true
    leerEncargadas('zattia').then((r) => vivo && setPersonas(r.encargadas ?? [])).catch(() => vivo && setPersonas([]))
    return () => { vivo = false }
  }, [pidePin, personas])
  if (!(c.diferencia > 0)) return null
  const e = c.encargada
  return (
    <div style={{ display: 'grid', gap: space[2] }}>
      <label style={{ display: 'flex', gap: space[1], alignItems: 'center' }}>
        <input type="checkbox" checked={c.bonifica} disabled={!!c.espera} onChange={(ev) => c.setBonifica(ev.target.checked)} />
        Bonificar la diferencia ({plata(c.diferencia)})
      </label>
      {c.bonificaDif && (
        <div style={{ display: 'flex', gap: space[2], flexWrap: 'wrap', alignItems: 'flex-end' }}>
          {pidePin && (
            <>
              <Field label="Encargada">
                {personas && personas.length > 0
                  ? <Select value={e.persona} onChange={(ev) => c.setEncargada({ ...e, persona: ev.target.value })}><option value="">Elegir…</option>{personas.map((p) => <option key={p.usuario} value={p.usuario}>{p.nombre}</option>)}</Select>
                  : <Input value={e.persona} onChange={(ev) => c.setEncargada({ ...e, persona: ev.target.value })} placeholder="Su usuario del monitor" autoComplete="off" />}
              </Field>
              <Field label="PIN de 4 dígitos">
                <Input type="password" inputMode="numeric" maxLength={4} value={e.pin} onChange={(ev) => c.setEncargada({ ...e, pin: ev.target.value.replace(/\D/g, '').slice(0, 4) })} autoComplete="off" style={{ letterSpacing: '0.4em', width: 120 }} />
              </Field>
            </>
          )}
          <Field label="Motivo" required style={{ flex: 1, minWidth: 220 }}>
            <Input value={c.motivoBonifica} maxLength={200} onChange={(ev) => c.setMotivoBonifica(ev.target.value)} autoComplete="off" />
          </Field>
        </div>
      )}
      {c.bonificaDif && (c.faltaPin || c.faltaMotivo) && <Notice tone="action">Para bonificar la diferencia, la encargada pone su PIN y se escribe el motivo.</Notice>}
    </div>
  )
}

/** El pedido del cambio (la tarjeta fija de la derecha): lo que devuelve, lo que se lleva y el total siempre abajo. */
const SIN_LEER: Stock = { local: 0, deposito: 0, fuente: 'erp', atras: [] } as unknown as Stock
const nada = () => {}

export function PedidoCambio({ paso, c, onCobro, puedeCobrar, fotoDe, precioDe, avisoWeb, mirandoWeb }: {
  paso: 1 | 2; c: Cambio; onCobro: () => void; puedeCobrar: boolean
  /** Las mismas ayudas del renglón de la venta (Bruno 24-dic: «todo igual que una venta comun, con la foto del producto, el stock»). */
  fotoDe: (productId: number, sku: string | null) => string | null
  precioDe: (v: Variante) => number | null
  avisoWeb: (v: Variante, stock: Stock, cantidad: number) => { tipo: 'reponer' | 'sin_stock'; texto: string } | null
  mirandoWeb: boolean
}) {
  const fila = (izq: React.ReactNode, der: React.ReactNode, fuerte = false) => (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: space[2], fontSize: fuerte ? font.lg : font.md, fontWeight: fuerte ? weight.bold : undefined }}>
      <span>{izq}</span><span style={tabular}>{der}</span>
    </div>
  )
  const sinVenta = c.tipo === 'suelto'
  const seguro = c.diferencia
  const cambiarDevuelta = (clave: string, n: number) => { try { c.cambiarCantidadDevuelta(clave, n); c.setError(null) } catch (e) { c.setError(e instanceof Error ? e.message : 'No se puede devolver ese producto.') } }
  /** La bikini de la que es parte lo que vuelve (venta del ERP). */
  const bikiniDe = (clave: string) => { const b = c.vendidas.find((l) => l.clave === clave)?.bikini; return b ? b.nombre ?? 'Bikini' : null }
  return (
    <Card style={{ padding: 0, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' }}>
      <div style={{ padding: `${space[3]}px ${space[4]}px`, borderBottom: `1px solid ${color.line}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: space[2] }}>
        <h2 style={{ margin: 0, fontSize: font.lg, fontWeight: weight.bold, color: color.ink }}>Cambio</h2>
        {c.origen && c.origen.tipo !== 'suelto' && <Badge tone="neutral">{rotuloDe(c.origen)} {numeroDeOrigen(c.origen)}</Badge>}
        {sinVenta && <Badge tone="warning">Sin venta</Badge>}
      </div>
      <div className="pos-renglones" style={{ padding: `0 ${space[4]}px ${space[3]}px` }}>
        <div style={{ margin: `${space[3]}px 0 ${space[1]}px`, fontWeight: weight.heavy, fontSize: font.sm, letterSpacing: '.05em', color: color.danger }}>DEVUELVE</div>
        {/* El que se retira en el local: lo pedido espera el lector (Bruno 22-dic: «habria que escanearlo para confirmar»). */}
        {c.faltaEscanear.map((d) => (
          <div key={`f${d.clave}`} style={{ display: 'grid', justifyItems: 'start', gap: space[1], padding: `${space[2]}px 0`, borderBottom: `1px solid ${color.line}` }}>
            <span style={{ fontWeight: weight.semibold, color: color.mut }}>{d.nombre} · {d.talle}{d.cantidad > 1 ? ` × ${d.cantidad}` : ''}</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: space[2] }}>
              <Badge tone="warning">Sin escanear</Badge>
              {c.aMano === 1 && paso === 1 && <Button size="sm" variant="outline" onClick={() => { try { c.elegirDevuelta(d); c.setError(null) } catch (e) { c.setError(e instanceof Error ? e.message : 'No se pudo agregar.') } }}>Elegir</Button>}
            </div>
          </div>
        ))}
        {c.faltaEscanear.length > 0 && !c.devueltas.length ? null : !c.devueltas.length
          ? <div style={{ color: color.mut, fontSize: font.base, padding: `${space[2]}px 0` }}>Todavía no hay nada devuelto.</div>
          : [...c.devueltas].sort((a, b) => (a.ventaNumero ?? 0) - (b.ventaNumero ?? 0)).map((d, i, xs) => (
            <div key={d.clave}>
              {/* Varias ventas en un cambio: cada producto bajo SU venta (maqueta 7-dic). */}
              {c.tipo === 'varias' && d.ventaNumero != null && d.ventaNumero !== xs[i - 1]?.ventaNumero && <div style={{ color: color.mut, fontSize: font.sm, fontWeight: weight.semibold }}>Venta #{d.ventaNumero}</div>}
              <FilaRenglon
                modo="devuelve"
                r={{ variante: { product_id: d.productId, size_id: d.sizeId, product_name: d.nombre, size_name: d.talle, sku: d.sku } as Variante, stock: SIN_LEER, cantidad: d.cantidad, precio: d.precio === '' ? null : Number(d.precio), fueraDeTn: false, foto: fotoDe(d.productId, d.sku) }}
                importe={Math.round(Number(d.precio || 0) * d.cantidad * 100) / 100}
                cargandoPrecios={false} mirandoWeb={false} avisoWeb={null}
                cantidadFija={paso !== 1 || !sinVenta} precioFijo={!(sinVenta && paso === 1)}
                onCantidad={(n) => cambiarDevuelta(d.clave, n)}
                onPrecio={(p) => c.ponerPrecioDevuelta(d.clave, p ?? '')}
                onRebaja={nada}
                onSacar={paso === 1 && !c.retiro ? () => cambiarDevuelta(d.clave, 0) : undefined}
                extra={<>
                  {bikiniDe(d.vendida) && <Badge tone="brand">{bikiniDe(d.vendida)}</Badge>}
                  <TalleQueVuelve c={c} d={d} fijo={paso !== 1 || !!c.retiro} />
                  {c.retiro && <Badge tone={c.elegidaAMano(d.clave) ? 'neutral' : 'success'}>{c.elegidaAMano(d.clave) ? 'Elegido a mano' : '✓ Escaneado'}</Badge>}
                </>}
              />
            </div>
          ))}
        {paso === 2 && (
          <>
            <div style={{ margin: `${space[3]}px 0 ${space[1]}px`, fontWeight: weight.heavy, fontSize: font.sm, letterSpacing: '.05em', color: color.successInk }}>SE LLEVA</div>
            {!c.nuevas.length
              ? <div style={{ color: color.mut, fontSize: font.base, padding: `${space[2]}px 0` }}>Tocá o escaneá lo que se lleva.</div>
              : c.nuevas.map((n, i) => (
                <FilaRenglon
                  key={`${n.variante.product_id}/${n.variante.size_id}/${n.conjunto?.variant_id ?? (n.parte ? 'p' : '')}`}
                  modo="lleva"
                  r={{ variante: n.variante, stock: n.stock ?? SIN_LEER, cantidad: n.cantidad, precio: n.precio === '' ? null : Number(n.precio), precioLista: n.conjunto || n.parte ? null : precioDe(n.variante), fueraDeTn: false, foto: fotoDe(n.variante.product_id, n.variante.sku ?? null), conjunto: n.conjunto ?? null } as Renglon}
                  importe={c.filas[i]?.importe ?? null}
                  promos={c.filas[i]?.promos ?? null}
                  cargandoPrecios={false}
                  mirandoWeb={mirandoWeb}
                  avisoWeb={n.stock ? avisoWeb(n.variante, n.stock, n.cantidad) : null}
                  cantidadFija={!!c.reservada(n.variante)}
                  precioFijo={!!n.parte}
                  onCantidad={(x) => c.cambiarCantidadNueva(i, x)}
                  onPrecio={(p) => c.cambiarNueva(i, { precio: p ?? '' })}
                  onRebaja={nada}
                  onSacar={() => (c.reservada(n.variante) ? c.eliminarReservada(n.variante) : c.cambiarCantidadNueva(i, 0))}
                  extra={<>
                    {n.parte && <Badge tone="brand">Otro talle</Badge>}
                    {c.reservada(n.variante) && (c.llevaEscaneada(n.variante)
                      ? <Badge tone={c.elegidaAMano(n.variante) ? 'neutral' : 'success'}>{c.elegidaAMano(n.variante) ? 'Elegido a mano' : '✓ Escaneado'}</Badge>
                      : <><Badge tone="warning">Sin escanear</Badge>{c.aMano === 2 && <Button size="sm" variant="outline" onClick={() => { try { c.sumarNueva(n.variante, n.stock, false); c.setError(null) } catch (e) { c.setError(e instanceof Error ? e.message : 'No se pudo agregar.') } }}>Elegir</Button>}</>)}
                  </>}
                />
              ))}
          </>
        )}
      </div>
      <div style={{ flexShrink: 0, display: 'grid', gap: space[2], padding: `${space[3]}px ${space[4]}px ${space[4]}px`, borderTop: `1px solid ${color.line}`, background: color.bg }}>
        {c.error && <Notice tone="danger" onClose={() => c.setError(null)}>{c.error}</Notice>}
        {paso === 1
          ? (
            // 🔑 El total sólo se calcula en el paso 2, con lo que se lleva (Bruno, 27-oct): acá nada de «queda a favor».
            fila('Devuelve', plata(c.vuelve), true)
          )
          : (
            <>
              {fila('Devuelve', <span style={{ color: color.danger }}>− {plata(c.vuelve)}</span>)}
              {fila('Se lleva', plata(c.seLleva))}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', paddingTop: space[2], borderTop: `1px dashed ${color.line2}` }}>
                <span style={{ fontWeight: weight.heavy, fontSize: font.md, letterSpacing: '.05em', color: color.ink }}>{seguro > 0 ? 'DIFERENCIA A COBRAR' : seguro < 0 ? 'QUEDA A FAVOR (SALDO)' : 'SIN DIFERENCIA'}</span>
                <span style={{ fontSize: 36, fontWeight: weight.heavy, letterSpacing: '-.02em', lineHeight: 1, color: color.brand, ...tabular }}>{plata(Math.abs(seguro))}</span>
              </div>
              <Button size="lg" tone="success" variant="solid" fullWidth disabled={!puedeCobrar} onClick={onCobro} style={{ height: 52 }}>
                Continuar al cobro <span className="pos-alt">Alt+C</span>
              </Button>
            </>
          )}
        {c.sinPrecio && <Notice tone="warning">Falta el precio de un producto que se lleva.</Notice>}
        {paso === 2 && c.problemaBikini && <Notice tone="action">{c.problemaBikini}</Notice>}
      </div>
    </Card>
  )
}

/**
 * El cobro del cambio: la clienta (DNI y nombre si queda saldo o se usa el que tiene), el saldo, la forma de pago de la diferencia
 * y confirmar. Si la diferencia es por transferencia, se espera el pago como en la Caja.
 */
/** Los nombres de las promos del día que tomó lo que se lleva (una vez cada una). */
const promosDe = (filas: Array<{ promos?: string[] }>) => [...new Set(filas.flatMap((f) => f.promos ?? []))]

export function ModalCobroCambio({ c, nombreCuenta, onCerrar }: { c: Cambio; nombreCuenta: (id: number) => string; onCerrar: () => void }) {
  const { diferencia, aFavor, saldoUsado, resto, cobrado, reglas } = c
  const espera = c.espera
  const caja = { display: 'grid', gap: space[3], alignContent: 'start', border: `1px solid ${color.line}`, borderRadius: radius.lg, padding: space[4], background: color.surface } as const
  const cobra = diferencia > 0 && !c.bonificaDif
  /** El cobro como lo dibuja la venta: el mismo resumen (subtotal, descuento de la forma de pago, redondeo y total). */
  const resumen = cobra ? {
    subtotal: diferencia, aVenta: 0, total: cobrado.pagos.length ? cobrado.total : resto,
    pagos: cobrado.pagos.map((p) => { const x = p as { cuenta: number | string; monto: number; porcentaje?: number; descuento?: number; redondeo?: number }; return { cuenta: x.cuenta === 'saldo' ? CUENTA_SALDO : Number(x.cuenta), porcentaje: x.porcentaje ?? 0, descuento: x.descuento ?? 0, redondeo: x.redondeo ?? 0, monto: x.monto } }),
  } : null
  const aCobrar = cobra ? Math.round((cobrado.total - saldoUsado) * 100) / 100 : 0
  const producto = (clave: string, nombre: string, detalle: string, importe: number, vuelve = false) => (
    <div key={clave} style={{ display: 'flex', justifyContent: 'space-between', gap: space[2] }}>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontWeight: weight.semibold, color: color.ink, textTransform: 'uppercase' }}>{nombre}</div>
        <div style={{ color: color.mut }}>{detalle}</div>
      </div>
      <b style={{ color: vuelve ? color.danger : color.ink, ...tabular }}>{vuelve ? '−' : ''}{plata(importe)}</b>
    </div>
  )
  const rotulo = (texto: string, tinta: string) => <div style={{ fontWeight: weight.heavy, fontSize: font.xs, letterSpacing: '.05em', color: tinta }}>{texto}</div>
  return (
    <Modal abierto onCerrar={onCerrar} titulo="Cobro del cambio" ancho="xl" cerrarConFondo={false}
      pie={
        <>
          <Button variant="outline" onClick={onCerrar} disabled={c.trabajando}>Volver</Button>
          {!espera && (
            <Button size="lg" variant="solid" tone="success" disabled={!c.listo || c.trabajando || (resto > 0 && !c.cuenta)} loading={c.trabajando} onClick={() => void c.confirmar()} iconLeft={<Icono nombre="check" />}>
              {cobrado.espera > 0 ? `Validar transferencia ${plata(cobrado.espera)}` : aCobrar > 0 ? `Confirmar cambio ${plata(aCobrar)}` : 'Confirmar cambio'}
            </Button>
          )}
        </>
      }>
      {espera ? <EsperaCambio c={c} /> : <div className="cobro-grid">
        {/* Izquierda: el resumen, como el de la venta (Bruno 24-dic). */}
        <div style={caja}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <b style={{ fontSize: font.lg, color: color.ink }}>Resumen del cambio</b>
            {c.origen && c.origen.tipo !== 'suelto' ? <span style={{ color: color.mut, fontSize: font.sm }}>{numeroDeOrigen(c.origen)}</span> : <Badge tone="warning">Sin venta</Badge>}
          </div>
          <div style={{ display: 'grid', gap: space[2], fontSize: font.sm }}>
            {rotulo('DEVUELVE', color.danger)}
            {c.devueltas.map((d) => producto(`d${d.clave}`, d.nombre, `${d.talle} · ×${d.cantidad}`, Number(d.precio || 0) * d.cantidad, true))}
            {rotulo('SE LLEVA', color.successInk)}
            {c.nuevas.map((n, i) => producto(`n${i}`, n.variante.product_name, `${n.variante.size_name} · ×${n.cantidad}`, c.filas[i]?.importe ?? Number(n.precio) * n.cantidad))}
            {promosDe(c.filas).length > 0 && <div style={{ display: 'flex', gap: space[1], flexWrap: 'wrap' }}>{promosDe(c.filas).map((n) => <Badge key={n} tone="success">{n}</Badge>)}</div>}
          </div>
          <div style={{ borderTop: `1px solid ${color.line}`, paddingTop: space[2] }}>
            {resumen ? <ResumenCobro c={resumen} nombreCuenta={nombreCuenta} /> : (
              <div style={{ display: 'grid', gap: space[1.5] }}>
                {c.bonificaDif && <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: font.md, color: color.successInk }}><span>Bonificar la diferencia</span><span style={tabular}>−{plata(diferencia)}</span></div>}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                  <span style={{ fontWeight: weight.heavy, fontSize: font.md, letterSpacing: '.05em', color: color.ink }}>{aFavor > 0 ? 'QUEDA A FAVOR (SALDO)' : 'Total'}</span>
                  <strong style={{ fontSize: 32, fontWeight: weight.heavy, letterSpacing: '-.02em', lineHeight: 1, color: color.ink, ...tabular }}>{plata(aFavor)}</strong>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Derecha: las formas de pago, las mismas tarjetas de la venta. */}
        <div style={caja}>
        {diferencia > 0 && resto > 0 && (
          <div style={{ display: 'grid', gap: space[3] }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: space[2], flexWrap: 'wrap' }}>
              <div>
                <b style={{ fontSize: font.lg, color: color.ink }}>{saldoUsado > 0 ? 'Forma de pago del resto' : 'Formas de pago'}</b>
                <div style={{ color: color.mut, fontSize: font.sm }}>{c.varios ? 'Repartir lo que paga entre formas de pago' : 'Elegir con qué paga el total'}</div>
              </div>
              <Button variant={c.varios ? 'soft' : 'outline'} tone={c.varios ? 'brand' : 'neutral'} size="sm" aria-pressed={c.varios}
                onClick={() => { c.setVarios(!c.varios); c.setPagos(c.varios ? [{ medio: null, base: '' }] : [{ medio: c.pagos[0]?.medio ?? null, base: '' }, { medio: null, base: '' }]) }}>
                Varios pagos
              </Button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: space[2] }}>
              {(() => {
              const pctVisa = c.pctPorMedio.credito ?? 0
              const tarjeta = (m: MedioCambio) => {
                const total = c.totalPorMedio[m]
                const pct = c.pctPorMedio[m]
                return (
                  <TarjetaMedio key={m} medio={m} activa={!c.varios && c.medio === m} apagada={c.varios} monto={total != null ? plata(total) : '—'} title={c.varios ? 'Con «Varios pagos», la forma de pago se elige en cada pago' : undefined} onElegir={() => c.setMedio(m)}>
                    {esCredito(m) && <CuotasDeForma forma={m} pct={pct ?? 0} pctPromo={pctVisa} />}
                    {!!pct && <span style={{ fontSize: font.xs, color: color.successInk, fontWeight: weight.semibold }}>{pct}% de descuento</span>}
                  </TarjetaMedio>
                )
              }
              return (
                <>
                  {MEDIOS_CAMBIO.filter((m) => !esCredito(m) && reglas?.medios?.[medioDeForma(m)]).map(tarjeta)}
                  {reglas?.medios?.credito && <FilaCredito pctPromo={pctVisa}>{FORMAS_CREDITO.map(tarjeta)}</FilaCredito>}
                </>
              )
              })()}
            </div>
            {c.varios && (
              <VariosPagos pagos={c.pagos} setPagos={(p) => c.setPagos(p.map((x) => ({ medio: x.medio, base: x.base })))} montos={c.cobrado.pagos.filter((p) => p.cuenta !== 'saldo').map((p) => p.monto)}
                subtotal={resto} aBase={(m, monto) => c.aBase(m, monto)} medios={MEDIOS_CAMBIO.filter((m) => reglas?.medios?.[medioDeForma(m)])} />
            )}
            {c.preguntaCuotas && <SiNo pregunta="¿En 6 cuotas?" valor={c.seisCuotas} onCambio={c.setSeisCuotas} />}
          </div>
        )}
        {diferencia === 0 && <b style={{ fontSize: font.lg, color: color.ink }}>Sin diferencia</b>}
        <BonificarDiferencia c={c} />
        <DesestimarSaldo c={c} />
        {((aFavor > 0 && !c.desestimaSaldo) || (diferencia > 0 && !c.bonificaDif)) && (
          <div style={{ display: 'flex', gap: space[2], flexWrap: 'wrap', alignItems: 'flex-end' }}>
            {/* El saldo se busca por DNI: se tipea, así que se muestra a quién pertenece antes de usarlo. */}
            <Field label={aFavor > 0 ? 'DNI o CUIT de la clienta' : '¿Tiene saldo a favor? DNI o CUIT'}>
              <Input value={c.clienta.doc} onChange={(e) => c.setClienta({ ...c.clienta, doc: e.target.value })} inputMode="numeric" />
            </Field>
            {diferencia > 0 && <Button variant="outline" disabled={c.trabajando || c.docLimpio.length < 7 || !!espera} onClick={() => void c.buscarSaldo()}>Ver saldo</Button>}
            {diferencia > 0 && c.saldo && c.saldo.doc === c.docLimpio && (
              c.saldo.monto > 0
                ? <label style={{ display: 'flex', gap: space[1], alignItems: 'center' }}><input type="checkbox" checked={c.usaSaldo} disabled={!!espera} onChange={(e) => c.setUsaSaldo(e.target.checked)} /> Usar {plata(Math.min(c.saldo.monto, diferencia))} de su saldo ({plata(c.saldo.monto)}){c.clienta.nombre && <> · {c.clienta.nombre}</>}</label>
                : <span>Sin saldo a favor.</span>
            )}
          </div>
        )}
        {c.pideClienta && (
          <div style={{ display: 'flex', gap: space[2], flexWrap: 'wrap' }}>
            <Field label="Nombre"><Input value={c.clienta.nombre} onChange={(e) => c.setClienta({ ...c.clienta, nombre: e.target.value })} /></Field>
            <Field label="WhatsApp (opcional)"><Input value={c.clienta.whatsapp} onChange={(e) => c.setClienta({ ...c.clienta, whatsapp: e.target.value })} inputMode="tel" /></Field>
          </div>
        )}
        {c.faltaClienta && <Notice tone="action">El saldo a favor va a nombre de la clienta: cargá su DNI y su nombre.</Notice>}
        {c.errorCobro && <Notice tone="warning">{c.errorCobro}</Notice>}
        {c.error && <Notice tone="danger" onClose={() => c.setError(null)}>{c.error}</Notice>}
        </div>
      </div>}
    </Modal>
  )
}

/**
 * El cambio que espera la transferencia: LA MISMA ventana que la venta (Bruno 10/13-dic, Tablero 2529: «El cambio, igual que la
 * venta», el cambio 131). El cambio ⛔ se guarda mientras espera: `useCambio` reenvía el cambio entero cada 5 s y cada salida viaja
 * en ese pedido (`salida`); el servidor la valida y registra el cambio. Sin «Cancelar venta»: ⛔ hay nada guardado (el «Volver» del
 * pie vuelve al cambio).
 */
function EsperaCambio({ c }: { c: Cambio }) {
  const espera = c.espera
  if (!espera) return null
  return (
    <VentanaTransferencia
      titulo={`Cambio · ${hora(espera.desde)}`}
      desde={espera.desde}
      monto={espera.monto}
      cruce={espera.cruce as Cruce}
      recientes={{ lista: espera.recientes as PagoReciente[], cuenta: espera.cuentaMp }}
      error={c.error}
      titulares={titularesDe((c.reglas ?? null) as Parameters<typeof titularesDe>[0])}
      acciones={{
        elegir: (pago) => c.mandar({ pago }),
        comprobante: (a) => c.mandar({ salida: { tipo: 'comprobante', encargada: a.encargada, nota: a.nota, operacion: a.operacion, pago: a.pago } }),
        cuenta: (a) => c.mandar({ salida: { tipo: 'cuenta', encargada: a.encargada, nota: a.nota, titular: a.titular, banco: a.banco } }),
        varios: (pagos) => c.mandar({ salida: { tipo: 'varios', pagos } }),
        sinCuenta: (operacion) => c.mandar({ salida: { tipo: 'sin_cuenta', operacion } }),
        verTodos: c.verTodos,
      }}
      arriba={[{ texto: 'Cambiar forma de pago', onClick: () => c.setEspera(null) }]}
    />
  )
}
