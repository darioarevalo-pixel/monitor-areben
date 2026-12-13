/**
 * Sesión de fotos con la forma del POS: los casos del prototipo (`~/Documents/monitor-sesiones/sesion-fotos-artifact/probar3.py`,
 * 51 ✓ el 12-dic) pasados a las reglas del código. Cada `it` dice qué caso del prototipo cubre.
 */
import { describe, expect, it } from 'vitest'
import {
  agregarProducto, botonFila, cerrarPreparacion, cerrarRecepcion, conSalida, devolucionesErpDe, enSalida, escanearPrep, escanearRec,
  estadoLado, estadoPara, estadoPos, pedidoDeLado, pestanaDe, porRecibir, puedeEliminar, recibirUno, reiniciarRecepcion, resumenCierre,
  sinDevolver, type SolicitudPos, visibles, ajustarPrep, destinoPara,
} from '@/lib/sesionfotos/pos'
import { noEncontradosDe, salidaCompleta } from '@/lib/sesionfotos/pos.core.js'
import { refSalida, solicitudErpDe } from '@/lib/erp/salida-solicitud.core.js'
import type { ItemSolicitud, Origen } from '@/lib/sesionfotos/tipos'

/* eslint-disable @typescript-eslint/no-explicit-any */
const it_ = (pid: number, sid: number, nombre: string, variante: string, origen: Origen, qty = 1, extra: Partial<ItemSolicitud> = {}): ItemSolicitud =>
  ({ vid: `${pid}_${sid}`, pid: String(pid), sid: String(sid), nombre, variante, sku: `SKU-${pid}-${sid}`, qty, origen, ...extra })

// La «Drop 3» del prototipo: 6 del Local (3 ya escaneados), 2 del Depósito (1 escaneado) y 2 sin código del Depósito.
const drop3 = (): SolicitudPos => ({
  id: 's1', fecha: '2026-12-10', creado: 1, creadoPor: 'Sofi', descripcion: 'Sesión de fotos STUNNED · Drop 3', estado: 'pendiente',
  items: [
    it_(1, 11, 'REMERA NN', 'L', 'local'), it_(2, 21, 'RACING', 'M', 'local'), it_(3, 31, 'BURST', 'M', 'local'),
    it_(4, 41, 'BERMUDA BASIC', 'M', 'local'), it_(5, 51, 'BERMUDA SWOOSH', 'M', 'local'), it_(6, 61, 'GORRA', 'U', 'local'),
    it_(7, 71, 'HOODIE', 'M', 'deposito'), it_(8, 81, 'CARGO', 'M', 'deposito'),
    { vid: 'man_1', pid: null, sid: null, nombre: 'Remera estampa prueba', variante: '—', sku: '', qty: 2, origen: 'deposito', manual: true },
  ],
  verif: { '1_11': 1, '2_21': 1, '3_31': 1, '7_71': 1 },
})
const EAN: Record<string, string> = { '779001': '1_11', '779002': '2_21', '779003': '3_31', '779004': '4_41', '779005': '5_51', '779006': '6_61', '779007': '7_71', '779008': '8_81' }
const ean = (vid: string) => Object.keys(EAN).find((k) => EAN[k] === vid)!
const LOC: Origen[] = ['local']
const DEP: Origen[] = ['deposito']
const TODO: Origen[] = ['deposito', 'local']
const quien = (o: string) => ({ por: o, ts: 1_800_000_000_000 })
const doc = (linea: string, numero: number, id: string, dep: string, tanda = 1) => [{ linea, numero, ref: refSalida(id, dep, tanda) }]

describe('Preparar: cada lado lo suyo', () => {
  it('la fila le dice al Local «Seguir preparando» (ya había escaneados) y a Marketing nada', () => {
    const s = drop3()
    expect(botonFila(s, { vis: LOC, prepara: LOC, recibe: true })).toEqual({ texto: 'Seguir preparando', accion: 'preparar' })
    expect(botonFila(s, { vis: TODO, prepara: [], recibe: false })).toBeNull()
    expect(botonFila({ ...s, verif: {} }, { vis: LOC, prepara: LOC, recibe: true })?.texto).toBe('Preparar')
  })

  it('el Local escanea lo suyo; lo del Depósito es «No está en esta lista»', () => {
    let r = escanearPrep(drop3(), '779004', EAN, LOC)
    expect(r.resultado.tipo).toBe('ok')
    r = escanearPrep(r.sol, '779008', EAN, LOC)
    expect(r.resultado.tipo).toBe('no-esta')
    r = escanearPrep(r.sol, '779001', EAN, LOC)
    expect(r.resultado.tipo).toBe('ya-completo')
    expect(escanearPrep(drop3(), 'SKU-4-41', EAN, LOC).resultado.tipo).toBe('ok')
  })

  it('un lado a medio escanear dice «x de n», ⛔ «Sin preparar»', () => {
    expect(estadoLado(drop3(), 'deposito')).toEqual({ estado: 'a_medias', hecho: 1, total: 4 })
    expect(estadoLado({ ...drop3(), verif: {} }, 'deposito').estado).toBe('sin_preparar')
  })

  it('Cerrar preparación del Local: salida sólo con lo escaneado, lo demás No encontrado; sigue Pendiente (falta Depósito)', () => {
    let s = escanearPrep(drop3(), '779004', EAN, LOC).sol // BERMUDA BASIC
    expect(resumenCierre(s, 'local')).toEqual({ salen: 4, noEncontrados: 2 })
    const p = pedidoDeLado(s, 'local')
    expect(p.tanda).toBe(1)
    expect(p.items.map((x) => [x.product_id, x.quantity])).toEqual([['1', 1], ['2', 1], ['3', 1], ['4', 1]])
    const c = cerrarPreparacion(s, 'local', { ...quien('Camila'), docs: doc('stunned', 7, 's1', 'local') })
    s = c.sol
    expect(c.noEncontrados.map((i) => i.nombre)).toEqual(['BERMUDA SWOOSH', 'GORRA'])
    expect(s.noEncontrado).toEqual({ '5_51': 1, '6_61': 1 })
    expect(s.lados?.local).toMatchObject({ cerrada: true, por: 'Camila', salidas: [{ tanda: 1, docs: [{ numero: 7, ref: 's1:local' }] }] })
    expect(estadoPos(s)).toBe('pendiente')
    expect(s.cambios?.at(-1)?.detalle).toBe('Cerró la preparación de Local: 4 productos → Salida S-7 · 2 no encontrado')
    // El Local la ve en Preparadas con «Recibir»; Marketing y Administración, Pendiente.
    expect(pestanaDe(s, LOC)).toBe('preparadas')
    expect(pestanaDe(s, TODO)).toBe('abiertas')
    expect(botonFila(s, { vis: LOC, prepara: LOC, recibe: true })).toEqual({ texto: 'Recibir', accion: 'recibir' })
    // ⛔ se puede volver a cerrar un lado cerrado.
    expect(cerrarPreparacion(s, 'local', { ...quien('x'), docs: [] }).sol).toBe(s)
  })

  it('el Local recibe lo suyo sin esperar al Depósito; lo del Depósito que no salió ⛔ se recibe; recibido todo lo suyo, la ve Cerrada', () => {
    let s = cerrarPreparacion(drop3(), 'local', { ...quien('Camila'), docs: doc('stunned', 7, 's1', 'local') }).sol
    expect(escanearRec(s, '779007', EAN, 'local', quien('Camila')).resultado.tipo).toBe('no-esta')
    for (const v of ['1_11', '2_21', '3_31']) s = escanearRec(s, ean(v), EAN, 'local', quien('Camila')).sol
    expect(porRecibir(s, LOC)).toBe(0)
    expect(estadoPos(s)).toBe('pendiente') // para Administración sigue Pendiente: falta el Depósito
    expect(estadoPara(s, LOC)).toBe('cerrada')
    expect(botonFila(s, { vis: LOC, prepara: LOC, recibe: true })).toBeNull()
  })

  it('después cierra el Depósito → Preparada; Administración recibe el resto y se cierra sola', () => {
    let s = cerrarPreparacion(drop3(), 'local', { ...quien('Camila'), docs: doc('stunned', 7, 's1', 'local') }).sol
    for (const v of ['1_11', '2_21', '3_31']) s = escanearRec(s, ean(v), EAN, 'local', quien('Camila')).sol
    s = escanearPrep(s, '779008', EAN, DEP).sol
    s = ajustarPrep(s, 'man_1', 2)
    s = cerrarPreparacion(s, 'deposito', { ...quien('Lorena'), docs: doc('stunned', 9, 's1', 'deposito') }).sol
    expect(estadoPos(s)).toBe('preparada')
    expect(botonFila(s, { vis: TODO, prepara: [], recibe: true })?.texto).toBe('Seguir recibiendo')
    expect(enSalida(s, s.items.find((i) => i.vid === 'man_1')!)).toBe(2) // lo sin código también salió (⛔ al ERP)
    expect(pedidoDeLado(s, 'deposito').items).toEqual([])
    s = escanearRec(s, '779007', EAN, 'deposito', quien('Bruno')).sol
    s = escanearRec(s, '779008', EAN, 'deposito', quien('Bruno')).sol
    const man = s.items.find((i) => i.vid === 'man_1')!
    s = recibirUno(s, man, 'deposito', quien('Bruno')).sol
    const r = recibirUno(s, man, 'deposito', quien('Bruno'))
    expect(r.resultado).toMatchObject({ tipo: 'ok', cerro: true })
    expect(r.sol.estado).toBe('cerrada')
    expect(r.sol.recibio).toMatchObject({ por: 'Bruno' })
  })
})

describe('Agregar productos reabre el lado', () => {
  it('agregar al Local cerrado lo reabre; al cerrar sale una SEGUNDA salida sólo con lo nuevo', () => {
    let s = cerrarPreparacion(drop3(), 'local', { ...quien('Camila'), docs: doc('stunned', 7, 's1', 'local') }).sol
    const a = agregarProducto(s, it_(9, 91, 'BERMUDA BASIC', 'L', 'local'), quien('Sofi'))
    expect(a.reabre).toBe(true)
    s = a.sol
    expect(s.lados?.local?.cerrada).toBe(false)
    expect(estadoLado(s, 'local').estado).toBe('sin_preparar')
    s = escanearPrep(s, 'SKU-9-91', {}, LOC).sol
    expect(pedidoDeLado(s, 'local')).toEqual({ tanda: 2, items: [{ vid: '9_91', product_id: '9', size_id: '91', quantity: 1 }] })
    s = cerrarPreparacion(s, 'local', { ...quien('Camila'), docs: doc('stunned', 8, 's1', 'local', 2) }).sol
    expect(s.lados?.local?.salidas.map((t) => t.docs[0].ref)).toEqual(['s1:local', 's1:local:2'])
    // Lo que había quedado No encontrado ⛔ vuelve a pedirse.
    expect(s.noEncontrado).toEqual({ '4_41': 1, '5_51': 1, '6_61': 1 })
  })

  it('agregar a una Preparada la vuelve Pendiente', () => {
    let s = cerrarPreparacion(drop3(), 'local', { ...quien('C'), docs: [] }).sol
    s = cerrarPreparacion(s, 'deposito', { ...quien('L'), docs: [] }).sol
    expect(estadoPos(s)).toBe('preparada')
    s = agregarProducto(s, it_(8, 81, 'CARGO', 'M', 'deposito'), quien('Sofi')).sol
    expect(estadoPos(s)).toBe('pendiente')
    expect(s.items.find((i) => i.vid === '8_81')!.qty).toBe(2)
  })
})

describe('Recibir con Destino, Cerrar recepción y Sin devolver', () => {
  const preparada = () => {
    const s = cerrarPreparacion(drop3(), 'local', { ...quien('C'), docs: doc('stunned', 7, 's1', 'local') }).sol
    return cerrarPreparacion(s, 'deposito', { ...quien('L'), docs: doc('stunned', 9, 's1', 'deposito') }).sol
  }
  it('el Local recibe siempre en el Local; Administración elige, con Depósito marcado', () => {
    expect(destinoPara(LOC, false)).toBe('local')
    expect(destinoPara(DEP, false)).toBe('deposito')
    expect(destinoPara(TODO, true)).toBe('deposito')
    expect(destinoPara(TODO, true, 'local')).toBe('local')
  })
  it('lo recibido guarda a dónde entró cada unidad', () => {
    let s = preparada()
    s = escanearRec(s, '779001', EAN, 'deposito', quien('Bruno')).sol
    s = escanearRec(s, '779002', EAN, 'local', quien('Bruno')).sol
    expect(s.destinos).toEqual({ '1_11': ['deposito'], '2_21': ['local'] })
  })
  it('Cerrar recepción: sólo Preparada; lo que falta pasa a Sin devolver; desde ahí «Recibir 1» lo saca', () => {
    expect('error' in cerrarRecepcion(drop3(), quien('Bruno'))).toBe(true)
    let s = escanearRec(preparada(), '779001', EAN, 'deposito', quien('Bruno')).sol
    const c = cerrarRecepcion(s, quien('Bruno'))
    if ('error' in c) throw new Error(c.error)
    expect(c.sinDevolver).toBe(3) // racing, burst, hoodie
    s = c.sol
    expect(estadoPos(s)).toBe('cerrada')
    expect(sinDevolver(s).map((i) => i.nombre)).toEqual(['RACING', 'BURST', 'HOODIE'])
    s = escanearRec(s, '779007', EAN, 'deposito', quien('Lorena')).sol
    expect(sinDevolver(s).map((i) => i.nombre)).toEqual(['RACING', 'BURST'])
    expect(s.cambios?.at(-1)?.detalle).toMatch(/Recibió HOODIE · M → Depósito \(sin devolver\)/)
  })
  it('Empezar la recepción de nuevo borra lo recibido y los destinos', () => {
    let s = escanearRec(preparada(), '779001', EAN, 'local', quien('Bruno')).sol
    s = reiniciarRecepcion(s, quien('Bruno'))
    expect([s.devuelto, s.destinos, porRecibir(s)]).toEqual([{}, {}, 4])
  })
  it('si no salió nada de ningún lado, cerrar la preparación la cierra', () => {
    let s: SolicitudPos = { ...drop3(), verif: {} }
    s = cerrarPreparacion(s, 'local', { ...quien('C'), docs: [] }).sol
    s = cerrarPreparacion(s, 'deposito', { ...quien('L'), docs: [] }).sol
    expect(estadoPos(s)).toBe('cerrada')
  })
})

describe('Quién ve qué', () => {
  it('el Local ve sólo las que tienen algo del Local', () => {
    const soloDep: SolicitudPos = { ...drop3(), id: 's3', items: [it_(7, 72, 'HOODIE', 'L', 'deposito')] }
    expect(visibles([drop3(), soloDep], LOC).map((s) => s.id)).toEqual(['s1'])
    expect(visibles([drop3(), soloDep], TODO)).toHaveLength(2)
  })
  it('Eliminar: sólo admin y sólo sin salida', () => {
    expect(puedeEliminar(drop3(), true)).toBe(true)
    expect(puedeEliminar(drop3(), false)).toBe(false)
    const conS = cerrarPreparacion(drop3(), 'local', { ...quien('C'), docs: doc('stunned', 7, 's1', 'local') }).sol
    expect(conSalida(conS)).toBe(true)
    expect(puedeEliminar(conS, true)).toBe(false)
  })
})

describe('Las de antes del 13-dic se leen igual', () => {
  it('una «cargada» con su salida del ERP es un lado cerrado con todo lo preparado; «devuelta» es Cerrada', () => {
    const vieja: SolicitudPos = { ...drop3(), estado: 'cargada', ventas: { local: { id: 'erp:S-5', erp: 'S-5', linea: 'stunned' } }, items: drop3().items.filter((i) => i.origen === 'local') }
    expect(estadoPos(vieja)).toBe('preparada')
    expect(enSalida(vieja, vieja.items[0])).toBe(1)
    expect(porRecibir(vieja)).toBe(3)
    expect(devolucionesErpDe(vieja).map((e: any) => e.ref)).toEqual(['s1:local'])
    expect(estadoPos({ ...vieja, estado: 'devuelta' })).toBe('cerrada')
  })
})

describe('Areben Gestión: lo recibido, por tanda y con su destino', () => {
  it('reparte lo recibido entre las tandas en orden, con el depósito de cada unidad, y sólo lo que el motor todavía ⛔ tiene', () => {
    let s = cerrarPreparacion(drop3(), 'local', { ...quien('C'), docs: doc('stunned', 7, 's1', 'local') }).sol
    s = agregarProducto(s, it_(1, 11, 'REMERA NN', 'L', 'local'), quien('Sofi')).sol // 2 de la misma
    s = escanearPrep(s, '779001', EAN, LOC).sol
    s = cerrarPreparacion(s, 'local', { ...quien('C'), docs: doc('stunned', 8, 's1', 'local', 2) }).sol
    s = escanearRec(s, '779001', EAN, 'deposito', quien('Bruno')).sol // 1ª unidad → Depósito (tanda 1)
    s = escanearRec(s, '779001', EAN, 'local', quien('Bruno')).sol    // 2ª unidad → Local (tanda 2)
    const [t1, t2] = devolucionesErpDe(s)
    expect([t1.ref, t2.ref]).toEqual(['s1:local', 's1:local:2'])
    const r1 = [{ n: 1, product_id: 1, size_id: 11, cantidad: 1, devuelta: 0, consumida: 0, danada: 0, perdida: 0 }]
    expect(t1.devolver(r1)).toEqual([{ n: 1, cantidad: 1, deposito: 'deposito' }])
    expect(t2.devolver(r1)).toEqual([{ n: 1, cantidad: 1, deposito: 'local' }])
    // Ya anotada en el motor ⇒ nada (correrlo dos veces ⛔ anota dos veces).
    expect(t1.devolver([{ ...r1[0], devuelta: 1 }])).toEqual([])
    expect(salidaCompleta(r1, t1.devolver(r1))).toBe(true)
  })
  it('la referencia de la 1ª tanda es la de siempre', () => {
    expect([refSalida('s1', 'local', 1), refSalida('s1', 'deposito', 3)]).toEqual(['s1:local', 's1:deposito:3'])
  })
})

describe('Cerrar preparación en el servidor: una salida por línea', () => {
  const b = (o: Record<string, unknown> = {}) => ({ store: 'zattia', origen: 'local', solicitudId: 's9', tanda: 1, salida: { kind: 'sesionfotos' }, comments: 'desfile',
    items: [{ product_id: 1, size_id: 10, quantity: 1 }, { product_id: 2, size_id: 20, quantity: 2 }], ...o })
  const lineas = new Map([[1, 'zattia'], [2, 'stunned']])
  it('Zattia + Stunned en la misma solicitud: dos salidas, cada una con lo suyo', () => {
    const r: any = solicitudErpDe(b(), 'zattia', lineas, ['zattia', 'stunned'])
    expect(r.salidas.map((x: any) => [x.linea, x.ref, x.renglones.map((y: any) => [y.product_id, y.cantidad])])).toEqual([
      ['zattia', 's9:local', [[1, 1]]], ['stunned', 's9:local', [[2, 2]]],
    ])
  })
  it('la 2ª tanda lleva su número; una línea sin corte frena', () => {
    const r: any = solicitudErpDe(b({ tanda: 2 }), 'zattia', lineas, ['zattia', 'stunned'])
    expect(r.salidas[0].ref).toBe('s9:local:2')
    expect((solicitudErpDe(b(), 'zattia', lineas, ['zattia']) as any).error).toMatch(/stunned/)
    expect(solicitudErpDe(b(), 'zattia', lineas, [])).toBeNull()
  })
  it('sin tanda, la solicitud sigue como antes (una sola línea)', () => {
    expect((solicitudErpDe(b({ tanda: undefined }), 'zattia', lineas, ['zattia', 'stunned']) as any).error).toMatch(/mezcla/)
  })
})

describe('No encontrado → alertas', () => {
  it('uno por producto con variante, con su lado y quién cerró', () => {
    const s = cerrarPreparacion(drop3(), 'local', { ...quien('Camila'), docs: [] }).sol
    const ne = noEncontradosDe([s], 'stunned')
    expect(ne.map((x: any) => [x.name, x.size, x.lado, x.cant, x.persona])).toEqual([['BERMUDA BASIC', 'M', 'local', 1, 'Camila'], ['BERMUDA SWOOSH', 'M', 'local', 1, 'Camila'], ['GORRA', 'U', 'local', 1, 'Camila']])
  })
})

describe('No encontrado de fotos → alerta y tarea «Verificar stock · producto · lado»', () => {
  const ne = (o: Record<string, unknown> = {}) => ({ solicitud: 's1', store: 'stunned', lado: 'local', vid: '5_51', pid: '5', sid: '51', sku: 'STU-BER-3', name: 'BERMUDA SWOOSH', size: 'M', cuando: '2026-12-13T15:00:00.000Z', persona: 'Camila', cant: 1, ...o })
  it('abre una por producto y lado (la del Local con su clave), y contar dos veces la misma solicitud ⛔ suma', async () => {
    const { alertasDeSolicitudes, noEncontradosVivos, cierresPorAjuste } = await import('@/lib/alertas/core.core.js')
    const [a] = alertasDeSolicitudes([ne()], [], '2026-12-13T16:00:00.000Z')
    expect([a.clave, a.store, a.linea, a.titulo, a.datos.lado, a.datos.fuente]).toEqual(['no-encontrado:zattia:5_51:local', 'zattia', 'stunned', 'BERMUDA SWOOSH · M', 'local', 'fotos'])
    expect(alertasDeSolicitudes([ne()], [{ ...a, id: 'x' }], '2026-12-13T17:00:00.000Z')).toEqual([])
    const [d] = alertasDeSolicitudes([ne({ lado: 'deposito' })], [], '2026-12-13T16:00:00.000Z')
    expect(d.clave).toBe('no-encontrado:zattia:5_51') // la misma que Reposición
    // La etiqueta de Reposición ⛔ la pone lo que faltó en el Local.
    expect(Object.keys(noEncontradosVivos([a, d], 'stunned'))).toEqual(['5_51'])
    expect(noEncontradosVivos([a], 'stunned')).toEqual({})
    // La cierra un ajuste en el Local, ⛔ uno en el Depósito.
    const aj = (deposito: string) => ({ store: 'zattia', product_id: 5, size_id: 51, numero: 12, motivo: 'faltante_robo', resuelto_en: '2026-12-14T10:00:00Z', resuelto_por: 'Lorena', deposito })
    expect(cierresPorAjuste([{ ...a, id: 'x' }], [aj('deposito')], '2026-12-14T11:00:00Z')).toEqual([])
    expect(cierresPorAjuste([{ ...a, id: 'x' }], [aj('local')], '2026-12-14T11:00:00Z')).toHaveLength(1)
  })
  it('la tarea de la Agenda dice el lado y de dónde viene', async () => {
    const { alertasDeSolicitudes } = await import('@/lib/alertas/core.core.js')
    const { tareaDe } = await import('@/lib/alertas/agenda-no-encontrado.core.js')
    const [a] = alertasDeSolicitudes([ne()], [], '2026-12-13T16:00:00.000Z')
    const t = tareaDe(a, '2026-12-13')
    expect(t.titulo).toBe('Verificar stock: BERMUDA SWOOSH · M · Stunned · Local')
    expect(t.cuerpo).toMatch(/^No se encontró en la preparación de la sesión de fotos del 13\/12 \(Camila\)\. SKU STU-BER-3\./)
    expect(t.cuerpo).toMatch(/Buscalo en el Local\. Si no está, hacé el ajuste de stock en el Local/)
  })
})
