'use client'
/**
 * LA DEVOLUCIÓN DE UNA COMPRA YA RECIBIDA (Bruno 21-dic-2026; diagrama aprobado https://claude.ai/artifact/KZYCKpZNR7A4DB7HrxhiaR).
 * 🔴 MAQUETA: las ventanas son las de la ficha, pero el servidor todavía ⛔ existe (sólo el de mentira de `maquetas/ventas/fuente-devolucion`).
 * Las ventanas de la ficha de la venta, en el molde de la falla:
 *   · `NuevaDevolucion`       el Local carga la solicitud: qué productos; el sistema calcula las opciones y si vuelve.
 *   · `PropuestaDevolucion`   primero, que se quede el producto con un cupón: el mensaje se copia y se marca como enviada.
 *   · `RespuestaDevolucion`   se queda con el cupón, o quiere la plata (vuelve o no, lo dice el sistema).
 *   · `EtiquetaDevolucion`    el Local emite y paga la etiqueta (Correo Argentino de sucursal a sucursal), o la trae al local.
 *   · `RecibirDevolucion`     quien recibe (Local o Depósito) y cómo llegó: bien · usado o dañado · con falla.
 *   · `RevisarDevolucion`     con falla, Administración: devolver todo, una parte, o reenviar sin devolver.
 *   · `RegistrarDevolucionV`  Administración devuelve a mano, con la misma forma de pago, y la registra.
 *   · `TarjetaDevolucion`     en la ficha, con sus pasos.
 * Las reglas: `lib/erp/devolucion.core.js`. ⛔ cobra, ⛔ devuelve plata, ⛔ manda mensajes: se COPIAN.
 */
import { useContext, useEffect, useState } from 'react'
import { accionDevolucion, leerDevolucion, type DatosDevolucion, type Devolucion, type MarcaErp, type NumerosDevolucion } from '@/lib/erp/cliente'
import { COMO_LLEGO, DECISION_USADO, DONDE, ESTADOS_DEVOLUCION, VIAS, botonDevolucion, formaDeVuelta, mensajeDevolucion, montoADevolver, opcionesDe, pasosDevolucion } from '@/lib/erp/devolucion.core.js'
import { plata } from '@/lib/erp/ventas-lista.core.js'
import { esAdmin } from '@/lib/permisos.core.js'
import { useSesion } from '@/components/SesionProvider'
import { Cu, I } from './CambiarProductoTN'
import { Dialogo } from './DiferenciaVenta'
import { ClientaFalla, Dato, Mensaje } from './FallaEnvio'

export type VentanaDev = 'propuesta' | 'respuesta' | 'etiqueta' | 'recibir' | 'revisar' | 'devolver'
type Hecho = (aviso: string, d: Devolucion) => void
const nuevaRef = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`)
const fecha = (x?: string | null) => (x ? new Date(x).toLocaleDateString('es-AR', { day: 'numeric', month: 'numeric', year: 'numeric', timeZone: 'America/Argentina/Buenos_Aires' }) : '—')
const leer = (t: string) => Number(String(t).replace(/\D/g, '')) || 0
const marcaDe = (d: { marca: string }) => (d.marca === 'stunned' ? 'zattia' : d.marca) as MarcaErp

/** Elegir de una fila de tiles. */
function Tiles<K extends string>({ op, valor, poner, cols = 'dos' }: { op: Array<[K, string, string?, string?, string?]>; valor: K | null; poner: (k: K) => void; cols?: 'dos' | 'tres' | 'una' }) {
  return <div className={`tiles ${cols}`}>{op.map(([k, t, ic, tono, sub]) => (
    <button key={k} type="button" aria-pressed={valor === k} className={`tile bajo ${valor === k ? 'on' : ''}`} onClick={() => poner(k)}>
      {ic && <Cu k={ic} tono={tono ?? 'in'} tam="s" />}{t}{sub && <small style={{ fontWeight: 500, color: 'var(--mo-mut)' }}>{sub}</small>}</button>))}</div>
}

/**
 * Lo que calcula el sistema, para todos: qué se ofrece primero y, si quiere la plata, si vuelve (con el porqué). Los números de cada opción
 * (lo que nos deja) sólo Administración, plegados al fondo, como en la falla (Bruno 20-dic: «solo admin los numeros»).
 */
function LoQueCalcula({ n }: { n: NumerosDevolucion }) {
  const admin = esAdmin(useSesion().perfil)
  const [ver, setVer] = useState(false)
  const tope = Math.max(...n.opciones.map((o) => Math.abs(o.deja)), 1)
  return <>
    <div><span className="lbl">Se le ofrece, en orden</span>
      <ol className="dv-orden">
        <li><Cu k="regalo" tono="ok" tam="s" /><div><b>Se queda el producto + cupón de {plata(n.cupon.monto)}</b><small>{n.cupon.pct}% de la lista · un uso · un año</small></div></li>
        <li><Cu k={n.vuelve ? 'retorno' : 'casa'} tono={n.vuelve ? 'in' : 'wa'} tam="s" /><div><b>Si quiere la plata: {plata(n.pagado)}{n.vuelve ? ' y el producto vuelve' : ', y se queda el producto'}</b>
          <small>{n.por}{n.vuelve ? ' La etiqueta de Correo Argentino la paga el Local.' : ''}</small></div></li>
      </ol>
    </div>
    {admin && <>
      <div className="fe-numeros" aria-label="La venta en números">
        <Dato t="Pagó" v={plata(n.pagado)} sub="sólo productos" />
        <Dato t="Costo" v={n.costo > 0 ? plata(n.costo) : 'Sin costo'} />
        <Dato t="Ganancia de la venta" v={plata(n.gana)} tono={n.gana > 0 ? 'ok' : 'ro'} />
        <Dato t="Etiqueta" v={plata(n.etiqueta)} sub={n.etiquetaMedida ? 'la cargada' : 'calculada, sin medir'} />
      </div>
      <button type="button" className="b" style={{ height: 'auto', alignSelf: 'flex-start' }} aria-expanded={ver} onClick={() => setVer((x) => !x)}><I k={ver ? 'sube' : 'baja'} c="ic16" />{ver ? 'Ocultar opciones' : 'Ver todas las opciones'}</button>
      {ver && <div className="fe-salidas" aria-label="Todas las opciones">
        <div className="fe-salidas-cab"><span className="lbl">Lo que nos deja cada opción</span><span className="mut">De la mejor a la peor</span></div>
        {n.opciones.map((o, i) => (
          <div key={o.k} className={`fe-salida ${i === 0 ? 'menor' : ''}`} style={o.noVa ? { opacity: 0.55 } : undefined}>
            <div className="fe-salida-t"><b>{o.t}</b>{i === 0 && <span className="pill t-ok">La mejor</span>}{o.noVa && <span className="pill">No va</span>}
              <span className="num" style={{ color: o.deja < 0 ? 'var(--mo-danger-ink, #b42318)' : undefined }}>{o.deja < 0 ? '−' : '+'}{plata(Math.abs(o.deja))}</span></div>
            <div className="fe-barra"><i style={{ width: `${Math.max(2, (Math.abs(o.deja) / tope) * 100)}%`, background: o.deja < 0 ? '#f04438' : undefined }} /></div>
            <div className="fe-salida-s"><span>{o.recibe}</span></div>
          </div>))}
        <div className="mut">Lo que vuelve se cuenta a costo. El cupón cuesta la mercadería que se lleva.</div>
        {n.sinCosto && <div className="recalc wa">Producto sin costo cargado.</div>}
      </div>}
    </>}
  </>
}

/** El Local carga la solicitud desde la ficha: qué productos. El sistema calcula las opciones. Hasta 30 días desde que la recibió. */
export function NuevaDevolucion({ marca, ventaId, ventaRef, onCerrar, onHecho }: { marca: MarcaErp; ventaId: string; ventaRef: string; onCerrar: () => void; onHecho: Hecho }) {
  const [d, setD] = useState<DatosDevolucion | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [elegidos, setElegidos] = useState<Record<string, boolean>>({})
  const [nota, setNota] = useState('')
  const [trabajando, setTrabajando] = useState(false)
  const [ref] = useState(nuevaRef)
  useEffect(() => {
    let vivo = true
    leerDevolucion(marca, ventaId).then((x) => { if (vivo) { setD(x); if (x.productos.length === 1) setElegidos({ [x.productos[0].linea_id]: true }) } }, (e: Error) => vivo && setError(e.message))
    return () => { vivo = false }
  }, [marca, ventaId])
  const lineas = (d?.productos ?? []).filter((p) => elegidos[p.linea_id]).map((p) => ({ ...p, cantidad: 1 }))
  const n = d && lineas.length ? (opcionesDe({ marca: d.venta.marca, lineas, envio: d.envio, envioCosto: d.envioCosto, local: d.local, cobro: d.cobro }) as NumerosDevolucion) : null
  const guardar = async () => {
    setTrabajando(true); setError(null)
    try { onHecho('Solicitud guardada: falta enviarle la propuesta.', (await accionDevolucion('devolucion-crear', marca, { ventaId, ref, lineas: lineas.map((l) => l.linea_id), nota: nota.trim() || null })).devolucion) }
    catch (e) { setError((e as Error).message) } finally { setTrabajando(false) }
  }
  return (
    <Dialogo titulo={`Devolución · venta ${ventaRef}`} icono="retorno" ok="Guardar solicitud" traba={!d || !!d.freno || !lineas.length} trabajando={trabajando} error={error} onCerrar={onCerrar} onOk={() => void guardar()}>
      {!d && !error && <div className="mut">Leyendo…</div>}
      {d && <>
        {d.freno && <div className="recalc wa" role="alert">{d.freno}</div>}
        <div className="cuentas">
          <div className="r"><span>La recibió</span><span>{d.recibida ? fecha(d.recibida) : '—'}</span></div>
          {d.vence && <div className="r"><span>Se pide hasta</span><span>{fecha(d.vence)}</span></div>}
          <div className="r"><span>Pagó con</span><b>{formaDeVuelta(d.medio)}</b></div>
        </div>
        <div><span className="lbl">Qué devuelve</span>
          {d.productos.map((p) => (
            <label key={p.linea_id} className="fe-prod">
              <input type="checkbox" checked={!!elegidos[p.linea_id]} onChange={(e) => setElegidos((x) => ({ ...x, [p.linea_id]: e.target.checked }))} />
              <span className="nom">{p.nombre}{p.sale && <span className="pill t-wa" style={{ marginLeft: 6 }}>Sale</span>}</span>
              <span className="num">{plata(p.pagado)}{p.lista > p.pagado + 0.5 && <small className="mut" style={{ display: 'block', textDecoration: 'line-through' }}>{plata(p.lista)}</small>}</span>
            </label>))}
          <div className="mut">Lo pagado por cada producto, con el descuento del pedido repartido y sin el envío.</div>
        </div>
        {n && <LoQueCalcula n={n} />}
        <div><span className="lbl">Motivo de la clienta</span><div className="campo"><input autoComplete="off" maxLength={500} aria-label="Motivo de la clienta" value={nota} onChange={(e) => setNota(e.target.value)} /></div></div>
      </>}
    </Dialogo>
  )
}

/** Primero, que se quede el producto con un cupón (Bruno 21-dic). Administración puede cambiar el monto. */
export function PropuestaDevolucion({ d, ventaRef, onCerrar, onHecho }: { d: Devolucion; ventaRef: string; onCerrar: () => void; onHecho: Hecho }) {
  const nombre = useContext(ClientaFalla)
  const admin = esAdmin(useSesion().perfil)
  const [cupon, setCupon] = useState(String(d.numeros.cupon.monto))
  const [trabajando, setTrabajando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [ref] = useState(nuevaRef)
  const c = leer(cupon)
  const guardar = async () => {
    setTrabajando(true); setError(null)
    try { onHecho('Propuesta enviada.', (await accionDevolucion('devolucion-propuesta', marcaDe(d), { id: d.id, ref, cupon: c })).devolucion) }
    catch (e) { setError((e as Error).message) } finally { setTrabajando(false) }
  }
  return (
    <Dialogo titulo={`Enviar propuesta · venta ${ventaRef}`} icono="regalo" ok="Marcar como enviada" traba={!(c > 0)} trabajando={trabajando} error={error} onCerrar={onCerrar} onOk={() => void guardar()}>
      {admin && <div><span className="lbl">Monto del cupón</span>
        <div className="campo monto"><span>$</span><input inputMode="numeric" autoComplete="off" aria-label="Monto del cupón" value={cupon} onChange={(e) => setCupon(e.target.value)} /></div>
        <div className="mut">{d.numeros.cupon.pct}% de la lista: {plata(d.numeros.cupon.monto)}</div></div>}
      <Mensaje titulo="La propuesta" texto={mensajeDevolucion('propuesta', { nombre, marca: d.marca, cupon: c })} />
    </Dialogo>
  )
}

/** Lo que eligió: el cupón (lo crea Resorty, como en la falla) o la plata. Si quiere la plata, el sistema ya dijo si vuelve. */
export function RespuestaDevolucion({ d, ventaRef, onCerrar, onHecho }: { d: Devolucion; ventaRef: string; onCerrar: () => void; onHecho: Hecho }) {
  const nombre = useContext(ClientaFalla)
  const [r, setR] = useState<'cupon' | 'plata' | null>(null)
  const [trabajando, setTrabajando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [ref] = useState(nuevaRef)
  const cupon = Number((d.eventos.find((e) => e.que === 'propuesta')?.detalle as { cupon?: number } | null)?.cupon) || d.numeros.cupon.monto
  const guardar = async () => {
    setTrabajando(true); setError(null)
    try {
      const x = (await accionDevolucion('devolucion-responder', marcaDe(d), { id: d.id, ref, respuesta: r })).devolucion
      onHecho(r === 'cupon' ? `Cupón creado: ${x.cupon?.codigo}.` : d.numeros.vuelve ? 'Falta la etiqueta.' : 'Pendiente de devolución: le llega a Administración.', x)
    } catch (e) { setError((e as Error).message) } finally { setTrabajando(false) }
  }
  return (
    <Dialogo titulo={`Cargar respuesta · venta ${ventaRef}`} icono="plata" ok={r === 'cupon' ? 'Crear cupón' : 'Guardar'} traba={!r} trabajando={trabajando} error={error} onCerrar={onCerrar} onOk={() => void guardar()}>
      <div><span className="lbl">Respuesta</span>
        <Tiles op={[['cupon', 'Se queda + cupón', 'regalo', 'ok', plata(cupon)], ['plata', 'Quiere la plata', 'billete', 'in', plata(d.numeros.pagado)]]} valor={r} poner={setR} /></div>
      {r === 'cupon' && <div className="mut">Un uso · un año · sin envío. El producto no vuelve.</div>}
      {r === 'plata' && <div className={`recalc ${d.numeros.vuelve ? '' : 'wa'}`}>{d.numeros.vuelve ? <><b>Vuelve.</b> Sigue el Local con la etiqueta de Correo Argentino.</> : <><b>No vuelve:</b> {d.numeros.por} Queda Pendiente de devolución para Administración.</>}</div>}
      {r === 'plata' && !d.numeros.vuelve && <Mensaje titulo="Mensaje para la clienta" texto={mensajeDevolucion('queda', { nombre, marca: d.marca, monto: d.numeros.pagado })} />}
    </Dialogo>
  )
}

/** El Local emite y paga la etiqueta: Correo Argentino de sucursal a sucursal; Andreani sólo si la localidad ⛔ tiene Correo. O la trae al local. */
export function EtiquetaDevolucion({ d, ventaRef, onCerrar, onHecho }: { d: Devolucion; ventaRef: string; onCerrar: () => void; onHecho: Hecho }) {
  const nombre = useContext(ClientaFalla)
  const [via, setVia] = useState<'correo' | 'andreani' | 'local' | null>('correo')
  const [codigo, setCodigo] = useState('')
  const [costo, setCosto] = useState('')
  const [trabajando, setTrabajando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [ref] = useState(nuevaRef)
  const conEtiqueta = via === 'correo' || via === 'andreani'
  const guardar = async () => {
    setTrabajando(true); setError(null)
    try { onHecho(via === 'local' ? 'A recibir en el local.' : 'Etiqueta cargada: A recibir.', (await accionDevolucion('devolucion-etiqueta', marcaDe(d), { id: d.id, ref, via, codigo: conEtiqueta ? codigo.trim() : null, costo: conEtiqueta ? leer(costo) : null })).devolucion) }
    catch (e) { setError((e as Error).message) } finally { setTrabajando(false) }
  }
  return (
    <Dialogo titulo={`Cargar etiqueta · venta ${ventaRef}`} icono="etiqueta" ok="Guardar" traba={!via || (conEtiqueta && (!codigo.trim() || !(leer(costo) > 0)))} trabajando={trabajando} error={error} onCerrar={onCerrar} onOk={() => void guardar()}>
      <div><span className="lbl">Por dónde vuelve</span>
        <Tiles cols="tres" op={[['correo', VIAS.correo, 'camion', 'in', 'sucursal a sucursal'], ['andreani', VIAS.andreani, 'camion', 'wa', 'si no hay Correo'], ['local', VIAS.local, 'tienda', 'ok']]} valor={via} poner={setVia} /></div>
      {conEtiqueta && <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,2fr) minmax(0,1fr)', gap: 12 }}>
        <div><span className="lbl">Código de seguimiento</span><div className="campo"><input autoComplete="off" aria-label="Código de seguimiento" placeholder={via === 'correo' ? 'HC-000000000-AR' : ''} value={codigo} onChange={(e) => setCodigo(e.target.value.toUpperCase())} /></div></div>
        <div><span className="lbl">Costo de la etiqueta</span><div className="campo monto"><span>$</span><input inputMode="numeric" autoComplete="off" aria-label="Costo de la etiqueta" value={costo} onChange={(e) => setCosto(e.target.value)} /></div></div>
      </div>}
      {conEtiqueta && <div className="mut">La paga el Local: para la clienta es gratis.</div>}
      {via && <Mensaje titulo="Mensaje para la clienta" texto={mensajeDevolucion(via === 'local' ? 'local' : 'vuelve', { nombre, marca: d.marca, monto: d.numeros.pagado, via, codigo: codigo.trim() || null })} />}
    </Dialogo>
  )
}

/** Recibe y revisa el Local o el Depósito, donde llegue (entra al stock de ese lugar). Usado o dañado: elige quien recibe. Con falla: Administración. */
export function RecibirDevolucion({ d, ventaRef, onCerrar, onHecho }: { d: Devolucion; ventaRef: string; onCerrar: () => void; onHecho: Hecho }) {
  const [donde, setDonde] = useState<'local' | 'deposito' | null>(d.via === 'local' ? 'local' : null)
  const [como, setComo] = useState<'bien' | 'usado' | 'falla' | null>(null)
  const [decision, setDecision] = useState<'reenviar' | 'parte' | 'todo' | null>(null)
  const [monto, setMonto] = useState('')
  const [nota, setNota] = useState('')
  const [trabajando, setTrabajando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [ref] = useState(nuevaRef)
  const traba = !donde || !como || (como === 'usado' && (!decision || (decision === 'parte' && !(leer(monto) > 0 && leer(monto) < d.numeros.pagado)))) || (como !== 'bien' && !nota.trim())
  const guardar = async () => {
    setTrabajando(true); setError(null)
    try {
      const x = (await accionDevolucion('devolucion-recibir', marcaDe(d), { id: d.id, ref, donde, como, decision, monto: decision === 'parte' ? leer(monto) : null, nota: nota.trim() || null })).devolucion
      onHecho(como === 'falla' ? 'Recibida con falla: pasa a Administración.' : decision === 'reenviar' ? 'Recibida: se le reenvía, sin devolver.' : `Recibida en ${DONDE[donde!]}: Pendiente de devolución.`, x)
    } catch (e) { setError((e as Error).message) } finally { setTrabajando(false) }
  }
  return (
    <Dialogo titulo={`Recibir · venta ${ventaRef}`} icono="retorno" ok="Recibir" traba={traba} trabajando={trabajando} error={error} onCerrar={onCerrar} onOk={() => void guardar()}>
      <div className="adx">{d.lineas.map((l) => <span key={l.linea_id} className="pill t-in">{l.nombre}</span>)}</div>
      <div><span className="lbl">Dónde llegó</span><Tiles op={[['local', DONDE.local, 'tienda', 'in'], ['deposito', DONDE.deposito, 'deposito', 'in']]} valor={donde} poner={setDonde} /></div>
      <div><span className="lbl">¿Cómo llegó?</span>
        <Tiles cols="tres" op={[['bien', COMO_LLEGO.bien, 'check', 'ok'], ['usado', COMO_LLEGO.usado, 'ajuste', 'wa'], ['falla', COMO_LLEGO.falla, 'x', 'ro']]} valor={como} poner={(k) => { setComo(k); setDecision(null) }} /></div>
      {como === 'usado' && <div><span className="lbl">Qué se hace</span>
        <Tiles cols="tres" op={[['reenviar', DECISION_USADO.reenviar, 'camion', 'in'], ['parte', DECISION_USADO.parte, 'billete', 'wa'], ['todo', DECISION_USADO.todo, 'billete', 'ok']]} valor={decision} poner={setDecision} />
        {decision === 'parte' && <div className="campo monto" style={{ marginTop: 8 }}><span>$</span><input autoFocus inputMode="numeric" autoComplete="off" aria-label="Monto a devolver" placeholder={`menos de ${plata(d.numeros.pagado)}`} value={monto} onChange={(e) => setMonto(e.target.value)} /></div>}</div>}
      {como === 'falla' && <div className="recalc wa">Pasa a Administración: en general no termina en devolución, pero a veces sí.</div>}
      {como && como !== 'bien' && <div><span className="lbl">Qué tiene</span><div className="campo"><input autoComplete="off" maxLength={500} aria-label="Qué tiene" value={nota} onChange={(e) => setNota(e.target.value)} /></div></div>}
      {como === 'bien' && <div className="mut">Entra al stock de {donde ? DONDE[donde] : 'donde llegó'}. Queda Pendiente de devolución: {plata(d.numeros.pagado)}.</div>}
    </Dialogo>
  )
}

/** Con falla: decide Administración. */
export function RevisarDevolucion({ d, ventaRef, onCerrar, onHecho }: { d: Devolucion; ventaRef: string; onCerrar: () => void; onHecho: Hecho }) {
  const [decision, setDecision] = useState<'reenviar' | 'parte' | 'todo' | null>(null)
  const [monto, setMonto] = useState('')
  const [trabajando, setTrabajando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [ref] = useState(nuevaRef)
  const guardar = async () => {
    setTrabajando(true); setError(null)
    try { onHecho(decision === 'reenviar' ? 'Se le reenvía, sin devolver.' : 'Pendiente de devolución.', (await accionDevolucion('devolucion-revisar', marcaDe(d), { id: d.id, ref, decision, monto: decision === 'parte' ? leer(monto) : null })).devolucion) }
    catch (e) { setError((e as Error).message) } finally { setTrabajando(false) }
  }
  return (
    <Dialogo titulo={`Revisar devolución · venta ${ventaRef}`} icono="cambio" ok="Guardar" traba={!decision || (decision === 'parte' && !(leer(monto) > 0))} trabajando={trabajando} error={error} onCerrar={onCerrar} onOk={() => void guardar()}>
      <div className="adx">{d.lineas.map((l) => <span key={l.linea_id} className="pill t-wa">{l.nombre}</span>)}</div>
      {d.recibido?.nota && <div className="mut">«{d.recibido.nota}» · recibida en {DONDE[d.recibido.donde]}</div>}
      <Tiles cols="tres" op={[['reenviar', DECISION_USADO.reenviar, 'camion', 'in'], ['parte', DECISION_USADO.parte, 'billete', 'wa'], ['todo', DECISION_USADO.todo, 'billete', 'ok']]} valor={decision} poner={setDecision} />
      {decision === 'parte' && <div className="campo monto"><span>$</span><input autoFocus inputMode="numeric" autoComplete="off" aria-label="Monto a devolver" value={monto} onChange={(e) => setMonto(e.target.value)} /></div>}
    </Dialogo>
  )
}

/** Administración devuelve a mano, con la misma forma de pago, sólo lo de los productos, y la registra (cierra la tarea de la Agenda). */
export function RegistrarDevolucionV({ d, ventaRef, onCerrar, onHecho }: { d: Devolucion; ventaRef: string; onCerrar: () => void; onHecho: Hecho }) {
  const nombre = useContext(ClientaFalla)
  const monto = montoADevolver(d) as number
  const hoy = new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10)
  const [dia, setDia] = useState(hoy)
  const [trabajando, setTrabajando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [ref] = useState(nuevaRef)
  const guardar = async () => {
    setTrabajando(true); setError(null)
    try { onHecho('Devolución registrada.', (await accionDevolucion('devolucion-devuelta', marcaDe(d), { id: d.id, ref, dia })).devolucion) }
    catch (e) { setError((e as Error).message) } finally { setTrabajando(false) }
  }
  return (
    <Dialogo titulo={`Registrar devolución · venta ${ventaRef}`} icono="plata" ok="Registrar devolución" traba={!dia} trabajando={trabajando} error={error} onCerrar={onCerrar} onOk={() => void guardar()}>
      <div className="cuentas">
        <div className="r"><span>Devolver</span><b className="num">{plata(monto)}</b></div>
        <div className="r"><span>Por</span><b>{formaDeVuelta(d.medio)}</b></div>
        <div className="r"><span>Productos</span><span>{d.lineas.map((l) => l.nombre).join(' · ')}</span></div>
      </div>
      <div><span className="lbl">Fecha</span><div className="campo"><input type="date" max={hoy} aria-label="Fecha" value={dia} onChange={(e) => setDia(e.target.value)} /></div></div>
      <div className="mut">La plata se devuelve por afuera, desde {formaDeVuelta(d.medio)}: acá queda anotada.</div>
      <Mensaje titulo="Mensaje para la clienta" texto={mensajeDevolucion('devuelta', { nombre, marca: d.marca, monto })} />
    </Dialogo>
  )
}

type Paso = { k: string; t: string; ok: boolean; abre?: string | null; pide?: string }
/** En la ficha: la devolución con sus pasos. */
export function TarjetaDevolucion({ d, puede, abrir, onCancelar }: { d: Devolucion; puede: (verbo: string) => boolean; abrir: (que: VentanaDev) => void; onCancelar: (() => void) | null }) {
  const pasos = pasosDevolucion(d) as Paso[]
  const ahora = pasos.findIndex((p) => !p.ok)
  const boton = botonDevolucion(d) as { abre: VentanaDev; t: string; pide: string } | null
  const titulo = d.estado === 'cupon' ? `Devolución · Cupón emitido ${d.cupon?.codigo ?? ''}` : d.estado === 'devuelta' ? `Devolución · Devuelta ${plata(d.devuelto?.monto ?? 0)}` : `Devolución · ${ESTADOS_DEVOLUCION[d.estado]}`
  const dato = [plata(d.numeros.pagado), d.respuesta === 'plata' ? (d.numeros.vuelve ? (d.via ? VIAS[d.via] : 'Vuelve') : 'No vuelve') : null, d.seguimiento, d.recibido && `${COMO_LLEGO[d.recibido.como]} · ${DONDE[d.recibido.donde]}`, d.nota && `«${d.nota}»`].filter(Boolean).join(' · ')
  return (
    <section className="seg-c" aria-label="Devolución">
      <div className="top"><Cu k="retorno" tono="in" tam="s" /><div style={{ minWidth: 0 }}><b>{titulo}</b><div className="w">{dato}</div></div>
        {onCancelar && !['devuelta', 'cupon', 'cancelada'].includes(d.estado) && <button type="button" className="b" style={{ marginLeft: 'auto', height: 'auto' }} onClick={onCancelar}><I k="x" c="ic16" />Cancelar devolución</button>}</div>
      <div className="trk">{pasos.map((p, i) => {
        const clase = `paso ${p.ok ? 'ya' : i === ahora ? 'ahora' : ''}`, dentro = <><span className="o">{p.ok ? <I k="check" c="ic14" /> : i + 1}</span>{p.t}</>
        const toca = boton && i === ahora && puede(boton.pide)
        return <span key={p.k} style={{ display: 'contents' }}>{i > 0 && <span className="flecha"><I k="flecha" c="ic14" /></span>}
          {toca ? <button type="button" className={`${clase} toca`} style={{ height: 'auto' }} onClick={() => abrir(boton.abre)}>{dentro}</button> : <span className={clase}>{dentro}</span>}</span>
      })}</div>
      <div className="adx">{d.lineas.map((l) => <span key={l.linea_id} className="pill t-in">{l.nombre}</span>)}</div>
      {d.estado === 'pendiente' && <div className="mut">Le aparece a Administración en el panel de Posventa y como tarea en la Agenda.</div>}
    </section>
  )
}

/** Las ventanas de una devolución abierta, en un lugar (la ficha las monta). */
export function VentanasDevolucion({ que, d, ventaRef, onCerrar, onHecho }: { que: VentanaDev; d: Devolucion; ventaRef: string; onCerrar: () => void; onHecho: Hecho }) {
  const p = { d, ventaRef, onCerrar, onHecho }
  return { propuesta: <PropuestaDevolucion {...p} />, respuesta: <RespuestaDevolucion {...p} />, etiqueta: <EtiquetaDevolucion {...p} />, recibir: <RecibirDevolucion {...p} />, revisar: <RevisarDevolucion {...p} />, devolver: <RegistrarDevolucionV {...p} /> }[que]
}
