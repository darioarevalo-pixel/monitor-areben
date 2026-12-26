'use client'

/** Cargar o editar una compra. Lo escrito vive arriba (`ComprasFlores`), que lo guarda en el celular mientras se escribe. */
import { useState } from 'react'
import { Badge, Button, Input, Notice } from '@/components/ui'
import { cambiarModo, hoyEnArgentina, masDias, MEDIOS, montoFactura, pesos, porcentajeFactura, repartirPago } from '@/lib/compras-flores/core'
import { unidadesDe } from '@/lib/compra-sugerida/lista'
import type { Compra, Medio, ProductoDeProveedor, ProveedorDeCompra } from '@/lib/compras-flores/tipos'
import { CargarFotos, ConCantidades, Producto, vendidas } from './partes'

/** Cuántos productos se ofrecen en la tira: los más vendidos. El resto, en «Ver productos». */
const EN_LA_TIRA = 12

const numero = (t: string) => Number(t.replace(/\D/g, '')) || 0
const conPeso = (n: number | null) => (n ? pesos(n) : '')
const pct = (n: number | null) => (n ? n.toLocaleString('es-AR', { maximumFractionDigits: 2, useGrouping: false }) : '')

type Props = {
  f: Compra
  proveedor: ProveedorDeCompra | null
  error: string
  guardando: boolean
  onCambiar: (f: Compra) => void
  onMarcar: (p: ProductoDeProveedor) => void
  onAbrirProducto: (p: ProductoDeProveedor) => void
  onVerProductos: () => void
  onCambiarProveedor: () => void
  /** Sólo si el proveedor tiene Compra sugerida. */
  onSugerida?: () => void
  onRepartir?: () => void
  onGuardar: () => void
}

export function Formulario({ f, proveedor, error, guardando, onCambiar, onMarcar, onAbrirProducto, onVerProductos, onCambiarProveedor, onSugerida, onRepartir, onGuardar }: Props) {
  const hoy = hoyEnArgentina()
  // El porcentaje se escribe con coma: mientras se tipea manda el texto, ⛔ el número.
  const [texto, setTexto] = useState<string | null>(null)
  const poner = (x: Partial<Compra>) => onCambiar({ ...f, ...x })
  const enPesos = f.factura_modo === 'pesos'
  const marcados = new Set(f.productos.map((p) => p.id))
  const suyos = proveedor?.productos ?? []
  const conCantidades = f.productos.filter((p) => unidadesDe(p) > 0)
  const tira = suyos.filter((p, i) => i < EN_LA_TIRA || marcados.has(p.id))

  function tocarMedio(medio: Medio) {
    const esta = f.pagos.some((p) => p.medio === medio)
    if (esta && f.pagos.length === 1) return
    const pagos = esta ? f.pagos.filter((p) => p.medio !== medio) : [...(f.pagos.length === 1 ? [{ ...f.pagos[0], monto: 0 }] : f.pagos), { medio, monto: 0 }]
    poner({ pagos: repartirPago(pagos, f.total) })
  }

  function atajo(p: number) {
    setTexto(null)
    if (p && enPesos && f.total) return poner({ factura_valor: Math.round(f.total * p / 100) })
    poner({ factura_modo: p ? 'porcentaje' : f.factura_modo, factura_valor: p })
  }

  function escribirFactura(t: string) {
    if (enPesos) return poner({ factura_valor: t.trim() === '' ? null : numero(t) })
    const n = parseFloat(t.replace(',', '.'))
    const valor = Number.isNaN(n) ? null : Math.min(100, Math.max(0, n))
    setTexto(valor !== null && n > 100 ? '100' : t.replace(/[^\d.,]/g, ''))
    poner({ factura_valor: valor })
  }

  return (
    <>
      {error && <Notice tone="danger">{error}</Notice>}
      <div className="mo-card">
        <div className="cf-fila" style={{ flexWrap: 'wrap' }}>
          <div className="cf-crece" style={{ flexBasis: 140 }}>
            <strong style={{ fontSize: 18 }}>{f.proveedor}</strong>
            <div className="cf-mut cf-num">{vendidas(proveedor)}</div>
          </div>
          <Button variant="outline" onClick={onCambiarProveedor}>Cambiar proveedor</Button>
        </div>
        <div className="cf-pila" style={{ gap: 8, marginTop: 12 }}>
          {onSugerida && <Button variant="outline" fullWidth onClick={onSugerida}>Compra sugerida</Button>}
          {onRepartir && <Button variant="outline" fullWidth onClick={onRepartir}>Repartir por variante</Button>}
        </div>
        {(suyos.length > 0 || f.productos.length > 0) && (
          <>
            <div className="cf-fila" style={{ margin: '16px 0 10px' }}>
              <strong className="cf-crece">Productos comprados</strong>
              {marcados.size > 0 && <Badge tone="brand">{marcados.size}</Badge>}
            </div>
            {conCantidades.map((p) => <ConCantidades key={p.id} p={p} onSacar={() => poner({ productos: f.productos.filter((x) => x.id !== p.id) })} />)}
            {!conCantidades.length && <div className="cf-tira">
              {tira.map((p) => <Producto key={p.id} p={p} marcado={marcados.has(p.id)} onMarcar={() => onMarcar(p)} onAbrir={() => onAbrirProducto(p)} />)}
            </div>}
            {suyos.length > 0 && <Button variant="outline" fullWidth style={{ marginTop: 10 }} onClick={onVerProductos}>Ver productos</Button>}
          </>
        )}
      </div>

      <div className="mo-card cf-pila">
        <label className="cf-campo">
          <span>Total de la compra</span>
          <Input className="mo-input cf-total cf-num" inputMode="numeric" placeholder="$ 0" value={conPeso(f.total)}
            onChange={(e) => { const total = numero(e.target.value); poner({ total, pagos: repartirPago(f.pagos, total) }) }} />
        </label>
        <div className="cf-campo">
          <span>Forma de pago</span>
          <div className="mo-chips" role="group" aria-label="Forma de pago">
            {MEDIOS.map((m) => <button key={m} type="button" className="mo-chip" style={{ height: 40 }} aria-pressed={f.pagos.some((p) => p.medio === m)} onClick={() => tocarMedio(m)}>{m}</button>)}
          </div>
          {f.pagos.length > 1 && f.pagos.map((p, i) => (
            <label key={p.medio} className="cf-fila">
              <span className="cf-crece">{p.medio}</span>
              <Input className="mo-input cf-num" inputMode="numeric" placeholder="$ 0" style={{ width: '58%', textAlign: 'right', fontWeight: 700 }} value={conPeso(p.monto)}
                onChange={(e) => { const monto = numero(e.target.value); poner({ pagos: repartirPago(f.pagos.map((x, j) => (j === i ? { ...x, monto } : x)), f.total, i) }) }} />
            </label>
          ))}
        </div>
      </div>

      <div className="mo-card">
        <h2>Fotos de la compra</h2>
        <CargarFotos rotulo="Foto" fotos={f.fotos} onSumar={(n) => poner({ fotos: [...f.fotos, ...n] })} onSacar={(i) => poner({ fotos: f.fotos.filter((_, j) => j !== i) })} />
      </div>

      <div className="mo-card cf-pila">
        <h2 style={{ margin: 0 }}>Factura</h2>
        <div className="cf-campo">
          <div className="cf-monto">
            <div className="cf-modo" role="group" aria-label="Pesos o porcentaje">
              {(['pesos', 'porcentaje'] as const).map((m) => (
                <button key={m} type="button" style={{ height: 46 }} aria-pressed={f.factura_modo === m} aria-label={m === 'pesos' ? 'Pesos' : 'Porcentaje'}
                  onClick={() => { setTexto(null); onCambiar(cambiarModo(f, m)) }}>{m === 'pesos' ? '$' : '%'}</button>
              ))}
            </div>
            <Input className="mo-input cf-num" inputMode={enPesos ? 'numeric' : 'decimal'} aria-label="Factura" placeholder={enPesos ? '$ 0' : '0'}
              value={enPesos ? conPeso(f.factura_valor) : texto ?? pct(f.factura_valor)} onBlur={() => setTexto(null)} onChange={(e) => escribirFactura(e.target.value)} />
          </div>
          <div className="mo-chips" role="group" aria-label="Cuánto factura">
            {[[0, 'Sin factura'], [50, '50%'], [100, '100%']].map(([p, t]) => (
              <button key={t} type="button" className="mo-chip" style={{ height: 40 }} aria-pressed={p ? !!f.factura_valor && f.total > 0 && porcentajeFactura(f) === p : f.factura_valor === 0} onClick={() => atajo(p as number)}>{t}</button>
            ))}
          </div>
          {!!f.factura_valor && f.total > 0 && <span className="cf-mut cf-num">{enPesos ? `${porcentajeFactura(f)}% de la compra` : pesos(montoFactura(f))}</span>}
        </div>
        {!!f.factura_valor && (
          <>
            <div className="cf-dos">
              <button type="button" className="cf-estado cf-si" style={{ height: 48 }} aria-pressed={f.factura_estado === 'entregada'} onClick={() => poner({ factura_estado: 'entregada' })}>Entregada</button>
              <button type="button" className="cf-estado cf-no" style={{ height: 48 }} aria-pressed={f.factura_estado === 'pendiente'} onClick={() => poner({ factura_estado: 'pendiente' })}>Pendiente</button>
            </div>
            {f.factura_estado === 'entregada' && (
              <div className="cf-campo"><span>Foto de la factura</span>
                <CargarFotos rotulo="Factura" fotos={f.facturas} onSumar={(n) => poner({ facturas: [...f.facturas, ...n] })} onSacar={(i) => poner({ facturas: f.facturas.filter((_, j) => j !== i) })} />
              </div>
            )}
            {f.factura_estado === 'pendiente' && (
              <>
                <div className="cf-campo">
                  <span>Fecha comprometida</span>
                  <div className="mo-chips" role="group" aria-label="Fecha comprometida">
                    {([[null, 'Sin fecha'], [masDias(hoy, 1), 'Mañana'], [masDias(hoy, 3), 'En 3 días'], [masDias(hoy, 7), 'En una semana']] as const).map(([d, t]) => (
                      <button key={t} type="button" className="mo-chip" style={{ height: 40 }} aria-pressed={(f.factura_para || null) === d} onClick={() => poner({ factura_para: d })}>{t}</button>
                    ))}
                  </div>
                  <Input type="date" aria-label="Fecha comprometida" value={f.factura_para || ''} onChange={(e) => poner({ factura_para: e.target.value || null })} />
                </div>
                <div className="cf-campo"><span>Captura del WhatsApp</span>
                  <CargarFotos rotulo="Captura" fotos={f.capturas} onSumar={(n) => poner({ capturas: [...f.capturas, ...n] })} onSacar={(i) => poner({ capturas: f.capturas.filter((_, j) => j !== i) })} />
                </div>
              </>
            )}
          </>
        )}
      </div>
      <div className="cf-pie"><Button variant="solid" tone="brand" fullWidth disabled={guardando} onClick={onGuardar}>Guardar compra</Button></div>
    </>
  )
}
