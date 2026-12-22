'use client'
/**
 * LO QUE VUELVE Y LO QUE SE AGREGA en el cambio con envío (Bruno 18-dic-2026, Tablero 2557, parte 5). Las ventanas de la ficha:
 *   · `Etiqueta`     la que sale (y la de vuelta, en «Vuelve primero»), con su PDF
 *   · `Recibir`      dónde llegó el producto y cómo está · `NoVolvio`, sólo Administración
 *   · `Agregar` / `Sacar`  productos de más en el mismo envío, hasta «Enviar a preparar»
 * Qué se puede y cuándo lo dice el motor (`motor/venta/cambio-envio.core.mjs`), que lo vuelve a mirar al guardar.
 */
import { useEffect, useState } from 'react'
import { leerCambioEnvio, type DatosCambioEnvio, type ItemCambioEnvio } from '@/lib/erp/cliente'
import { nombreCamino, TRANSPORTES } from '@/lib/erp/cambio-envio.core.js'
import { leerSeguimiento, RECIBE_EN } from '@/motor/venta/cambio-envio.core.mjs'
import { plata } from '@/lib/erp/ventas-lista.core.js'
import { BuscadorEnvio, conVariante } from './BuscadorEnvio'
import { Cu, I, useFotoTN } from './CambiarProductoTN'
import { conCantidad, nombreDeposito, useAccion, type PropsPlata } from './cambioEnvioAccion'
import { Dialogo } from './DiferenciaVenta'
import { PdfEtiqueta } from './PdfEtiqueta'

const Productos = ({ de, tono }: { de: { nombre: string; cantidad: number }[]; tono: string }) => <div className="adx">{de.map((x, i) => <span key={i} className={`pill ${tono}`}>{conCantidad(x)}</span>)}</div>

/** La etiqueta se hace afuera (Andreani o el Correo): acá queda con qué transporte va, su código y el PDF. Se pueden cargar juntas o de a una. */
export function Etiqueta(p: PropsPlata) {
  const { c, onCerrar } = p
  const g = useAccion(p)
  const [transporte, setTransporte] = useState(c.transporte ?? '')
  const [ida, setIda] = useState(c.seguimiento ?? ''), [vuelta, setVuelta] = useState(c.seguimiento_vuelta ?? '')
  const [pdf, setPdf] = useState(c.etiqueta_url ?? null), [pdfVuelta, setPdfVuelta] = useState(c.etiqueta_vuelta_url ?? null)
  const [subiendo, setSubiendo] = useState(0)
  const ocupado = (si: boolean) => setSubiendo((n) => n + (si ? 1 : -1))
  const dos = c.camino === 'primero', conVuelta = dos && !c.recibido_en
  const cod = { ida: leerSeguimiento(ida) as string | null, vuelta: leerSeguimiento(vuelta) as string | null }
  const cambio = {
    ...(cod.ida && cod.ida !== c.seguimiento ? { seguimiento: cod.ida } : {}), ...(pdf !== (c.etiqueta_url ?? null) ? { archivo: pdf } : {}),
    ...(conVuelta && cod.vuelta && cod.vuelta !== c.seguimiento_vuelta ? { seguimiento_vuelta: cod.vuelta } : {}), ...(conVuelta && pdfVuelta !== (c.etiqueta_vuelta_url ?? null) ? { archivo_vuelta: pdfVuelta } : {}),
  }
  // Lo que se escribió tiene que ser un código; un PDF va siempre con el suyo.
  const mal = (txt: string, codigo: string | null, url: string | null) => (txt.trim() ? !codigo : !!url)
  const vacio = (!!c.seguimiento && !ida.trim()) || (conVuelta && !!c.seguimiento_vuelta && !vuelta.trim())
  const traba = subiendo > 0 || vacio || mal(ida, cod.ida, pdf) || (conVuelta && mal(vuelta, cod.vuelta, pdfVuelta)) || !(cod.ida || cod.vuelta) || (!Object.keys(cambio).length && transporte === c.transporte)
  const campo = (t: string, txt: string, poner: (x: string) => void, primero: boolean, etiqueta: string, url: string | null, ponerUrl: (u: string | null) => void) => (
    <div><span className="lbl">{t}</span><div className="campo monto"><I k="etiqueta" /><input autoFocus={primero} autoComplete="off" aria-label={t} maxLength={60} value={txt} onChange={(e) => poner(e.target.value)} /></div>
      <PdfEtiqueta nombre={etiqueta} url={url} poner={ponerUrl} ocupado={ocupado} /></div>
  )
  return (
    <Dialogo titulo={`Etiqueta · venta ${p.ventaRef}`} icono="etiqueta" ok="Guardar" traba={traba} trabajando={g.trabajando} error={g.error} onCerrar={onCerrar}
      onOk={() => g.hacer({ accion: 'etiqueta', transporte, ...cambio }, () => 'Etiqueta guardada.')}>
      <div className="cuentas"><div className="r"><span>Retorno</span><b>{nombreCamino(c.camino)}</b></div></div>
      <div><span className="lbl">Transporte</span>
        <div className="tiles dos">{TRANSPORTES.map((t) => { const no = c.camino === 'inversa' && t !== 'Andreani'; return (
          <button key={t} type="button" className={`tile bajo ${transporte === t ? 'on' : ''}`} aria-pressed={transporte === t} disabled={no} title={no ? 'La logística inversa es sólo por Andreani.' : undefined} onClick={() => setTransporte(t)}><Cu k="camion" tono="in" tam="s" />{t}</button>) })}</div></div>
      {conVuelta && campo('Código de seguimiento · vuelta', vuelta, setVuelta, true, 'Etiqueta de vuelta', pdfVuelta, setPdfVuelta)}
      {campo(dos ? 'Código de seguimiento · ida' : 'Código de seguimiento', ida, setIda, !conVuelta, dos ? 'Etiqueta de ida' : 'Etiqueta', pdf, setPdf)}
    </Dialogo>
  )
}

const ESTADOS = [['vender', 'Para vender', 'check', 'ok'], ['falla', 'Con falla', 'x', 'wa']] as const
export function Recibir(p: PropsPlata) {
  const { c, marca, ventaRef } = p
  const g = useAccion(p)
  const [deposito, setDeposito] = useState('')
  const [estado, setEstado] = useState<'vender' | 'falla' | ''>('')
  return (
    <Dialogo titulo={`¿Recibir el producto de la venta ${ventaRef}?`} icono="retorno" iconoOk="check" ok="Recibir" traba={!deposito || !estado} trabajando={g.trabajando} error={g.error} onCerrar={p.onCerrar}
      onOk={() => g.hacer({ accion: 'recibir', deposito, estado: estado as 'vender' }, () => `Recibido en ${nombreDeposito(deposito)}.`)}>
      <Productos de={c.sale} tono="t-ne" />
      <div><span className="lbl">Llegó a</span><div className="tiles dos">{(RECIBE_EN[marca] as string[]).map((d) => (
        <button key={d} type="button" className={`tile bajo ${deposito === d ? 'on' : ''}`} aria-pressed={deposito === d} onClick={() => setDeposito(d)}><Cu k={d === 'local' ? 'tienda' : 'caja'} tono="vi" tam="s" />{nombreDeposito(d)}</button>))}</div></div>
      <div><span className="lbl">Estado</span><div className="tiles dos">{ESTADOS.map(([k, t, ic, tono]) => (
        <button key={k} type="button" className={`tile bajo ${estado === k ? 'on' : ''}`} aria-pressed={estado === k} onClick={() => setEstado(k)}><Cu k={ic} tono={tono} tam="s" />{t}</button>))}</div></div>
      {estado === 'falla' && <div className="cuentas"><div className="r"><span>Ajuste de stock</span><span>Con falla</span></div></div>}
    </Dialogo>
  )
}

export function NoVolvio(p: PropsPlata) {
  const g = useAccion(p)
  return (
    <Dialogo titulo={`¿El producto de la venta ${p.ventaRef} no volvió?`} icono="retorno" ok="No volvió" traba={false} trabajando={g.trabajando} error={g.error} onCerrar={p.onCerrar}
      onOk={() => g.hacer({ accion: 'no-volvio' }, () => `Venta ${p.ventaRef}: cambio cerrado.`)}>
      <Productos de={p.c.sale} tono="t-ne" />
      <div className="cuentas"><div className="r"><span>Gasto de post-venta</span><span>al costo</span></div><div className="r"><span>Cambio</span><span>Cerrado</span></div></div>
    </Dialogo>
  )
}

export function Agregar(p: PropsPlata) {
  const { c, marca, linea, ventaRef } = p
  const g = useAccion(p)
  const fotoDe = useFotoTN(linea)
  const [d, setD] = useState<DatosCambioEnvio | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [mas, setMas] = useState<ItemCambioEnvio[]>([])
  useEffect(() => {
    let vivo = true
    leerCambioEnvio(marca, c.venta_id).then((x) => { if (vivo) setD(x) }).catch((e) => { if (vivo) setError(e instanceof Error ? e.message : 'No se pudo leer el stock.') })
    return () => { vivo = false }
  }, [marca, c.venta_id])
  return (
    <Dialogo titulo={`Agregar producto · venta ${ventaRef}`} icono="cambio" ok={mas.length ? `Agregar · ${plata(mas.reduce((s, x) => s + x.precio, 0))}` : 'Agregar'} traba={!mas.length} trabajando={g.trabajando} error={g.error ?? error} onCerrar={p.onCerrar}
      onOk={() => g.hacer({ accion: 'agregar', variantes: mas.map((x) => String(x.variant_id)) }, () => (mas.length === 1 ? 'Producto agregado.' : `${mas.length} productos agregados.`))}>
      <Agregados mas={mas} sacar={(i) => setMas((l) => l.filter((_, j) => j !== i))} />
      {d ? <BuscadorEnvio catalogo={d.catalogo} usadas={(v) => mas.filter((x) => x.variant_id === v).length} fotoDe={fotoDe} onElegir={(it) => setMas((l) => [...l, it])} /> : !error && <span style={{ color: 'var(--mo-mut)' }}>Leyendo…</span>}
    </Dialogo>
  )
}

/** Los que se suman al envío, a precio de lista. */
export const Agregados = ({ mas, sacar }: { mas: ItemCambioEnvio[]; sacar: (i: number) => void }) => (!mas.length ? null : (
  <div className="adx">{mas.map((x, i) => <span key={i} className="pill t-ok">+ {conVariante(x)} · {plata(x.precio)}<BotonSacar nombre={conVariante(x)} onClick={() => sacar(i)} /></span>)}</div>
))
export const BotonSacar = ({ nombre, onClick, disabled }: { nombre: string; onClick: () => void; disabled?: boolean }) => (
  <button type="button" aria-label={`Sacar ${nombre}`} title="Sacar" disabled={disabled} onClick={onClick} style={{ height: 18, width: 18, marginLeft: 4, padding: 0, border: 0, background: 'none', color: 'inherit', cursor: 'pointer' }}><I k="x" c="ic14" /></button>
)

export function Sacar(p: PropsPlata & { n: number }) {
  const g = useAccion(p)
  const x = p.c.entra.find((l) => l.n === p.n)
  return (
    <Dialogo titulo="¿Sacar el producto?" icono="cambio" ok="Sacar" traba={!x} trabajando={g.trabajando} error={g.error} onCerrar={p.onCerrar} onOk={() => g.hacer({ accion: 'sacar', n: p.n }, () => 'Producto sacado.')}>
      {x && <><Productos de={[x]} tono="t-ok" /><div className="cuentas"><div className="r"><span>Diferencia</span><span className="num">− {plata(x.precio * x.cantidad)}</span></div></div></>}
    </Dialogo>
  )
}
