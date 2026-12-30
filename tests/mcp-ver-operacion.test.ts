import { describe, expect, it } from 'vitest'
import { DIAS_ARRASTRE } from '@/lib/agenda/tipos'
import { VENTANA_ARRASTRE } from '@/lib/agenda/pendientes.core.js'
import { ajustesPara, canceladosPara, movimientosPara, noEncontradosPara, reposicionesPara, tareasPara, transferenciasPara } from '@/lib/mcp/ver-operacion.core.js'
import { armarHistorial } from '@/lib/erp/historial-prenda.core.js'
import { armarTransferencia, noAlcanza, puntasDe } from '@/lib/mcp/transferencia.core.js'

const ahora = Date.parse('2026-12-30T18:00:00Z')
const filas = [
  { id: '10/1', producto: '10', talle: '1', nombre: 'REMERA', talleNombre: 'S', sku: 'R-S', barcode: '111', linea: 'zattia', deps: { local: 5, deposito: 1 } },
  { id: '30/1', producto: '30', talle: '1', nombre: 'BUZO', talleNombre: 'M', sku: 'STU-1', barcode: '333', linea: 'stunned', deps: { local: 1 } },
]
const texto = (x: unknown) => JSON.stringify(x)

describe('movimientos', () => {
  const mov = (id: number, mas: object) => ({ id, deposito: 'local', cantidad: 1, tipo: 'ingreso', origen: 'recepcion', origen_ref: 'x', ocurrido_en: '2026-12-30T12:00:00Z', hora_exacta: true, detalle: {}, ...mas })
  const uuid = '05b02f23-10ce-4bb6-987f-a80a1741b0dd'
  const h = armarHistorial({
    movimientos: [mov(1, { cantidad: 9, ocurrido_en: '2026-10-01T12:00:00Z' }), mov(2, { cantidad: -1, tipo: 'venta', origen: 'motor', origen_ref: `${uuid}:1` }), mov(3, { cantidad: -2, tipo: 'ajuste', origen: 'ajuste', origen_ref: `${uuid}:1` })],
    ventas: new Map([[uuid, { numero: 77, origen: 'caja', canal: 'local', usuario: 'karenf', cliente: 'MARIA PEREZ' }]]),
    ajustes: new Map([[uuid, { numero: 5, motivo: 'otro', detalle: 'PARA LAVAR', creado_por: 'Lorena Reyes' }]]),
  })
  const p = { variante: { nombre: 'REMERA', talle: 'S', sku: 'R-S' }, dias: 30, ahora }
  it('dice qué fue, cuántos quedaron y quién, ⛔ el cliente', () => {
    const r = movimientosPara(h, p)
    expect(r.movimientos.map((m) => [m.que, m.numero, m.cantidad, m.quedaron])).toEqual([['Ajuste', 'A-5', -2, 6], ['Venta', '#77', -1, 8]])
    expect(r.movimientos[0]).toMatchObject({ cuando: '2026-12-30 09:00', quien: 'Lorena Reyes', ubicacion: 'Local' })
    expect(r.hay_ahora).toEqual({ Local: 6 })
    expect(texto(r)).not.toMatch(/MARIA/)
  })
  it('por tipo y por días', () => {
    expect(movimientosPara(h, { ...p, grupo: 'ajustes' }).total).toBe(1)
    expect(movimientosPara(h, { ...p, dias: 100 }).total).toBe(3)
  })
})

it('ajustes: los de acá y los del monitor; el conteo de la otra línea no aparece', () => {
  const a = (numero: number, ref: string | null) => ({ numero, motivo: 'conteo', deposito: 'deposito', estado: 'aplicado', detalle: 'Conteo', ref, creado_en: '2026-12-29T15:00:00Z', renglones: [{ product_id: 10, size_id: 1, sku: 'R-S', antes: 3, contado: 5, diferencia: 2 }] })
  const sesiones = [{ ubicacion: 'Deposito ', fecha_aplicado: '2026-12-15T14:00:00Z', detalle: [{ barcode: '333', producto: 'BUZO', variante: 'M', diferencia: 0 }] }]
  const z = ajustesPara({ ajustes: [a(9, 'conteo:mcp:x'), a(8, null)], sesiones }, { filas, marca: 'zattia' })
  expect(z.ajustes.map((x) => [x.identificador, x.hecho_en, x.unidades])).toEqual([['A-9', 'Claude', 2], ['A-8', 'Monitor', 2]])
  expect(z.ajustes[0].productos[0]).toEqual({ producto: 'REMERA', talle: 'S', sku: 'R-S', habia: 3, contado: 5, diferencia: 2 })
  expect(z.conteos_de_deposito).toBeUndefined()
  expect(ajustesPara({ ajustes: [], sesiones }, { filas, marca: 'stunned' }).conteos_de_deposito).toMatchObject([{ talles_contados: 1, con_diferencia: 0, productos: ['BUZO'] }])
})

describe('reposición', () => {
  const ar = (mas: object) => ({ id: 'ra1', store: 'zattia', linea: 'zattia', sentido: 'llevar', persona: 'Lorena Reyes', estado: 'transferido', creado_en: '2026-12-30T11:00:00Z', cerrado_en: '2026-12-30T12:00:00Z',
    pedido: [{ vid: '10_1', pid: '10', sid: '1', name: 'REMERA', size: 'S', sku: 'R-S', cant: 2, ubic: '6-1', nros: ['CB-1 · MARIA'] }], escaneos: {}, faltantes: { '10_1': 'no-estaba' }, transfer: { tandas: [{ erp: 82, prendas: {} }] }, ...mas })
  const p = { marca: 'zattia', base: 'zattia', dias: 7, ahora }
  it('por defecto las sin terminar, aunque sean viejas; las transferidas, por fecha', () => {
    const l = [ar({}), ar({ id: 'ra2', estado: 'en_curso', creado_en: '2026-11-01T11:00:00Z' }), ar({ id: 'ra3', creado_en: '2026-11-01T11:00:00Z' }), ar({ id: 'ra4', linea: 'stunned' })]
    expect(reposicionesPara(l, p).reposiciones.map((r) => r.estado)).toEqual(['Preparándose'])
    const t = reposicionesPara(l, { ...p, estado: 'transferidas' }).reposiciones
    expect(t).toHaveLength(1)
    expect(t[0]).toMatchObject({ de: 'Depósito', a: 'Local', transferencias: ['T-82'], productos: [{ pedida: 2, preparada: 0, estante: '6-1', quedo: 'No encontrado' }] })
    expect(texto(t)).not.toMatch(/MARIA/)
  })
  it('No encontrado: de su marca, ⛔ dice cuánto figura en el sistema', () => {
    const r = noEncontradosPara([{ tipo: 'no-encontrado', store: 'bdi', linea: 'bdi', titulo: 'x', datos: { name: 'FUNDA', size: '15', veces: 3, primera: '2026-12-24', ultima: '2026-12-30', sistema: 44 } }, { store: 'zattia', linea: 'stunned', titulo: 'y', datos: {} }], { marca: 'bdi' })
    expect(r.no_encontrados).toEqual([{ producto: 'FUNDA', talle: '15', sku: null, donde_se_busco: 'Depósito', veces: 3, primera_vez: '2026-12-24', ultima_vez: '2026-12-30', quien: null }])
  })
})

it('transferencias: la nota de otro no sale, la suya sí', () => {
  const d = (numero: number, creada_por: string) => ({ numero, estado: 'recibida', desde: 'local', hacia: 'deposito', origen: 'libre', creada_por, creada_en: '2026-12-29T12:00:00Z', recibida_en: '2026-12-29T12:01:00Z', recibida_por: creada_por, nota: `nota ${creada_por}`, diferencias: [], renglones: [{ product_id: 10, size_id: 1, sku: 'R-S', pedida: 2, armada: 2, enviada: 2, recibida: 2 }] })
  const r = transferenciasPara([d(2, 'Lorena Reyes'), d(1, 'Bruno')], { filas, nombres: ['Lorena', 'Lorena Reyes'], dias: 7, ahora }).transferencias
  expect(r.map((x) => [x.identificador, x.estado, x.nota])).toEqual([['T-2', 'Recibida', 'nota Lorena Reyes'], ['T-1', 'Recibida', undefined]])
  expect(r[0].productos[0]).toMatchObject({ producto: 'REMERA', salio: 2, llego: 2 })
})

describe('tareas', () => {
  const item = (id: string, mas: object = {}) => ({ id, clase: 'pendiente', titulo: id, cuerpo: '', regla: { tipo: 'unica', fecha: '2026-12-21' }, marcas: [], activo: true, created_at: '2026-12-20T10:00:00Z', datos: { arrastra: true }, ...mas })
  it('lo que viene de antes sigue pendiente; lo tildado hoy sale como hecho; el monto no sale', () => {
    const r = tareasPara({ items: [item('contar'), item('lavar'), item('Devolver · $ 22.960 · BDI'), item('mañana', { regla: { tipo: 'unica', fecha: '2026-12-31' } })], alertas: new Map(),
      hechos: [{ item_id: 'lavar', fecha: '2026-12-21', usuario: 'Lorena Reyes', nota: null, hecho_at: '2026-12-30T14:00:00Z' }] }, { hoy: '2026-12-30' })
    expect(r.pendientes.map((t) => t.tarea).sort()).toEqual(['Devolver · $ (el monto está en la Agenda) · BDI', 'contar'].sort())
    expect(r.pendientes[0].viene_del).toBe('2026-12-21')
    expect(r.hechas_hoy).toMatchObject([{ tarea: 'lavar', hecha_el: '2026-12-30 11:00' }])
  })
  it('🔑 mira para atrás lo mismo que la pantalla', () => expect(VENTANA_ARRASTRE).toBe(DIAS_ARRASTRE))
})

it('cancelados: de su marca y sin el cliente', () => {
  const p = (tienda: string) => ({ tienda, tn_id: '1', numero: 7771, cliente: 'MARIA PEREZ', cancelado_en: '2026-12-28T12:00:00Z', dias: 2, atrasado: true, empaquetado_en: 'logistica', deposito: 'deposito', lineas: [{ nombre: 'REMERA', talleNombre: 'S', sku: 'R-S', unidades: 1 }] })
  const r = canceladosPara([p('zattia'), p('stunned')], { marca: 'zattia' })
  expect(r).toMatchObject({ total: 1, unidades: 1, pedidos: [{ pedido: 'Tienda Nube 7771', vuelve_a: 'Depósito' }] })
  expect(texto(r)).not.toMatch(/MARIA/)
  expect(canceladosPara([p('zattia')], { marca: 'zattia', buscar: '7771' }).total).toBe(1)
})

describe('transferir de Local a Depósito', () => {
  const armar = (cantidad: unknown, hay = 5, id = '10/1') => armarTransferencia({ marca: 'zattia', productos: [{ id, cantidad }], nota: '' }, { filas, niveles: new Map([['10:1', hay]]) }) as { error?: string; transferencia?: { renglones: { cantidad: number }[] } }
  it('🔴 no deja sacar más de lo que hay en el Local', () => {
    expect(armar(5).transferencia?.renglones[0].cantidad).toBe(5)
    expect(armar(6).error).toMatch(/no alcanza: REMERA S \(hay 5, son 6\)/)
    expect(noAlcanza([{ product_id: 10, size_id: 1, nombre: 'REMERA', talle: 'S', cantidad: 1 }], new Map())).toMatch(/hay 0/)
  })
  it('cantidad rara o producto de otra marca: no', () => {
    for (const x of [0, -1, 1.5, '2', undefined]) expect(armar(x).error).toMatch(/no se entiende/)
    expect(armar(1, 5, '30/1').error).toMatch(/No encuentro/)
  })
  it('el Depósito de BDI es el minorista', () => expect(puntasDe('bdi')).toEqual({ desde: 'local', hacia: 'deposito_minorista' }))
})
