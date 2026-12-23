// Recibir escaneando (Bruno 23-dic, maqueta v6): las reglas de la ventana, quién recibe y a dónde despacha el servidor.
import { describe, expect, it, vi } from 'vitest'
import { avisoRecibido, escaneo, pendientesDe, pideDeMas, recibidoTexto, renglonesDe, sePuedeRecibir, sinEscanear, unidadesDe } from '@/lib/erp/recibir.core.js'
import { permisoErpDe, puedeErp } from '@/lib/permisos.core.js'
import { filasDeCambio } from '@/lib/erp/posventa.core.js'
import { filaDeDevolucion } from '@/lib/erp/devolucion.core.js'
import { mensajeFalla, mensajeGuardado } from '@/lib/erp/falla-envio.core.js'
import { accionRecibir } from '../api/_erp-posventa-recibir.js'

const PROD = [{ n: 1, nombre: 'CORPIÑO · M', quedan: 1, codigos: ['BKC-1-M', '111'], online: false }, { n: 2, nombre: 'BOMBACHA · M', quedan: 2, codigos: ['222'], online: true }]
const U = unidadesDe(PROD)
const scan = (e: Record<string, string>, c: string, falla = false) => escaneo(U, e, c, falla) as { estados: Record<string, string>; aviso: string | null }

describe('el escaneo', () => {
  it('una fila por unidad; el código, sin guiones ni mayúsculas; entra «Para vender»', () => {
    expect(U.map((u) => u.id)).toEqual(['1:0', '2:0', '2:1'])
    expect(scan({}, 'bkc1m').estados).toEqual({ '1:0': 'vender' })
    const dos = scan(scan({}, '222').estados, '222')
    expect(dos.estados).toEqual({ '2:0': 'vender', '2:1': 'vender' })
    expect(scan(dos.estados, '222')).toEqual({ estados: dos.estados, aviso: 'Ese producto ya está escaneado.' })
    expect(scan({}, 'OTRO')).toEqual({ estados: {}, aviso: 'Ese producto no es de este pedido. No se suma.' })
    expect(scan({}, '  ')).toEqual({ estados: {}, aviso: null })
  })
  it('en una falla ⛔ hay estado puesto: se elige, y al completar alguno es el de la falla', () => {
    const e = scan({}, '111', true).estados
    expect(e).toEqual({ '1:0': '' })
    const base = { origen: 'cambio', unidades: U, donde: 'local', conFalla: true }
    expect(sePuedeRecibir({ ...base, estados: e })).toBe(false)
    expect(sePuedeRecibir({ ...base, estados: { '1:0': 'vender' } })).toBe(true) // faltan otros: puede ser uno de ésos
    const todos = { '1:0': 'vender', '2:0': 'vender', '2:1': 'vender' }
    expect(sePuedeRecibir({ ...base, estados: todos })).toBe(false)
    expect(sePuedeRecibir({ ...base, estados: todos, yaConFalla: true })).toBe(true)
    expect(sePuedeRecibir({ ...base, estados: { ...todos, '2:1': 'falla' } })).toBe(true)
  })
  it('sin «Llegó a» o sin escanear ⛔ se recibe', () => {
    expect(sePuedeRecibir({ origen: 'cambio', unidades: U, donde: null, estados: { '1:0': 'vender' } })).toBe(false)
    expect(sePuedeRecibir({ origen: 'cambio', unidades: U, donde: 'local', estados: {} })).toBe(false)
  })
  it('la devolución con un usado pide qué se hace y qué tiene; con falla, sólo qué tiene', () => {
    expect(pideDeMas('devolucion', { a: 'usado' })).toEqual({ nota: true, decision: true })
    expect(pideDeMas('devolucion', { a: 'usado', b: 'falla' })).toEqual({ nota: true, decision: false })
    expect(pideDeMas('cambio', { a: 'falla' })).toEqual({ nota: false, decision: false })
    const x = { origen: 'devolucion', unidades: U, donde: 'local', estados: { '1:0': 'usado' }, nota: 'manchada', pagado: 1000 }
    expect(sePuedeRecibir(x)).toBe(false)
    expect(sePuedeRecibir({ ...x, decision: 'todo' })).toBe(true)
    expect(sePuedeRecibir({ ...x, decision: 'parte', monto: 1000 })).toBe(false)
    expect(sePuedeRecibir({ ...x, decision: 'parte', monto: 900 })).toBe(true)
  })
  it('renglones por producto y estado, lo que falta y el aviso final', () => {
    expect(renglonesDe(U, { '1:0': 'vender', '2:0': 'vender', '2:1': 'falla' })).toEqual([{ n: 1, cantidad: 1, estado: 'vender' }, { n: 2, cantidad: 1, estado: 'vender' }, { n: 2, cantidad: 1, estado: 'falla' }])
    expect(sinEscanear(U, { '1:0': 'vender' })).toEqual(['BOMBACHA · M', 'BOMBACHA · M'])
    expect(avisoRecibido({ titulo: 'Pedido #7632', donde: 'local', estados: { a: 'vender', b: 'falla' }, quedan: 1 })).toBe('Pedido #7632: recibido en Local · 1 para vender · 1 con falla · 1 sigue en A recibir.')
    expect(recibidoTexto([{ nombre: 'A', cantidad: 1, estado: 'vender' }, { nombre: 'B', cantidad: 2, estado: 'falla' }])).toBe('A: Para vender · B × 2: Con falla')
    expect(pendientesDe([{ n: 1, nombre: 'A', cantidad: 2 }, { n: 2, nombre: 'B', cantidad: 1 }], [{ n: 1, cantidad: 1 }, { n: 2, cantidad: 1 }])).toEqual([{ n: 1, nombre: 'A', cantidad: 1 }])
  })
})

describe('las filas del panel', () => {
  const c = { id: 'c1', venta_id: 'v', marca: 'zattia', camino: 'inversa', transporte: 'Andreani', creado_en: 'x', sale: [{ n: 1, nombre: 'VIEJO A', cantidad: 1 }, { n: 2, nombre: 'VIEJO B', cantidad: 1 }], entra: [{ n: 1, nombre: 'NUEVO', cantidad: 1 }] }
  it('lo que vuelve es lo que tenía la clienta y lo que sale es lo nuevo; recibido en parte, sólo lo que falta', () => {
    expect(filasDeCambio(c).map((f) => f.producto)).toEqual(['VIEJO A · VIEJO B', 'NUEVO'])
    expect(filasDeCambio({ ...c, recepciones: [{ n: 1, cantidad: 1 }] })[0].producto).toBe('VIEJO B')
  })
  it('«Recibir» sale cuando ya se espera: la inversa, con el nuevo despachado; «Vuelve primero», con su etiqueta', () => {
    expect(filasDeCambio(c)[0].recibir).toBeUndefined()
    expect(filasDeCambio({ ...c, salio_en: 'x' })[0].recibir).toEqual({ origen: 'cambio', id: 'c1' })
    expect(filasDeCambio({ ...c, camino: 'primero' })[0].recibir).toBeUndefined()
    expect(filasDeCambio({ ...c, camino: 'primero', seguimiento_vuelta: 'CU1' })[0].recibir).toEqual({ origen: 'cambio', id: 'c1' })
    const d = { id: 'd1', venta_id: 'v', venta_numero: 1, marca: 'zattia', lineas: [{ n: 1, nombre: 'A', cantidad: 1 }], creado_en: 'x' }
    expect(filaDeDevolucion({ ...d, estado: 'vuelve' }).recibir).toEqual({ origen: 'devolucion', id: 'd1' })
    expect(filaDeDevolucion({ ...d, estado: 'pendiente' }).recibir).toBeUndefined()
  })
})

const quien = (funcion: string[]) => ({ name: 'X', admin: false, cuenta: null, funcion, acceso: { bdi: { erp: true }, zattia: { erp: true } } })
describe('quién recibe', () => {
  it('la puerta es la del panel; adentro, `desarmar` (Local y Depósito) o `posventa` (Administración)', async () => {
    expect(permisoErpDe({ method: 'GET', vista: 'posventa-recibir' })).toBe('posventa-ver')
    expect(permisoErpDe({ method: 'POST', accion: 'posventa-recibir' })).toBe('posventa-ver')
    // Cargar, editar y cerrar siguen siendo de Administración.
    for (const a of ['posventa-cargar', 'posventa-codigo', 'posventa-cerrar', 'posventa-productos']) expect(permisoErpDe({ method: 'POST', accion: a })).toBe('posventa')
    const body = { marca: 'zattia', origen: 'incidencia', id: '00000000-0000-4000-8000-000000000001', ref: 'recibir-1', donde: 'local', renglones: [{ n: 1, estado: 'vender' }] }
    const conMotor = vi.fn(async () => ({ ok: false, error: { codigo: 'CERRADA', mensaje: 'La incidencia ya está cerrada' } }))
    for (const [f, st] of [['local', 409], ['deposito', 409], ['administracion', 409], ['consulta', 403], ['mayorista', 403]] as const) {
      const r = await accionRecibir({ body, usuario: 'x', puede: (v: string) => puedeErp(quien([f]), 'zattia', v) }, { conMotor }) as { status: number }
      expect([f, r.status]).toEqual([f, st])
    }
    const si = { usuario: 'x', puede: () => true }
    for (const mal of [{ donde: null }, { renglones: [] }, { origen: 'otro' }, { id: 'x' }, { ref: '' }, { marca: 'otra' }]) expect(((await accionRecibir({ body: { ...body, ...mal }, ...si }, { conMotor })) as { status: number }).status).toBe(400)
  })
})

describe('los mensajes de una falla con dos productos (Tablero 1248)', () => {
  it('en plural, y con uno sigue igual', () => {
    expect(mensajeFalla('dinero', { marca: 'bdi', monto: 1000, unidades: 2 })).toContain('Las fundas son tuyas, podés quedártelas.')
    expect(mensajeFalla('util', { marca: 'zattia', unidades: 2 })).toContain('tus productos presentan una falla estética y lamentamos que te hayan llegado así')
    expect(mensajeFalla('consulta', { marca: 'bdi', unidades: 2 })).toContain('te enviamos otras iguales, sin costo')
    expect(mensajeFalla('enviar', { marca: 'zattia', unidades: 3 })).toContain('preparando tus productos nuevos, sin costo')
    expect(mensajeFalla('enviar', { marca: 'zattia', unidades: 3 })).toContain('Los que tenés son tuyos, no hace falta que los devuelvas')
    expect(mensajeGuardado({ marca: 'bdi', estado: 'rechazada', lineas: [{ cantidad: 2 }] })?.texto).toContain('lo que presentan tus fundas')
    for (const k of ['foto', 'recibido', 'rechazo', 'local', 'util', 'consulta', 'cupon', 'dinero', 'enviar', 'todo', 'mal_preparado', 'no_contesta']) {
      for (const marca of ['bdi', 'zattia']) expect(mensajeFalla(k, { marca, unidades: 1 })).toBe(mensajeFalla(k, { marca }))
    }
  })
})
