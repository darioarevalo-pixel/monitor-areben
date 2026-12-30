'use client'

/**
 * «CAMBIAR PRODUCTO» de un pedido de Tienda Nube (Bruno 12/13-dic-2026: «es el cambio mas grande e importante que tenemos»).
 * La forma es la de la maqueta v6.6 cerrada (https://claude.ai/artifact/GnSR6WsB4oi6w1i2bJzmUS): tres pasos Productos · Motivo ·
 * Diferencia, por renglón ⇄ «Cambiar» · ✕ «Eliminar» · ↺ «Deshacer», el buscador agrupado con el stock del ERP, «Sin stock» con su
 * ajuste y la «Alerta de stock», Antes → Ahora, A cobrar / A devolver / Sin diferencia, Forma de pago, Bonificar la diferencia y
 * Notificar al cliente por e-mail (apagado). La cuenta: `lib/erp/cambio-tn.core.js` (el servidor la vuelve a hacer).
 * Lo que escribe (Tienda Nube, la venta, el ajuste, la alerta): `api/_erp-cambio-tn.js`.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { cambiarTN, cotizarCambioTN, leerCambioTN, type DatosCambioTN, type IncidenciaNoEncontrado, type ItemCatalogoTN, type MarcaErp, type ProductoPedidoTN, type ResultadoCambioTN } from '@/lib/erp/cliente'
import { cuentasCambio, devueltoEnParte, listo as estaListo, MOTIVOS, queDiferencia } from '@/lib/erp/cambio-tn.core.js'
import { seAjustan } from '@/lib/erp/no-encontrado.core.js'
import { NOMBRE_DEPOSITO } from '@/lib/erp/stock.core.js'
import { ICONOS_CAMBIO, colorDe } from './iconosCambio'
import { useTnImages } from '@/components/productos/useTnImages'
import { imagenDe } from '@/lib/tn'
import type { Linea } from '@/lib/lineas'

const plata = (n: number) => `$ ${Math.round(n).toLocaleString('es-AR')}`
const DEPOSITO_ONLINE: Record<string, string> = { bdi: 'deposito_minorista', zattia: 'local', stunned: 'local' }

export function I({ k, c = '' }: { k: string; c?: string }) {
  return <svg className={`ic ${c}`} viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ICONOS_CAMBIO[k] ?? '' }} />
}
export const Cu = ({ k, tono, tam = '' }: { k: string; tono: string; tam?: string }) => <span className={`cu ${tam} c-${tono}`}><I k={k} c={tam === 's' ? 'ic16' : ''} /></span>

/** La funda dibujada en su color (la maqueta). */
export function Funda({ valores, w = 40 }: { valores: string[]; w?: number }) {
  const f = colorDe(valores) ?? '#cbd5e1'
  const h = Math.round(w * 1.35)
  return (
    <svg width={w} height={h} viewBox="0 0 40 54" aria-hidden="true" style={{ flex: 'none' }}>
      <rect x="5" y="2" width="30" height="50" rx="7" fill={f} stroke="rgba(16,24,40,.22)" strokeWidth="1.2" />
      <rect x="9" y="6" width="11" height="12" rx="3.5" fill="rgba(16,24,40,.18)" />
      <circle cx="12.5" cy="9.5" r="2" fill="rgba(255,255,255,.65)" /><circle cx="16.5" cy="14" r="2" fill="rgba(255,255,255,.65)" />
      <path d="M28 8v38" stroke="rgba(255,255,255,.35)" strokeWidth="2" strokeLinecap="round" />
    </svg>
  )
}
/**
 * La foto del producto en Tienda Nube, CHICA: `-100-0.webp` pesa ~3 KB contra ~1,1 MB de la original (medido 13-dic, STAR CASE).
 * Sale del catálogo de la tienda que ya bajan Reposición, Márgenes y la Sesión de fotos (`useTnImages`: una bajada por pestaña,
 * con caché de una hora del otro lado); el navegador baja sólo las fotos que se ven (`loading="lazy"`).
 */
export const fotoChica = (src: string) => src.replace(/-\d+-\d+\.(png|jpe?g|webp|gif)(\?.*)?$/i, '-100-0.webp')
/** El buscador de fotos de una línea: por SKU y si no por nombre (`imagenDe`); `null` mientras baja el catálogo o si no hay foto. */
export function useFotoTN(linea: string): (nombre: string | null | undefined, sku?: string | null) => string | null {
  const idx = useTnImages(linea as Linea)
  // El renglón de TN trae la variante en el nombre («STAR CASE (iPhone 12, Rosa)»): se busca por el nombre del producto.
  return (nombre, sku) => (idx && (nombre || sku) ? imagenDe({ sku: sku || null, name: String(nombre ?? '').replace(/\s*\(.*\)\s*$/, '') }, idx) : null)
}
/** La foto, o lo de antes (la funda dibujada) mientras no hay. */
export function Miniatura({ foto, w = 40, si_no }: { foto: string | null; w?: number; si_no: React.ReactNode }) {
  const [rota, setRota] = useState(false)
  if (!foto || rota) return <>{si_no}</>
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={fotoChica(foto)} alt="" width={w} height={Math.round(w * 1.35)} loading="lazy" decoding="async" onError={() => setRota(true)}
    style={{ flex: 'none', objectFit: 'cover', borderRadius: 6, background: '#f1f5f9' }} />
}
export const Dot = ({ valores }: { valores: string[] }) => <span className="dot" style={{ background: colorDe(valores) ?? '#cbd5e1' }} />
/** Los chips de la variante: cada valor (modelo, color, talle). */
export const ChipsVar = ({ valores }: { valores: string[] }) => <>{valores.map((v, i) => <span key={i} className="mini">{colorDe([v]) ? <Dot valores={[v]} /> : null}{v}</span>)}</>

/** El producto con su variante (modelo de funda, color): «STAR CASE · iPhone 16 Pro Max · Gris». */
const conVariante = (p: ProductoPedidoTN) => [p.nombreProducto ?? p.nombre ?? '', ...p.valores].filter(Boolean).join(' · ')
type Variante = { product_id: number; size_id: number }
type Ren = { p: ProductoPedidoTN; estado: '' | 'eliminado' | 'cambiado'; por: ItemCatalogoTN | null }
type Estado = { ren: Ren[]; nuevos: ItemCatalogoTN[]; motivo: string; tildes: { prog?: boolean; cupon?: boolean; medio?: boolean }; notificar: boolean; bonif: boolean; bonifM: number | null; forma: string | null; busca: number | 'nuevo' | null; q: string }

export function CambiarProductoTN({ marca, tienda, tnId, ventaId, ventaRef, eliminar = null, incidencia = null, onCerrar, onCambio }: {
  marca: MarcaErp; tienda: string; tnId: number; ventaId: string | null; ventaRef: string
  /** «Producto no encontrado» (Bruno 29-dic): la variante que ya entra eliminada, con motivo «Sin stock». */ eliminar?: Variante | null
  /** Lo que la preparación no encontró: con «Sin stock» se ajusta en el Depósito, si así queda en 0 (`seAjustan`). */ incidencia?: IncidenciaNoEncontrado | null
  onCerrar: () => void; onCambio: (texto: string, r: ResultadoCambioTN) => void
}) {
  const noEncontrados = incidencia?.productos.filter((x) => x.estado === 'falta') ?? []
  const esVariante = (p: ProductoPedidoTN, v: Variante | null) => !!v && !!p.erp && Number(p.erp.product_id) === v.product_id && Number(p.erp.size_id) === v.size_id
  const [d, setD] = useState<DatosCambioTN | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [E, setE] = useState<Estado | null>(null)
  // `para`: el carrito al que corresponde el progresivo; si el carrito cambió y todavía ⛔ volvió Resorty, está «cargando».
  const [prog, setProg] = useState<{ monto: number; texto: string | null; para: string }>({ monto: 0, texto: null, para: '' })
  const [confirmando, setConfirmando] = useState(false)
  const [aplicando, setAplicando] = useState(false)
  const ref = useRef<string | null>(null)
  const fotoDe = useFotoTN(tienda)

  useEffect(() => {
    leerCambioTN({ marca, tienda, tnId, ventaId })
      .then((x) => { setD(x); setProg({ monto: x.progresivo?.monto ?? 0, texto: x.progresivo?.texto ?? null, para: '' }); setE({ ren: x.pedido.productos.map((p) => ({ p, estado: esVariante(p, eliminar) ? 'eliminado' : '', por: null })), nuevos: [], motivo: x.pedido.productos.some((p) => esVariante(p, eliminar)) ? 'Sin stock' : '', tildes: {}, notificar: false, bonif: false, bonifM: null, forma: null, busca: null, q: '' }) })
      .catch((e) => setError(e instanceof Error ? e.message : 'No se pudo leer el pedido.'))
  }, [marca, tienda, tnId, ventaId, eliminar])

  // Cómo queda el pedido: lo que sigue, lo cambiado y lo agregado.
  const final = useMemo(() => {
    if (!E) return []
    const out: { product_id: number; variant_id: number; cantidad: number; precio: number }[] = []
    for (const r of E.ren) {
      if (r.estado === '') out.push({ product_id: r.p.product_id, variant_id: r.p.variant_id, cantidad: r.p.cantidad, precio: r.p.precio })
      if (r.estado === 'cambiado' && r.por) out.push({ product_id: r.por.product_id, variant_id: r.por.variant_id, cantidad: r.p.cantidad, precio: r.por.precio })
    }
    for (const n of E.nuevos) out.push({ product_id: n.product_id, variant_id: n.variant_id, cantidad: 1, precio: n.precio })
    return out
  }, [E])
  const hayCambio = !!E && (E.ren.some((r) => r.estado !== '') || E.nuevos.length > 0)

  // El progresivo del carrito nuevo lo calcula Resorty (Bruno 13-dic): se vuelve a preguntar cuando cambian los productos.
  const claveCarrito = final.map((l) => `${l.variant_id}x${l.cantidad}`).join(',')
  useEffect(() => {
    if (!d || !hayCambio || !final.length) return
    let vivo = true
    const t = setTimeout(() => {
      cotizarCambioTN(marca, tienda, final)
        .then((r) => { if (vivo) setProg({ monto: r.progresivo.monto, texto: r.progresivo.texto, para: claveCarrito }) })
        .catch((e) => { if (vivo) { setProg((p) => ({ ...p, para: claveCarrito })); setError(e instanceof Error ? e.message : 'No se pudo calcular el progresivo.') } })
    }, 250)
    return () => { vivo = false; clearTimeout(t) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [claveCarrito, hayCambio])

  const progCargando = hayCambio && prog.para !== claveCarrito
  if (error && !d) return <Capa onCerrar={onCerrar}><div className="panel"><div className="aviso">{error}</div></div></Capa>
  if (!d || !E) return <Capa onCerrar={onCerrar}><div className="panel" style={{ color: 'var(--mo-mut)' }}>Leyendo…</div></Capa>

  const p = d.pedido
  const pagado = !!ventaId
  // Tienda Nube ⛔ deja editarlo (Bruno 29-dic, #7914): sólo «Eliminar», y ⛔ cambia allá.
  const enParte = devueltoEnParte(p)
  const cuentas = cuentasCambio({ pedido: p, lineas: final, progresivo: hayCambio ? prog.monto : d.progresivo.monto, progresivoTexto: prog.texto, tildes: E.tildes,
    bonificacion: E.bonif ? (E.bonifM ?? Number.MAX_SAFE_INTEGER) : null, forma: E.forma, pagado })
  const salen = E.ren.filter((r) => r.estado !== '')
  // Desde «Producto no encontrado», sacando y sin poner nada en su lugar, la ventana dice lo que hace.
  const soloElimina = (!!eliminar || enParte) && salen.length > 0 && !E.nuevos.length && salen.every((r) => r.estado === 'eliminado'), verbo = soloElimina ? 'Eliminar producto' : 'Cambiar producto'
  const p1 = hayCambio, p2 = p1 && !!E.motivo, p3 = p2 && !cuentas.pideForma || (p2 && !!cuentas.forma)
  const listo = estaListo({ hayCambio, motivo: E.motivo, cuentas, quedanProductos: final.length > 0 }) && !progCargando
  const set = (f: (e: Estado) => Estado) => setE((x) => (x ? f(x) : x))
  const depVenta = d.venta?.deposito ?? DEPOSITO_ONLINE[tienda]
  const nombreUb = (id: string) => d.ubicaciones.find((u) => u.id === id)?.nombre ?? (NOMBRE_DEPOSITO as Record<string, string>)[id] ?? id
  const quedanTras = (r: Ren) => Object.fromEntries(Object.entries(r.p.porUbicacion).map(([u, n]) => [u, u === depVenta ? n - r.p.cantidad : n]))
  const ajustes = E.motivo === 'Sin stock' ? salen.filter((r) => !noEncontrados.some((v) => esVariante(r.p, v))).map((r) => ({ r, quedan: quedanTras(r) as Record<string, number>, ub: depVenta, n: r.p.cantidad })) : []
  if (E.motivo === 'Sin stock' && incidencia) for (const a of seAjustan(incidencia, salen.flatMap((r) => (r.p.erp ? [{ product_id: r.p.erp.product_id, size_id: r.p.erp.size_id, cantidad: r.p.cantidad }] : [])))) {
    const r = salen.find((x) => esVariante(x.p, a))
    if (r && incidencia.deposito) ajustes.push({ r, quedan: {}, ub: incidencia.deposito, n: a.cantidad })
  }

  const paso = (n: number, txt: string, ok: boolean, prev: boolean) => (
    <span className={`paso ${ok ? 'ya' : prev ? 'ahora' : ''}`}><span className="o">{ok ? <I k="check" c="ic14" /> : n}</span>{txt}</span>
  )
  const difPill = (dd: number) => dd > 0 ? <span className="pill t-wa"><I k="sube" />{plata(dd)}</span> : dd < 0 ? <span className="pill t-in"><I k="baja" />{plata(-dd)}</span> : <span className="pill t-ne"><I k="igual" />Mismo precio</span>
  const Lado = ({ nombre, valores, cls }: { nombre: string; valores: string[]; cls: string }) => (
    <div className={`lado ${cls}`}><Miniatura foto={fotoDe(nombre)} w={28} si_no={<Funda valores={valores} w={28} />} /><div style={{ minWidth: 0 }}><div className="n">{nombre}</div><div className="s"><ChipsVar valores={valores} /></div></div></div>
  )
  const AlertaUb = ({ quedan, nombre }: { quedan: Record<string, number>; nombre: string }) => Object.values(quedan).some((n) => n > 0) ? (
    <div className="ajuste alerta"><Cu k="campana" tono="ro" tam="s" /><span className="x"><span>Alerta de stock</span><span>{nombre} · {Object.entries(quedan).map(([u, n]) => `${nombreUb(u)} ${n}`).join(' · ')}</span></span></div>
  ) : null

  const renglon = (r: Ren, i: number) => {
    const nombre = r.p.nombreProducto ?? r.p.nombre ?? ''
    if (r.estado === 'eliminado') return (
      <div key={i} className="tk fuera"><Miniatura foto={fotoDe(nombre, r.p.sku)} w={30} si_no={<Funda valores={r.p.valores} w={30} />} /><div className="x"><div className="n">{nombre}</div><div className="m"><ChipsVar valores={r.p.valores} /></div></div>
        <span className="pr">{plata(r.p.precio * r.p.cantidad)}</span><button className="ib gr" title="Deshacer" aria-label="Deshacer" onClick={() => set((e) => deshacer(e, i))}><I k="volver" c="ic16" /></button></div>
    )
    if (r.estado === 'cambiado' && r.por) return (
      <div key={i} className="swap"><Lado nombre={nombre} valores={r.p.valores} cls="sale" /><span className="flecha"><I k="flecha" c="ic20" /></span><Lado nombre={r.por.nombre} valores={r.por.valores} cls="entra" />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-end' }}>{difPill(r.por.precio - r.p.precio)}<button className="ib gr" title="Deshacer" aria-label="Deshacer" onClick={() => set((e) => deshacer(e, i))}><I k="volver" c="ic16" /></button></div></div>
    )
    return (
      <div key={i} className={`tk ${E.busca === i ? 'activo' : ''}`}><Miniatura foto={fotoDe(nombre, r.p.sku)} w={30} si_no={<Funda valores={r.p.valores} w={30} />} /><div className="x"><div className="n">{nombre}</div><div className="m"><ChipsVar valores={r.p.valores} />{r.p.cantidad > 1 ? <span className="mini">× {r.p.cantidad}</span> : null}</div></div>
        <span className="pr">{plata(r.p.precio * r.p.cantidad)}</span>
        {!enParte && <button className="ib az" title="Cambiar" aria-label={`Cambiar ${nombre}`} onClick={() => set((e) => ({ ...e, busca: i, q: '' }))}><I k="cambio" c="ic16" /></button>}
        <button className="ib ro" title="Eliminar" aria-label={`Eliminar ${nombre}`} onClick={() => set((e) => ({ ...e, busca: null, ren: e.ren.map((x, j) => (j === i ? { ...x, estado: 'eliminado', por: null } : x)) }))}><I k="sacar" c="ic16" /></button></div>
    )
  }

  const aplicar = async () => {
    setConfirmando(false)
    // La referencia del cambio (deduplica el reintento en la venta): se fija al primer intento.
    ref.current ??= `cambio-${tnId}-${Date.now().toString(36)}`
    setAplicando(true)
    setError(null)
    try {
      const r = await cambiarTN({
        marca, tienda, tn_id: tnId, venta_id: ventaId, motivo: E.motivo, ref: ref.current,
        cambiar: E.ren.filter((x) => x.estado !== '').map((x) => ({ linea_id: x.p.linea_id, cantidad: 0 })),
        agregar: [...E.ren.filter((x) => x.estado === 'cambiado' && x.por).map((x) => ({ product_id: x.por!.product_id, variant_id: x.por!.variant_id, cantidad: x.p.cantidad })),
          ...E.nuevos.map((n) => ({ product_id: n.product_id, variant_id: n.variant_id, cantidad: 1 }))],
        tildes: E.tildes, bonificacion: E.bonif ? cuentas.bonificacion : null, forma: cuentas.forma, notificar: E.notificar, ...(noEncontrados.length ? { no_encontrado: true } : {}),
      })
      onCambio(`${ventaId ? `Venta ${ventaRef}` : `Pedido ${p.numero}`} cambiada.${r.aviso ? ` ${r.aviso}` : ''}`, r)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo cambiar el producto.')
      setAplicando(false)
    }
  }

  const q = E.q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const enPedido = new Set(final.map((l) => l.variant_id))
  const ref0 = typeof E.busca === 'number' ? E.ren[E.busca].p.precio : null
  const grupos = E.busca === null ? [] : agrupar(d.catalogo.filter((it) => { const t = `${it.nombre} ${it.valores.join(' ')} ${it.sku ?? ''}`.toLowerCase(); return q.every((w) => t.includes(w)) })).slice(0, 40)
  const tipo = queDiferencia(cuentas.dif)

  return (
    <Capa onCerrar={onCerrar} titulo={<><Cu k="cambio" tono="br" /><div><div className="tt">{verbo}</div><div className="w">{ventaId ? `Venta ${ventaRef} · ` : ''}pedido {p.numero}</div></div></>}
      extra={<>{enParte && <span className="pill t-in"><I k="baja" />Devuelto en parte</span>}<span className="pill t-wa"><I k="caja" />Por empaquetar</span></>}>
      <div className="pasos">{paso(1, 'Productos', p1, true)}<span className="flecha"><I k="flecha" c="ic14" /></span>{paso(2, 'Motivo', p2, p1)}<span className="flecha"><I k="flecha" c="ic14" /></span>{paso(3, 'Diferencia', !!p3 && p2, p2)}</div>
      <div className="cv">
        <div className="panel">
          <div className="h3" style={{ margin: 0 }}>Productos</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {E.ren.map(renglon)}
            {E.nuevos.map((n, j) => (
              <div key={`n${j}`} className="tk nuevo"><Miniatura foto={fotoDe(n.nombre, n.sku)} w={30} si_no={<Funda valores={n.valores} w={30} />} /><div className="x"><div className="n">{n.nombre}</div><div className="m"><ChipsVar valores={n.valores} /></div></div><span className="pr">{plata(n.precio)}</span>
                <button className="ib ro" title="Eliminar" aria-label={`Eliminar ${n.nombre}`} onClick={() => set((e) => ({ ...e, nuevos: e.nuevos.filter((_, k) => k !== j), motivo: e.ren.some((x) => x.estado !== '') || e.nuevos.length > 1 ? e.motivo : '' }))}><I k="sacar" c="ic16" /></button></div>
            ))}
          </div>
          {E.busca !== null ? (
            <div className="pick">
              <div className="pick-top"><span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>{E.busca === 'nuevo' ? <><I k="mas" c="ic16" />Agregar productos</> : <><I k="cambio" c="ic16" />En lugar de {E.ren[E.busca].p.nombreProducto ?? E.ren[E.busca].p.nombre}</>}</span>
                <button className="ib" title="Cerrar" aria-label="Cerrar el buscador" onClick={() => set((e) => ({ ...e, busca: null }))}><I k="x" c="ic16" /></button></div>
              <div className="campo"><I k="lupa" /><input autoFocus placeholder="Escaneá o buscá el producto" value={E.q} autoComplete="off" onChange={(ev) => { const v = ev.target.value; set((e) => ({ ...e, q: v })) }} /></div>
              <div className="lista-res">
                {grupos.length ? grupos.map((g) => (
                  <div key={g.product_id} className="gp">
                    <div className="gp-top"><Miniatura foto={fotoDe(g.nombre, g.items[0].sku)} w={24} si_no={<Funda valores={g.items[0].valores} w={24} />} /><b>{g.nombre}</b><span className="p">{plata(g.precio)}</span><span style={{ marginLeft: 'auto' }}>{ref0 == null ? null : difPill(g.precio - ref0)}</span></div>
                    {g.mods.map((m) => (
                      <div key={m.mod} className="mod"><span>{m.mod}</span><div className="vchips">
                        {m.items.map((it) => { const ok = it.disponible > 0 && !!it.erp && !enPedido.has(it.variant_id); return (
                          <button key={it.variant_id} className="vchip" disabled={!ok} title={`${it.valores.join(' · ')} · stock ${it.disponible}`}
                            onClick={() => set((e) => (e.busca === 'nuevo' ? { ...e, nuevos: [...e.nuevos, it], busca: null, q: '' } : { ...e, ren: e.ren.map((x, k) => (k === e.busca ? { ...x, estado: 'cambiado', por: it } : x)), busca: null, q: '' }))}>
                            <Dot valores={it.valores} />{m.chip(it)}<span className={`st ${it.disponible === 1 ? 'uno' : ''}`}>{it.disponible}</span></button>) })}
                      </div></div>
                    ))}
                  </div>
                )) : <div style={{ fontSize: 13, color: 'var(--mo-mut)', padding: '8px 2px' }}>Ningún producto coincide con «{E.q}».</div>}
              </div>
            </div>
          ) : enParte ? <div className="aviso">Este pedido ya tiene plata devuelta: podés eliminar un producto. En Tienda Nube el pedido no cambia.</div>
            : <button className="mas" onClick={() => set((e) => ({ ...e, busca: 'nuevo', q: '' }))}><I k="mas" c="ic16" />Agregar productos</button>}
          {p1 && (
            <section style={{ borderTop: '1px solid var(--mo-line)', paddingTop: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="h3" style={{ margin: 0 }}>Motivo</div>
              <div className="tiles">{MOTIVOS.map((m: string, k: number) => <button key={m} className={`tile ${E.motivo === m ? 'on' : ''}`} onClick={() => set((e) => ({ ...e, motivo: m }))}><Cu k={['cajavacia', 'pide', 'puntos'][k]} tono="ne" tam="s" />{m}</button>)}</div>
              {ajustes.map(({ r, quedan, ub, n }, k) => (
                <div key={k}>
                  <div className="ajuste"><Cu k="ajuste" tono="am" tam="s" /><span className="x"><span>Ajuste de stock · {nombreUb(ub)}</span><span>{conVariante(r.p)}</span></span><span className="q">− {n}</span></div>
                  <AlertaUb quedan={quedan} nombre={conVariante(r.p)} />
                </div>
              ))}
            </section>
          )}
        </div>
        <div className="panel" style={{ gap: 14 }}>
          {Math.abs(cuentas.ahora - cuentas.antes) > 0.01
            ? <div className="antes-ahora"><div><div className="k">Antes</div><div className="a num">{plata(cuentas.antes)}</div></div><span className="flecha"><I k="flecha" c="ic20" /></span><div><div className="k">Ahora</div><div className="z num">{plata(cuentas.ahora)}</div></div></div>
            : <div className="antes-ahora" style={{ gridTemplateColumns: 'minmax(0,1fr)' }}><div><div className="k">Total</div><div className="z num">{plata(cuentas.antes)}</div></div></div>}
          {p1 && pagado && (tipo === 'cobrar' ? <div className="dif cob"><Cu k="sube" tono="wa" tam="s" /><span>A cobrar</span><b className="num">{plata(cuentas.dif)}</b></div>
            : tipo === 'devolver' ? <div className="dif dev"><Cu k="baja" tono="in" tam="s" /><span>A devolver</span><b className="num">{plata(-cuentas.dif)}</b></div>
              : <div className="dif igual"><Cu k="check" tono="ok" tam="s" /><span>Sin diferencia</span></div>)}
          {cuentas.pideForma && (
            <div><span className="lbl">Forma de pago</span><div className="tiles" style={{ gridTemplateColumns: 'repeat(2,minmax(0,1fr))' }}>
              {cuentas.formas.map((f: string) => <button key={f} className={`tile ${cuentas.forma === f ? 'on' : ''}`} onClick={() => set((e) => ({ ...e, forma: f }))}><Cu k={f === 'Efectivo' ? 'billete' : 'banco'} tono="ok" tam="s" />{f}<span className="pc">−{f === 'Efectivo' ? 15 : 10}%</span></button>)}
            </div></div>
          )}
          {(cuentas.puedeBonificar || E.bonif) && (
            <>
              <label className={`sw ${E.bonif ? 'on' : ''}`}><Cu k="regalo" tono="pk" tam="s" /><span className="x">Bonificar la diferencia<small>{plata(cuentas.bruto)}</small></span>
                <input type="checkbox" checked={E.bonif} onChange={(ev) => { const v = ev.target.checked; set((e) => ({ ...e, bonif: v, bonifM: null })) }} /><span className="tg" /></label>
              {E.bonif && (
                <div className="bonm"><span className="campo chico">$<input inputMode="numeric" aria-label="Bonificación" value={Math.round(cuentas.bonificacion)} onChange={(ev) => { const v = Number(String(ev.target.value).replace(/\D/g, '')); set((e) => ({ ...e, bonifM: v > 0 ? v : 0 })) }} /></span>
                  <button className={`bch ${cuentas.bonificacion >= cuentas.bruto ? 'on' : ''}`} onClick={() => set((e) => ({ ...e, bonifM: null }))}>Toda</button>
                  <button className="bch" onClick={() => set((e) => ({ ...e, bonifM: Math.round(cuentas.bruto * 0.5) }))}>50%</button></div>
              )}
            </>
          )}
          <div><span className="lbl">Descuentos</span>
            {cuentas.descuentos.map((x: { k: string; nombre: string; antes: number; monto: number; on: boolean; fijo?: boolean }) => x.fijo
              ? <div key={x.k} className="dr"><span style={{ display: 'flex', gap: 8, alignItems: 'center' }}><I k="etiqueta" c="ic14" />{x.nombre}</span><span className="num">− {plata(x.monto)}</span></div>
              : <div key={x.k} className={`dr ${x.on ? '' : 'off'}`}><label><input type="checkbox" checked={x.on} onChange={(ev) => { const v = ev.target.checked; set((e) => ({ ...e, tildes: { ...e.tildes, [x.k]: v } })) }} />{x.nombre}</label>
                <span className="num">{Math.abs(x.antes - x.monto) > 0.01 ? <><s style={{ color: 'var(--mo-mut2)' }}>− {plata(x.antes)}</s> </> : null}{x.k === 'prog' && progCargando ? '…' : `− ${plata(x.monto)}`}</span></div>)}
            {cuentas.descForma > 0 && <div className="dr"><span style={{ display: 'flex', gap: 8, alignItems: 'center' }}><I k="etiqueta" c="ic14" />{cuentas.forma} {cuentas.porcentaje}% · diferencia</span><span className="num">− {plata(cuentas.descForma)}</span></div>}
            {cuentas.bonificacion > 0 && <div className="dr"><span style={{ display: 'flex', gap: 8, alignItems: 'center' }}><I k="regalo" c="ic14" />Bonificación</span><span className="num">− {plata(cuentas.bonificacion)}</span></div>}
          </div>
          {!enParte && <label className={`sw ${E.notificar ? 'on' : ''}`}><Cu k="campana" tono="in" tam="s" /><span className="x">Notificar al cliente por e-mail</span>
            <input type="checkbox" checked={E.notificar} onChange={(ev) => { const v = ev.target.checked; set((e) => ({ ...e, notificar: v })) }} /><span className="tg" /></label>}
          {cuentas.noCierra && <div className="aviso">Los descuentos del pedido {p.numero} no cierran en Tienda Nube.</div>}
          {error && <div className="aviso">{error}</div>}
          <button className="b p ancho" disabled={!listo || aplicando} onClick={() => setConfirmando(true)}><I k="cambio" c="ic16" />{aplicando ? (soloElimina ? 'Eliminando…' : 'Cambiando…') : verbo}</button>
        </div>
      </div>
      {confirmando && (
        <div className="velo" style={{ zIndex: 80 }}><div className="fondo" style={{ background: 'rgba(16,24,40,.45)' }} onClick={() => setConfirmando(false)} />
          <div className="dlg" role="dialog" aria-modal="true">
            <div className="hd"><Cu k="cambio" tono="br" tam="l" /><div><p>¿{soloElimina ? 'Eliminar' : 'Cambiar'} el producto {ventaId ? `de la venta ${ventaRef}` : `del pedido ${p.numero}`}?</p><span className="pill t-ne" style={{ marginTop: 4 }}>{E.motivo}</span></div></div>
            <div className="bd">
              {E.ren.map((r, k) => r.estado === 'eliminado' ? <div key={k} className="rq"><span className="pill t-ro" style={{ textDecoration: 'line-through' }}>{r.p.nombreProducto ?? r.p.nombre} · {r.p.valores.join(' ')}</span></div>
                : r.estado === 'cambiado' && r.por ? <div key={k} className="rq"><span className="pill t-ro" style={{ textDecoration: 'line-through' }}>{r.p.nombreProducto ?? r.p.nombre} · {r.p.valores.join(' ')}</span><I k="flecha" c="ic14" /><span className="pill t-ok">{r.por.nombre} · {r.por.valores.join(' ')}</span></div> : null)}
              {E.nuevos.map((n, k) => <div key={`c${k}`} className="rq"><span className="pill t-ok"><I k="mas" />{n.nombre} · {n.valores.join(' ')}</span></div>)}
              <div className="cuentas" style={{ marginTop: 6 }}>
                <div className="r"><span style={{ color: 'var(--mo-mut)' }}>Total</span><span className="num"><s style={{ color: 'var(--mo-mut2)' }}>{plata(cuentas.antes)}</s> → <b>{plata(cuentas.ahora)}</b></span></div>
                {pagado && tipo !== 'igual' && <div className="r" style={{ color: tipo === 'devolver' ? 'var(--mo-info)' : 'var(--mo-warning-ink)', fontWeight: 700 }}><span>{tipo === 'devolver' ? 'A devolver' : 'A cobrar'}{tipo === 'cobrar' && cuentas.forma ? ` · ${cuentas.forma}` : ''}</span><span className="num">{plata(Math.abs(cuentas.dif))}</span></div>}
                {cuentas.bonificacion > 0 && <div className="r" style={{ color: 'var(--mo-success-ink)' }}><span>Bonificación</span><span className="num">− {plata(cuentas.bonificacion)}</span></div>}
              </div>
              {ajustes.map(({ r, quedan, ub, n }, k) => (
                <div key={`a${k}`}><div className="ajuste"><Cu k="ajuste" tono="am" tam="s" /><span className="x"><span>Ajuste de stock · {nombreUb(ub)}</span><span>{conVariante(r.p)}</span></span><span className="q">− {n}</span></div>
                  <AlertaUb quedan={quedan} nombre={conVariante(r.p)} /></div>
              ))}
              {E.notificar && <div className="rq" style={{ color: 'var(--mo-info)', fontWeight: 600 }}><I k="campana" c="ic16" />Notificar al cliente por e-mail</div>}
            </div>
            <div className="ft"><button className="b" onClick={() => setConfirmando(false)}>Volver</button><button className="b p" onClick={() => void aplicar()}><I k="cambio" c="ic16" />{verbo}</button></div>
          </div>
        </div>
      )}
    </Capa>
  )
}

function deshacer(e: Estado, i: number): Estado {
  const ren = e.ren.map((x, j) => (j === i ? { ...x, estado: '' as const, por: null } : x))
  return { ...e, ren, motivo: ren.some((x) => x.estado !== '') || e.nuevos.length ? e.motivo : '' }
}

/** El buscador agrupado por producto y, adentro, por modelo (lo que no es color); el chip es el color (o lo que queda). */
export function agrupar<T extends Pick<ItemCatalogoTN, 'product_id' | 'nombre' | 'valores' | 'precio'>>(items: T[]) {
  const porProducto = new Map<number, T[]>()
  for (const it of items) { const l = porProducto.get(it.product_id) ?? []; l.push(it); porProducto.set(it.product_id, l) }
  return [...porProducto.entries()].map(([product_id, its]) => {
    const modDe = (it: T) => it.valores.filter((v) => !colorDe([v])).join(' · ') || ' '
    const mods = new Map<string, T[]>()
    for (const it of its) { const k = modDe(it); const l = mods.get(k) ?? []; l.push(it); mods.set(k, l) }
    const chip = (it: T) => it.valores.filter((v) => colorDe([v])).join(' ') || it.valores.at(-1) || ''
    return { product_id, nombre: its[0].nombre, precio: its[0].precio, items: its, mods: [...mods.entries()].map(([mod, l]) => ({ mod, items: l, chip })) }
  }).sort((a, b) => a.nombre.localeCompare(b.nombre))
}

/** La capa de la ventana (la de la maqueta: `.velo` + `.ficha` ancha), bajo `.ctn`. */
export function Capa({ children, onCerrar, titulo, extra }: { children: React.ReactNode; onCerrar: () => void; titulo?: React.ReactNode; extra?: React.ReactNode }) {
  useEffect(() => {
    const k = (ev: KeyboardEvent) => { if (ev.key === 'Escape') onCerrar() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onCerrar])
  return (
    <div className="ctn">
      <div className="velo" style={{ zIndex: 70 }}><div className="fondo" style={{ background: 'rgba(16,24,40,.45)' }} />
        <aside className="ficha" style={{ width: 'min(1080px,100%)' }} role="dialog" aria-modal="true" aria-label="Cambiar producto">
          <div className="fh">{titulo}<span style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center' }}>{extra}<button className="ib" aria-label="Cerrar" onClick={onCerrar}><I k="x" /></button></span></div>
          {children}
        </aside>
      </div>
    </div>
  )
}
