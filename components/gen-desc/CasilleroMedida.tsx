'use client'

import { useEffect, useRef, useState } from 'react'
import { Input } from '@/components/ui'
import { ESTIRA } from '@/lib/tn-medidas/medidas'

/**
 * Un casillero de medida: un número, o el botón de «estira».
 *
 * ⚠️ El botón sólo aparece donde la medida puede estirar. En el largo ⛔ no existe, y ésa es la
 * regla de Bruno hecha imposible de romper en vez de escrita en un cartel: «si elastiza mucho no se
 * mide la medida que elastiza, pero se mide el largo».
 */
export function CasilleroMedida({
  valor, puedeEstirar, onGuardar, autoGuardar = false,
}: {
  valor: string
  puedeEstirar: boolean
  onGuardar: (v: string) => Promise<string | null>
  /**
   * 🆕 Guarda solo, a los 0,7 s de dejar de tipear (Bruno, 11-dic-2026, Stunned: «¿puede ser
   * guardado automático apenas cargan algo?»). En este modo el casillero ⛔ se deshabilita al
   * guardar —cortaría el tipeo— y el padre ⛔ lo remonta con el valor en la `key` —perdería el foco—:
   * el estado del guardado se muestra al lado (✓ o !).
   */
  autoGuardar?: boolean
}) {
  const esEstira = valor === ESTIRA
  // Nace con lo que está guardado. Si el guardado falla, el casillero vuelve solo a la verdad del
  // servidor porque el padre lo remonta con la `key`. Mismo criterio que `CampoAtributo`.
  const [texto, setTexto] = useState(esEstira ? '' : valor)
  const [guardando, setGuardando] = useState(false)

  const guardado = useRef(esEstira ? '' : valor)
  const [marca, setMarca] = useState<'ok' | 'error' | null>(null)

  const mandar = async (v: string) => {
    setGuardando(true)
    const err = await onGuardar(v)
    setGuardando(false)
    if (!err) guardado.current = v === ESTIRA ? '' : v
    if (autoGuardar) setMarca(err ? 'error' : 'ok')
  }

  useEffect(() => {
    if (!autoGuardar || esEstira) return
    const v = texto.trim()
    if (v === guardado.current) return
    const t = setTimeout(() => void mandar(v), 700)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [texto, autoGuardar, esEstira])

  return (
    <span style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>
      <Input
        value={esEstira ? '' : texto}
        disabled={(guardando && !autoGuardar) || esEstira}
        inputMode="decimal"
        placeholder={esEstira ? 'estira' : 'cm'}
        style={{ width: 64, textAlign: 'center' }}
        onChange={(e) => { setTexto(e.target.value); setMarca(null) }}
        onBlur={() => { if (texto.trim() !== (autoGuardar ? guardado.current : valor)) void mandar(texto.trim()) }}
      />
      {puedeEstirar && (
        <button
          type="button"
          title={esEstira ? 'Volver a medirla' : 'Esta medida estira: no se toma'}
          onClick={() => { setTexto(''); void mandar(esEstira ? '' : ESTIRA) }}
          disabled={guardando}
          style={{
            border: '1px solid ' + (esEstira ? '#222' : '#ddd'),
            background: esEstira ? '#222' : 'none',
            color: esEstira ? '#fff' : '#666',
            borderRadius: 4, fontSize: 11, padding: '2px 5px', cursor: 'pointer', lineHeight: 1.4,
          }}
        >
          estira
        </button>
      )}
      {autoGuardar && (
        <span style={{ width: 12, fontSize: 12, color: marca === 'error' ? '#c0392b' : '#2e7d32' }} title={marca === 'error' ? 'No se guardó' : marca === 'ok' ? 'Guardado' : ''}>
          {guardando ? '…' : marca === 'ok' ? '✓' : marca === 'error' ? '!' : ''}
        </span>
      )}
    </span>
  )
}
