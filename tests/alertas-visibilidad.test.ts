import { describe, expect, it } from 'vitest'
import { idsAMirar, leerMotivos, planDeVisibilidad } from '../lib/alertas/visibilidad.core.js'
import { armarMailAlertas } from '../lib/alertas/mail.core.js'

/** La pasada de visibilidad en modo aviso (Bruno 29-dic): Zattia primero, ⛔ escribe nada. */
const a = (tnId: string, tipo = 'oculto-con-stock', extra: Record<string, unknown> = {}) => ({ tipo, linea: 'zattia', store: 'zattia', estado: 'abierta', titulo: `P${tnId}`, datos: { tnId, stock: 3 }, historial: [], ...extra })
const alertas = [
  a('1'), a('2'), a('3'), a('4'), a('5'),
  a('6', 'publicado-sin-stock', { estado: 'reabierta' }),
  a('7', 'oculto-con-stock', { estado: 'sin_aviso' }),
  a('8', 'oculto-con-stock', { linea: 'stunned' }),
  a('9', 'publicado-sin-stock', { estado: 'resuelta' }),
]
const motivos = { '1': null, '2': 'sin-foto', '3': 'foto-interna', '4': 'foto-sin-leer' }
const ids = (xs: { id: string }[]) => xs.map((x) => x.id)

describe('planDeVisibilidad', () => {
  it('mira sólo lo vivo de esa tienda', () => {
    expect(idsAMirar(alertas, 'zattia')).toEqual(['1', '2', '3', '4', '5'])
  })

  it('reparte, y lo que ⛔ contestó va a sin revisar', () => {
    const p = planDeVisibilidad({ alertas, tienda: 'zattia', leida: true, motivos })
    expect([ids(p.mostrar), ids(p.ocultar), ids(p.esperanFoto), ids(p.sinRevisar)]).toEqual([['1'], ['6'], ['2', '3'], ['4', '5']])
  })

  it('🔴 si las fotos ⛔ contestan, ⛔ propone mostrar ninguno', () => {
    const p = planDeVisibilidad({ alertas, tienda: 'zattia', leida: true, motivos: null })
    expect(p.mostrar).toEqual([])
    expect(p.sinRevisar).toHaveLength(5)
  })

  it('tienda sin leer: ⛔ propone nada', () => {
    const p = planDeVisibilidad({ alertas, tienda: 'zattia', leida: false, motivos })
    expect([...p.mostrar, ...p.ocultar, ...p.esperanFoto, ...p.sinRevisar]).toEqual([])
  })
})

describe('leerMotivos', () => {
  it('parte en tandas de 100 y sólo lee', async () => {
    const pedidos: string[] = []
    const pedir = async (url: string, init: RequestInit) => {
      expect(init.method).toBeUndefined()
      pedidos.push(url)
      const xs = new URL(url).searchParams.get('fotos_publicar')!.split(',')
      return { ok: true, status: 200, json: async () => ({ ok: true, motivos: Object.fromEntries(xs.map((x) => [x, null])) }) }
    }
    const r = await leerMotivos(Array.from({ length: 150 }, (_, i) => String(i + 1)), 'zattia', pedir)
    expect(pedidos).toHaveLength(2)
    expect(Object.keys(r)).toHaveLength(150)
    expect(await leerMotivos([], 'zattia', pedir)).toEqual({})
    expect(pedidos).toHaveLength(2)
  })

  it('una respuesta mala lanza', async () => {
    await expect(leerMotivos(['1'], 'zattia', async () => ({ ok: false, status: 502, json: async () => ({ error: 'x' }) }))).rejects.toThrow('fotos (zattia): x')
  })
})

describe('el bloque en el mail', () => {
  it('dice que es prueba y lista cada grupo, en texto y en html', () => {
    const m = armarMailAlertas({ alertas, ahora: '2026-12-29T19:00:00.000Z', visibilidad: [planDeVisibilidad({ alertas, tienda: 'zattia', leida: true, motivos })] })
    expect(m.texto).toContain('VISIBILIDAD · ZATTIA (PRUEBA: NO SE TOCÓ NADA)')
    for (const t of [m.texto, m.html]) {
      expect(t).toContain('Se mostrarían (1)')
      expect(t).toContain('Se ocultarían, sin stock (1)')
      expect(t).toContain('P3 · 3 u · Tiene la foto de Ingresos')
      expect(t).toContain('No se pudo revisar la foto (2)')
    }
  })

  it('sin planes el mail queda como antes', () => {
    expect(armarMailAlertas({ alertas, ahora: '2026-12-29T19:00:00.000Z' }).texto).not.toContain('VISIBILIDAD')
  })
})
