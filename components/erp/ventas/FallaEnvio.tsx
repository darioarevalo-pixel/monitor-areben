'use client'
/**
 * LA FALLA DE UNA CLIENTA, CON ENVÍO (Bruno 18/19/20-dic-2026, Tablero 2557 parte 6; árbol https://claude.ai/artifact/LZUyrgZx4sM1Cu4sBVz5gL).
 * Las ventanas de la ficha de la venta:
 *   · `RegistrarFalla`  el Local: qué producto, la FOTO (obligatoria) y una nota. Queda «Por revisar».
 *   · `RevisarFalla`    Administración: acepta (con el motivo de la falla y si se puede usar) o rechaza con motivo.
 *   · `ResponderFalla`  la oferta, con sus números y el mensaje para copiar; se anota qué eligió la clienta.
 *   · `CompletarDevolucion` Administración: la plata elegida ya se devolvió (por afuera). Bruno 21-dic, sql/125.
 *   · `TarjetaFalla`    en la ficha, con sus pasos.
 * Abierta al equipo desde el 21-dic (`veFallaEnvio`). ⛔ cobra, ⛔ mueve stock, ⛔ manda mensajes: se COPIAN.
 */
import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import { accionFallaEnvio, leerFallaEnvio, type DatosFallaEnvio, type FallaEnvio, type MarcaErp } from '@/lib/erp/cliente'
import { DEVOLUCIONES, FORMAS_DEVOLUCION, fechaVenceCupon, RESPUESTAS, USOS, cancelaFalla, cuantasFalla, montoADevolver, tipoDevolucionDe, cosaDe, entregaDeFalla, entregaTexto, mensajeDeOferta, mensajeFalla, mensajeGuardado, motivosDe, motivoTexto, pasosFalla, respuestasDe, unidadesDeFalla } from '@/lib/erp/falla-envio.core.js'
import { plata } from '@/lib/erp/ventas-lista.core.js'
import { esAdmin } from '@/lib/permisos.core.js'
import { useSesion } from '@/components/SesionProvider'
import { gananciaDe } from '@/motor/venta/falla-envio.core.mjs'
import { imgAThumb, subirBlob } from '@/lib/imagenes'
import { Cu, I } from './CambiarProductoTN'
import { Dialogo } from './DiferenciaVenta'

const nuevaRef = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`)
const MAX_FOTOS = 6
const fecha = (x?: string | null) => (x ? new Date(x).toLocaleDateString('es-AR', { day: 'numeric', month: 'numeric', year: 'numeric' }) : '—')

/** El mensaje para la clienta, con su botón de copiar. ⛔ se manda solo. */
export function Mensaje({ titulo, texto }: { titulo: string; texto: string }) {
  const [copiado, setCopiado] = useState(false)
  return (
    <div className="fe-msg">
      <div className="fe-msg-cab"><span className="lbl">{titulo}</span>
        <button type="button" className="b" onClick={() => { void navigator.clipboard?.writeText(texto).then(() => { setCopiado(true); setTimeout(() => setCopiado(false), 1500) }) }}>
          <I k={copiado ? 'check' : 'copiar'} c="ic16" />{copiado ? 'Copiado' : 'Copiar'}</button></div>
      <blockquote>{texto}</blockquote>
    </div>
  )
}

/** Las fotos de la falla: tocando una se amplía (Bruno 20-dic). */
function Fotos({ urls }: { urls: string[] }) {
  const [grande, setGrande] = useState<string | null>(null)
  useEffect(() => {
    if (!grande) return
    const k = (ev: KeyboardEvent) => { if (ev.key === 'Escape') { ev.stopPropagation(); setGrande(null) } }
    window.addEventListener('keydown', k, true)
    return () => window.removeEventListener('keydown', k, true)
  }, [grande])
  return <>
    <div className="fe-fotos">{urls.map((u, i) => <button key={u} type="button" aria-label={`Ampliar la foto ${i + 1}`} onClick={() => setGrande(u)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={u} alt="Foto de la falla" /></button>)}</div>
    {grande && <div className="fe-grande" role="dialog" aria-label="Foto de la falla" onClick={() => setGrande(null)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={grande} alt="Foto de la falla" />
      <button type="button" className="b" onClick={() => setGrande(null)}><I k="x" c="ic16" />Cerrar</button>
    </div>}
  </>
}

/** Subir fotos al Blob (prefijo `fallas`). */
function useSubirFotos(setError: (e: string) => void) {
  const [fotos, setFotos] = useState<string[]>([])
  const [subiendo, setSubiendo] = useState(0)
  const subir = (files: FileList | null) => {
    for (const file of Array.from(files ?? []).slice(0, MAX_FOTOS - fotos.length)) {
      setSubiendo((n) => n + 1)
      imgAThumb(file, (dataUrl) => {
        subirBlob(dataUrl, 'fallas').then((url) => setFotos((f) => [...f, url]), () => setError('No se pudo subir la foto.')).finally(() => setSubiendo((n) => n - 1))
      }, 1280, (msg) => { setError(msg); setSubiendo((n) => n - 1) })
    }
  }
  return { fotos, subiendo, subir }
}
const SubirFotos = ({ fotos, subiendo, subir }: ReturnType<typeof useSubirFotos>) => <>
  {fotos.length > 0 && <Fotos urls={fotos} />}
  {fotos.length < MAX_FOTOS && <label className="b fe-subir"><I k="camara" c="ic16" />{subiendo ? `Subiendo ${subiendo}…` : fotos.length ? 'Subir otra foto' : 'Subir foto'}
    <input type="file" accept="image/*" multiple hidden onChange={(e) => { subir(e.target.files); e.target.value = '' }} /></label>}
</>

/** El Local la carga: el producto, la foto y una nota. Una venta online entregada, hasta 6 meses. */
export function RegistrarFalla({ marca, ventaId, ventaRef, onCerrar, onHecho }: { marca: MarcaErp; ventaId: string; ventaRef: string; onCerrar: () => void; onHecho: (aviso: string, f: FallaEnvio) => void }) {
  const nombre = useContext(ClientaFalla)
  const [d, setD] = useState<DatosFallaEnvio | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [elegidos, setElegidos] = useState<Record<string, number>>({})
  const sf = useSubirFotos(setError), { fotos, subiendo } = sf
  const [nota, setNota] = useState('')
  const [trabajando, setTrabajando] = useState(false)
  const [ref] = useState(nuevaRef)
  useEffect(() => {
    let vivo = true
    leerFallaEnvio(marca, ventaId).then((x) => { if (vivo) { setD(x); if (x.productos.length === 1) setElegidos({ [x.productos[0].linea_id]: 1 }) } }, (e: Error) => vivo && setError(e.message))
    return () => { vivo = false }
  }, [marca, ventaId])
  const lineas = Object.entries(elegidos).filter(([, n]) => n > 0).map(([lineaId, cantidad]) => ({ lineaId, cantidad }))
  const traba = !d || !!d.freno || !lineas.length || subiendo > 0
  const guardar = async () => {
    setTrabajando(true); setError(null)
    try {
      const r = await accionFallaEnvio('falla-registrar', marca, { ventaId, ref, fotos, nota: nota.trim() || null, lineas })
      onHecho(fotos.length ? 'Falla registrada: la revisa Administración.' : 'Falla registrada: falta la foto.', r.falla)
    } catch (e) { setError((e as Error).message) } finally { setTrabajando(false) }
  }
  return (
    <Dialogo titulo={`Registrar falla · venta ${ventaRef}`} icono="cambio" ok="Registrar falla" traba={traba} trabajando={trabajando} error={error} onCerrar={onCerrar} onOk={() => void guardar()}>
      {!d && !error && <div className="mut">Leyendo…</div>}
      {d && <>
        {d.freno && <div className="recalc wa" role="alert">{d.freno}</div>}
        <div className="cuentas">
          <div className="r"><span>Entrega</span><b>{entregaTexto(d.entrega, d.provincia)}</b></div>
          <div className="r"><span>Entregado</span><span>{d.entregada ? fecha(d.entregada) : d.aviso ?? '—'}</span></div>
          {d.vence && <div className="r"><span>Se registra hasta</span><span>{fecha(d.vence)}</span></div>}
        </div>
        <div><span className="lbl">Producto con falla</span>
          {d.productos.map((p) => { const n = elegidos[p.linea_id] ?? 0; return (
            <label key={p.linea_id} className="fe-prod">
              <input type="checkbox" checked={n > 0} onChange={(e) => setElegidos((x) => ({ ...x, [p.linea_id]: e.target.checked ? 1 : 0 }))} />
              <span className="nom">{p.nombre}</span><span className="num">{plata(p.precio)}</span>
              {p.quedan > 1 && n > 0 && <select aria-label={`Cuántas de ${p.nombre}`} value={n} onChange={(e) => setElegidos((x) => ({ ...x, [p.linea_id]: Number(e.target.value) }))}>
                {Array.from({ length: p.quedan }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</select>}
            </label>) })}
          {!d.productos.length && <div className="mut">No queda ningún producto para registrar.</div>}
        </div>
        <div><span className="lbl">Foto de la falla</span>
          <SubirFotos {...sf} />
        </div>
        <div><span className="lbl">Nota</span><div className="campo"><input autoComplete="off" maxLength={1000} aria-label="Nota" value={nota} onChange={(e) => setNota(e.target.value)} /></div></div>
        {/* Con foto, el de recibido; sin foto, el que la pide (Bruno 20-dic: «sino si se tiene la foto, se carga, y el mensaje cambia»). */}
        <Mensaje titulo="Mensaje para la clienta" texto={mensajeFalla(fotos.length ? 'recibido' : 'foto', { nombre, marca: d.venta.marca, unidades: lineas.reduce((t, l) => t + l.cantidad, 0) })} />
      </>}
    </Dialogo>
  )
}

/** Un número grande con su nombre: lo que mira Administración de un vistazo. */
export const Dato = ({ t, v, sub, tono }: { t: string; v: string; sub?: string; tono?: 'ok' | 'ro' }) => (
  <div className={`fe-dato ${tono ?? ''}`}><span>{t}</span><b className="num">{v}</b>{sub && <small>{sub}</small>}</div>
)

/**
 * La venta en números, para decidir (sólo Administración: Bruno 20-dic, «lo tiene que ver solo el admin»). Todo sobre el producto con falla.
 * Palabras: «Envío» es lo que pagó la clienta y «Costo de envío» lo que nos cuesta (AREBEN-COMUN §5). La ganancia resta la comisión real, lo de
 * Tienda Nube y lo que dejó el envío (`gananciaDe`); ⛔ impuestos.
 */
const VentaEnNumeros = ({ f }: { f: FallaEnvio }) => {
  const pagado = f.lineas.reduce((s, l) => s + l.pagado * l.cantidad, 0), costo = f.lineas.reduce((s, l) => s + (l.costo ?? 0) * l.cantidad, 0)
  const local = f.entrega === 'local', envio = Number(f.detalle?.envio ?? 0), costoEnvio = Number(f.detalle?.envio_costo ?? 0)
  const ganancia = gananciaDe({ pagado, costo, envio, envioCosto: costoEnvio, local, cobro: f.detalle?.cobro ?? null })
  return (
    <div className="fe-numeros" aria-label="La venta en números">
      <Dato t="Pagó" v={plata(pagado)} />
      <Dato t="Costo" v={costo > 0 ? plata(costo) : 'Sin costo'} />
      <Dato t="Ganancia de la venta" v={plata(ganancia)} tono={ganancia > 0 ? 'ok' : 'ro'} />
      <Dato t="Envío" v={local ? '—' : plata(envio)} sub={local ? 'Retiro en el local' : entregaDeFalla(f)} />
      {!local && costoEnvio > 0 && <Dato t="Costo de envío" v={plata(costoEnvio)} />}
    </div>
  )
}

/** Administración: acepta (y dice si se puede usar) o rechaza con motivo. */
export function RevisarFalla({ f, ventaRef, onCerrar, onHecho }: { f: FallaEnvio; ventaRef: string; onCerrar: () => void; onHecho: (aviso: string, f: FallaEnvio) => void }) {
  const nombre = useContext(ClientaFalla)
  const [decision, setDecision] = useState<'aceptar' | 'rechazar' | null>(null)
  const [uso, setUso] = useState<'se_usa' | 'no_se_usa' | null>(null)
  const [motivoFalla, setMotivoFalla] = useState<string | null>(null)
  const [motivoTextoFalla, setMotivoTextoFalla] = useState('')
  const [motivo, setMotivo] = useState('')
  /** Zattia y Stunned: si el producto vuelve cuando se manda otro (Bruno 19-dic: lo define Administración). BDI ⛔ vuelve. */
  const [vuelve, setVuelve] = useState<boolean | null>(null)
  const pide = f.marca !== 'bdi'
  const motivos = motivosDe(f.marca) as Record<string, string>
  const verNumeros = esAdmin(useSesion().perfil)
  const [trabajando, setTrabajando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [ref] = useState(nuevaRef)
  const traba = !decision || (decision === 'aceptar' ? !uso || !motivoFalla || (motivoFalla === 'otro' && !motivoTextoFalla.trim()) || (pide && vuelve == null) : !motivo.trim())
  const guardar = async () => {
    setTrabajando(true); setError(null)
    try {
      const r = await accionFallaEnvio('falla-revisar', f.marca === 'stunned' ? 'zattia' : (f.marca as MarcaErp), { id: f.id, ref, decision, uso, motivoFalla, motivoTexto: motivoTextoFalla.trim() || null, motivo: motivo.trim() || null, ...(pide ? { vuelve } : {}) })
      onHecho(decision === 'aceptar' ? 'Falla aceptada.' : 'Falla rechazada.', r.falla)
    } catch (e) { setError((e as Error).message) } finally { setTrabajando(false) }
  }
  return (
    <Dialogo titulo={`Revisar falla · venta ${ventaRef}`} icono="cambio" ok={decision === 'rechazar' ? 'Rechazar' : 'Aceptar'} traba={traba} trabajando={trabajando} error={error} onCerrar={onCerrar} onOk={() => void guardar()}>
      <Fotos urls={f.fotos} />
      <div className="adx">{f.lineas.map((l) => <span key={l.n} className="pill t-wa">{l.cantidad > 1 ? `${l.nombre} × ${l.cantidad}` : l.nombre}</span>)}</div>
      {f.nota && <div className="mut">«{f.nota}» · {f.usuario}</div>}
      {verNumeros && <VentaEnNumeros f={f} />}
      <div className="tiles dos">
        <button type="button" className={`tile bajo ${decision === 'aceptar' ? 'on' : ''}`} aria-pressed={decision === 'aceptar'} onClick={() => setDecision('aceptar')}><Cu k="check" tono="ok" tam="s" />Aceptar</button>
        <button type="button" className={`tile bajo ${decision === 'rechazar' ? 'on' : ''}`} aria-pressed={decision === 'rechazar'} onClick={() => setDecision('rechazar')}><Cu k="x" tono="ro" tam="s" />Rechazar</button>
      </div>
      {/* Bruno 20-dic: «cuando se verifica la falla, habria que tener un boton de motivo de falla, asi podes ver los motivos mas comunes». */}
      {decision === 'aceptar' && <div><span className="lbl">Motivo</span>
        <div className="tiles tres">{Object.entries(motivos).map(([k, t]) => (
          <button key={k} type="button" className={`tile bajo ${motivoFalla === k ? 'on' : ''}`} aria-pressed={motivoFalla === k} onClick={() => setMotivoFalla(k)}>{t}</button>))}</div>
        {motivoFalla === 'otro' && <div className="campo" style={{ marginTop: 8 }}><input autoFocus autoComplete="off" maxLength={120} aria-label="Cuál es el motivo" placeholder="Cuál es el motivo" value={motivoTextoFalla} onChange={(e) => setMotivoTextoFalla(e.target.value)} /></div>}</div>}
      {decision === 'aceptar' && <div><span className="lbl">¿Se puede usar?</span>
        <div className="tiles dos">{(['se_usa', 'no_se_usa'] as const).map((k) => (
          <button key={k} type="button" className={`tile bajo ${uso === k ? 'on' : ''}`} aria-pressed={uso === k} onClick={() => setUso(k)}>{USOS[k]}</button>))}</div>
        {uso === 'no_se_usa' && <div className="mut">Si no se puede usar, no hay devolución parcial.</div>}</div>}
      {decision === 'aceptar' && pide && <div><span className="lbl">Si se envía otro, ¿vuelve el producto?</span>
        <div className="tiles dos">{([true, false] as const).map((k) => (
          <button key={String(k)} type="button" className={`tile bajo ${vuelve === k ? 'on' : ''}`} aria-pressed={vuelve === k} onClick={() => setVuelve(k)}>{k ? 'Vuelve' : 'No vuelve'}</button>))}</div>
        {vuelve === false && <div className="mut">Lo que no vuelve queda con falla.</div>}</div>}
      {decision === 'rechazar' && <>
        <div><span className="lbl">Motivo</span><div className="campo"><input autoFocus autoComplete="off" maxLength={500} aria-label="Motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} /></div></div>
        <Mensaje titulo="Mensaje para la clienta" texto={mensajeFalla('rechazo', { nombre, marca: f.marca, unidades: cuantasFalla(f) })} />
      </>}
    </Dialogo>
  )
}

/** Los costos de cada salida, plegados al fondo: se abren sólo si se quieren ver. */
function NumerosPlegados({ f }: { f: FallaEnvio }) {
  const [ver, setVer] = useState(false)
  return <>
    <button type="button" className="b" style={{ height: 'auto', alignSelf: 'flex-start' }} aria-expanded={ver} onClick={() => setVer((x) => !x)}><I k={ver ? 'sube' : 'baja'} c="ic16" />{ver ? 'Ocultar costos' : 'Ver costos'}</button>
    {ver && <CostosDeCadaSalida f={f} />}
  </>
}

/**
 * Lo que nos cuesta cada salida, en el orden en que se ofrece (Bruno 19-dic: «nuestro mejor plan, luego viene enviar, y luego devolver en
 * dinero»), con una barra contra devolver todo y la de menor costo marcada. Sólo Administración.
 */
const CostosDeCadaSalida = ({ f }: { f: FallaEnvio }) => {
  const o = f.numeros?.oferta, regla = f.numeros?.regla
  if (!o || o.gana == null) return null
  const cosa = cosaDe(f.marca), otra = cosa === 'funda' ? 'Otra funda' : 'Otro producto'
  const filas: Array<{ k: string; t: string; recibe: string; cuesta: number; extra?: string }> = [
    ...(o.local ? [{ k: 'local', t: 'Cambiar en el local', recibe: `${otra}, en el local`, cuesta: o.local.cuesta ?? 0 }] : []),
    { k: 'cupon', t: 'Cupón', recibe: `Cupón de ${plata(o.cupon.monto)}`, cuesta: o.cupon.cuesta ?? 0 },
    ...(o.dinero ? [{ k: 'dinero', t: 'Devolver una parte', recibe: 'Por transferencia', cuesta: o.dinero.primera, extra: o.dinero.techo != null ? `Hasta ${plata(o.dinero.techo)}` : undefined }] : []),
    { k: 'enviar', t: cosa === 'funda' ? 'Enviar otra' : 'Enviar otro', recibe: `${otra}, sin costo`, cuesta: o.enviar?.cuesta ?? 0 },
    { k: 'todo', t: 'Devolver todo', recibe: 'Con el envío', cuesta: o.todo.monto },
  ]
  const tope = Math.max(...filas.map((x) => x.cuesta), 1), menor = Math.min(...filas.map((x) => x.cuesta))
  return (
    <div className="fe-salidas" aria-label="Costo de cada salida">
      <div className="fe-salidas-cab"><span className="lbl">Costo de cada salida</span><span className="mut">Ganancia de la venta: <b className="num">{plata(o.gana)}</b></span></div>
      {filas.map((x) => (
        <div key={x.k} className={`fe-salida ${x.cuesta === menor ? 'menor' : ''}`}>
          <div className="fe-salida-t"><b>{x.t}</b>{x.cuesta === menor && <span className="pill t-ok">Menor costo</span>}<span className="num">{plata(x.cuesta)}</span></div>
          <div className="fe-barra"><i style={{ width: `${Math.max(2, (x.cuesta / tope) * 100)}%` }} /></div>
          <div className="fe-salida-s"><span>{x.recibe}</span>{x.extra && <span>{x.extra}</span>}</div>
        </div>))}
      {regla?.propuesta && <div className="mut">Porcentajes en prueba: cupón {regla.cupon}% · parte {regla.plata}%</div>}
      {o.sin_costo && <div className="recalc wa">Producto sin costo cargado.</div>}
    </div>
  )
}

/** Se le envía la propuesta: el mensaje se copia y se manda por afuera; acá se marca que se envió (Bruno 20-dic). */
/** El nombre de la clienta de la venta, para los mensajes (Bruno 21-dic: «el nombre lo trae de la venta entonces?»). Lo pone la ficha. */
export const ClientaFalla = createContext<string | null>(null)

export function EnviarPropuesta({ f, ventaRef, admin = false, onCerrar, onHecho }: { f: FallaEnvio; ventaRef: string; admin?: boolean; onCerrar: () => void; onHecho: (aviso: string, f: FallaEnvio) => void }) {
  const nombre = useContext(ClientaFalla)
  const o = f.numeros?.oferta
  const { perfil } = useSesion()
  // Los montos: los de la regla; Administración los cambia caso por caso (Bruno 21-dic). El motor vuelve a controlar topes y permiso.
  const [cupon, setCupon] = useState(o ? String(o.cupon.monto) : '')
  const [plata, setPlata] = useState(o?.dinero ? String(o.dinero.primera) : '')
  const [trabajando, setTrabajando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [ref] = useState(nuevaRef)
  const nC = Number(cupon.replace(/\D/g, '')) || 0, nP = Number(plata.replace(/\D/g, '')) || 0
  const conPlata = f.uso === 'se_usa' && !!o?.dinero
  const traba = admin && (!(nC > 0) || (conPlata && (!(nP > 0) || nP > (o?.dinero?.techo ?? Infinity))))
  const guardar = async () => {
    setTrabajando(true); setError(null)
    const montos = admin ? { cupon: nC, ...(conPlata ? { plata: nP } : {}) } : {}
    try { onHecho('Propuesta enviada.', (await accionFallaEnvio('falla-ofrecer', f.marca === 'stunned' ? 'zattia' : (f.marca as MarcaErp), { id: f.id, ref, ...montos })).falla) }
    catch (e) { setError((e as Error).message) } finally { setTrabajando(false) }
  }
  return (
    <Dialogo titulo={`Enviar propuesta · venta ${ventaRef}`} icono="plata" ok="Marcar como enviada" traba={traba} trabajando={trabajando} error={error} onCerrar={onCerrar} onOk={() => void guardar()}>
      {o?.local && <Mensaje titulo="Primero, si puede venir al local" texto={mensajeFalla('local', { nombre, marca: f.marca, unidades: cuantasFalla(f) })} />}
      {admin && o && <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12 }}>
        <div><span className="lbl">Monto del cupón</span>
          <div className="campo monto"><span>$</span><input inputMode="numeric" autoComplete="off" aria-label="Monto del cupón" value={cupon} onChange={(e) => setCupon(e.target.value)} /></div></div>
        {conPlata && <div><span className="lbl">Monto a devolver</span>
          <div className="campo monto"><span>$</span><input inputMode="numeric" autoComplete="off" aria-label="Monto a devolver" value={plata} onChange={(e) => setPlata(e.target.value)} /></div></div>}
      </div>}
      <Mensaje titulo="La propuesta" texto={mensajeDeOferta(f, admin ? { nombre, cupon: nC || null, plata: conPlata ? nP || null : null } : { nombre })} />
      {/* La propuesta sale sola; los números, al fondo y sólo para los admins (Bruno 20-dic: «para la vista del admin pero en el fondo» · «solo admin los numeros»). */}
      {esAdmin(perfil) && <NumerosPlegados f={f} />}
    </Dialogo>
  )
}

/** La oferta y lo que eligió la clienta. `admin`: Administración puede pasar la primera oferta en dinero, hasta el techo. */
/**
 * «Enviar otro» y «Cambiar en el local» ⛔ se anotan acá: abren su CAMBIO (parte 6c; Bruno 21-dic: «tiene que arrancar como falla de producto, y
 * luego redireccionar a cambio de producto»). El cambio deja la falla resuelta; cancelarlo la devuelve a esta respuesta.
 */
export function ResponderFalla({ f, ventaRef, admin, onCerrar, onHecho, onEnviarOtro, onCambiarEnLocal }: { f: FallaEnvio; ventaRef: string; admin: boolean; onCerrar: () => void; onHecho: (aviso: string, f: FallaEnvio) => void
  onEnviarOtro: () => void; onCambiarEnLocal: () => void }) {
  const nombre = useContext(ClientaFalla)
  const o = f.numeros?.oferta
  // Lo que se le OFRECIÓ manda (Bruno 21-dic: los montos, caso por caso); sin propuesta guardada, los de la regla.
  const ofr = f.numeros?.ofrecido ?? null, primera = ofr?.plata ?? o?.dinero?.primera ?? 0
  const [respuesta, setRespuesta] = useState<NonNullable<FallaEnvio['respuesta']> | null>(null)
  const [monto, setMonto] = useState('')
  // El cupón lo crea Resorty al guardar (parte 6d, Bruno 21-dic): ⛔ se escribe. Creado, el diálogo queda abierto con el código y el mensaje.
  const [creado, setCreado] = useState<{ codigo: string; vence: string | null; monto: number; falla: FallaEnvio } | null>(null)
  const [nota, setNota] = useState('')
  const [trabajando, setTrabajando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [ref] = useState(nuevaRef)
  const opciones = respuestasDe(f) as NonNullable<FallaEnvio['respuesta']>[]
  const elegir = (k: NonNullable<FallaEnvio['respuesta']>) => {
    setRespuesta(k)
    setMonto(k === 'cupon' && o ? String(ofr?.cupon ?? o.cupon.monto) : k === 'dinero' && o?.dinero ? String(primera) : '')
  }
  const m = Number(monto.replace(/\D/g, '')) || 0
  const pideMonto = respuesta === 'cupon' || respuesta === 'dinero'
  const traba = !respuesta || (pideMonto && !(m > 0)) || (respuesta === 'dinero' && !!o?.dinero && (m > (o.dinero.techo ?? primera) || (m > primera && !admin)))
  const vence = useMemo(() => { const d = new Date(); d.setFullYear(d.getFullYear() + 1); return d.toLocaleDateString('es-AR') }, [])
  const fecha = (iso: string | null) => fechaVenceCupon(iso) ?? vence
  const redirige = respuesta === 'enviar' || respuesta === 'local'
  const guardar = async () => {
    if (respuesta === 'enviar') return onEnviarOtro()
    if (respuesta === 'local') return onCambiarEnLocal()
    setTrabajando(true); setError(null)
    try {
      const r = await accionFallaEnvio('falla-responder', f.marca === 'stunned' ? 'zattia' : (f.marca as MarcaErp), { id: f.id, ref, respuesta, monto: pideMonto ? m : null, nota: nota.trim() || null })
      if (respuesta === 'cupon') {
        const d = [...r.falla.eventos].reverse().find((e) => e.que === 'respuesta')?.detalle as { codigo?: string; vence?: string | null; monto?: number } | undefined
        if (d?.codigo) return setCreado({ codigo: d.codigo, vence: d.vence ?? null, monto: Number(d.monto) || m, falla: r.falla })
      }
      onHecho(respuesta === 'no_contesta' ? 'Queda en pausa: se retoma cuando conteste.' : `Anotado: ${RESPUESTAS[respuesta!]}.`, r.falla)
    } catch (e) { setError((e as Error).message) } finally { setTrabajando(false) }
  }
  if (creado) return (
    <Dialogo titulo={`Cupón creado · venta ${ventaRef}`} icono="plata" ok="Cerrar" sinCancelar traba={false} trabajando={false} error={null} onCerrar={() => onHecho('Cupón creado.', creado.falla)} onOk={() => onHecho('Cupón creado.', creado.falla)}>
      <div><span className="lbl">Código</span><div className="campo"><input readOnly aria-label="Código del cupón" value={creado.codigo} /></div>
        <div className="mut">{plata(creado.monto)} · un uso · vence el {fecha(creado.vence)} · sin envío</div></div>
      <Mensaje titulo="Mensaje para la clienta" texto={mensajeFalla('cupon', { nombre, marca: f.marca, unidades: cuantasFalla(f), oferta: o, monto: creado.monto, codigo: creado.codigo, vence: fecha(creado.vence) })} />
    </Dialogo>
  )
  return (
    <Dialogo titulo={`Cargar respuesta · venta ${ventaRef}`} icono="plata" ok={respuesta === 'enviar' ? (cosaDe(f.marca) === 'funda' ? 'Enviar otra' : 'Enviar otro') : respuesta === 'local' ? 'Ir a la Caja' : respuesta === 'cupon' ? 'Crear cupón' : 'Guardar'} traba={traba} trabajando={trabajando} error={error} onCerrar={onCerrar} onOk={() => void guardar()}>
      <div><span className="lbl">Respuesta</span>
        <div className="tiles dos">{opciones.map((k) => (
          <button key={k} type="button" className={`tile bajo ${respuesta === k ? 'on' : ''}`} aria-pressed={respuesta === k} onClick={() => elegir(k)}>
            <span>{RESPUESTAS[k]}</span></button>))}</div></div>
      {pideMonto && <div><span className="lbl">{respuesta === 'cupon' ? 'Monto del cupón' : 'Monto a devolver'}</span>
        <div className="campo monto"><span>$</span><input inputMode="numeric" autoComplete="off" aria-label="Monto" value={monto} onChange={(e) => setMonto(e.target.value)} /></div>
        {respuesta === 'dinero' && o?.dinero && m > o.dinero.primera && <div className="mut">{admin && o.dinero.techo != null ? `Hasta ${plata(o.dinero.techo)}.` : 'Más que la primera oferta lo autoriza Administración.'}</div>}</div>}
      {respuesta === 'cupon' && <div className="mut">Un uso · un año · sin envío</div>}
      {respuesta === 'enviar' && <div className="mut">Sigue en «Cambiar producto»: elegís el producto y el envío, que va a gasto. {vuelveTexto(f)}</div>}
      {respuesta === 'local' && <div className="mut">Sigue en la Caja: lo que devuelve queda con falla.</div>}
      {respuesta && !redirige && <div><span className="lbl">Nota</span><div className="campo"><input autoComplete="off" maxLength={500} aria-label="Nota" value={nota} onChange={(e) => setNota(e.target.value)} /></div></div>}
      {respuesta && respuesta !== 'cupon' && <Mensaje titulo="Mensaje para la clienta" texto={mensajeFalla(respuesta, { nombre, marca: f.marca, unidades: cuantasFalla(f), oferta: o, monto: pideMonto ? m : null, vence })} />}
      {(respuesta === 'todo' || respuesta === 'dinero') && <div className="mut">Esto queda anotado: la devolución de la plata todavía se hace por afuera.</div>}
    </Dialogo>
  )
}

/** La foto que llega después: con ella la falla queda para revisar. */
export function CargarFoto({ f, ventaRef, onCerrar, onHecho }: { f: FallaEnvio; ventaRef: string; onCerrar: () => void; onHecho: (aviso: string, f: FallaEnvio) => void }) {
  const nombre = useContext(ClientaFalla)
  const [error, setError] = useState<string | null>(null)
  const [trabajando, setTrabajando] = useState(false)
  const [ref] = useState(nuevaRef)
  const sf = useSubirFotos(setError)
  const guardar = async () => {
    setTrabajando(true); setError(null)
    try { onHecho('Foto cargada: la revisa Administración.', (await accionFallaEnvio('falla-foto', f.marca as MarcaErp, { id: f.id, ref, fotos: sf.fotos })).falla) }
    catch (e) { setError((e as Error).message) } finally { setTrabajando(false) }
  }
  return (
    <Dialogo titulo={`Cargar foto · venta ${ventaRef}`} icono="cambio" ok="Cargar foto" traba={!sf.fotos.length || sf.subiendo > 0} trabajando={trabajando} error={error} onCerrar={onCerrar} onOk={() => void guardar()}>
      <div className="adx">{f.lineas.map((l) => <span key={l.n} className="pill t-wa">{l.cantidad > 1 ? `${l.nombre} × ${l.cantidad}` : l.nombre}</span>)}</div>
      <div><span className="lbl">Foto de la falla</span><SubirFotos {...sf} /></div>
      {sf.fotos.length > 0 && <Mensaje titulo="Mensaje para la clienta" texto={mensajeFalla('recibido', { nombre, marca: f.marca, unidades: cuantasFalla(f) })} />}
    </Dialogo>
  )
}

type Paso = { k: string; t: string; ok: boolean; abre?: string | null; pide?: string }
/**
 * La plata que eligió la clienta ya se devolvió (Bruno 21-dic: «devolucion completada o devolucion parcial completada»). La devolución se hace
 * por afuera (Pago Nube); acá queda asentada y la falla sale de «Pendiente de devolución de dinero». Parcial = «Devolver una parte».
 */
export function CompletarDevolucion({ f, ventaRef, onCerrar, onHecho }: { f: FallaEnvio; ventaRef: string; onCerrar: () => void; onHecho: (aviso: string, f: FallaEnvio) => void }) {
  const [tipo, setTipo] = useState<'completa' | 'parcial'>(tipoDevolucionDe(f))
  const [monto, setMonto] = useState(String(Math.round(montoADevolver(f) ?? 0) || ''))
  const [forma, setForma] = useState<string | null>(null)
  const [nota, setNota] = useState('')
  const [trabajando, setTrabajando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [ref] = useState(nuevaRef)
  const m = Number(monto.replace(/\D/g, '')) || 0
  const guardar = async () => {
    setTrabajando(true); setError(null)
    try {
      const r = await accionFallaEnvio('falla-devolver', f.marca === 'stunned' ? 'zattia' : (f.marca as MarcaErp), { id: f.id, ref, tipo, monto: m, forma, nota: nota.trim() || null })
      onHecho(`${DEVOLUCIONES[tipo]}.`, r.falla)
    } catch (e) { setError((e as Error).message) } finally { setTrabajando(false) }
  }
  return (
    <Dialogo titulo={`Completar devolución · venta ${ventaRef}`} icono="plata" ok="Guardar" traba={!(m > 0) || !forma} trabajando={trabajando} error={error} onCerrar={onCerrar} onOk={() => void guardar()}>
      <div><span className="lbl">Devolución</span>
        <div className="tiles dos">{(['parcial', 'completa'] as const).map((k) => (
          <button key={k} type="button" className={`tile bajo ${tipo === k ? 'on' : ''}`} aria-pressed={tipo === k} onClick={() => setTipo(k)}><span>{DEVOLUCIONES[k]}</span></button>))}</div></div>
      <div><span className="lbl">Monto devuelto</span>
        <div className="campo monto"><span>$</span><input inputMode="numeric" autoComplete="off" aria-label="Monto devuelto" value={monto} onChange={(e) => setMonto(e.target.value)} /></div></div>
      <div><span className="lbl">Forma de pago</span>
        <div className="tiles dos">{FORMAS_DEVOLUCION.map((k) => (
          <button key={k} type="button" className={`tile bajo ${forma === k ? 'on' : ''}`} aria-pressed={forma === k} onClick={() => setForma(k)}><span>{k}</span></button>))}</div></div>
      <div><span className="lbl">Nota</span><div className="campo"><input autoComplete="off" maxLength={500} aria-label="Nota" value={nota} onChange={(e) => setNota(e.target.value)} /></div></div>
    </Dialogo>
  )
}

export type VentanaFalla = 'foto' | 'revisar' | 'ofrecer' | 'responder' | 'devolver'
/** En la ficha: la falla con sus pasos. */
export function TarjetaFalla({ f, nombre = null, puede, abrir, onCancelar }: { f: FallaEnvio; nombre?: string | null; puede: (verbo: string) => boolean; abrir: (que: VentanaFalla) => void; onCancelar: (() => void) | null }) {
  const pasos = pasosFalla(f) as Paso[]
  // «Ver mensaje» (Bruno 21-dic, pedido de Micaela Resolani: «los mensajes se pierden si se cierra»): el último, armado de nuevo con lo guardado.
  const msg = mensajeGuardado(f, { nombre }) as { titulo: string; texto: string } | null
  const [verMsg, setVerMsg] = useState(false)
  const ahora = pasos.findIndex((p) => !p.ok)
  const titulo = f.estado === 'rechazada' ? 'Falla rechazada' : f.estado === 'cancelada' ? 'Falla cancelada' : f.estado === 'resuelta' ? `Falla · ${f.respuesta === 'cupon' ? 'Cupón emitido' : RESPUESTAS[f.respuesta!]}` : 'Falla'
  const dato = [unidadesDeFalla(f), entregaDeFalla(f), motivoTexto(f), f.uso && USOS[f.uso], f.motivo_rechazo, f.nota && `«${f.nota}»`].filter(Boolean).join(' · ')
  return (
    <section className="seg-c" aria-label="Falla">
      <div className="top"><Cu k="cambio" tono="wa" tam="s" /><div style={{ minWidth: 0 }}><b>{titulo}</b><div className="w">{dato}</div></div>
        <span style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
          {msg && <button type="button" className="b" aria-expanded={verMsg} onClick={() => setVerMsg((v) => !v)}><I k="copiar" c="ic16" />{verMsg ? 'Ocultar mensaje' : 'Ver mensaje'}</button>}
          {onCancelar && cancelaFalla(f) && <button type="button" className="b" onClick={onCancelar}><I k="x" c="ic16" />Cancelar falla</button>}</span></div>
      {verMsg && msg && <Mensaje titulo={msg.titulo} texto={msg.texto} />}
      <div className="trk">{pasos.map((p, i) => {
        const clase = `paso ${p.ok ? 'ya' : i === ahora ? 'ahora' : ''}`, dentro = <><span className="o">{p.ok ? <I k="check" c="ic14" /> : i + 1}</span>{p.t}</>
        return <span key={p.k} style={{ display: 'contents' }}>{i > 0 && <span className="flecha"><I k="flecha" c="ic14" /></span>}
          {p.abre && p.pide && puede(p.pide) ? <button type="button" className={`${clase} toca`} onClick={() => abrir(p.abre as VentanaFalla)}>{dentro}</button> : <span className={clase}>{dentro}</span>}</span>
      })}</div>
      <div className="adx">{f.lineas.map((l) => <span key={l.n} className="pill t-wa">{l.cantidad > 1 ? `${l.nombre} × ${l.cantidad}` : l.nombre}</span>)}</div>
      {f.fotos.length > 0 && <Fotos urls={f.fotos} />}
    </section>
  )
}

/** Si vuelve lo de una falla, para leer. BDI ⛔ vuelve nunca. */
const vuelveTexto = (f: FallaEnvio) => {
  const v = f.marca === 'bdi' ? false : (f.numeros as { vuelve?: boolean } | null)?.vuelve
  return v === false ? `${cosaDe(f.marca) === 'funda' ? 'La funda' : 'El producto'} no vuelve: queda con falla.` : v === true ? 'El producto vuelve.' : ''
}
