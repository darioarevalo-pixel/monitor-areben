'use client'

/** La curva de un proveedor, y repartir un total entre las variantes que tiene. Para un modelo nuevo o un proveedor nuevo. */
import { useState } from 'react'
import { Button, Input } from '@/components/ui'
import { pesos } from '@/lib/compras-flores/core'
import type { ProductoMarcado } from '@/lib/compras-flores/tipos'
import { curvaDe, repartir, tieneCurvaPropia, variantesDe } from '@/lib/compra-sugerida/core'
import { nuevoId } from '@/lib/prm/core'
import { Pasos } from './Sugerida'

const nombreDeCurva = (proveedor: string) => (tieneCurvaPropia(proveedor) ? `Curva de ${proveedor}` : 'Curva general')
const pct = (x: number) => `${Math.round(x * 100)} %`
const numero = (t: string) => Number(t.replace(/\D/g, '')) || 0

export function TarjetaCurva({ proveedor, onRepartir }: { proveedor: string; onRepartir: () => void }) {
  return (
    <div className="mo-card">
      <h2>{nombreDeCurva(proveedor)}</h2>
      <div className="cf-curva cf-num">{Object.entries(curvaDe(proveedor)).map(([n, x]) => <span key={n}><b>{n}</b>{pct(x)}</span>)}</div>
      <Button variant="outline" fullWidth onClick={onRepartir}>Repartir por variante</Button>
    </div>
  )
}

export function Repartir({ proveedor, conCompra, onPasar }: { proveedor: string; conCompra: boolean; onPasar: (p: ProductoMarcado) => void }) {
  const variantes = variantesDe(proveedor)
  const curva = curvaDe(proveedor)
  const [modelo, setModelo] = useState('')
  const [total, setTotal] = useState(0)
  const [costo, setCosto] = useState(0)
  const [hay, setHay] = useState(variantes)
  // Lo cambiado a mano. Al tocar el total o las variantes se vuelve a repartir.
  const [mano, setMano] = useState<Record<string, number> | null>(null)
  const cantidades = mano ?? repartir(total, proveedor, hay)
  const unidades = Object.values(cantidades).reduce((a, n) => a + n, 0)

  return (
    <>
      <div className="mo-card cf-pila">
        <strong style={{ fontSize: 18 }}>{proveedor}</strong>
        <label className="cf-campo"><span>Modelo</span><Input value={modelo} placeholder="Opcional" autoComplete="off" onChange={(e) => setModelo(e.target.value)} /></label>
        <div className="cf-dos">
          <label className="cf-campo"><span>Unidades</span><Input className="mo-input cf-num" inputMode="numeric" placeholder="0" value={total || ''} onChange={(e) => { setTotal(Math.min(999, numero(e.target.value))); setMano(null) }} /></label>
          <label className="cf-campo"><span>Costo</span><Input className="mo-input cf-num" inputMode="numeric" placeholder="Opcional" value={costo ? pesos(costo) : ''} onChange={(e) => setCosto(numero(e.target.value))} /></label>
        </div>
        <div className="cf-campo">
          <span>Variantes del proveedor</span>
          <div className="mo-chips" role="group" aria-label="Variantes del proveedor">
            {variantes.map((n) => <button key={n} type="button" className="mo-chip cf-num" style={{ height: 40 }} aria-pressed={hay.includes(n)} onClick={() => { setHay(hay.includes(n) ? hay.filter((x) => x !== n) : [...hay, n]); setMano(null) }}>{n}</button>)}
          </div>
        </div>
      </div>
      <div className="mo-card cf-reparto">
        <h2>{nombreDeCurva(proveedor)}</h2>
        <table className="cf-num">
          <thead><tr><th>Variante</th><th>Curva</th><th>Cantidad</th></tr></thead>
          <tbody>
            {variantes.map((n) => (
              <tr key={n}><td>{n}</td><td>{curva[n] ? pct(curva[n]) : 'Mínimo 3'}</td>
                <td>{hay.includes(n) ? <Pasos n={cantidades[n]} nombre={n} onCambiar={(x) => setMano({ ...cantidades, [n]: x })} /> : <span className="cf-mut">No hay</span>}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="cf-pie">
        {unidades > 0 && <div className="cf-fila cf-num" style={{ marginBottom: 8 }}><span className="cf-crece"><b>{unidades}</b> u.</span>{costo > 0 && <b>{pesos(unidades * costo)}</b>}</div>}
        <Button variant="solid" tone="brand" fullWidth disabled={!unidades} onClick={() => onPasar({
          id: nuevoId('n'), nombre: (modelo.trim() || 'Modelo nuevo').toUpperCase(), foto: null, nuevo: true, costo: costo || null,
          cantidades: Object.fromEntries(Object.entries(cantidades).filter(([, x]) => x > 0)),
        })}>{conCompra ? 'Volver a la compra' : '+ Nueva compra'}</Button>
      </div>
    </>
  )
}
