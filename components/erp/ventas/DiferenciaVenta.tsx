'use client'
/**
 * COBRAR O DEVOLVER LA DIFERENCIA de «Cambiar producto», adentro de la ficha de la venta (Bruno 14/16-dic-2026, Tablero 2556; maqueta v11
 * aprobada https://claude.ai/artifact/GnSR6WsB4oi6w1i2bJzmUS). Piezas de `FichaVenta`:
 *   · `BotonesDiferencia`  Registrar cobro · Devolver la plata · Dejar saldo a favor · Registrar devolución
 *   · `PagosDiferencia`    los renglones debajo del Total y el «Pago posible»
 *   · `TarjetaCambio`      qué cambió y lo que se decidió, cada renglón con su lápiz (candado si ya no se puede)
 *   · `VentanaDiferencia`  las ventanas
 * Las piezas que exporta además (el cuadro, los pagos, la encargada) las usa el cambio con envío (`CambioEnvioPlata.tsx`).
 * La cuenta es del motor (`motor/venta/diferencia.core.mjs`, la misma que escribe); lo demás, `lib/erp/diferencia.core.js`.
 */
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import {
  cobrarDiferencia, dejarSaldoDeDiferencia, descartarPagoDeDiferencia, devolverDiferencia, editarDiferencia, editarMotivoDelCambio, leerEncargadas, leerPagosDeDiferencia, registrarDevolucionDeDiferencia,
  type DiferenciaDeVenta, type ExtraDeVenta, type FichaDeVenta, type MarcaErp, type PagoParaElegir,
} from '@/lib/erp/cliente'
import { cuentaDiferencia } from '@/motor/venta/diferencia.core.mjs'
import { MOTIVOS } from '@/lib/erp/cambio-tn.core.js'
import { descuentosDeDiferencias, diferenciaDeLista } from '@/lib/erp/diferencia.core.js'
import { NOMBRE_DEPOSITO } from '@/lib/erp/stock.core.js'
import { plata } from '@/lib/erp/ventas-lista.core.js'
import { iniciales } from '@/components/caja/EsperaTransferencia'
import { cuandoCorto } from '@/components/ui/PiezasLista'
import { Cu, I } from './CambiarProductoTN'

export type QueVentana = 'cobrar' | 'bonificacion' | 'motivo' | 'forma' | 'plata' | 'saldo' | 'devuelta' | { conectar: PagoParaElegir }
type Correccion = NonNullable<ExtraDeVenta['correcciones']>['correcciones'][number]
export const ICONO_FORMA: Record<string, string> = { Transferencia: 'banco', Efectivo: 'billete', 'Pago Nube': 'plata', 'Mercado Pago': 'tarjeta' }
const ICONO_MOTIVO: Record<string, string> = { 'Sin stock': 'cajavacia', 'El cliente pidió otro': 'pide', Otro: 'puntos' }
export const nuevaRef = () => `dif-${crypto.randomUUID()}`
const datoPago = (p: PagoParaElegir, antes = 'Antes del cambio') => [p.origen, cuandoCorto(p.cuando), `N° de operación ${p.id}`, p.antes ? antes : null].filter(Boolean).join(' · ')

/** Espera su pago: falta cobrarla por transferencia, o se cobró con «Comprobante verificado» y el pago todavía no apareció. */
export const esperaPago = (d: DiferenciaDeVenta | null | undefined) =>
  !!d && (d.estado === 'a_cobrar' ? d.forma !== 'Efectivo' : d.cobros.some((c) => c.que === 'cobro' && c.forma === 'Transferencia' && !c.mp_pago_id))

/** Los «Pago posible» de la ficha abierta. */
export function usePagosPosibles(marca: MarcaErp, ventaId: string, d: DiferenciaDeVenta | null | undefined, puede: boolean, version: number) {
  const [x, setX] = useState<{ de: string; posibles: PagoParaElegir[] } | null>(null)
  const clave = puede && esperaPago(d) ? `${marca}|${ventaId}|${d!.pendiente}|${version}` : null
  useEffect(() => {
    if (!clave) return
    let vivo = true
    leerPagosDeDiferencia(marca, ventaId).then((r) => { if (vivo) setX({ de: clave, posibles: r.posibles }) }).catch(() => { /* «Registrar cobro» lo dice */ })
    return () => { vivo = false }
  }, [clave, marca, ventaId])
  return clave && x?.de === clave ? x.posibles : []
}

export function BotonesDiferencia({ d, cobra, registra, abrir }: { d: DiferenciaDeVenta; cobra: boolean; registra: boolean; abrir: (q: QueVentana) => void }) {
  if (d.estado === 'a_cobrar' && cobra) return <button type="button" className="b p" onClick={() => abrir('cobrar')}><I k="plata" c="ic16" />Registrar cobro</button>
  if (d.estado === 'a_devolver' && cobra) return <>
    <button type="button" className="b p" onClick={() => abrir('plata')}><I k="baja" c="ic16" />Devolver la plata · {plata(d.favor!.plata)}</button>
    <button type="button" className="b" onClick={() => abrir('saldo')}><I k="regalo" c="ic16" />Dejar saldo a favor · {plata(d.favor!.lista)}</button>
  </>
  if (d.estado === 'pendiente_devolucion' && registra) return <button type="button" className="b p" onClick={() => abrir('devuelta')}><I k="baja" c="ic16" />Registrar devolución</button>
  return null
}

export const Renglon = ({ k, t, n, tono, fuerte }: { k: string; t: React.ReactNode; n: string; tono: string; fuerte?: boolean }) => (
  <div className="r pago" style={{ color: tono, fontWeight: fuerte ? 700 : undefined }}><span><I k={k} c="ic14" />{t}</span><span className="num">{n}</span></div>
)

export const PagosPosibles = ({ posibles, trabajando, noEs, conectar }: { posibles: PagoParaElegir[]; trabajando: boolean; noEs: (p: PagoParaElegir) => void; conectar: (p: PagoParaElegir) => void }) => <>{posibles.map((p) => (
  <div key={p.id} className="posible" role="group" aria-label={`Pago posible ${plata(p.monto)}`}>
    <div className="x"><b>Pago posible · {plata(p.monto)}</b><span>{datoPago(p)}</span></div>
    <button type="button" className="b" disabled={trabajando} onClick={() => noEs(p)}>No es este</button>
    <button type="button" className="b suave" disabled={trabajando} onClick={() => conectar(p)}>Conectar</button>
  </div>
))}</>

/** Debajo del Total: cómo se pagó la compra, qué pasó con la diferencia y el pago que podría ser el suyo. */
export function PagosDiferencia({ d, ficha, posibles, cobra, abrir, noEs, trabajando }: {
  d: DiferenciaDeVenta; ficha: FichaDeVenta; posibles: PagoParaElegir[]; cobra: boolean; abrir: (q: QueVentana) => void; noEs: (p: PagoParaElegir) => void; trabajando: boolean
}) {
  const ok = 'var(--mo-success-ink)', info = 'var(--mo-info)'
  const suyos = new Set(d.cobros.map((c) => c.venta_pago_id).filter(Boolean))
  return (
    <>
      {ficha.pagos.filter((p) => !p.id || !suyos.has(p.id)).map((p, i) => <Renglon key={p.id ?? i} k="check" tono={ok} t={p.cuenta ?? p.medio ?? 'Pago'} n={plata(p.monto)} />)}
      {d.cobros.map((c) => c.que === 'cobro'
        ? <Renglon key={c.id} k="check" tono={ok} t={`${c.forma ?? 'Cobro'}${c.comprobante && !c.mp_pago_id ? ' · Comprobante verificado' : ''}`} n={plata(c.monto)} />
        : c.que === 'saldo' ? <Renglon key={c.id} k="regalo" tono="var(--mo-mut)" t="Saldo a favor · lista" n={plata(c.monto_lista ?? c.monto)} />
          : <Renglon key={c.id} k="baja" tono="var(--mo-mut)" t={['Diferencia devuelta', ficha.pagos.find((p) => p.id === c.venta_pago_id)?.cuenta].filter(Boolean).join(' · ')} n={`− ${plata(c.monto)}`} />)}
      {d.estado === 'a_cobrar' && <Renglon k="reloj" tono="var(--mo-warning-ink)" fuerte t={['Pendiente', d.forma].filter(Boolean).join(' · ')} n={plata(d.pendiente)} />}
      {d.favor && <Renglon k="baja" tono={info} fuerte t={d.estado === 'pendiente_devolucion' ? 'Pendiente de devolución' : 'A devolver'} n={plata(d.favor.plata)} />}
      {cobra && <PagosPosibles posibles={posibles} trabajando={trabajando} noEs={noEs} conectar={(p) => abrir({ conectar: p })} />}
    </>
  )
}

/** «Cambio» (Bruno 15-dic: «que los pasos que existan, se puedan editar»). */
export function TarjetaCambio({ d, ficha, correcciones, trabaProducto, trabaPlata, puedeCambiar, cobra, onProducto, abrir }: {
  d: DiferenciaDeVenta; ficha: FichaDeVenta; correcciones: Correccion[]; trabaProducto: string | null; trabaPlata: string | null
  puedeCambiar: boolean; cobra: boolean; onProducto: () => void; abrir: (q: QueVentana) => void
}) {
  const k = correcciones.find((x) => x.id === d.cambio.id) ?? [...correcciones].reverse().find((x) => x.detalle?.cambio_tn)
  const ult = descuentosDeDiferencias(correcciones, d.eventos).ultimo
  const nombre = (r: NonNullable<Correccion['renglones']>[number]) => {
    const l = ficha.lineas.find((x) => String(x.producto) === String(r.product_id) && String(x.talle) === String(r.size_id))
    return [[l?.nombre, l?.talleNombre].filter(Boolean).join(' · ') || r.sku || 'Producto', Math.abs(r.cantidad) > 1 ? `× ${Math.abs(r.cantidad)}` : null].filter(Boolean).join(' ')
  }
  const salio = (k?.renglones ?? []).filter((r) => r.cantidad < 0), entro = (k?.renglones ?? []).filter((r) => r.cantidad > 0)
  const favor = d.favor != null || (d.bruto <= 0 && k != null && diferenciaDeLista(k) < 0)
  const lista = d.favor ? -d.favor.lista : d.bruto > 0 ? d.bruto : k ? diferenciaDeLista(k) : 0
  const plataF = d.editable ? trabaPlata : 'Ya está cobrada.'
  const fila = (que: string, val: React.ReactNode, editar?: (() => void) | null, traba?: string | null) => (
    <div className="cmb-r"><span className="k">{que}</span><span className="v">{val}</span>
      {editar && <button type="button" className="ib" aria-label={`Editar ${que.toLowerCase()}`} title={traba || `Editar ${que.toLowerCase()}`} disabled={!!traba} onClick={editar}><I k={traba ? 'candado' : 'lapiz'} c="ic16" /></button>}
    </div>
  )
  return (
    <div className="cmb">
      <div className="h3">Cambio <span className="w">{[cuandoCorto(d.cambio.en), k?.usuario].filter(Boolean).join(' · ')}</span></div>
      <div className="cmb-t">
        {fila('Producto', <>
          {salio.map((r) => <span key={r.linea_id} className="pill t-ro" style={{ textDecoration: 'line-through' }}>{nombre(r)}</span>)}
          <I k="flecha" c="ic14" />
          {entro.length ? entro.map((r) => <span key={r.linea_id} className="pill t-ok">{nombre(r)}</span>) : '—'}
        </>, puedeCambiar ? onProducto : null, trabaProducto)}
        {fila('Motivo', d.motivo, puedeCambiar ? () => abrir('motivo') : null)}
        {fila('Diferencia', <span className="num">{lista < 0 ? '− ' : lista > 0 ? '+ ' : ''}{plata(Math.abs(lista))}</span>)}
        {!favor && fila('Bonificación', ult.bonificacion > 0 ? <span className="num" style={{ color: 'var(--mo-success-ink)' }}>− {plata(ult.bonificacion)}</span> : '—', cobra ? () => abrir('bonificacion') : null, plataF)}
        {!favor && ult.forma && (d.estado !== 'sin_diferencia') && fila('Forma de pago', <>{ult.forma}{ult.porcentaje > 0 && <span className="pc">−{ult.porcentaje}%</span>}</>, cobra && d.formas.length > 1 ? () => abrir('forma') : null, plataF)}
      </div>
    </div>
  )
}

/** El cuadro de diálogo de la maqueta. */
export function Dialogo({ titulo, icono, ok, iconoOk, traba, trabajando, error, onCerrar, onOk, children, sinCancelar = false, cancelar = 'Cancelar', pie }: {
  titulo: string; icono: string; ok: string; iconoOk?: string; sinCancelar?: boolean; cancelar?: string; pie?: React.ReactNode; traba: boolean; trabajando: boolean; error: string | null; onCerrar: () => void; onOk: () => void; children: React.ReactNode
}) {
  const id = useId()
  const caja = useRef<HTMLDivElement>(null)
  useEffect(() => { caja.current?.focus() }, [])
  useEffect(() => {
    const k = (ev: KeyboardEvent) => { if (ev.key === 'Escape' && !trabajando) { ev.stopPropagation(); onCerrar() } }
    window.addEventListener('keydown', k, true)
    return () => window.removeEventListener('keydown', k, true)
  }, [onCerrar, trabajando])
  return (
    <div className="ctn">
      <div className="velo" style={{ zIndex: 80 }}><div className="fondo" style={{ background: 'rgba(16,24,40,.45)' }} onClick={() => { if (!trabajando) onCerrar() }} />
        <div ref={caja} tabIndex={-1} className="dlg" style={{ width: 'min(560px,100%)', outline: 'none' }} role="dialog" aria-modal="true" aria-labelledby={id}>
          <div className="hd"><Cu k={icono} tono="br" /><p id={id}>{titulo}</p></div>
          <div className="bd">{children}{error && <div className="recalc wa" role="alert">{error}</div>}</div>
          <div className="ft">
            {pie && <span className="mut" style={{ marginRight: 'auto', alignSelf: 'center' }}>{pie}</span>}
            {!sinCancelar && <button type="button" className="b" disabled={trabajando} onClick={onCerrar}>{cancelar}</button>}
            <button type="button" className="b p" disabled={traba || trabajando} onClick={onOk}>{iconoOk && <I k={iconoOk} c="ic16" />}{trabajando ? 'Guardando…' : ok}</button>
          </div>
        </div>
      </div>
    </div>
  )
}

type Cuenta = ReturnType<typeof cuentaDiferencia>
const CuentaCobro = ({ c, total }: { c: Cuenta; total?: string }) => (
  <div className="cuentas">
    <div className="r"><span>Diferencia del cambio</span><span className="num">{plata(c.bruto)}</span></div>
    {c.bonificacion > 0 && <div className="r" style={{ color: 'var(--mo-success-ink)' }}><span>Bonificación</span><span className="num">− {plata(c.bonificacion)}</span></div>}
    {c.descuento > 0 && <div className="r" style={{ color: 'var(--mo-success-ink)' }}><span>{c.forma} −{c.porcentaje}%</span><span className="num">− {plata(c.descuento)}</span></div>}
    <div className="r t"><span>{total ?? 'A cobrar'}</span><span className="num">{plata(c.aCobrar)}</span></div>
  </div>
)
const CuentaFavor = ({ d, saldo }: { d: DiferenciaDeVenta; saldo?: boolean }) => {
  const f = d.favor!, desc = f.lista - f.plata
  return (
    <div className="cuentas">
      <div className="r"><span>Diferencia del cambio</span><span className="num">{plata(f.lista)}</span></div>
      {!saldo && desc > 0.5 && <div className="r" style={{ color: 'var(--mo-mut)' }}><span>Transferencia −{f.medio_pct}%</span><span className="num">− {plata(desc)}</span></div>}
      <div className="r t"><span>{saldo ? 'Saldo a favor' : 'A devolver'}</span><span className="num">{plata(saldo ? f.lista : f.plata)}</span></div>
    </div>
  )
}

/** Las iniciales de las encargadas y su PIN (`Autoriza` de la Caja, en la forma de la maqueta). */
export function Encargada({ marca, persona, setPersona, pin, setPin, children }: { marca: MarcaErp; persona: string; setPersona: (p: string) => void; pin: string; setPin: (p: string) => void; children?: React.ReactNode }) {
  const [lista, setLista] = useState<{ usuario: string; nombre: string }[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let vivo = true
    leerEncargadas(marca).then((r) => { if (vivo) setLista(r.encargadas ?? []) }).catch((e) => { if (vivo) setError(e instanceof Error ? e.message : 'No se pudo leer quién autoriza.') })
    return () => { vivo = false }
  }, [marca])
  const ini = iniciales(lista ?? [])
  return (
    <>
      <div className="comp">
        <div><span className="lbl">Encargada</span>
          <div className="encs">{lista ? lista.map((x) => <button key={x.usuario} type="button" className={`enc ${persona === x.usuario ? 'on' : ''}`} title={x.nombre} aria-label={x.nombre} aria-pressed={persona === x.usuario} onClick={() => setPersona(x.usuario)}>{ini.get(x.usuario)}</button>) : error ? null : 'Leyendo…'}</div></div>
        <label style={{ width: 96 }}><span className="lbl">PIN</span><span className="campo chico"><input type="password" inputMode="numeric" maxLength={4} autoComplete="off" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} /></span></label>
        {children}
      </div>
      {error && <div className="recalc wa">{error}</div>}
      {lista && !lista.length && <div className="recalc wa">Nadie tiene PIN de encargada.</div>}
    </>
  )
}

export type PropsVentana = { marca: MarcaErp; ventaId: string; ventaRef: string; cliente: string; d: DiferenciaDeVenta; correccion?: Correccion; deposito: string; autoriza: boolean; onCerrar: () => void; onHecho: (aviso: string) => void }

export function VentanaDiferencia({ que, ...p }: PropsVentana & { que: QueVentana }) {
  if (que === 'cobrar') return <Cobrar {...p} />
  if (que === 'bonificacion') return <Bonificar {...p} />
  if (que === 'motivo') return <EditarMotivo {...p} />
  if (que === 'forma') return <EditarForma {...p} />
  if (que === 'plata' || que === 'saldo') return <AFavor {...p} saldo={que === 'saldo'} />
  if (que === 'devuelta') return <Devuelta {...p} />
  return <Conectar {...p} pago={que.conectar} />
}

/** Guardar una vez: la `ref` es la de la ventana abierta (el reintento devuelve lo mismo). */
export function useGuardar() {
  const [ref, setRef] = useState(nuevaRef)
  const [trabajando, setTrabajando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const guardar = async (fn: (ref: string) => Promise<void>) => {
    setTrabajando(true)
    setError(null)
    try { await fn(ref) } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar.')
      setTrabajando(false)
    }
  }
  return { guardar, trabajando, error, otraRef: useCallback(() => setRef(nuevaRef()), []) }
}

type Leidos = { pagos: PagoParaElegir[]; sinCuenta?: boolean }
/** Los pagos recibidos para un monto, releídos mientras la ventana está abierta, y el que queda marcado. `leer` ⛔ cambia entre dibujos. */
export function usePagosRecibidos(leer: (monto: number) => Promise<Leidos>, monto: number, busca: boolean) {
  const [elegido, elegir] = useState<string | null>(null)
  const [leidos, setLeidos] = useState<(Leidos & { monto: number }) | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (!busca) return
    let vivo = true
    const una = () => leer(monto)
      .then((r) => { if (vivo) { setLeidos({ ...r, monto }); setError(null) } })
      .catch((e) => { if (vivo) setError(e instanceof Error ? e.message : 'No se pudieron leer los pagos.') })
    void una()
    // El pago puede entrar con la ventana abierta.
    const t = setInterval(() => void una(), 20_000)
    return () => { vivo = false; clearInterval(t) }
  }, [busca, leer, monto])
  const pagos = leidos?.monto === monto ? leidos.pagos : null
  const libres = (pagos ?? []).filter((x) => x.mismo && !x.tomado)
  // Viene marcado el del mismo monto que entró DESPUÉS del cambio, si es uno solo.
  const despues = libres.filter((x) => !x.antes && !x.descartado)
  return { pagos, libres, error, elegir, sinCuenta: !!leidos?.sinCuenta, pago: libres.find((x) => x.id === elegido)?.id ?? (despues.length === 1 ? despues[0].id : null) }
}
/** `antes`: cómo se dice que el pago entró antes («Antes del cambio» o, corrigiendo una venta, «Antes de la venta»). */
export function PagosRecibidos({ p, monto, antes }: { p: ReturnType<typeof usePagosRecibidos>; monto: number; antes?: string }) {
  if (!p.pagos) return p.error ? <div className="recalc wa">{p.error}</div> : <div className="recalc ne">Leyendo…</div>
  return <>
    {p.pagos.length > 0 && <div className="pgs" role="radiogroup" aria-label="Pagos recibidos">{p.pagos.map((x) => {
      const no = x.tomado || !x.mismo
      return (
        <label key={x.id} className={`pg-r ${no ? 'usado' : ''} ${p.pago === x.id ? 'on' : ''}`}>
          <input type="radio" name="pago-diferencia" value={x.id} disabled={no} checked={p.pago === x.id} onChange={() => p.elegir(x.id)} />
          <span className="x"><b className="num">{plata(x.monto)}</b> <span>{datoPago(x, antes)}</span></span>
          {x.tomado ? <span className="pill t-ne">{x.tomadoPor ? `Venta ${x.tomadoPor}` : 'Otra venta'}</span> : x.mismo ? <span className="pill t-ok">Mismo monto</span> : null}
        </label>
      )
    })}</div>}
    {!p.libres.length && <div className="recalc ne"><I k="reloj" c="ic16" />{p.sinCuenta ? 'Esta tienda no tiene la cuenta de Mercado Pago conectada.' : `Sin pago de ${plata(monto)}.`}</div>}
  </>
}
/** «Pago recibido» o «Comprobante verificado». */
export const TilesComprobante = ({ comp, autoriza, poner }: { comp: boolean; autoriza: boolean; poner: (comp: boolean) => void }) => (
  <div className="tiles dos">
    <button type="button" className={`tile bajo ${comp ? '' : 'on'}`} aria-pressed={!comp} onClick={() => poner(false)}><Cu k="lupa" tono="ne" tam="s" />Pago recibido</button>
    <button type="button" className={`tile bajo ${comp ? 'on' : ''}`} aria-pressed={comp} disabled={!autoriza} title={autoriza ? undefined : 'Lo hace el Local, con el PIN de la encargada.'} onClick={() => poner(true)}><Cu k="check" tono="ne" tam="s" />Comprobante verificado</button>
  </div>
)
export const NotaComprobante = ({ nota, setNota }: { nota: string; setNota: (x: string) => void }) => (
  <label style={{ flex: '1 1 160px' }}><span className="lbl">Nota</span><span className="campo chico"><input placeholder="Opcional" autoComplete="off" maxLength={300} value={nota} onChange={(e) => setNota(e.target.value)} /></span></label>
)

function Cobrar({ marca, ventaId, ventaRef, d, autoriza, onCerrar, onHecho }: PropsVentana) {
  const suya = d.forma ?? 'Transferencia'
  const [forma, setForma] = useState(suya)
  const [modo, setModo] = useState<'pago' | 'comp'>('pago')
  const [persona, setPersona] = useState('')
  const [pin, setPin] = useState('')
  const [nota, setNota] = useState('')
  const g = useGuardar()
  const c = cuentaDiferencia({ bruto: d.bruto, bonificacion: d.bonificacion, forma })
  const monto = c.aCobrar
  const transf = forma === 'Transferencia'
  const comp = transf && modo === 'comp'
  const busca = transf && !comp
  const leer = useCallback((n: number) => leerPagosDeDiferencia(marca, ventaId, n), [marca, ventaId])
  const pagos = usePagosRecibidos(leer, monto, busca)
  const { pago } = pagos
  const traba = transf && (comp ? !persona || pin.length !== 4 : !pago)
  const hecho = () => onHecho(`Venta ${ventaRef}: cobro de ${plata(monto)} registrado.`)
  return (
    <Dialogo titulo={`Registrar cobro · venta ${ventaRef}`} icono="plata" iconoOk={busca ? 'banco' : 'plata'} ok={`${busca ? 'Validar transferencia' : 'Registrar cobro'} · ${plata(monto)}`}
      traba={traba} trabajando={g.trabajando} error={g.error} onCerrar={onCerrar}
      onOk={() => void g.guardar(async (ref) => {
        await cobrarDiferencia(marca, ventaId, { ref, forma, monto, ...(busca ? { pago: pago! } : comp ? { encargada: { persona, pin }, nota: nota.trim() || undefined } : {}) })
        hecho()
      })}>
      {d.formas.length > 1 && <div><span className="lbl">Forma de pago</span>
        <div className="tiles dos">{[...d.formas].sort().map((f) => (
          <button key={f} type="button" className={`tile ${forma === f ? 'on' : ''}`} aria-pressed={forma === f} onClick={() => { setForma(f); pagos.elegir(null) }}><Cu k={ICONO_FORMA[f]} tono="ok" tam="s" />{f}<span className="pc">−{cuentaDiferencia({ bruto: 1, forma: f }).porcentaje}%</span></button>))}</div></div>}
      {forma !== suya && <div className="recalc"><I k="reloj" c="ic16" /><span style={{ flex: 1 }}>Eligió {suya} ({plata(d.pendiente)}): se recalcula con {forma}.</span>
        <button type="button" className="b" style={{ height: 30, fontSize: 12 }} disabled={g.trabajando} onClick={() => void g.guardar(async (ref) => { await editarDiferencia(marca, ventaId, { ref, forma }); onHecho('Forma de pago guardada.') })}>Guardar forma de pago</button></div>}
      <CuentaCobro c={c} />
      {transf && <TilesComprobante comp={comp} autoriza={autoriza} poner={(x) => setModo(x ? 'comp' : 'pago')} />}
      {comp && <Encargada marca={marca} persona={persona} setPersona={setPersona} pin={pin} setPin={setPin}><NotaComprobante nota={nota} setNota={setNota} /></Encargada>}
      {busca && <PagosRecibidos p={pagos} monto={monto} />}
    </Dialogo>
  )
}

function Conectar({ marca, ventaId, ventaRef, cliente, d, pago, onCerrar, onHecho }: PropsVentana & { pago: PagoParaElegir }) {
  const g = useGuardar()
  const cobrada = d.estado !== 'a_cobrar'
  return (
    <Dialogo titulo={`¿Conectar el pago de ${plata(pago.monto)} a la venta ${ventaRef}?`} icono="plata" ok="Conectar" iconoOk="check" traba={false} trabajando={g.trabajando} error={g.error} onCerrar={onCerrar}
      onOk={() => void g.guardar(async (ref) => {
        await cobrarDiferencia(marca, ventaId, { ref, forma: 'Transferencia', monto: d.pendiente, pago: pago.id })
        onHecho(cobrada ? 'Pago conectado.' : `Venta ${ventaRef}: cobro de ${plata(d.pendiente)} registrado.`)
      })}>
      <div className="cuentas">
        <div className="r"><span>Pago</span><b>{pago.origen} · {cuandoCorto(pago.cuando)}</b></div>
        <div className="r"><span>N° de operación</span><b className="num">{pago.id}</b></div>
        <div className="r"><span>Producto cambiado</span><b>{cuandoCorto(d.cambio.en)}</b></div>
        <div className="r"><span>Cliente de la venta</span><b>{cliente}</b></div>
        {!cobrada && <div className="r t"><span>A cobrar · {d.forma ?? 'Transferencia'}</span><span className="num">{plata(d.pendiente)}</span></div>}
      </div>
    </Dialogo>
  )
}

function Bonificar({ marca, ventaId, d, autoriza, onCerrar, onHecho }: PropsVentana) {
  const [b, setB] = useState(d.bonificacion)
  const [persona, setPersona] = useState('')
  const [pin, setPin] = useState('')
  const g = useGuardar()
  const c = cuentaDiferencia({ bruto: d.bruto, bonificacion: b, forma: d.forma ?? 'Transferencia' })
  const mitad = Math.round(d.bruto / 2)
  return (
    <Dialogo titulo="Editar bonificación" icono="regalo" ok="Guardar" traba={b === d.bonificacion || !persona || pin.length !== 4} trabajando={g.trabajando} error={g.error} onCerrar={onCerrar}
      onOk={() => void g.guardar(async (ref) => { await editarDiferencia(marca, ventaId, { ref, bonificacion: b, encargada: { persona, pin } }); onHecho('Bonificación guardada.') })}>
      <div className="bonm" style={{ marginTop: 0 }}>
        <span className="campo chico">$<input inputMode="numeric" aria-label="Bonificación" placeholder="0" value={b ? Math.round(b) : ''} onChange={(e) => setB(Math.min(d.bruto, Number(e.target.value.replace(/\D/g, '')) || 0))} /></span>
        <button type="button" className={`bch ${b === d.bruto ? 'on' : ''}`} aria-pressed={b === d.bruto} onClick={() => setB(d.bruto)}>Toda</button>
        <button type="button" className={`bch ${b === mitad ? 'on' : ''}`} aria-pressed={b === mitad} onClick={() => setB(mitad)}>50%</button>
      </div>
      <CuentaCobro c={c} total={c.aCobrar > 0 ? undefined : 'Sin diferencia'} />
      {autoriza ? <Encargada marca={marca} persona={persona} setPersona={setPersona} pin={pin} setPin={setPin} /> : <div className="recalc wa">Lo hace el Local, con el PIN de la encargada.</div>}
    </Dialogo>
  )
}

const Tiles = ({ ops, valor, icono, poner, pct }: { ops: string[]; valor: string; icono: Record<string, string>; poner: (x: string) => void; pct?: (x: string) => number }) => (
  <div className={`tiles ${ops.length === 2 ? 'dos' : ops.length === 1 ? 'una' : ''}`}>{ops.map((t) => (
    <button key={t} type="button" className={`tile ${valor === t ? 'on' : ''}`} aria-pressed={valor === t} onClick={() => poner(t)}><Cu k={icono[t] ?? 'tarjeta'} tono="ne" tam="s" />{t}{pct && <span className="pc">−{pct(t)}%</span>}</button>))}</div>
)

function EditarMotivo({ marca, ventaId, d, correccion, deposito, onCerrar, onHecho }: PropsVentana) {
  const [motivo, setMotivo] = useState(d.motivo)
  const g = useGuardar()
  const unidades = (correccion?.renglones ?? []).filter((r) => r.cantidad < 0)
  const ajusta = motivo !== d.motivo && (motivo === 'Sin stock' || d.motivo === 'Sin stock')
  return (
    <Dialogo titulo="Editar motivo" icono="cambio" ok="Guardar" traba={motivo === d.motivo} trabajando={g.trabajando} error={g.error} onCerrar={onCerrar}
      onOk={() => void g.guardar(async (ref) => {
        const r = await editarMotivoDelCambio(marca, ventaId, { ref, motivo })
        onHecho(['Motivo guardado.', r.ajuste ? `Ajuste de stock ${r.ajuste.numero}${r.ajuste.deshecho ? ' eliminado' : ''}.` : null].filter(Boolean).join(' '))
      })}>
      <Tiles ops={[...MOTIVOS]} valor={motivo} icono={ICONO_MOTIVO} poner={setMotivo} />
      {ajusta && unidades.map((r) => (
        <div key={r.linea_id} className="recalc wa"><I k="ajuste" c="ic16" />{['Ajuste de stock', NOMBRE_DEPOSITO[deposito as keyof typeof NOMBRE_DEPOSITO] ?? deposito, r.sku, `${motivo === 'Sin stock' ? '−' : '+'} ${Math.abs(r.cantidad)}`].filter(Boolean).join(' · ')}</div>
      ))}
    </Dialogo>
  )
}

function EditarForma({ marca, ventaId, d, onCerrar, onHecho }: PropsVentana) {
  const suya = d.forma ?? 'Transferencia'
  const [forma, setForma] = useState(suya)
  const g = useGuardar()
  const de = (f: string) => cuentaDiferencia({ bruto: d.bruto, bonificacion: d.bonificacion, forma: f })
  return (
    <Dialogo titulo="Editar forma de pago" icono="tarjeta" ok="Guardar" traba={forma === suya} trabajando={g.trabajando} error={g.error} onCerrar={onCerrar}
      onOk={() => void g.guardar(async (ref) => { await editarDiferencia(marca, ventaId, { ref, forma }); onHecho('Forma de pago guardada.') })}>
      <Tiles ops={[...d.formas].sort()} valor={forma} icono={ICONO_FORMA} poner={setForma} pct={(f) => de(f).porcentaje} />
      <div className="cuentas"><div className="r t" style={{ border: 0, padding: 0, margin: 0 }}><span>A cobrar</span><span className="num">{plata(de(forma).aCobrar)}</span></div></div>
    </Dialogo>
  )
}

function AFavor({ marca, ventaId, ventaRef, cliente, d, saldo, onCerrar, onHecho }: PropsVentana & { saldo: boolean }) {
  const g = useGuardar()
  const n = plata(saldo ? d.favor!.lista : d.favor!.plata)
  return (
    <Dialogo titulo={saldo ? `¿Dejar ${n} de saldo a favor de ${cliente}?` : `¿Devolver ${n}?`} icono={saldo ? 'regalo' : 'baja'} ok={saldo ? 'Dejar saldo a favor' : 'Devolver la plata'} traba={false} trabajando={g.trabajando} error={g.error} onCerrar={onCerrar}
      onOk={() => void g.guardar(async (ref) => {
        const r = await (saldo ? dejarSaldoDeDiferencia : devolverDiferencia)(marca, ventaId, { ref })
        onHecho(saldo ? `Venta ${ventaRef}: saldo a favor de ${n}.` : `Venta ${ventaRef}: pendiente de devolución, ${n}. ${r.tarea ? `${r.tarea.error} Avisale a Administración.` : 'Administración tiene la tarea.'}`)
      })}>
      <CuentaFavor d={d} saldo={saldo} />
    </Dialogo>
  )
}

function Devuelta({ marca, ventaId, ventaRef, d, onCerrar, onHecho }: PropsVentana) {
  const [cuenta, setCuenta] = useState(d.devolverPor[0]?.id ?? '')
  const g = useGuardar()
  const n = plata(d.favor!.plata)
  return (
    <Dialogo titulo={`Registrar devolución · venta ${ventaRef}`} icono="baja" iconoOk="baja" ok={`Registrar devolución · ${n}`} traba={!cuenta} trabajando={g.trabajando} error={g.error} onCerrar={onCerrar}
      onOk={() => void g.guardar(async (ref) => {
        const r = await registrarDevolucionDeDiferencia(marca, ventaId, { ref, cuenta, monto: d.favor!.plata })
        onHecho(`Venta ${ventaRef}: devolución de ${n} registrada.${r.tarea ? ` ${r.tarea.error}` : ''}`)
      })}>
      <CuentaFavor d={d} />
      <div><span className="lbl">Forma de pago</span>
        <div className={`tiles ${d.devolverPor.length > 1 ? 'dos' : 'una'}`}>{d.devolverPor.map((c) => (
          <button key={c.id} type="button" className={`tile bajo ${cuenta === c.id ? 'on' : ''}`} aria-pressed={cuenta === c.id} onClick={() => setCuenta(c.id)}><Cu k={ICONO_FORMA[c.nombre] ?? 'tarjeta'} tono="in" tam="s" />{c.nombre}</button>))}</div></div>
    </Dialogo>
  )
}

/** «No es este»: se anota y no se vuelve a ofrecer. */
export const noEsEste = (marca: MarcaErp, ventaId: string, p: PagoParaElegir) => descartarPagoDeDiferencia(marca, ventaId, { ref: nuevaRef(), pago: p.id })
