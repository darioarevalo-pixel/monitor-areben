'use client'

/**
 * «Exhibido» en el renglón y «Pendiente de exhibición» debajo del buscador (Bruno, 26-dic: «lo más sutil posible porque el POS está súper
 * cargado»). El botón va debajo del precio, en un lugar que estaba vacío: ⛔ agranda el renglón. La lista se abre en una ventana: ahí el
 * lector cierra el pendiente y ⛔ suma a la venta. Las etiquetas son las de «para exhibir» de Reposición (`useEtiquetasArmado`).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button, Icono, Input, Modal, color, font, radius, space, weight } from '@/components/ui'
import { Foto } from '@/components/caja/partes'
import { useEtiquetasArmado } from '@/components/reposicion/EtiquetasArmado'
import { aVarianteEti } from '@/lib/reposicion/etiquetasExhibir'
import { leerRepoConfigOTirar } from '@/lib/reposicion/cfg'
import type { Producto } from '@/lib/etl/tipos'
import { agregarExhibicion, buscarExhibicion, cerrarExhibicion, leerExhibicion, type Exhibicion, type PendienteExhibicion, type Variante } from '@/lib/caja/cliente'
import { imprimirListaExhibicion } from '@/lib/caja/listaExhibicion'

const claveDe = (p: { product_id: number; size_id: number }) => `${p.product_id}_${p.size_id}`
const rotuloDe = (p: { nombre: string; talle: string }) => [p.nombre, p.talle].filter(Boolean).join(' · ')

/** Lo pendiente. `refresco` cambia con cada venta. Sin la migración, o si ⛔ se pudo leer, `habilitado` queda en false y ⛔ se ve nada. */
export function useExhibicion(activo: boolean, refresco: unknown) {
  const [ex, setEx] = useState<Exhibicion>({ habilitado: false, pendientes: [] })
  const releer = useCallback(() => (activo ? leerExhibicion().then(setEx).catch(() => {}) : Promise.resolve()), [activo])
  useEffect(() => { void releer() }, [releer, refresco])
  return { ...ex, habilitado: activo && ex.habilitado, setEx, releer }
}

export function BotonExhibido({ marcado, tactil, onCambio }: { marcado: boolean; tactil?: boolean; onCambio: (si: boolean) => void }) {
  return (
    <button
      type="button"
      aria-pressed={marcado}
      title="Se vende el exhibido"
      onClick={() => onCambio(!marcado)}
      style={{ margin: `${tactil ? 2 : 6}px -6px 0 auto`, height: tactil ? 36 : 22, padding: '0 6px', border: 0, borderRadius: radius.md, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 3, whiteSpace: 'nowrap', fontSize: font.xs, fontFamily: 'inherit', fontWeight: marcado ? weight.semibold : weight.normal, color: marcado ? color.brand : color.mut, background: marcado ? color.brandBg : 'transparent' }}
    >
      {marcado && <Icono nombre="check" size={12} />}Exhibido
    </button>
  )
}

type Props = { ex: ReturnType<typeof useExhibicion>; productos: Producto[]; fotoDe: (v: Variante) => string | null; onCerrar: () => void }

/** La línea debajo del buscador, siempre a la vista; sin número si ⛔ hay nada. */
export function PendienteDeExhibicion(p: Props) {
  const [abierto, setAbierto] = useState(false)
  if (!p.ex.habilitado) return null
  const n = p.ex.pendientes.length
  return (
    <>
      <button
        type="button"
        onClick={() => { void p.ex.releer(); setAbierto(true) }}
        style={{ justifySelf: 'start', marginTop: space[2], height: 28, padding: 0, border: 0, background: 'transparent', fontFamily: 'inherit', color: color.mut, fontSize: font.sm, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 }}
      >
        Pendiente de exhibición {!!n && <b style={{ color: color.ink2 }}>{n}</b>} <span aria-hidden>›</span>
      </button>
      {abierto && <Ventana {...p} onCerrar={() => { setAbierto(false); p.onCerrar() }} />}
    </>
  )
}

const fila = { display: 'flex', gap: space[2], alignItems: 'center', borderTop: `1px solid ${color.bg2}`, paddingTop: space[3] } as const

function Dato({ p, foto }: { p: PendienteExhibicion; foto: string | null }) {
  return (
    <>
      <div style={{ width: 36, flex: 'none' }}><Foto src={foto} ancho={36} proporcion="1 / 1" /></div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <b style={{ fontSize: font.base }}>{p.nombre}</b>
        <div style={{ fontSize: font.sm, color: color.mut }}>{[p.talle, p.sku].filter(Boolean).join(' · ')} · Local: {p.local}</div>
      </div>
    </>
  )
}

function Ventana({ ex, productos, fotoDe, onCerrar }: Props) {
  const [texto, setTexto] = useState('')
  const [dice, setDice] = useState<{ ok: boolean; t: string } | null>(null)
  const [trabajando, setTrabajando] = useState(false)
  // «Agregar productos»: el mismo campo pasa a buscar por nombre, SKU o código.
  const [agregando, setAgregando] = useState(false)
  const [hallados, setHallados] = useState<{ q: string; productos: PendienteExhibicion[] } | null>(null)
  const campo = useRef<HTMLInputElement>(null)
  const enfocar = () => { setTimeout(() => campo.current?.focus(), 0) }
  useEffect(() => { const t = setTimeout(() => campo.current?.focus(), 80); return () => clearTimeout(t) }, [agregando])

  // 🔴 La campaña elegida en Configurar de Reposición: si ⛔ se pudo leer, ⛔ se imprime (saldría el precio regular).
  const [campania, setCampania] = useState<{ id: string | null; error?: string } | null>(null)
  useEffect(() => {
    let vivo = true
    leerRepoConfigOTirar('zattia').then((c) => vivo && setCampania({ id: c.campaniaEtiqueta ?? null }), (e) => vivo && setCampania({ id: null, error: (e as Error).message }))
    return () => { vivo = false }
  }, [])
  const etiquetas = useEtiquetasArmado(productos, campania?.id ?? null)

  const q = texto.trim()
  useEffect(() => {
    if (!agregando || q.length < 2) return
    let vivo = true
    const t = setTimeout(() => {
      buscarExhibicion(q).then((r) => vivo && setHallados({ q, productos: r.productos }), (e) => vivo && setDice({ ok: false, t: (e as Error).message }))
    }, 250)
    return () => { vivo = false; clearTimeout(t) }
  }, [q, agregando])
  const abiertos = useMemo(() => new Set(ex.pendientes.map(claveDe)), [ex.pendientes])

  const modo = (si: boolean) => { setAgregando(si); setTexto(''); setHallados(null); setDice(null) }
  const hacer = async (f: () => Promise<void>) => {
    if (trabajando) return
    setTrabajando(true); setDice(null)
    try { await f() } catch (e) { setDice({ ok: false, t: (e as Error).message }) } finally { setTrabajando(false); enfocar() }
  }
  const cerrar = (que: { codigo: string } | PendienteExhibicion) => hacer(async () => {
    const r = await cerrarExhibicion('codigo' in que ? { codigo: que.codigo } : { product_id: que.product_id, size_id: que.size_id })
    ex.setEx({ habilitado: r.habilitado, pendientes: r.pendientes })
    if (r.exhibido) setDice({ ok: true, t: `Exhibido: ${rotuloDe(r.exhibido)}` })
  })
  const agregar = (p: PendienteExhibicion) => hacer(async () => {
    ex.setEx(await agregarExhibicion(p))
    modo(false)
    setDice({ ok: true, t: `Agregado: ${rotuloDe(p)}` })
  })
  const leer = () => {
    if (!q) return
    if (!agregando) { setTexto(''); void cerrar({ codigo: q }); return }
    // Con el lector, un código que es de UN producto se agrega solo.
    void hacer(async () => {
      const r = await buscarExhibicion(q)
      setHallados({ q, productos: r.productos })
      const [p] = r.productos
      if (!r.exacto || r.productos.length !== 1 || p.local <= 0 || abiertos.has(claveDe(p))) return
      ex.setEx(await agregarExhibicion(p))
      modo(false)
      setDice({ ok: true, t: `Agregado: ${rotuloDe(p)}` })
    })
  }
  const imprimir = async (p: PendienteExhibicion) => {
    if (!campania) return setDice({ ok: false, t: 'Cargando los precios…' })
    if (campania.error) return setDice({ ok: false, t: `No se pudo leer si hay una campaña con etiqueta propia (${campania.error}). No se imprime hasta resolverlo.` })
    if (etiquetas.bloqueo) return setDice({ ok: false, t: etiquetas.bloqueo })
    setDice(null)
    const e = etiquetas.decidir(String(p.product_id))
    if (e?.tipo === 'sin-precio') return setDice({ ok: false, t: `${p.nombre}: no tiene precio en Tienda Nube. No se imprime.` })
    if (e?.tipo === 'campania-provisoria') return setDice({ ok: false, t: `${p.nombre}: el precio de la campaña no está confirmado. Consultá antes de etiquetar.` })
    await etiquetas.imprimirExhibir(aVarianteEti({ vid: claveDe(p), pid: String(p.product_id), name: p.nombre, size: p.talle, sku: p.sku ?? '', barcode: p.barcode ?? '', local: p.local, deposito: 0 }))
  }
  const fotoDelPendiente = (p: PendienteExhibicion) => fotoDe({ product_id: p.product_id, size_id: p.size_id, product_name: p.nombre, size_name: p.talle, sku: p.sku, barcode: p.barcode })

  const rotulo = agregando ? 'Código de barras, SKU o nombre y talle' : 'Escanear el que se exhibe'
  const encontrados = agregando && q.length > 1 && hallados?.q === q ? hallados.productos : null
  // Apretar un botón ⛔ le roba el foco al campo del lector.
  const sinFoco = (e: React.MouseEvent) => e.preventDefault()
  return (
    <Modal abierto onCerrar={onCerrar} titulo="Pendiente de exhibición">
      <div style={{ display: 'grid', gap: space[3] }}>
        <Input ref={campo} value={texto} onChange={(e) => setTexto(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); leer() } }} placeholder={rotulo} aria-label={rotulo} autoComplete="off" />
        {dice && <span role="status" style={{ fontSize: font.sm, color: dice.ok ? color.successInk : color.danger }}>{dice.t}</span>}
        {agregando ? (
          <>
            {encontrados && !encontrados.length && <span style={{ color: color.mut }}>Ningún producto coincide con «{q}».</span>}
            {encontrados?.map((p) => {
              const ya = abiertos.has(claveDe(p))
              return (
                <div key={claveDe(p)} style={fila}>
                  <Dato p={p} foto={fotoDelPendiente(p)} />
                  <Button size="sm" variant="outline" disabled={trabajando || p.local <= 0 || ya} aria-label={`Agregar «${rotuloDe(p)}»`} onClick={() => void agregar(p)}>{ya ? 'Agregado' : p.local <= 0 ? 'Sin stock' : 'Agregar'}</Button>
                </div>
              )
            })}
            <div><Button size="sm" variant="ghost" onClick={() => modo(false)}>Volver</Button></div>
          </>
        ) : (
          <>
            {!ex.pendientes.length && <span style={{ color: color.mut }}>Sin productos pendientes de exhibición.</span>}
            {ex.pendientes.map((p) => (
              <div key={claveDe(p)} style={fila}>
                <Dato p={p} foto={fotoDelPendiente(p)} />
                <Button size="sm" variant="outline" title="Imprimir etiqueta de precio" aria-label={`Imprimir etiqueta de precio: «${rotuloDe(p)}»`} onMouseDown={sinFoco} onClick={() => void imprimir(p)}><Icono nombre="impresora" size={16} /></Button>
                <Button size="sm" variant="outline" title="Exhibido" aria-label={`Exhibido: «${rotuloDe(p)}»`} disabled={trabajando} onClick={() => void cerrar(p)}><Icono nombre="check" size={16} /></Button>
              </div>
            ))}
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <Button size="sm" variant="ghost" onClick={() => modo(true)}>Agregar productos</Button>
              {!!ex.pendientes.length && (
                <Button size="sm" variant="ghost" title="80 mm" onMouseDown={sinFoco} onClick={() => imprimirListaExhibicion(ex.pendientes, Date.now()).catch((e) => setDice({ ok: false, t: `No se pudo imprimir la lista: ${(e as Error).message}` }))}><Icono nombre="impresora" size={14} /> Imprimir lista</Button>
              )}
            </div>
          </>
        )}
      </div>
    </Modal>
  )
}
