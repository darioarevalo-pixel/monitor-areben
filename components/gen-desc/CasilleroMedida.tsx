'use client'

import { useState } from 'react'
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
  valor, puedeEstirar, onGuardar,
}: {
  valor: string
  puedeEstirar: boolean
  onGuardar: (v: string) => Promise<string | null>
}) {
  const esEstira = valor === ESTIRA
  // Nace con lo que está guardado. Si el guardado falla, el casillero vuelve solo a la verdad del
  // servidor porque el padre lo remonta con la `key`. Mismo criterio que `CampoAtributo`.
  const [texto, setTexto] = useState(esEstira ? '' : valor)
  const [guardando, setGuardando] = useState(false)

  const mandar = async (v: string) => {
    setGuardando(true)
    await onGuardar(v)
    setGuardando(false)
  }

  return (
    <span style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>
      <Input
        value={esEstira ? '' : texto}
        disabled={guardando || esEstira}
        inputMode="decimal"
        placeholder={esEstira ? 'estira' : 'cm'}
        style={{ width: 64, textAlign: 'center' }}
        onChange={(e) => setTexto(e.target.value)}
        onBlur={() => { if (texto.trim() !== valor) void mandar(texto.trim()) }}
      />
      {puedeEstirar && (
        <button
          type="button"
          title={esEstira ? 'Volver a medirla' : 'Esta medida estira: no se toma'}
          onClick={() => void mandar(esEstira ? '' : ESTIRA)}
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
    </span>
  )
}
