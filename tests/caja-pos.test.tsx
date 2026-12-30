// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

/**
 * Caja · fase C (Bruno, 5-oct): el POS lo usa SÓLO la cuenta que abrió la caja, y la pestaña Caja le
 * muestra «Abrir POS» sólo a esa cuenta. El servidor tiene su propio test (`caja-handler`): éste
 * mira que la pantalla diga lo mismo.
 */
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
const disco = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (k: string) => disco.get(k) ?? null,
  setItem: (k: string, v: string) => void disco.set(k, v),
  removeItem: (k: string) => void disco.delete(k),
  clear: () => disco.clear(),
})

const sesion = { perfil: { name: 'Sofi', email: 'sofi@zattia.com', admin: false, acceso: { zattia: { caja: true } } } as Record<string, unknown>, marca: 'zattia', setMarca: vi.fn() }
const TURNO = { id: 't1', abierto_en: '2026-10-05T12:00:00.000Z', abierto_por: 'Sofi', abierto_por_usuario: 'sofi@zattia.com', fondo: 50000, cerrado_en: null, cerrado_por: null, contado: null, esperado: null, nota: null }
let turno: typeof TURNO | null = TURNO

vi.mock('@/components/SesionProvider', () => ({ useSesion: () => sesion }))
const push = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }))
vi.mock('@/components/fundas/useDatosMonitor', () => ({ useDatosMonitor: () => ({ datos: null }) }))
vi.mock('@/components/productos/useTnImages', () => ({ useTnPromo: () => null }))
vi.mock('@/store/useAgenda', () => {
  const st = { promos: [], cargar: async () => {} }
  return { useAgenda: Object.assign((sel: (s: unknown) => unknown) => sel(st), { getState: () => st }) }
})
vi.mock('@/components/layout/acciones', () => ({ HeaderAcciones: ({ children }: { children: React.ReactNode }) => children }))
// Las encargadas de la marca (los botoncitos con la inicial de la ventana nueva, Bruno 10-dic).
vi.mock('@/lib/erp/cliente', async (orig) => ({ ...(await orig<object>()), leerEncargadas: vi.fn(async () => ({ encargadas: [{ usuario: 'josefina', nombre: 'Josefina' }, { usuario: 'cami', nombre: 'Cami' }] })) }))
vi.mock('@/lib/caja/cliente', async (orig) => ({
  ...(await orig<typeof import('@/lib/caja/cliente')>()),
  leerConfig: vi.fn(async () => ({ reglas: { redondeo: 100, cuentas: {} }, politica_cambio: null })),
  leerTurno: vi.fn(async () => ({ turno, ultimos: [] })),
  leerPendientes: vi.fn(async () => ({ ventas: [] })),
  leerPedidosWeb: vi.fn(async () => ({ pedidos: [], porSku: {}, noLeidas: 0, leidoEn: new Date().toISOString() })),
  reintentarPendientes: vi.fn(async () => ({ intentadas: 0, llegaron: 0 })),
  cerrarTurno: vi.fn(async () => ({ turno: { ...TURNO, cerrado_en: '2026-10-05T20:00:00.000Z' } })),
  cruzarVenta: vi.fn(async () => ({ venta: null, cruce: { estado: 'esperando' }, recientes: [{ id: '998812', monto: 12300, cuando: new Date().toISOString(), origen: 'banco', coincide: false }], cuentaMp: 'Areben Comercial' })),
  confirmarVarios: vi.fn(),
  confirmarOtraCuenta: vi.fn(),
  confirmarComprobante: vi.fn(),
  cancelarVenta: vi.fn(),
  elegirVariante: vi.fn(),
  leerVentasTurno: vi.fn(),
  confirmarVenta: vi.fn(async () => {
    throw Object.assign(new Error('Recargá la Caja: cambió una forma de pago (las transferencias van a otra cuenta).'), { status: 400, datos: {} })
  }),
}))

const imprimirTicket = vi.fn(async () => {})
const imprimirSegun = vi.fn(async () => {})
vi.mock('@/lib/caja/ticket', async (orig) => ({ ...(await orig<object>()), imprimirTicket, imprimirSegun }))

const { CajaPOS } = await import('@/components/caja/CajaPOS')
const { Caja } = await import('@/components/caja/Caja')
const { CerrarTurnoModal, EsperaTransferencia, VentasDelTurno } = await import('@/components/caja/partes')

let raiz: Root
beforeEach(() => {
  disco.clear()
  turno = TURNO
  sesion.perfil = { ...sesion.perfil, name: 'Sofi', email: 'sofi@zattia.com', admin: false }
  const caja = document.createElement('div')
  document.body.appendChild(caja)
  raiz = createRoot(caja)
})
afterEach(() => {
  act(() => raiz.unmount())
  document.body.innerHTML = ''
})

async function montar(el: React.ReactElement) {
  await act(async () => raiz.render(el))
  await act(async () => {})
  return document.body.textContent || ''
}

describe('POS (/pos)', () => {
  it('🔑 la cuenta que abrió la caja ve el POS: escanear, el pedido y «Cerrar turno»', async () => {
    const t = await montar(<CajaPOS />)
    expect(t).toContain('Escanear o buscar')
    expect(t).toContain('Pedido · 0 productos')
    expect(t).toContain('Cerrar caja')
    // Sólo una flecha (Bruno, 5-oct), ⛔ «Volver al monitor».
    expect(t).not.toContain('Volver al monitor')
    expect(document.querySelector('a[aria-label="Volver"]')?.getAttribute('href')).toBe('/caja')
  })

  it('la caja del EVENTO (sólo Stunned, a Areben Gestión) dice «Conectado», ⛔ «Gestión Nube»; la del local, sí', async () => {
    const local = await montar(<CajaPOS />)
    expect(document.querySelector('.pos-gn')?.textContent).toBe('Gestión Nube')
    expect(local).toContain('Escanear o buscar')
    disco.set('caja-puesto', 'evento')
    try {
      await montar(<CajaPOS />)
      expect(document.querySelector('.pos-gn')?.textContent).toBe('Conectado')
    } finally { disco.delete('caja-puesto') }
  })

  // 🔑 SÓLO MIRAR (Bruno 22-nov): sin la caja propia el POS se VE entero, pero ⛔ cobra ni toca la caja.
  const sinAccionesDeCaja = () => {
    for (const x of ['Cerrar caja', 'Contar billetes', '+ Salida', '+ Ingreso']) expect(boton(x)).toBeFalsy()
    const cobrar = [...document.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Continuar al cobro')) as HTMLButtonElement
    expect(cobrar.disabled).toBe(true)
  }

  it('🔴 otra cuenta ⇒ se mira («la abrió Sofi»), ⛔ cobra ni toca la caja', async () => {
    sesion.perfil = { ...sesion.perfil, name: 'Ana', email: 'ana@zattia.com' }
    // Con una prenda en el pedido: vacío, «Continuar al cobro» ya está trabado y el test ⛔ probaría nada.
    disco.set('caja:borrador:zattia', JSON.stringify({ id: 'b-mirar', renglones: [PRENDA], email: '' }))
    const t = await montar(<CajaPOS />)
    expect(t).toContain('Vista previa: la caja la abrió Sofi y cobra sólo esa cuenta.')
    expect(t).toContain('Escanear o buscar')
    sinAccionesDeCaja()
  })

  it('🔴 un admin también sólo mira la caja de otra cuenta', async () => {
    sesion.perfil = { ...sesion.perfil, name: 'Bruno', email: 'bruno@arebensrl.com', admin: true }
    const t = await montar(<CajaPOS />)
    expect(t).toContain('Vista previa')
    expect(t).toContain('Escanear o buscar')
    sinAccionesDeCaja()
  })

  it('sin caja abierta ⇒ se mira, lo dice y manda a abrirla en la Caja', async () => {
    turno = null
    disco.set('caja:borrador:zattia', JSON.stringify({ id: 'b-mirar', renglones: [PRENDA], email: '' }))
    const t = await montar(<CajaPOS />)
    expect(t).toContain('Vista previa: sin caja abierta, no se puede cobrar.')
    expect(t).toContain('Escanear o buscar')
    expect(document.querySelector('a[href="/caja"]')).toBeTruthy()
    sinAccionesDeCaja()
  })

  it('🔴 sólo mirar ⛔ factura (guardar la clienta y la venta a su nombre escribe en la base real); la dueña sí', async () => {
    const { leerVentasTurno } = await import('@/lib/caja/cliente')
    const enErp = { ventas: [{ id: 'a0000000-0000-4000-8000-000000000009', estado: 'en_erp', destino: 'erp', erp_numero: 31, total: 10000, subtotal: 10000, pagos: [{ cuenta: 12921, monto: 10000 }], renglones: [], creada_en: new Date().toISOString(), gn_number: null, usuario: 'Sofi', email: null, paga_con: null }] }
    const facturarEnVentas = async () => {
      vi.mocked(leerVentasTurno).mockResolvedValueOnce(enErp as never)
      await act(async () => [...document.querySelectorAll('button.pos-tbtn')].find((b) => b.textContent?.trim() === 'Ventas')!.dispatchEvent(new MouseEvent('click', { bubbles: true })))
      await hastaQue(() => (document.body.textContent || '').includes('#31'))
      return [...document.querySelectorAll('button')].some((b) => b.textContent?.trim() === 'Facturar')
    }
    await montar(<CajaPOS />)
    expect(await facturarEnVentas()).toBe(true)
    act(() => raiz.unmount())
    document.body.innerHTML = ''
    const caja = document.createElement('div'); document.body.appendChild(caja); raiz = createRoot(caja)
    sesion.perfil = { ...sesion.perfil, name: 'Ana', email: 'ana@zattia.com' }
    const t = await montar(<CajaPOS />)
    expect(t).toContain('Vista previa')
    expect(await facturarEnVentas()).toBe(false)
  })

  it('la dueña de la caja ⛔ ve el cartel y tiene sus acciones', async () => {
    const t = await montar(<CajaPOS />)
    expect(t).not.toContain('Vista previa')
    expect(boton('Cerrar caja')).toBeTruthy()
  })

  it('🔑 se dibuja con la lectura LIVIANA del turno, sin esperar la entera (que lee GN: 1 a 10 s)', async () => {
    const { leerTurno } = await import('@/lib/caja/cliente')
    vi.mocked(leerTurno).mockImplementation((liviano?: boolean) => (liviano ? Promise.resolve({ turno, ultimos: [] }) : new Promise(() => {})) as never)
    try {
      const t = await montar(<CajaPOS />)
      expect(t).not.toContain('Abriendo la caja')
      expect(t).toContain('Cerrar caja')
      expect(vi.mocked(leerTurno)).toHaveBeenCalledWith(true)
    } finally {
      vi.mocked(leerTurno).mockImplementation(async () => ({ turno, ultimos: [] }) as never)
    }
  })

  it('🔴 la liviana que llega TARDE ⛔ pisa a la entera (que trae el resumen)', async () => {
    const { leerTurno } = await import('@/lib/caja/cliente')
    let soltar: (v: unknown) => void = () => {}
    vi.mocked(leerTurno).mockImplementation((liviano?: boolean) => (liviano ? new Promise((r) => (soltar = r)) : Promise.resolve({ turno: null, ultimos: [] })) as never)
    try {
      await montar(<CajaPOS />)
      await act(async () => soltar({ turno: TURNO, ultimos: [] }))
      expect(document.body.textContent).toContain('Vista previa: sin caja abierta, no se puede cobrar.')
    } finally {
      vi.mocked(leerTurno).mockImplementation(async () => ({ turno, ultimos: [] }) as never)
    }
  })

  it('🔑 «Volver» navega adentro de la app: ⛔ recarga el monitor entero', async () => {
    push.mockClear()
    await montar(<CajaPOS />)
    const a = document.querySelector('a[href="/caja"]') as HTMLAnchorElement
    const clic = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })
    act(() => void a.dispatchEvent(clic))
    expect(clic.defaultPrevented).toBe(true)
    expect(push).toHaveBeenCalledWith('/caja')
    // Con Ctrl/⌘ sigue siendo un link: otra pestaña, ⛔ el router.
    push.mockClear()
    const ctrl = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ctrlKey: true })
    act(() => void a.dispatchEvent(ctrl))
    expect(push).not.toHaveBeenCalled()
  })
})

describe('POS · promos (W5)', () => {
  it('🔑 la promo sale en el renglón con su nombre y baja el subtotal (2x1: $10.000 + $8.000 ⇒ $10.000)', async () => {
    const { leerConfig } = await import('@/lib/caja/cliente')
    const promo = { id: 'p1', nombre: '2x1 primavera', tipo: 'nxm', lleva: 2, paga: 1, alcance: { tipo: 'todo' }, desde: '2026-01-01', hasta: null, activa: true }
    vi.mocked(leerConfig).mockResolvedValueOnce({ reglas: { redondeo: 100, cuentas: {}, promos: [promo] }, politica_cambio: null } as never)
    const renglon = (id: number, precio: number) => ({ variante: { product_id: id, size_id: 1, product_name: `PRENDA ${id}`, size_name: 'M', sku: null, barcode: null }, stock: { local: 3, deposito: 0, fuente: 'vivo' }, cantidad: 1, precio, fueraDeTn: false, foto: null, rebaja: null })
    disco.set('caja:borrador:zattia', JSON.stringify({ id: 'b1', renglones: [renglon(1, 10000), renglon(2, 8000)], email: '' }))
    const t = await montar(<CajaPOS />)
    expect(t).toContain('2x1 primavera')
    expect(t).toMatch(/Subtotal\s*\$\s?10\.000/)
  })
})

describe('pestaña Caja', () => {
  it('«Abrir POS» sólo para la cuenta que abrió; se cobra en el POS, ⛔ acá', async () => {
    let t = await montar(<Caja />)
    expect(document.querySelector('a[href="/pos?marca=zattia"]')?.textContent).toBe('Abrir POS')
    expect(t).not.toContain('Escanear')
    expect(t).toContain('Contar billetes')
    act(() => raiz.unmount())

    sesion.perfil = { ...sesion.perfil, name: 'Ana', email: 'ana@zattia.com' }
    const caja = document.createElement('div')
    document.body.appendChild(caja)
    raiz = createRoot(caja)
    t = await montar(<Caja />)
    // La otra cuenta entra a MIRAR (Bruno 23-nov), ⛔ «Abrir POS».
    expect(document.querySelector('a[href="/pos?marca=zattia"]')?.textContent).toBe('Ver POS')
    expect(t).not.toContain('Abrir POS')
    expect(t).toContain('POS sólo para esa cuenta')
    // Cerrar la caja, sí: «desde los dos lados». Contar billetes, ⛔ (el servidor da 403).
    expect(t).toContain('Cerrar caja')
    expect(t).not.toContain('Contar billetes')
  })
})

describe('pestaña Caja · entrar sin abrir caja (Bruno 23-nov)', () => {
  it('🔑 sin caja abierta: «Abrir caja» y, al lado, «Ver POS» (la «Vista previa», Bruno 23-nov)', async () => {
    turno = null
    const t = await montar(<Caja />)
    expect(t).toContain('Abrir caja')
    expect(document.querySelector('a[href="/pos?marca=zattia"]')?.textContent).toBe('Ver POS')
    expect(t).not.toContain('Abrir POS')
  })
})

const boton = (texto: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === texto) as HTMLButtonElement
const borrador = () => JSON.parse(disco.get('caja:borrador:zattia') || 'null') as { id: string; renglones: unknown[]; enviado?: boolean }
const PRENDA = { variante: { product_id: 1, size_id: 1, product_name: 'PRENDA 1', size_name: 'M', sku: null, barcode: null }, stock: { local: 3, deposito: 0, fuente: 'vivo' }, cantidad: 1, precio: 10000, fueraDeTn: false, foto: null, rebaja: null }

describe('POS · auditoría 11-oct', () => {
  afterEach(async () => {
    const { leerConfig } = await import('@/lib/caja/cliente')
    vi.mocked(leerConfig).mockImplementation(async () => ({ reglas: { redondeo: 100, cuentas: {} }, politica_cambio: null }) as never)
  })
  it('🔑 A1: «Vaciar pedido» renueva el id sólo si con él ⛔ se mandó nada', async () => {
    vi.stubGlobal('confirm', () => true)
    disco.set('caja:borrador:zattia', JSON.stringify({ id: 'sin-mandar', renglones: [PRENDA], email: '' }))
    await montar(<CajaPOS />)
    await act(async () => boton('Vaciar pedido').click())
    expect(borrador().renglones).toEqual([])
    expect(borrador().id).not.toBe('sin-mandar')
  })

  it('🔴 A1: si ya se mandó (la respuesta pudo perderse), el id se QUEDA: el pedido nuevo da 409 y se ve cuál era', async () => {
    vi.stubGlobal('confirm', () => true)
    disco.set('caja:borrador:zattia', JSON.stringify({ id: 'mandada', renglones: [PRENDA], email: '', enviado: true }))
    await montar(<CajaPOS />)
    await act(async () => boton('Vaciar pedido').click())
    expect(borrador().renglones).toEqual([])
    expect(borrador().id).toBe('mandada')
  })

  it('🔴 11-dic: un borrador con el id de una venta que ESTA computadora ya cobró ⇒ al recargar nace otro id', async () => {
    disco.set('caja:cobradas:zattia', JSON.stringify(['8d68f07e-vieja']))
    disco.set('caja:borrador:zattia', JSON.stringify({ id: '8d68f07e-vieja', renglones: [PRENDA], email: '', enviado: true }))
    await montar(<CajaPOS />)
    expect(borrador().id).not.toBe('8d68f07e-vieja')
    expect(borrador().renglones).toHaveLength(1)
  })

  it('🔴 11-dic: otra pestaña cobró con este id ⇒ cobrar manda un id NUEVO (⛔ el 409 «ya se cobró la venta provisoria»)', async () => {
    const { leerConfig, confirmarVenta } = await import('@/lib/caja/cliente')
    const { REGLAS_INICIALES } = await import('@/lib/caja/core.core.js')
    vi.mocked(leerConfig).mockResolvedValue({ reglas: REGLAS_INICIALES, politica_cambio: null } as never)
    disco.set('caja:borrador:zattia', JSON.stringify({ id: 'b-otra-pestana', renglones: [PRENDA], email: '' }))
    await montar(<CajaPOS />)
    disco.set('caja:cobradas:zattia', JSON.stringify(['b-otra-pestana']))
    await act(async () => boton('Continuar al cobro Alt+C').click())
    const debito = [...document.querySelectorAll('button')].find((b) => b.textContent?.includes('Débito')) as HTMLButtonElement
    await act(async () => debito.click())
    const fin = [...document.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Finalizar venta')) as HTMLButtonElement
    vi.mocked(confirmarVenta).mockClear()
    await act(async () => fin.click())
    await act(async () => {})
    expect(vi.mocked(confirmarVenta)).toHaveBeenCalledTimes(1)
    const enviado = (vi.mocked(confirmarVenta).mock.calls[0] as unknown as [{ id: string }])[0]
    expect(enviado.id).not.toBe('b-otra-pestana')
    expect(borrador().id).toBe(enviado.id)
  })

  it('🔑 una venta cobrada queda anotada: su id ⛔ se vuelve a mandar', async () => {
    const { leerConfig, confirmarVenta } = await import('@/lib/caja/cliente')
    const { REGLAS_INICIALES } = await import('@/lib/caja/core.core.js')
    vi.mocked(leerConfig).mockResolvedValue({ reglas: REGLAS_INICIALES, politica_cambio: null } as never)
    vi.mocked(confirmarVenta).mockResolvedValueOnce({ venta: { id: 'b-cobrada', estado: 'en_erp', renglones: [], pagos: [], total: 10000, subtotal: 10000 } } as never)
    disco.set('caja:borrador:zattia', JSON.stringify({ id: 'b-cobrada', renglones: [PRENDA], email: '' }))
    await montar(<CajaPOS />)
    await act(async () => boton('Continuar al cobro Alt+C').click())
    const debito = [...document.querySelectorAll('button')].find((b) => b.textContent?.includes('Débito')) as HTMLButtonElement
    await act(async () => debito.click())
    const fin = [...document.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Finalizar venta')) as HTMLButtonElement
    await act(async () => fin.click())
    await act(async () => {})
    expect(JSON.parse(disco.get('caja:cobradas:zattia') || '[]')).toContain('b-cobrada')
    expect(borrador().id).not.toBe('b-cobrada')
  })

  it('B1: «Ventas del turno» está en la cabecera del POS', async () => {
    const t = await montar(<CajaPOS />)
    expect(t).toContain('Ventas')
  })
})

describe('Cerrar turno · auditoría A10', () => {
  const RESUMEN = { porCuenta: [], total: 0, ventas: 0, efectivo: { fondo: 50000, cobrado: 0, deEspera: 0, cobradoGN: 0, salidas: 0, esperado: 50000 }, cobrosGN: [], esperando: [], sinGN: [] }
  it('🔴 vacío ⇒ apagado; un $0 escrito ⇒ pide confirmación con los tres números y ⛔ cierra sin ella', async () => {
    const { cerrarTurno } = await import('@/lib/caja/cliente')
    const pregunta = vi.fn(() => false)
    vi.stubGlobal('confirm', pregunta)
    await montar(<CerrarTurnoModal turno={{ ...TURNO, resumen: RESUMEN } as never} billetes={[1000]} onCerrar={() => {}} onCerrado={() => {}} />)
    expect(boton('Cerrar caja').disabled).toBe(true)
    const aMano = document.querySelector('input[aria-label="Total a mano"]') as HTMLInputElement
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(aMano, '0')
      aMano.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(boton('Cerrar caja').disabled).toBe(false)
    await act(async () => boton('Cerrar caja').click())
    expect(pregunta).toHaveBeenCalledTimes(1)
    expect(String((pregunta.mock.calls[0] as unknown[])[0])).toContain('Cerrar caja')
    expect(cerrarTurno).not.toHaveBeenCalled()
    pregunta.mockReturnValue(true)
    await act(async () => boton('Cerrar caja').click())
    expect(cerrarTurno).toHaveBeenCalledWith('t1', 0, '', null, false)
  })
})

describe('POS · A6: la pantalla se pone al día sola (Bruno, 12-oct)', () => {
  it('🔑 abrir el cobro vuelve a leer la configuración (una Caja abierta desde ayer traía la de ayer)', async () => {
    const { leerConfig } = await import('@/lib/caja/cliente')
    disco.set('caja:borrador:zattia', JSON.stringify({ id: 'b-a6', renglones: [PRENDA], email: '' }))
    await montar(<CajaPOS />)
    const antes = vi.mocked(leerConfig).mock.calls.length
    await act(async () => boton('Continuar al cobro Alt+C').click())
    expect(vi.mocked(leerConfig).mock.calls.length).toBe(antes + 1)
  })

  it('🔴 el servidor la rebota y la config cambió ⇒ «ya se actualizó», el carrito y su id siguen', async () => {
    const { leerConfig, confirmarVenta } = await import('@/lib/caja/cliente')
    const { REGLAS_INICIALES } = await import('@/lib/caja/core.core.js')
    const vieja = { reglas: { ...REGLAS_INICIALES, transferenciaA: null }, politica_cambio: null }
    vi.mocked(leerConfig).mockResolvedValueOnce(vieja as never).mockResolvedValueOnce(vieja as never)
      .mockResolvedValueOnce({ ...vieja, reglas: { ...vieja.reglas, redondeo: 10 } } as never)
    disco.set('caja:borrador:zattia', JSON.stringify({ id: 'b-rebote', renglones: [PRENDA], email: '' }))
    await montar(<CajaPOS />)
    await act(async () => boton('Continuar al cobro Alt+C').click())
    const debito = [...document.querySelectorAll('button')].find((b) => b.textContent?.includes('Débito')) as HTMLButtonElement
    await act(async () => debito.click())
    const fin = [...document.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Finalizar venta')) as HTMLButtonElement
    expect(fin.disabled).toBe(false)
    await act(async () => fin.click())
    await act(async () => {})
    expect(vi.mocked(confirmarVenta)).toHaveBeenCalled()
    expect(document.body.textContent).toContain('ya se actualizó')
    expect(borrador().renglones).toHaveLength(1)
    expect(borrador().id).toBe('b-rebote')
  })
})

describe('POS · un ticket de cambio por regalo (Bruno, 19-dic)', () => {
  const cobrar = async (forma: string, estado: string) => {
    const { leerConfig, confirmarVenta } = await import('@/lib/caja/cliente')
    const { REGLAS_INICIALES } = await import('@/lib/caja/core.core.js')
    vi.mocked(leerConfig).mockResolvedValue({ reglas: { ...REGLAS_INICIALES, transferenciaA: REGLAS_INICIALES.medios.transferencia.opciones[0] }, politica_cambio: null } as never)
    const venta = { id: '0d6c1c2e-1111-4222-8333-944445555777', estado, erp_numero: 90, destino: 'erp', espera_monto: 30000, total: 30000, subtotal: 30000, creada_en: new Date().toISOString(), pagos: [],
      renglones: [{ product_id: 1, nombre: 'PRENDA 1', talle: 'M', cantidad: 2, precio: 10000, importe: 20000 }, { product_id: 2, nombre: 'PRENDA 2', talle: 'S', cantidad: 1, precio: 10000, importe: 10000 }] }
    vi.mocked(confirmarVenta).mockResolvedValueOnce({ venta } as never)
    const otra = { ...PRENDA, variante: { ...PRENDA.variante, product_id: 2, product_name: 'PRENDA 2', size_name: 'S' } }
    disco.set('caja:borrador:zattia', JSON.stringify({ id: `b-regalo-${forma}`, renglones: [{ ...PRENDA, cantidad: 2 }, otra], email: '' }))
    imprimirTicket.mockClear()
    await montar(<CajaPOS />)
    await act(async () => boton('Continuar al cobro Alt+C').click())
    expect(boton('Un ticket por producto')).toBeFalsy()
    await act(async () => boton('Regalo').click())
    await act(async () => boton('Un ticket por producto').click())
    await act(async () => ([...document.querySelectorAll('button')].find((b) => b.textContent?.startsWith(forma)) as HTMLButtonElement).click())
    const fin = [...document.querySelectorAll('button')].find((b) => /^(Finalizar venta|Validar transferencia)/.test(b.textContent ?? '')) as HTMLButtonElement
    await act(async () => fin.click())
    await act(async () => new Promise((r) => setTimeout(r, 10)))
    return venta
  }

  it('🔑 «Regalo» con 3 unidades: se reparten en el cobro y salen 3 tickets', async () => {
    await cobrar('Débito', 'en_erp')
    expect(imprimirTicket).toHaveBeenCalledWith(expect.objectContaining({ numero: 90 }), expect.any(Number), 'regalo', [1, 2, 3])
  })

  it('con transferencia ⛔ sale nada hasta que llega', async () => {
    await cobrar('Transferencia', 'esperando_pago')
    expect(imprimirTicket).not.toHaveBeenCalled()
  })

  it('🔑 la impresora de «Ventas»: PDF, Ticket o Ticket de regalo, y el de regalo se reparte', async () => {
    const venta = await cobrar('Débito', 'en_erp')
    const { leerVentasTurno } = await import('@/lib/caja/cliente')
    vi.mocked(leerVentasTurno).mockResolvedValueOnce({ ventas: [venta] } as never)
    imprimirTicket.mockClear(); imprimirSegun.mockClear()
    await act(async () => boton('Ventas').click())
    await act(async () => {})
    await act(async () => (document.querySelector('button[aria-label="Imprimir"]') as HTMLButtonElement).click())
    expect(document.body.textContent).toContain('Imprimir · Venta #90')
    expect(imprimirTicket).not.toHaveBeenCalled()
    const radios = [...document.querySelectorAll('input[type="radio"]')] as HTMLInputElement[]
    expect(radios.map((x) => x.parentElement?.textContent)).toEqual(['PDF', 'Ticket', 'Ticket de regalo'])
    expect(radios[1].checked).toBe(true)
    await act(async () => radios[2].click())
    await act(async () => boton('Un ticket por producto').click())
    await act(async () => boton('Imprimir 3 tickets').click())
    expect(imprimirSegun).toHaveBeenCalledWith('regalo', expect.objectContaining({ numero: 90 }), [1, 2, 3], 'venta-90.pdf')
  })

  it('«Ticket de cambio» de la última venta: con más de una unidad pregunta cuál va en cada uno', async () => {
    await cobrar('Débito', 'en_erp')
    imprimirTicket.mockClear()
    await act(async () => boton('Imprimir ticket de cambio').click())
    expect(imprimirTicket).not.toHaveBeenCalled()
    await act(async () => boton('Un ticket por producto').click())
    await act(async () => boton('Imprimir 3 tickets').click())
    expect(imprimirSegun).toHaveBeenCalledWith('regalo', expect.objectContaining({ numero: 90 }), [1, 2, 3], expect.any(String))
  })
})

describe('POS · paso «Validar transferencia» (Bruno, 12-oct)', () => {
  it('🔑 con transferencia el botón dice «Validar transferencia» (13-oct) y, guardada, el cobro pasa a validar con los últimos pagos', async () => {
    const { leerConfig, confirmarVenta } = await import('@/lib/caja/cliente')
    const { REGLAS_INICIALES } = await import('@/lib/caja/core.core.js')
    const conf = { reglas: { ...REGLAS_INICIALES, transferenciaA: REGLAS_INICIALES.medios.transferencia.opciones[0] }, politica_cambio: null }
    vi.mocked(leerConfig).mockResolvedValue(conf as never)
    const venta = { id: '0d6c1c2e-1111-4222-8333-944445555666', estado: 'esperando_pago', espera_monto: 9000, total: 9000, creada_en: new Date().toISOString(), renglones: [], pagos: [] }
    vi.mocked(confirmarVenta).mockResolvedValueOnce({ venta } as never)
    disco.set('caja:borrador:zattia', JSON.stringify({ id: 'b-transf', renglones: [PRENDA], email: '' }))
    await montar(<CajaPOS />)
    await act(async () => boton('Continuar al cobro Alt+C').click())
    const transf = [...document.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Transferencia')) as HTMLButtonElement
    await act(async () => transf.click())
    const fin = [...document.querySelectorAll('button')].find((b) => /^(Finalizar venta|Validar transferencia)/.test(b.textContent ?? '')) as HTMLButtonElement
    expect(fin.textContent).toMatch(/^Validar transferencia/)
    await act(async () => fin.click())
    await act(async () => new Promise((r) => setTimeout(r, 10)))
    const t = document.body.textContent || ''
    // Ventana nueva (Bruno 10/13-dic): «Esperando transferencia» y abajo, más sutil, la cuenta que se mira.
    expect(t).toContain('Esperando transferencia')
    expect(t).toContain('Cuenta · Areben Comercial')
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Seguir vendiendo')
    expect(t).toContain('Otro banco')
    expect(t).toContain('····8812')
    // 🔴 recién guardada: «Comprobante verificado» y «Cambiar cuenta» bloqueados los primeros 10 s; «Varios pagos» ⛔.
    const tile = (x: string) => [...document.querySelectorAll('[role="dialog"] button')].find((b) => b.textContent?.startsWith(x)) as HTMLButtonElement
    expect(tile('Comprobante verificado').disabled).toBe(true)
    expect(tile('Cambiar cuenta').disabled).toBe(true)
    expect(tile('Varios pagos').disabled).toBe(false)
    // «Seguir vendiendo» cierra el paso: la venta queda esperando en el cartel de arriba.
    await act(async () => boton('Seguir vendiendo').click())
    expect(document.querySelector('[role="dialog"]')).toBeNull()
  })
})

/** Espera a que la pantalla llegue (con la suite entera la máquina va lenta y 10 ms ⛔ alcanzan). */
async function hastaQue(cond: () => boolean, ms = 3000) {
  const fin = Date.now() + ms
  while (!cond() && Date.now() < fin) await act(async () => new Promise((r) => setTimeout(r, 20)))
}

describe('POS · la transferencia que ⛔ llega justa (Bruno, 12-oct, segunda tanda)', () => {
  const VENTA = { id: '0d6c1c2e-1111-4222-8333-944445555666', estado: 'esperando_pago', espera_monto: 13400, total: 13400, subtotal: 14900, creada_en: new Date(Date.now() - 60_000).toISOString(), renglones: [{ product_id: 1, size_id: 1, cantidad: 1, precio: 14900, nombre: 'PRENDA 1', talle: 'M' }], pagos: [{ cuenta: 13015, monto: 13400 }], email: null, usuario: 'Sofi' }
  const reciente = (id: string, monto: number, diferencia: number, coincide = false) => ({ id, monto, cuando: new Date().toISOString(), origen: 'mp', coincide, diferencia })

  it('🔑 «Varios pagos» (era «Completar con otro cobro»): agrega pagos, dice el pendiente y cobra con los dos', async () => {
    const { cruzarVenta, confirmarVarios } = await import('@/lib/caja/cliente')
    vi.mocked(cruzarVenta).mockResolvedValue({ venta: VENTA, cruce: { estado: 'esperando' }, recientes: [reciente('111', 13300, -100, true), reciente('222', 100, -13300)], cuentaMp: 'Areben Comercial' } as never)
    vi.mocked(confirmarVarios).mockResolvedValueOnce({ venta: { ...VENTA, estado: 'en_gn', gn_number: 30100 } } as never)
    const onLlego = vi.fn()
    await montar(<EsperaTransferencia venta={VENTA as never} reglas={null} onLlego={onLlego} onCambio={() => {}} />)
    await hastaQue(() => (document.body.textContent || '').includes('− $100'))
    // La tolerancia: el de $13.300 se marca «− $100», ⛔ «Coincide»; el de $100 ⛔ coincide.
    expect(document.body.textContent).toContain('− $100')
    expect(document.body.textContent).toContain('No coincide')
    await act(async () => boton('Varios pagos').click())
    const agregar = () => [...document.querySelectorAll('button')].filter((b) => b.textContent?.trim() === 'Agregar')
    await hastaQue(() => agregar().length === 2)
    expect(vi.mocked(cruzarVenta)).toHaveBeenLastCalledWith(VENTA.id, undefined, true)
    await act(async () => agregar()[0].click())
    expect(document.body.textContent).toContain('Pendiente $100')
    expect(boton('Cobrar').disabled).toBe(false) // $100 cae en la tolerancia
    await act(async () => agregar()[0].click())
    expect(document.body.textContent).toContain('Pendiente $0')
    await act(async () => boton('Cobrar').click())
    expect(vi.mocked(confirmarVarios)).toHaveBeenCalledWith(VENTA.id, ['111', '222'])
    expect(onLlego).toHaveBeenCalledWith(expect.objectContaining({ gn_number: 30100 }))
    expect(document.body.textContent).toContain('¡Listo! Venta cobrada')
  })

  /** Escribe en un input como lo haría la cajera (React escucha el `input`). */
  const escribir = async (el: HTMLInputElement, v: string) => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, v)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })

  it('🔑 «Cambiar cuenta»: la cuenta, la inicial de la encargada y el PIN; banco y nota opcionales', async () => {
    const { cruzarVenta, confirmarOtraCuenta } = await import('@/lib/caja/cliente')
    vi.mocked(cruzarVenta).mockResolvedValue({ venta: VENTA, cruce: { estado: 'esperando' }, recientes: [], cuentaMp: null } as never)
    vi.mocked(confirmarOtraCuenta).mockResolvedValueOnce({ venta: { ...VENTA, estado: 'en_gn' } } as never)
    const onLlego = vi.fn()
    const { REGLAS_INICIALES } = await import('@/lib/caja/core.core.js')
    await montar(<EsperaTransferencia venta={VENTA as never} reglas={REGLAS_INICIALES as never} onLlego={onLlego} onCambio={() => {}} />)
    await act(async () => boton('Cambiar cuenta').click())
    // Bruno 13-dic: Areben Comercial, Darío y Terceros (⛔ Bruno).
    expect(boton('Areben Comercial')).toBeTruthy()
    expect(boton('Terceros')).toBeTruthy()
    expect(boton('Bruno Arévalo')).toBeFalsy()
    expect(boton('Cobrar').disabled).toBe(true)
    await act(async () => boton('Darío Arévalo').click())
    await hastaQue(() => !!document.querySelector('button[aria-label="Josefina"]'))
    await act(async () => (document.querySelector('button[aria-label="Josefina"]') as HTMLButtonElement).click())
    expect(document.body.textContent).toContain('Josefina')
    expect(boton('Cobrar').disabled).toBe(true)
    await escribir(document.querySelector('input[type="password"]') as HTMLInputElement, '1234')
    expect(boton('Cobrar').disabled).toBe(false)
    await act(async () => boton('Cobrar').click())
    expect(vi.mocked(confirmarOtraCuenta)).toHaveBeenCalledWith(VENTA.id, { titular: 'dario', encargada: { persona: 'josefina', pin: '1234' }, nota: '', banco: '' })
    expect(onLlego).toHaveBeenCalled()
  })

  it('🔑 «Comprobante verificado»: con PIN y nota; el pago que elige la cajera viaja (era «Es éste»)', async () => {
    const { cruzarVenta, confirmarComprobante } = await import('@/lib/caja/cliente')
    vi.mocked(cruzarVenta).mockResolvedValue({ venta: VENTA, cruce: { estado: 'esperando' }, recientes: [reciente('333', 12000, -1400)], cuentaMp: 'Darío Arévalo' } as never)
    vi.mocked(confirmarComprobante).mockResolvedValueOnce({ venta: { ...VENTA, estado: 'en_gn' } } as never)
    const onLlego = vi.fn()
    await montar(<EsperaTransferencia venta={VENTA as never} reglas={null} onLlego={onLlego} onCambio={() => {}} />)
    await hastaQue(() => !!boton('Comprobante verificado'))
    await act(async () => boton('Comprobante verificado').click())
    await hastaQue(() => !!boton('Elegir'))
    await act(async () => boton('Elegir').click())
    // Con un pago elegido, ⛔ pide el N° de operación.
    expect(document.body.textContent).not.toContain('N° de operación')
    await hastaQue(() => !!document.querySelector('button[aria-label="Cami"]'))
    await act(async () => (document.querySelector('button[aria-label="Cami"]') as HTMLButtonElement).click())
    await escribir(document.querySelector('input[type="password"]') as HTMLInputElement, '4321')
    await escribir(document.querySelector('input[placeholder="Opcional"]') as HTMLInputElement, 'pagó $12.000')
    await act(async () => boton('Cobrar').click())
    expect(vi.mocked(confirmarComprobante)).toHaveBeenCalledWith(VENTA.id, { encargada: { persona: 'cami', pin: '4321' }, nota: 'pagó $12.000', operacion: '', pago: '333' })
    expect(onLlego).toHaveBeenCalled()
  })

  it('🔑 «Cambiar forma de pago» en el POS: cancela con motivo y las prendas vuelven al carrito', async () => {
    const { cruzarVenta, cancelarVenta, elegirVariante, leerPendientes } = await import('@/lib/caja/cliente')
    vi.mocked(cruzarVenta).mockResolvedValue({ venta: VENTA, cruce: { estado: 'esperando' }, recientes: [], cuentaMp: null } as never)
    vi.mocked(leerPendientes).mockResolvedValue({ ventas: [VENTA] } as never)
    vi.mocked(elegirVariante).mockResolvedValue({ variante: PRENDA.variante, stock: PRENDA.stock } as never)
    vi.mocked(cancelarVenta).mockResolvedValue({ venta: { ...VENTA, estado: 'cancelada' } } as never)
    await montar(<CajaPOS />)
    // Mientras se sigue vendiendo la venta es una línea arriba; «Ver venta» abre la ventana (13-dic).
    await hastaQue(() => !!boton('Ver venta'))
    expect(document.body.textContent).toContain('Esperando transferencia')
    await act(async () => boton('Ver venta').click())
    await hastaQue(() => !!boton('Cambiar forma de pago'))
    await act(async () => boton('Cambiar forma de pago').click())
    await act(async () => new Promise((r) => setTimeout(r, 10)))
    await hastaQue(() => vi.mocked(cancelarVenta).mock.calls.length > 0)
    expect(vi.mocked(cancelarVenta)).toHaveBeenCalledWith(VENTA.id, 'cambio_pago')
    expect(borrador().renglones).toHaveLength(1)
    expect(document.body.textContent).toContain('sus productos volvieron al carrito')
    vi.mocked(leerPendientes).mockResolvedValue({ ventas: [] } as never)
  })

  it('🔴 con otra venta en el carrito ⛔ cambia: lo dice y la venta sigue esperando', async () => {
    const { cruzarVenta, cancelarVenta, leerPendientes } = await import('@/lib/caja/cliente')
    vi.mocked(cancelarVenta).mockClear()
    // La consulta a MP llega DESPUÉS del clic (como en el CI, lento): ⛔ tiene que borrar el error de la acción.
    vi.mocked(cruzarVenta).mockImplementation(() => new Promise((r) => setTimeout(() => r({ venta: VENTA, cruce: { estado: 'esperando' }, recientes: [], cuentaMp: null } as never), 300)))
    vi.mocked(leerPendientes).mockResolvedValue({ ventas: [VENTA] } as never)
    disco.set('caja:borrador:zattia', JSON.stringify({ id: 'b-otra', renglones: [PRENDA], email: '' }))
    await montar(<CajaPOS />)
    // El carrito guardado se lee aparte: hasta que llega, el carrito está vacío.
    await hastaQue(() => !!boton('Ver venta') && (document.body.textContent || '').includes('PRENDA 1'))
    await act(async () => boton('Ver venta').click())
    await hastaQue(() => !!boton('Cambiar forma de pago'))
    await act(async () => boton('Cambiar forma de pago').click())
    await hastaQue(() => (document.body.textContent || '').includes('Hay otra venta en el carrito'))
    await act(async () => new Promise((r) => setTimeout(r, 400)))
    expect(document.body.textContent).toContain('Hay otra venta en el carrito')
    expect(vi.mocked(cancelarVenta)).not.toHaveBeenCalled()
    vi.mocked(leerPendientes).mockResolvedValue({ ventas: [] } as never)
  })
})

describe('Ventas de la caja (Bruno, 12-oct)', () => {
  const v = (id: string, extra: Record<string, unknown>) => ({ id, estado: 'en_gn', total: 10000, subtotal: 10000, pagos: [{ cuenta: 12921, monto: 10000 }], renglones: [{ product_id: 1, size_id: 1, cantidad: 2, precio: 5000, nombre: 'TOP AIXA', talle: 'S' }], creada_en: new Date().toISOString(), gn_number: null, usuario: 'Sofi', email: null, paga_con: null, ...extra })
  it('🔑 impresora, las provisorias en su sección de abajo, y el ojo abre el resumen', async () => {
    const { leerVentasTurno } = await import('@/lib/caja/cliente')
    vi.mocked(leerVentasTurno).mockResolvedValueOnce({ ventas: [
      v('a0000000-0000-4000-8000-000000000001', { estado: 'esperando_pago' }),
      v('a0000000-0000-4000-8000-000000000002', { gn_number: 30100, mp_cruce: 'otra_cuenta', confirmacion: { por: 'Sofi', en: '', titular: 'Darío Arévalo', banco: 'Galicia' } }),
    ] } as never)
    const reimprimir = vi.fn()
    await montar(<VentasDelTurno nombreCuenta={() => 'Efectivo'} onImprimir={reimprimir} onCerrar={() => {}} />)
    await hastaQue(() => (document.body.textContent || '').includes('#30100'))
    const t = document.body.textContent || ''
    expect(t.indexOf('#30100')).toBeLessThan(t.indexOf('Provisorias (1)'))
    expect(t).toContain('transferencia a Darío Arévalo (Galicia)')
    // Las provisorias arrancan plegadas: la que espera ⛔ se ve hasta abrirlas, y quedan abiertas.
    expect(document.querySelectorAll('button[aria-label="Ver la venta"]')).toHaveLength(1)
    await act(async () => [...document.querySelectorAll('button[aria-expanded]')].find((b) => b.textContent?.includes('Provisorias (1)'))!.dispatchEvent(new MouseEvent('click', { bubbles: true })))
    expect(document.querySelectorAll('button[aria-label="Ver la venta"]')).toHaveLength(2)
    expect(disco.get('caja:ventas:provisorias-abiertas')).toBe('1')
    // La impresora sólo en la que tiene ticket (la que espera ⛔).
    const imp = document.querySelectorAll('button[aria-label="Imprimir"]')
    expect(imp).toHaveLength(1)
    await act(async () => (imp[0] as HTMLButtonElement).click())
    expect(reimprimir).toHaveBeenCalledWith(expect.objectContaining({ gn_number: 30100 }))
    await act(async () => (document.querySelectorAll('button[aria-label="Ver la venta"]')[0] as HTMLButtonElement).click())
    const r = document.body.textContent || ''
    expect(r).toContain('2 × TOP AIXA')
    expect(r).toContain('Cobró: Sofi')
    expect(r).not.toContain('Provisorias (1)')
  })

  it('🔑 la venta de Areben Gestión (Stunned) va en la lista con SU número y «En Areben Gestión», ⛔ en Provisorias (prueba del corte, 28-oct)', async () => {
    const { leerVentasTurno } = await import('@/lib/caja/cliente')
    vi.mocked(leerVentasTurno).mockResolvedValueOnce({ ventas: [
      v('a0000000-0000-4000-8000-000000000003', { estado: 'en_erp', destino: 'erp', erp_numero: 25 }),
      v('a0000000-0000-4000-8000-000000000004', { gn_number: 31027 }),
    ] } as never)
    await montar(<VentasDelTurno nombreCuenta={() => 'Efectivo'} onImprimir={() => {}} onCerrar={() => {}} />)
    await hastaQue(() => (document.body.textContent || '').includes('#31027'))
    const t = document.body.textContent || ''
    expect(t).toContain('#25')
    expect(t).toContain('En Areben Gestión')
    expect(t).not.toContain('Provisorias')
  })
})

describe('POS · la oferta en varios pagos (Bruno, 13-oct)', () => {
  const escribir = (el: HTMLInputElement | HTMLSelectElement, v: string) => {
    const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, v)
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
  }

  it('🔑 «Varios pagos» ⛔ se traba: la oferta se parte entre efectivo y transferencia, y el resto aparte', async () => {
    const { leerConfig, confirmarVenta } = await import('@/lib/caja/cliente')
    const { REGLAS_INICIALES } = await import('@/lib/caja/core.core.js')
    const conf = { reglas: { ...REGLAS_INICIALES, transferenciaA: REGLAS_INICIALES.medios.transferencia.opciones[0], feriaProductos: [{ id: 1, nombre: 'PRENDA 1' }] }, politica_cambio: null }
    vi.mocked(leerConfig).mockResolvedValue(conf as never)
    vi.mocked(confirmarVenta).mockClear()
    const comun = { ...PRENDA, variante: { ...PRENDA.variante, product_id: 2, product_name: 'PRENDA 2' }, precio: 20000 }
    disco.set('caja:borrador:zattia', JSON.stringify({ id: 'b-oferta', renglones: [{ ...PRENDA, cantidad: 2 }, comun], email: '' }))
    await montar(<CajaPOS />)
    await act(async () => boton('Continuar al cobro Alt+C').click())
    const varios = boton('Varios pagos')
    expect(varios.disabled).toBe(false)
    await act(async () => varios.click())
    const t = document.body.textContent || ''
    expect(t).toContain('La oferta')
    expect(t).toContain('El resto')
    expect(t).toContain('Lo que no está en oferta se paga con cualquier forma de pago')
    // La oferta: sólo las formas de pago que la cobran aparte.
    const selects = [...document.querySelectorAll('select')].filter((s) => /Forma de pago \d/.test(s.getAttribute('aria-label') ?? '')) as HTMLSelectElement[]
    expect(selects).toHaveLength(3)
    expect([...selects[0].options].map((o) => o.value).filter(Boolean)).toEqual(['efectivo', 'transferencia'])
    await act(async () => escribir(selects[0], 'efectivo'))
    await act(async () => escribir(document.querySelector('input[aria-label="Lo que paga con el pago 1"]') as HTMLInputElement, '6000'))
    await act(async () => escribir(selects[1], 'transferencia'))
    // El resto: todas (el crédito son dos tarjetas, Darío 29-dic), aunque débito y crédito ⛔ acepten oferta (Bruno, 13-oct).
    expect([...selects[2].options].map((o) => o.value).filter(Boolean)).toEqual(['efectivo', 'transferencia', 'debito', 'credito', 'credito_otra'])
    await act(async () => escribir(selects[2], 'debito'))
    const fin = [...document.querySelectorAll('button')].find((b) => /^(Finalizar venta|Validar transferencia)/.test(b.textContent ?? '')) as HTMLButtonElement
    expect(fin.disabled).toBe(false)
    await act(async () => fin.click())
    await act(async () => {})
    const pedido = vi.mocked(confirmarVenta).mock.calls[0][0] as unknown as { pagos: { cuenta: number; base?: number }[] }
    const m = REGLAS_INICIALES.medios
    expect(pedido.pagos).toEqual([
      { cuenta: m.efectivo.feria, base: 6000 },
      { cuenta: m.transferencia.feria, base: 14000 },
      { cuenta: m.debito.normal },
    ])
  })
  it('🔴 con efectivo + transferencia el botón dice lo que se TRANSFIERE, ⛔ el total (reporte #e4f7f7f5, venta 33471)', async () => {
    const { leerConfig } = await import('@/lib/caja/cliente')
    const { REGLAS_INICIALES } = await import('@/lib/caja/core.core.js')
    vi.mocked(leerConfig).mockResolvedValue({ reglas: { ...REGLAS_INICIALES, transferenciaA: REGLAS_INICIALES.medios.transferencia.opciones[0] }, politica_cambio: null } as never)
    disco.set('caja:borrador:zattia', JSON.stringify({ id: 'b-partida', renglones: [{ ...PRENDA, precio: 93480 }], email: '' }))
    await montar(<CajaPOS />)
    await act(async () => boton('Continuar al cobro Alt+C').click())
    const fin = () => [...document.querySelectorAll('button')].find((b) => /^(Finalizar venta|Validar transferencia)/.test(b.textContent ?? ''))!.textContent!.replace(/\s+/g, ' ')
    await act(async () => boton('Varios pagos').click())
    const selects = () => [...document.querySelectorAll('select')].filter((s) => /Forma de pago \d/.test(s.getAttribute('aria-label') ?? '')) as HTMLSelectElement[]
    await act(async () => escribir(selects()[0], 'efectivo'))
    await act(async () => escribir(document.querySelector('input[aria-label="Lo que paga con el pago 1"]') as HTMLInputElement, '55000'))
    await act(async () => escribir(selects()[1], 'transferencia'))
    expect(fin()).toMatch(/^Validar transferencia \$ ?25\.900$/)
    // Sin transferencia, el total de siempre.
    await act(async () => escribir(selects()[1], 'debito'))
    expect(fin()).toMatch(/^Finalizar venta \$ ?80\.900$/)
  })
})

describe('POS · «Exhibido» y «Pendiente de exhibición» (Bruno, 26-dic)', () => {
  const P = { product_id: 1, size_id: 1, sku: 'RFA-1', barcode: '779001', nombre: 'PRENDA 1', talle: 'M', local: 2 }
  const pedidos: { action: string; [k: string]: unknown }[] = []
  let habilitado = true, pendientes = [P]
  const antes = globalThis.fetch
  beforeEach(() => {
    pedidos.length = 0; habilitado = true; pendientes = [P]
    vi.stubGlobal('fetch', vi.fn(async (url: string, o?: RequestInit) => {
      const u = new URL(String(url), 'https://x.test'), b = o?.body ? JSON.parse(String(o.body)) : null
      const action = String(b?.action ?? u.searchParams.get('action') ?? '')
      if (action.startsWith('exhibicion')) pedidos.push({ action, q: u.searchParams.get('q'), ...b })
      const cuerpo = action === 'exhibicion-buscar' ? { exacto: true, productos: [{ ...P, product_id: 2, nombre: 'PRENDA 2' }] }
        : action === 'exhibicion-cerrar' ? { habilitado, pendientes: [], exhibido: { nombre: P.nombre, talle: P.talle } }
        : action === 'exhibicion-agregar' ? { habilitado, pendientes: [P, { ...P, product_id: 2, nombre: 'PRENDA 2' }] }
        : action === 'exhibicion' ? { habilitado, pendientes } : {}
      return { ok: true, status: 200, json: async () => cuerpo, headers: new Headers() } as unknown as Response
    }))
    disco.set('caja:borrador:zattia', JSON.stringify({ id: 'b-exh', renglones: [PRENDA], email: '' }))
  })
  afterEach(() => { vi.stubGlobal('fetch', antes) })
  const escribir = (el: HTMLInputElement, v: string) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, v)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  }
  const linea = () => [...document.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Pendiente de exhibición'))
  const enter = async (label: string, texto: string) => {
    const c = document.querySelector(`[role="dialog"] input[aria-label="${label}"]`) as HTMLInputElement
    await act(async () => escribir(c, texto))
    await act(async () => { c.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })) })
    await act(async () => {})
  }

  it('el botón marca el renglón y queda en el pedido; otra vez, se desmarca', async () => {
    await montar(<CajaPOS />)
    await act(async () => boton('Exhibido').click())
    expect(boton('Exhibido').getAttribute('aria-pressed')).toBe('true')
    expect(borrador().renglones[0]).toMatchObject({ exhibido: true })
    await act(async () => boton('Exhibido').click())
    expect(boton('Exhibido').getAttribute('aria-pressed')).toBe('false')
  })
  it('🔴 sin la migración ⛔ se ve nada', async () => {
    habilitado = false
    await montar(<CajaPOS />)
    expect(boton('Exhibido')).toBeFalsy(); expect(linea()).toBeFalsy()
  })
  it('🔑 Alt+I abre «Impresión rápida» y Escape la cierra; ⛔ con otra ventana delante (Darío, 29-dic)', async () => {
    const tecla = (o: KeyboardEventInit) => act(async () => { document.body.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ...o })) })
    const rapida = () => document.querySelector('input[aria-label="Escanear o buscar por nombre y talle"]')
    await montar(<CajaPOS />)
    await tecla({ altKey: true, code: 'KeyI' })
    expect(rapida()).toBeTruthy()
    await tecla({ key: 'Escape' })
    expect(rapida()).toBeFalsy()
    expect(borrador().renglones).toHaveLength(1)
    await act(async () => linea()!.click())
    await tecla({ altKey: true, code: 'KeyI' })
    expect(rapida()).toBeFalsy()
  })
  it('⛔ en Stunned ni en una bikini', async () => {
    disco.set('caja:borrador:zattia', JSON.stringify({ id: 'b-exh', renglones: [{ ...PRENDA, variante: { ...PRENDA.variante, sku: 'STU-REM-1' } }], email: '' }))
    await montar(<CajaPOS />)
    expect(linea()).toBeTruthy(); expect(boton('Exhibido')).toBeFalsy()
  })
  it('🔑 en la ventana el lector cierra el pendiente y ⛔ suma a la venta', async () => {
    await montar(<CajaPOS />)
    expect(linea()!.textContent).toContain('1')
    await act(async () => linea()!.click())
    await enter('Escanear el que se exhibe', '779001')
    expect(pedidos.at(-1)).toMatchObject({ action: 'exhibicion-cerrar', codigo: '779001' })
    expect(document.body.textContent).toContain('Exhibido: PRENDA 1 · M')
    expect(document.body.textContent).toContain('Sin productos pendientes de exhibición.')
    expect(borrador().renglones).toHaveLength(1)
  })
  it('«Agregar productos»: el código de uno solo se agrega solo', async () => {
    await montar(<CajaPOS />)
    await act(async () => linea()!.click())
    await act(async () => boton('Agregar productos').click())
    await enter('Código de barras, SKU o nombre y talle', '779002')
    await act(async () => { await vi.waitFor(() => expect(pedidos.at(-1)).toMatchObject({ action: 'exhibicion-agregar', product_id: 2, size_id: 1 })) })
    await act(async () => {})
    expect(document.body.textContent).toContain('Agregado: PRENDA 2 · M')
  })
  it('🔴 si ⛔ se pudo leer la campaña de las etiquetas, ⛔ se imprime y lo dice', async () => {
    await montar(<CajaPOS />)
    await act(async () => linea()!.click())
    await act(async () => {})
    await act(async () => (document.querySelector('button[title="Imprimir etiqueta de precio"]') as HTMLButtonElement).click())
    expect(document.body.textContent).toContain('No se imprime hasta resolverlo.')
  })
})
