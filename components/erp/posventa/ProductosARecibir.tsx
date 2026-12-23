'use client'
/**
 * «Productos a recibir» (Bruno 23-dic, maqueta v6): los productos de un pedido que vuelven, para tildarlos al cargar una incidencia o después, en una
 * que se cargó sin ellos. Con esto se recibe escaneando y el stock entra solo. Sólo ofrece lo que ⛔ se espera ya en otro caso de Posventa.
 */
import { useEffect, useState } from 'react'
import { Field, color } from '@/components/ui'
import { leerProductosDelPedido, type MarcaErp, type ProductosDelPedido } from '@/lib/erp/cliente'

export function ProductosARecibir({ marca, linea, pedido, onCambio }: { marca: MarcaErp; linea: string; pedido: string; onCambio: (x: { venta: string; lineas: string[] } | null) => void }) {
  const numero = pedido.replace(/\D/g, '')
  const [leido, setLeido] = useState<{ numero: string; r: ProductosDelPedido } | null>(null)
  const [elegidos, setElegidos] = useState<string[]>([])
  useEffect(() => {
    if (numero.length < 3) return
    let vivo = true
    const t = setTimeout(() => { leerProductosDelPedido(marca, linea, numero).then((r) => { if (vivo) { setLeido({ numero, r }); setElegidos([]); onCambio(null) } }).catch(() => {}) }, 500)
    return () => { vivo = false; clearTimeout(t) }
    // `onCambio` es el setState de quien lo usa: estable.
  }, [marca, linea, numero, onCambio])
  const r = leido?.numero === numero ? leido.r : null
  // Cambió el pedido: lo elegido del anterior ⛔ se guarda.
  useEffect(() => { if (leido && leido.numero !== numero) onCambio(null) }, [leido, numero, onCambio])
  if (!r?.venta || !r.productos.length) return null
  const venta = r.venta.id
  const tocar = (id: string) => {
    const xs = elegidos.includes(id) ? elegidos.filter((x) => x !== id) : [...elegidos, id]
    setElegidos(xs); onCambio(xs.length ? { venta, lineas: xs } : null)
  }
  return (
    <Field label="Productos a recibir">
      <div role="group" aria-label="Productos a recibir" style={{ display: 'grid', gap: 6 }}>
        {r.productos.map((p) => (
          <label key={p.linea_id} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '9px 12px', border: '1px solid var(--mo-line)', borderRadius: 10, fontSize: 14, color: color.ink, cursor: 'pointer' }}>
            <input type="checkbox" checked={elegidos.includes(p.linea_id)} onChange={() => tocar(p.linea_id)} />
            {p.quedan > 1 ? `${p.nombre} × ${p.quedan}` : p.nombre}
          </label>))}
      </div>
    </Field>
  )
}
