// Alertas › «Venta sin registrar» (Darío 21-dic, punto 4): la venta paga de Mercado Libre que no entró a Areben Gestión.
import { describe, expect, it } from 'vitest'
import { CAMPO_VENTA_ML, alertasDeVentasML, conciliarTareasML, porqueNoEntro } from '@/lib/alertas/venta-ml.core.js'
import { armarMailAlertas } from '@/lib/alertas/mail.core.js'
import { CAMPO_DIFERENCIA, tareaDePlataML } from '@/lib/erp/tarea-devolucion.core.js'

const AHORA = '2026-12-22T15:00:00Z'
const v = (c = {}) => ({ clave: '2000016', motivo: 'sin_variante', fecha: '2026-12-22T12:00:00Z', total: 19990, productos: [{ sku: 'F-213-15PM', titulo: 'Funda Shiny', cantidad: 1, falta: true }], ...c })
const abrir = () => ({ id: 'x', ...alertasDeVentasML({ ventas: [v()], existentes: [], ahora: AHORA }).nuevas[0] })
const correr = (ventas: ReturnType<typeof v>[], existentes: unknown[]) => alertasDeVentasML({ ventas, existentes, ahora: '2026-12-23T15:00:00Z' })

describe('alertasDeVentasML', () => {
  it('abre una por venta, con el porqué, y va al mail', () => {
    const a = abrir()
    expect([a.clave, a.store, a.datos.porque]).toEqual(['venta-ml-sin-registrar:bdi:2000016', 'bdi', 'El SKU F-213-15PM no existe en Areben Gestión.'])
    expect(armarMailAlertas({ alertas: [a], ahora: AHORA }).texto).toContain('Venta sin registrar (1)')
    expect(correr([v()], [a])).toEqual({ nuevas: [], cambios: [] })
  })
  it('se cierra sola cuando entra, y se reabre si vuelve', () => {
    const a = abrir()
    const cierre = correr([], [a]).cambios[0].cambios
    expect(cierre).toMatchObject({ estado: 'resuelta', como: 'se_corrigio' })
    expect(correr([v()], [{ ...a, ...cierre }]).cambios[0].cambios.estado).toBe('reabierta')
  })
  it('la cerrada a mano y la «Sin aviso» no se reabren aunque sigan en la lista', () => {
    expect(correr([v()], [{ ...abrir(), estado: 'resuelta', como: 'a_mano' }]).cambios).toEqual([])
    expect(correr([v()], [{ ...abrir(), estado: 'sin_aviso' }]).cambios).toEqual([])
  })
  it('dice cada porqué, sin inventar', () => {
    expect(porqueNoEntro(v({ productos: [{ sku: null, titulo: 'Funda X', cantidad: 1, falta: true }] }))).toBe('La publicación no tiene SKU (Funda X).')
    expect(porqueNoEntro(v({ motivo: 'total_distinto' }))).toContain('no coincide')
  })
})

describe('la tarea de Administración', () => {
  it('nace una, no se duplica y se apaga al cerrarse', () => {
    const a = abrir()
    const { crear } = conciliarTareasML([a], [], '2026-12-22')
    expect(crear).toHaveLength(1)
    expect(crear[0].destino).toEqual({ tipo: 'roles', roles: ['administracion'] })
    expect(crear[0].datos.noEncontrado).toBeUndefined()
    const item = { id: 'i', activo: true, datos: { [CAMPO_VENTA_ML]: crear[0].datos[CAMPO_VENTA_ML] } }
    expect(conciliarTareasML([a], [item], '2026-12-23')).toEqual({ crear: [], apagar: [] })
    expect(conciliarTareasML([{ ...a, estado: 'resuelta' }], [item], '2026-12-23')).toEqual({ crear: [], apagar: ['i'] })
  })
})

it('la plata de un producto cancelado del carrito: tarea de Administración para mirarla en Mercado Libre, con el campo que cierra «Registrar devolución»', () => {
  const t = tareaDePlataML({ marca: 'bdi', ventaId: 'v1', numero: 34900, monto: 300, hoy: '2026-12-22' })
  expect(t.titulo).toContain('Revisar la devolución de Mercado Libre: venta #34900')
  expect(t.cuerpo).toContain('«Registrar devolución»')
  expect(t.destino).toMatchObject({ tipo: 'roles', roles: expect.arrayContaining(['administracion']) })
  expect(t.datos).toEqual({ arrastra: true, [CAMPO_DIFERENCIA]: { marca: 'bdi', ventaId: 'v1' } })
})
