import { describe, expect, it } from 'vitest'
import { SECCIONES_ERP, hrefErp, resolverRutaErp } from '@/components/erp/Erp'

// `/erp` con su menú (Bruno, 19-oct): las 6 secciones del diseño + la Caja, y las pestañas de antes repartidas adentro
// (Pedidos sin pagar, 19-oct: pasó a ser la vista «Sin pagar» de Ventas).
describe('ERP › menú y direcciones', () => {
  it('las pestañas de antes siguen, una sola vez cada una', () => {
    // Stock 9 → 4 (diseño §9): las nueve de antes son VISTAS de cuatro pestañas.
    const todas = SECCIONES_ERP.flatMap((s) => s.pestanias.flatMap((p) => p.vistas?.map((v) => v.key) ?? [p.key]))
    expect(new Set(todas).size).toBe(todas.length)
    expect(todas.sort()).toEqual(['ajustes', 'cajas', 'cambio', 'cargar-gasto', 'chequeo', 'cheques', 'clientes', 'cobros', 'comparacion', 'conciliacion', 'cuenta-corriente', 'cuentas', 'estructura', 'factura', 'facturacion', 'gastos', 'ingresos', 'mayorista', 'mover', 'movimientos', 'por-producto', 'posventa', 'precios', 'productos', 'proveedores', 'redondeo', 'reglas', 'rutas', 'stock', 'tokens', 'transferencias', 'ventas', 'vincular'])
    expect(SECCIONES_ERP.find((s) => s.key === 'stock')!.pestanias.map((p) => p.key)).toEqual(['stock', 'transferencias', 'ajustes', 'diferencias'])
  })

  it('Cheques es una vista de Cobros, sólo admin', () => {
    expect(resolverRutaErp(['ventas', 'cobros', 'cheques'])).toMatchObject({ pestania: 'cobros', vista: 'cheques', valida: true })
    expect(SECCIONES_ERP.find((s) => s.key === 'ventas')!.pestanias.find((p) => p.key === 'cobros')!.vistas!.find((v) => v.key === 'cheques')!.permiso).toBe('configurar')
  })

  it('Stock: la vista va en la dirección y las pestañas viejas caen en su lugar', () => {
    expect(resolverRutaErp(['stock', 'transferencias', 'mover'])).toMatchObject({ pestania: 'transferencias', vista: 'mover', valida: true })
    expect(hrefErp('stock', 'diferencias', 'conciliacion')).toBe('/erp/stock/diferencias/conciliacion')
    expect(hrefErp('stock', 'diferencias', 'comparacion')).toBe('/erp/stock/diferencias')
    for (const [vieja, nueva] of [['movimientos', '/erp/stock/stock/movimientos'], ['mover', '/erp/stock/transferencias/mover'], ['recepciones', '/erp/stock/ajustes/ingresos'], ['conciliacion', '/erp/stock/diferencias/conciliacion']]) {
      const r = resolverRutaErp(['stock', vieja])
      expect(r.valida).toBe(false)
      expect(hrefErp('stock', r.pestania, r.vista)).toBe(nueva)
      expect(hrefErp('stock', vieja)).toBe(nueva)
    }
    expect(resolverRutaErp(['ventas', 'ventas', 'x']).valida).toBe(false)
  })

  it('🔴 Diferencias: tocar «Con Tienda Nube y Mercado Libre» (la primera vista) la abre, ⛔ cae en «Con Gestión Nube» (prueba del corte, 28-oct)', () => {
    const href = hrefErp('stock', 'diferencias', 'comparacion')
    expect(resolverRutaErp(href.split('/').slice(2))).toMatchObject({ pestania: 'diferencias', vista: 'comparacion', valida: true })
    // 23-nov: «Con Gestión Nube» se sacó: su dirección vieja ⛔ es válida.
    expect(resolverRutaErp(['stock', 'diferencias', 'diferencias']).valida).toBe(false)
    // Y TODAS: la dirección de cada vista vuelve a esa vista.
    for (const sec of SECCIONES_ERP.filter((x) => x.key !== 'inicio')) for (const p of sec.pestanias) for (const v of p.vistas ?? [{ key: null }]) {
      expect(resolverRutaErp(hrefErp(sec.key, p.key, v.key).split('/').slice(2)), `${sec.key}/${p.key}/${v.key}`).toMatchObject({ pestania: p.key, vista: v.key })
    }
  })

  it('🎨 tanda 3 (30-oct): Ingresos y ajustes, Diferencias y Cuentas son UNA pantalla con filtro; Cuenta corriente es «Con saldo» de Clientes', () => {
    const item = (sec: string, p: string) => SECCIONES_ERP.find((s) => s.key === sec)!.pestanias.find((x) => x.key === p)!
    expect(item('stock', 'ajustes').junta).toBe('Tipo')
    expect(item('stock', 'diferencias').junta).toBe('Contra qué')
    expect(item('configuracion', 'cuentas').junta).toBe('Qué lista')
    // Las direcciones de cada opción del filtro siguen abriendo esa opción.
    expect(resolverRutaErp(['stock', 'ajustes', 'ingresos'])).toMatchObject({ vista: 'ingresos', valida: true })
    expect(resolverRutaErp(['configuracion', 'cuentas', 'rutas'])).toMatchObject({ vista: 'rutas', valida: true })
    // Cuenta corriente ⛔ es pestaña: queda oculta (la dirección vieja abre Clientes en «Con saldo»).
    const cc = item('clientes', 'clientes').vistas!.find((v) => v.key === 'cuenta-corriente')!
    expect(cc).toMatchObject({ label: 'Cuenta corriente', oculta: true })
    expect(resolverRutaErp(['clientes', 'cuenta-corriente'])).toMatchObject({ pestania: 'clientes', vista: 'cuenta-corriente', valida: false })
  })

  it('las secciones del diseño, en su orden', () => {
    expect(SECCIONES_ERP.map((s) => s.titulo)).toEqual(['Inicio', 'Ventas', 'Stock', 'Posventa', 'Productos', 'Clientes', 'Configuración'])
  })

  it('cada dirección abre lo suyo; sin pestaña, la primera', () => {
    expect(resolverRutaErp([])).toMatchObject({ pestania: null, valida: true })
    expect(resolverRutaErp(['stock', 'ajustes'])).toMatchObject({ pestania: 'ajustes', valida: true })
    expect(resolverRutaErp(['ventas'])).toMatchObject({ pestania: 'ventas', valida: true })
  })

  it('una dirección vieja o mal escrita se corrige (⛔ pantalla en blanco)', () => {
    const r = resolverRutaErp(['stock', 'nada'])
    expect(r).toMatchObject({ pestania: 'stock', valida: false })
    expect(hrefErp(r.seccion.key, r.pestania)).toBe('/erp/stock/stock')
    // La pestaña «Pedidos sin pagar» ya ⛔ existe: su dirección vieja cae en Ventas.
    const v = resolverRutaErp(['ventas', 'pedidos-tn'])
    expect(v).toMatchObject({ pestania: 'ventas', valida: false })
    expect(hrefErp(v.seccion.key, v.pestania)).toBe('/erp/ventas/ventas')
    const s = resolverRutaErp(['facturacion'])
    expect(s.valida).toBe(false)
    expect(hrefErp(s.seccion.key, s.pestania)).toBe('/erp')
  })
})
