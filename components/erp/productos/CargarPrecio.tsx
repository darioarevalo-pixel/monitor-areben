'use client'

/**
 * «Cargar en el ERP» de la ficha de un producto: un precio (de una lista) o el costo (`cargarPrecio`/`cargarCosto` del motor,
 * contrato §13). Una fila nueva: lo anterior queda en el historial; manda sobre la copia de GN, pero mientras GN vive ⛔ cambia
 * lo que cobra la Caja ni lo que muestra Tienda Nube. Era el formulario de `PreciosProducto` (15-oct), igual por dentro.
 *
 * 🔑 El proveedor del costo es una FICHA del ERP (sql/013; Bruno, 15-oct): se elige de la lista o se da de alta. Sin la tabla
 *    en la base, se escribe como texto. Viene elegido el proveedor del producto (el de Ingresos).
 * 🔑 El monto pasa por `parsearMonto` (el de compromisos): el punto decimal de `String(n)` ⛔ se lee como miles.
 */

import { useEffect, useState } from 'react'
import { Button, ConfirmDetalle, Field, Input, MoneyText, Select, space, useConfirmar } from '@/components/ui'
import { cargarPrecioCosto, guardarProveedor, leerProveedores, type MarcaErp, type PrecioDeProducto, type ProveedorErp } from '@/lib/erp/cliente'
import { parsearMonto } from '@/lib/compromisos/plata.core.js'
import { hayOferta, planDePrecio } from '@/lib/erp/precio.core.js'
import { useTiendaErp } from '@/lib/erp/linea-erp'

/** En el selector de proveedor: escribir uno que ⛔ está en la lista (texto, como antes de la tabla). */
const OTRO = 'otro'
/** 2026-11-25 → 25/11. */
const diaMes = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`

export function CargarPrecio({ marca, ficha, onListo, onError, fijo, onCancelar }: {
  marca: MarcaErp
  ficha: PrecioDeProducto
  /** Darío 20-nov: el lápiz de la fila ya dice QUÉ se edita (`costo` o `precio:<lista>`): sin el desplegable «Qué». */
  fijo?: string
  onCancelar?: () => void
  /** Se cargó (el texto de lo hecho y, si vino, el aviso del motor): la ficha y la lista se vuelven a leer. */
  onListo: (hecho: string, aviso?: string | null) => void
  onError: (e: string) => void
}) {
  // Los proveedores de la tienda del menú (Bruno, 30-oct): mirando Stunned, ⛔ los talleres de Zattia; y los sin productos.
  const tienda = useTiendaErp()
  const [que, setQue] = useState(fijo ?? 'costo')
  const [monto, setMonto] = useState('')
  const [desde, setDesde] = useState('')
  const [motivo, setMotivo] = useState('')
  const [proveedor, setProveedor] = useState('')
  // '' = sin proveedor, un id, u OTRO (texto libre). De entrada, el proveedor del producto (el de Ingresos).
  const [proveedorId, setProveedorId] = useState(ficha.proveedor?.id ?? '')
  const [proveedores, setProveedores] = useState<ProveedorErp[] | null>(null)
  const [sinLista, setSinLista] = useState<string | null>(null)
  const [nuevo, setNuevo] = useState<{ nombre: string; cuit: string } | null>(null)
  const [trabajando, setTrabajando] = useState(false)
  // Cambiando el Online de un producto EN OFERTA (Bruno, 16-dic): '' = todavía ⛔ eligió; sin elegir ⛔ se guarda.
  const [decision, setDecision] = useState<'' | 'dejar' | 'cambiar' | 'sacar'>('')
  const [nuevaOferta, setNuevaOferta] = useState('')
  const { confirmar } = useConfirmar()
  const online = ficha.listas.find((l) => l.lista === 'online')
  const oferta = ficha.listas.find((l) => l.lista === 'oferta')
  const enOferta = hayOferta(online?.precio, oferta?.precio)
  /** Lo que aplica el servidor al guardar, con la misma regla: la Oferta y a cuánto se vende. */
  const planDe = (n: number) => que !== 'precio:online' && que !== 'precio:oferta' ? null : planDePrecio({
    lista: que === 'precio:online' ? 'online' : 'oferta', online: online?.precio, oferta: oferta?.precio, fuente: oferta?.fuente, nuevo: n,
    decision: decision === 'cambiar' ? parsearMonto(nuevaOferta) || -1 : decision || null,
  })

  // La lista se lee al abrir el formulario; si la base todavía ⛔ tiene la tabla, queda el texto.
  const [vuelta, setVuelta] = useState(0)
  useEffect(() => {
    let vivo = true
    leerProveedores(marca, tienda, true)
      .then((r) => { if (vivo) { setProveedores(r.proveedores); setSinLista(null) } })
      .catch((e) => { if (vivo) { setProveedores([]); setSinLista(e instanceof Error ? e.message : 'No se pudieron leer los proveedores.') } })
    return () => { vivo = false }
  }, [marca, tienda, vuelta])

  async function correr(fn: () => Promise<void>, fallo: string) {
    setTrabajando(true)
    try {
      await fn()
    } catch (e) {
      onError(e instanceof Error ? e.message : fallo)
    } finally {
      setTrabajando(false)
    }
  }

  async function cargar() {
    const esCosto = que === 'costo'
    const lista = esCosto ? undefined : que.slice('precio:'.length)
    const n = parsearMonto(monto)
    if (!Number.isFinite(n) || n < 0) { onError('Falta el monto.'); return }
    const nombre = esCosto ? 'Costo' : `Precio ${ficha.listas.find((l) => l.lista === lista)?.nombre ?? lista}`
    const conFicha = esCosto && proveedorId !== '' && proveedorId !== OTRO
    const nombreProveedor = !esCosto ? null : conFicha ? proveedores?.find((p) => p.id === proveedorId)?.nombre ?? null : proveedorId === OTRO ? proveedor.trim() || null : null
    const antes = esCosto ? ficha.costo?.costo : lista === 'oferta' && !enOferta ? null : ficha.listas.find((l) => l.lista === lista)?.precio
    const plan = planDe(n)
    if (plan?.error) { onError(plan.error); return }
    if (plan?.falta) { onError('Elegí qué hacer con la oferta.'); return }
    // Darío 21-nov: una pregunta y el dato que cambia; sin explicar cómo sigue.
    const ok = await confirmar({
      titulo: `¿Guardar el ${esCosto ? 'costo' : `precio ${ficha.listas.find((l) => l.lista === lista)?.nombre ?? lista}`} de ${ficha.nombre ?? `producto ${ficha.producto}`}?`,
      mensaje: (
        <div>
          <div style={{ fontSize: 18, fontVariantNumeric: 'tabular-nums' }}>{antes != null ? <><MoneyText value={antes} /> → </> : null}<MoneyText value={n} /></div>
          {plan && enOferta && <ConfirmDetalle label="Oferta" valor={plan.termina ? 'Sin oferta' : <MoneyText value={plan.cargaOferta ?? (lista === 'oferta' ? n : oferta!.precio!)} />} />}
          {plan?.vende != null && <ConfirmDetalle label="Se vende a" valor={<MoneyText value={plan.vende} />} />}
          {desde && <ConfirmDetalle label="Desde" valor={diaMes(desde)} />}
          {esCosto && <ConfirmDetalle label="Proveedor" valor={nombreProveedor ?? 'Sin proveedor'} />}
        </div>
      ),
      ok: 'Guardar',
      tono: 'brand',
    })
    if (!ok) return
    await correr(async () => {
      const r = await cargarPrecioCosto(marca, { que: esCosto ? 'costo' : 'precio', producto: ficha.producto, monto: n, lista, desde, motivo, ...(lista === 'online' && enOferta && decision ? { oferta: decision === 'cambiar' ? parsearMonto(nuevaOferta) : decision } : {}), ...(esCosto ? (conFicha ? { proveedorId } : { proveedor: proveedorId === OTRO ? proveedor : '' }) : {}) })
      setMonto(''); setDesde(''); setMotivo(''); setProveedor('')
      onListo(r.futuro ? `${nombre} guardado desde el ${diaMes(desde)}.` : `${nombre} guardado.${r.vende != null && !r.futuro ? ` Se vende a $ ${r.vende.toLocaleString('es-AR')}.` : ''}`, r.aviso)
    }, 'No se pudo cargar.')
  }

  /** Alta de un proveedor desde el formulario del costo: queda elegido. Si ya existía, se elige ése. */
  const altaProveedor = () => correr(async () => {
    if (!nuevo) return
    const r = await guardarProveedor(marca, { nombre: nuevo.nombre, cuit: nuevo.cuit || undefined })
    setNuevo(null)
    // 🔴 Se elige recién cuando la lista se vuelve a leer: si no, el formulario mostraría «Sin proveedor» y mandaría el id.
    const l = await leerProveedores(marca, tienda, true)
    setProveedores(l.proveedores)
    if (!l.proveedores.some((p) => p.id === r.proveedor.id)) {
      // Ya existía y le hace productos a la OTRA tienda: la lista es de ésta (30-oct) ⇒ ⛔ se elige callado.
      if (r.yaExistia) onError(`${r.proveedor.nombre} ya es proveedor de la otra marca.`)
      setVuelta((x) => x + 1); return
    }
    setProveedorId(r.proveedor.id)
  }, 'No se pudo guardar el proveedor.')

  const ahora = que === 'costo' ? ficha.costo?.costo : que === 'precio:oferta' && !enOferta ? null : ficha.listas.find((l) => `precio:${l.lista}` === que)?.precio
  const escrito = parsearMonto(monto)
  // La pregunta sale sólo cuando hace falta: el producto está en oferta y el Online nuevo queda más alto que ella.
  const pregunta = que === 'precio:online' && enOferta && Number.isFinite(escrito) && escrito > oferta!.precio!
  const faltaElegir = pregunta && (!decision || (decision === 'cambiar' && !nuevaOferta.trim()))
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: space[2] }}>
      <div style={{ display: 'flex', gap: space[2], flexWrap: 'wrap', alignItems: 'flex-end' }}>
        {!fijo && <Field label="Qué">
          <Select value={que} onChange={(e) => setQue(e.target.value)}>
            <option value="costo">Costo</option>
            {ficha.listas.map((l) => <option key={l.lista} value={`precio:${l.lista}`}>Precio {l.nombre}</option>)}
          </Select>
        </Field>}
        <Field label={fijo ? (que === 'costo' ? 'Costo' : 'Precio') : 'Monto'} style={{ flex: '1 1 120px' }}>
          <Input value={monto} onChange={(e) => setMonto(e.target.value)} inputMode="decimal" placeholder={ahora != null ? `$ ${ahora.toLocaleString('es-AR')}` : '$ 0'} autoFocus={!!fijo} onKeyDown={(e) => { if (e.key === 'Enter' && monto.trim()) void cargar(); if (e.key === 'Escape' && onCancelar) { e.stopPropagation(); onCancelar() } }} />
        </Field>
        <Field label="Desde">
          <Input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} />
        </Field>
      </div>
      {pregunta && (
        <fieldset style={{ margin: 0, padding: 0, border: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <legend style={{ padding: 0, marginBottom: 6, fontWeight: 600 }}>En oferta a <MoneyText value={oferta!.precio!} /></legend>
          {([['dejar', 'Dejar la oferta', oferta!.precio!], ['cambiar', 'Cambiar la oferta', null], ['sacar', 'Sacar la oferta', escrito]] as const).map(([k, texto, vende]) => (
            <label key={k} style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 32, cursor: 'pointer' }}>
              <input type="radio" name="oferta-al-cambiar" checked={decision === k} onChange={() => setDecision(k)} />
              <span>{texto}</span>
              {vende != null && <span style={{ opacity: 0.75 }}>· se vende a <MoneyText value={vende} /></span>}
            </label>
          ))}
          {decision === 'cambiar' && (
            <Field label="Oferta" style={{ maxWidth: 180 }}>
              <Input value={nuevaOferta} onChange={(e) => setNuevaOferta(e.target.value)} inputMode="decimal" placeholder={`$ ${oferta!.precio!.toLocaleString('es-AR')}`} autoFocus />
            </Field>
          )}
        </fieldset>
      )}
      {que === 'costo' && (sinLista ? (
        <Field label="Proveedor">
          <Input value={proveedor} onChange={(e) => { setProveedorId(OTRO); setProveedor(e.target.value) }} placeholder="Opcional" />
        </Field>
      ) : (
        <div style={{ display: 'flex', gap: space[2], flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <Field label="Proveedor" style={{ flex: '1 1 200px' }}>
            <Select value={proveedorId} onChange={(e) => setProveedorId(e.target.value)} disabled={proveedores == null}>
              <option value="">{proveedores == null ? 'Leyendo proveedores…' : 'Sin proveedor'}</option>
              {(proveedores ?? []).map((p) => <option key={p.id} value={p.id}>{p.nombre}{p.cuit ? ` · ${p.cuit}` : ''}</option>)}
              <option value={OTRO}>Otro</option>
            </Select>
          </Field>
          {proveedorId === OTRO && (
            <Field label="Nombre" style={{ flex: '1 1 160px' }}>
              <Input value={proveedor} onChange={(e) => setProveedor(e.target.value)} />
            </Field>
          )}
          {!nuevo && <Button variant="outline" disabled={trabajando || proveedores == null} onClick={() => setNuevo({ nombre: proveedor, cuit: '' })}>Nuevo proveedor</Button>}
        </div>
      ))}
      {que === 'costo' && sinLista && <p style={{ margin: 0, fontSize: 13, opacity: 0.75 }}>{sinLista}</p>}
      {que === 'costo' && nuevo && (
        <div style={{ display: 'flex', gap: space[2], flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <Field label="Nombre" style={{ flex: '2 1 200px' }}>
            <Input value={nuevo.nombre} onChange={(e) => setNuevo({ ...nuevo, nombre: e.target.value })} />
          </Field>
          <Field label="CUIT" style={{ flex: '1 1 140px' }}>
            <Input value={nuevo.cuit} onChange={(e) => setNuevo({ ...nuevo, cuit: e.target.value })} inputMode="numeric" placeholder="Opcional" />
          </Field>
          <Button disabled={trabajando || !nuevo.nombre.trim()} onClick={() => void altaProveedor()}>Crear proveedor</Button>
          <Button variant="outline" onClick={() => setNuevo(null)}>Cancelar</Button>
        </div>
      )}
      <div style={{ display: 'flex', gap: space[2], flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <Field label="Motivo" style={{ flex: '1 1 220px' }}>
          <Input value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Opcional" />
        </Field>
        {onCancelar && <Button variant="outline" disabled={trabajando} onClick={onCancelar}>Cancelar</Button>}
        <Button variant="solid" tone="brand" disabled={trabajando || !monto.trim() || faltaElegir} onClick={() => void cargar()}>Guardar</Button>
      </div>
    </div>
  )
}
