import { describe, expect, it } from 'vitest'
import { PRENDAS_STUNNED, TALLES_STUNNED, familiaStunned } from '@/lib/tn-medidas/stunned.core.js'
import { medidasDe } from '@/lib/tn-medidas/medidas'
import type { Familia } from '@/lib/tn-desc/atributos'

describe('medidas de Stunned', () => {
  it('cada prenda del Drop 3 tiene familia, y la tabla de la remera es la de la tienda', () => {
    for (const p of PRENDAS_STUNNED) expect(familiaStunned(p.nombre), p.nombre).not.toBeNull()
    expect(medidasDe(familiaStunned('REMERA RACING') as Familia, {}).map((m) => m.key)).toEqual(['ancho', 'largo', 'largoManga'])
    expect(medidasDe(familiaStunned('BUZO LION') as Familia, {}).map((m) => m.key)).toEqual(['ancho', 'largo', 'largoManga'])
  })
  it('la bermuda se mide como el pantalón (Bruno, 11-dic)', () => {
    expect(medidasDe(familiaStunned('BERMUDA NIGHT') as Familia, {}).map((m) => m.key)).toEqual(['contornoCintura', 'anchoPierna', 'largo'])
  })
  it('un nombre desconocido no inventa casilleros', () => {
    expect(familiaStunned('GORRA STND')).toBeNull()
  })
  it('sin ids repetidos y de S a XL', () => {
    expect(new Set(PRENDAS_STUNNED.map((p) => p.id)).size).toBe(PRENDAS_STUNNED.length)
    expect(TALLES_STUNNED).toEqual(['S', 'M', 'L', 'XL'])
  })
})
