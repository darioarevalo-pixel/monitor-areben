'use client'
/** El cliente del pedido: buscarlo (nombre, teléfono o documento) o crearlo con el nombre escrito. Lo usan el punto de venta y la ficha. */
import { useEffect, useState } from 'react'
import { Button, Field, Input, Notice } from '@/components/ui'
import { buscarClientesMayorista, crearClienteMayorista, type ClienteMayorista } from '@/lib/erp/cliente'

export function ElegirCliente({ etiqueta, onElegir, telefono = '' }: {
  etiqueta: string
  onElegir: (c: ClienteMayorista) => void
  /** El que dejó en el catálogo: sale cargado al crearlo. */
  telefono?: string
}) {
  const [q, setQ] = useState('')
  const [hallado, setHallado] = useState<{ q: string; clientes: ClienteMayorista[] } | null>(null)
  const [nuevo, setNuevo] = useState<{ nombre: string; telefono: string } | null>(null)
  const [error, setError] = useState('')
  const [creando, setCreando] = useState(false)
  const texto = q.trim()

  useEffect(() => {
    if (texto.length < 2) return
    let vivo = true
    const t = setTimeout(() => {
      buscarClientesMayorista(texto)
        .then((r) => { if (vivo) { setHallado({ q: texto, clientes: r.clientes }); setError('') } })
        .catch((e) => { if (vivo) setError(e instanceof Error ? e.message : 'No se pudieron buscar los clientes.') })
    }, 250)
    return () => { vivo = false; clearTimeout(t) }
  }, [texto])

  async function crear() {
    if (!nuevo) return
    setCreando(true); setError('')
    try { onElegir((await crearClienteMayorista(nuevo)).cliente) } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo crear el cliente.')
    } finally { setCreando(false) }
  }

  if (nuevo) {
    return (
      <div style={{ display: 'grid', gap: 8 }}>
        <Field label="Nombre"><Input value={nuevo.nombre} maxLength={120} onChange={(e) => setNuevo({ ...nuevo, nombre: e.target.value })} /></Field>
        <Field label="Teléfono"><Input value={nuevo.telefono} inputMode="tel" maxLength={40} placeholder="341 555-1234" onChange={(e) => setNuevo({ ...nuevo, telefono: e.target.value })} /></Field>
        {error && <Notice tone="danger">{error}</Notice>}
        <div style={{ display: 'flex', gap: 8 }}>
          <Button variant="solid" tone="brand" loading={creando} disabled={!nuevo.nombre.trim()} onClick={crear}>Crear cliente</Button>
          <Button onClick={() => { setNuevo(null); setError('') }}>Cancelar</Button>
        </div>
      </div>
    )
  }
  const lista = texto.length >= 2 && hallado?.q === texto ? hallado.clientes : null
  return (
    <div style={{ display: 'grid', gap: 6 }}>
      <Field label={etiqueta}><Input value={q} maxLength={80} autoComplete="off" placeholder="Nombre o teléfono" onChange={(e) => setQ(e.target.value)} /></Field>
      {lista && (
        <div className="may-sug">
          {lista.slice(0, 6).map((c) => (
            <button key={c.id} type="button" style={{ height: 'auto' }} onClick={() => onElegir(c)}>
              <b>{c.nombre}</b>{(c.telefono || c.cuenta) && <span className="may-mut" style={{ display: 'block', fontWeight: 400 }}>{[c.telefono, c.cuenta ? 'Cuenta corriente' : null].filter(Boolean).join(' · ')}</span>}
            </button>
          ))}
          <button type="button" style={{ height: 'auto' }} onClick={() => setNuevo({ nombre: texto, telefono })}>Crear cliente «{texto}»</button>
        </div>
      )}
      {error && <Notice tone="danger">{error}</Notice>}
    </div>
  )
}
