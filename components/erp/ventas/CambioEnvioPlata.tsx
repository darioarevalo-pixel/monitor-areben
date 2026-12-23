'use client'
/**
 * LA PLATA Y «ENVIAR A PREPARAR» DEL CAMBIO CON ENVÍO en la ficha (Bruno 14/18-dic-2026, Tablero 2557, partes 3 a 5; maqueta v13). Piezas de `FichaVenta`:
 *   · `BotonesEnvio`   el paso que sigue, con lo que falta cobrar; la diferencia a favor y la devolución
 *   · `CuentaEnvio`    el cuadro adentro de la tarjeta: qué se cobra, cómo se pagó y el «Pago posible»
 *   · `VentanaPlataEnvio`  las ventanas, con las mismas piezas que la diferencia de un pedido (`DiferenciaVenta.tsx`)
 * La etiqueta, lo que vuelve y los productos de más: `CambioEnvioVuelta.tsx`.
 * La cuenta es del motor (`motor/venta/cambio-envio.core.mjs`, la misma que escribe); los pasos, `lib/erp/cambio-envio.core.js`.
 */
import { useCallback, useEffect, useState } from 'react'
import { accionCambioEnvio, giftDeCambioEnvio, leerPagosDeCambioEnvio, type CambioEnvio, type FormaCambio, type MarcaErp, type PagoParaElegir, type PlataCambioEnvio } from '@/lib/erp/cliente'
import { botonCambioEnvio, esperaPagoCambio, montoEscrito, puedeNoVolver } from '@/lib/erp/cambio-envio.core.js'
import { conMercadoPago, diferenciaConForma, FORMAS_CAMBIO, frenoRetorno, GIFT, leerPrecarga, plataDelCambio, SALDO } from '@/motor/venta/cambio-envio.core.mjs'
import { plata } from '@/lib/erp/ventas-lista.core.js'
import { cuandoCorto } from '@/components/ui/PiezasLista'
import { Cu, I } from './CambiarProductoTN'
import { Dialogo, Encargada, ICONO_FORMA, NotaComprobante, PagosPosibles, PagosRecibidos, Renglon, TilesComprobante, nuevaRef, usePagosRecibidos } from './DiferenciaVenta'
import { conCantidad, de, ubicacionDe, useAccion, type PropsPlata, type QuePlata } from './cambioEnvioAccion'
import { RecibirEscaneando } from '../posventa/RecibirEscaneando'
import { Agregar, Etiqueta, NoVolvio, Sacar } from './CambioEnvioVuelta'

export type { QuePlata } from './cambioEnvioAccion'
/** El paso que sigue (`botonCambioEnvio`). Sin `abre`, lo hace Logística. */
export type BotonEnvio = { abre?: 'envio' | 'forma' | 'cobro' | 'cobromp' | 'etiqueta' | 'enviar' | 'recibir'; t?: string; pide?: 'cambiar' | 'cobrar' | 'desarmar'; pill?: string; traba?: string | null; ubicacion?: boolean }
const ICONO_PASO = { envio: 'camion', forma: 'tarjeta', cobro: 'plata', cobromp: 'plata', etiqueta: 'etiqueta', enviar: 'caja', recibir: 'retorno' }
type Puede = (verbo: 'cambiar' | 'cobrar' | 'registrar-devolucion' | 'desarmar') => boolean
const FORMAS = FORMAS_CAMBIO as FormaCambio[]
const MUT = 'var(--mo-mut)', OK = 'var(--mo-success-ink)'

/** Los «Pago posible» del cambio en curso. */
export function usePagosPosiblesEnvio(marca: MarcaErp, c: CambioEnvio | null, puede: boolean, version: number) {
  const [x, setX] = useState<{ de: string; posibles: PagoParaElegir[] } | null>(null)
  const espera = c && puede ? (esperaPagoCambio(c) as { monto: number } | null) : null
  const id = c?.id, ventaId = c?.venta_id
  const clave = espera ? `${marca}|${id}|${espera.monto}|${c!.eventos?.length ?? 0}|${version}` : null
  useEffect(() => {
    if (!clave || !id || !ventaId) return
    let vivo = true
    leerPagosDeCambioEnvio(marca, { id, venta_id: ventaId }).then((r) => { if (vivo) setX({ de: clave, posibles: r.posibles }) }).catch(() => { /* «Registrar cobro» lo dice */ })
    return () => { vivo = false }
  }, [clave, marca, id, ventaId])
  return clave && x?.de === clave ? x.posibles : []
}

export function BotonesEnvio({ c, puede, abrir }: { c: CambioEnvio; puede: Puede; abrir: (q: QuePlata) => void }) {
  const p = de(c), b = c.estado === 'en_curso' ? (botonCambioEnvio(c) as BotonEnvio | null) : null
  return <>
    {b?.abre && puede(b.pide!) && <button type="button" className="b p" disabled={!!b.traba} title={b.traba ?? undefined} onClick={() => abrir(b.abre!)}><I k={b.traba ? 'candado' : ICONO_PASO[b.abre]} c="ic16" />{b.t}</button>}
    {b?.ubicacion ? <span className={`pill ${b.pill ? 't-wa' : 't-ne'}`}><I k="caja" />{[b.pill, ubicacionDe(c)].filter(Boolean).join(' · ')}</span> : b?.pill && <span className="pill t-wa"><I k="sube" />{b.pill}</span>}
    {puedeNoVolver(c) && puede('registrar-devolucion') && <button type="button" className="b" onClick={() => abrir('novolvio')}><I k="x" c="ic16" />No volvió</button>}
    {p.favor?.estado === 'a_decidir' && puede('cobrar') && <>
      <button type="button" className="b" onClick={() => abrir('favor')}><I k="regalo" c="ic16" />Saldo a favor · {plata(p.favor.lista)}</button>
    </>}
    {p.pendiente_devolucion > 0 && (puede('registrar-devolucion')
      ? <button type="button" className="b" onClick={() => abrir('devuelta')}><I k="baja" c="ic16" />Registrar devolución</button>
      : <span className="pill t-in"><I k="persona" />Administración</span>)}
  </>
}

const Fila = ({ t, n, color }: { t: string; n: string; color?: string }) => <div className="r" style={{ color }}><span>{t}</span><span className="num">{n}</span></div>

/** El cuadro del cambio: lo que sale y entra, el total, y cada pago. */
export function CuentaEnvio({ c, posibles, cobra, trabajando, noEs, conectar }: { c: CambioEnvio; posibles: PagoParaElegir[]; cobra: boolean; trabajando: boolean; noEs: (p: PagoParaElegir) => void; conectar: (p: PagoParaElegir) => void }) {
  const p = de(c), info = 'var(--mo-info)', wa = 'var(--mo-warning-ink)'
  // El saldo a favor y la gift card cubren la diferencia: van en la cuenta, ⛔ como plata que entró. Al cancelar vuelven solos.
  const cubre = p.cobros.filter((k) => k.forma === SALDO || k.forma === GIFT)
  const pagos = p.cobros.filter((k) => !cubre.includes(k)).map((k) => k.que === 'cobro'
    ? <Renglon key={k.id} k="check" tono={OK} t={`${k.forma ?? 'Cobro'}${k.comprobante && !k.mp_pago_id ? ' · Comprobante verificado' : ''}`} n={plata(k.monto)} />
    : k.que === 'saldo' ? <Renglon key={k.id} k="regalo" tono={MUT} t="Saldo a favor · lista" n={plata(k.monto_lista ?? k.monto)} />
      : <Renglon key={k.id} k="baja" tono={MUT} t={c.estado === 'cancelado' ? 'Plata devuelta' : 'Diferencia devuelta'} n={`− ${plata(k.monto)}`} />)
  if (c.estado === 'cancelado') return <div className="cuentas">{pagos}{p.a_devolver > 0 && <Renglon k="baja" tono={info} fuerte t="Pendiente de devolución" n={plata(p.a_devolver)} />}</div>
  const total = (c.envio ?? 0) + (p.diferencia?.monto ?? 0)
  return (
    <div className="cuentas">
      {c.diferencia !== 0 && <Fila t="Diferencia" n={`${c.diferencia > 0 ? '+' : '−'} ${plata(Math.abs(c.diferencia))}`} />}
      {p.favor && p.favor.lista - p.favor.plata > 0.5 && <Fila t={`Compra · Transferencia ${p.favor.medio_pct}%`} n={`− ${plata(p.favor.lista - p.favor.plata)}`} color={MUT} />}
      {cubre.map((k) => <Fila key={k.id} t={k.forma!} n={`− ${plata(k.monto)}`} color={OK} />)}
      {!!p.diferencia?.descuento && <Fila t={`Transferencia ${p.diferencia.porcentaje}% · diferencia`} n={`− ${plata(p.diferencia.descuento)}`} color={OK} />}
      <Fila t="Envío del cambio · Transferencia" n={c.envio == null ? '—' : `+ ${plata(c.envio)}`} color={c.envio == null ? MUT : undefined} />
      {total > 0 && <div className="r t"><span>Total del cambio</span><span className="num">{plata(total)}</span></div>}
      {pagos}
      {p.transferencia.monto > 0 && <Renglon k="reloj" tono={wa} fuerte t="Pendiente · Transferencia" n={plata(p.transferencia.monto)} />}
      {p.mercado_pago > 0 && <Renglon k="reloj" tono={wa} fuerte t="Pendiente · Mercado Pago" n={plata(p.mercado_pago)} />}
      {p.favor && (p.favor.estado === 'a_decidir' || p.favor.estado === 'pendiente_devolucion') && <Renglon k="baja" tono={info} fuerte t={p.favor.estado === 'a_decidir' ? 'A devolver' : 'Pendiente de devolución'} n={plata(p.favor.plata)} />}
      {p.favor?.estado === 'desestimada' && <Renglon k="x" tono={MUT} t="Diferencia desestimada" n={plata(p.favor.lista)} />}
      {cobra && <PagosPosibles posibles={posibles} trabajando={trabajando} noEs={noEs} conectar={conectar} />}
    </div>
  )
}

export function VentanaPlataEnvio({ que, ...p }: PropsPlata & { que: QuePlata }) {
  if (que === 'envio') return <Envio {...p} />
  if (que === 'forma') return <Forma {...p} />
  if (que === 'cobro' || que === 'cobromp') return <Cobrar {...p} mp={que === 'cobromp'} />
  if (que === 'favor') return <Favor {...p} />
  if (que === 'plata' || que === 'saldo') return <AFavor {...p} saldo={que === 'saldo'} />
  if (que === 'devuelta') return <Devuelta {...p} />
  if (que === 'etiqueta') return <Etiqueta {...p} />
  if (que === 'enviar') return <Enviar {...p} />
  if (que === 'recibir') return <RecibirEscaneando marca={p.marca} origen="cambio" id={p.c.id} onCerrar={p.onCerrar} onHecho={(aviso, r) => p.onHecho(aviso, r.cambio!)} />
  if (que === 'novolvio') return <NoVolvio {...p} />
  if (que === 'desestimar') return <Desestimar {...p} />
  if (que === 'agregar') return <Agregar {...p} />
  if ('sacar' in que) return <Sacar {...p} n={que.sacar} />
  return <Conectar {...p} pago={que.conectar} />
}

/** El número de precarga que da el correo al cotizar (Bruno 18-dic): opcional, ⛔ es el código de seguimiento. Uno por viaje. */
export const precargaVale = (t: string) => !t.trim() || !!leerPrecarga(t)
export function Precargas({ camino, ida, vuelta, setIda, setVuelta }: { camino: string | null; ida: string; vuelta: string; setIda: (t: string) => void; setVuelta: (t: string) => void }) {
  const campo = (t: string, v: string, poner: (t: string) => void) => (
    <div style={{ minWidth: 0 }}><span className="lbl">{t}</span><div className="campo monto"><input aria-label={t} placeholder="Opcional" autoComplete="off" maxLength={40} style={{ minWidth: 0, width: '100%' }} value={v} onChange={(e) => poner(e.target.value)} /></div></div>
  )
  if (camino !== 'primero') return campo('Número de precarga', ida, setIda)
  return <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>{campo('Número de precarga · vuelta', vuelta, setVuelta)}{campo('Número de precarga · ida', ida, setIda)}</div>
}

function Envio(p: PropsPlata) {
  const { c, onCerrar } = p
  const g = useAccion(p)
  const [txt, setTxt] = useState(c.envio == null ? '' : String(Math.round(c.envio)))
  const [ida, setIda] = useState(c.precarga ?? ''), [vuelta, setVuelta] = useState(c.precarga_vuelta ?? '')
  const envio = montoEscrito(txt), pagado = de(c).pagado.envio, baja = envio != null && envio < pagado
  const freno = envio == null ? null : (frenoRetorno({ ...c, marca: p.marca, envio }) as string | null)
  const precargas = { ...(ida.trim() !== (c.precarga ?? '') ? { precarga: ida.trim() } : {}), ...(vuelta.trim() !== (c.precarga_vuelta ?? '') ? { precarga_vuelta: vuelta.trim() } : {}) }
  const traba = envio == null || baja || !!freno || !precargaVale(ida) || !precargaVale(vuelta) || (envio === c.envio && !Object.keys(precargas).length)
  return (
    <Dialogo titulo={`Envío · venta ${p.ventaRef}`} icono="camion" ok="Guardar" traba={traba} trabajando={g.trabajando} error={g.error} onCerrar={onCerrar}
      onOk={() => g.hacer({ accion: 'envio', envio: envio!, ...precargas }, () => 'Envío guardado.')}>
      <div className="cuentas">
        <div className="r"><span>Transporte</span><b>{c.transporte}</b></div>
        <div className="r"><span>Forma de pago</span><b>Transferencia</b></div>
      </div>
      <div><span className="lbl">Envío</span><div className="campo monto">$<input autoFocus inputMode="numeric" aria-label="Envío" placeholder="0" value={envio == null ? '' : envio.toLocaleString('es-AR')} onChange={(e) => setTxt(e.target.value)} /></div></div>
      <Precargas camino={c.camino} ida={ida} vuelta={vuelta} setIda={setIda} setVuelta={setVuelta} />
      {baja && <div className="recalc wa" role="alert"><I k="candado" c="ic16" />Ya pagado: el envío no baja de {plata(pagado)}.</div>}
      {!baja && freno && <div className="recalc wa" role="alert"><I k="candado" c="ic16" />{freno}</div>}
    </Dialogo>
  )
}

/** ⛔ Vuelve atrás: desde acá lo prepara Logística. */
function Enviar(p: PropsPlata) {
  const { c, ventaRef } = p
  const g = useAccion(p)
  return (
    <Dialogo titulo={`¿Enviar a preparar el pedido de la venta ${ventaRef}?`} icono="caja" iconoOk="caja" ok="Enviar a preparar" traba={!c.seguimiento} trabajando={g.trabajando} error={g.error} onCerrar={p.onCerrar}
      onOk={() => g.hacer({ accion: 'enviar', seguimiento: c.seguimiento! }, () => `Pedido enviado a preparar en ${ubicacionDe(c)}.`)}>
      <div className="adx">{c.entra.map((x, i) => <span key={i} className="pill t-ok">{conCantidad(x)}</span>)}</div>
      <div className="cuentas">
        <div className="r"><span>Ubicación</span><b>{ubicacionDe(c)}</b></div>
        <div className="r"><span>Transporte</span><b>{c.transporte}</b></div>
        <div className="r"><span>Código de seguimiento</span><b>{c.seguimiento}</b></div>
        {c.direccion && <div className="r"><span>Dirección</span><b>{c.direccion}</b></div>}
      </div>
    </Dialogo>
  )
}

const TilesForma = ({ lista, forma, poner }: { lista: number; forma: FormaCambio | null; poner: (f: FormaCambio) => void }) => (
  <div><span className="lbl">Forma de pago · diferencia</span>
    <div className="tiles dos">{FORMAS.map((f) => { const d = diferenciaConForma(lista, f), no = f === 'Mercado Pago' && !conMercadoPago(); return (
      <button key={f} type="button" className={`tile ${forma === f ? 'on' : ''}`} aria-pressed={forma === f} aria-label={f} disabled={no} title={no ? 'Todavía no disponible.' : undefined} onClick={() => poner(f)}><Cu k={ICONO_FORMA[f]} tono="ok" tam="s" />{f}<small className="num">{plata(d.monto)}</small>{d.porcentaje > 0 && <span className="pc">−{d.porcentaje}%</span>}</button>) })}</div></div>
)

function Forma(p: PropsPlata) {
  const { c, onCerrar } = p
  const g = useAccion(p)
  const suya = de(c).diferencia?.forma ?? null
  const [forma, setForma] = useState<FormaCambio | null>(suya)
  return (
    <Dialogo titulo={`Forma de pago · venta ${p.ventaRef}`} icono="tarjeta" ok="Guardar" traba={!forma || forma === suya} trabajando={g.trabajando} error={g.error} onCerrar={onCerrar}
      onOk={() => g.hacer({ accion: 'forma', forma: forma! }, () => 'Forma de pago guardada.')}>
      <TilesForma lista={de(c).diferencia?.lista ?? 0} forma={forma} poner={setForma} />
    </Dialogo>
  )
}

const r2 = (n: number) => Math.round(n * 100) / 100
/** «Gift card y saldo» (Bruno 18-dic: «una sección de gift card y saldo, y que se use desde ahí»): cubren la diferencia, ⛔ el envío. */
function GiftYSaldo({ marca, linea, c, usa, usar, saldo, gift, poner, monto }: PropsPlata & { usa: boolean; usar: (x: boolean) => void; saldo: number; gift: { codigo: string; saldo: number } | null; poner: (g: { codigo: string; saldo: number } | null) => void; monto: number }) {
  const [codigo, setCodigo] = useState('')
  const [leyendo, setLeyendo] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const conGift = linea === 'zattia'
  if (!(saldo > 0) && !conGift) return null
  const leer = async () => {
    setLeyendo(true); setError(null)
    try { poner({ codigo, saldo: (await giftDeCambioEnvio(marca, c, codigo)).saldo }) } catch (e) { setError(e instanceof Error ? e.message : 'No se pudo leer la gift card.') } finally { setLeyendo(false) }
  }
  return (
    <div><span className="lbl">Gift card y saldo</span>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {saldo > 0 && <button type="button" className={`tile bajo ${usa ? 'on' : ''}`} aria-pressed={usa} onClick={() => usar(!usa)}><Cu k="persona" tono="ok" tam="s" />Saldo a favor<small className="num">{plata(c.saldoFavor!)}</small></button>}
        {conGift && (gift ? <div className="cuentas"><div className="r"><span>Gift card ····{gift.codigo.replace(/\W/g, '').slice(-4)} · {plata(gift.saldo)}</span><span className="num" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>− {plata(monto)} <button type="button" className="ib" aria-label="Sacar la gift card" title="Sacar" onClick={() => poner(null)}><I k="x" c="ic16" /></button></span></div></div>
          : <div style={{ display: 'flex', gap: 8 }}><div className="campo monto" style={{ flex: 1, minWidth: 0 }}><I k="regalo" /><input aria-label="Número de gift card" placeholder="Número de gift card" autoComplete="off" maxLength={40} value={codigo} onChange={(e) => setCodigo(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && codigo.trim()) void leer() }} /></div>
            <button type="button" className="b" disabled={!codigo.trim() || leyendo} onClick={() => void leer()}>{leyendo ? 'Leyendo…' : 'Usar'}</button></div>)}
        {error && <div className="recalc wa" role="alert">{error}</div>}
      </div></div>
  )
}

/** La transferencia (envío + diferencia, UN pago) o la diferencia por Mercado Pago, siempre con su comprobante: el enlace ⛔ llega a «Pagos recibidos». */
function Cobrar(p: PropsPlata & { mp: boolean }) {
  const { marca, c, mp, autoriza, ventaRef, onCerrar } = p
  const g = useAccion(p)
  const hoy = de(c), suya = hoy.diferencia?.forma ?? null
  const [elegida, setForma] = useState<FormaCambio | null>(suya)
  const [modo, setModo] = useState<'pago' | 'comp'>('pago')
  const [persona, setPersona] = useState('')
  const [pin, setPin] = useState('')
  const [nota, setNota] = useState('')
  const forma = hoy.forma_editable ? elegida : suya
  const [conSaldo, setConSaldo] = useState(false)
  const [gift, setGift] = useState<{ codigo: string; saldo: number } | null>(null)
  // Primero el saldo, después la gift card, y el −10% sobre lo que falta: la misma cuenta que escribe el motor.
  const saldo = conSaldo ? Math.min(c.saldoFavor ?? 0, hoy.por_cubrir) : 0, deGift = gift ? Math.min(gift.saldo, r2(hoy.por_cubrir - saldo)) : 0
  const cubre = [[SALDO, saldo], [GIFT, deGift]].filter(([, n]) => (n as number) > 0).map(([f, monto]) => ({ id: `cubre-${f}`, que: 'cobro', en: c.creado_en, monto, detalle: { forma: f } }))
  const con = plataDelCambio({ ...c, forma, eventos: [...(c.eventos ?? []), ...cubre] }) as PlataCambioEnvio
  const falta = r2(hoy.por_cubrir - saldo - deGift)
  const conDif = !!con.diferencia && forma === 'Transferencia'
  const monto = mp ? con.mercado_pago : con.transferencia.monto
  const comp = mp || modo === 'comp', busca = !comp && monto > 0
  const { id, venta_id } = c
  const leer = useCallback((n: number) => leerPagosDeCambioEnvio(marca, { id, venta_id }, n), [marca, id, venta_id])
  const pagos = usePagosRecibidos(leer, monto, busca)
  const ya = con.pagado.envio + (conDif ? con.pagado.diferencia : 0)
  const todo = cubre.length > 0 && !(monto > 0)
  const traba = con.falta_forma || (todo ? false : !(monto > 0) || (comp ? !persona || pin.length !== 4 : !pagos.pago))
  const por: FormaCambio = mp ? 'Mercado Pago' : 'Transferencia'
  return (
    <Dialogo titulo={`Registrar cobro · venta ${ventaRef}`} icono="plata" iconoOk={comp || todo ? 'plata' : 'banco'} ok={todo ? 'Registrar cobro' : `${comp ? 'Registrar cobro' : 'Validar transferencia'} · ${plata(monto)}`} traba={traba} trabajando={g.trabajando} error={g.error} onCerrar={onCerrar}
      onOk={() => g.hacer({ accion: 'cobrar', por, monto, ...(forma && forma !== suya ? { forma } : {}), ...(saldo > 0 ? { saldo } : {}), ...(deGift > 0 ? { gift: { codigo: gift!.codigo, monto: deGift } } : {}), ...(todo ? {} : comp ? { encargada: { persona, pin }, nota: nota.trim() || undefined } : { pago: pagos.pago! }) }, () => `Venta ${ventaRef}: cobro de ${plata(r2(monto + saldo + deGift))} registrado.`)}>
      {!mp && hoy.por_cubrir > 0 && <GiftYSaldo {...p} usa={conSaldo} usar={(x) => { setConSaldo(x); pagos.elegir(null) }} saldo={Math.min(c.saldoFavor ?? 0, hoy.por_cubrir)} gift={gift} poner={(x) => { setGift(x); pagos.elegir(null) }} monto={deGift} />}
      {!mp && hoy.diferencia && hoy.forma_editable && falta > 0 && <TilesForma lista={falta} forma={forma} poner={(f) => { setForma(f); pagos.elegir(null) }} />}
      <div className="cuentas">
        {!mp && <Fila t="Envío del cambio" n={plata(c.envio ?? 0)} />}
        {(mp || conDif || cubre.length > 0) && <Fila t="Diferencia del cambio" n={plata(con.diferencia?.lista ?? 0)} />}
        {hoy.cubierto > 0 && conDif && <Fila t="Ya cubierto" n={`− ${plata(hoy.cubierto)}`} color={MUT} />}
        {cubre.map((k) => <Fila key={k.id} t={String(k.detalle.forma)} n={`− ${plata(k.monto as number)}`} color={OK} />)}
        {conDif && con.diferencia!.descuento > 0 && <Fila t={`Transferencia −${con.diferencia!.porcentaje}% · diferencia`} n={`− ${plata(con.diferencia!.descuento)}`} color={OK} />}
        {!mp && ya > 0 && <Fila t="Ya pagado" n={`− ${plata(ya)}`} color={MUT} />}
        <div className="r t"><span>A cobrar · {por}</span><span className="num">{plata(monto)}</span></div>
      </div>
      {!mp && !todo && <TilesComprobante comp={comp} autoriza={autoriza} poner={(x) => setModo(x ? 'comp' : 'pago')} />}
      {comp && !todo && (autoriza ? <Encargada marca={marca} persona={persona} setPersona={setPersona} pin={pin} setPin={setPin}><NotaComprobante nota={nota} setNota={setNota} /></Encargada>
        : <div className="recalc wa">Lo hace el Local, con el PIN de la encargada.</div>)}
      {busca && <PagosRecibidos p={pagos} monto={monto} />}
    </Dialogo>
  )
}

function Conectar(p: PropsPlata & { pago: PagoParaElegir }) {
  const { c, pago, ventaRef } = p
  const g = useAccion(p)
  const espera = esperaPagoCambio(c) as { que: string; monto: number } | null, monto = espera?.monto ?? pago.monto, cobra = espera?.que === 'cobrar'
  return (
    <Dialogo titulo={`¿Conectar el pago de ${plata(pago.monto)} a la venta ${ventaRef}?`} icono="plata" ok="Conectar" iconoOk="check" traba={!espera} trabajando={g.trabajando} error={g.error} onCerrar={p.onCerrar}
      onOk={() => g.hacer({ accion: 'cobrar', por: 'Transferencia', monto, pago: pago.id }, () => (cobra ? `Venta ${ventaRef}: cobro de ${plata(monto)} registrado.` : 'Pago conectado.'))}>
      <div className="cuentas">
        <div className="r"><span>Pago</span><b>{pago.origen} · {cuandoCorto(pago.cuando)}</b></div>
        <div className="r"><span>N° de operación</span><b className="num">{pago.id}</b></div>
        <div className="r"><span>Producto cambiado</span><b>{cuandoCorto(c.creado_en)}</b></div>
        <div className="r"><span>Cliente de la venta</span><b>{p.cliente}</b></div>
        {cobra && <div className="r t"><span>A cobrar · Transferencia</span><span className="num">{plata(monto)}</span></div>}
      </div>
    </Dialogo>
  )
}

const CuentaFavor = ({ c, saldo }: { c: CambioEnvio; saldo?: boolean }) => {
  const f = de(c).favor!
  return (
    <div className="cuentas">
      <Fila t="Diferencia del cambio" n={plata(f.lista)} />
      {!saldo && f.lista - f.plata > 0.5 && <Fila t={`Compra · Transferencia ${f.medio_pct}%`} n={`− ${plata(f.lista - f.plata)}`} color={MUT} />}
      <div className="r t"><span>{saldo ? 'Saldo a favor' : 'A devolver'}</span><span className="num">{plata(saldo ? f.lista : f.plata)}</span></div>
    </div>
  )
}

function AFavor(p: PropsPlata & { saldo: boolean }) {
  const { c, saldo, ventaRef } = p
  const g = useAccion(p)
  const f = de(c).favor!, n = plata(saldo ? f.lista : f.plata)
  return (
    <Dialogo titulo={saldo ? `¿Dejar ${n} de saldo a favor de ${p.cliente}?` : `¿Devolver ${n}?`} icono={saldo ? 'regalo' : 'baja'} ok={saldo ? 'Dejar saldo a favor' : 'Devolver la plata'} traba={false} trabajando={g.trabajando} error={g.error} onCerrar={p.onCerrar}
      onOk={() => g.hacer({ accion: saldo ? 'saldo' : 'devolver' }, (r) => (saldo ? `Venta ${ventaRef}: saldo a favor de ${n}.` : `Venta ${ventaRef}: pendiente de devolución, ${n}.${r.tarea ? ` ${r.tarea.error} Avisale a Administración.` : ''}`))}>
      <CuentaFavor c={c} saldo={saldo} />
    </Dialogo>
  )
}

/** Saldo a favor (Bruno 21-dic: «unificar el boton de devolver»): un botón y adentro las tres salidas. */
function Favor(p: PropsPlata) {
  const f = de(p.c).favor!
  const [elige, setElige] = useState<'plata' | 'saldo' | 'desestimar' | null>(null), [sigue, setSigue] = useState(false)
  if (sigue && elige === 'desestimar') return <Desestimar {...p} />
  if (sigue && elige) return <AFavor {...p} saldo={elige === 'saldo'} />
  const OPC = [
    { k: 'plata' as const, t: 'Devolver la plata', m: plata(f.plata), i: 'baja', tono: 'in' },
    { k: 'saldo' as const, t: 'Dejar saldo a favor', m: plata(f.lista), i: 'regalo', tono: 'ok' },
    { k: 'desestimar' as const, t: 'Desestimar saldo', m: null, i: 'x', tono: 'ne' },
  ]
  const ok = OPC.find((o) => o.k === elige)?.t ?? 'Devolver la plata'
  return (
    <Dialogo titulo={`Saldo a favor · ${plata(f.lista)}`} icono="regalo" ok={ok} traba={!elige} trabajando={false} error={null} onCerrar={p.onCerrar} onOk={() => setSigue(true)}>
      <div className="tiles">{OPC.map((o) => <button type="button" key={o.k} aria-pressed={elige === o.k} className={`tile bajo ${elige === o.k ? 'on' : ''}`} onClick={() => setElige(o.k)}><Cu k={o.i} tono={o.tono} tam="s" /><span>{o.t}</span>{o.m && <span className="num" style={{ whiteSpace: 'nowrap' }}>{o.m}</span>}</button>)}</div>
    </Dialogo>
  )
}

/** La clienta la deja (Bruno 18-dic): con el PIN de la encargada, como en la Caja. */
function Desestimar(p: PropsPlata) {
  const { c, marca, autoriza, ventaRef } = p
  const g = useAccion(p)
  const [persona, setPersona] = useState(''), [pin, setPin] = useState('')
  return (
    <Dialogo titulo={`¿Desestimar el saldo de ${plata(de(c).favor!.lista)}?`} icono="baja" ok="Desestimar saldo" traba={!persona || pin.length !== 4} trabajando={g.trabajando} error={g.error} onCerrar={p.onCerrar}
      onOk={() => g.hacer({ accion: 'desestimar', encargada: { persona, pin } }, () => `Venta ${ventaRef}: saldo desestimado.`)}>
      <CuentaFavor c={c} saldo />
      {autoriza ? <Encargada marca={marca} persona={persona} setPersona={setPersona} pin={pin} setPin={setPin} /> : <div className="recalc wa">Lo hace el Local, con el PIN de la encargada.</div>}
    </Dialogo>
  )
}

/** La diferencia a favor (se elige por dónde volvió) o todo lo pagado de un cambio cancelado (vuelve por donde entró). */
function Devuelta(p: PropsPlata) {
  const { c, ventaRef } = p
  const g = useAccion(p)
  const cancelado = c.estado === 'cancelado', por = cancelado ? [] : c.devolverPor ?? []
  const [cuenta, setCuenta] = useState(por[0]?.id ?? '')
  const monto = de(c).pendiente_devolucion, n = plata(monto)
  return (
    <Dialogo titulo={`Registrar devolución · venta ${ventaRef}`} icono="baja" iconoOk="baja" ok={`Registrar devolución · ${n}`} traba={!cancelado && !cuenta} trabajando={g.trabajando} error={g.error} onCerrar={p.onCerrar}
      onOk={() => g.hacer({ accion: 'devuelta', monto, ...(cancelado ? {} : { cuenta }) }, (r) => `Venta ${ventaRef}: devolución de ${n} registrada.${r.tarea ? ` ${r.tarea.error}` : ''}`)}>
      {cancelado ? <CuentaEnvio c={c} posibles={[]} cobra={false} trabajando={false} noEs={() => {}} conectar={() => {}} /> : <>
        <CuentaFavor c={c} />
        <div><span className="lbl">Forma de pago</span>
          <div className={`tiles ${por.length > 1 ? 'dos' : 'una'}`}>{por.map((x) => (
            <button key={x.id} type="button" className={`tile bajo ${cuenta === x.id ? 'on' : ''}`} aria-pressed={cuenta === x.id} onClick={() => setCuenta(x.id)}><Cu k={ICONO_FORMA[x.nombre] ?? 'tarjeta'} tono="in" tam="s" />{x.nombre}</button>))}</div></div></>}
    </Dialogo>
  )
}

/** «No es este»: se anota y no se vuelve a ofrecer. */
export const noEsEsteEnvio = (marca: MarcaErp, c: CambioEnvio, p: PagoParaElegir) => accionCambioEnvio(marca, c, nuevaRef(), { accion: 'descartar', pago: p.id })
