// Alertas › «Pedido cancelado» (Bruno 11-dic): el pedido cancelado que sigue empaquetado MÁS DE 1 DÍA.
import { describe, expect, it } from 'vitest'
import { alertasDePaquetes } from '@/lib/alertas/pedidos-cancelados.core.js'
import { armarMailAlertas } from '@/lib/alertas/mail.core.js'

const AHORA = '2026-12-11T15:00:00Z'
const p = (cambios = {}) => ({ tienda: 'stunned', store: 'zattia', tn_id: '1', numero: 169, cliente: 'Misael Mansilla', cancelado_en: '2026-12-02T15:00:00Z', atrasado: true, empaquetado_en: 'tienda_nube', lineas: [{ unidades: 1 }, { unidades: 1 }], ...cambios })

describe('alertasDePaquetes', () => {
  it('abre sólo lo atrasado (más de 1 día)', () => {
    const r = alertasDePaquetes({ pedidos: [p(), p({ tn_id: '2', numero: 170, atrasado: false })], leidas: ['zattia'], existentes: [], ahora: AHORA })
    expect(r.nuevas.map((a) => [a.clave, a.titulo, a.datos.productos])).toEqual([['pedido-cancelado:stunned:1', 'Tienda Nube 169 · Misael Mansilla', 2]])
  })
  it('se cierra sola cuando ya ⛔ está en la lista, sólo si la base se leyó', () => {
    const viva = { id: 'x', clave: 'pedido-cancelado:stunned:1', tipo: 'pedido-cancelado', store: 'zattia', estado: 'abierta', titulo: 't', datos: {}, historial: [] }
    expect(alertasDePaquetes({ pedidos: [], leidas: ['zattia'], existentes: [viva], ahora: AHORA }).cambios[0].cambios).toMatchObject({ estado: 'resuelta', como: 'se_corrigio' })
    expect(alertasDePaquetes({ pedidos: [], leidas: [], existentes: [viva], ahora: AHORA }).cambios).toEqual([])
  })
  it('va al mail de las 16 h con su nombre', () => {
    const { nuevas } = alertasDePaquetes({ pedidos: [p()], leidas: ['zattia'], existentes: [], ahora: AHORA })
    const m = armarMailAlertas({ alertas: nuevas, ahora: AHORA })
    expect(m.texto).toContain('Pedido cancelado (1)')
    expect(m.texto).toContain('Tienda Nube 169 · Misael Mansilla')
  })
})
