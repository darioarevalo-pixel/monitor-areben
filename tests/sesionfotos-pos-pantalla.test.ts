/**
 * Sesión de fotos con la forma del POS, PR 2 (la pantalla): lo que la pantalla agrega a las reglas — quién es quién, editar un
 * renglón sin tocar lo que ya salió, y la salida de un lado al cerrar su preparación (sin POST: `enviar` inyectado).
 */
import { describe, expect, it } from 'vitest'
import { bloqueoRenglon, cambiarCantidadPos, cerrarPreparacion, estadoPos, quienPos, sacarPos, type SolicitudPos } from '@/lib/sesionfotos/pos'
import { salidaDeLado, type PedidoVenta } from '@/lib/sesionfotos/ventas'
import type { ItemSolicitud, Origen } from '@/lib/sesionfotos/tipos'

const item = (pid: number, origen: Origen, qty = 1): ItemSolicitud => ({ vid: `${pid}_1`, pid: String(pid), sid: '1', nombre: `P${pid}`, variante: 'M', sku: `S${pid}`, qty, origen })
/** Con salida: del Local salieron 3 del 1_1 y del Depósito 1 del 2_1 (lo que se puede recibir). */
const conSalida = (s: SolicitudPos): SolicitudPos =>
  ({ ...s, lados: { local: { salidas: [{ tanda: 1, docs: [], items: { '1_1': 3 } }] }, deposito: { salidas: [{ tanda: 1, docs: [], items: { '2_1': 1 } }] } } }) as unknown as SolicitudPos
const sol = (): SolicitudPos => ({ id: 's1', fecha: '2026-12-13', creado: 1, creadoPor: 'Sofi', descripcion: 'Drop', estado: 'pendiente', items: [item(1, 'local', 3), item(2, 'deposito', 2)], verif: { '1_1': 2 } })
const datos = { por: 'Lorena', ts: 1, motivo: 'Sin stock' }

describe('quién es quién', () => {
  it('Marketing mira: ve los dos lados, ⛔ prepara ni recibe, pide', () => {
    expect(quienPos({ admin: false, funciones: ['marketing'], puedePedir: true })).toEqual({ vis: ['deposito', 'local'], prepara: [], recibe: false, administracion: false, pide: true, admin: false })
  })
  it('el Local prepara y recibe sólo lo suyo', () => {
    const q = quienPos({ admin: false, funciones: ['local'], puedePedir: false })
    expect(q.vis).toEqual(['local'])
    expect(q.prepara).toEqual(['local'])
    expect(q.recibe).toBe(true)
    expect(q.administracion).toBe(false)
  })
  it('Administración (la función o un admin) ve y prepara los dos lados', () => {
    for (const f of [{ admin: false, funciones: ['administracion'] }, { admin: true, funciones: [] }]) {
      const q = quienPos({ ...f, puedePedir: true })
      expect(q.prepara).toEqual(['deposito', 'local'])
      expect(q.administracion).toBe(true)
    }
  })
  it('Marketing con Administración ⛔ queda mirando', () => {
    expect(quienPos({ admin: false, funciones: ['marketing', 'administracion'], puedePedir: true }).prepara).toEqual(['deposito', 'local'])
  })
})

describe('editar un renglón', () => {
  it('cambiar cantidad topea lo preparado y queda en el historial con el motivo', () => {
    const s = cambiarCantidadPos(sol(), '1_1', 1, datos)
    expect(s.items[0].qty).toBe(1)
    expect(s.verif!['1_1']).toBe(1)
    expect(s.cambios!.at(-1)).toMatchObject({ accion: 'cambió cantidad', motivo: 'Sin stock' })
  })
  it('con el lado cerrado ⛔ se toca (y lo que salió ⛔ se baja)', () => {
    const { sol: c } = cerrarPreparacion(sol(), 'local', { por: 'Camila', ts: 2, docs: [{ linea: 'zattia', numero: 7, ref: 's1:local' }] })
    expect(bloqueoRenglon(c, c.items[0])).toMatch(/ya se cerró/)
    expect(cambiarCantidadPos(c, '1_1', 1, datos)).toBe(c)
    expect(sacarPos(c, '1_1', { ...datos, fecha: '2026-12-13' })).toBe(c)
  })
  it('sacar deja rastro en eliminados y saca su conteo', () => {
    const s = sacarPos(sol(), '1_1', { ...datos, fecha: '2026-12-13' })
    expect(s.items.map((i) => i.vid)).toEqual(['2_1'])
    expect(s.verif).toEqual({})
    expect(s.eliminados![0]).toMatchObject({ vid: '1_1', motivo: 'Sin stock', por: 'Lorena' })
  })
  it('sacar lo único que faltaba preparar deja la solicitud como corresponde (el estado se deriva)', () => {
    const { sol: c } = cerrarPreparacion(sol(), 'local', { por: 'Camila', ts: 2, docs: [{ linea: 'zattia', numero: 7, ref: 's1:local' }] })
    const s = sacarPos(c, '2_1', { ...datos, fecha: '2026-12-13' })
    expect(estadoPos(s)).toBe('preparada')
    expect(s.estado).toBe('preparada')
  })
})

describe('la salida de un lado', () => {
  const pedido = { tanda: 1, items: [{ product_id: '1', size_id: '1', quantity: 2 }] }
  it('manda el pedido con la tanda, sin credencial, y devuelve las salidas de Areben Gestión', async () => {
    const mandados: PedidoVenta[] = []
    const r = await salidaDeLado(sol(), 'local', pedido, { store: 'zattia', refFallback: 's1:local' }, async (p) => {
      mandados.push(p)
      return { ok: true, erp: { salida: 12, linea: 'zattia', docs: [{ linea: 'zattia', numero: 12, ref: 's1:local' }] } }
    })
    expect(r).toEqual({ docs: [{ linea: 'zattia', numero: 12, ref: 's1:local' }] })
    expect(mandados).toHaveLength(1)
    expect(mandados[0]).toMatchObject({ store: 'zattia', origen: 'local', tanda: 1, salida: { kind: 'sesionfotos' } })
    expect('pass' in mandados[0]).toBe(false)
  })
  it('sin nada con variante ⛔ manda nada: cierra sin salida', async () => {
    let n = 0
    const r = await salidaDeLado(sol(), 'local', { tanda: 1, items: [] }, { store: 'zattia', refFallback: 'x' }, async () => {
      n++
      return { ok: true }
    })
    expect(r).toEqual({ docs: [] })
    expect(n).toBe(0)
  })
  it('un error, o una respuesta sin salida del ERP, ⛔ cierra', async () => {
    expect(await salidaDeLado(sol(), 'local', pedido, { store: 'zattia', refFallback: 'x' }, async () => ({ ok: false, error: 'falta stock' }))).toEqual({ error: 'falta stock' })
    expect(await salidaDeLado(sol(), 'local', pedido, { store: 'zattia', refFallback: 'x' }, async () => ({ ok: true, venta: { id: 9 } }))).toHaveProperty('error')
  })
})

describe('guardar sin pisar al otro lado', () => {
  it('el Local y el Depósito escanean a la vez: se suman los dos', async () => {
    const { mezclarConteos } = await import('@/lib/sesionfotos/pos')
    const base = sol() // verif 1_1: 2
    const delDeposito = { ...base, verif: { ...base.verif, '2_1': 2 } } // ya guardado por el Depósito
    const delLocal = { ...base, verif: { ...base.verif, '1_1': 3 } } // lo mío, sin guardar
    const m = mezclarConteos(delDeposito, base, delLocal)
    expect(m.verif).toEqual({ '1_1': 3, '2_1': 2 })
  })
  it('lo recibido suma y los destinos se agregan al final; sin cambios ⛔ toca nada', async () => {
    const { mezclarConteos } = await import('@/lib/sesionfotos/pos')
    const base = { ...conSalida(sol()), devuelto: { '1_1': 1 }, destinos: { '1_1': ['local' as Origen] } }
    const fresca = { ...base, devuelto: { '1_1': 2 }, destinos: { '1_1': ['local', 'deposito'] as Origen[] } }
    const mia = { ...base, devuelto: { '1_1': 2 }, destinos: { '1_1': ['local', 'local'] as Origen[] } }
    const m = mezclarConteos(fresca, base, mia)
    expect(m.devuelto).toEqual({ '1_1': 3 })
    expect(m.destinos).toEqual({ '1_1': ['local', 'deposito', 'local'] })
    expect(mezclarConteos(fresca, base, base).devuelto).toBe(fresca.devuelto)
  })
  it('un guardado que llegó pero sin respuesta ⛔ se vuelve a sumar en el reintento (Drop 3, 14-dic)', async () => {
    const { mezclarConteos, baseConfirmada } = await import('@/lib/sesionfotos/pos')
    const base = { ...conSalida(sol()), devuelto: {} as Record<string, number> }
    const mia1 = { ...base, devuelto: { '1_1': 1 } }
    // 1er intento: llega a la base, la respuesta se pierde.
    const tras1 = mezclarConteos(base, baseConfirmada(base, base, []), mia1, 'm1')
    expect(tras1.devuelto).toEqual({ '1_1': 1 })
    // reintentos con la misma copia: ⛔ suman de nuevo.
    const vuelo = [{ marca: 'm1', mia: mia1 }]
    const tras2 = mezclarConteos(tras1, baseConfirmada(tras1, base, vuelo), mia1, 'm2')
    expect(tras2.devuelto).toEqual({ '1_1': 1 })
    // escanea otro mientras tanto: suma sólo lo nuevo.
    const mia2 = { ...mia1, devuelto: { '1_1': 1, '2_1': 1 } }
    const tras3 = mezclarConteos(tras2, baseConfirmada(tras2, base, [...vuelo, { marca: 'm2', mia: mia1 }]), mia2, 'm3')
    expect(tras3.devuelto).toEqual({ '1_1': 1, '2_1': 1 })
    // sin la marca (el de antes) se duplicaba:
    expect(mezclarConteos(tras1, base, mia1).devuelto).toEqual({ '1_1': 2 })
  })
  it('lo recibido ⛔ pasa de lo que salió: escanear y «Cerrar» enseguida (DESFILE, 14-dic)', async () => {
    const { mezclarConteos } = await import('@/lib/sesionfotos/pos')
    const base = { ...conSalida(sol()), devuelto: {} as Record<string, number>, destinos: {} as Record<string, Origen[]> }
    const mia = { ...base, devuelto: { '2_1': 1 }, destinos: { '2_1': ['deposito'] as Origen[] } }
    // El escaneo ya llegó por el autoguardado; el cierre lo vuelve a mezclar desde la base vieja.
    const yaLlego = mezclarConteos(base, base, mia)
    const m = mezclarConteos(yaLlego, base, mia)
    expect(m.devuelto).toEqual({ '2_1': 1 })
    expect(m.destinos).toEqual({ '2_1': ['deposito'] })
    // Si ya estaba de más, ⛔ se le resta ni se le suma.
    const deMas = { ...yaLlego, devuelto: { '2_1': 3 } }
    expect(mezclarConteos(deMas, base, mia).devuelto).toEqual({ '2_1': 3 })
  })
  it('el PDF de Sin devolver cuenta lo que salió, ⛔ lo pedido', async () => {
    const { paraFaltantes } = await import('@/lib/sesionfotos/pos')
    const { faltantes } = await import('@/lib/sesionfotos/core')
    const { sol: c } = cerrarPreparacion(sol(), 'local', { por: 'Camila', ts: 2, docs: [{ linea: 'zattia', numero: 7, ref: 's1:local' }] })
    expect(faltantes(paraFaltantes(c)).map((x) => [x.vid, x.falta])).toEqual([['1_1', 2]])
  })
})
