import { describe, it, expect } from 'vitest'
import { DIAS, preparacionVencida } from '@/lib/parte/preparacion.core.js'
import { DIAS_AVISO } from '@/lib/reposicion/enPreparacion'

describe('parte: productos en preparación (6-dic-2026)', () => {
  it('avisa desde los 3 días, lo más viejo primero', () => {
    const r = preparacionVencida({ a: { desde: '2026-12-06', nombre: 'HOY' }, b: { desde: '2026-12-03', nombre: 'TRES' }, c: { desde: '2026-12-01' } }, '2026-12-06')
    expect(r.map((i) => [i.titulo, i.dias])).toEqual([['Producto c — sin «Listo para local»', 5], ['TRES — sin «Listo para local»', 3]])
  })
  it('sin lista, nada', () => {
    expect(preparacionVencida(undefined, '2026-12-06')).toEqual([])
  })
  it('el mismo número que la pantalla', () => {
    expect(DIAS).toBe(DIAS_AVISO)
  })
})
