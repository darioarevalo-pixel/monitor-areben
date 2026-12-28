// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

/**
 * **`/erp` como el POS** (Bruno, 19-oct): el menú propio con las secciones del diseño, la dirección dice qué se ve, las
 * pestañas cambian la dirección y siempre está «Volver al monitor». Las pestañas de adentro se reemplazan por un rótulo:
 * acá se prueba el armazón, cada pantalla tiene su test.
 */
const push = vi.fn()
const replace = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, replace }) }))
const setMarca = vi.fn()
// El local (⛔ admin, sólo Zattia) se prueba cambiando estas dos.
let sesion = { marca: 'bdi', perfil: { name: 'bruno', admin: true } }
let admin = true
vi.mock('@/components/SesionProvider', () => ({ useSesion: () => ({ ...sesion, setMarca }) }))
vi.mock('@/lib/permisos', () => ({ puedeVer: (_p: unknown, m: string) => admin || m === 'zattia', esAdmin: () => admin }))
// Lo que el servidor dijo que NO (`vista=permisos`); vacío = todo (el admin).
let negados: string[] = []
vi.mock('@/lib/erp/usePuedeErp', () => ({ usePuedeErp: () => (p: string) => !negados.includes(p) }))
const LOCAL_NO = ['configurar', 'facturacion', 'proveedores', 'costos', 'posventa']
for (const [archivo, nombre] of [['CambioCaja', 'CambioCaja'], ['FacturaCaja', 'FacturaCaja'], ['Facturacion', 'Facturacion'], ['stock/StockErp', 'StockErp'], ['ConciliacionDia', 'ConciliacionDia'], ['AjustesStock', 'AjustesStock'], ['PedidosSinPagar', 'PedidosSinPagar'], ['PreciosProducto', 'PreciosProducto'], ['ReglasComerciales', 'ReglasComerciales'], ['RutasCobro', 'RutasCobro'], ['ventas/VentasErp', 'VentasErp'], ['ventas/CargarGasto', 'CargarGasto']]) {
  vi.doMock(`@/components/erp/${archivo}`, () => ({ [nombre]: () => <div data-pantalla={nombre} /> }))
}

let root: Root | null = null
const div = document.createElement('div')
document.body.appendChild(div)
afterEach(() => {
  act(() => root?.unmount()); root = null; push.mockClear(); replace.mockClear()
  sesion = { marca: 'bdi', perfil: { name: 'bruno', admin: true } }; admin = true; negados = []
})

async function montar(ruta: string[]) {
  const { Erp } = await import('@/components/erp/Erp')
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  act(() => { root = createRoot(div); root.render(<Erp ruta={ruta} />) })
}
const pantalla = () => div.querySelector('[data-pantalla]')?.getAttribute('data-pantalla') ?? null

describe('Areben Gestión › el armazón propio', () => {
  it('🔴 el local (Bruno 30-oct): ⛔ ve en el menú lo que ⛔ puede abrir — Gastos, Proveedores, Configuración —; Facturación sí, por «Facturar una venta», y Posventa desde el 23-dic', async () => {
    sesion = { marca: 'zattia', perfil: { name: 'josefina', admin: false } }; admin = false; negados = LOCAL_NO
    await montar(['ventas', 'cobros'])
    const textos = () => [...div.querySelectorAll('nav.erp-menu a')].map((a) => a.textContent)
    // «Cargar un gasto» (caja chica, Bruno 30-oct): el local SÍ; la lista de Gastos ⛔.
    expect(textos()).toEqual(['Inicio', 'Ventas', 'Ventas', 'Cobros', 'Cajas', 'Facturación', 'Cargar un gasto', 'Caja↗', 'Stock', 'Posventa', 'Productos', 'Clientes', 'Volver al monitor'])
    act(() => root?.unmount()); root = null
    await montar(['ventas', 'cargar-gasto'])
    expect(replace).not.toHaveBeenCalled()
    expect(pantalla()).toBe('CargarGasto')
    act(() => root?.unmount()); root = null
    // Sin `cargar-gasto` (depósito, consulta) ⛔ lo ve.
    negados = [...LOCAL_NO, 'cargar-gasto']
    await montar(['ventas', 'cobros'])
    expect(textos()).not.toContain('Cargar un gasto')
    act(() => root?.unmount()); root = null; negados = LOCAL_NO
    // Facturación abre en Facturas (de la oficina) ⇒ la manda a «Facturar una venta», y ⛔ hay botón «Volver a Facturas».
    await montar(['ventas', 'facturacion'])
    expect(replace).toHaveBeenCalledWith('/erp/ventas/facturacion/factura')
    act(() => root?.unmount()); root = null; replace.mockClear()
    await montar(['ventas', 'facturacion', 'factura'])
    expect(replace).not.toHaveBeenCalled()
    expect([...div.querySelectorAll('button')].some((b) => b.textContent === 'Volver a Facturas')).toBe(false)
    act(() => root?.unmount()); root = null
    // Una dirección a lo que ⛔ abre: Gastos ⇒ Inicio; Diferencias ⇒ la primera que sí (⛔ «Con Tienda Nube»).
    await montar(['ventas', 'gastos'])
    expect(replace).toHaveBeenCalledWith('/erp')
    act(() => root?.unmount()); root = null; replace.mockClear()
    await montar(['stock', 'diferencias'])
    expect(replace).toHaveBeenCalledWith('/erp/stock/diferencias/conciliacion')
  })

  it('el menú del diseño, con la sección marcada y «Volver al monitor»', async () => {
    await montar(['stock', 'ajustes'])
    const links = (nav: string) => [...div.querySelectorAll(`nav.${nav} a`)].map((a) => [a.textContent, a.getAttribute('href')])
    expect(links('erp-menu')).toEqual([
      // 🎨 30-oct (Bruno): menú de grupos; el abierto (Stock) muestra sus ítems con su dirección, y ⛔ hay sección Caja.
      ['Inicio', '/erp'], ['Ventas', '/erp/ventas'], ['Stock', '/erp/stock'],
      ['Stock', '/erp/stock/stock'], ['Transferencias', '/erp/stock/transferencias'], ['Ingresos y ajustes', '/erp/stock/ajustes'], ['Diferencias', '/erp/stock/diferencias'],
      ['Posventa', '/erp/posventa'], ['Productos', '/erp/productos'], ['Clientes', '/erp/clientes'], ['Configuración', '/erp/configuracion'],
      ['Volver al monitor', '/inicio'],
    ])
    // La barra de abajo del celular (Areben Gestión en el celular, tanda 1): las 4 primeras; el resto va en «Más».
    expect(links('erp-movil-nav')).toEqual([['Inicio', '/erp'], ['Ventas', '/erp/ventas'], ['Stock', '/erp/stock'], ['Productos', '/erp/productos']]) // en la barra de abajo, corto: el largo se partía en 2 renglones (30-oct)
    expect(div.querySelector('nav.erp-menu a[aria-current="page"]')?.textContent).toBe('Ingresos y ajustes')
    expect(div.querySelector('h1')?.textContent).toBe('Ingresos y ajustes')
    expect(pantalla()).toBe('AjustesStock')
    expect(replace).not.toHaveBeenCalled()
  })

  it('la pestaña cambia la DIRECCIÓN (se navega sin volver atrás)', async () => {
    await montar(['ventas'])
    expect(pantalla()).toBe('VentasErp')
    const tab = [...div.querySelectorAll('[role="tab"]')].find((b) => b.textContent === 'Facturación') as HTMLButtonElement
    act(() => tab.click())
    expect(push).toHaveBeenCalledWith('/erp/ventas/facturacion')
  })

  it('📱 el cartel «se cambia en la compu» va en Configuración, Facturación y Redondeo, ⛔ en Ventas (tanda 3, 30-oct)', async () => {
    // Se muestra por CSS sólo abajo de 900 px (globals.css § erp-aviso-compu); acá se prueba en qué pantallas está.
    const cartel = () => div.querySelector('.erp-aviso-compu')?.textContent ?? null
    for (const ruta of [['configuracion', 'reglas'], ['ventas', 'facturacion'], ['productos', 'redondeo']]) {
      await montar(ruta)
      expect(cartel(), ruta.join('/')).toContain('usá la compu')
      act(() => root?.unmount()); root = null
    }
    await montar(['ventas'])
    expect(cartel()).toBeNull()
  })

  it('una dirección que ⛔ existe se corrige sola', async () => {
    await montar(['stock', 'nada'])
    expect(replace).toHaveBeenCalledWith('/erp/stock/stock')
  })

  it('las dos marcas se eligen desde el menú', async () => {
    await montar([])
    const zattia = [...div.querySelectorAll('[role="radio"]')].find((b) => b.textContent === 'Zattia') as HTMLButtonElement
    act(() => zattia.click())
    expect(setMarca).toHaveBeenCalledWith('zattia')
  })
  it('el selector ofrece BDI · Zattia · Stunned; Stunned = marca zattia + línea (🎨 27-oct, paso 4)', async () => {
    await montar([])
    const radios = () => [...div.querySelectorAll('[aria-label="Marca"] [role="radio"]')] as HTMLButtonElement[]
    expect(radios().map((b) => b.textContent)).toEqual(['BDI', 'Zattia', 'Stunned'])
    setMarca.mockClear()
    act(() => radios().find((b) => b.textContent === 'Stunned')!.click())
    expect(setMarca).toHaveBeenCalledWith('zattia')
    expect(radios().find((b) => b.textContent === 'Stunned')!.getAttribute('aria-checked')).toBe('false') // la marca de este test sigue siendo bdi
  })
  it('el local (⛔ admin) ve Zattia y Stunned: Zattia se cortó el 22-nov (Bruno 24-nov; antes quedaba oculta, 30-oct)', async () => {
    sesion = { marca: 'zattia', perfil: { name: 'local', admin: false } }; admin = false
    await montar([])
    const opciones = [...div.querySelectorAll('[aria-label="Marca"] [role="radio"]')].map((b) => b.textContent)
    expect(opciones).toContain('Zattia')
    expect(opciones).toContain('Stunned')
  })
  it('⌘K y el botón «Buscar» abren el buscador global; «?» los atajos; Esc cierra (🎨 26-oct)', async () => {
    await montar(['ventas', 'ventas'])
    const dialogo = () => document.querySelector('[role="dialog"]')?.getAttribute('aria-label') ?? null
    expect(dialogo()).toBeNull()
    act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true })) })
    expect(dialogo()).toBe('Buscar en Areben Gestión')
    act(() => { document.querySelector('[aria-label="Buscar venta, producto o cliente"]')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    expect(dialogo()).toBeNull()
    act(() => { [...div.querySelectorAll('nav button')].find((b) => b.textContent?.includes('Buscar'))?.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    expect(dialogo()).toBe('Buscar en Areben Gestión')
    act(() => { document.querySelector('[aria-label="Buscar venta, producto o cliente"]')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    act(() => { document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '?', bubbles: true })) })
    expect(dialogo()).toBe('Atajos de teclado')
  })
})

describe('Mayorista: sólo en Stunned', () => {
  it('en BDI ⛔ está en el menú y su dirección manda al Inicio', async () => {
    await montar(['ventas', 'mayorista'])
    expect([...div.querySelectorAll('nav.erp-menu a')].map((a) => a.textContent)).not.toContain('Mayorista')
    expect(replace).toHaveBeenCalledWith('/erp')
  })
})
