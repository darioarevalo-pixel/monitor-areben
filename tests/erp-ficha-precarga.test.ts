import { describe, expect, it, vi } from 'vitest'

/**
 * Posventa › el panel precarga las dos lecturas de la ficha al abrir el detalle (Bruno 21-dic: la ficha tardaba). Lo que se fija:
 * la ficha las TOMA una sola vez —al releer, porque algo se guardó, pide de nuevo—, y lo de hace más de 60 s ⛔ se usa.
 */
const pedidas: string[] = []
vi.mock('@/lib/api-fetch', async (orig) => ({
  ...(await orig<object>()),
  apiFetch: vi.fn(async (url: string) => { pedidas.push(new URL(url, 'http://x').searchParams.get('vista') ?? ''); return new Response(JSON.stringify({ ok: true }), { status: 200 }) }),
}))
const { precargarFichaDeVenta, tomarPrecargaFicha } = await import('@/lib/erp/ficha-precarga')

describe('la precarga de la ficha', () => {
  it('se pide una vez, se toma una vez', async () => {
    pedidas.length = 0
    precargarFichaDeVenta('bdi', 'v1'); precargarFichaDeVenta('bdi', 'v1')
    expect(pedidas.sort()).toEqual(['venta', 'venta-extra'])
    const t = tomarPrecargaFicha('bdi', 'v1')
    expect(t).not.toBeNull(); await t!.venta; await t!.extra
    expect(tomarPrecargaFicha('bdi', 'v1')).toBeNull() // al releer, se lee de nuevo
    expect(tomarPrecargaFicha('zattia', 'v1')).toBeNull() // ⛔ la de otra marca
  })
  it('⛔ usa una de hace más de 60 s', () => {
    vi.useFakeTimers()
    precargarFichaDeVenta('bdi', 'v2')
    vi.advanceTimersByTime(61_000)
    expect(tomarPrecargaFicha('bdi', 'v2')).toBeNull()
    vi.useRealTimers()
  })
})
