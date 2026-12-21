// EL REDESPACHO propio de Areben Gestión (Bruno 21-dic, punto 1010). ⛔ Es otro que el de reclamos (`tests/redespacho.test.ts`).
import { describe, expect, it } from 'vitest'
import { aRedespacho, esRedespacho, pasosRedespacho } from '@/lib/erp/redespacho.core.js'
import { frenoRedespacho } from '@/api/_erp-redespacho.js'
import { permisoErpDe, ERP_PERMISOS } from '@/lib/permisos.core.js'

const venta = { estado: 'confirmada', origen: 'tn', tipo: 'venta', tienda: 'zattia', prueba: false, estado_tn: 'despachado', envio_tipo: 'ship' }
const cambio = {
  id: 'c1', marca: 'zattia', venta_id: 'v1', estado: 'en_curso', motivo: 'Redespacho', camino: 'inversa', transporte: 'Correo Argentino', envio: 9864,
  deposito: 'local', precarga: 'EM2374', seguimiento: null, seguimiento_vuelta: 'CA123', usuario: 'Local', creado_en: '2026-12-21T12:00:00Z',
  detalle: { redespacho: { motivo: 'no_retiro' }, transporte_vuelta: 'Correo Argentino' }, sale: [{ n: 1, linea_id: 'l1', nombre: 'Vestido · M', cantidad: 1 }],
  eventos: [{ que: 'etiqueta', detalle: { despues: { transporte: 'Correo Argentino', seguimiento: 'CA999' } }, usuario: 'Local', en: '2026-12-21T13:00:00Z' }],
  reclamo: { id: 'r1', a: null, codigo: null, monto: 30000, estado: 'pendiente', usuario: 'Local', creado_en: '2026-12-21T12:00:00Z', actualizado_en: '2026-12-21T12:00:00Z' },
}

describe('redespacho', () => {
  it('sólo si el pedido salió y ⛔ se entregó (Bruno 21-dic)', () => {
    expect(frenoRedespacho(venta, { entregada: null, salio: '2026-12-10' })).toBeNull()
    expect(frenoRedespacho({ ...venta, estado_tn: 'empaquetado' }, { entregada: null, salio: '2026-12-10', correo: 'volvio' })).toBeNull()
    expect(frenoRedespacho({ ...venta, estado_tn: 'empaquetado' }, { entregada: null, salio: '2026-12-10', correo: null })).toBe('El pedido todavía no salió.')
    expect(frenoRedespacho(venta, { entregada: '2026-12-12', salio: null })).toBe('El pedido ya se entregó.')
    expect(frenoRedespacho({ ...venta, estado_tn: 'pagado' }, { entregada: null, salio: null })).toBe('El pedido todavía no salió.')
    expect(frenoRedespacho({ ...venta, envio_tipo: 'pickup' }, { entregada: null, salio: '2026-12-10' })).toBe('Se retiraba en el local.')
    expect(frenoRedespacho({ ...venta, estado: 'anulada' }, null)).toBe('La venta está anulada.')
  })
  it('el cambio con motivo «Redespacho» se lee como redespacho', () => {
    expect(esRedespacho(cambio)).toBe(true)
    expect(esRedespacho({ ...cambio, motivo: 'Talle' })).toBe(false)
    const r = aRedespacho(cambio)
    expect(r).toMatchObject({ motivo: 'no_retiro', retorno: 'vuelve', precarga: 'EM2374', seguimiento_vuelta: 'CA123', transporte_vuelta: 'Correo Argentino', reclamo: { id: 'r1', monto: 30000 } })
    expect(r.eventos.map((e) => e.que)).toEqual(['creado', 'reclamo', 'etiqueta'])
    expect(aRedespacho({ ...cambio, camino: 'novuelve' }).retorno).toBe('no_vuelve')
    expect(pasosRedespacho(r)[0]).toMatchObject({ k: 'reservado', ok: true })
  })
  it('crear lo hace quien cambia; el reclamo, Administración', () => {
    expect(permisoErpDe({ method: 'POST', accion: 'redespacho-crear' })).toBe('cambiar')
    expect(permisoErpDe({ method: 'POST', accion: 'redespacho-reclamo' })).toBe('reclamar')
    expect(permisoErpDe({ method: 'GET', vista: 'redespacho' })).toBe('cambiar')
    expect(ERP_PERMISOS.reclamar).toEqual(['administracion'])
  })
})
