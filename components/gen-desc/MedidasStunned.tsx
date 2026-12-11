'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Badge, Button, Card, Notice, useToast } from '@/components/ui'
import { apiFetch } from '@/lib/api-fetch'
import { medidasDe, type Medida, type Medidas } from '@/lib/tn-medidas/medidas'
import { PRENDAS_STUNNED, TALLES_STUNNED, familiaStunned } from '@/lib/tn-medidas/stunned.core.js'
import type { Familia } from '@/lib/tn-desc/atributos'
import { CasilleroMedida } from './CasilleroMedida'

const COLA = '/api/datos?recurso=tn-desc'
const AUDIT = 'https://bdi-catalogo.vercel.app/api/tiendanube-audit'

/**
 * 🆕 **Las medidas de Stunned, en orden de importancia** (Bruno, 11-dic-2026).
 *
 * El equipo mide las prendas del Drop 3 en la sesión de fotos y las carga acá, de arriba hacia
 * abajo: **el orden de la lista es la prioridad** (`PRENDAS_STUNNED`). Cada número se guarda al
 * salir del casillero, en `tn_medidas` con `store='stunned'` (base de Zattia).
 *
 * ⛔ **Esta pantalla no escribe en la tienda.** Lo cargado se sube a la tienda de Stunned por
 * tandas, aparte; por eso el servidor sólo le acepta `op: 'medida'` a Stunned.
 */
export function MedidasStunned() {
  const toast = useToast()
  const [medidas, setMedidas] = useState<Record<string, Medidas>>({})
  const [fotos, setFotos] = useState<Record<string, string>>({})
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const leer = useCallback(async () => {
    setCargando(true)
    try {
      const r = await apiFetch(`${COLA}&store=stunned`)
      const d = await r.json()
      if (!d?.ok) setError(d?.error || 'No se pudieron leer las medidas.')
      else {
        setError(null)
        setMedidas((d.medidas || {}) as Record<string, Medidas>)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudieron leer las medidas.')
    }
    setCargando(false)
  }, [])

  // Las fotos son adorno para reconocer la prenda: si la tienda no contesta, la lista abre igual.
  const leerFotos = useCallback(async () => {
    try {
      // 🔴 Las fotos sólo vienen con `variantes=1` (bdi-catalogo arma `imagenes` en ese modo).
      // `refresh=1`: el Drop 3 suma fotos reales en la sesión, y la copia guardada traería las viejas.
      const r = await apiFetch(`${AUDIT}?store=stunned&variantes=1&refresh=1&nc=${Date.now()}`)
      const d = await r.json()
      const out: Record<string, string> = {}
      /* eslint-disable-next-line @typescript-eslint/no-explicit-any */
      for (const p of (d?.products || []) as any[]) {
        const src = p?.imagenes?.[0]?.src
        if (p?.id != null && src) out[String(p.id)] = String(src)
      }
      setFotos(out)
    } catch { /* sin fotos */ }
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void leer()
    void leerFotos()
  }, [leer, leerFotos])

  const guardar = async (id: string, nombre: string, familia: Familia, talle: string, medida: Medida, valor: string): Promise<string | null> => {
    try {
      const r = await apiFetch(COLA, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ recurso: 'tn-desc', store: 'stunned', tn_id: id, op: 'medida', familia, ficha: {}, talle, medida, valor, nombre }),
      })
      const d = await r.json()
      if (!r.ok || !d?.ok) {
        const err = d?.error || `Error ${r.status}`
        toast.error(err)
        return err
      }
      setMedidas((m) => {
        const delProducto: Medidas = { ...(m[id] || {}) }
        const delTalle = { ...(delProducto[talle] || {}) }
        if (d.valor) delTalle[medida] = d.valor as string
        else delete delTalle[medida]
        delProducto[talle] = delTalle
        return { ...m, [id]: delProducto }
      })
      return null
    } catch (e) {
      const err = e instanceof Error ? e.message : 'No se pudo guardar.'
      toast.error(err)
      return err
    }
  }

  const filas = useMemo(
    () =>
      PRENDAS_STUNNED.map((p) => {
        const familia = familiaStunned(p.nombre) as Familia | null
        const campos = familia ? medidasDe(familia, {}) : []
        const total = campos.length * TALLES_STUNNED.length
        let con = 0
        for (const t of TALLES_STUNNED) for (const m of campos) if (medidas[p.id]?.[t]?.[m.key]) con++
        return { ...p, familia, campos, total, con }
      }),
    [medidas],
  )
  const completas = filas.filter((f) => f.total && f.con === f.total).length

  if (error) return <Notice tone="danger">{error}</Notice>

  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <Notice tone="neutral">
        Las prendas del <b>Drop 3</b> en orden de importancia: se miden <b>de arriba hacia abajo</b>.
        Cada número se guarda solo apenas lo escriben (✓ al lado). En cm, con la prenda apoyada y plana.
      </Notice>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <Badge tone={completas === filas.length ? 'success' : 'neutral'}>{completas} de {filas.length} completas</Badge>
        <Button variant="outline" onClick={() => void leer()} disabled={cargando}>
          {cargando ? 'Cargando…' : 'Actualizar'}
        </Button>
      </div>

      {filas.map((f, i) => (
        <Card key={f.id}>
          <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start', flexWrap: 'wrap' }}>
            <div style={{ fontSize: 18, fontWeight: 700, minWidth: 28, color: '#666' }}>{i + 1}</div>
            {fotos[f.id] ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={fotos[f.id]} alt="" style={{ width: 64, height: 64, objectFit: 'cover', borderRadius: 4 }} />
            ) : (
              <div style={{ width: 64, height: 64, background: '#f2f2f2', borderRadius: 4 }} />
            )}
            <div style={{ flex: 1, minWidth: 260 }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', marginBottom: 6 }}>
                <b>{f.nombre}</b>
                <Badge tone={f.con === f.total ? 'success' : f.con ? 'warning' : 'neutral'}>
                  {f.con === f.total ? 'Completa' : `${f.con} de ${f.total}`}
                </Badge>
              </div>
              {f.familia && (
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ borderCollapse: 'collapse', fontSize: 13 }}>
                    <thead>
                      <tr>
                        <th style={{ textAlign: 'left', padding: '4px 8px', fontWeight: 600 }}>Medida</th>
                        {TALLES_STUNNED.map((t) => (
                          <th key={t} style={{ padding: '4px 8px', fontWeight: 600, minWidth: 78 }}>{t}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {f.campos.map((m) => (
                        <tr key={m.key}>
                          <td style={{ padding: '4px 8px', whiteSpace: 'nowrap' }} title={m.comoMedir}>
                            {m.label}
                            {m.duplicar && <span style={{ color: '#666' }}> (la mitad)</span>}
                          </td>
                          {TALLES_STUNNED.map((t) => (
                            <td key={t} style={{ padding: '2px 4px' }}>
                              <CasilleroMedida
                                key={t + '|' + m.key}
                                autoGuardar
                                puedeEstirar={m.estira}
                                valor={medidas[f.id]?.[t]?.[m.key] || ''}
                                onGuardar={(v) => guardar(f.id, f.nombre, f.familia as Familia, t, m.key, v)}
                              />
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {f.campos.some((m) => m.duplicar) && (
                    <div style={{ fontSize: 12, color: '#666', marginTop: 6 }}>
                      La cintura se mide por la mitad — se publica multiplicada por 2.
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </Card>
      ))}
    </div>
  )
}
