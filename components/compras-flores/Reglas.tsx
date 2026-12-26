'use client'

/** Las reglas de compra de un proveedor: de acá sale qué y cuánto sugiere Compra sugerida. Las cambia sólo un admin. */
import { useState } from 'react'
import { Button, Input, Notice } from '@/components/ui'
import { normal } from '@/lib/compras-flores/core'
import { CURVA_GENERAL, DIAS_SI_REPONE, errorDeReglas, NO_SE_PIDE } from '@/lib/compra-sugerida/core'
import type { Reglas } from '@/lib/compra-sugerida/tipos'
import { Pasos } from './Sugerida'

const CANTIDAD = [['con', 'Con cantidad'], ['sin', 'Sin cantidad'], ['no', 'Desactivada']] as const
const numero = (t: string) => Number(t.replace(/\D/g, '').slice(0, 3)) || 0
type Fila = { n: string; pct: number }
const filasDe = (c: Record<string, number>): Fila[] => Object.entries(c).map(([n, x]) => ({ n, pct: Math.round(x * 100) }))

function Elegir<T extends string>({ rotulo, opciones, valor, onElegir }: { rotulo: string; opciones: readonly (readonly [T, string])[]; valor: T; onElegir: (x: T) => void }) {
  return (
    <div className="cf-campo">
      <span>{rotulo}</span>
      <div className="mo-chips" role="group" aria-label={rotulo}>
        {opciones.map(([k, t]) => <button key={k} type="button" className="mo-chip" style={{ height: 40 }} aria-pressed={valor === k} onClick={() => onElegir(k)}>{t}</button>)}
      </div>
    </div>
  )
}

export function ReglasDeProveedor({ proveedor, iniciales, onGuardar }: { proveedor: string; iniciales: Reglas; onGuardar: (r: Reglas) => Promise<void> }) {
  const [r, setR] = useState(iniciales)
  const [curva, setCurva] = useState(() => filasDe(iniciales.curva ?? CURVA_GENERAL))
  const [palabra, setPalabra] = useState('')
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)
  const poner = (x: Partial<Reglas>) => { setR({ ...r, ...x }); setError('') }
  const ponerFila = (i: number, x: Partial<Fila>) => { setCurva(curva.map((f, j) => (j === i ? { ...f, ...x } : f))); setError('') }
  const ponerNueva = (i: number, x: Partial<Reglas['nuevas'][number]>) => poner({ nuevas: r.nuevas.map((n, j) => (j === i ? { ...n, ...x } : n)) })
  const total = curva.reduce((a, f) => a + f.pct, 0)
  const propia = r.curva !== null
  const conPalabra = () => {
    const p = normal(palabra)
    return p && !r.noSePide.includes(p) ? [...r.noSePide, p] : r.noSePide
  }

  async function guardar() {
    if (propia && new Set(curva.map((f) => f.n)).size !== curva.length) return setError('Hay una variante repetida en la curva.')
    // Lo escrito sin tocar «Agregar» también se guarda.
    const listo: Reglas = { ...r, noSePide: conPalabra(), curva: propia ? Object.fromEntries(curva.map((f) => [f.n, f.pct / 100])) : null }
    const motivo = errorDeReglas(listo)
    if (motivo) return setError(motivo)
    setGuardando(true)
    try { await onGuardar(listo) } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar.')
      setGuardando(false)
    }
  }

  return (
    <>
      <div className="mo-card cf-pila">
        <strong style={{ fontSize: 18 }}>{proveedor}</strong>
        <Elegir rotulo="Compra sugerida" opciones={CANTIDAD} valor={r.cantidad} onElegir={(cantidad) => poner({ cantidad })} />
        {r.cantidad === 'con' && <Elegir rotulo="Repone siempre" opciones={[['no', 'No'], ['si', `Sí, hasta ${DIAS_SI_REPONE} días`]] as const} valor={r.reponeSiempre ? 'si' : 'no'} onElegir={(x) => poner({ reponeSiempre: x === 'si' })} />}
      </div>

      <div className="mo-card cf-pila cf-reparto">
        <Elegir rotulo="Curva" opciones={[['general', 'General'], ['propia', 'Propia']] as const} valor={propia ? 'propia' : 'general'} onElegir={(x) => poner({ curva: x === 'propia' ? {} : null })} />
        {propia ? (
          <>
            {curva.map((f, i) => (
              <div key={i} className="cf-fila">
                <Input className="mo-input cf-num" inputMode="numeric" aria-label="Variante de la curva" placeholder="Variante" value={f.n} onChange={(e) => ponerFila(i, { n: e.target.value.replace(/\D/g, '').slice(0, 2) })} />
                <Input className="mo-input cf-num" inputMode="numeric" aria-label={`Porcentaje de ${f.n || 'la variante'}`} placeholder="0" value={f.pct || ''} onChange={(e) => ponerFila(i, { pct: Math.min(100, numero(e.target.value)) })} />
                <span className="cf-mut">%</span>
                <button type="button" className="cf-x" style={{ height: 44 }} aria-label={`Sacar ${f.n || 'la variante'} de la curva`} onClick={() => { setCurva(curva.filter((_, j) => j !== i)); setError('') }}>×</button>
              </div>
            ))}
            <div className="cf-fila"><span className="cf-crece">Total</span><b className={`cf-num${total === 100 ? '' : ' cf-cero'}`}>{total} %</b></div>
            <Button variant="outline" fullWidth onClick={() => setCurva([...curva, { n: '', pct: 0 }])}>+ Variante</Button>
          </>
        ) : <div className="cf-curva cf-num" style={{ margin: 0 }}>{filasDe(CURVA_GENERAL).map((f) => <span key={f.n}><b>{f.n}</b>{f.pct} %</span>)}</div>}
        <div className="cf-fila"><span className="cf-crece">Mínimo por variante en jeans</span><Pasos n={r.minimo} nombre="mínimo por variante" onCambiar={(n) => poner({ minimo: Math.max(1, n) })} /></div>
      </div>

      <div className="mo-card cf-pila">
        <h2 style={{ margin: 0 }}>Variantes nuevas</h2>
        {r.nuevas.map((n, i) => (
          <div key={i} className="cf-pila cf-nueva" style={{ gap: 8 }}>
            <div className="cf-fila">
              <Input className="mo-input cf-num" inputMode="numeric" aria-label="Variante nueva" placeholder="Variante" value={n.nombre} onChange={(e) => ponerNueva(i, { nombre: e.target.value.replace(/\D/g, '').slice(0, 2) })} />
              <Input aria-label="Modelos" placeholder="Todos los modelos" value={n.modelo} autoComplete="off" onChange={(e) => ponerNueva(i, { modelo: e.target.value.toUpperCase().replace(/\s/g, '') })} />
              <button type="button" className="cf-x" style={{ height: 44 }} aria-label={`Sacar la variante nueva ${n.nombre}`} onClick={() => poner({ nuevas: r.nuevas.filter((_, j) => j !== i) })}>×</button>
            </div>
            <div className="cf-fila"><span className="cf-crece">Mínimo por modelo</span><Pasos n={n.minimo} nombre={`mínimo de ${n.nombre || 'la variante nueva'}`} onCambiar={(x) => ponerNueva(i, { minimo: Math.max(1, x) })} /></div>
          </div>
        ))}
        {!r.nuevas.length && <div className="cf-mut">Sin variantes nuevas.</div>}
        <Button variant="outline" fullWidth onClick={() => poner({ nuevas: [...r.nuevas, { nombre: '', minimo: 3, modelo: '' }] })}>+ Variante nueva</Button>
      </div>

      <div className="mo-card cf-pila">
        <h2 style={{ margin: 0 }}>No se pide</h2>
        {r.noSePide.map((x) => (
          <div key={x} className="cf-fila"><span className="cf-crece">{x}</span><button type="button" className="cf-x" style={{ height: 44 }} aria-label={`Volver a pedir ${x}`} onClick={() => poner({ noSePide: r.noSePide.filter((y) => y !== x) })}>×</button></div>
        ))}
        <div className="cf-fila">
          <Input aria-label="Producto que no se pide" placeholder="Nombre del producto" value={palabra} autoComplete="off" onChange={(e) => setPalabra(e.target.value)} />
          <Button variant="outline" disabled={!palabra.trim()} onClick={() => { poner({ noSePide: conPalabra() }); setPalabra('') }}>Agregar</Button>
        </div>
        <div className="cf-mut">A ningún proveedor: {NO_SE_PIDE.join(' · ')}</div>
      </div>

      <div className="cf-pie">
        {error && <Notice tone="danger">{error}</Notice>}
        <Button variant="solid" tone="brand" fullWidth disabled={guardando} onClick={() => void guardar()}>{guardando ? 'Guardando…' : 'Guardar reglas'}</Button>
      </div>
    </>
  )
}
