import { describe, expect, it } from 'vitest'
import { TOPE_RENGLONES_VER, solicitudParaVer, solicitudesPara } from '@/lib/mcp/ver-fotos.core.js'

type Doc = Record<string, unknown>
const AHORA = Date.parse('2026-12-30T20:00:00-03:00')
const item = (vid: string, mas: Doc = {}) => ({ vid, pid: vid, sid: '1', nombre: `BLUSA ${vid}`, variante: 'BLANCO', sku: `K-${vid}`, qty: 1, origen: 'local', precio: 9999, ...mas })
const lado = (items: Record<string, number>, numero = 9) => ({ local: { cerrada: true, por: 'camila', ts: 1, salidas: [{ tanda: 1, items, docs: [{ linea: 'zattia', numero, ref: 'x' }] }] } })
const cerrada = (id: string, ts: string, mas: Doc = {}): Doc => ({
  id, fecha: '2026-12-28', creado: 1, creadoPor: 'Dario', descripcion: `Sesión ${id}`, estado: 'cerrada', items: [item('a', { qty: 2 })], lados: lado({ a: 2 }), verif: { a: 2 },
  devuelto: { a: 2 }, destinos: { a: ['deposito', 'local'] }, recibio: { por: 'Lorena Reyes', ts: Date.parse(ts) }, ventas: { local: { id: 1, total: 5000 } }, cambios: [{ detalle: 'secreto' }], ...mas,
})
const ver = (l: Doc[], p: Doc = {}) => solicitudesPara(l, { ahora: AHORA, ...p }) as any // eslint-disable-line @typescript-eslint/no-explicit-any

describe('ver las solicitudes de Sesión de fotos', () => {
  it('qué volvió, a dónde entró, quién la cerró y cuándo; sin plata ni historial', () => {
    const v = solicitudParaVer(cerrada('1', '2026-12-30T15:46:22-03:00'))
    expect(v).toEqual({
      solicitud: '1', motivo: 'Sesión 1', fecha: '2026-12-28', estado: 'Cerrada', pedida_por: 'Dario', cerrada_por: 'Lorena Reyes', cerrada_el: '2026-12-30 15:46', salidas: ['S-9'],
      unidades: { pedidas: 2, salieron: 2, volvieron: 2, entraron_a: { Depósito: 1, Local: 1 }, falta_que_vuelvan: 0 },
      productos: [{ producto: 'BLUSA a', color_talle: 'BLANCO', sku: 'K-a', cantidad: 2, salio: 2, volvio: 2, entro_a: { Depósito: 1, Local: 1 } }],
    })
  })
  it('🔑 «las que cerré hoy» va por día argentino, y avisa de las viejas sin fecha', () => {
    const l = [cerrada('tarde', '2026-12-30T23:30:00-03:00'), cerrada('ayer', '2026-12-29T23:30:00-03:00'), cerrada('vieja', '', { recibio: undefined })]
    const r = ver(l, { cerrada_desde: 'hoy' })
    expect(r.solicitudes.map((s: Doc) => s.solicitud)).toEqual(['tarde'])
    expect(r).toMatchObject({ hoy: '2026-12-30', total_solicitudes: 1, total_unidades_que_volvieron: 2 })
    expect(r.sin_fecha_de_cierre).toMatch(/^1 cerradas/)
    expect(ver(l, { cerrada_hasta: '2026-12-29' }).solicitudes.map((s: Doc) => s.solicitud)).toEqual(['ayer'])
  })
  it('por estado y por producto; lo que falta y lo no encontrado', () => {
    const l = [
      { id: 'p', estado: 'pendiente', items: [item('b')] },
      { id: 'q', estado: 'preparada', items: [item('c', { qty: 3, nombre: 'VESTIDO DAPHNE' })], lados: lado({ c: 2 }), verif: { c: 2 }, noEncontrado: { c: 1 }, devuelto: { c: 1 } },
    ]
    expect(ver(l, { estado: 'pendiente' }).solicitudes.map((s: Doc) => s.solicitud)).toEqual(['p'])
    const [q] = ver(l, { buscar: 'daphne vestido' }).solicitudes
    expect(q.estado).toBe('Preparada')
    // Sin destino anotado, entró a donde salió.
    expect(q.productos[0]).toMatchObject({ salio: 2, volvio: 1, entro_a: { Local: 1 }, falta_que_vuelva: 1, no_encontrado: 1 })
    expect(q).not.toHaveProperty('cerrada_por')
  })
  it('por páginas está todo, una sola vez, y una solicitud no se parte', () => {
    const l = [120, 120, TOPE_RENGLONES_VER + 50, 10].map((n, k) => cerrada(String(k), '2026-12-30T10:00:00-03:00', { items: Array.from({ length: n }, (_, i) => item(`${k}-${i}`)) }))
    const p = [1, 2, 3, 4, 5].map((pagina) => ver(l, { pagina }))
    expect(p.map((x) => [x.solicitudes.map((s: Doc) => s.solicitud), x.quedaron_afuera])).toEqual([[['0'], 3], [['1'], 2], [['2'], 1], [['3'], 0], [[], 0]])
  })
  it('lo que no se entiende, se dice', () => {
    for (const p of [{ estado: 'otra' }, { cerrada_desde: '30/12' }, { cerrada_desde: '2026-02-31' }, { cerrada_desde: '2026-12-30', cerrada_hasta: '2026-12-29' }, { estado: 'pendiente', cerrada_desde: 'hoy' }]) expect(ver([], p).error).toBeTruthy()
  })
})
