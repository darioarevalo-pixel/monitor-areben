// El armado de Reposición con el lector: lo puro (`armado.core.js`, `armado.ts`) y el handler que
// hace la transferencia en Gestión Nube (`api/_repo-armado.js`).
//
// 🔴 Lo que más importa acá es que **la transferencia no salga dos veces** y que **sólo lleve lo
// escaneado, nunca más de lo pedido**: mueve stock real en GN.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { cambiarCantidades, cierraSinEscanear, itemsTransferencia, sanearEscaneos, sanearPedido, sumarDeMas } from '@/lib/reposicion/armado.core.js'
import { estadoRenglon, frase, leerCodigo, masNoEncontradas, noEncontradas, type Armado, type LineaPedido } from '@/lib/reposicion/armado'

const L = (x: Partial<LineaPedido>): LineaPedido => ({ vid: '1_1', pid: '1', sid: '1', sku: 'RTO-1-NG', barcode: '779001', name: 'TOP ZOE', size: 'S', cant: 2, exhibir: false, ...x })

describe('lo puro', () => {
  it('sanea el pedido: un renglón por variante, sin cantidades raras', () => {
    const p = sanearPedido([
      { pid: '1', sid: '1', cant: 2, name: 'A' },
      { pid: '1', sid: '1', cant: 1, name: 'A' },
      { pid: '2', sid: '1', cant: 0 },
      { pid: '', sid: '1', cant: 3 },
      { pid: '3', sid: '9', cant: 5000, exhibir: 'sí' },
    ])
    expect(p.map((l: LineaPedido) => [l.vid, l.cant, l.exhibir])).toEqual([
      ['1_1', 3, false],
      ['3_9', 999, false],
    ])
  })

  it('🔴 lo escaneado se corta en lo pedido y sólo de variantes pedidas', () => {
    const pedido = [L({ vid: '1_1', cant: 2 }), L({ vid: '2_1', pid: '2', cant: 1 })]
    expect(sanearEscaneos({ '1_1': 5, '2_1': 1, '9_9': 4 }, pedido)).toEqual({ '1_1': 2, '2_1': 1 })
  })

  it('la transferencia va por producto y talle, sin lo que quedó en 0', () => {
    const pedido = [L({ vid: '10_3', pid: '10', sid: '3' }), L({ vid: '11_3', pid: '11', sid: '3' })]
    expect(itemsTransferencia(pedido, { '10_3': 2 })).toEqual([{ vid: '10_3', item: { product_id: 10, size_id: 3, quantity: 2 } }])
  })

  it('suma, avisa la primera para exhibir y frena lo que sobra', () => {
    const pedido = [L({ exhibir: true })]
    const a = leerCodigo(pedido, {}, '779001', [])
    expect(a).toMatchObject({ tipo: 'suma', n: 1, faltan: 1, exhibir: true })
    expect(frase(a as Extract<typeof a, { tipo: 'suma' }>)).toBe('Para exhibir')
    const b = leerCodigo(pedido, { '1_1': 1 }, '779001', [])
    expect(b).toMatchObject({ tipo: 'suma', n: 2, faltan: 0, exhibir: false })
    // La segunda ya no habla: sólo el pitido (Darío, 12-oct-2026).
    expect(frase(b as Extract<typeof b, { tipo: 'suma' }>)).toBeUndefined()
    expect(leerCodigo(pedido, { '1_1': 2 }, '779001', []).tipo).toBe('sobra')
  })

  it('alerta «Pedido»: las primeras van a la bolsa y después sigue como siempre (1-nov)', () => {
    const pedido = [L({ exhibir: true, cant: 3, paraPedido: 1 })]
    const a = leerCodigo(pedido, {}, '779001', [])
    expect(a).toMatchObject({ tipo: 'suma', n: 1, pedido: true, exhibir: false })
    expect(frase(a as Extract<typeof a, { tipo: 'suma' }>)).toBe('Pedido')
    const b = leerCodigo(pedido, { '1_1': 1 }, '779001', [])
    expect(b).toMatchObject({ tipo: 'suma', n: 2, pedido: false, exhibir: true })
    expect(frase(b as Extract<typeof b, { tipo: 'suma' }>)).toBe('Para exhibir')
    expect(leerCodigo(pedido, { '1_1': 2 }, '779001', [])).toMatchObject({ pedido: false, exhibir: false })
  })

  it('🩱 bikini nueva (alarma + exhibir): la primera del perchero va para exhibir con etiquetas, las demás con alarma y sin precio', () => {
    const pedido = [L({ soloAlarma: true, exhibir: true, cant: 3 })]
    expect(leerCodigo(pedido, {}, '779001', [])).toMatchObject({ exhibir: true, soloAlarma: false })
    expect(leerCodigo(pedido, { '1_1': 1 }, '779001', [])).toMatchObject({ exhibir: false, soloAlarma: true })
    expect(leerCodigo(pedido, { '1_1': 2 }, '779001', [])).toMatchObject({ exhibir: false, soloAlarma: true })
  })

  it('la prenda de un pedido no sale con alarma, las del perchero sí', () => {
    const pedido = [L({ soloAlarma: true, cant: 2, paraPedido: 1 })]
    expect(leerCodigo(pedido, {}, '779001', [])).toMatchObject({ pedido: true, soloAlarma: false })
    expect(leerCodigo(pedido, { '1_1': 1 }, '779001', [])).toMatchObject({ pedido: false, soloAlarma: true })
  })

  it('el servidor conserva cuántas son para pedido y no deja pasarse de lo pedido', () => {
    const base = { pid: '1', sid: '1', name: 'TOP', size: 'S' }
    expect(sanearPedido([{ ...base, cant: 2, paraPedido: 1 }])[0].paraPedido).toBe(1)
    expect(sanearPedido([{ ...base, cant: 2, paraPedido: 9 }])[0].paraPedido).toBe(2)
    expect(sanearPedido([{ ...base, cant: 2 }])[0].paraPedido).toBeUndefined()
    // Los números de pedido: uno por unidad o ninguno, y viajan congelados en la preparación.
    expect(sanearPedido([{ ...base, cant: 2, paraPedido: 2, nros: [7758, '7764'] }])[0].nros).toEqual([7758, 7764])
    expect(sanearPedido([{ ...base, cant: 2, paraPedido: 2, nros: [7758] }])[0].nros).toBeUndefined()
    expect(sanearPedido([{ ...base, cant: 2, nros: [7758] }])[0].nros).toBeUndefined()
  })

  it('lo que no se pidió se nombra, y lo desconocido se dice', () => {
    const inv = [{ pid: '9', sid: '2', barcode: '555', sku: 'X', name: 'BODY LIA', size: 'M' }]
    expect(leerCodigo([L({})], {}, '555', inv)).toEqual({ tipo: 'no-pedida', nombre: 'BODY LIA M', prenda: { pid: '9', sid: '2', barcode: '555', sku: 'X', name: 'BODY LIA', size: 'M' } })
    expect(leerCodigo([L({})], {}, '000', inv).tipo).toBe('desconocido')
  })

  // 🔑 Bruno 30-nov: «si quieren transferirlo igual … que pueda hacerlo y que cargue su pin».
  describe('de más con el PIN de la encargada (sumarDeMas)', () => {
    it('lo que sobra: el renglón sube 1, la prenda se puede escanear y queda quién autorizó', () => {
      const pedido = sanearPedido([L({ cant: 2 })])
      expect(leerCodigo(pedido, { '1_1': 2 }, '779001', []).tipo).toBe('sobra')
      const nuevo = sumarDeMas(pedido, pedido[0], 'ana')!
      expect(nuevo[0]).toMatchObject({ cant: 3, deMas: 1, autorizo: ['ana'] })
      expect(leerCodigo(nuevo, { '1_1': 2 }, '779001', [])).toMatchObject({ tipo: 'suma', n: 3 })
      expect(sumarDeMas(nuevo, pedido[0], 'sofi')![0]).toMatchObject({ cant: 4, deMas: 2, autorizo: ['ana', 'sofi'] })
    })
    it('lo que no estaba pedido entra con 1, sin «para exhibir» ni alarma', () => {
      const pedido = sanearPedido([L({})])
      const nuevo = sumarDeMas(pedido, { pid: '9', sid: '2', barcode: '555', sku: 'X', name: 'BODY LIA', size: 'M' }, 'ana')!
      expect(nuevo).toHaveLength(2)
      expect(nuevo[1]).toMatchObject({ vid: '9_2', cant: 1, deMas: 1, autorizo: ['ana'], exhibir: false, soloAlarma: false })
      expect(leerCodigo(nuevo, {}, '555', [])).toMatchObject({ tipo: 'suma', n: 1 })
    })
    it('sin prenda o sin quién autoriza, no suma', () => {
      expect(sumarDeMas([], { pid: '', sid: '2' }, 'ana')).toBeNull()
      expect(sumarDeMas([], { pid: '9', sid: '2' }, '')).toBeNull()
    })
    it('cambiar cantidades después conserva quién autorizó', () => {
      const nuevo = sumarDeMas(sanearPedido([L({ cant: 1 })]), { pid: '1', sid: '1' }, 'ana')!
      expect(cambiarCantidades(nuevo, [], {}, {}).pedido[0]).toMatchObject({ deMas: 1, autorizo: ['ana'] })
    })
  })

  it('por SKU también engancha (con o sin guiones)', () => {
    expect(leerCodigo([L({})], {}, 'rto1ng', []).tipo).toBe('suma')
  })
})

describe('historial', () => {
  const arm = (x: Partial<Armado>): Armado => ({ id: 'a', linea: 'zattia', sentido: 'llevar', fecha: '2026-10-13', persona: 'lorena', estado: 'transferido', pedido: [], escaneos: {}, faltantes: {}, transfer: null, error: null, creado_en: '', actualizado_en: '', cerrado_en: null, ...x })
  const p = [L({ vid: '1_1', cant: 3 }), L({ vid: '2_1', name: 'BODY LIA', cant: 2 }), L({ vid: '3_1', cant: 1 })]

  it('resultado por renglón y unidades no encontradas', () => {
    const a = arm({ pedido: p, escaneos: { '1_1': 3, '2_1': 1 }, faltantes: { '2_1': 'no-estaba', '3_1': 'despues' } })
    expect(p.map((l) => estadoRenglon(a, l))).toEqual(['completa', 'no-estaba', 'despues'])
    expect(noEncontradas(a)).toBe(1)
  })

  it('lo que más veces no se encontró, sólo de armados transferidos', () => {
    const a1 = arm({ pedido: p, faltantes: { '2_1': 'no-estaba' } })
    const a2 = arm({ pedido: p, faltantes: { '2_1': 'rechazada', '3_1': 'no-estaba' } })
    const a3 = arm({ pedido: p, estado: 'en_curso', faltantes: { '3_1': 'no-estaba' } })
    expect(masNoEncontradas([a1, a2, a3]).map((x) => [x.vid, x.veces, x.unidades])).toEqual([
      ['2_1', 2, 4],
      ['3_1', 1, 1],
    ])
  })

  it('con las alertas vivas, sólo las que siguen sin encontrarse (Bruno 12-dic-2026)', () => {
    const a1 = arm({ pedido: p, faltantes: { '2_1': 'no-estaba', '3_1': 'no-estaba' } })
    expect(masNoEncontradas([a1], 10, { '3_1': { veces: 1 } }).map((x) => x.vid)).toEqual(['3_1'])
    expect(masNoEncontradas([a1], 10, {})).toEqual([])
  })
})

// ─── El handler ────────────────────────────────────────────────────────────────────────────────

type Fila = Record<string, unknown>
const tabla: Fila[] = []

function consulta() {
  const filtros: ((f: Fila) => boolean)[] = []
  let cambios: Fila | null = null
  const filas = () => tabla.filter((f) => filtros.every((p) => p(f)))
  const resolver = () => {
    if (cambios) {
      const tocadas = filas()
      for (const f of tocadas) Object.assign(f, cambios)
      return { data: tocadas.map((f) => ({ id: f.id })), error: null }
    }
    return { data: filas(), error: null }
  }
  const q: Record<string, unknown> = {}
  q.select = () => q
  q.order = () => q
  q.limit = () => q
  q.eq = (c: string, v: unknown) => (filtros.push((f) => f[c] === v), q)
  q.neq = (c: string, v: unknown) => (filtros.push((f) => f[c] !== v), q)
  q.in = (c: string, vs: unknown[]) => (filtros.push((f) => vs.includes(f[c])), q)
  // Sólo la forma que usa el handler: `.not('estado', 'in', '(a,b)')`.
  q.not = (c: string, _op: string, v: string) => (filtros.push((f) => !String(v).replace(/[()]/g, '').split(',').includes(String(f[c]))), q)
  q.maybeSingle = async () => ({ data: filas()[0] ?? null, error: null })
  q.update = (c: Fila) => ((cambios = c), q)
  q.insert = async (f: Fila) => (tabla.push({ ...f }), { error: null })
  q.then = (ok: (v: unknown) => unknown) => ok(resolver())
  return q
}
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ from: () => consulta() }) }))
// `erp_corte` y el documento del motor: la base ⛔ está en estos tests.
const corte = vi.hoisted(() => ({ cortes: {} as Record<string, string>, falla: false, documentos: [] as Record<string, unknown>[] }))
vi.mock('../api/_caja-corte.js', () => ({ cortesDeCaja: async () => { if (corte.falla) throw new Error('la base no contesta'); return corte.cortes } }))
// El PIN de la encargada: la base del motor ⛔ está en estos tests.
const pin = vi.hoisted(() => ({ llamadas: [] as Record<string, unknown>[], bueno: '1234' }))
vi.mock('../api/_erp-pin.js', () => ({
  autorizarConPin: async (p: { marca: string; persona: string; pin: string }) => {
    pin.llamadas.push(p)
    return p.pin === pin.bueno ? { autoriza: { usuario: p.persona, motivo: 'pin_encargada' } } : { status: 409, error: 'PIN incorrecto' }
  },
}))
vi.mock('../api/_repo-documento.js', async (original) => ({
  ...(await original<typeof import('../api/_repo-documento.js')>()),
  documentarTanda: async () => ({ ok: true }),
  transferirEnErp: async (p: Record<string, unknown>) => { corte.documentos.push(p); return { ok: true, numero: 7, unidades: 1, avisos: [] } },
}))

const LORENA = { name: 'lorena', admin: false, cuenta: null, acceso: { zattia: { reposicion: true } }, funcion: [] }
const DARIO = { name: 'Darío Arevalo', admin: true, cuenta: null, acceso: { zattia: { reposicion: true } }, funcion: [] }
let perfil: Record<string, unknown> = LORENA
const sobre = (d: unknown) => Buffer.from(JSON.stringify(d), 'utf8').toString('base64')

let llamadasGN: { url: string; body: Record<string, unknown> }[] = []
let respuestaGN: () => { status: number; body: unknown } = () => ({ status: 201, body: { executed: true, transfer_id: 7800, movement_id: 1 } })

beforeEach(() => {
  tabla.length = 0
  perfil = LORENA
  corte.cortes = {}
  corte.falla = false
  corte.documentos = []
  llamadasGN = []
  respuestaGN = () => ({ status: 201, body: { executed: true, transfer_id: 7800, movement_id: 1 } })
  process.env.ZATTIA_SUPABASE_URL = 'https://x.supabase.co'
  process.env.ZATTIA_SUPABASE_SERVICE_KEY = 'k'
  process.env.GN_TOKEN_ZATTIA = 'tok'
  vi.resetModules()
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: { body?: string }) => {
      if (String(url).includes('gestionnube')) {
        llamadasGN.push({ url: String(url), body: JSON.parse(init?.body || '{}') })
        const r = respuestaGN()
        return { ok: r.status < 300, status: r.status, headers: { get: () => null }, json: async () => r.body }
      }
      return { ok: true, json: async () => ({ ok: true, perfil }) }
    }),
  )
})
afterEach(() => vi.unstubAllGlobals())

async function correrGet(query: Record<string, unknown>) {
  const { default: handler } = await import('../api/_repo-armado.js')
  const res = { code: 0, body: null as Record<string, unknown> | null, setHeader() {}, status(c: number) { res.code = c; return res }, json(b: unknown) { res.body = b as Record<string, unknown>; return res }, end() { return res } }
  await (handler as (q: unknown, s: unknown) => Promise<void>)({ method: 'GET', headers: { 'x-monitor-auth': sobre({ user: 'lorena', pass: 'p' }) }, query: { store: 'zattia', ...query }, body: {} }, res)
  return res
}

async function correr(body: Record<string, unknown>) {
  const { default: handler } = await import('../api/_repo-armado.js')
  const res = { code: 0, body: null as Record<string, unknown> | null, setHeader() {}, status(c: number) { res.code = c; return res }, json(b: unknown) { res.body = b as Record<string, unknown>; return res }, end() { return res } }
  await (handler as (q: unknown, s: unknown) => Promise<void>)({ method: 'POST', headers: { 'x-monitor-auth': sobre({ user: 'lorena', pass: 'p' }) }, query: {}, body: { store: 'zattia', ...body } }, res)
  return res
}

const PEDIDO = [
  { pid: '10', sid: '3', name: 'TOP ZOE', size: 'S', cant: 2 },
  { pid: '11', sid: '4', name: 'BODY LIA', size: 'M', cant: 1 },
]
const abrir = () => correr({ action: 'abrir', id: 'ra1', linea: 'zattia', sentido: 'llevar', pedido: PEDIDO })

describe('api/_repo-armado.js · de más con PIN (Bruno 30-nov)', () => {
  const TOP = { pid: '10', sid: '3', name: 'TOP ZOE', size: 'S' }
  it('🔴 con el PIN mal ⛔ suma nada', async () => {
    await abrir()
    const r = await correr({ action: 'de-mas', id: 'ra1', prenda: TOP, persona: 'ana', pin: '0000' })
    expect(r.code).toBe(409)
    expect((tabla[0].pedido as { vid: string; cant: number }[]).find((l) => l.vid === '10_3')!.cant).toBe(2)
  })
  it('🔑 con el PIN de la encargada suma 1 y queda quién autorizó, en la marca del armado', async () => {
    await abrir()
    pin.llamadas = []
    const r = await correr({ action: 'de-mas', id: 'ra1', prenda: TOP, persona: 'ana', pin: '1234' })
    expect(r.code).toBe(200)
    expect(pin.llamadas[0]).toMatchObject({ marca: 'zattia', persona: 'ana' })
    expect((tabla[0].pedido as Record<string, unknown>[]).find((l) => l.vid === '10_3')).toMatchObject({ cant: 3, deMas: 1, autorizo: ['ana'] })
  })
})

describe('api/_repo-armado.js', () => {
  it('abre con la firma del servidor, no la del body', async () => {
    const r = await correr({ action: 'abrir', id: 'ra1', linea: 'zattia', sentido: 'llevar', pedido: PEDIDO, persona: 'otra' })
    expect(r.code).toBe(200)
    expect(tabla[0]).toMatchObject({ persona: 'lorena', estado: 'en_curso' })
  })

  it('transfiere depósito → local sólo lo escaneado, cortado en lo pedido', async () => {
    await abrir()
    const r = await correr({ action: 'transferir', id: 'ra1', escaneos: { '10_3': 7 }, faltantes: { '11_4': 'no-estaba' } })
    expect(r.code).toBe(200)
    expect(llamadasGN).toHaveLength(1)
    expect(llamadasGN[0].body).toMatchObject({ from_store_id: 18210, to_store_id: 11780, items: [{ product_id: 10, size_id: 3, quantity: 2 }] })
    expect(tabla[0]).toMatchObject({ estado: 'transferido', faltantes: { '11_4': 'no-estaba' } })
  })

  describe('🔑 línea cortada (`erp_corte`): el documento del motor ES la transferencia, ⛔ una variable', () => {
    it('Zattia con corte ⇒ ⛔ llama a GN, sale de `deposito`', async () => {
      corte.cortes = { zattia: '2026-10-01T03:00:00.000Z' }
      await abrir()
      const r = await correr({ action: 'transferir', id: 'ra1', escaneos: { '10_3': 1 } })
      expect(r.code).toBe(200)
      expect(llamadasGN).toHaveLength(0)
      expect(corte.documentos[0]).toMatchObject({ linea: 'zattia', desde: 'deposito', hacia: 'local', recibir: 'al_armar' })
      expect(tabla[0]).toMatchObject({ estado: 'transferido' })
    })
    it('el corte de OTRA línea de la base (Stunned) ⛔ saca a Zattia de GN', async () => {
      corte.cortes = { stunned: '2026-10-28T23:40:27.758Z' }
      await abrir()
      await correr({ action: 'transferir', id: 'ra1', escaneos: { '10_3': 1 } })
      expect(llamadasGN).toHaveLength(1)
      expect(corte.documentos).toHaveLength(0)
    })
    it('un corte a futuro ⛔ cuenta todavía', async () => {
      corte.cortes = { zattia: '2099-01-01T00:00:00.000Z' }
      await abrir()
      await correr({ action: 'transferir', id: 'ra1', escaneos: { '10_3': 1 } })
      expect(llamadasGN).toHaveLength(1)
    })
    it('🔴 sin poder leer el corte frena: ⛔ llama a GN ni al motor, y el armado sigue abierto', async () => {
      await abrir()
      corte.falla = true
      const r = await correr({ action: 'transferir', id: 'ra1', escaneos: { '10_3': 1 } })
      expect(r.code).toBe(500)
      expect(llamadasGN).toHaveLength(0)
      expect(corte.documentos).toHaveLength(0)
      expect(tabla[0]).toMatchObject({ estado: 'en_curso' })
    })
    it('la lectura de hoy dice `en_erp` para la pantalla; sin poder leer el corte, `false` y ⛔ frena', async () => {
      await abrir()
      corte.cortes = { zattia: '2026-10-01T03:00:00.000Z' }
      expect((await correrGet({ action: 'hoy', linea: 'zattia', sentido: 'llevar' })).body?.armado).toMatchObject({ en_erp: true })
      corte.falla = true
      const r = await correrGet({ action: 'hoy', linea: 'zattia', sentido: 'llevar' })
      expect(r.code).toBe(200)
      expect(r.body?.armado).toMatchObject({ en_erp: false })
    })
  })

  it('🔴 un segundo «transferir» no vuelve a llamar a Gestión Nube', async () => {
    await abrir()
    await correr({ action: 'transferir', id: 'ra1', escaneos: { '10_3': 1 } })
    const r = await correr({ action: 'transferir', id: 'ra1', escaneos: { '10_3': 1 } })
    expect(r.code).toBe(409)
    expect(llamadasGN).toHaveLength(1)
  })

  it('422 de GN: no movió nada, vuelve a en curso y dice qué renglón', async () => {
    await abrir()
    respuestaGN = () => ({ status: 422, body: { executed: false, items: [{ status: 'ok' }, { status: 'error', reason: 'stock_insuficiente' }] } })
    const r = await correr({ action: 'transferir', id: 'ra1', escaneos: { '10_3': 2, '11_4': 1 } })
    expect(r.code).toBe(422)
    expect(r.body?.rechazados).toEqual([{ vid: '11_4', reason: 'stock_insuficiente' }])
    expect(tabla[0].estado).toBe('en_curso')
  })

  it('🔴 un 500 de GN deja el armado para revisar (puede haberse hecho) y no se reintenta', async () => {
    await abrir()
    respuestaGN = () => ({ status: 500, body: { message: 'boom' } })
    const r = await correr({ action: 'transferir', id: 'ra1', escaneos: { '10_3': 1 } })
    expect(r.code).toBe(502)
    expect(llamadasGN).toHaveLength(1)
    expect(tabla[0].estado).toBe('revisar')
    respuestaGN = () => ({ status: 201, body: { executed: true, transfer_id: 1 } })
  })

  it('la tanda que alguien confirma a mano después de «revisar» también guarda sus prendas', async () => {
    await abrir()
    respuestaGN = () => ({ status: 500, body: { message: 'boom' } })
    await correr({ action: 'transferir', id: 'ra1', escaneos: { '10_3': 2 } })
    expect(tabla[0].estado).toBe('revisar')
    const r = await correr({ action: 'resolver', id: 'ra1', hecha: true, transfer_id: '7745' })
    expect(r.code).toBe(200)
    expect(tabla[0].estado).toBe('transferido')
    expect((tabla[0].transfer as { tandas: unknown[] }).tandas).toMatchObject([{ transfer_id: '7745', prendas: { '10_3': 2 }, desde: 18210, hacia: 11780 }])
    respuestaGN = () => ({ status: 201, body: { executed: true, transfer_id: 1 } })
  })

  it('sin nada escaneado no llama a GN', async () => {
    await abrir()
    const r = await correr({ action: 'transferir', id: 'ra1', escaneos: {} })
    expect(r.code).toBe(400)
    expect(llamadasGN).toHaveLength(0)
    expect(tabla[0].estado).toBe('en_curso')
  })

  describe('nada escaneado y todo contestado (Bruno 29-dic-2026)', () => {
    it('🔑 todo «No encontrada»: se cierra sin llamar a GN y quedan los motivos (de ahí sale la alerta)', async () => {
      await abrir()
      const r = await correr({ action: 'transferir', id: 'ra1', escaneos: {}, faltantes: { '10_3': 'no-estaba', '11_4': 'no-estaba' } })
      expect(r.code).toBe(200)
      expect(r.body!.transfer).toMatchObject({ unidades: 0 })
      expect(llamadasGN).toHaveLength(0)
      expect(tabla[0]).toMatchObject({ estado: 'transferido', escaneos: {}, faltantes: { '10_3': 'no-estaba', '11_4': 'no-estaba' } })
      expect(tabla[0].cerrado_en).toBeTruthy()
    })
    it('con uno sin contestar, o todo «Pendiente», ⛔ cierra', async () => {
      await abrir()
      for (const faltantes of [{ '10_3': 'no-estaba' }, { '10_3': 'despues', '11_4': 'despues' }]) {
        const r = await correr({ action: 'transferir', id: 'ra1', escaneos: {}, faltantes })
        expect(r.code).toBe(400)
        expect(tabla[0].estado).toBe('en_curso')
      }
    })
    it('lo de un pedido mayorista ⛔ se cierra sin escanear', () => {
      const p = [{ vid: '1_1', cant: 1 }]
      expect(cierraSinEscanear('llevar', p, { '1_1': 'no-estaba' })).toBe(true)
      expect(cierraSinEscanear('mayorista:12', p, { '1_1': 'no-estaba' })).toBe(false)
    })
  })

  it('el historial no muestra los descartados', async () => {
    await abrir()
    await correr({ action: 'cancelar', id: 'ra1' })
    await correr({ action: 'abrir', id: 'ra2', linea: 'zattia', sentido: 'llevar', pedido: PEDIDO })
    const r = await correrGet({ action: 'historial', linea: 'zattia' })
    expect(r.code).toBe(200)
    expect((r.body?.armados as { id: string }[]).map((a) => a.id)).toEqual(['ra2'])
  })

  it('🔴 «Transferir y continuar»: cada tanda manda sólo la diferencia, y nunca dos veces la misma prenda', async () => {
    await abrir()
    respuestaGN = () => ({ status: 201, body: { executed: true, transfer_id: 8001 } })
    const r1 = await correr({ action: 'transferir', id: 'ra1', escaneos: { '10_3': 1 }, seguir: true })
    expect(r1.code).toBe(200)
    expect(tabla[0].estado).toBe('en_curso')
    // La pantalla «olvida» lo transferido (manda 0): el servidor no lo deja volver atrás.
    await correr({ action: 'guardar', id: 'ra1', escaneos: {} })
    expect((tabla[0].escaneos as Record<string, number>)['10_3']).toBe(1)
    respuestaGN = () => ({ status: 201, body: { executed: true, transfer_id: 8002 } })
    const r2 = await correr({ action: 'transferir', id: 'ra1', escaneos: { '10_3': 2, '11_4': 1 } })
    expect(r2.code).toBe(200)
    expect(llamadasGN.map((l) => l.body.items)).toEqual([
      [{ product_id: 10, size_id: 3, quantity: 1 }],
      [
        { product_id: 10, size_id: 3, quantity: 1 },
        { product_id: 11, size_id: 4, quantity: 1 },
      ],
    ])
    expect(tabla[0]).toMatchObject({ estado: 'transferido', transfer: { unidades: 3, transfer_id: 8002 } })
    expect((tabla[0].transfer as { tandas: unknown[] }).tandas).toHaveLength(2)
    // 🔑 Cada tanda dice qué prendas movió y de dónde a dónde: el acumulado ya no alcanza para saberlo.
    expect((tabla[0].transfer as { tandas: unknown[] }).tandas).toMatchObject([
      { transfer_id: 8001, prendas: { '10_3': 1 }, desde: 18210, hacia: 11780 },
      { transfer_id: 8002, prendas: { '10_3': 1, '11_4': 1 }, desde: 18210, hacia: 11780 },
    ])
  })

  it('cerrar después de transferir todo en tandas no vuelve a llamar a GN', async () => {
    await abrir()
    await correr({ action: 'transferir', id: 'ra1', escaneos: { '10_3': 2 }, seguir: true })
    const r = await correr({ action: 'transferir', id: 'ra1', escaneos: { '10_3': 2 } })
    expect(r.code).toBe(200)
    expect(llamadasGN).toHaveLength(1)
    expect(tabla[0].estado).toBe('transferido')
  })

  it('la devolución va del local al depósito', async () => {
    await correr({ action: 'abrir', id: 'rd1', linea: 'zattia', sentido: 'devolver', pedido: PEDIDO })
    await correr({ action: 'transferir', id: 'rd1', escaneos: { '10_3': 1 } })
    expect(llamadasGN[0].body).toMatchObject({ from_store_id: 11780, to_store_id: 18210 })
    expect(String(llamadasGN[0].body.description)).toMatch(/^Devolución/)
    expect((tabla[0].transfer as { tandas: unknown[] }).tandas).toMatchObject([{ prendas: { '10_3': 1 }, desde: 11780, hacia: 18210 }])
  })

  // ── Devolución = Reposición al revés (12-dic-2026): sin solicitud ─────────────────────────────

  it('🔑 la devolución se abre como la reposición, y la solicitud ya ⛔ existe', async () => {
    expect((await correr({ action: 'abrir', id: 'rd0', linea: 'zattia', sentido: 'devolver', pedido: PEDIDO })).code).toBe(200)
    expect(tabla[0]).toMatchObject({ id: 'rd0', sentido: 'devolver', estado: 'en_curso' })
    perfil = DARIO
    expect((await correr({ action: 'confirmados', id: 'rd0', linea: 'zattia', pedido: PEDIDO })).code).toBe(400)
    expect((await correr({ action: 'enviar', id: 'rd0' })).code).toBe(400)
    expect(tabla).toHaveLength(1)
  })

  it('con la devolución abierta se cambian la cantidad y Empaquetado / Libre', async () => {
    await correr({ action: 'abrir', id: 'rd1', linea: 'zattia', sentido: 'devolver', pedido: PEDIDO })
    const r = await correr({ action: 'cantidades', id: 'rd1', cambios: [{ ...PEDIDO[0], cant: 1, bolsa: true }] })
    expect(r.code).toBe(200)
    expect((tabla[0].pedido as LineaPedido[])[0]).toMatchObject({ vid: '10_3', cant: 1, bolsa: true })
  })

  it('no se puede descartar un armado con tandas ya transferidas', async () => {
    await abrir()
    await correr({ action: 'transferir', id: 'ra1', escaneos: { '10_3': 1 }, seguir: true })
    const r = await correr({ action: 'cancelar', id: 'ra1' })
    expect(r.code).toBe(409)
    expect(tabla[0].estado).toBe('en_curso')
  })

  // ── Revisión del 12-oct-2026: que una transferencia no quede trabada ni se repita ────────────────

  it('🔴 si Gestión Nube no contesta a tiempo, queda para revisar (no trabada en «transfiriendo»)', async () => {
    await abrir()
    respuestaGN = () => {
      throw Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' })
    }
    const r = await correr({ action: 'transferir', id: 'ra1', escaneos: { '10_3': 1 } })
    expect(r.code).toBe(502)
    expect(tabla[0]).toMatchObject({ estado: 'revisar', error: expect.stringMatching(/no contestó/) })
  })

  it('🔴 uno trabado en «transfiriendo» se puede resolver pasados 90 s, y antes no', async () => {
    await abrir()
    tabla[0].estado = 'transfiriendo'
    tabla[0].transfer = { enCurso: { '10_3': 2 }, seguir: false }
    tabla[0].actualizado_en = new Date(Date.now() - 20_000).toISOString()
    expect((await correr({ action: 'resolver', id: 'ra1', hecha: true })).code).toBe(409)
    tabla[0].actualizado_en = new Date(Date.now() - 5 * 60_000).toISOString()
    const r = await correr({ action: 'resolver', id: 'ra1', hecha: true })
    expect(r.code).toBe(200)
    expect(tabla[0]).toMatchObject({ estado: 'transferido', transfer: { transferido: { '10_3': 2 } } })
    expect(llamadasGN).toHaveLength(0)
  })

  it('la descripción en GN lleva el código del armado, y el armado guarda qué buscar', async () => {
    await correr({ action: 'abrir', id: 'ra1760000000_k3x9ab', linea: 'zattia', sentido: 'llevar', pedido: PEDIDO })
    respuestaGN = () => ({ status: 500, body: { message: 'boom' } })
    await correr({ action: 'transferir', id: 'ra1760000000_k3x9ab', escaneos: { '10_3': 2 } })
    expect(String(llamadasGN[0].body.description)).toMatch(/#K3X9AB \(2 u\)$/)
    expect(tabla[0].transfer).toMatchObject({ descripcion: llamadasGN[0].body.description, unidadesEnCurso: 2 })
  })

  it('🔴 «Transferir y continuar» repetido porque se perdió la respuesta: no llama a GN y devuelve lo hecho', async () => {
    await abrir()
    await correr({ action: 'transferir', id: 'ra1', escaneos: { '10_3': 2 }, seguir: true })
    const r = await correr({ action: 'transferir', id: 'ra1', escaneos: { '10_3': 2 }, seguir: true })
    expect(r.code).toBe(200)
    expect(r.body).toMatchObject({ ok: true, tanda: null, transfer: { unidades: 2 } })
    expect(llamadasGN).toHaveLength(1)
    expect(tabla[0].estado).toBe('en_curso')
  })
})

describe('trabado y código del armado', () => {
  it('trabado: sólo «transfiriendo» y pasados 90 s', async () => {
    const { trabado, codigoArmado } = await import('@/lib/reposicion/armado.core.js')
    const ahora = Date.parse('2026-10-13T10:00:00Z')
    expect(trabado({ estado: 'transfiriendo', actualizado_en: '2026-10-13T09:58:00Z' }, ahora)).toBe(true)
    expect(trabado({ estado: 'transfiriendo', actualizado_en: '2026-10-13T09:59:30Z' }, ahora)).toBe(false)
    expect(trabado({ estado: 'revisar', actualizado_en: '2026-10-13T09:00:00Z' }, ahora)).toBe(false)
    expect(codigoArmado('ra1760000000_k3x9ab')).toBe('K3X9AB')
  })
})

describe('sin etiqueta de precio: cada unidad con alarma (Darío, 12-oct)', () => {
  const pedido = [L({ cant: 3, soloAlarma: true })]
  it('todas las unidades avisan, no sólo la primera', () => {
    for (const n of [0, 1, 2]) {
      const l = leerCodigo(pedido, n ? { '1_1': n } : {}, '779001', [])
      expect(l.tipo === 'suma' && l.soloAlarma).toBe(true)
      expect(l.tipo === 'suma' && l.exhibir).toBe(false)
      if (l.tipo === 'suma') expect(frase(l)).toBe('Alarma')
    }
  })
})

describe('la caja cerrada de vidrios (BDI, 12-oct-2026)', () => {
  it('el servidor conserva el tamaño de la caja y descarta uno inválido', () => {
    const [a, b] = sanearPedido([
      { pid: '1', sid: '1', name: 'TEMPLADO 9D PREMIUM', cant: 10, caja: 10 },
      { pid: '2', sid: '1', name: 'FUNDA', cant: 1, caja: 'x' },
    ])
    expect(a.caja).toBe(10)
    expect('caja' in b).toBe(false)
  })
})

describe('cambiar cantidades con el armado empezado (17-oct-2026)', () => {
  const P = [L({ vid: '1_1', pid: '1', sid: '1', cant: 3 }), L({ vid: '2_1', pid: '2', sid: '1', cant: 1 })]

  it('cambia, saca la que queda en 0 y suma la que no estaba', () => {
    const { pedido, topes } = cambiarCantidades(P, [{ ...P[0], cant: 5 }, { ...P[1], cant: 0 }, L({ vid: '3_1', pid: '3', sid: '1', cant: 2, name: 'TOP NUEVO' })], {}, {})
    expect(pedido.map((l: LineaPedido) => [l.vid, l.cant])).toEqual([
      ['1_1', 5],
      ['3_1', 2],
    ])
    expect(topes).toEqual({})
  })

  it('🔴 nunca por debajo de lo escaneado o transferido', () => {
    const { pedido, topes } = cambiarCantidades(P, [{ ...P[0], cant: 1 }, { ...P[1], cant: 0 }], { '1_1': 2 }, { '2_1': 1 })
    expect(pedido.map((l: LineaPedido) => [l.vid, l.cant])).toEqual([
      ['1_1', 2],
      ['2_1', 1],
    ])
    expect(topes).toEqual({ '1_1': 2, '2_1': 1 })
  })

  it('no toca el pedido que recibe', () => {
    cambiarCantidades(P, [{ ...P[0], cant: 9 }], {}, {})
    expect(P[0].cant).toBe(3)
  })

  // Devolución = Reposición al revés (12-dic-2026): Empaquetado / Libre se cambia con la preparación abierta.
  it('Empaquetado / Libre: la bolsa viaja con el cambio; sin el campo, queda como estaba', () => {
    const con = cambiarCantidades(P, [{ ...P[0], bolsa: true }], {}, {}).pedido
    expect(con[0].bolsa).toBe(true)
    expect(cambiarCantidades(con, [{ ...P[0], cant: 2 }], {}, {}).pedido[0].bolsa).toBe(true)
    expect('bolsa' in cambiarCantidades(con, [{ ...P[0], bolsa: false }], {}, {}).pedido[0]).toBe(false)
  })
})

describe('api/_repo-armado.js · cantidades (17-oct-2026)', () => {
  it('lo cambiado queda en el armado: otra compu lo lee igual', async () => {
    await abrir()
    const r = await correr({ action: 'cantidades', id: 'ra1', cambios: [{ pid: '10', sid: '3', name: 'TOP ZOE', size: 'S', cant: 5 }] })
    expect(r.code).toBe(200)
    expect((tabla[0].pedido as LineaPedido[]).map((l: LineaPedido) => [l.vid, l.cant])).toEqual([
      ['10_3', 5],
      ['11_4', 1],
    ])
    const otra = await correrGet({ action: 'hoy', linea: 'zattia', sentido: 'llevar' })
    expect((otra.body?.armado as Armado).pedido[0].cant).toBe(5)
  })

  it('🔴 no baja de lo escaneado, y la transferencia respeta la cantidad nueva', async () => {
    await abrir()
    await correr({ action: 'guardar', id: 'ra1', escaneos: { '10_3': 2 }, faltantes: {} })
    const r = await correr({ action: 'cantidades', id: 'ra1', cambios: [{ pid: '10', sid: '3', cant: 0 }, { pid: '11', sid: '4', cant: 3 }] })
    expect(r.body?.topes).toEqual({ '10_3': 2 })
    await correr({ action: 'transferir', id: 'ra1', escaneos: { '10_3': 2, '11_4': 3 } })
    expect(llamadasGN[0].body.items).toEqual([
      { product_id: 10, size_id: 3, quantity: 2 },
      { product_id: 11, size_id: 4, quantity: 3 },
    ])
  })

  it('con el armado cerrado, no cambia nada', async () => {
    await abrir()
    await correr({ action: 'transferir', id: 'ra1', escaneos: { '10_3': 1 } })
    const r = await correr({ action: 'cantidades', id: 'ra1', cambios: [{ pid: '10', sid: '3', cant: 9 }] })
    expect(r.code).toBe(409)
    expect((tabla[0].pedido as LineaPedido[])[0].cant).toBe(2)
  })

  it('la lista no puede quedar vacía', async () => {
    await abrir()
    const r = await correr({ action: 'cantidades', id: 'ra1', cambios: [{ pid: '10', sid: '3', cant: 0 }, { pid: '11', sid: '4', cant: 0 }] })
    expect(r.code).toBe(400)
  })
})

// ─── «Para preparar» (Bruno 12-dic-2026): Administración define, el que prepara aprieta Preparar desde afuera ───────────────
describe('api/_repo-armado.js · el pedido «Para preparar»', () => {
  const DEPOSITO = { name: 'Deposito', admin: false, cuenta: null, acceso: {}, funcion: ['deposito'] }
  const enviar = (id = 'rp1', pedido = PEDIDO) => correr({ action: 'enviar', id, linea: 'zattia', sentido: 'llevar', pedido })

  it('«Enviar a preparar» deja la lista fija, con quién y cuándo, y ⛔ es un armado', async () => {
    const r = await enviar()
    expect(r.code).toBe(200)
    expect(tabla[0]).toMatchObject({ estado: 'para_preparar', persona: null, enviado: { por: 'lorena' } })
    expect((tabla[0].enviado as { pedido: unknown[] }).pedido).toHaveLength(2)
    // ⛔ historial ni «el de hoy»: viaja aparte, como pedido.
    expect(((await correrGet({ action: 'historial', linea: 'zattia' })).body!.armados as unknown[]).length).toBe(0)
    const hoy = await correrGet({ action: 'hoy', linea: 'zattia', sentido: 'llevar' })
    expect(hoy.body).toMatchObject({ armado: null, pedido: { id: 'rp1' } })
    expect(((await correrGet({ action: 'para-preparar' })).body!.pedidos as { id: string }[]).map((x) => x.id)).toEqual(['rp1'])
  })

  it('🔑 uno nuevo REEMPLAZA al que no se empezó («se pide sobre el stock»)', async () => {
    await enviar('rp1')
    const r = await enviar('rp2', [PEDIDO[0]])
    expect(r.body).toMatchObject({ reemplazo: true })
    expect(tabla.find((f) => f.id === 'rp1')).toMatchObject({ estado: 'cancelado' })
    expect(tabla.filter((f) => f.estado === 'para_preparar').map((f) => f.id)).toEqual(['rp2'])
  })

  it('con la preparación abierta ⛔ se manda otro', async () => {
    await abrir()
    const r = await enviar()
    expect(r.code).toBe(409)
    expect(tabla).toHaveLength(1)
  })

  it('Preparar: la MISMA fila pasa a la preparación de siempre, con quien prepara', async () => {
    await enviar()
    perfil = DEPOSITO
    const r = await correr({ action: 'preparar', id: 'rp1' })
    expect(r.code).toBe(200)
    expect(tabla[0]).toMatchObject({ estado: 'en_curso', persona: 'Deposito', enviado: { por: 'lorena' } })
    // Al transferir queda «Preparado» (transferido) y se sigue viendo hoy en «Para preparar».
    const t = await correr({ action: 'transferir', id: 'rp1', escaneos: { '10_3': 2 }, faltantes: {} })
    expect(t.code).toBe(200)
    expect(tabla[0]).toMatchObject({ estado: 'transferido' })
    expect(((await correrGet({ action: 'para-preparar' })).body!.pedidos as { id: string }[]).map((x) => x.id)).toEqual(['rp1'])
  })

  it('🔑 descartar la preparación lo devuelve a «Para preparar», con la lista como se mandó', async () => {
    await enviar()
    await correr({ action: 'preparar', id: 'rp1' })
    await correr({ action: 'cantidades', id: 'rp1', cambios: [{ ...PEDIDO[0], cant: 5 }] })
    await correr({ action: 'guardar', id: 'rp1', escaneos: { '10_3': 1 }, faltantes: {} })
    const r = await correr({ action: 'cancelar', id: 'rp1' })
    expect(r.code).toBe(200)
    expect(tabla[0]).toMatchObject({ estado: 'para_preparar', persona: null, escaneos: {} })
    expect((tabla[0].pedido as { vid: string; cant: number }[]).find((l) => l.vid === '10_3')!.cant).toBe(2)
  })

  it('una preparación abierta SIN pedido se descarta como siempre', async () => {
    await abrir()
    await correr({ action: 'cancelar', id: 'ra1' })
    expect(tabla[0]).toMatchObject({ estado: 'cancelado' })
  })

  it('🔴 Depósito y Local ⛔ mandan pedidos ni arman una lista propia: preparan', async () => {
    perfil = DEPOSITO
    expect((await enviar()).code).toBe(403)
    expect((await abrir()).code).toBe(403)
    expect(tabla).toHaveLength(0)
  })

  it('el correo de la mañana ⛔ cuenta el pedido sin empezar como armado', async () => {
    const { armarCorreo } = await import('../lib/reposicion/correo.core.js')
    const hoy = '2026-12-12'
    const c = armarCorreo({ hoy, armados: [{ id: 'rp1', linea: 'zattia', sentido: 'llevar', fecha: hoy, estado: 'para_preparar', pedido: PEDIDO, escaneos: {}, faltantes: {}, creado_en: hoy }], anteriores: [] })
    expect(c.asunto).toContain('sin iniciar')
  })
})
