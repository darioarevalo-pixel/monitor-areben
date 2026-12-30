'use client'

/** Compra sugerida de un proveedor: un renglón por producto, que se abre con las cantidades y de dónde salen. */
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Badge, Button, Lightbox } from '@/components/ui'
import { diaCorto, pesos } from '@/lib/compras-flores/core'
import { DIAS_A_CUBRIR, DIAS_SI_REPONE } from '@/lib/compra-sugerida/core'
import { deLaLista, LISTAS, resumenDe, type EnLista } from '@/lib/compra-sugerida/lista'
import type { Lista, PlanDeCompra, Reglas, Respuesta, VarianteSugerida } from '@/lib/compra-sugerida/tipos'
import { Foto } from './partes'

type Contesto = Exclude<Respuesta, 'repone'>
const CONTESTO: Record<Contesto, string> = { sin_stock: 'Proveedor sin stock', discontinuado: 'Discontinuado' }
const NIVEL = { super: 'Súper ganador', ganador: 'Ganador' } as const
const uno = (n: number) => n.toLocaleString('es-AR', { maximumFractionDigits: 1 })
const textoDe = (r: { respuesta: Respuesta }) => CONTESTO[r.respuesta as Contesto]

export function TarjetaSugerida({ lista, sinCantidad, onAbrir }: { lista: EnLista[]; sinCantidad: boolean; onAbrir: () => void }) {
  const r = resumenDe(lista)
  const partes = [`${r.productos} productos`, ...(sinCantidad ? [] : [`${r.unidades} u.`, ...(r.costo !== null ? [pesos(r.costo)] : [])])]
  return (
    <button type="button" className="cf-toca cf-sugerida" style={{ height: 'auto' }} onClick={onAbrir}>
      <span className="cf-fila">
        <span className="cf-crece" style={{ display: 'grid', gap: 4 }}>
          <strong>Compra sugerida</strong>
          <span className="cf-num">{r.productos ? partes.join(' · ') : 'Sin productos sugeridos'}</span>
          <span className="cf-chapas">
            {r.sin > 0 && <Badge tone="danger">{r.sin} sin stock</Badge>}
            {r.productos > r.sin && <Badge tone="warning">{r.productos - r.sin} con poco stock</Badge>}
          </span>
        </span>
        <span className="cf-mut" aria-hidden>›</span>
      </span>
    </button>
  )
}

/** − cantidad +. */
export function Pasos({ n, nombre, onCambiar }: { n: number; nombre: string; onCambiar: (n: number) => void }) {
  return (
    <span className="cf-pasos">
      <button type="button" style={{ height: 44 }} aria-label={`Menos ${nombre}`} disabled={!n} onClick={() => onCambiar(n - 1)}>−</button>
      <b className={n ? undefined : 'cf-mut'}>{n}</b>
      <button type="button" style={{ height: 44 }} aria-label={`Más ${nombre}`} onClick={() => onCambiar(n + 1)}>+</button>
    </span>
  )
}

function Calculo({ g, proveedor, reglas }: { g: EnLista; proveedor: string; reglas: Reglas }) {
  const camino = g.variantes.some((v) => v.camino)
  const ultimo = (n: string) => [...g.ingresos].reverse().find((i) => i.variantes[n] > 0)
  const de = { 30: 'Ventas de los últimos 30 días, sólo los días con stock', historia: 'Casi sin stock en los últimos 30 días: todas sus ventas, sólo los días con stock', agotado: 'Sin stock hace rato: ventas de cuando había' }[g.base]
  const notas = [
    de, g.evento && 'Más de la mitad se vendió en evento: cuenta sólo lo vendido a lista', g.oferta > 0 && `${g.oferta} vendidas en oferta, no cuentan`,
    g.jean ? (reglas.curva ? `Según la curva de ${proveedor}` : 'Según la curva general') : 'Mínimo 3 por color',
    ...reglas.nuevas.filter((n) => g.variantes.some((v) => v.nueva && v.n === n.nombre)).map((n) => `${n.nombre}: mínimo ${n.minimo} por modelo`),
  ].filter(Boolean) as string[]
  return (
    <div className="cf-calculo">
      <table className="cf-num">
        <thead><tr><th>Variante</th><th>Por semana</th><th>Días</th><th>Stock</th>{camino && <th>En camino</th>}<th>Falta</th></tr></thead>
        <tbody>
          {g.variantes.filter((v) => !v.nueva).map((v) => {
            const i = ultimo(v.n)
            return (
              <tr key={v.n}>
                <td>{v.n}
                  {v.volo && <span className="cf-nota cf-aviso">{v.volo.unidades} vendidas en {v.volo.dias} {v.volo.dias === 1 ? 'día' : 'días'}</span>}
                  {i && <span className="cf-nota cf-mut">Ingresó {diaCorto(i.dia)} · {i.variantes[v.n]} u.</span>}
                </td>
                <td>{uno(v.r)}</td><td>{v.dias}</td><td>{v.st}</td>{camino && <td>{v.camino}</td>}<td>{uno(Math.max(0, v.necesita))}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <ul>{notas.map((t) => <li key={t}>{t}</li>)}</ul>
    </div>
  )
}

/** De qué variantes contestó eso el proveedor: se elige y recién ahí se guarda. */
function Contestar({ g, que, onGuardar, onCerrar }: { g: EnLista; que: Contesto; onGuardar: (variantes: (string | null)[]) => void; onCerrar: () => void }) {
  const [elegidas, setElegidas] = useState<(string | null)[]>([])
  const tocar = (n: string | null) => setElegidas((x) => (x.includes(n) ? x.filter((y) => y !== n) : n === null ? [null] : [...x.filter((y) => y !== null), n]))
  return (
    <div className="cf-contesto">
      <strong>{CONTESTO[que]}</strong>
      <div className="mo-chips" role="group" aria-label={CONTESTO[que]}>
        {[null, ...g.variantes.map((v) => v.n)].map((n) => (
          <button key={n ?? '*'} type="button" className="mo-chip" style={{ height: 40 }} aria-pressed={elegidas.includes(n)} onClick={() => tocar(n)}>{n ?? 'Todo el producto'}</button>
        ))}
      </div>
      <div className="cf-dos">
        <Button variant="outline" onClick={onCerrar}>Cancelar</Button>
        <Button variant="solid" tone="brand" disabled={!elegidas.length} onClick={() => onGuardar(elegidas)}>Guardar</Button>
      </div>
    </div>
  )
}

export type Acciones = {
  onCantidad: (g: EnLista, variante: string, n: number) => void
  onLlevar: (g: EnLista) => void
  onSacar: (g: EnLista) => void
  onLargo: (g: EnLista, largo: boolean) => void
  onContestar: (g: EnLista, respuesta: Respuesta, variantes: (string | null)[]) => void
}

function Detalle({ g, proveedor, reglas, dias, acciones }: { g: EnLista; proveedor: string; reglas: Reglas; dias: number; acciones: Acciones }) {
  const [calculo, setCalculo] = useState(false)
  const [que, setQue] = useState<Contesto | null>(null)
  const sin = reglas.cantidad === 'sin'
  const tiene = g.lista !== 'proveedor'
  const largos = g.variantes.filter((v) => v.nivel === 'super')
  const dato = (n: number, t: string, rojo = false) => <span><b className={rojo && !n ? 'cf-cero' : undefined}>{n}</b>{t}</span>
  const fila = (v: VarianteSugerida) => (
    <tr key={v.n}>
      <td>{v.n}
        {v.nivel && <span className="cf-nota cf-nivel">{NIVEL[v.nivel]}</span>}
        {v.respuesta && <span className="cf-nota cf-cero">{textoDe(v.respuesta)} · {diaCorto(v.respuesta.fecha)}</span>}
        {v.nueva && !sin && <span className="cf-nota cf-mut">Variante nueva</span>}
      </td>
      {sin && <td>{v.v7}</td>}<td>{v.v30}</td>{sin && <td>{v.v90}</td>}
      <td className={v.st || v.nueva ? undefined : 'cf-cero'}>{v.nueva && !v.st ? '—' : v.st}</td>
      {!sin && <td>{v.respuesta ? <b className="cf-mut">{v.falta}</b> : <Pasos n={g.cantidades[v.n]} nombre={v.n} onCambiar={(n) => acciones.onCantidad(g, v.n, n)} />}</td>}
    </tr>
  )
  return (
    <div className="cf-detalle">
      {(g.codigo || g.sku) && <div className="cf-mut">{[g.codigo, g.sku].filter(Boolean).join(' · ')}</div>}
      <div className="cf-cuatro-datos cf-num">{dato(g.v7, '7 días')}{dato(g.v30, '30 días')}{dato(g.v90, '90 días')}{dato(g.st, 'Stock', true)}</div>
      <div className="cf-chapas">
        {!g.v30 && g.v90 > 0 && g.ultimaVenta && <Badge tone="warning">Última venta {diaCorto(g.ultimaVenta)}</Badge>}
        {g.reciente && <Badge tone="brand">Nuevo</Badge>}
      </div>
      <dl className="cf-num">
        <dt>Lanzamiento</dt><dd>{g.lanzamiento ? diaCorto(g.lanzamiento) : '—'}</dd>
        <dt>Último reingreso</dt><dd>{g.reingreso ? `${diaCorto(g.reingreso.dia)} · ${g.reingreso.unidades} u.` : 'Sin reingreso'}</dd>
        {g.reingreso && <><dt>Vendidas desde el reingreso</dt><dd>{g.reingreso.vendidas}</dd></>}
      </dl>
      {!sin && tiene && g.opciones && largos.length > 0 && (
        <div className="cf-campo">
          <span>Súper ganador</span>
          <div className="cf-dos" role="group" aria-label="Días del súper ganador">
            {g.opciones.map((o) => (
              <button key={String(o.largo)} type="button" className="cf-opcion cf-num" style={{ height: 'auto' }} aria-pressed={g.largo === o.largo} onClick={() => acciones.onLargo(g, o.largo)}><b>{o.unidades} u.</b>{o.dias} días</button>
            ))}
          </div>
        </div>
      )}
      <table className="cf-num">
        <thead><tr><th>Variante</th>{sin && <th>7 días</th>}<th>30 días</th>{sin && <th>90 días</th>}<th>Stock</th>{!sin && <th>Cantidad</th>}</tr></thead>
        <tbody>{g.variantes.map(fila)}</tbody>
      </table>
      {!sin && (
        <>
          <Button variant="ghost" aria-expanded={calculo} onClick={() => setCalculo(!calculo)}>{calculo ? 'Ocultar cálculo' : `${tiene ? `Sugerido ${g.unidades}` : `Faltan ${g.falta}`} · Ver cálculo`}</Button>
          {calculo && <Calculo g={g} proveedor={proveedor} reglas={reglas} />}
          {que && <Contestar key={que} g={g} que={que} onCerrar={() => setQue(null)} onGuardar={(vs) => { setQue(null); acciones.onContestar(g, que, vs) }} />}
          {tiene ? (
            <>
              <Button variant="solid" tone="brand" fullWidth disabled={!g.elegidas} onClick={() => acciones.onLlevar(g)}>
                {g.llevar ? '✓ ' : ''}Llevar{g.elegidas ? ` · ${g.elegidas} u.${g.costo ? ` · ${pesos(g.elegidas * g.costo)}` : ''}` : ''}
              </Button>
              {g.llevar && <Button variant="outline" fullWidth onClick={() => acciones.onSacar(g)}>Sacar</Button>}
              {!que && <div className="cf-dos">{(Object.keys(CONTESTO) as Contesto[]).map((k) => <Button key={k} variant="outline" onClick={() => setQue(k)}>{CONTESTO[k]}</Button>)}</div>}
            </>
          ) : (
            <>
              {(g.gana || g.ganador) && g.variantes.some((v) => v.respuesta?.respuesta === 'discontinuado') && <div className="cf-chapas"><Badge tone="warning">Buscar en otro proveedor</Badge></div>}
              <Button variant="outline" fullWidth onClick={() => acciones.onContestar(g, 'repone', [null])}>Volver a sugerir</Button>
            </>
          )}
        </>
      )}
      {!sin && reglas.reponeSiempre && dias > DIAS_SI_REPONE && <div className="cf-mut">Repone siempre: hasta {DIAS_SI_REPONE} días.</div>}
    </div>
  )
}

function Renglon({ g, k, sin, abierto, onTocar, onFoto, children }: { g: EnLista; k: Lista; sin: boolean; abierto: boolean; onTocar: () => void; onFoto: () => void; children: React.ReactNode }) {
  const contestadas = g.variantes.flatMap((v) => (v.respuesta ? [v.respuesta] : []))
  const ultima = contestadas.map((r) => r.fecha).sort().at(-1)
  const otra = g.opciones?.find((o) => o.largo !== g.largo)
  const derecha = sin || (k === 'no' && !g.llevar) ? null
    : k === 'proveedor' ? { n: g.falta, t: 'Faltan' } : g.llevar ? { n: `✓ ${g.elegidas}`, t: 'Llevar' }
      : { n: g.unidades, t: otra && g.opciones && g.opciones[0].unidades !== g.opciones[1].unidades ? `${otra.unidades} a ${otra.dias} días` : 'Sugerido' }
  return (
    <div id={`cf-r-${g.id}`} className={`cf-sug${g.llevar ? ' cf-va' : ''}${k === 'proveedor' ? ' cf-apagado' : ''}`}>
      <div className="cf-fila">
        {g.foto ? <button type="button" className="cf-mini" style={{ height: 'auto' }} aria-label={`Ampliar la foto de ${g.nombre}`} onClick={onFoto}><Foto src={g.foto} alt="" ancho={160} /></button> : <span className="cf-mini"><Foto /></span>}
        <button type="button" className="cf-abre" style={{ height: 'auto' }} aria-expanded={abierto} onClick={onTocar}>
          <span className="cf-crece">
            <strong>{g.nombre}</strong>{g.nivel && <i className="cf-nivel"> {NIVEL[g.nivel]}</i>}
            <span className="cf-nota cf-mut cf-num">30 días <b>{g.v30}</b> · Stock <b className={g.st ? undefined : 'cf-cero'}>{g.st}</b></span>
            {k === 'proveedor' && ultima && <span className="cf-nota cf-cero">{contestadas.some((r) => r.respuesta === 'discontinuado') ? CONTESTO.discontinuado : CONTESTO.sin_stock} · {diaCorto(ultima)}</span>}
            {k === 'no' && <span className="cf-nota cf-mut">{g.motivo}</span>}
          </span>
          {derecha && <span className={`cf-cuanto cf-num${g.llevar ? ' cf-nivel' : ''}`}><b>{derecha.n}</b>{derecha.t}</span>}
          <span className="cf-mut" aria-hidden>{abierto ? '⌃' : '⌄'}</span>
        </button>
      </div>
      {children}
    </div>
  )
}

export function Sugerida({ proveedor, reglas, lista, plan, onDias, acciones }: { proveedor: string; reglas: Reglas; lista: EnLista[]; plan: PlanDeCompra; onDias: (d: number) => void; acciones: Acciones }) {
  const [abierto, setAbierto] = useState<string | null>(null)
  const [foto, setFoto] = useState<EnLista | null>(null)
  const sin = reglas.cantidad === 'sin'
  const r = resumenDe(lista)
  const grupos = useMemo(() => LISTAS.map((l) => ({ ...l, productos: deLaLista(lista, l.key) })).filter((l) => l.productos.length), [lista])

  // Al abrir uno se cierra el de arriba: el renglón tocado queda en el mismo lugar de la pantalla.
  const fijo = useRef<{ id: string; y: number } | null>(null)
  const hueco = useRef<HTMLDivElement>(null)
  const lugar = (id: string) => document.getElementById(`cf-r-${id}`)?.getBoundingClientRect().top
  const sostener = (id: string) => { const y = lugar(id); fijo.current = y === undefined ? null : { id, y } }
  useLayoutEffect(() => {
    const f = fijo.current
    fijo.current = null
    const y = f ? lugar(f.id) : undefined
    if (!f || y === undefined || !hueco.current) return
    const contenido = document.querySelector('.shell-content')
    const queda = Math.max(f.y, 70)
    hueco.current.style.height = '0px'
    contenido?.scrollBy(0, (lugar(f.id) ?? y) - queda)
    // Al cerrar el último la página se acorta y ⛔ alcanza a deslizarse: lo que falta se agrega abajo.
    const falta = Math.ceil((lugar(f.id) ?? queda) - queda)
    if (falta > 0) {
      hueco.current.style.height = `${falta}px`
      contenido?.scrollBy(0, falta)
    }
  })

  return (
    <>
      <div className="mo-card cf-pila">
        <div>
          <strong style={{ fontSize: 18 }}>{proveedor}</strong>
          {sin && <div className="cf-mut">No repone el mismo producto: sin cantidad.</div>}
        </div>
        {!sin && (
          <>
            <div className="cf-campo">
              <span>Días a cubrir</span>
              <div className="mo-chips" role="group" aria-label="Días a cubrir">
                {DIAS_A_CUBRIR.map((d) => <button key={d} type="button" className="mo-chip" style={{ height: 40 }} aria-pressed={plan.dias === d} onClick={() => onDias(d)}>{d} días</button>)}
              </div>
            </div>
            <div className={`cf-num ${r.costo === null ? 'cf-dos' : 'cf-tres'} cf-resumen`}>
              {r.costo !== null && <div><b>{pesos(r.costo)}</b><span className="cf-mut">Costo</span></div>}
              <div><b>{r.unidades}</b><span className="cf-mut">Unidades</span></div>
              <div><b>{r.productos}</b><span className="cf-mut">Productos</span></div>
            </div>
          </>
        )}
      </div>
      <div className="cf-saltos">
        {grupos.map((l) => <button key={l.key} type="button" className="mo-chip" style={{ height: 40 }} onClick={() => document.getElementById(`cf-l-${l.key}`)?.scrollIntoView({ behavior: 'smooth' })}>{l.label} <b className="cf-num">{l.productos.length}</b></button>)}
      </div>
      {!grupos.length && <div className="mo-card cf-mut">Sin productos con ventas.</div>}
      {grupos.map((l) => (
        <section key={l.key} id={`cf-l-${l.key}`} className="cf-lista">
          <h2>{l.label} <span className="cf-mut cf-num">{l.productos.length}</span></h2>
          <div className="mo-card">
            {l.productos.map((g) => (
              <Renglon key={g.id} g={g} k={l.key} sin={sin} abierto={abierto === g.id} onFoto={() => setFoto(g)} onTocar={() => { sostener(g.id); setAbierto(abierto === g.id ? null : g.id) }}>
                {abierto === g.id && (
                  <Detalle g={g} proveedor={proveedor} reglas={reglas} dias={plan.dias} acciones={{
                    ...acciones,
                    onLlevar: (x) => { sostener(x.id); setAbierto(null); acciones.onLlevar(x) },
                  }} />
                )}
              </Renglon>
            ))}
          </div>
        </section>
      ))}
      <div ref={hueco} aria-hidden />
      <Lightbox src={foto?.foto ?? null} alt={foto?.nombre} onCerrar={() => setFoto(null)} />
    </>
  )
}
