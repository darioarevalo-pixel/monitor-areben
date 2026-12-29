'use client'
/**
 * «PRODUCTO NO ENCONTRADO» en la ficha (Bruno 29-dic-2026: «una incidencia en la ficha, con un estado de producto no encontrado»; la resuelve
 * el Local; maqueta https://claude.ai/artifact/GnSR6WsB4oi6w1i2bJzmUS). Se abre sola al cerrar la preparación, UNA por pedido, y ⛔ se
 * cierra a mano: la cierran «Marcar encontrado», «Eliminar del pedido», «Cambiar producto» o cancelar la venta. La regla:
 * `lib/erp/no-encontrado.core.js`; el servidor, `api/_erp-no-encontrado.js`.
 */
import { useState } from 'react'
import type { IncidenciaNoEncontrado } from '@/lib/erp/cliente'
import { Cu, I } from './CambiarProductoTN'
import { Mensaje } from './FallaEnvio'

const hora = (iso: string) => new Date(iso).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Argentina/Buenos_Aires' })
/** «VESTIDO HEAVEN · M» ⇒ «Vestido Heaven (M)»: al cliente ⛔ se le escribe en mayúsculas. */
const lindo = (n: string) => { const [p, v] = n.split(' · '), t = (x: string) => x.toLowerCase().replace(/(^|\s)\S/g, (l) => l.toUpperCase()); return v ? `${t(p)} (${v.length > 3 ? v.toLowerCase() : v})` : t(p) }
const mensajeDe = (x: IncidenciaNoEncontrado, cliente: string | null, marca: string) => {
  const faltan = x.productos.filter((p) => p.estado === 'falta').map((p) => lindo(p.nombre)), varios = faltan.length > 1
  const lista = varios ? `${faltan.slice(0, -1).join(', ')} y ${faltan[faltan.length - 1]}` : faltan[0]
  return `¡Hola${cliente ? ` ${cliente.split(' ')[0]}` : ''}! Te escribimos de ${marca} por tu pedido #${x.pedido}. Lamentablemente nos quedamos sin stock de ${lista}. ¿Preferís ${varios ? 'cambiarlos por otros productos' : 'cambiarlo por otro producto'} o que te devolvamos el dinero? Disculpá las molestias.`
}

export function NoEncontrado({ x, cliente, marca, trabajando, onEncontrado, onAvisada, onEliminar, onCambiar, onCancelar }: {
  x: IncidenciaNoEncontrado; cliente: string | null; marca: string; trabajando: boolean
  onEncontrado: (linea: string) => void; onAvisada: () => void
  onEliminar: ((p: IncidenciaNoEncontrado['productos'][number]) => void) | null; onCambiar: (() => void) | null; onCancelar: (() => void) | null
}) {
  const [verMsg, setVerMsg] = useState(false)
  // Cerrada: se nombra lo que faltó, ⛔ lo que al final apareció.
  const lista = x.estado === 'cerrada' && x.cierre !== 'Encontrado' ? x.productos.filter((p) => p.estado !== 'encontrado') : x.productos.filter((p) => p.estado !== 'fuera'), n = lista.length
  if (x.estado === 'cerrada')
    return (
      <section className="seg-c" aria-label="Producto no encontrado" style={{ borderColor: 'var(--mo-line)', background: 'var(--mo-surface)' }}>
        <div className="top"><Cu k="check" tono="ok" tam="s" /><div style={{ minWidth: 0 }}><b>{x.cierre === 'Encontrado' ? (n > 1 ? 'Productos encontrados' : 'Producto encontrado') : `${n > 1 ? 'Productos no encontrados' : 'Producto no encontrado'} · ${x.cierre}`}</b>
          <div className="w">{lista.map((p) => p.nombre).join(' · ')}{x.cerrada_en ? ` · ${hora(x.cerrada_en)}` : ''}{x.cerrada_por ? ` · ${x.cerrada_por}` : ''}</div></div></div>
      </section>
    )
  return (
    <section className="seg-c" aria-label="Producto no encontrado" style={{ borderColor: 'var(--mo-danger-border)', background: 'var(--mo-danger-bg)' }}>
      <div className="top"><Cu k="cajavacia" tono="ro" tam="s" />
        <div style={{ minWidth: 0 }}><b>{n > 1 ? 'Productos no encontrados' : 'Producto no encontrado'}</b><div className="w">Preparación del {hora(x.creada_en)}</div></div>
        <span className="pill t-ne" style={{ marginLeft: 'auto' }}>{x.avisada_en ? `Cliente avisado · ${hora(x.avisada_en)}` : 'Responsable: Local'}</span></div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>{x.productos.map((p) => (
        <div key={p.linea_id} style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', background: 'var(--mo-surface)', border: '1px solid var(--mo-line)', borderRadius: 10, padding: '8px 12px' }}>
          <span style={{ flex: '1 1 180px', minWidth: 0 }}><b>{p.nombre}</b> <span className="w" style={{ color: 'var(--mo-mut)', fontSize: 12.5 }}>{p.sku}</span></span>
          {p.estado === 'falta'
            ? <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{onEliminar && p.cantidad === 1 && <button type="button" className="b ro" disabled={trabajando} onClick={() => onEliminar(p)}><I k="sacar" c="ic16" />Eliminar del pedido</button>}
              <button type="button" className="b" disabled={trabajando} onClick={() => onEncontrado(p.linea_id)}><I k="check" c="ic16" />Marcar encontrado</button></span>
            : <span className="pill t-ok"><I k="check" />Encontrado</span>}
        </div>))}</div>
      {verMsg && <><Mensaje titulo="Mensaje para el cliente" texto={mensajeDe(x, cliente, marca)} />
        {!x.avisada_en && <div><button type="button" className="b p" disabled={trabajando} onClick={() => { onAvisada(); setVerMsg(false) }}><I k="check" c="ic16" />Marcar avisado</button></div>}</>}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className={`b ${x.avisada_en || verMsg ? '' : 'p'}`} aria-expanded={verMsg} onClick={() => setVerMsg((v) => !v)}><I k="copiar" c="ic16" />{verMsg ? 'Ocultar mensaje' : x.avisada_en ? 'Ver mensaje' : 'Avisar al cliente'}</button>
        {onCambiar && <button type="button" className={`b ${x.avisada_en ? 'p' : ''}`} onClick={onCambiar}><I k="cambio" c="ic16" />Cambiar producto</button>}
        {onCancelar && <button type="button" className="b ro" onClick={onCancelar}><I k="anular" c="ic16" />Cancelar venta</button>}
      </div>
    </section>
  )
}
