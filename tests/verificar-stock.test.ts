// «Verificar stock» se cierra contando (Bruno 17-dic-2026, Tablero 2271 › CODIGO 1134).
import { describe, expect, it } from 'vitest'
import { contarStock } from '@/api/_verificar-stock.js'
import { diferenciasDe, estaConfirmada, leerConteo, lugaresDe, paraContar, tildesQueValen } from '@/lib/alertas/verificar-stock.core.js'

const DESDE = '2026-12-10T15:00:00Z'
const alerta = (c: Record<string, unknown> = {}) => ({
  id: 'al1', clave: 'no-encontrado:zattia:1_2', tipo: 'no-encontrado', store: 'zattia', linea: 'stunned', titulo: 'VESTIDO BRONX · Rojo',
  estado: 'abierta', abierta_en: DESDE, historial: [{ cuando: DESDE, que: 'abierta' }], datos: { pid: '1', sid: '2', sku: 'EJ-1' }, ...c,
})
const item = (c: Record<string, unknown> = {}) => ({ id: 'it1', activo: true, regla: { tipo: 'unica', fecha: '2026-12-12' }, datos: { arrastra: true, noEncontrado: { clave: 'no-encontrado:zattia:1_2', desde: DESDE } }, ...c })
const lorena = { name: 'Lorena Reyes', funcion: ['administracion'] }

/** Supabase y motor de mentira: anotan lo que se ESCRIBE. */
function armar({ al = alerta() as unknown, stock = { deposito: 2 } as Record<string, number>, conteo = false, falla = false } = {}) {
  const escrito: { tabla: string; verbo: string; v: Record<string, unknown> }[] = []
  const ajustes: Record<string, unknown>[] = []
  const aprobados: unknown[] = []
  const sb = { from: (tabla: string) => {
    const q: Record<string, unknown> = { error: null }
    q.select = () => q; q.eq = () => q; q.maybeSingle = async () => ({ data: al, error: null })
    q.update = (v: Record<string, unknown>) => { escrito.push({ tabla, verbo: 'update', v }); return q }
    q.upsert = (v: Record<string, unknown>[]) => { escrito.push({ tabla, verbo: 'upsert', v: v[0] }); return q }
    return q
  } }
  const deps = {
    conMotor: async (_m: string, _q: string, fn: (pg: unknown) => unknown) => fn({ query: async () => ({ rows: [{ n: 0 }] }) }),
    interruptores: async () => ({ zattia: { anular: false, precio: false, conteo } }),
    motor: async () => ({
      nivelesDe: async (_pg: unknown, d: string) => new Map(d in stock ? [['1|2', stock[d]]] : []),
      crearAjuste: async (_pg: unknown, e: Record<string, unknown>) => { ajustes.push(e); return falla ? { ok: false, error: { codigo: 'X' } } : { ok: true, ajuste: { id: 'aj1', numero: 77, estado: 'para_aprobar' } } },
      aprobarAjuste: async (_pg: unknown, e: unknown) => { aprobados.push(e); return { ok: true } },
    }),
  }
  const contar = (body: Record<string, unknown>, it = item(), perfil: unknown = lorena) => contarStock({ sb, item: it, perfil, body }, deps)
  return { contar, escrito, ajustes, aprobados }
}

describe('contar en la tarea', () => {
  it('coincide: cierra la alerta con quién contó y cuánto, apaga la tarea y ⛔ ajusta', async () => {
    const t = armar()
    expect(await t.contar({ contado: { deposito: 2 } })).toEqual({ ok: true, mensaje: 'Coincide con el stock.' })
    expect(t.ajustes).toEqual([])
    expect(t.escrito[0]).toMatchObject({ tabla: 'alertas', v: { estado: 'resuelta', como: 'a_mano', resuelta_por: 'Lorena Reyes', nota: 'Contado: Depósito 2 · Coincide' } })
    expect(t.escrito[1]).toMatchObject({ tabla: 'agenda_hechos', v: { item_id: 'it1', fecha: '2026-12-12', usuario: 'Lorena Reyes' } })
    expect(t.escrito[2]).toMatchObject({ tabla: 'agenda_items', v: { activo: false } })
  })

  it('🔴 no coincide y ⛔ está confirmado: devuelve la diferencia y ⛔ escribe NADA', async () => {
    const t = armar()
    expect(await t.contar({ contado: { deposito: 0 } })).toMatchObject({ diferencias: [{ deposito: 'deposito', sistema: 2, contado: 0 }] })
    expect([t.ajustes, t.escrito]).toEqual([[], []])
  })

  it('confirmado: ajusta ESE producto en ESA ubicación y su línea, lo aprueba y cierra', async () => {
    const t = armar()
    const r = await t.contar({ contado: { deposito: 0 }, confirmadas: [{ deposito: 'deposito', sistema: 2, contado: 0 }] })
    expect(r.mensaje).toBe('Stock ajustado: 2 → 0')
    expect(t.ajustes).toHaveLength(1)
    expect(t.ajustes[0]).toMatchObject({ linea: 'stunned', deposito: 'deposito', motivo: 'conteo', usuario: 'Lorena Reyes', ref: `conteo:verificar:al1:${DESDE}:deposito#1`, renglones: [{ product_id: 1, size_id: 2, contado: 0 }] })
    expect(t.aprobados).toHaveLength(1)
    expect(t.escrito[0].v).toMatchObject({ estado: 'resuelta', como: 'se_corrigio', nota: 'Ajuste de stock N° 77 · Contado: Depósito 0' })
  })

  it('🔴 el stock cambió entre que se mostró y se confirmó: vuelve a mostrar, ⛔ ajusta', async () => {
    const t = armar({ stock: { deposito: 1 } })
    const r = await t.contar({ contado: { deposito: 0 }, confirmadas: [{ deposito: 'deposito', sistema: 2, contado: 0 }] })
    expect(r.diferencias).toEqual([{ deposito: 'deposito', sistema: 1, contado: 0 }])
    expect(t.ajustes).toEqual([])
  })

  it('con la aprobación de conteos prendida queda pendiente y la alerta sigue abierta; un admin lo aplica', async () => {
    const body = { contado: { deposito: 0 }, confirmadas: [{ deposito: 'deposito', sistema: 2, contado: 0 }] }
    const t = armar({ conteo: true })
    expect((await t.contar(body)).mensaje).toBe('Ajuste N° 77 pendiente de aprobación.')
    expect([t.aprobados, t.escrito]).toEqual([[], []])
    const a = armar({ conteo: true })
    expect((await a.contar(body, item(), { name: 'Bruno', admin: true })).mensaje).toBe('Stock ajustado: 2 → 0')
  })

  it('si el ajuste falla, ⛔ cierra la alerta', async () => {
    const t = armar({ falla: true })
    expect(await t.contar({ contado: { deposito: 0 }, confirmadas: [{ deposito: 'deposito', sistema: 2, contado: 0 }] })).toMatchObject({ status: 409 })
    expect(t.escrito).toEqual([])
  })

  it('la alerta ya cerrada, reabierta después o la tarea apagada: 409', async () => {
    for (const t of [armar({ al: alerta({ estado: 'resuelta' }) }), armar({ al: null }), armar({ al: alerta({ estado: 'reabierta', historial: [{ cuando: '2026-12-15T00:00:00Z', que: 'reabierta' }] }) })]) {
      expect(await t.contar({ contado: { deposito: 2 } })).toMatchObject({ status: 409 })
      expect(t.escrito).toEqual([])
    }
    expect(await armar().contar({ contado: { deposito: 2 } }, item({ activo: false }))).toMatchObject({ status: 409 })
  })
})

describe('las reglas', () => {
  it('dónde se cuenta: Depósito, el Local de la sesión de fotos, el Depósito minorista de BDI, y todas en la Alerta de stock', () => {
    expect(lugaresDe(alerta())).toEqual([{ deposito: 'deposito', nombre: 'Depósito' }])
    expect(lugaresDe(alerta({ datos: { lado: 'local' } }))).toEqual([{ deposito: 'local', nombre: 'Local' }])
    expect(lugaresDe(alerta({ store: 'bdi' }))).toEqual([{ deposito: 'deposito_minorista', nombre: 'Depósito minorista' }])
    expect(lugaresDe(alerta({ tipo: 'alerta-stock', datos: { quedan: { local: 1, deposito: 0, evento: 2 } } })).map((l) => l.deposito)).toEqual(['local', 'evento'])
  })

  it('🔴 lo que viaja a la pantalla ⛔ dice el stock', () => {
    expect(paraContar(alerta({ tipo: 'alerta-stock', datos: { quedan: { local: 7 } } }))).toEqual({ producto: 'VESTIDO BRONX · Rojo', lugares: [{ deposito: 'local', nombre: 'Local' }] })
  })

  it('el conteo es un entero de 0 a 9999 por cada lugar, ni uno más', () => {
    const l = [{ deposito: 'deposito', nombre: 'Depósito' }]
    expect(leerConteo({ deposito: 0 }, l).filas).toHaveLength(1)
    for (const malo of [null, {}, { deposito: -1 }, { deposito: 1.5 }, { deposito: '2' }, { deposito: null }, { local: 1 }, { deposito: 1, local: 1 }]) expect(leerConteo(malo, l).error).toBeTruthy()
    expect(leerConteo({}, []).error).toBeTruthy()
  })

  it('sin movimientos el stock es 0; confirmar otra cosa ⛔ alcanza', () => {
    const d = diferenciasDe([{ deposito: 'deposito', nombre: 'Depósito', contado: 1 }], {})
    expect(d).toEqual([{ deposito: 'deposito', sistema: 0, contado: 1 }])
    expect(estaConfirmada(d, d)).toBe(true)
    expect(estaConfirmada(d, [{ ...d[0], contado: 2 }])).toBe(false)
    expect(estaConfirmada(d, undefined)).toBe(false)
  })

  it('el tilde sin contar ⛔ vale mientras la tarea sigue activa; los demás sí', () => {
    const hechos = [{ item_id: 'it1' }, { item_id: 'otro' }]
    expect(tildesQueValen(hechos, [item(), { id: 'otro', activo: true, datos: {} }])).toEqual([{ item_id: 'otro' }])
    expect(tildesQueValen(hechos, [item({ activo: false })])).toEqual(hechos)
  })
})
