'use client'

/**
 * El Historial de Reposición y Devolución con la forma del POS (12-dic-2026; antes, Darío 12-oct-2026): una tarjeta por
 * preparación y, tocándola, qué se escaneó de cada producto. Arriba, lo que más veces no se encontró: la señal de un stock
 * mal cargado (el sistema dice que hay y en el estante no).
 *
 * 🔑 «Más veces no encontradas» cuenta sólo lo que tiene la revisión ABIERTA en Alertas (`leerNoEncontrados`): lo que
 * administración ya revisó ⛔ vuelve a aparecer. Sólo lee (`api/_repo-armado.js?action=historial`); las descartadas no van.
 */

import { useEffect, useMemo, useState } from 'react'
import { leerNoEncontrados } from '@/lib/alertas/cliente'
import { estadoRenglon, leerHistorial, masNoEncontradas, noEncontradas, resumenArmado, talle, type Armado, type EstadoRenglon, type LineaPedido, numeroMayorista, vaAlDeposito } from '@/lib/reposicion/armado'
import { codigoPedido } from '@/lib/erp/mayorista.core.js'
import type { LineaZ } from '@/lib/reposicion/porVentas'
import { EmptyState, Esqueleto, Notice, color, font, space, weight } from '@/components/ui'
import { FotoProducto, Pastilla } from './partes'

const fechaCorta = (iso: string) => new Date(iso + 'T12:00:00').toLocaleDateString('es-AR', { weekday: 'short', day: '2-digit', month: '2-digit' })
const hora = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }) : '—')
function duracion(desde: string, hasta: string | null): string {
  if (!hasta) return ''
  const min = Math.max(0, Math.round((new Date(hasta).getTime() - new Date(desde).getTime()) / 60000))
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}`
}

const ESTADO: Record<Armado['estado'], { txt: string; tono: 'ok' | 'br' | 'da' | 'ne' }> = {
  transferido: { txt: 'Transferida', tono: 'ok' },
  en_curso: { txt: 'En curso', tono: 'br' },
  transfiriendo: { txt: 'Sin confirmar', tono: 'da' },
  revisar: { txt: 'Sin confirmar', tono: 'da' },
  cancelado: { txt: 'Descartada', tono: 'ne' },
  // No llega nunca: el servidor no manda borradores al historial.
  sin_enviar: { txt: 'Sin enviar', tono: 'ne' },
  // Tampoco: el pedido sin empezar se ve en «Para preparar».
  para_preparar: { txt: 'Para preparar', tono: 'ne' },
}

const RESULTADO: Record<EstadoRenglon, { txt: string; tono: 'ok' | 'wa' | 'da' | 'ne' } | null> = {
  completa: { txt: 'Completa', tono: 'ok' },
  parcial: { txt: 'Parcial', tono: 'wa' },
  'no-estaba': { txt: 'No encontrada', tono: 'da' },
  rechazada: { txt: 'Rechazada', tono: 'da' },
  despues: { txt: 'Pendiente', tono: 'ne' },
  'sin-respuesta': null,
}

export function HistorialArmados({ linea, fotoDe }: { linea: LineaZ; fotoDe: (it: { sku?: string; name: string }) => string | null }) {
  const [armados, setArmados] = useState<Armado[] | null>(null)
  const [vivas, setVivas] = useState<Record<string, unknown> | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)
  const [abierto, setAbierto] = useState<string | null>(null)

  useEffect(() => {
    let vivo = true
    void (async () => {
      try {
        const [a, v] = await Promise.all([leerHistorial(linea), leerNoEncontrados(linea === 'bdi' ? 'bdi' : 'zattia', linea).catch(() => undefined)])
        if (vivo) {
          setArmados(a)
          setVivas(v)
          setError(null)
        }
      } catch (e) {
        if (vivo) setError((e as Error).message)
      }
    })()
    return () => {
      vivo = false
    }
  }, [linea])

  const repetidas = useMemo(() => masNoEncontradas(armados || [], 10, vivas), [armados, vivas])

  if (error) return <Notice tone="danger" icon="⚠">No se pudo cargar el historial: {error}</Notice>
  if (!armados) return <Esqueleto forma="tabla" filas={6} />
  if (!armados.length) return <EmptyState icon="📦" title="Todavía no hay preparaciones" hint="Cada preparación que se termina queda acá." dashed />

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: space[3] }}>
      {repetidas.length > 0 && (
        <section style={{ border: `1px solid ${color.dangerBorder}`, background: color.dangerBg, borderRadius: 12, padding: `${space[3]}px ${space[4]}px` }}>
          <b style={{ color: color.dangerInk, fontSize: font.md }}>Más veces no encontradas</b>
          <div style={{ fontSize: font.sm, color: color.ink2, marginBottom: space[2] }}>La preparación no las encontró en el depósito: administración revisa el stock.</div>
          {repetidas.map((r) => (
            <div key={r.vid} style={{ display: 'flex', gap: space[3], alignItems: 'center', padding: '6px 0', borderTop: `1px solid ${color.dangerBorder}` }}>
              <FotoProducto src={fotoDe(r)} nombre={r.name} size={32} />
              <span style={{ flex: 1, minWidth: 0 }}>
                <b>{r.name}</b> · {talle(r.size) || 'Única'} <span style={{ fontSize: font.xs, color: color.mut2 }}>{r.sku}</span>
              </span>
              <b style={{ color: r.veces > 1 ? color.dangerInk : color.ink2, whiteSpace: 'nowrap' }}>{r.veces === 1 ? '1 vez' : `${r.veces} veces`}</b>
              <span style={{ fontSize: font.sm, color: color.mut, whiteSpace: 'nowrap' }}>
                {r.unidades} {r.unidades === 1 ? 'producto' : 'productos'}
              </span>
            </div>
          ))}
        </section>
      )}

      <div>
        <b style={{ fontSize: font.md }}>Preparaciones</b> <span style={{ fontSize: font.sm, color: color.mut }}>· tocá una para ver qué se escaneó</span>
      </div>
      {armados.map((a) => {
        const r = resumenArmado(a.pedido, a.escaneos || {})
        const ne = noEncontradas(a)
        const e = ESTADO[a.estado]
        const ver = abierto === a.id
        const dev = vaAlDeposito(a.sentido)
        const mayorista = numeroMayorista(a.sentido)
        const numeros = a.transfer?.tandas?.map((t) => (t.erp ? `T-${t.erp}` : t.transfer_id)).filter(Boolean) ?? []
        const transf = numeros.length ? numeros.join(', ') : a.transfer?.erp ? `T-${a.transfer.erp}` : a.transfer?.transfer_id
        const pct = r.pedidas ? Math.round((r.escaneadas / r.pedidas) * 100) : 0
        return (
          <section key={a.id} style={{ background: color.surface, border: `1px solid ${color.line}`, borderRadius: 12, overflow: 'hidden' }}>
            <button
              type="button"
              onClick={() => setAbierto(ver ? null : a.id)}
              aria-expanded={ver}
              style={{ height: 'auto', width: '100%', border: 0, background: 'transparent', cursor: 'pointer', textAlign: 'left', padding: `${space[3]}px ${space[4]}px`, display: 'flex', gap: space[4], alignItems: 'center', flexWrap: 'wrap', color: color.ink }}
            >
              <span style={{ minWidth: 120 }}>
                <b>{fechaCorta(a.fecha)}</b>
                <span style={{ display: 'block', fontSize: font.sm, color: color.mut }}>
                  {hora(a.creado_en)} – {hora(a.cerrado_en)}
                </span>
              </span>
              <Pastilla tono={dev ? 'dev' : 'br'}>{mayorista != null ? `Mayorista ${codigoPedido(mayorista)}` : dev ? 'Devolución' : 'Reposición'}</Pastilla>
              <span style={{ minWidth: 120 }}>
                {a.persona || '—'}
                {a.cerrado_en && <span style={{ display: 'block', fontSize: font.sm, color: color.mut }}>{duracion(a.creado_en, a.cerrado_en)}</span>}
              </span>
              <span style={{ flex: '1 1 200px' }}>
                <span style={{ fontSize: font.sm }}>
                  <b>{r.escaneadas}</b> de {r.pedidas} escaneados
                  {ne > 0 && <span style={{ color: color.dangerInk, fontWeight: weight.semibold }}> · {ne} no encontradas</span>}
                </span>
                <span style={{ display: 'block', height: 5, borderRadius: 3, background: color.bg2, marginTop: 4, overflow: 'hidden' }}>
                  <span style={{ display: 'block', height: '100%', width: `${pct}%`, background: pct >= 100 ? color.success : pct > 0 ? 'var(--mo-warning-solid)' : color.line2 }} />
                </span>
              </span>
              {transf && <span style={{ fontSize: font.sm, color: color.mut }}>Transferencia {transf}</span>}
              <Pastilla tono={e.tono}>{e.txt}</Pastilla>
            </button>
            {ver && <Detalle a={a} fotoDe={fotoDe} />}
          </section>
        )
      })}
    </div>
  )
}

/** Qué pasó con cada producto: agrupado por producto, con su foto. */
function Detalle({ a, fotoDe }: { a: Armado; fotoDe: (it: { sku?: string; name: string }) => string | null }) {
  const productos: { pid: string; name: string; lineas: LineaPedido[] }[] = []
  for (const l of a.pedido) {
    const p = productos.find((x) => x.pid === l.pid)
    if (p) p.lineas.push(l)
    else productos.push({ pid: l.pid, name: l.name, lineas: [l] })
  }
  return (
    <div style={{ borderTop: `1px solid ${color.line}`, background: color.bg, padding: `${space[2]}px ${space[4]}px` }}>
      {productos.map((p) => (
        <div key={p.pid} style={{ display: 'flex', gap: space[3], alignItems: 'flex-start', padding: '6px 0', borderBottom: `1px solid ${color.bg2}` }}>
          <FotoProducto src={fotoDe({ sku: p.lineas[0].sku, name: p.name })} nombre={p.name} size={32} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <b style={{ fontSize: font.base }}>{p.name}</b>
            {p.lineas.map((l) => {
              const res = RESULTADO[estadoRenglon(a, l)]
              return (
                <div key={l.vid} style={{ display: 'flex', gap: space[2], alignItems: 'center', fontSize: font.sm, color: color.ink2, flexWrap: 'wrap' }}>
                  <span style={{ minWidth: 60 }}>{talle(l.size) || 'Única'}{l.exhib ? ` · Exhibición ${l.exhib.lugar}` : ''}</span>
                  <span style={{ color: color.mut2, minWidth: 120 }}>{l.sku || 'sin SKU'}</span>
                  <b>
                    {a.escaneos?.[l.vid] || 0}/{l.cant}
                  </b>
                  {res && <Pastilla tono={res.tono}>{res.txt}</Pastilla>}
                </div>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}
