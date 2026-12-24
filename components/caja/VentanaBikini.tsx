'use client'

/**
 * 🩱 «Es parte de una bikini» (Bruno 19-dic, maqueta aprobada): la otra parte se ESCANEA y entra con su talle real; elegir el talle a mano
 * queda para la etiqueta que ⛔ se lee. ⛔ Hay nada seleccionado: el Enter del lector caía en la primera opción y dejaba S, callado (MADDIE
 * Berry: el corpiño S en −4). La usan la venta (`CajaPOS`), el cambio del POS y el de ERP › Caja (`VentanaCambio`).
 */

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Badge, Button, Input, Modal, Notice, Select, color, font, space, weight } from '@/components/ui'
import { Foto } from '@/components/caja/partes'
import { stockEnVivo, type Variante } from '@/lib/caja/cliente'
import { plata } from '@/lib/caja/ticket'
import { otraParteDe, type ConjuntoCaja } from '@/lib/caja/conjuntos.core.js'
import type { Cambio, Devuelta } from '@/components/caja/useCambio'

/** El campo donde escribe el lector: lo maneja quien monta la ventana (en el POS es el MISMO texto de su buscador). */
export type Escaner = { codigo: string; escribir: (t: string) => void; entrar: () => void; buscando: boolean; error: string | null; fotoDe?: (v: Variante) => string | null }

const talleBoton = { height: 56, display: 'grid', justifyItems: 'center', alignContent: 'center', gap: 0 } as const

function Marco({ e, onCerrar, escaneada, delLector = true, falta, children }: { e: Escaner; onCerrar: () => void; escaneada: Variante; delLector?: boolean; falta: string; children: ReactNode }) {
  const campo = useRef<HTMLInputElement>(null)
  // Después de cada búsqueda el foco vuelve al campo, con el cursor al final: lo que ya escribió el lector ⛔ se parte.
  useEffect(() => {
    if (e.buscando) return
    const i = campo.current
    i?.focus()
    i?.setSelectionRange(i.value.length, i.value.length)
  }, [e.buscando, e.error])
  return (
    <Modal abierto onCerrar={onCerrar} titulo="Es parte de una bikini" cerrarConFondo={false}>
      {/* Un clic en un lugar vacío ⛔ le saca el foco al campo: el lector siempre escribe ahí. */}
      <div style={{ display: 'grid', gap: space[4] }} onMouseDown={(ev) => { if (!(ev.target as HTMLElement).closest('button,input')) ev.preventDefault() }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: space[3] }}>
          {e.fotoDe && <div style={{ flex: 'none' }}><Foto src={e.fotoDe(escaneada)} ancho={56} /></div>}
          <div style={{ flex: 1, minWidth: 0, fontSize: font.lg, fontWeight: weight.semibold }}>{escaneada.product_name} · {escaneada.size_name}</div>
          {delLector && <Badge tone="success">Escaneada</Badge>}
        </div>
        <label style={{ display: 'grid', gap: space[2] }}>
          <span style={{ fontSize: font.lg, fontWeight: weight.semibold }}>{falta}</span>
          <Input ref={campo} data-foco data-parte value={e.codigo} onChange={(ev) => e.escribir(ev.target.value)}
            onKeyDown={(ev) => { if (ev.key === 'Enter') { ev.preventDefault(); e.entrar() } }}
            placeholder="Escanear la otra parte" autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} style={{ height: 52, fontSize: 17 }} />
        </label>
        {e.error && <Notice tone="danger">{e.error}</Notice>}
        {children}
      </div>
    </Modal>
  )
}

/** Elegir a mano es un paso más (Bruno 24-dic: «para que intenten escanearlo siempre»): los talles aparecen recién con el botón. */
function Talles({ children, cuantos }: { children: ReactNode; cuantos: number }) {
  const [aMano, setAMano] = useState(false)
  if (!aMano) return <Button variant="ghost" onClick={() => setAMano(true)} style={{ justifySelf: 'start' }}>Elegir talle a mano</Button>
  return (
    <div style={{ display: 'grid', gap: space[2] }}>
      <div style={{ color: color.mut, fontSize: font.md }}>Elegir talle</div>
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${cuantos}, minmax(0, 1fr))`, gap: space[2] }}>{children}</div>
    </div>
  )
}

/** La venta, y «Lo que se lleva» del cambio: la otra parte en cualquier talle, con lo que hay en el local de cada uno. */
export function VentanaBikini({ e, escaneada, opciones, ocupado, onElegir, onCerrar }: { e: Escaner; escaneada: Variante; opciones: ConjuntoCaja[]; ocupado: boolean; onElegir: (c: ConjuntoCaja) => void; onCerrar: () => void }) {
  const otra = otraParteDe(opciones[0], escaneada)
  const [stock, setStock] = useState<Map<number, number> | null>(null)
  useEffect(() => {
    let vivo = true
    stockEnVivo(otra.product_id)
      .then((r) => { if (vivo) setStock(new Map(r.variantes.filter((v) => v.local != null).map((v) => [v.size_id, Number(v.local)]))) })
      .catch(() => { /* el stock es una ayuda: sin él, «—» */ })
    return () => { vivo = false }
  }, [otra.product_id])
  return (
    <Marco e={e} onCerrar={onCerrar} escaneada={escaneada} falta={otra.producto ?? 'La otra parte'}>
      <Talles cuantos={opciones.length}>
        {opciones.map((c) => {
          const pz = otraParteDe(c, escaneada), n = stock?.get(pz.size_id)
          return (
            <Button key={c.variant_id} variant="outline" disabled={ocupado} onClick={() => onElegir(c)} style={talleBoton}>
              <b style={{ fontSize: font.lg }}>{pz.talle}</b>
              <span style={{ fontSize: font.sm, color: n != null && n <= 0 ? color.dangerInk : color.mut }}>{n == null ? '—' : `Local ${n}`}</span>
            </Button>
          )
        })}
      </Talles>
      <div style={{ display: 'flex', justifyContent: 'space-between', color: color.mut, fontSize: font.md }}><span>{opciones[0].nombre}</span><b style={{ color: color.ink, fontVariantNumeric: 'tabular-nums' }}>{plata(opciones[0].precio)}</b></div>
    </Marco>
  )
}

/**
 * El CAMBIO: lo que devuelve (la otra parte es la de la venta, en el talle que vuelva) y lo que se lleva (igual que la venta). Una parte sola
 * vuelve SÓLO por otro talle de la misma parte (Bruno 21/22-nov).
 */
export function VentanaCambio({ c, e, onListo }: { c: Cambio; e: Escaner; onListo: () => void }) {
  const p = c.preguntaBikini
  if (!p) return null
  const cerrar = () => { c.setPreguntaBikini(null); c.setError(null); onListo() }
  const hacer = (fn: () => void) => { try { fn(); c.setError(null); onListo() } catch (x) { c.setError(x instanceof Error ? x.message : 'No se pudo.') } }
  if (p.tipo === 'lleva') return <VentanaBikini e={e} escaneada={p.variante} opciones={p.opciones} ocupado={false} onElegir={(k) => hacer(() => c.llevarBikini(k))} onCerrar={cerrar} />
  const d = c.devueltas.find((x) => x.clave === p.clave)
  const otra = c.otraDeLaVenta
  if (!d || !otra) return null
  const talles = c.tallesDe(otra.productId)
  const lista = talles.some((t) => t.size_id === otra.sizeId) ? talles : [{ size_id: otra.sizeId, talle: otra.talle }, ...talles]
  return (
    <Marco e={e} onCerrar={cerrar} delLector={false} escaneada={{ product_id: d.productId, size_id: d.sizeId, product_name: d.nombre, size_name: d.talle, sku: d.sku, barcode: null }} falta={otra.nombre}>
      <Talles cuantos={lista.length}>
        {lista.map((t) => (
          <Button key={t.size_id} variant="outline" style={talleBoton}
            onClick={() => hacer(() => c.devolverTalle({ product_id: otra.productId, size_id: t.size_id, product_name: otra.nombre, size_name: t.talle, sku: null, barcode: null }, otra.clave))}>
            <b style={{ fontSize: font.lg }}>{t.talle}</b>
            {t.size_id === otra.sizeId && <span style={{ fontSize: font.sm, color: color.mut }}>Ticket</span>}
          </Button>
        ))}
      </Talles>
      <Button variant="outline" onClick={() => hacer(c.devolverSoloLaParte)}>Cambia el talle de esta parte</Button>
    </Marco>
  )
}

/** El talle que volvió de verdad, aunque el ticket diga otro (Bruno 19-dic): uno por unidad, y «Ticket S» cuando ⛔ coincide. */
export function TalleQueVuelve({ c, d, fijo = false }: { c: Cambio; d: Devuelta; fijo?: boolean }) {
  const [aMano, setAMano] = useState(false)
  const l = c.vendidas.find((x) => x.clave === d.vendida)
  if (!l || !c.conTalleLibre(l)) return null
  const talles = c.tallesDe(d.productId)
  const lista = talles.some((t) => t.size_id === l.sizeId) ? talles : [{ size_id: l.sizeId, talle: l.talle }, ...talles]
  return (
    <>
      {!fijo && !aMano && <Button size="sm" variant="ghost" onClick={() => setAMano(true)}>Cambiar talle</Button>}
      {!fijo && aMano && Array.from({ length: d.cantidad }, (_, i) => (
        <Select key={i} aria-label={`Talle de ${d.nombre}`} value={String(d.sizeId)} onChange={(ev) => { try { c.corregirTalle(d.clave, Number(ev.target.value)); c.setError(null) } catch (x) { c.setError(x instanceof Error ? x.message : 'No se pudo.') } }} style={{ width: 'auto', height: 32 }}>
          {lista.map((t) => <option key={t.size_id} value={t.size_id}>Talle {t.talle}</option>)}
        </Select>
      ))}
      {d.ticket && <Badge tone="warning">Ticket {d.ticket}</Badge>}
    </>
  )
}
