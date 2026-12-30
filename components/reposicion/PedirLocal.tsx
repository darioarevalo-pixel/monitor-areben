'use client'

/**
 * Reposición › **Pedir** (Bruno, 30-dic-2026): el Local pide productos e insumos para la próxima reposición. La ve SÓLO el
 * Local. Es la misma pantalla de la Reposición: la lista (`ListaRepo`), el buscador de «Agregar productos» y el botón arriba a
 * la derecha. Lo único propio es el motivo, obligatorio en los productos: se elige el producto
 * con «+», se cierran las opciones y el motivo se despliega debajo del renglón (Bruno 30-dic). Las reglas: `lib/reposicion/pide-local.core.js`.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { Button, Notice, color, font, space, useToast } from '@/components/ui'
import { talle, type LineaPedido } from '@/lib/reposicion/armado'
import { buscarParaAgregar } from '@/lib/reposicion/manual'
import type { NroPedido } from '@/lib/reposicion/paraPedido'
import { talleRank, type FilaVentas, type LineaZ } from '@/lib/reposicion/porVentas'
import { faltaMotivo, leerPideLocal, MOTIVO_TN, pedirDelLocal, repartir, sacarDelLocal, yaSale, type InsumoPedible, type PideLocal } from '@/lib/reposicion/pideLocal'
import { BuscadorManual, ListaRepo, type FilaBuscador, type GrupoLista, type ProdLista } from './ListaRepo'
import { Pastilla } from './partes'

/** Lo que pide el Local, releído cada 30 s (como «Para preparar»). */
export function usePideLocal(linea: LineaZ, activo: boolean, vuelta: number) {
  const [d, setD] = useState<{ pedidos: PideLocal[]; insumos: InsumoPedible[] }>({ pedidos: [], insumos: [] })
  const [error, setError] = useState(false)
  const leer = useCallback(async () => {
    try {
      setD(await leerPideLocal(linea))
      setError(false)
    } catch {
      setError(true)
    }
  }, [linea])
  useEffect(() => {
    if (!activo) return
    void (async () => {
      await leer()
    })()
    const t = setInterval(() => void leer(), 30_000)
    return () => clearInterval(t)
  }, [activo, leer, vuelta])
  return { ...d, error, leer }
}

const CHIP = { pendiente: ['ne', 'Pendiente'], para_preparar: ['br', 'Para preparar'], preparado: ['ok', 'Preparado'], no_encontrado: ['da', 'No encontrado'] } as const
const cuando = (iso: string) => {
  const d = new Date(iso), hoy = d.toDateString() === new Date().toDateString()
  return `${hoy ? '' : d.toLocaleDateString('es-AR', { day: 'numeric', month: 'numeric' }) + ' '}${d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false })}`
}
const sinAcento = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/** El renglón de algo pedido, con la forma de la lista. Lo usan el Local y Administración. */
export function prodDePedido(p: PideLocal, cant: number, foto: string | null, extra?: React.ReactNode): ProdLista {
  return {
    pid: p.id, name: p.name, cat: cuando(p.creado_en), foto, insumo: p.tipo === 'insumo', extra,
    vars: [{ vid: p.vid || p.id, talle: talle(p.size) || 'Única', sku: p.sku, cant, max: cant, min: cant, fija: !!p.nro, quieta: !p.nro, marcas: p.nro ? [{ m: 'pedido', texto: `#${p.nro}`, title: `Tienda Nube #${p.nro}` }] : [], celdas: [] }],
  }
}
export const TextoMotivo = ({ p }: { p: PideLocal }) => (p.nro || !p.texto ? null : <span style={{ fontSize: font.sm, color: color.ink2 }}>{p.texto}</span>)

/** Una opción del motivo con su campo al lado: tocar cualquiera de los dos la elige. Sin `texto` (insumos) va el campo solo. */
function OpcionMotivo({ texto, ayuda, elegida, numero, valor, alElegir, alEscribir, alEnter }: { texto: string | null; ayuda: string; elegida: boolean; numero?: boolean; valor: string; alElegir: () => void; alEscribir: (v: string) => void; alEnter: (e: React.KeyboardEvent) => void }) {
  const campo = useRef<HTMLInputElement>(null)
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: space[2] }}>
      {texto && (
        <label style={{ display: 'flex', alignItems: 'center', gap: space[2], flex: '0 0 130px', height: 40, cursor: 'pointer', fontSize: font.md, fontWeight: elegida ? 700 : 500, color: color.ink }}>
          <input type="radio" checked={elegida} onChange={() => { alElegir(); campo.current?.focus() }} style={{ accentColor: color.brandSolid, width: 18, height: 18, margin: 0 }} />
          {texto}
        </label>
      )}
      <input ref={campo} className="mo-input" autoFocus={!texto} value={valor} placeholder={ayuda} aria-label={ayuda} inputMode={numero ? 'numeric' : undefined} maxLength={numero ? 12 : 80} onClick={() => { if (!elegida) alElegir() }} onKeyDown={alEnter} onChange={(e) => alEscribir(e.target.value)} style={{ flex: '1 1 0', minWidth: 0, height: 40 }} />
    </div>
  )
}

type Borrador = { tipo: 'producto' | 'insumo'; vid: string; pid: string; name: string; size: string; sku: string; hay?: number; cant: number; motivo: string | null; nro: string; texto: string }

export function PedirLocal({ linea, filas, calculado, numeros, pedidos, insumos, error, fotoDe, alCambiar }: {
  linea: LineaZ
  filas: FilaVentas[]
  /** Lo que la reposición calculada ya lleva: el mismo producto para la misma orden ⛔ se repite. */
  calculado: LineaPedido[]
  /** Los pedidos web sin preparar de cada variante. */
  numeros: Record<string, NroPedido[]>
  pedidos: PideLocal[]
  insumos: InsumoPedible[]
  error: boolean
  fotoDe: (it: { sku?: string; name: string }) => string | null
  alCambiar: () => Promise<void>
}) {
  const toast = useToast()
  const [borrador, setBorrador] = useState<Borrador[]>([])
  const [mandando, setMandando] = useState(false)
  const [marcar, setMarcar] = useState(false)
  /** El renglón con el motivo desplegado: uno por vez. */
  const [abierto, setAbierto] = useState<string | null>(null)
  const cambiar = (vid: string, x: Partial<Borrador>) => setBorrador((bs) => bs.map((b) => (b.vid === vid ? { ...b, ...x } : b)))
  const filaDe = new Map(filas.map((f) => [f.it.vid, f]))
  const reparto = repartir(pedidos, calculado, (vid) => filaDe.get(vid)?.it.deposito ?? 0, numeros)

  const buscar = (q: string) => {
    const r = buscarParaAgregar(filas, q, linea, 'llevar', true)
    const en = new Set(borrador.map((b) => b.vid))
    const ws = sinAcento(q).split(/\s+/).filter(Boolean)
    const ins: FilaBuscador[] = insumos.filter((i) => ws.every((w) => sinAcento(i.nombre).includes(w))).map((i) => ({ vid: i.id, pid: i.id, name: i.nombre, talle: i.unidad, hay: null, foto: null, enLista: en.has(i.id), insumo: true }))
    const prods: FilaBuscador[] = [...r.filas].sort((a, b) => (a.it.pid === b.it.pid ? talleRank(a.it.size) - talleRank(b.it.size) : 0)).map((f) => ({ vid: f.it.vid, pid: f.it.pid, name: f.it.name, talle: talle(f.it.size) || 'Única', hay: Math.max(0, f.it.deposito), foto: fotoDe(f.it), enLista: en.has(f.it.vid) }))
    // Lo que ⛔ está en Insumos también se puede pedir: se escribe.
    const nuevo: FilaBuscador[] = !ins.length && !prods.length ? [{ vid: `nuevo:${q.trim()}`, pid: 'nuevo', name: q.trim(), talle: 'Insumo nuevo', hay: null, foto: null, enLista: en.has(`nuevo:${q.trim()}`), insumo: true }] : []
    return { cortado: r.cortado, filas: [...prods, ...ins, ...nuevo] }
  }
  const agregar = (vid: string) => {
    const f = filaDe.get(vid), i = insumos.find((x) => x.id === vid)
    const base = { cant: 1, motivo: null, nro: '', texto: '' }
    const b: Borrador = f
      ? { ...base, tipo: 'producto', vid, pid: vid, name: f.it.name, size: f.it.size, sku: f.it.sku, hay: Math.max(0, f.it.deposito) }
      : { ...base, tipo: 'insumo', vid, pid: vid, name: i?.nombre ?? vid.replace(/^nuevo:/, ''), size: i?.unidad ?? 'Insumo nuevo', sku: '' }
    setBorrador((bs) => (bs.some((x) => x.vid === vid) ? bs : [...bs, b]))
    setAbierto(vid)
    setMarcar(false)
  }
  /** Lo que ⛔ deja pedir el renglón: falta el motivo, o ya sale para esa orden. */
  const mal = (b: Borrador): string | null => {
    const falta = faltaMotivo(b)
    if (falta) return falta
    const nro = b.motivo === MOTIVO_TN ? Number(b.nro) : null
    const vivo = (p: PideLocal) => p.estado === 'pendiente' || p.estado === 'para_preparar'
    if (pedidos.some((p) => vivo(p) && (p.vid ? p.vid === b.vid : `nuevo:${p.name}` === b.vid) && (b.tipo === 'insumo' || (nro != null && p.nro === nro)))) return nro ? `Ya está pedido para la #${nro}` : 'Ya está pedido'
    if (b.tipo === 'producto' && yaSale({ nro }, calculado.find((l) => l.vid === b.vid), numeros[b.vid]) >= b.cant) return nro ? `Ya sale para la #${nro}` : 'Ya sale en la reposición'
    return null
  }
  const pedir = async () => {
    const primero = borrador.find(mal)
    if (primero) {
      setMarcar(true)
      return setAbierto(primero.vid)
    }
    setMandando(true)
    try {
      await pedirDelLocal(linea, borrador.map((b) => ({ tipo: b.tipo, vid: b.vid.startsWith('nuevo:') ? '' : b.vid, name: b.name, size: b.size, sku: b.sku, cant: b.cant, nro: b.motivo === MOTIVO_TN ? Number(b.nro) : null, texto: b.motivo === MOTIVO_TN ? '' : b.texto.trim() })))
      const n = borrador.reduce((s, b) => s + b.cant, 0)
      setBorrador([])
      setMarcar(false)
      await alCambiar()
      toast.ok(`Pedido: ${n} ${n === 1 ? 'unidad' : 'unidades'}.`)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setMandando(false)
    }
  }
  const sacar = async (id: string) => {
    try {
      await sacarDelLocal(linea, id)
      await alCambiar()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const prodsNuevos: ProdLista[] = borrador.map((b) => {
    const m = mal(b)
    const estaAbierto = abierto === b.vid
    const aviso = m && (marcar || m.startsWith('Ya')) ? <span role="alert" style={{ fontSize: font.sm, color: color.dangerInk }}>{m}</span> : null
    const tn = b.motivo === MOTIVO_TN
    // Enter con todo puesto cierra el renglón: queda el resumen.
    const alEnter = (e: React.KeyboardEvent) => { if (e.key === 'Enter' && !m) setAbierto(null) }
    return {
      pid: b.vid, name: b.name, cat: b.tipo === 'insumo' ? 'Insumo' : (filaDe.get(b.vid)?.it.cat ?? ''), foto: b.tipo === 'insumo' ? null : fotoDe(b), insumo: b.tipo === 'insumo', sacar: 'x',
      vars: [{ vid: b.vid, talle: talle(b.size) || 'Única', sku: b.sku, cant: b.cant, max: 99, min: 1, marcas: !estaAbierto && tn && b.nro ? [{ m: 'pedido', texto: `#${b.nro}`, title: `Tienda Nube #${b.nro}` }] : [], celdas: [] }],
      despliegue: { abierto: estaAbierto, cambiar: () => setAbierto(estaAbierto ? null : b.vid) },
      extra: (
        <>
          {!estaAbierto && !tn && b.texto.trim() && <span style={{ fontSize: font.sm, color: color.ink2 }}>{b.texto}</span>}
          {b.hay === 0 && <Pastilla tono="wa">Sin stock</Pastilla>}
          {!estaAbierto && aviso}
        </>
      ),
      detalle: (
        <div style={{ padding: `${space[1]}px ${space[4]}px ${space[4]}px ${space[4] + 48}px` }}>
          <div role="radiogroup" aria-label={`Motivo de ${b.name}`} style={{ border: `1px solid ${m ? color.brandBorder : color.line}`, background: color.bg, borderRadius: 10, padding: space[3], maxWidth: 520, display: 'flex', flexDirection: 'column', gap: space[2] }}>
            <b style={{ fontSize: font.md, color: color.ink }}>Motivo</b>
            {b.tipo === 'producto' && (
              <OpcionMotivo texto="Tienda Nube" ayuda="N° de orden" elegida={tn} numero valor={b.nro} alElegir={() => cambiar(b.vid, { motivo: MOTIVO_TN })} alEscribir={(v) => cambiar(b.vid, { motivo: MOTIVO_TN, nro: v.replace(/\D/g, '') })} alEnter={alEnter} />
            )}
            <OpcionMotivo texto={b.tipo === 'producto' ? 'Otro motivo' : null} ayuda={b.tipo === 'producto' ? 'Escribir el motivo' : 'Opcional'} elegida={b.motivo === 'otro'} valor={b.texto} alElegir={() => cambiar(b.vid, { motivo: 'otro' })} alEscribir={(v) => cambiar(b.vid, { motivo: 'otro', texto: v })} alEnter={alEnter} />
            {aviso}
          </div>
        </div>
      ),
    }
  })
  const prodsPedidos: ProdLista[] = pedidos.map((p) => {
    const r = reparto[p.id]
    const sinStock = p.estado === 'pendiente' && !!r && r.espera > 0
    const [tono, texto] = CHIP[p.estado]
    return {
      ...prodDePedido(p, p.cant, p.tipo === 'insumo' ? null : fotoDe(p), (
        <div style={{ display: 'flex', alignItems: 'center', gap: space[2], flexWrap: 'wrap' }}>
          <TextoMotivo p={p} />
          <Pastilla tono={sinStock ? 'wa' : tono}>{sinStock ? (r.va ? `Sin stock: ${r.espera}` : 'Sin stock') : texto}</Pastilla>
        </div>
      )),
      sacar: p.estado === 'pendiente' && 'x',
    }
  })
  const total = borrador.reduce((s, b) => s + b.cant, 0)
  const grupos: GrupoLista[] = [
    { clave: 'manual', titulo: 'Nuevo pedido', prods: prodsNuevos, pie: <BuscadorManual cierraAlElegir sentido="llevar" placeholder="Buscar producto o insumo…" buscar={buscar} onAgregar={agregar} /> },
    ...(prodsPedidos.length ? [{ clave: 'local' as const, titulo: 'Pedido del Local', prods: prodsPedidos }] : []),
  ]
  return (
    <>
      {error && (
        <div style={{ marginBottom: space[3] }}>
          <Notice tone="danger" icon="⚠">No se pudo leer el pedido del Local.</Notice>
        </div>
      )}
      <div style={{ display: 'flex', alignItems: 'center', gap: space[2], flexWrap: 'wrap', marginBottom: space[3] }}>
        <span style={{ fontSize: font.md, color: color.ink2 }}>
          <b>{total}</b> para pedir
        </span>
        <Button variant="solid" tone="brand" loading={mandando} disabled={!borrador.length} onClick={() => void pedir()} style={{ marginLeft: 'auto', height: 44, minWidth: 170, fontSize: font.lg }}>
          Pedir
        </Button>
      </div>
      <ListaRepo grupos={grupos} onCant={(vid, n) => cambiar(vid, { cant: Math.max(1, n) })} onSacar={(pid) => (borrador.some((b) => b.vid === pid) ? setBorrador((bs) => bs.filter((b) => b.vid !== pid)) : void sacar(pid))} />
    </>
  )
}
