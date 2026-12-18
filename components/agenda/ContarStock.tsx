'use client'

/**
 * «Verificar stock» se cierra CONTANDO, ⛔ tildando (Bruno 17-dic-2026, Tablero 1134): el 17-dic había siete tildadas en tres
 * segundos y los siete productos seguían como «No encontrado». Se pone cuántos hay:
 *   · coincide con el sistema ⇒ se cierra el «No encontrado»;
 *   · no coincide ⇒ se confirma la diferencia y el ajuste de stock se hace acá mismo.
 *
 * 🔑 El número del sistema ⛔ se muestra ANTES de contar: el que lo ve lo copia. Lo dice el servidor después, en la confirmación.
 */

import { useState } from 'react'
import { Button, Input, Modal, Notice, color, font, space, weight } from '@/components/ui'
import { useToast } from '@/components/ui/Toast'
import { contarStock, type DiferenciaDeConteo } from '@/lib/agenda/cliente'
import type { ItemAgenda } from '@/lib/agenda/tipos'
import { useAgenda } from '@/store/useAgenda'

/** Lo que se escribe ⇒ el número, o `null` si todavía no es un conteo (vacío, negativo, con coma). */
export const leerContado = (t: string | undefined): number | null => (/^\d{1,4}$/.test((t ?? '').trim()) ? Number(t) : null)

const firmado = (n: number) => (n > 0 ? `+${n}` : `−${Math.abs(n)}`)

export function ContarStock({ item }: { item: ItemAgenda }) {
  const recargar = useAgenda((s) => s.cargar)
  const toast = useToast()
  const lugares = item.verificarStock?.lugares ?? []
  const [texto, setTexto] = useState<Record<string, string>>({})
  const [diferencias, setDiferencias] = useState<DiferenciaDeConteo[] | null>(null)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const listo = lugares.length > 0 && lugares.every((l) => leerContado(texto[l.deposito]) !== null)

  const guardar = async (confirmadas?: DiferenciaDeConteo[]) => {
    if (!listo || guardando) return
    setGuardando(true)
    setError(null)
    try {
      const contado = Object.fromEntries(lugares.map((l) => [l.deposito, leerContado(texto[l.deposito]) as number]))
      const r = await contarStock(item.id, contado, confirmadas)
      if (r.diferencias) { setDiferencias(r.diferencias); return }
      setDiferencias(null)
      toast.ok(r.mensaje)
      await recargar()
    } catch (e) {
      setDiferencias(null)
      setError(e instanceof Error ? e.message : 'No se pudo guardar el conteo.')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <form onSubmit={(e) => { e.preventDefault(); void guardar() }} style={{ marginTop: space[2], display: 'flex', gap: space[2], alignItems: 'center', flexWrap: 'wrap' }}>
      {lugares.map((l) => (
        <label key={l.deposito} style={{ display: 'inline-flex', gap: space[2], alignItems: 'center', fontSize: font.base, color: color.ink }}>
          Contado en {l.nombre}
          <Input
            value={texto[l.deposito] ?? ''}
            onChange={(e) => setTexto({ ...texto, [l.deposito]: e.target.value })}
            inputMode="numeric"
            maxLength={4}
            aria-label={`Contado en ${l.nombre} de ${item.verificarStock?.producto}`}
            style={{ width: 72, textAlign: 'center' }}
          />
        </label>
      ))}
      <Button type="submit" size="sm" tone="brand" variant="solid" disabled={!listo || guardando}>{guardando && !diferencias ? 'Guardando…' : 'Guardar conteo'}</Button>
      {error && <Notice tone="danger" style={{ flexBasis: '100%' }}>{error}</Notice>}
      {diferencias && (
        <Modal
          abierto
          onCerrar={() => setDiferencias(null)}
          titulo="¿Ajustar el stock?"
          pie={(
            <div style={{ display: 'flex', gap: space[2], justifyContent: 'flex-end' }}>
              <Button type="button" variant="outline" disabled={guardando} onClick={() => setDiferencias(null)}>Volver a contar</Button>
              <Button type="button" tone="brand" variant="solid" disabled={guardando} onClick={() => void guardar(diferencias)}>{guardando ? 'Ajustando…' : 'Ajustar stock'}</Button>
            </div>
          )}
        >
          <div style={{ fontWeight: weight.semibold, marginBottom: space[2] }}>{item.verificarStock?.producto}</div>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: font.base, fontVariantNumeric: 'tabular-nums' }}>
            <thead>
              <tr style={{ color: color.mut, fontSize: font.sm, textAlign: 'right' }}>
                <th style={{ textAlign: 'left', fontWeight: weight.medium }}>Ubicación</th>
                <th style={{ fontWeight: weight.medium }}>Stock</th>
                <th style={{ fontWeight: weight.medium }}>Contado</th>
                <th style={{ fontWeight: weight.medium }}>Diferencia</th>
              </tr>
            </thead>
            <tbody>
              {diferencias.map((d) => (
                <tr key={d.deposito} style={{ textAlign: 'right', borderTop: `1px solid ${color.line}` }}>
                  <td style={{ textAlign: 'left', padding: `${space[2]}px 0` }}>{lugares.find((l) => l.deposito === d.deposito)?.nombre ?? d.deposito}</td>
                  <td>{d.sistema}</td>
                  <td>{d.contado}</td>
                  <td style={{ fontWeight: weight.semibold, color: color.dangerInk }}>{firmado(d.contado - d.sistema)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Modal>
      )}
    </form>
  )
}
