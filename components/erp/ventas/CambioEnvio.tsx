'use client'

/**
 * EL CAMBIO CON ENVÍO (Bruno 14/17-dic-2026, Tablero 2557; maqueta v13 aprobada https://claude.ai/artifact/7BLuLgd9Lkh7cNizx6yrnC).
 *   · `DondeCambia`     «En el local» (abre la Caja) / «Con envío»
 *   · `VentanaEnvio`    Productos · Motivo · Retorno · Envío · Diferencia, y la confirmación
 *   · `TarjetaEnvio`    el cambio en curso en la ficha de la venta, con «Cancelar cambio»
 * Las reglas: `lib/erp/cambio-envio.core.js`; lo que guarda y vuelve a controlar: `api/_erp-cambio-envio.js`. La plata: `CambioEnvioPlata.tsx`.
 * La etiqueta y «Enviar a preparar» son ventanas de `CambioEnvioPlata.tsx` (parte 4).
 */
import { useEffect, useRef, useState } from 'react'
import { crearCambioEnvio, leerCambioEnvio, type CambioEnvio, type DatosCambioEnvio, type DestinoCambioEnvio, type ItemCambioEnvio, type MarcaErp } from '@/lib/erp/cliente'
import { CAMINOS, caminoInicial, frenoCancelarCambio, MOTIVOS_CAMBIO_ENVIO, nombreCamino, RETIRA, seSaca, TRANSPORTES, cuentaCambioEnvio, montoEscrito, pasosCambioEnvio } from '@/lib/erp/cambio-envio.core.js'
import { plata } from '@/lib/erp/ventas-lista.core.js'
import { frenoRetorno, leerDestino } from '@/motor/venta/cambio-envio.core.mjs'
import { BuscadorEnvio, conVariante, DifPill } from './BuscadorEnvio'
import type { QuePlata } from './cambioEnvioAccion'
import { conCantidad } from './cambioEnvioAccion'
import { Precargas, precargaVale } from './CambioEnvioPlata'
import { Agregados, BotonSacar } from './CambioEnvioVuelta'
import { Capa, ChipsVar, Cu, Funda, I, Miniatura, useFotoTN } from './CambiarProductoTN'

type Camino = keyof typeof CAMINOS
const ICONO_MOTIVO: Record<string, string> = { Variante: 'etiqueta', 'No le gustó': 'pide', Otro: 'puntos' }
const DETALLE_CAMINO: Record<Camino, string> = { inversa: 'Retira al entregar', primero: 'Se revisa y sale el nuevo', novuelve: 'Se queda el producto' }
const ICONO_CAMINO: Record<Camino, string> = { inversa: 'retorno', primero: 'reloj', novuelve: 'regalo' }
/** De dónde sale el nuevo: lo que prepara cada base (Stunned, el Local de Zattia). */
const PREPARA: Record<MarcaErp, string> = { bdi: 'Depósito minorista', zattia: 'Local' }
/** La dirección, por campos: así la pide la etiqueta. [campo, nombre, ancho de 6] */
const CAMPOS_DIRECCION: [keyof DestinoCambioEnvio, string, number][] = [['calle', 'Calle', 4], ['numero', 'Número', 2], ['piso', 'Piso', 2], ['depto', 'Depto', 2], ['cp', 'Código postal', 2], ['localidad', 'Localidad', 3], ['provincia', 'Provincia', 3]]
/** «06/12», en la hora de la Argentina. */
const diaCorto = (x: string) => new Date(Date.parse(x) - 3 * 3_600_000).toISOString().slice(5, 10).split('-').reverse().join('/')
/** La ventana chica de la maqueta (`.dlg`). */
function Dialogo({ titulo, icono, children, pie, onCerrar }: { titulo: string; icono: string; children: React.ReactNode; pie: React.ReactNode; onCerrar: () => void }) {
  return (
    <div className="velo" style={{ zIndex: 80 }}><div className="fondo" style={{ background: 'rgba(16,24,40,.45)' }} onClick={onCerrar} />
      <div className="dlg" role="dialog" aria-modal="true" aria-label={titulo}>
        <div className="hd"><Cu k={icono} tono="br" tam="l" /><div><p>{titulo}</p></div></div>
        <div className="bd">{children}</div><div className="ft">{pie}</div>
      </div>
    </div>
  )
}

/** ¿En el local o con envío? La usan «Cambiar producto» y «Registrar falla» (Bruno 20-dic: «lo de seleccionar local o envio»). */
export function DondeCambia({ ventaRef, titulo = 'Cambiar producto', onLocal, onEnvio, onRetira, onCerrar }: { ventaRef: string; titulo?: string; onLocal: () => void; onEnvio: () => void; onRetira?: () => void; onCerrar: () => void }) {
  return (
    <div className="ctn"><Dialogo titulo={`${titulo} · venta ${ventaRef}`} icono="cambio" onCerrar={onCerrar} pie={<button type="button" className="b" onClick={onCerrar}>Cancelar</button>}>
      <div className={`tiles ${onRetira ? '' : 'dos'}`}>
        <button type="button" className="tile" onClick={onLocal}><Cu k="tienda" tono="vi" tam="s" />En el local<small>Abre la Caja</small></button>
        <button type="button" className="tile" onClick={onEnvio}><Cu k="camion" tono="in" tam="s" />Con envío</button>
        {onRetira && <button type="button" className="tile" onClick={onRetira}><Cu k="caja" tono="br" tam="s" />{RETIRA}<small>Viene del depósito</small></button>}
      </div>
    </Dialogo></div>
  )
}

/**
 * El «Enviar otro» de una FALLA (parte 6c; Bruno 21-dic: «tiene que arrancar como falla de producto, y luego redireccionar a cambio de producto»).
 * Cambia lo de la falla y nada más; el motivo es «Falla»; si vuelve, lo dijo Administración al aceptarla (BDI ⛔ vuelve); el envío va a cargo
 * nuestro y la diferencia de un modelo más caro se cobra o se bonifica (Bruno 19-dic).
 */
export type FallaParaEnviar = { id: string; lineas: { linea_id: string; cantidad: number }[]; vuelve: boolean | null }

export function VentanaEnvio({ marca, linea, ventaId, ventaRef, falla = null, retira = false, onCerrar, onHecho }: { retira?: boolean; marca: MarcaErp; linea: string; ventaId: string; ventaRef: string; falla?: FallaParaEnviar | null; onCerrar: () => void; onHecho: (aviso: string, c: CambioEnvio) => void }) {
  const [d, setD] = useState<DatosCambioEnvio | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [por, setPor] = useState<Record<number, ItemCambioEnvio>>({})
  const [busca, setBusca] = useState<number | 'mas' | null>(null)
  /** Los que se suman al envío, además del cambio (Bruno 18-dic). */
  const [mas, setMas] = useState<ItemCambioEnvio[]>([])
  const [elegido, setElegido] = useState<Camino | null>(caminoInicial(marca) as Camino | null)
  const [precarga, setPrecarga] = useState(''), [precargaVuelta, setPrecargaVuelta] = useState('')
  const [motivo, setMotivo] = useState(falla ? 'Falla' : '')
  /** Falla: el modelo más caro, ¿se cobra la diferencia o se bonifica? */
  const [bonifica, setBonifica] = useState<boolean | null>(null)
  const [transporte, setTransporte] = useState('')
  const [envioTxt, setEnvioTxt] = useState('')
  const [destino, setDestino] = useState<Required<DestinoCambioEnvio>>({ calle: '', numero: '', piso: '', depto: '', cp: '', localidad: '', provincia: '' })
  const [confirmando, setConfirmando] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const ref = useRef<string | null>(null)
  const fotoDe = useFotoTN(linea)

  useEffect(() => {
    let vivo = true
    leerCambioEnvio(marca, ventaId, falla?.id).then((x) => {
      if (!vivo) return
      // Falla: sólo lo de la falla (una unidad por renglón, como vienen), ⛔ el resto de la venta.
      if (falla) { const quedan = new Map(falla.lineas.map((l) => [l.linea_id, l.cantidad])); x = { ...x, productos: x.productos.filter((p) => { const n = quedan.get(p.linea_id) ?? 0; if (n <= 0) return false; quedan.set(p.linea_id, n - 1); return true }) } }
      setD(x)
    }).catch((e) => { if (vivo) setError(e instanceof Error ? e.message : 'No se pudo leer la venta.') })
    return () => { vivo = false }
  }, [marca, ventaId, falla])

  if (!d) return <Capa onCerrar={onCerrar}><div className="panel" style={{ color: 'var(--mo-mut)' }}>{error ? <div className="aviso">{error}</div> : 'Leyendo…'}</div></Capa>

  // Cada tilde ocupa una unidad: la última ⛔ se elige dos veces en el mismo cambio.
  const usadas = (variant: number) => Object.entries(por).filter(([i, x]) => Number(i) !== busca && x.variant_id === variant).length + mas.filter((x) => x.variant_id === variant).length
  const cambian = d.productos.map((p, i) => ({ p, i, x: por[i] })).filter((r) => r.x)
  const c = cuentaCambioEnvio([...cambian.map((r) => ({ sale: r.p.precio, entra: r.x.precio })), ...mas.map((x) => ({ sale: 0, entra: x.precio }))])
  const envio = montoEscrito(envioTxt)
  // Falla: si vuelve lo dijo Administración (BDI ⛔ vuelve nunca); el resto de los retornos, ⛔.
  const vuelve = falla ? (marca === 'bdi' ? false : falla.vuelve) : null
  const frenoDe = (k: Camino) => (vuelve === false && k !== 'novuelve' ? 'En esta falla el producto no vuelve.' : vuelve === true && k === 'novuelve' ? 'En esta falla el producto vuelve.'
    : frenoRetorno({ marca, camino: k, transporte: null, envio, sale: cambian.map((r) => ({ precio: r.p.precio, cantidad: 1 })), ...(falla ? { motivo: 'Falla', detalle: { falla: { id: falla.id } } } : {}) })) as string | null
  const camino = elegido && !frenoDe(elegido) ? elegido : null
  const dir = leerDestino(destino) as { ok: boolean; texto?: string }
  // Falla: cambia TODO lo de la falla; si el nuevo sale más, se elige cobrar o bonificar.
  const p1 = falla ? cambian.length === d.productos.length && cambian.length > 0 : cambian.length > 0, p2 = p1 && !!motivo && (!falla || c.diferencia <= 0 || bonifica != null), p3 = p2 && !!camino && !!transporte && precargaVale(precarga) && (camino !== 'primero' || precargaVale(precargaVuelta)) && (!d.pideDireccion || dir.ok), p4 = p3 && envio != null
  const paso = (n: number, t: string, ok: boolean, antes: boolean) => <span className={`paso ${ok ? 'ya' : antes ? 'ahora' : ''}`}><span className="o">{ok ? <I k="check" c="ic14" /> : n}</span>{t}</span>
  const flecha = <span className="flecha"><I k="flecha" c="ic14" /></span>
  const deSale = typeof busca === 'number' ? d.productos[busca] : null
  const lado = (x: { nombre: string; valores: string[]; sku: string | null }, cls: string) => (
    <div className={`lado ${cls}`}><Miniatura foto={fotoDe(x.nombre, x.sku)} w={28} si_no={<Funda valores={x.valores} w={28} />} /><div style={{ minWidth: 0 }}><div className="n">{x.nombre}</div><div className="s"><ChipsVar valores={x.valores} /></div></div></div>
  )
  const sacar = (i: number) => setPor((x) => { const y = { ...x }; delete y[i]; if (!Object.keys(y).length) { setMotivo(''); setTransporte(''); setMas([]) } return y })

  const guardar = async () => {
    if (!camino && !retira) return
    setConfirmando(false)
    // La referencia se fija al primer intento: el reintento (la red que se cortó) devuelve el mismo cambio.
    ref.current ??= `envio-${crypto.randomUUID()}`
    setGuardando(true)
    setError(null)
    try {
      const r = await crearCambioEnvio({ marca, ventaId, motivo, camino: retira ? 'retira' : camino!, transporte, envio, ...(falla ? { fallaId: falla.id, bonifica: c.diferencia > 0 && bonifica === true } : {}), ...(d.pideDireccion && !retira ? { destino } : {}), ref: ref.current, cambios: cambian.map((r) => ({ lineaId: r.p.linea_id, variantId: r.x.variant_id })),
        ...(mas.length ? { agregados: mas.map((x) => x.variant_id) } : {}), ...(precarga.trim() ? { precarga: precarga.trim() } : {}), ...(camino === 'primero' && precargaVuelta.trim() ? { precarga_vuelta: precargaVuelta.trim() } : {}) })
      onHecho(retira ? `Producto solicitado para la venta ${ventaRef}.` : `Venta ${ventaRef} cambiada.`, r.cambio)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo cambiar el producto.')
      // Contestó que no (un código): el próximo intento es otro cambio. Sin respuesta, se reintenta el mismo.
      if ((e as { codigo?: string })?.codigo) ref.current = null
      setGuardando(false)
    }
  }

  return (
    <Capa onCerrar={onCerrar} titulo={<><Cu k="cambio" tono="br" /><div><div className="tt">{falla ? 'Enviar otro · falla' : retira ? 'Solicitar producto' : 'Cambiar producto'}</div><div className="w">Venta {ventaRef} · pedido {d.venta.pedido}</div></div></>}
      extra={d.entregada ? <span className="pill t-ok"><I k="check" />{d.pideDireccion ? 'Retirada' : 'Entregado'} {diaCorto(d.entregada)}</span>
        : <span className="pill t-ne"><I k="camion" />Sin fecha de entrega{d.salio ? ` · salió ${diaCorto(d.salio)}` : ''}</span>}>
      <div className="pasos">{paso(1, 'Productos', p1, true)}{flecha}{paso(2, falla ? 'Diferencia' : 'Motivo', p2, p1)}{flecha}{retira ? paso(3, 'Diferencia', false, p2) : <>{paso(3, 'Retorno', p3, p2)}{flecha}{paso(4, 'Envío', p4, p3)}{falla ? null : <>{flecha}{paso(5, 'Diferencia', false, p4)}</>}</>}</div>
      {d.freno ? <div className="panel"><div className="aviso" role="alert"><I k="reloj" />{d.freno}</div></div>
        : !d.productos.length ? <div className="panel"><div className="aviso" role="alert">Los productos de la venta ya se cambiaron.</div></div> : (
      <div className="cv">
        <div className="panel">
          <div className="h3" style={{ margin: 0 }}>Productos</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {d.productos.map((p, i) => por[i] ? (
              <div key={i} className="swap">{lado(p, 'sale')}<span className="flecha"><I k="flecha" c="ic20" /></span>{lado(por[i], 'entra')}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-end' }}><DifPill d={por[i].precio - p.precio} /><button type="button" className="ib gr" title="Deshacer" aria-label={`Deshacer ${p.nombre}`} onClick={() => sacar(i)}><I k="volver" c="ic16" /></button></div></div>
            ) : (
              <div key={i} className={`tk ${busca === i ? 'activo' : ''}`}><Miniatura foto={fotoDe(p.nombre, p.sku)} w={30} si_no={<Funda valores={p.valores} w={30} />} /><div className="x"><div className="n">{p.nombre}</div><div className="m"><ChipsVar valores={p.valores} /></div></div>
                <span className="pr">{plata(p.precio)}</span><button type="button" className="ib az" title="Cambiar" aria-label={`Cambiar ${p.nombre}`} onClick={() => setBusca(i)}><I k="cambio" c="ic16" /></button></div>
            ))}
          </div>
          {deSale && <BuscadorEnvio catalogo={d.catalogo} deSale={deSale} usadas={usadas} fotoDe={fotoDe} onCerrar={() => setBusca(null)} onElegir={(it) => { setPor((x) => ({ ...x, [busca as number]: it })); setBusca(null) }} />}
          {p1 && !falla && !retira && <><Agregados mas={mas} sacar={(i) => setMas((l) => l.filter((_, j) => j !== i))} />
            {busca === 'mas' ? <BuscadorEnvio catalogo={d.catalogo} usadas={usadas} fotoDe={fotoDe} onCerrar={() => setBusca(null)} onElegir={(it) => { setMas((l) => [...l, it]); setBusca(null) }} />
              : <button type="button" className="b" style={{ alignSelf: 'flex-start' }} onClick={() => setBusca('mas')}>Agregar producto</button>}</>}
          {p1 && falla && c.diferencia > 0 && <section className="seccion"><div className="h3" style={{ margin: 0 }}>Diferencia</div>
            <div className="tiles dos">
              <button type="button" aria-pressed={bonifica === false} className={`tile bajo ${bonifica === false ? 'on' : ''}`} onClick={() => setBonifica(false)}><Cu k="sube" tono="wa" tam="s" />Cobrar la diferencia</button>
              <button type="button" aria-pressed={bonifica === true} className={`tile bajo ${bonifica === true ? 'on' : ''}`} onClick={() => setBonifica(true)}><Cu k="regalo" tono="ok" tam="s" />Bonificar</button>
            </div></section>}
          {p1 && !falla && <section className="seccion"><div className="h3" style={{ margin: 0 }}>Motivo</div>
            <div className="tiles">{MOTIVOS_CAMBIO_ENVIO.map((m) => <button type="button" key={m} aria-pressed={motivo === m} className={`tile ${motivo === m ? 'on' : ''}`} onClick={() => setMotivo(m)}><Cu k={ICONO_MOTIVO[m]} tono="ne" tam="s" />{m}</button>)}</div></section>}
          {p2 && !retira && <section className="seccion"><div className="h3" style={{ margin: 0 }}>Retorno</div>
            <div className="tiles">{(Object.keys(CAMINOS) as Camino[]).map((k) => { const no = frenoDe(k); return (
              <button type="button" key={k} className={`tile ${k === camino ? 'on' : ''}`} aria-pressed={k === camino} disabled={!!no} title={no || undefined} onClick={() => { setElegido(k); if (k === 'inversa') setTransporte('Andreani') }}><Cu k={ICONO_CAMINO[k]} tono="ne" tam="s" />{CAMINOS[k]}<small>{no ? (falla ? no : 'Sólo si el envío sale más caro') : DETALLE_CAMINO[k]}</small></button>) })}</div>
            <span className="lbl" style={{ margin: '4px 0 0' }}>Transporte</span>
            <div className="tiles dos">{TRANSPORTES.map((t) => { const no = camino === 'inversa' && t !== 'Andreani'; return <button type="button" key={t} aria-pressed={transporte === t} disabled={no} title={no ? 'La logística inversa es sólo por Andreani.' : undefined} className={`tile bajo ${transporte === t ? 'on' : ''}`} onClick={() => setTransporte(t)}><Cu k="camion" tono="in" tam="s" />{t}</button> })}</div>
            <span className="lbl" style={{ margin: '4px 0 0' }}>{falla ? 'Envío · gasto' : 'Envío'}</span>
            <div className="campo monto">$<input inputMode="numeric" aria-label="Envío" placeholder="Opcional" value={envio == null ? '' : envio.toLocaleString('es-AR')} onChange={(e) => setEnvioTxt(e.target.value)} /></div>
            <Precargas camino={camino} ida={precarga} vuelta={precargaVuelta} setIda={setPrecarga} setVuelta={setPrecargaVuelta} />
            {d.pideDireccion && <><span className="lbl" style={{ margin: '4px 0 0' }}>Dirección</span>
              <div role="group" aria-label="Dirección" style={{ display: 'grid', gridTemplateColumns: 'repeat(6, minmax(0, 1fr))', gap: 8 }}>{CAMPOS_DIRECCION.map(([k, t, ancho]) => (
                <div key={k} className="campo monto" style={{ gridColumn: `span ${ancho}`, minWidth: 0 }}><input aria-label={t} placeholder={t} autoComplete="off" maxLength={80} style={{ minWidth: 0, width: '100%' }} value={destino[k]} onChange={(e) => setDestino((x) => ({ ...x, [k]: e.target.value }))} /></div>))}</div></>}
          </section>}
        </div>
        <div className="panel" style={{ gap: 14 }}>
          {p1 ? <div className="antes-ahora"><div><div className="k">Sale</div><div className="a num" style={{ textDecoration: 'none' }}>{plata(c.sale)}</div></div><span className="flecha"><I k="flecha" c="ic20" /></span><div><div className="k">Entra</div><div className="z num">{plata(c.entra)}</div></div></div>
            : <div style={{ fontSize: 13.5, color: 'var(--mo-mut)', textAlign: 'center', padding: '18px 0' }}><I k="cambio" c="ic20" /><div style={{ marginTop: 6 }}>Tocá ⇄ en el producto que cambia.</div></div>}
          {p2 && <div><div className="cuenta-r"><span>Diferencia</span><span className="num">{c.diferencia < 0 ? '− ' : '+ '}{plata(Math.abs(c.diferencia))}</span></div>
            {!retira && <div className="cuenta-r"><span>{falla ? 'Envío · gasto' : 'Envío · Transferencia'}</span><span className="num">{envio == null ? '—' : falla ? plata(envio) : `+ ${plata(envio)}`}</span></div>}</div>}
          {p2 && <Saldo diferencia={falla && bonifica ? Math.min(c.diferencia, 0) : c.diferencia} envio={falla ? null : envio} />}
          {error && <div className="aviso" role="alert">{error}</div>}
          <button type="button" className="b p ancho" disabled={!(retira ? p2 : p3) || guardando} onClick={() => setConfirmando(true)}><I k="cambio" c="ic16" />{guardando ? (retira ? 'Solicitando…' : 'Cambiando…') : falla ? 'Enviar otro' : retira ? 'Solicitar producto' : 'Cambiar producto'}</button>
        </div>
      </div>)}
      {confirmando && (camino || retira) && (
        <Dialogo titulo={falla ? `¿Enviar otro de la venta ${ventaRef}?` : retira ? `¿Solicitar el producto para la venta ${ventaRef}?` : `¿Cambiar el producto de la venta ${ventaRef}?`} icono="cambio" onCerrar={() => setConfirmando(false)}
          pie={<><button type="button" className="b" onClick={() => setConfirmando(false)}>Volver</button><button type="button" className="b p" onClick={() => void guardar()}><I k="cambio" c="ic16" />{falla ? 'Enviar otro' : retira ? 'Solicitar producto' : 'Cambiar producto'}</button></>}>
          {cambian.map((r) => <div key={r.i} className="rq"><span className={`pill ${retira ? 't-ne' : 't-ro'}`} style={retira ? undefined : { textDecoration: 'line-through' }}>{conVariante(r.p)}</span><I k="flecha" c="ic14" /><span className="pill t-ok">{conVariante(r.x)}</span></div>)}
          {mas.length > 0 && <div className="rq">{mas.map((x, i) => <span key={i} className="pill t-ok">+ {conVariante(x)}</span>)}</div>}
          <div className="rq"><span className="pill t-ne">{motivo}</span>{retira ? <span className="pill t-br"><I k="tienda" />{RETIRA}</span> : <><span className="pill t-br"><I k={ICONO_CAMINO[camino!]} />{CAMINOS[camino!]}</span><span className="pill t-ne"><I k="camion" />{transporte} · {envio == null ? 'envío —' : plata(envio)}</span></>}</div>
          {d.pideDireccion && !retira && <div className="rq"><I k="casa" c="ic16" />{dir.texto}</div>}
          <div className="cuentas" style={{ marginTop: 6 }}>
            {cobrar(falla && bonifica ? 0 : c.diferencia, falla ? null : envio) > 0 && <div className="r" style={{ color: 'var(--mo-warning-ink)', fontWeight: 700 }}><span>A cobrar</span><span className="num">{plata(cobrar(falla && bonifica ? 0 : c.diferencia, falla ? null : envio))}</span></div>}
            {falla && bonifica && c.diferencia > 0 && <div className="r"><span style={{ color: 'var(--mo-mut)' }}>Bonificado</span><span className="num">{plata(c.diferencia)}</span></div>}
            {falla && envio != null && <div className="r"><span style={{ color: 'var(--mo-mut)' }}>Envío · gasto</span><span className="num">{plata(envio)}</span></div>}
            {c.diferencia < 0 && <div className="r" style={{ color: 'var(--mo-info)', fontWeight: 700 }}><span>A favor</span><span className="num">{plata(-c.diferencia)}</span></div>}
            <div className="r"><span style={{ color: 'var(--mo-mut)' }}>Reservado · {retira ? 'Depósito' : PREPARA[marca]}</span><span>{cambian.length + mas.length} u.</span></div>
            {camino === 'novuelve' && <div className="r"><span style={{ color: 'var(--mo-mut)' }}>{falla ? 'Con falla' : 'Gasto de post-venta'}</span><span>al costo</span></div>}
          </div>
        </Dialogo>
      )}
    </Capa>
  )
}

/** Lo que la clienta paga: la diferencia si subió, más el envío. Lo que queda a favor ⛔ lo descuenta (Bruno 14-dic: separados). */
const cobrar = (diferencia: number, envio: number | null) => Math.max(diferencia, 0) + (envio ?? 0)
function Saldo({ diferencia, envio }: { diferencia: number; envio: number | null }) {
  const total = cobrar(diferencia, envio)
  return <>
    {total > 0 && <div className="dif cob"><Cu k="sube" tono="wa" tam="s" /><span>A cobrar</span><b className="num">{plata(total)}</b></div>}
    {diferencia < 0 && <div className="dif dev"><Cu k="baja" tono="in" tam="s" /><span>A favor</span><b className="num">{plata(-diferencia)}</b></div>}
    {total === 0 && diferencia === 0 && <div className="dif igual"><Cu k="check" tono="ok" tam="s" /><span>Sin diferencia</span></div>}
  </>
}

type Paso = { k: string; t: string; ok: boolean; traba?: string; monto?: number | null; abre: Extract<QuePlata, string> | null }
/** Los pasos se tocan: abre la ventana de cada uno, y lo hecho se corrige (Bruno 14-dic: «se pueda ir viendo cada paso y se pueda ir editando»). */
export function TarjetaEnvio({ c, trabajando, puede, abrir, onCancelar, children }: { c: CambioEnvio; trabajando: boolean; puede: (verbo: 'cambiar' | 'cobrar' | 'desarmar') => boolean; abrir: (q: QuePlata) => void; onCancelar: (() => void) | null; children?: React.ReactNode }) {
  const cancelado = c.estado === 'cancelado'
  const pasos = cancelado ? [] : (pasosCambioEnvio(c) as Paso[])
  const ahora = pasos.findIndex((p) => !p.ok)
  // El que se retira en el local es una SOLICITUD (Bruno 22-dic: «que no se ejecute»): la clienta sigue con el suyo hasta la Caja.
  const solicita = c.camino === 'retira' && c.estado !== 'cerrado'
  // Retirado: lo que se llevó de verdad, que puede ⛔ ser lo solicitado (Bruno 22-dic).
  const entra = (c.estado === 'cerrado' && (c.eventos?.find((e) => e.que === 'retirado')?.detalle as { entra?: typeof c.entra } | null | undefined)?.entra) || c.entra
  const frenoCancelar = frenoCancelarCambio(c) as string | null, abierto = c.estado === 'en_curso' && c.camino !== 'retira' && !c.enviado_en && puede('cambiar')
  const dato = [c.motivo, c.transporte, c.numero && `CB-${c.numero}`, c.seguimiento_vuelta && `Vuelta ${c.seguimiento_vuelta}`, c.seguimiento && (c.camino === 'primero' ? `Ida ${c.seguimiento}` : c.seguimiento),
    c.precarga_vuelta && `Precarga de vuelta ${c.precarga_vuelta}`, c.precarga && `Precarga ${c.precarga}`, c.direccion].filter(Boolean).join(' · ')
  const pdf = ([[c.etiqueta_vuelta_url, 'Etiqueta de vuelta'], [c.etiqueta_url, c.camino === 'primero' ? 'Etiqueta de ida' : 'Etiqueta']] as const).filter(([u]) => u)
  const paso = (p: Paso, i: number) => {
    const clase = `paso ${p.ok ? 'ya' : i === ahora ? 'ahora' : ''}`
    const dentro = <><span className="o">{p.ok ? <I k="check" c="ic14" /> : p.traba && i === ahora ? <I k="candado" c="ic14" /> : i + 1}</span>{p.t}{p.ok && p.monto != null ? ` · ${plata(p.monto)}` : ''}</>
    if (!p.abre || !puede(p.abre === 'cobro' || p.abre === 'cobromp' ? 'cobrar' : p.abre === 'recibir' ? 'desarmar' : 'cambiar')) return <span className={clase} title={p.traba}>{dentro}</span>
    return <button type="button" className={`${clase} toca`} title={p.ok ? 'Editar' : undefined} disabled={trabajando} onClick={() => abrir(p.abre!)}>{dentro}{p.ok && <I k="lapiz" c="ic14" />}</button>
  }
  return (
    <section className="seg-c" aria-label="Cambio con envío">
      <div className="top"><Cu k="cambio" tono="br" tam="s" /><div style={{ minWidth: 0 }}><b>{cancelado ? (solicita ? 'Solicitud cancelada' : 'Cambio cancelado') : c.estado === 'cerrado' ? 'Cambio cerrado' : `${solicita ? 'Solicitud' : 'Cambio'} · ${nombreCamino(c.camino)}`}</b><div className="w">{dato}</div></div>
        {onCancelar && <button type="button" className="b" style={{ marginLeft: 'auto' }} disabled={trabajando || !!frenoCancelar} title={frenoCancelar ?? undefined} onClick={onCancelar}><I k={frenoCancelar ? 'candado' : 'x'} c="ic16" />{solicita ? 'Cancelar solicitud' : 'Cancelar cambio'}</button>}</div>
      {pasos.length > 0 && <div className="trk">{pasos.map((p, i) => <span key={p.k} style={{ display: 'contents' }}>{i > 0 && <span className="flecha"><I k="flecha" c="ic14" /></span>}{paso(p, i)}</span>)}</div>}
      <div className="adx">{c.sale.map((x, i) => <span key={`s${i}`} className={`pill ${solicita ? 't-ne' : 't-ro'}`} style={solicita ? undefined : { textDecoration: 'line-through' }}>{conCantidad(x)}</span>)}<span style={{ color: 'var(--mo-mut2)' }}><I k="flecha" c="ic14" /></span>{entra.map((x, i) => <span key={`e${i}`} className="pill t-ok">{x.agregado ? '+ ' : ''}{conCantidad(x)}{x.n != null && abierto && seSaca(c, x) && <BotonSacar nombre={x.nombre} disabled={trabajando} onClick={() => abrir({ sacar: x.n! })} />}</span>)}
        {abierto && <button type="button" className="b" disabled={trabajando} onClick={() => abrir('agregar')}>Agregar producto</button>}</div>
      {pdf.length > 0 && <div className="adx">{pdf.map(([u, t]) => <a key={t} className="pill t-br" href={u!} target="_blank" rel="noopener noreferrer"><I k="etiqueta" />{t} · PDF</a>)}</div>}
      {children}
    </section>
  )
}
