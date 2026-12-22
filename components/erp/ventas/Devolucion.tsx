'use client'
/**
 * LA DEVOLUCIÓN DE UNA COMPRA YA RECIBIDA (Bruno 21-dic-2026; diagrama aprobado https://claude.ai/artifact/KZYCKpZNR7A4DB7HrxhiaR).
 * 🔴 MAQUETA: las ventanas son las de la ficha, pero el servidor todavía ⛔ existe (sólo el de mentira de `maquetas/ventas/fuente-devolucion`).
 * Rehecha con la ESTRUCTURA de la falla y el redespacho (Bruno 21-dic: «en devolucion la estructura base o los pasos se pierden»; el juicio en
 * `monitor-sesiones/devolucion-juicio-estructura.md`): los mismos pasos con nombre, el historial, Cancelar, «Cupón creado» y «Completar devolución».
 *   · `NuevaDevolucion`       el Local carga la solicitud: qué productos («Seleccionar todo»). El sistema calcula las opciones.
 *   · `PropuestaDevolucion`   primero, que se quede el producto con un cupón: el mensaje se copia y se marca como enviada.
 *   · `RespuestaDevolucion`   se queda con el cupón (queda abierta «Cupón creado») o quiere la plata (vuelve o no).
 *   · `EtiquetaDevolucion`    el Local emite y paga la etiqueta (Correo Argentino de sucursal a sucursal), o la trae al local.
 *   · `RecibirDevolucion`     quien recibe (Local o Depósito) y cómo llegó: bien · usado o dañado · con falla.
 *   · `RevisarDevolucion`     con falla, Administración: devolver todo, una parte, o reenviar sin devolver.
 *   · `ReenviarDevolucion`    lo que no se devuelve: salió (código y costo) o la retira en el local. Hasta ahí sigue abierta (Bruno 22-dic).
 *   · `CompletarDevolucionV`  Administración: la plata ya se devolvió (por afuera), como «Completar devolución» de la falla.
 *   · `TarjetaDevolucion`     en la ficha, con sus pasos.
 * Las reglas: `lib/erp/devolucion.core.js`. ⛔ cobra, ⛔ devuelve plata, ⛔ manda mensajes: se COPIAN.
 */
import { useContext, useEffect, useState } from 'react'
import { accionDevolucion, leerDevolucion, type DatosDevolucion, type Devolucion, type MarcaErp, type NumerosDevolucion } from '@/lib/erp/cliente'
import {
  CERRADAS_DEVOLUCION, COMO_LLEGO, DECISION_USADO, DEVOLUCIONES, DONDE, ESTADOS_DEVOLUCION, FORMAS_DEVOLUCION, RESPUESTAS_DEVOLUCION, VIAS, VIAS_REENVIO,
  cancelaDevolucion, cuponOfrecido, diasEsperandoDev, formaDeVuelta, mensajeDevolucion, montoADevolver, pasosDevolucion, plazoDeDevolucion, recibidaCargada, tipoDevolucionDev, tipoPorMonto, vuelveDev,
} from '@/lib/erp/devolucion.core.js'
import { plata } from '@/lib/erp/ventas-lista.core.js'
import { esAdmin } from '@/lib/permisos.core.js'
import { useSesion } from '@/components/SesionProvider'
import { Cu, I } from './CambiarProductoTN'
import { Dialogo } from './DiferenciaVenta'
import { ClientaFalla, Dato, Mensaje } from './FallaEnvio'

export type VentanaDev = 'propuesta' | 'respuesta' | 'etiqueta' | 'recibir' | 'revisar' | 'reenviar' | 'devolver'
type Hecho = (aviso: string, d: Devolucion) => void
const nuevaRef = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`)
const fecha = (x?: string | null) => (x ? new Date(x).toLocaleDateString('es-AR', { day: 'numeric', month: 'numeric', year: 'numeric', timeZone: 'America/Argentina/Buenos_Aires' }) : '—')
/** El día AAAA-MM-DD en Argentina (lo que usa el campo de fecha). */
const dia = (x?: string | null) => (x ? new Date(x) : new Date()).toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' })
const leer = (t: string) => Number(String(t).replace(/\D/g, '')) || 0
const marcaDe = (d: { marca: string }) => (d.marca === 'stunned' ? 'zattia' : d.marca) as MarcaErp
const pills = (d: Devolucion, tono = 't-in') => <div className="adx">{d.lineas.map((l) => <span key={l.linea_id} className={`pill ${tono}`}>{l.cantidad > 1 ? `${l.nombre} × ${l.cantidad}` : l.nombre}</span>)}</div>

/** Elegir de una fila de tiles. */
function Tiles<K extends string>({ op, valor, poner, cols = 'dos' }: { op: Array<[K, string, string?, string?, string?]>; valor: K | null; poner: (k: K) => void; cols?: 'dos' | 'tres' | 'una' }) {
  return <div className={`tiles ${cols}`}>{op.map(([k, t, ic, tono, sub]) => (
    <button key={k} type="button" aria-pressed={valor === k} className={`tile bajo ${valor === k ? 'on' : ''}`} onClick={() => poner(k)}>
      {ic && <Cu k={ic} tono={tono ?? 'in'} tam="s" />}{t}{sub && <small style={{ fontWeight: 500, color: 'var(--mo-mut)' }}>{sub}</small>}</button>))}</div>
}

/** Sin costo cargado ⛔ se calcula: se dice SIEMPRE, a todos (sesión 21-dic: sólo salía con las opciones abiertas y la cuenta mentía). */
const SinCosto = ({ n }: { n: NumerosDevolucion }) => (n.sinCosto.length ? <div className="recalc wa" role="alert"><b>Sin costo cargado:</b> {n.sinCosto.join(' · ')}. No se calcula la ganancia ni si vuelve: si quiere la plata, lo dice Administración.</div> : null)

/** De qué precio sale el cupón (Bruno 22-dic): el promocional si tenía; si no, el de lista. */
const delPrecio = (n: NumerosDevolucion) => (n.sale ? 'del precio promocional' : 'de la lista')
/** Lo que se le ofrece, en orden, para todos: primero el cupón; si quiere la plata, si vuelve (con el porqué). */
function SeOfrece({ n, cupon }: { n: NumerosDevolucion; cupon: number }) {
  return <div><span className="lbl">Se le ofrece, en orden</span>
    <ol className="dv-orden">
      <li><Cu k="regalo" tono="ok" tam="s" /><div><b>Se queda el producto + cupón de {plata(cupon)}</b><small>{n.cupon.pct}% {delPrecio(n)} · un uso · un año</small></div></li>
      <li><Cu k={n.vuelve === false ? 'casa' : 'retorno'} tono={n.vuelve === false ? 'wa' : 'in'} tam="s" /><div>
        <b>Si quiere la plata: {plata(n.pagado)}{n.vuelve === true ? ' y el producto vuelve' : n.vuelve === false ? ', y se queda el producto' : ''}</b>
        <small>{n.por}{n.vuelve ? ' La etiqueta de Correo Argentino la paga el Local.' : ''}</small></div></li>
    </ol>
  </div>
}

/**
 * Los números, sólo Administración y plegados al fondo, como en la falla (Bruno 20-dic: «solo admin los numeros»): la venta y lo que nos deja
 * cada opción. Sin costo, ⛔ se muestran.
 */
function NumerosPlegados({ n }: { n: NumerosDevolucion }) {
  const admin = esAdmin(useSesion().perfil)
  const [ver, setVer] = useState(false)
  if (!admin || n.sinCosto.length || n.gana == null) return null
  const tope = Math.max(...n.opciones.map((o) => Math.abs(o.deja)), 1)
  return <>
    <button type="button" className="b" style={{ height: 'auto', alignSelf: 'flex-start' }} aria-expanded={ver} onClick={() => setVer((x) => !x)}><I k={ver ? 'sube' : 'baja'} c="ic16" />{ver ? 'Ocultar costos' : 'Ver costos'}</button>
    {ver && <>
      <div className="fe-numeros" aria-label="La venta en números">
        <Dato t="Pagó" v={plata(n.pagado)} sub="sólo productos" />
        <Dato t="Costo" v={plata(n.costo ?? 0)} />
        <Dato t="Ganancia de la venta" v={plata(n.gana)} tono={n.gana > 0 ? 'ok' : 'ro'} />
        <Dato t="Etiqueta" v={plata(n.etiqueta)} sub={n.etiquetaMedida ? 'la cargada' : 'calculada, sin medir'} />
      </div>
      <div className="fe-salidas" aria-label="Lo que nos deja cada opción">
        <div className="fe-salidas-cab"><span className="lbl">Lo que nos deja cada opción</span><span className="mut">De la mejor a la peor</span></div>
        {n.opciones.map((o, i) => (
          <div key={o.k} className={`fe-salida ${i === 0 ? 'menor' : ''}`} style={o.noVa ? { opacity: 0.55 } : undefined}>
            <div className="fe-salida-t"><b>{o.t}</b>{i === 0 && <span className="pill t-ok">La mejor</span>}{o.noVa && <span className="pill">No va</span>}
              <span className="num" style={{ color: o.deja < 0 ? 'var(--mo-danger-ink, #b42318)' : undefined }}>{o.deja < 0 ? '− ' : '+ '}{plata(Math.abs(o.deja))}</span></div>
            <div className="fe-barra"><i style={{ width: `${Math.max(2, (Math.abs(o.deja) / tope) * 100)}%`, background: o.deja < 0 ? '#f04438' : undefined }} /></div>
            <div className="fe-salida-s"><span>{o.recibe}</span></div>
          </div>))}
        <div className="mut">Lo que vuelve se cuenta a costo. El cupón cuesta la mercadería que se lleva.</div>
      </div>
    </>}
  </>
}

/** El Local carga la solicitud desde la ficha: qué productos. Lo más común es devolver la venta entera ⇒ arranca todo tildado. Hasta 30 días. */
export function NuevaDevolucion({ marca, ventaId, ventaRef, onCerrar, onHecho }: { marca: MarcaErp; ventaId: string; ventaRef: string; onCerrar: () => void; onHecho: Hecho }) {
  const [d, setD] = useState<DatosDevolucion | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [elegidos, setElegidos] = useState<Record<string, boolean>>({})
  const [nota, setNota] = useState('')
  const [laTiene, setLaTiene] = useState(false)
  const [recibio, setRecibio] = useState('')
  const [trabajando, setTrabajando] = useState(false)
  const [ref] = useState(nuevaRef)
  useEffect(() => {
    let vivo = true
    // Bruno 21-dic: «"Seleccionar todo"… lo más común es devolver la venta entera».
    leerDevolucion(marca, ventaId).then((x) => { if (vivo) { setD(x); if (x.confirmar && x.recibida) setRecibio(dia(x.recibida)); setElegidos(Object.fromEntries(x.productos.map((p) => [p.linea_id, true]))) } }, (e: Error) => vivo && setError(e.message))
    return () => { vivo = false }
  }, [marca, ventaId])
  const productos = d?.productos ?? []
  // Un conjunto (la bikini) es UNA fila: se devuelve entero (Bruno 22-dic).
  const filas = productos.filter((p, i) => !p.conjunto || productos.findIndex((x) => x.conjunto?.k === p.conjunto!.k) === i).map((p) => {
    const ps = p.conjunto ? productos.filter((x) => x.conjunto?.k === p.conjunto!.k) : [p], suma = (k: 'pagado' | 'lista') => ps.reduce((s, x) => s + x[k] * x.quedan, 0)
    return { nombre: p.conjunto?.nombre ?? p.nombre, conjunto: !!p.conjunto, ps, pagado: suma('pagado'), lista: suma('lista') }
  })
  const todos = productos.length > 0 && productos.every((p) => elegidos[p.linea_id])
  const lineas = productos.filter((p) => elegidos[p.linea_id])
  // Las opciones las calcula el SERVIDOR (los costos ⛔ viajan a quien no es admin): se piden otra vez si cambia lo elegido.
  const [pedidos, setPedidos] = useState<Record<string, NumerosDevolucion | null>>({})
  const clave = lineas.map((l) => l.linea_id).join(',')
  const todo = !!d && clave === d.productos.map((p) => p.linea_id).join(',')
  useEffect(() => {
    if (!d || !clave || todo || clave in pedidos) return
    let vivo = true
    leerDevolucion(marca, ventaId, clave).then((x) => { if (vivo) setPedidos((p) => ({ ...p, [clave]: x.numeros })) }, () => { if (vivo) setPedidos((p) => ({ ...p, [clave]: null })) })
    return () => { vivo = false }
  }, [d, clave, todo, pedidos, marca, ventaId])
  const n = !d || !clave ? null : todo ? d.numeros : pedidos[clave] ?? null
  // Tienda Nube ⛔ dice cuándo la recibió: lo confirma quien la carga, con el día (Bruno 22-dic). El servidor lo mira de nuevo.
  const pide = !!d?.confirmar && !d.freno
  const cargada = pide && recibio ? recibidaCargada(recibio, { venta: d?.comprada }) : null
  const plazo = plazoDeDevolucion({ recibida: pide ? cargada?.recibida ?? null : d?.recibida ?? null })
  const falta = pide && (!laTiene || !cargada?.recibida || !!plazo.freno)
  const aviso = pide && laTiene ? cargada?.error ?? plazo.freno : null
  const guardar = async () => {
    setTrabajando(true); setError(null)
    try { onHecho('Solicitud guardada: falta enviarle la propuesta.', (await accionDevolucion('devolucion-crear', marca, { ventaId, ref, lineas: lineas.map((l) => l.linea_id), nota: nota.trim() || null, ...(pide ? { recibida: recibio } : {}) })).devolucion) }
    catch (e) { setError((e as Error).message) } finally { setTrabajando(false) }
  }
  return (
    <Dialogo titulo={`Devolución · venta ${ventaRef}`} icono="retorno" ok="Guardar solicitud" traba={!d || !!d.freno || !lineas.length || falta} trabajando={trabajando} error={error} onCerrar={onCerrar} onOk={() => void guardar()}>
      {!d && !error && <div className="mut">Leyendo…</div>}
      {d && <>
        {d.freno && <div className="recalc wa" role="alert">{d.freno}</div>}
        {pide && <>
          <div className="recalc wa" role="alert">Sin fecha de entrega en Tienda Nube.</div>
          <label className="fe-prod" style={{ fontWeight: 600 }}>
            <input type="checkbox" checked={laTiene} onChange={(e) => setLaTiene(e.target.checked)} />
            <span className="nom">Ya la recibió</span></label>
          {laTiene && <div><span className="lbl">La recibió</span>
            <div className="campo"><input type="date" aria-label="La recibió" min={d.comprada ? dia(d.comprada) : undefined} max={dia()} value={recibio} onChange={(e) => setRecibio(e.target.value)} /></div></div>}
          {aviso && <div className="recalc wa" role="alert">{aviso}</div>}
        </>}
        <div className="cuentas">
          {!pide && <div className="r"><span>La recibió</span><span>{d.recibida ? fecha(d.recibida) : '—'}</span></div>}
          {plazo.vence && <div className="r"><span>Se pide hasta</span><span>{fecha(plazo.vence)}</span></div>}
          <div className="r"><span>Pagó con</span><b>{formaDeVuelta(d.medio)}</b></div>
        </div>
        <div><span className="lbl">Qué devuelve</span>
          {filas.length > 1 && <label className="fe-prod" style={{ fontWeight: 600 }}>
            <input type="checkbox" checked={todos} onChange={(e) => setElegidos(Object.fromEntries(productos.map((p) => [p.linea_id, e.target.checked])))} />
            <span className="nom">Seleccionar todos</span></label>}
          {filas.map((f) => (
            <label key={f.ps[0].linea_id} className="fe-prod">
              <input type="checkbox" checked={f.ps.every((p) => elegidos[p.linea_id])} onChange={(e) => setElegidos((x) => ({ ...x, ...Object.fromEntries(f.ps.map((p) => [p.linea_id, e.target.checked])) }))} />
              <span className="nom">{f.nombre}{f.ps.some((p) => p.sale) && <span className="pill t-wa" style={{ marginLeft: 6 }}>Precio promocional</span>}
                {f.conjunto && <small className="mut" style={{ display: 'block', fontWeight: 500 }}>{f.ps.map((p) => p.nombre).join(' + ')}</small>}</span>
              <span className="num">{plata(f.pagado)}{f.lista > f.pagado + 0.5 && <small className="mut" style={{ display: 'block', textDecoration: 'line-through' }}>{plata(f.lista)}</small>}</span>
            </label>))}
        </div>
        {n && <><SinCosto n={n} /><SeOfrece n={n} cupon={n.cupon.monto} /></>}
        <div><span className="lbl">Motivo de la clienta</span><div className="campo"><input autoComplete="off" maxLength={500} aria-label="Motivo de la clienta" value={nota} onChange={(e) => setNota(e.target.value)} /></div></div>
      </>}
    </Dialogo>
  )
}

/** Primero, que se quede el producto con un cupón (Bruno 21-dic). Administración puede cambiar el monto y ve los costos al fondo, como en la falla. */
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
    <Dialogo titulo={`Enviar propuesta · venta ${ventaRef}`} icono="plata" ok="Marcar como enviada" traba={!(c > 0)} trabajando={trabajando} error={error} onCerrar={onCerrar} onOk={() => void guardar()}>
      {pills(d)}
      <SinCosto n={d.numeros} />
      {admin && <div><span className="lbl">Monto del cupón</span>
        <div className="campo monto"><span>$</span><input inputMode="numeric" autoComplete="off" aria-label="Monto del cupón" value={cupon} onChange={(e) => setCupon(e.target.value)} /></div>
        <div className="mut">{d.numeros.cupon.pct}% {delPrecio(d.numeros)}: {plata(d.numeros.cupon.monto)}</div></div>}
      <Mensaje titulo="La propuesta" texto={mensajeDevolucion('propuesta', { nombre, marca: d.marca, cupon: c, monto: d.numeros.pagado, vuelve: d.numeros.vuelve })} />
      <NumerosPlegados n={d.numeros} />
    </Dialogo>
  )
}

/**
 * Lo que eligió: el cupón (lo crea Resorty, como en la falla: creado, la ventana queda abierta con el código y el mensaje) o la plata. Si quiere
 * la plata, el sistema ya dijo si vuelve; sin costo cargado, lo dice Administración acá (como el «¿vuelve?» de la falla).
 */
export function RespuestaDevolucion({ d, ventaRef, onCerrar, onHecho }: { d: Devolucion; ventaRef: string; onCerrar: () => void; onHecho: Hecho }) {
  const nombre = useContext(ClientaFalla)
  const admin = esAdmin(useSesion().perfil)
  const ofrecido = cuponOfrecido(d) as number
  const [r, setR] = useState<'cupon' | 'plata' | null>(null)
  const [monto, setMonto] = useState(String(ofrecido))
  const [vuelve, setVuelve] = useState<boolean | null>(d.numeros.vuelve)
  const [creado, setCreado] = useState<Devolucion | null>(null)
  const [trabajando, setTrabajando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [ref] = useState(nuevaRef)
  const m = leer(monto)
  const decide = d.numeros.vuelve == null
  const traba = !r || (r === 'cupon' && !(m > 0)) || (r === 'plata' && vuelve == null)
  const guardar = async () => {
    setTrabajando(true); setError(null)
    try {
      const x = (await accionDevolucion('devolucion-responder', marcaDe(d), { id: d.id, ref, respuesta: r, monto: r === 'cupon' ? m : null, ...(decide && r === 'plata' ? { vuelve } : {}) })).devolucion
      if (r === 'cupon' && x.cupon?.codigo) return setCreado(x)
      onHecho(vuelve ? 'Quiere la plata: falta la etiqueta.' : `Quiere la plata: ${ESTADOS_DEVOLUCION.pendiente}.`, x)
    } catch (e) { setError((e as Error).message) } finally { setTrabajando(false) }
  }
  if (creado?.cupon) return (
    <Dialogo titulo={`Cupón creado · venta ${ventaRef}`} icono="plata" ok="Cerrar" sinCancelar traba={false} trabajando={false} error={null} onCerrar={() => onHecho('Cupón creado.', creado)} onOk={() => onHecho('Cupón creado.', creado)}>
      <div><span className="lbl">Código</span><div className="campo"><input readOnly aria-label="Código del cupón" value={creado.cupon.codigo} /></div>
        <div className="mut">{plata(creado.cupon.monto)} · un uso · vence el {fecha(creado.cupon.vence)} · sin envío</div></div>
      <Mensaje titulo="Mensaje para la clienta" texto={mensajeDevolucion('cupon', { nombre, marca: d.marca, monto: creado.cupon.monto, codigo: creado.cupon.codigo, vence: fecha(creado.cupon.vence) })} />
    </Dialogo>
  )
  return (
    <Dialogo titulo={`Cargar respuesta · venta ${ventaRef}`} icono="plata" ok={r === 'cupon' ? 'Crear cupón' : 'Guardar'} traba={traba} trabajando={trabajando} error={error} onCerrar={onCerrar} onOk={() => void guardar()}>
      {pills(d)}
      <div><span className="lbl">Respuesta</span>
        <Tiles op={[['cupon', RESPUESTAS_DEVOLUCION.cupon, 'regalo', 'ok', plata(ofrecido)], ['plata', RESPUESTAS_DEVOLUCION.plata, 'billete', 'in', plata(d.numeros.pagado)]]} valor={r} poner={setR} /></div>
      {r === 'cupon' && <div><span className="lbl">Monto del cupón</span>
        <div className="campo monto"><span>$</span><input inputMode="numeric" autoComplete="off" aria-label="Monto del cupón" readOnly={!admin} value={monto} onChange={(e) => setMonto(e.target.value)} /></div>
        <div className="mut">Un uso · un año · sin envío. El producto no vuelve.</div></div>}
      {r === 'plata' && decide && <div><span className="lbl">¿Vuelve el producto?</span>
        {admin ? <Tiles op={[['si', 'Vuelve', 'retorno', 'in'], ['no', 'No vuelve', 'casa', 'wa']]} valor={vuelve == null ? null : vuelve ? 'si' : 'no'} poner={(k) => setVuelve(k === 'si')} />
          : <div className="recalc wa">Sin costo cargado: lo dice Administración.</div>}</div>}
      {r === 'plata' && vuelve === true && <>
        <div className="recalc"><b>Vuelve.</b> Sigue el Local con la etiqueta de Correo Argentino.</div>
        <Mensaje titulo="Mensaje para la clienta" texto={mensajeDevolucion('como', { nombre, marca: d.marca, monto: d.numeros.pagado })} />
      </>}
      {r === 'plata' && vuelve === false && <>
        <div className="recalc wa"><b>No vuelve:</b> {decide ? 'lo dijo Administración.' : d.numeros.por} Queda {ESTADOS_DEVOLUCION.pendiente}.</div>
        <Mensaje titulo="Mensaje para la clienta" texto={mensajeDevolucion('queda', { nombre, marca: d.marca, monto: d.numeros.pagado })} />
      </>}
      {r === 'plata' && <div className="mut">Esto queda anotado: la devolución de la plata se hace por afuera.</div>}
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
    try { onHecho(via === 'local' ? 'A recibir en el local.' : 'Etiqueta guardada: A recibir.', (await accionDevolucion('devolucion-etiqueta', marcaDe(d), { id: d.id, ref, via, codigo: conEtiqueta ? codigo.trim() : null, costo: conEtiqueta ? leer(costo) : null })).devolucion) }
    catch (e) { setError((e as Error).message) } finally { setTrabajando(false) }
  }
  return (
    <Dialogo titulo={`Etiqueta · venta ${ventaRef}`} icono="etiqueta" ok="Guardar" traba={!via || (conEtiqueta && (!codigo.trim() || !(leer(costo) > 0)))} trabajando={trabajando} error={error} onCerrar={onCerrar} onOk={() => void guardar()}>
      {pills(d)}
      <div><span className="lbl">Por dónde vuelve</span>
        <Tiles cols="tres" op={[['correo', VIAS.correo, 'camion', 'in', 'sucursal a sucursal'], ['andreani', VIAS.andreani, 'camion', 'wa', 'si no hay Correo'], ['local', VIAS.local, 'tienda', 'ok']]} valor={via} poner={setVia} /></div>
      {conEtiqueta && <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,2fr) minmax(0,1fr)', gap: 12 }}>
        <div><span className="lbl">Código de seguimiento</span><div className="campo"><input autoComplete="off" aria-label="Código de seguimiento" placeholder={via === 'correo' ? 'HC-000000000-AR' : ''} value={codigo} onChange={(e) => setCodigo(e.target.value.toUpperCase())} /></div></div>
        <div><span className="lbl">Costo de la etiqueta</span><div className="campo monto"><span>$</span><input inputMode="numeric" autoComplete="off" aria-label="Costo de la etiqueta" value={costo} onChange={(e) => setCosto(e.target.value)} /></div></div>
      </div>}
      {via && <Mensaje titulo="Mensaje para la clienta" texto={mensajeDevolucion(via === 'local' ? 'local' : 'vuelve', { nombre, marca: d.marca, monto: d.numeros.pagado, via, codigo: codigo.trim() || null })} />}
    </Dialogo>
  )
}

/**
 * Recibe y revisa el Local o el Depósito, donde llegue, como el «Recibir» del redespacho: dónde llegó, cómo llegó y el movimiento de stock.
 * Usado o dañado: elige quien recibe. Con falla: Administración.
 */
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
  const unidades = d.lineas.reduce((s, l) => s + l.cantidad, 0)
  const guardar = async () => {
    setTrabajando(true); setError(null)
    try {
      const x = (await accionDevolucion('devolucion-recibir', marcaDe(d), { id: d.id, ref, donde, como, decision, monto: decision === 'parte' ? leer(monto) : null, nota: nota.trim() || null })).devolucion
      onHecho(como === 'falla' ? 'Recibido con falla: pasa a Administración.' : decision === 'reenviar' ? 'Recibido: falta reenviarlo.' : `Recibido en ${DONDE[donde!]}: ${ESTADOS_DEVOLUCION.pendiente}.`, x)
    } catch (e) { setError((e as Error).message) } finally { setTrabajando(false) }
  }
  return (
    <Dialogo titulo={`¿Recibir lo que volvió de la venta ${ventaRef}?`} icono="retorno" ok="Recibir" traba={traba} trabajando={trabajando} error={error} onCerrar={onCerrar} onOk={() => void guardar()}>
      {pills(d, 't-ne')}
      <div><span className="lbl">Llegó a</span><Tiles op={[['local', DONDE.local, 'tienda', 'vi'], ['deposito', DONDE.deposito, 'caja', 'vi']]} valor={donde} poner={setDonde} /></div>
      <div><span className="lbl">¿Cómo llegó?</span>
        <Tiles cols="tres" op={[['bien', COMO_LLEGO.bien, 'check', 'ok'], ['usado', COMO_LLEGO.usado, 'ajuste', 'wa'], ['falla', COMO_LLEGO.falla, 'x', 'ro']]} valor={como} poner={(k) => { setComo(k); setDecision(null) }} /></div>
      {como === 'usado' && <div><span className="lbl">Qué se hace</span>
        <Tiles cols="tres" op={[['reenviar', DECISION_USADO.reenviar, 'camion', 'in'], ['parte', DECISION_USADO.parte, 'billete', 'wa'], ['todo', DECISION_USADO.todo, 'billete', 'ok']]} valor={decision} poner={setDecision} />
        {decision === 'parte' && <div className="campo monto" style={{ marginTop: 8 }}><span>$</span><input autoFocus inputMode="numeric" autoComplete="off" aria-label="Monto a devolver" placeholder={`menos de ${plata(d.numeros.pagado)}`} value={monto} onChange={(e) => setMonto(e.target.value)} /></div>}</div>}
      {como === 'falla' && <div className="recalc wa">Pasa a Administración: en general no termina en devolución, pero a veces sí.</div>}
      {como && como !== 'bien' && <div><span className="lbl">Qué tiene</span><div className="campo"><input autoComplete="off" maxLength={500} aria-label="Qué tiene" value={nota} onChange={(e) => setNota(e.target.value)} /></div></div>}
      {donde && como && <div className="cuentas">
        <div className="r"><span style={{ color: 'var(--mo-mut)' }}>{DONDE[donde]}</span><span>{como === 'bien' ? `Físico + ${unidades} · Disponible` : decision === 'reenviar' ? 'Sin movimiento de stock' : 'Ajuste de stock · Con falla'}</span></div>
        {como === 'bien' && <div className="r"><span style={{ color: 'var(--mo-mut)' }}>Después</span><span>{ESTADOS_DEVOLUCION.pendiente}: {plata(d.numeros.pagado)}</span></div>}
      </div>}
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
    try { onHecho(decision === 'reenviar' ? 'Falta reenviarlo.' : `${ESTADOS_DEVOLUCION.pendiente}.`, (await accionDevolucion('devolucion-revisar', marcaDe(d), { id: d.id, ref, decision, monto: decision === 'parte' ? leer(monto) : null })).devolucion) }
    catch (e) { setError((e as Error).message) } finally { setTrabajando(false) }
  }
  return (
    <Dialogo titulo={`Revisar devolución · venta ${ventaRef}`} icono="cambio" ok="Guardar" traba={!decision || (decision === 'parte' && !(leer(monto) > 0))} trabajando={trabajando} error={error} onCerrar={onCerrar} onOk={() => void guardar()}>
      {pills(d, 't-wa')}
      {d.recibido?.nota && <div className="mut">«{d.recibido.nota}» · recibido en {DONDE[d.recibido.donde]}</div>}
      <Tiles cols="tres" op={[['reenviar', DECISION_USADO.reenviar, 'camion', 'in'], ['parte', DECISION_USADO.parte, 'billete', 'wa'], ['todo', DECISION_USADO.todo, 'billete', 'ok']]} valor={decision} poner={setDecision} />
      {decision === 'parte' && <div className="campo monto"><span>$</span><input autoFocus inputMode="numeric" autoComplete="off" aria-label="Monto a devolver" value={monto} onChange={(e) => setMonto(e.target.value)} /></div>}
    </Dialogo>
  )
}

/**
 * «Reenviar sin devolver»: el producto sigue en el Local o el Depósito hasta que sale (Correo o Andreani, con código y costo) o la clienta lo
 * retira. Recién ahí se cierra (Bruno 22-dic).
 */
export function ReenviarDevolucion({ d, ventaRef, onCerrar, onHecho }: { d: Devolucion; ventaRef: string; onCerrar: () => void; onHecho: Hecho }) {
  const nombre = useContext(ClientaFalla)
  const [via, setVia] = useState<'correo' | 'andreani' | 'local' | null>(null)
  const [codigo, setCodigo] = useState('')
  const [costo, setCosto] = useState('')
  const [trabajando, setTrabajando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [ref] = useState(nuevaRef)
  const conEnvio = via === 'correo' || via === 'andreani'
  const guardar = async () => {
    setTrabajando(true); setError(null)
    try { onHecho('Reenviado.', (await accionDevolucion('devolucion-reenviar', marcaDe(d), { id: d.id, ref, via, codigo: conEnvio ? codigo.trim() : null, costo: conEnvio ? leer(costo) : null })).devolucion) }
    catch (e) { setError((e as Error).message) } finally { setTrabajando(false) }
  }
  return (
    <Dialogo titulo={`Reenviar · venta ${ventaRef}`} icono="camion" ok="Guardar" traba={!via || (conEnvio && (!codigo.trim() || !(leer(costo) > 0)))} trabajando={trabajando} error={error} onCerrar={onCerrar} onOk={() => void guardar()}>
      {pills(d)}
      {d.recibido && <div className="mut">Está en {DONDE[d.recibido.donde]}{d.recibido.nota ? ` · «${d.recibido.nota}»` : ''}</div>}
      <Tiles cols="tres" op={[['correo', VIAS_REENVIO.correo, 'camion', 'in'], ['andreani', VIAS_REENVIO.andreani, 'camion', 'wa'], ['local', VIAS_REENVIO.local, 'tienda', 'ok']]} valor={via} poner={setVia} />
      {conEnvio && <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,2fr) minmax(0,1fr)', gap: 12 }}>
        <div><span className="lbl">Código de seguimiento</span><div className="campo"><input autoComplete="off" aria-label="Código de seguimiento" value={codigo} onChange={(e) => setCodigo(e.target.value.toUpperCase())} /></div></div>
        <div><span className="lbl">Costo del envío</span><div className="campo monto"><span>$</span><input inputMode="numeric" autoComplete="off" aria-label="Costo del envío" value={costo} onChange={(e) => setCosto(e.target.value)} /></div></div>
      </div>}
      {via && <Mensaje titulo="Mensaje para la clienta" texto={mensajeDevolucion('reenvio', { nombre, marca: d.marca, via, codigo: codigo.trim() || null })} />}
    </Dialogo>
  )
}

/**
 * La plata ya se devolvió (por afuera, con la misma forma de pago, sólo lo de los productos): la MISMA ventana que «Completar devolución» de la
 * falla (Bruno 21-dic: «devolucion completada o devolucion parcial completada»); cuál de las dos sale del monto (Bruno 22-dic). Cierra la tarea de la Agenda.
 */
export function CompletarDevolucionV({ d, ventaRef, onCerrar, onHecho }: { d: Devolucion; ventaRef: string; onCerrar: () => void; onHecho: Hecho }) {
  const nombre = useContext(ClientaFalla)
  const [monto, setMonto] = useState(String(montoADevolver(d)))
  const [forma, setForma] = useState<string | null>(formaDeVuelta(d.medio))
  const [nota, setNota] = useState('')
  const [trabajando, setTrabajando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [ref] = useState(nuevaRef)
  const m = leer(monto), tipo = tipoPorMonto(d, m) as 'completa' | 'parcial'
  const guardar = async () => {
    setTrabajando(true); setError(null)
    try { onHecho(`${DEVOLUCIONES[tipo]}.`, (await accionDevolucion('devolucion-devuelta', marcaDe(d), { id: d.id, ref, monto: m, forma, nota: nota.trim() || null })).devolucion) }
    catch (e) { setError((e as Error).message) } finally { setTrabajando(false) }
  }
  return (
    <Dialogo titulo={`Completar devolución · venta ${ventaRef}`} icono="plata" ok="Guardar" traba={!(m > 0) || !forma} trabajando={trabajando} error={error} onCerrar={onCerrar} onOk={() => void guardar()}>
      {pills(d)}
      <div><span className="lbl">Monto devuelto</span>
        <div className="campo monto"><span>$</span><input inputMode="numeric" autoComplete="off" aria-label="Monto devuelto" value={monto} onChange={(e) => setMonto(e.target.value)} /></div>
        {m > 0 && <div className="adx" aria-live="polite"><span className={`pill ${tipo === 'completa' ? 't-ok' : 't-wa'}`}>{DEVOLUCIONES[tipo]} · {plata(m)} de {plata(d.numeros.pagado)}</span></div>}</div>
      <div><span className="lbl">Forma de pago</span>
        <div className="tiles dos">{FORMAS_DEVOLUCION.map((k) => (
          <button key={k} type="button" className={`tile bajo ${forma === k ? 'on' : ''}`} aria-pressed={forma === k} onClick={() => setForma(k)}><span>{k}</span></button>))}</div></div>
      <div><span className="lbl">Nota</span><div className="campo"><input autoComplete="off" maxLength={500} aria-label="Nota" value={nota} onChange={(e) => setNota(e.target.value)} /></div></div>
      {m > 0 && <Mensaje titulo="Mensaje para la clienta" texto={mensajeDevolucion('devuelta', { nombre, marca: d.marca, monto: m })} />}
    </Dialogo>
  )
}

type Paso = { k: string; t: string; ok: boolean; abre?: string | null; pide?: string }
/** En la ficha: la devolución con sus pasos, como la falla y el redespacho (se toca el paso que falta; Cancelar arriba a la derecha). */
export function TarjetaDevolucion({ d, puede, abrir, onCancelar }: { d: Devolucion; puede: (verbo: string) => boolean; abrir: (que: VentanaDev) => void; onCancelar: (() => void) | null }) {
  const pasos = pasosDevolucion(d) as Paso[]
  const ahora = pasos.findIndex((p) => !p.ok)
  const titulo = d.estado === 'cupon' ? 'Devolución · Cupón emitido' : d.estado === 'devuelta' ? `Devolución · ${DEVOLUCIONES[(d.devuelto?.tipo ?? tipoDevolucionDev(d)) as 'completa' | 'parcial']}` : d.estado === 'cancelada' ? 'Devolución cancelada' : d.estado === 'reenviada' ? 'Devolución · Reenviado sin devolver' : 'Devolución'
  const v = vuelveDev(d)
  const dato = [plata(d.numeros.pagado), d.respuesta === 'plata' ? (v ? (d.via ? VIAS[d.via] : 'Vuelve') : v === false ? 'No vuelve' : null) : null, d.seguimiento, d.nota && `«${d.nota}»`].filter(Boolean).join(' · ')
  const dias = diasEsperandoDev(d) as number
  return (
    <section className="seg-c" aria-label="Devolución">
      <div className="top"><Cu k="retorno" tono="in" tam="s" /><div style={{ minWidth: 0 }}><b>{titulo}</b><div className="w">{dato}</div></div>
        {onCancelar && cancelaDevolucion(d) && <button type="button" className="b" style={{ marginLeft: 'auto' }} onClick={onCancelar}><I k="x" c="ic16" />Cancelar devolución</button>}</div>
      <div className="trk">{pasos.map((p, i) => {
        const clase = `paso ${p.ok ? 'ya' : i === ahora ? 'ahora' : ''}`, dentro = <><span className="o">{p.ok ? <I k="check" c="ic14" /> : i + 1}</span>{p.t}</>
        return <span key={p.k} style={{ display: 'contents' }}>{i > 0 && <span className="flecha"><I k="flecha" c="ic14" /></span>}
          {p.abre && p.pide && puede(p.pide) ? <button type="button" className={`${clase} toca`} onClick={() => abrir(p.abre as VentanaDev)}>{dentro}</button> : <span className={clase}>{dentro}</span>}</span>
      })}</div>
      <div className="adx">{d.lineas.map((l) => <span key={l.linea_id} className="pill t-in">{l.cantidad > 1 ? `${l.nombre} × ${l.cantidad}` : l.nombre}</span>)}
        {d.estado === 'vuelve' && <span className="pill t-in"><I k="reloj" />{dias ? `A recibir · ${dias === 1 ? '1 día' : `${dias} días`}` : 'A recibir'}</span>}
        {d.recibido && <span className={`pill ${d.recibido.como === 'bien' ? 't-ok' : 't-wa'}`}><I k="check" />Recibido · {DONDE[d.recibido.donde]} · {COMO_LLEGO[d.recibido.como]}</span>}
        {d.recibido?.reenvio && <span className="pill t-ok"><I k="check" />{[VIAS_REENVIO[d.recibido.reenvio.via], d.recibido.reenvio.codigo].filter(Boolean).join(' · ')}</span>}
        {d.cupon && <span className="pill t-ok"><I k="plata" />Cupón {d.cupon.codigo} · {plata(d.cupon.monto)}</span>}
      </div>
      {d.numeros.sinCosto.length > 0 && !CERRADAS_DEVOLUCION.includes(d.estado) && !d.respuesta && <SinCosto n={d.numeros} />}
      {d.estado === 'pendiente' && <div className="mut">Le aparece a Administración en el panel de Posventa y como tarea en la Agenda.</div>}
    </section>
  )
}

/** Las ventanas de una devolución abierta, en un lugar (la ficha las monta). */
export function VentanasDevolucion({ que, d, ventaRef, onCerrar, onHecho }: { que: VentanaDev; d: Devolucion; ventaRef: string; onCerrar: () => void; onHecho: Hecho }) {
  const p = { d, ventaRef, onCerrar, onHecho }
  return { propuesta: <PropuestaDevolucion {...p} />, respuesta: <RespuestaDevolucion {...p} />, etiqueta: <EtiquetaDevolucion {...p} />, recibir: <RecibirDevolucion {...p} />, revisar: <RevisarDevolucion {...p} />, reenviar: <ReenviarDevolucion {...p} />, devolver: <CompletarDevolucionV {...p} /> }[que]
}
