import { describe, it, expect } from 'vitest'
import { alertasDeCatalogo, claveCatalogo, leerFilas } from '../lib/alertas/catalogo.core.js'
import { armarMailAlertas, esNueva } from '../lib/alertas/mail.core.js'

/**
 * Alertas del catálogo (Bruno 28-nov, publicado 9-dic): «Oculto con stock» y «Publicado sin stock».
 * Una alerta por producto; se reabre la misma y se cierra sola, pero SÓLO en una tienda leída bien.
 */
const AHORA = '2026-12-09T19:00:00.000Z'
const oculto = (tn_id: string, extra: Record<string, unknown> = {}) => ({ tipo: 'oculto-con-stock', tienda: 'zattia', tn_id, nombre: `PROD ${tn_id}`, sku: 'RTO-0001', stock: 5, ...extra })

describe('alertasDeCatalogo', () => {
  it('abre una por producto y ⛔ duplica', () => {
    const r = alertasDeCatalogo({ detectados: [oculto('1'), oculto('1')], leidas: ['zattia'], existentes: [], ahora: AHORA })
    expect(r.nuevas).toHaveLength(1)
    expect(r.nuevas[0]).toMatchObject({ clave: 'oculto-con-stock:zattia:1', store: 'zattia', linea: 'zattia', estado: 'abierta', datos: { stock: 5, tnId: '1' } })
  })

  it('Stunned vive en la base de Zattia con su línea', () => {
    const r = alertasDeCatalogo({ detectados: [oculto('9', { tienda: 'stunned', sku: 'STU-REM-0001' })], leidas: ['stunned'], existentes: [], ahora: AHORA })
    expect(r.nuevas[0]).toMatchObject({ store: 'zattia', linea: 'stunned' })
  })

  it('⛔ avisa las partes sueltas de bikini (ocultas a propósito)', () => {
    const r = alertasDeCatalogo({ detectados: [oculto('2', { sku: 'BKB-0003-NE' }), oculto('3', { sku: 'BKC-0001' })], leidas: ['zattia'], existentes: [], ahora: AHORA })
    expect(r.nuevas).toHaveLength(0)
  })

  it('🔴 una tienda que NO se leyó ⛔ abre ni cierra nada', () => {
    const viva = { id: 'a', clave: claveCatalogo('oculto-con-stock', 'zattia', '1'), tipo: 'oculto-con-stock', store: 'zattia', linea: 'zattia', estado: 'abierta', datos: { stock: 5 }, historial: [] }
    const r = alertasDeCatalogo({ detectados: [oculto('7')], leidas: [], existentes: [viva], ahora: AHORA })
    expect(r.nuevas).toHaveLength(0)
    expect(r.cambios).toHaveLength(0)
  })

  it('lo que ya no aparece se cierra «Se corrigió»; si vuelve, se REABRE la misma', () => {
    const viva = { id: 'a', clave: claveCatalogo('oculto-con-stock', 'zattia', '1'), tipo: 'oculto-con-stock', store: 'zattia', linea: 'zattia', titulo: 'PROD 1', estado: 'abierta', datos: { stock: 5 }, historial: [] }
    const cierre = alertasDeCatalogo({ detectados: [], leidas: ['zattia'], existentes: [viva], ahora: AHORA })
    expect(cierre.cambios[0]).toMatchObject({ id: 'a', estado: 'abierta', cambios: { estado: 'resuelta', como: 'se_corrigio' } })

    const resuelta = { ...viva, ...cierre.cambios[0].cambios }
    const vuelve = alertasDeCatalogo({ detectados: [oculto('1')], leidas: ['zattia'], existentes: [resuelta], ahora: AHORA })
    expect(vuelve.nuevas).toHaveLength(0)
    expect(vuelve.cambios[0].cambios).toMatchObject({ estado: 'reabierta', como: null })
  })

  it('la «Sin aviso» ⛔ se cierra ni se reabre: sólo refresca el stock', () => {
    const sin = { id: 'b', clave: claveCatalogo('oculto-con-stock', 'zattia', '1'), tipo: 'oculto-con-stock', store: 'zattia', linea: 'zattia', titulo: 'PROD 1', estado: 'sin_aviso', datos: { stock: 3 }, historial: [] }
    const r = alertasDeCatalogo({ detectados: [oculto('1')], leidas: ['zattia'], existentes: [sin], ahora: AHORA })
    expect(r.cambios).toEqual([{ id: 'b', estado: 'sin_aviso', cambios: expect.objectContaining({ datos: expect.objectContaining({ stock: 5 }) }) }])
    expect(r.cambios[0].cambios.estado).toBeUndefined()
    expect(alertasDeCatalogo({ detectados: [], leidas: ['zattia'], existentes: [sin], ahora: AHORA }).cambios).toHaveLength(0)
  })

  it('🏁 las fundas de BF de BDI nacen «Sin aviso» SÓLO la primera vez que se lee BDI', () => {
    const funda = oculto('50', { tienda: 'bdi', sku: 'F-0123' })
    const primera = alertasDeCatalogo({ detectados: [funda, oculto('51', { tienda: 'bdi', sku: 'AC-001' })], leidas: ['bdi'], existentes: [], ahora: AHORA })
    expect(primera.nuevas.find((n) => n.datos.tnId === '50')?.estado).toBe('sin_aviso')
    expect(primera.nuevas.find((n) => n.datos.tnId === '51')?.estado).toBe('abierta')
    const ya = [{ id: 'x', clave: 'oculto-con-stock:bdi:51', tipo: 'oculto-con-stock', store: 'bdi', linea: 'bdi', estado: 'abierta', datos: { stock: 5 }, historial: [] }]
    const despues = alertasDeCatalogo({ detectados: [oculto('60', { tienda: 'bdi', sku: 'F-0999' })], leidas: ['bdi'], existentes: ya, ahora: AHORA })
    expect(despues.nuevas[0].estado).toBe('abierta')
  })
})

describe('leerFilas', () => {
  it('separa las tiendas leídas de lo detectado e ignora filas ajenas', () => {
    const r = leerFilas([{ tipo: '_leida', tienda: 'zattia' }, { tipo: 'publicado-sin-stock', tienda: 'zattia', tn_id: '4', nombre: 'X', sku: null, stock: 0 }, { numero: 3 }])
    expect(r.leidas).toEqual(['zattia'])
    expect(r.detectados).toHaveLength(1)
  })

  it('⛔ avisa lo marcado «no revisar» (tn_ignorados)', () => {
    const r = leerFilas([{ tipo: '_leida', tienda: 'bdi' }, { tipo: 'oculto-con-stock', tienda: 'bdi', tn_id: '77', nombre: 'X', sku: 'AC-1', stock: 3 }], new Set(['77']))
    expect(r.detectados).toHaveLength(0)
    expect(r.leidas).toEqual(['bdi'])
  })
})

describe('armarMailAlertas', () => {
  const alerta = (extra: Record<string, unknown>) => ({ tipo: 'oculto-con-stock', store: 'zattia', linea: 'zattia', titulo: 'MINI MAIA', estado: 'abierta', datos: { stock: 12 }, historial: [{ cuando: '2026-12-09T15:00:00.000Z', que: 'abierta' }], ...extra })

  it('sale también sin novedades, y lo dice', () => {
    const m = armarMailAlertas({ alertas: [alerta({ historial: [{ cuando: '2026-12-01T10:00:00.000Z', que: 'abierta' }] })], ahora: AHORA })
    expect(m.asunto).toContain('sin alertas nuevas')
    expect(m.abiertas).toBe(1)
    expect(m.texto).toContain('Oculto con stock · Zattia: 1')
  })

  it('lista lo nuevo de las últimas 24 h, sin siglas', () => {
    const m = armarMailAlertas({ alertas: [alerta({}), alerta({ estado: 'resuelta' })], ahora: AHORA })
    expect(m.nuevas).toBe(1)
    expect(m.asunto).toContain('1 nueva')
    expect(m.texto).toContain('MINI MAIA · Zattia · 12 u')
    expect(m.texto).not.toMatch(/\bTN\b|\bERP\b/)
  })

  it('esNueva: sólo las vivas abiertas o reabiertas en las últimas 24 h', () => {
    expect(esNueva(alerta({}), AHORA)).toBe(true)
    expect(esNueva(alerta({ estado: 'sin_aviso' }), AHORA)).toBe(false)
  })
})
