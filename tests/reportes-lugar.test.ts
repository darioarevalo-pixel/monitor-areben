import { describe, expect, it } from 'vitest'
import { lugarParaMostrar, unirLugar } from '@/lib/reportes/lugar'

/** Bruno 13-dic: el reporte del ERP decía «erp» a secas; ahora dice la marca, la pestaña y la venta abierta. */
describe('lugar del reporte', () => {
  it('junta con «›», sin vacías y sin repetir la de al lado', () => {
    expect(unirLugar(['Areben Gestión', 'Zattia', 'Ventas', 'Ventas', 'Por venta', 'Venta 32724'])).toBe('Areben Gestión › Zattia › Ventas › Por venta › Venta 32724')
    expect(unirLugar(['Areben Gestión', 'BDI', 'Inicio', undefined, null])).toBe('Areben Gestión › BDI › Inicio')
  })
  it('los reportes viejos («erp» + dirección) se leen con la pestaña', () => {
    expect(lugarParaMostrar('erp', '/erp/ventas')).toBe('Areben Gestión › Ventas')
    expect(lugarParaMostrar('erp', '/erp/ventas/ventas/por-producto?x=1')).toBe('Areben Gestión › Ventas › Por producto')
    expect(lugarParaMostrar('pos', '/pos?marca=zattia')).toBe('pos')
    expect(lugarParaMostrar('Areben Gestión › Zattia › Ventas', '/erp/ventas')).toBe('Areben Gestión › Zattia › Ventas')
  })
})
