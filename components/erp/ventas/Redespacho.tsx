'use client'
/**
 * EL REDESPACHO (Bruno 21-dic-2026, punto 1010 «Reenvíos y pérdidas»): volver a mandar lo que ya se le había mandado a una clienta.
 * Entrada PROPIA en la ficha de la venta (⛔ dentro de «Cambiar producto»). Las ventanas:
 *   · `VentanaRedespacho`  Productos · Motivo · Retorno · Envío · Reclamo, y la confirmación (aparta la unidad)
 *   · `TarjetaRedespacho`  en la ficha: sus pasos (Etiqueta → Enviar a preparar → … → Recibir) y el reclamo
 *   · `EtiquetaRedespacho` · `PrepararRedespacho` · `RecibirRedespacho` · `NoVolvioRedespacho` · `ReclamoRedespacho`
 * Las reglas: `lib/erp/redespacho.core.js`; el servidor: `api/_erp-redespacho.js`. La ficha lo muestra con `conRedespacho` (🔒 sólo Bruno, `veRedespacho`).
 */
import { useEffect, useRef, useState } from 'react'
import { accionRedespacho, leerRedespacho, type CambioEnvio, type DatosRedespacho, type MarcaErp, type Redespacho } from '@/lib/erp/cliente'
import {
  DIAS_VUELTA_REDESPACHO, ESTADOS_RECLAMO, MOTIVOS_REDESPACHO, RECLAMO_A, RETORNOS_REDESPACHO, SALE_DE, TRANSPORTES_REDESPACHO,
  demorado, diasEsperando, frenoCancelarRedespacho, pasosRedespacho, retornoInicial, tituloRedespacho,
} from '@/lib/erp/redespacho.core.js'
import { leerSeguimiento, RECIBE_EN } from '@/motor/venta/cambio-envio.core.mjs'
import { plata } from '@/lib/erp/ventas-lista.core.js'
import { Capa, ChipsVar, Cu, Funda, I, Miniatura, useFotoTN } from './CambiarProductoTN'
import { nombreDeposito } from './cambioEnvioAccion'
import { Dialogo } from './DiferenciaVenta'
import { Precargas, precargaVale } from './CambioEnvioPlata'

type Motivo = keyof typeof MOTIVOS_REDESPACHO
type Retorno = keyof typeof RETORNOS_REDESPACHO
type EstadoReclamo = keyof typeof ESTADOS_RECLAMO
export type VentanaRed = 'etiqueta' | 'preparar' | 'recibir' | 'novolvio' | 'reclamo'
const ICONO_MOTIVO: Record<Motivo, [string, string]> = { no_retiro: ['retorno', 'in'], perdido: ['lupa', 'ro'] }
const nuevaRef = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`)
const leerMonto = (t: string) => { const n = Number(String(t).replace(/\./g, '').replace(',', '.')); return Number.isFinite(n) && n > 0 ? n : null }
const enPesos = (n: number | null) => (n == null ? '' : n.toLocaleString('es-AR'))

/** Elegir de una fila de tiles. */
function Tiles<K extends string>({ op, valor, poner, dos, bajo }: { op: [K, string, string, string, string?][]; valor: K | null | ''; poner: (k: K) => void; dos?: boolean; bajo?: boolean }) {
  return <div className={`tiles ${dos ? 'dos' : ''}`}>{op.map(([k, t, ic, tono, sub]) => (
    <button key={k} type="button" aria-pressed={valor === k} className={`tile ${bajo ? 'bajo' : ''} ${valor === k ? 'on' : ''}`} onClick={() => poner(k)}><Cu k={ic} tono={tono} tam="s" />{t}{sub && <small>{sub}</small>}</button>))}</div>
}

export function VentanaRedespacho({ marca, ventaId, ventaRef, onCerrar, onHecho }: { marca: MarcaErp; ventaId: string; ventaRef: string; onCerrar: () => void; onHecho: (aviso: string, r: Redespacho, c?: CambioEnvio) => void }) {
  const [d, setD] = useState<DatosRedespacho | null>(null)
  const [error, setError] = useState<string | null>(null)
  const fotoDe = useFotoTN(marca)
  /** Un paso por pantalla (Bruno 21-dic: «normalmente cambia la ventana»). */
  const [paso, setPaso] = useState(1)
  const [sel, setSel] = useState<Record<string, boolean>>({})
  const [motivo, setMotivo] = useState<Motivo | null>(null)
  const [retorno, setRetorno] = useState<Retorno | null>(null)
  const [trVuelta, setTrVuelta] = useState('Correo Argentino'), [codVuelta, setCodVuelta] = useState('')
  // El envío se cotiza y queda su número de precarga, como en el cambio con envío (Bruno 21-dic: «no tenemos que perder ese dato»).
  const [transporte, setTransporte] = useState('Correo Argentino'), [envioTxt, setEnvioTxt] = useState(''), [precarga, setPrecarga] = useState('')
  // El reclamo se inicia siempre y es de ADMINISTRACIÓN (Bruno 21-dic: «las chicas que van a cargar el redespacho, no se si van a solicitar el
  // reclamo, o hacer seguimeito al reclamo, entonces eso es mas de administracion»): el Local ⛔ lo carga; se le genera al guardar.
  const [confirmando, setConfirmando] = useState(false), [guardando, setGuardando] = useState(false)
  const ref = useRef<string | null>(null)
  useEffect(() => {
    let vivo = true
    leerRedespacho(marca, ventaId).then((x) => {
      if (!vivo) return
      setD(x)
      setSel(Object.fromEntries(x.productos.filter((p) => p.disponible > 0).map((p) => [p.linea_id, true])))
      if (x.envio.transporte && TRANSPORTES_REDESPACHO.includes(x.envio.transporte)) { setTrVuelta(x.envio.transporte); setTransporte(x.envio.transporte) }
      setCodVuelta(x.envio.seguimiento ?? '')
    }, (e: Error) => vivo && setError(e.message))
    return () => { vivo = false }
  }, [marca, ventaId])
  if (!d) return <Capa onCerrar={onCerrar} titulo={<><Cu k="camion" tono="br" /><div className="tt">Redespacho</div></>}><div className="panel">{error ? <div className="aviso" role="alert">{error}</div> : <div className="mut">Leyendo…</div>}</div></Capa>

  const elegidos = d.productos.filter((p) => sel[p.linea_id] && p.disponible > 0)
  const vuelta = leerSeguimiento(codVuelta) as string | null
  const envio = leerMonto(envioTxt)
  const listo = [false, elegidos.length > 0, !!motivo, retorno === 'no_vuelve' || (retorno === 'vuelve' && !!vuelta), envio != null && precargaVale(precarga)]
  /** Hasta qué paso se puede llegar: todos los de antes, completos. */
  let alcanza = 1
  while (alcanza < 4 && listo[alcanza]) alcanza++
  const deposito = SALE_DE[marca as keyof typeof SALE_DE] ?? 'local'
  const NOMBRES = ['', 'Productos', 'Motivo', 'Retorno', 'Envío']
  const flecha = <span className="flecha"><I k="flecha" c="ic14" /></span>
  const pasos = NOMBRES.slice(1).map((t, i) => {
    const n = i + 1, ok = listo[n] && n !== paso, clase = `paso ${n === paso ? 'ahora' : ok ? 'ya' : ''}`
    return <span key={t} style={{ display: 'contents' }}>{i > 0 && flecha}
      <button type="button" className={`${clase} toca`} style={{ height: 'auto', border: 0, font: 'inherit', cursor: n <= alcanza ? 'pointer' : 'not-allowed' }} disabled={n > alcanza} aria-current={n === paso ? 'step' : undefined} onClick={() => setPaso(n)}>
        <span className="o">{ok ? <I k="check" c="ic14" /> : n}</span>{t}</button></span>
  })
  const tr = TRANSPORTES_REDESPACHO.map((t) => [t, t, 'camion', 'in'] as [string, string, string, string])

  const guardar = async () => {
    setConfirmando(false)
    ref.current ??= `redespacho-${nuevaRef()}`
    setGuardando(true); setError(null)
    try {
      const r = await accionRedespacho('redespacho-crear', marca, {
        ventaId, ref: ref.current, motivo, retorno, transporte, envio, ...(precarga.trim() ? { precarga: precarga.trim() } : {}),
        ...(retorno === 'vuelve' ? { transporte_vuelta: trVuelta, seguimiento_vuelta: vuelta } : {}),
        lineas: elegidos.map((p) => ({ lineaId: p.linea_id, cantidad: p.cantidad })),
      })
      onHecho(`Redespacho de la venta ${ventaRef}: ${elegidos.length === 1 ? 'reservado' : `${elegidos.length} reservados`} en ${nombreDeposito(deposito)}.`, r.redespacho, r.cambio)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar el redespacho.')
      if ((e as { codigo?: string })?.codigo) ref.current = null
      setGuardando(false)
    }
  }

  return (
    <Capa onCerrar={onCerrar} titulo={<><Cu k="camion" tono="br" /><div><div className="tt">Redespacho</div><div className="w">Venta {ventaRef}{d.venta.pedido ? ` · pedido ${d.venta.pedido}` : ''}</div></div></>}
      extra={d.envio.estado ? <span className="pill t-wa"><I k="retorno" />{d.envio.estado}</span> : null}>
      <div className="pasos">{pasos}</div>
      {d.freno ? <div className="panel"><div className="aviso" role="alert"><I k="reloj" />{d.freno}</div></div> : (
      <div className="cv">
        <div className="panel">
          <div className="h3" style={{ margin: 0 }}>{NOMBRES[paso]}</div>
          {paso === 1 && <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {d.productos.map((p) => { const hay = p.disponible > 0; return (
              <label key={p.linea_id} className={`tk ${sel[p.linea_id] && hay ? 'activo' : ''}`} style={{ cursor: hay ? 'pointer' : 'not-allowed', opacity: hay ? 1 : 0.6 }}>
                <input type="checkbox" disabled={!hay} checked={!!sel[p.linea_id] && hay} onChange={(e) => setSel((x) => ({ ...x, [p.linea_id]: e.target.checked }))} style={{ width: 18, height: 18 }} aria-label={p.nombre} />
                <Miniatura foto={fotoDe(p.nombre, p.sku)} w={30} si_no={<Funda valores={p.valores} w={30} />} />
                <div className="x"><div className="n">{p.nombre}</div><div className="m"><ChipsVar valores={p.valores} />{p.cantidad > 1 && <span className="mini">× {p.cantidad}</span>}</div></div>
                {hay ? <span className="pill t-ok">{nombreDeposito(deposito)} · {p.disponible}</span> : <span className="pill t-ro"><I k="candado" />Sin disponible</span>}
              </label>) })}
          </div>}
          {paso === 2 && <Tiles op={(Object.keys(MOTIVOS_REDESPACHO) as Motivo[]).map((k) => [k, MOTIVOS_REDESPACHO[k], ICONO_MOTIVO[k][0], ICONO_MOTIVO[k][1]])} valor={motivo}
            poner={(k) => { setMotivo(k); setRetorno(retornoInicial(k) as Retorno) }} />}
          {paso === 3 && <>
            <Tiles dos op={[['vuelve', RETORNOS_REDESPACHO.vuelve, 'retorno', 'in'], ['no_vuelve', RETORNOS_REDESPACHO.no_vuelve, 'regalo', 'ne', 'Gasto de post-venta']]} valor={retorno} poner={setRetorno} />
            {retorno === 'vuelve' && <>
              <span className="lbl" style={{ margin: '4px 0 0' }}>Transporte</span>
              <Tiles dos bajo op={tr} valor={trVuelta} poner={setTrVuelta} />
              <span className="lbl" style={{ margin: '4px 0 0' }}>Código de seguimiento</span>
              <div className="campo monto"><I k="etiqueta" /><input autoComplete="off" maxLength={60} aria-label="Código de seguimiento del que vuelve" placeholder="HC-585030905-AR" value={codVuelta} onChange={(e) => setCodVuelta(e.target.value)} /></div>
            </>}
          </>}
          {paso === 4 && <>
            <span className="lbl" style={{ margin: 0 }}>Transporte</span>
            <Tiles dos bajo op={tr} valor={transporte} poner={setTransporte} />
            <span className="lbl" style={{ margin: '4px 0 0' }}>Envío · gasto</span>
            <div className="campo monto">$<input inputMode="numeric" aria-label="Envío · gasto" value={envioTxt} onChange={(e) => setEnvioTxt(e.target.value)} /></div>
            <Precargas camino="novuelve" ida={precarga} vuelta="" setIda={setPrecarga} setVuelta={() => {}} />
          </>}
        </div>
        <div className="panel" style={{ gap: 14 }}>
          <div className="cuentas">
            <div className="r"><span style={{ color: 'var(--mo-mut)' }}>Reservado · {nombreDeposito(deposito)}</span><span>{elegidos.reduce((a, p) => a + p.cantidad, 0)} u.</span></div>
            {motivo && <div className="r"><span style={{ color: 'var(--mo-mut)' }}>Motivo</span><span>{MOTIVOS_REDESPACHO[motivo]}</span></div>}
            {retorno === 'vuelve' && <div className="r"><span style={{ color: 'var(--mo-mut)' }}>Vuelve · {trVuelta}</span><span className="num">{vuelta ?? '—'}</span></div>}
            {retorno === 'no_vuelve' && <div className="r"><span style={{ color: 'var(--mo-mut)' }}>Gasto de post-venta</span><span>al costo</span></div>}
            {paso >= 4 && <div className="r"><span style={{ color: 'var(--mo-mut)' }}>Envío · gasto · {transporte}</span><span className="num">{envio == null ? '—' : plata(envio)}</span></div>}
            {precarga.trim() && <div className="r"><span style={{ color: 'var(--mo-mut)' }}>Número de precarga</span><span className="num">{precarga.trim().toUpperCase()}</span></div>}
            {paso === 4 && <div className="r"><span style={{ color: 'var(--mo-mut)' }}>Reclamo</span><span>Administración</span></div>}
          </div>
          {error && <div className="aviso" role="alert">{error}</div>}
          <div style={{ display: 'flex', gap: 8, marginTop: 'auto' }}>
            {paso > 1 && <button type="button" className="b" onClick={() => setPaso(paso - 1)}>Anterior</button>}
            {paso < 4 ? <button type="button" className="b p ancho" disabled={!listo[paso]} onClick={() => setPaso(paso + 1)}>Siguiente<I k="flecha" c="ic16" /></button>
              : <button type="button" className="b p ancho" disabled={!listo.slice(1).every(Boolean) || guardando} onClick={() => setConfirmando(true)}><I k="camion" c="ic16" />{guardando ? 'Guardando…' : 'Redespachar'}</button>}
          </div>
        </div>
      </div>)}
      {confirmando && motivo && retorno && (
        <Dialogo titulo={`¿Redespachar la venta ${ventaRef}?`} icono="camion" ok="Redespachar" iconoOk="camion" traba={false} trabajando={guardando} error={null} onCerrar={() => setConfirmando(false)} onOk={() => void guardar()}>
          <div className="rq">{elegidos.map((p) => <span key={p.linea_id} className="pill t-ok">{[p.nombre, ...p.valores].join(' · ')}</span>)}</div>
          <div className="rq"><span className="pill t-ne">{MOTIVOS_REDESPACHO[motivo]}</span><span className="pill t-br"><I k={retorno === 'vuelve' ? 'retorno' : 'regalo'} />{RETORNOS_REDESPACHO[retorno]}</span><span className="pill t-ne"><I k="camion" />{transporte} · {plata(envio ?? 0)}{precarga.trim() ? ` · precarga ${precarga.trim().toUpperCase()}` : ''}</span></div>
          <div className="cuentas" style={{ marginTop: 6 }}>
            <div className="r"><span style={{ color: 'var(--mo-mut)' }}>{nombreDeposito(deposito)}</span><span>Disponible → Reservado</span></div>
            {retorno === 'no_vuelve' && <div className="r"><span style={{ color: 'var(--mo-mut)' }}>Gasto de post-venta</span><span>al salir, al costo</span></div>}
            <div className="r"><span style={{ color: 'var(--mo-mut)' }}>Reclamo · Administración</span><span>Pendiente</span></div>
          </div>
        </Dialogo>
      )}
    </Capa>
  )
}

type Paso = { k: string; t: string; ok: boolean; abre: VentanaRed | null; pide?: string; traba?: string }
const TONO_RECLAMO: Record<EstadoReclamo, string> = { pendiente: 'wa', presentado: 'br', recuperado: 'ok', perdido: 'ro' }
/** El redespacho en la ficha: los pasos se tocan (como el cambio con envío) y el reclamo va abajo, con su estado. */
export function TarjetaRedespacho({ r, puede, abrir, onCancelar }: { r: Redespacho; puede: (verbo: string) => boolean; abrir: (que: VentanaRed) => void; onCancelar: (() => void) | null }) {
  const pasos = pasosRedespacho(r) as Paso[]
  const ahora = pasos.findIndex((p) => !p.ok)
  const dias = diasEsperando(r), tarde = demorado(r)
  const freno = frenoCancelarRedespacho(r) as string | null
  const dato = [RETORNOS_REDESPACHO[r.retorno], r.transporte, r.seguimiento ?? (r.precarga && `Precarga ${r.precarga}`), r.seguimiento_vuelta && `Vuelve ${r.seguimiento_vuelta}`, r.envio != null && `Envío · gasto ${plata(r.envio)}`].filter(Boolean).join(' · ')
  return (
    <section className="seg-c" aria-label="Redespacho">
      <div className="top"><Cu k="camion" tono="br" tam="s" /><div style={{ minWidth: 0 }}><b>{tituloRedespacho(r)}</b><div className="w">{dato}</div></div>
        {onCancelar && r.estado === 'en_curso' && <button type="button" className="b" style={{ marginLeft: 'auto' }} disabled={!!freno} title={freno ?? undefined} onClick={onCancelar}><I k={freno ? 'candado' : 'x'} c="ic16" />Cancelar redespacho</button>}</div>
      {pasos.length > 0 && <div className="trk">{pasos.map((p, i) => {
        const clase = `paso ${p.ok ? 'ya' : i === ahora ? 'ahora' : ''}`, dentro = <><span className="o">{p.ok ? <I k="check" c="ic14" /> : p.traba && i === ahora ? <I k="candado" c="ic14" /> : i + 1}</span>{p.t}</>
        const toca = p.abre && p.pide && puede(p.pide) && !(p.traba && i === ahora)
        return <span key={p.k} style={{ display: 'contents' }}>{i > 0 && <span className="flecha"><I k="flecha" c="ic14" /></span>}
          {toca ? <button type="button" className={`${clase} toca`} onClick={() => abrir(p.abre!)}>{dentro}</button> : <span className={clase} title={p.traba}>{dentro}</span>}</span>
      })}</div>}
      <div className="adx">{r.lineas.map((l) => <span key={l.n} className="pill t-br">{l.cantidad > 1 ? `${l.nombre} × ${l.cantidad}` : l.nombre}</span>)}
        {r.retorno === 'vuelve' && !r.recibido_en && !r.no_volvio_en && <span className={`pill ${tarde ? 't-ro' : 't-in'}`}><I k="reloj" />{tarde ? `Demorado · ${dias} días` : dias ? `A recibir · ${dias === 1 ? '1 día' : `${dias} días`}` : 'A recibir'}</span>}
        {r.recibido_en && <span className="pill t-ok"><I k="check" />Recibido · {nombreDeposito(r.recibido_deposito ?? '')} · {r.recibido_estado === 'falla' ? 'Con falla' : 'Para vender'}</span>}
        {r.no_volvio_en && <span className="pill t-ne">No volvió · gasto de post-venta</span>}
        {r.retorno === 'vuelve' && !r.recibido_en && !r.no_volvio_en && puede('registrar-devolucion') && <button type="button" className="b" onClick={() => abrir('novolvio')}>No volvió</button>}
      </div>
      {tarde && <div className="aviso" role="alert"><I k="campana" />Más de {DIAS_VUELTA_REDESPACHO} días esperando: alerta a Administración.</div>}
      {r.reclamo && <div className="adx">
        <span className={`pill t-${TONO_RECLAMO[r.reclamo.estado]}`}><I k="plata" />Reclamo · {ESTADOS_RECLAMO[r.reclamo.estado]}</span>
        <span className="mini">{[r.reclamo.a ?? 'Administración', r.reclamo.codigo, plata(r.reclamo.monto)].filter(Boolean).join(' · ')}</span>
        {puede('revisar-falla') && <button type="button" className="b" onClick={() => abrir('reclamo')}><I k="lapiz" c="ic16" />Reclamo</button>}
      </div>}
    </section>
  )
}

/** Las ventanas chicas de la tarjeta: guardan y devuelven el redespacho como quedó. */
type PropsRed = { r: Redespacho; marca: MarcaErp; ventaRef: string; onCerrar: () => void; onHecho: (aviso: string, r: Redespacho, c?: CambioEnvio) => void }
function useGuardar(p: PropsRed) {
  const [trabajando, setTrabajando] = useState(false), [error, setError] = useState<string | null>(null)
  const hacer = async (accion: Parameters<typeof accionRedespacho>[0], body: Record<string, unknown>, aviso: string) => {
    setTrabajando(true); setError(null)
    try { const x = await accionRedespacho(accion, p.marca, { id: p.r.id, ventaId: p.r.venta_id, ref: `${accion}-${nuevaRef()}`, ...body }); p.onHecho(aviso, x.redespacho, x.cambio) } catch (e) { setError((e as Error).message) } finally { setTrabajando(false) }
  }
  return { trabajando, error, hacer }
}

export function EtiquetaRedespacho(p: PropsRed) {
  const g = useGuardar(p)
  const [transporte, setTransporte] = useState(p.r.transporte), [cod, setCod] = useState(p.r.seguimiento ?? '')
  const c = leerSeguimiento(cod) as string | null
  return (
    <Dialogo titulo={`Etiqueta · venta ${p.ventaRef}`} icono="etiqueta" ok="Guardar" traba={!c} trabajando={g.trabajando} error={g.error} onCerrar={p.onCerrar}
      onOk={() => void g.hacer('redespacho-etiqueta', { transporte, seguimiento: c }, 'Etiqueta guardada.')}>
      {p.r.precarga && <div className="cuentas"><div className="r"><span>Número de precarga</span><b className="num">{p.r.precarga}</b></div></div>}
      <div><span className="lbl">Transporte</span><Tiles dos bajo op={TRANSPORTES_REDESPACHO.map((t) => [t, t, 'camion', 'in'] as [string, string, string, string])} valor={transporte} poner={setTransporte} /></div>
      <div><span className="lbl">Código de seguimiento</span><div className="campo monto"><I k="etiqueta" /><input autoFocus autoComplete="off" maxLength={60} aria-label="Código de seguimiento" placeholder="19781907LI0A4AC301" value={cod} onChange={(e) => setCod(e.target.value)} /></div></div>
    </Dialogo>
  )
}

export function PrepararRedespacho(p: PropsRed) {
  const g = useGuardar(p)
  return (
    <Dialogo titulo={`¿Enviar a preparar el redespacho de la venta ${p.ventaRef}?`} icono="caja" ok="Enviar a preparar" traba={false} trabajando={g.trabajando} error={g.error} onCerrar={p.onCerrar}
      onOk={() => void g.hacer('redespacho-preparar', { seguimiento: p.r.seguimiento }, 'Enviado a preparar.')}>
      <div className="rq">{p.r.lineas.map((l) => <span key={l.n} className="pill t-br">{l.nombre}</span>)}</div>
      <div className="cuentas"><div className="r"><span style={{ color: 'var(--mo-mut)' }}>Sale de</span><span>{nombreDeposito(p.r.deposito)}</span></div>
        <div className="r"><span style={{ color: 'var(--mo-mut)' }}>{p.r.transporte}</span><span className="num">{p.r.seguimiento}</span></div>
        <div className="r"><span style={{ color: 'var(--mo-mut)' }}>Logística</span><span>Sin orden → A preparar</span></div></div>
    </Dialogo>
  )
}

const ESTADOS_VUELTA = [['vender', 'Para vender', 'check', 'ok'], ['falla', 'Con falla', 'x', 'wa']] as const
export function RecibirRedespacho(p: PropsRed) {
  const g = useGuardar(p)
  const [deposito, setDeposito] = useState(''), [estado, setEstado] = useState<'vender' | 'falla' | ''>('')
  return (
    <Dialogo titulo={`¿Recibir lo que volvió de la venta ${p.ventaRef}?`} icono="retorno" iconoOk="check" ok="Recibir" traba={!deposito || !estado} trabajando={g.trabajando} error={g.error} onCerrar={p.onCerrar}
      onOk={() => void g.hacer('redespacho-recibir', { deposito, estado }, `Recibido en ${nombreDeposito(deposito)}.`)}>
      <div className="rq">{p.r.lineas.map((l) => <span key={l.n} className="pill t-ne">{l.nombre}</span>)}{p.r.seguimiento_vuelta && <span className="mini">{p.r.seguimiento_vuelta}</span>}</div>
      <div><span className="lbl">Llegó a</span><div className="tiles dos">{(RECIBE_EN[p.marca as keyof typeof RECIBE_EN] as string[]).map((d) => (
        <button key={d} type="button" className={`tile bajo ${deposito === d ? 'on' : ''}`} aria-pressed={deposito === d} onClick={() => setDeposito(d)}><Cu k={d === 'local' ? 'tienda' : 'caja'} tono="vi" tam="s" />{nombreDeposito(d)}</button>))}</div></div>
      <div><span className="lbl">Estado</span><div className="tiles dos">{ESTADOS_VUELTA.map(([k, t, ic, tono]) => (
        <button key={k} type="button" className={`tile bajo ${estado === k ? 'on' : ''}`} aria-pressed={estado === k} onClick={() => setEstado(k)}><Cu k={ic} tono={tono} tam="s" />{t}</button>))}</div></div>
      {estado && deposito && <div className="cuentas"><div className="r"><span style={{ color: 'var(--mo-mut)' }}>{nombreDeposito(deposito)}</span><span>{estado === 'falla' ? 'Ajuste de stock · Con falla' : `Físico + ${p.r.lineas.reduce((a, l) => a + l.cantidad, 0)} · Disponible`}</span></div></div>}
    </Dialogo>
  )
}

export function NoVolvioRedespacho(p: PropsRed) {
  const g = useGuardar(p)
  return (
    <Dialogo titulo={`¿No volvió el paquete de la venta ${p.ventaRef}?`} icono="retorno" ok="No volvió" traba={false} trabajando={g.trabajando} error={g.error} onCerrar={p.onCerrar}
      onOk={() => void g.hacer('redespacho-no-volvio', {}, 'Anotado: no volvió.')}>
      <div className="rq">{p.r.lineas.map((l) => <span key={l.n} className="pill t-ne">{l.nombre}</span>)}</div>
      <div className="cuentas"><div className="r"><span style={{ color: 'var(--mo-mut)' }}>A recibir → No volvió</span><span>Gasto de post-venta al costo</span></div></div>
    </Dialogo>
  )
}

export function ReclamoRedespacho(p: PropsRed) {
  const g = useGuardar(p)
  const rc = p.r.reclamo ?? { id: '', a: null, codigo: null, monto: 0, estado: 'pendiente' as EstadoReclamo }
  const [a, setA] = useState(rc.a ?? ''), [estado, setEstado] = useState<EstadoReclamo>(rc.estado), [codigo, setCodigo] = useState(rc.codigo ?? ''), [montoTxt, setMontoTxt] = useState(enPesos(rc.monto))
  const monto = leerMonto(montoTxt)
  return (
    <Dialogo titulo={`Reclamo · venta ${p.ventaRef}`} icono="plata" ok="Guardar" traba={monto == null || !a} trabajando={g.trabajando} error={g.error} onCerrar={p.onCerrar}
      onOk={() => void g.hacer('redespacho-reclamo', { id: rc.id, a, estado, codigo: codigo.trim() || null, monto }, `Reclamo · ${ESTADOS_RECLAMO[estado]}.`)}>
      <div><span className="lbl">A quién</span><div className="tiles">{RECLAMO_A.map((t) => <button key={t} type="button" aria-pressed={a === t} className={`tile bajo ${a === t ? 'on' : ''}`} onClick={() => setA(t)}>{t}</button>)}</div></div>
      <div><span className="lbl">Estado</span><div className="tiles dos">{(Object.keys(ESTADOS_RECLAMO) as EstadoReclamo[]).map((k) => (
        <button key={k} type="button" className={`tile bajo ${estado === k ? 'on' : ''}`} aria-pressed={estado === k} onClick={() => setEstado(k)}>{ESTADOS_RECLAMO[k]}</button>))}</div></div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
        <div><span className="lbl">Código del reclamo</span><div className="campo monto"><input autoComplete="off" maxLength={60} aria-label="Código del reclamo" placeholder="Opcional" value={codigo} onChange={(e) => setCodigo(e.target.value)} /></div></div>
        <div><span className="lbl">Monto</span><div className="campo monto">$<input inputMode="numeric" aria-label="Monto del reclamo" value={montoTxt} onChange={(e) => setMontoTxt(e.target.value)} /></div></div>
      </div>
    </Dialogo>
  )
}
