'use client'

/**
 * Conteos enviados (Darío 1-dic-2026: «quiero mandarle yo el trabajo que tienen que hacer»). Un admin elige qué productos
 * contar y los envía; en el Conteo de depósito de esa marca aparecen arriba, y «Contar» deja la lista con SOLO esos.
 * Se da por hecho solo (el servidor) cuando todos sus productos tienen un conteo guardado después de enviarlo.
 * La regla: `lib/conteo-pedidos/core.core.js`.
 */
import { useMemo, useState } from 'react'
import type { ConteoPedido } from '@/lib/conteo-pedidos/cliente'
import type { CdepProducto } from '@/lib/conteo-deposito/tipos'
import { stockSistema } from '@/lib/conteo-deposito/core'
import { BuscarInput, Button, Field, Input, Modal, Notice, color, font, space } from '@/components/ui'

const fechaCorta = (iso: string) => {
  const d = new Date(iso)
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`
}

/** Cuántos productos del pedido ya se contaron después de enviarlo (`lastCount`: ms del último conteo por pid). */
export const contadosDe = (p: ConteoPedido, lastCount: Record<string, number>) => {
  const desde = Date.parse(p.creado_en) || 0
  return p.productos.filter((x) => (lastCount[x.pid] || 0) > desde).length
}

export function ConteosEnviados({
  pedidos,
  lastCount,
  activo,
  admin,
  onContar,
  onDescartar,
}: {
  pedidos: ConteoPedido[]
  lastCount: Record<string, number>
  activo: number | null
  admin: boolean
  onContar: (id: number | null) => void
  onDescartar: (p: ConteoPedido) => void
}) {
  if (!pedidos.length) return null
  const enCurso = pedidos.find((p) => p.id === activo) || null
  if (enCurso) {
    const n = contadosDe(enCurso, lastCount)
    return (
      <Notice tone="brand" icon="📋" style={{ marginBottom: space[3] }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: space[3], flexWrap: 'wrap' }}>
          <span>
            Contando <b>{enCurso.titulo}</b> · {n} de {enCurso.productos.length} contados. Se ven sólo estos productos.
          </span>
          <Button size="sm" variant="outline" onClick={() => onContar(null)} style={{ marginLeft: 'auto' }}>
            Ver todo el depósito
          </Button>
        </div>
      </Notice>
    )
  }
  return (
    <div style={{ display: 'grid', gap: space[2], marginBottom: space[3] }}>
      <div style={{ fontSize: font.sm, fontWeight: 700, color: color.ink }}>Conteos pendientes</div>
      {pedidos.map((p) => {
        const n = contadosDe(p, lastCount)
        return (
          <div key={p.id} style={{ border: `1px solid ${color.brand}`, borderRadius: 10, padding: space[3], display: 'flex', alignItems: 'center', gap: space[3], flexWrap: 'wrap' }}>
            <div style={{ minWidth: 0, flex: '1 1 220px' }}>
              <div style={{ fontWeight: 700, color: color.ink }}>{p.titulo}</div>
              <div style={{ fontSize: font.xs, color: color.mut }}>
                {p.productos.length} {p.productos.length === 1 ? 'producto' : 'productos'} · {n} contados · {p.origen === 'alertas' ? 'No encontrados · ' : ''}
                {p.creado_por || '—'} · {fechaCorta(p.creado_en)}
              </div>
            </div>
            {admin && (
              <Button size="sm" variant="ghost" tone="danger" onClick={() => onDescartar(p)}>
                Descartar
              </Button>
            )}
            <Button size="sm" variant="solid" tone="brand" onClick={() => onContar(p.id)}>
              Contar
            </Button>
          </div>
        )
      })}
    </div>
  )
}

/** El diálogo del admin: elegir los productos (todos o algunos) y enviarlos a contar. */
export function EnviarConteo({
  abierto,
  products,
  onCerrar,
  onEnviar,
}: {
  abierto: boolean
  products: CdepProducto[]
  onCerrar: () => void
  onEnviar: (productos: { pid: string; name: string }[], titulo: string) => Promise<boolean>
}) {
  const [q, setQ] = useState('')
  const [elegidos, setElegidos] = useState<Set<string>>(new Set())
  const [titulo, setTitulo] = useState('')
  const [enviando, setEnviando] = useState(false)

  const ordenados = useMemo(() => products.slice().sort((a, b) => a.name.localeCompare(b.name, 'es')), [products])
  const t = q.trim().toLowerCase()
  const visibles = useMemo(() => (t ? ordenados.filter((p) => p.name.toLowerCase().includes(t)) : ordenados), [ordenados, t])
  const todosVisibles = visibles.length > 0 && visibles.every((p) => elegidos.has(String(p.pid)))

  const alternar = (pid: string) =>
    setElegidos((s) => {
      const n = new Set(s)
      if (n.has(pid)) n.delete(pid)
      else n.add(pid)
      return n
    })
  const alternarVisibles = () =>
    setElegidos((s) => {
      const n = new Set(s)
      for (const p of visibles) {
        if (todosVisibles) n.delete(String(p.pid))
        else n.add(String(p.pid))
      }
      return n
    })

  const cerrar = () => {
    setQ('')
    setElegidos(new Set())
    setTitulo('')
    onCerrar()
  }
  const enviar = async () => {
    const lista = ordenados.filter((p) => elegidos.has(String(p.pid))).map((p) => ({ pid: String(p.pid), name: p.name }))
    if (!lista.length) return
    setEnviando(true)
    const ok = await onEnviar(lista, titulo)
    setEnviando(false)
    if (ok) cerrar()
  }

  return (
    <Modal
      abierto={abierto}
      onCerrar={cerrar}
      titulo="Enviar a contar"
      ancho="ancho"
      cerrarConFondo={false}
      pie={
        <>
          <Button variant="outline" onClick={cerrar}>
            Cancelar
          </Button>
          <Button variant="solid" tone="brand" disabled={!elegidos.size} loading={enviando} onClick={() => void enviar()}>
            {elegidos.size ? `Enviar ${elegidos.size} ${elegidos.size === 1 ? 'producto' : 'productos'}` : 'Enviar'}
          </Button>
        </>
      }
    >
      <div style={{ display: 'grid', gap: space[3] }}>
        <Field label="Nombre (opcional)" hint="Si lo dejás vacío, se arma con los productos.">
          <Input value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder="Ej: Fundas Chrome" maxLength={120} />
        </Field>
        <div style={{ display: 'flex', gap: space[2], alignItems: 'center', flexWrap: 'wrap' }}>
          <BuscarInput value={q} onChange={setQ} placeholder="Buscá un producto (ej: Chrome Case)…" />
          <Button size="sm" variant="outline" onClick={alternarVisibles} disabled={!visibles.length}>
            {todosVisibles ? 'Destildar los que se ven' : t ? `Tildar los ${visibles.length} que se ven` : 'Tildar todos'}
          </Button>
        </div>
        <div style={{ maxHeight: 420, overflowY: 'auto', border: `1px solid ${color.line}`, borderRadius: 8 }}>
          {!visibles.length ? (
            <div style={{ padding: space[3], color: color.mut, fontSize: font.sm }}>No hay productos con ese nombre.</div>
          ) : (
            visibles.map((p) => {
              const pid = String(p.pid)
              return (
                <label key={pid} style={{ display: 'flex', alignItems: 'center', gap: space[2], padding: `${space[2]}px ${space[3]}px`, borderBottom: `1px solid ${color.line}`, cursor: 'pointer', fontSize: font.sm }}>
                  <input type="checkbox" checked={elegidos.has(pid)} onChange={() => alternar(pid)} />
                  <span style={{ flex: 1, minWidth: 0 }}>{p.name}</span>
                  <span style={{ color: color.mut, fontSize: font.xs }}>stock {stockSistema(p, undefined)}</span>
                </label>
              )
            })
          )}
        </div>
        {elegidos.size > 0 && <Notice tone="neutral">Les aparece arriba del Conteo de depósito, con sólo estos productos.</Notice>}
      </div>
    </Modal>
  )
}
