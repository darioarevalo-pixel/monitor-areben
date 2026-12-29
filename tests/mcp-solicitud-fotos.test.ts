import { describe, expect, it } from 'vitest'
import { armarSolicitudFotos } from '@/lib/mcp/solicitud-fotos.core.js'
import { agregarManual, draftVacio, procesarDraft, setVarQty, traerVariante } from '@/lib/sesionfotos/draft'
import { conEstadoPos, type SolicitudPos } from '@/lib/sesionfotos/pos'
import type { Producto, Variante } from '@/lib/etl/tipos'

const fila = (producto: string, talle: string, nombre: string, talleNombre: string, local: number, deposito: number, linea = 'zattia') => ({
  id: `${producto}/${talle}`, producto, talle, nombre, talleNombre, sku: `SKU-${producto}-${talle}`, linea, deps: { local, deposito }, disponible: local + deposito, enPedidos: 0,
})
const filas = [
  fila('10', '1', 'BOMBACHA JULIET', 'S', 0, 4), fila('10', '2', 'BOMBACHA JULIET', 'M', 3, 0), fila('11', '1', 'REMERA', 'U', 5, 5),
  fila('20', '1', 'BUZO', 'M', 2, 2, 'stunned'), fila('12', '1', 'AGOTADO', 'S', 0, 0),
]
const x = { filas, marcas: ['zattia', 'stunned'], id: 'abc', ahora: 1798560000000, persona: 'Persona Prueba' }
const armar = (p: object, mas: object = {}) => armarSolicitudFotos({ marca: 'zattia', motivo: 'Drop', ...p } as never, { ...x, ...mas }) as { error?: string; solicitud: Record<string, unknown> & { items: unknown[] }; avisos: string[] }

describe('la solicitud del MCP', () => {
  it('es la misma que guarda «Nueva solicitud»', () => {
    const variantes = filas.map((f) => ({ id: `${f.producto}_${f.talle}`, pid: f.producto, sid: f.talle, name: f.nombre, size: f.talleNombre, sku: f.sku, barcode: '', local: f.deps.local, deposito: f.deps.deposito, stock: f.disponible })) as unknown as Variante[]
    const productos = [...new Set(filas.map((f) => f.producto))].map((id) => ({ id, name: filas.find((f) => f.producto === id)!.nombre, cat: '' })) as unknown as Producto[]
    let d = draftVacio('Sesión de fotos', 'retornable', null)
    d = traerVariante(d, '10', '10_1', variantes, productos)
    d = traerVariante(d, '10', '10_2', variantes, productos)
    d = traerVariante(d, '11', '11_1', variantes, productos)
    d = setVarQty(d, '11', '11_1', 2)
    d = agregarManual(d, 'abc0', 'Collar de la modelo', 1)
    const pantalla = conEstadoPos(procesarDraft({ ...d, desc: 'Drop' }, 'deposito', { id: 'abc', fecha: new Date(x.ahora - 3 * 3600_000).toISOString().slice(0, 10), creado: x.ahora, creadoPor: x.persona }) as SolicitudPos)
    const { solicitud } = armar({ productos: [{ id: '10/1' }, { id: '10/2' }, { id: '11/1', cantidad: 2 }], sin_codigo: [{ descripcion: 'Collar de la modelo' }] })
    const { via, ...igual } = solicitud
    expect(via).toBe('mcp')
    // El orden de los renglones ⛔ dice nada: la pantalla los ordena por talle.
    const ordenada = (o: { items: unknown[] }) => ({ ...o, items: [...(o.items as { vid: string }[])].sort((a, b) => a.vid.localeCompare(b.vid)) })
    expect(ordenada(igual as never)).toEqual(ordenada(pantalla as never))
  })

  it('no arma lo que no puede', () => {
    expect(armar({ motivo: ' ', productos: [{ id: '10/1' }] }).error).toMatch(/motivo/)
    expect(armar({}).error).toMatch(/agregar productos/)
    expect(armar({ productos: [{ id: '99/9' }] }).error).toMatch(/No encuentro/)
    expect(armar({ productos: [{ id: '10/1' }, { id: '10/1' }] }).error).toMatch(/dos veces/)
    expect(armar({ productos: [{ id: '12/1' }] }).error).toMatch(/no tiene stock/)
    for (const cantidad of [0, -1, 1.5, 51, '2']) expect(armar({ productos: [{ id: '10/1', cantidad }] }).error).toMatch(/cantidad/)
    expect(armar({ sin_codigo: [{ descripcion: '7791234567890' }] }).error).toMatch(/parece un código/)
  })

  it('un producto de otra marca entra sólo si la clave la tiene', () => {
    expect(armar({ productos: [{ id: '20/1' }] }).error).toBeUndefined()
    expect(armar({ productos: [{ id: '20/1' }] }, { marcas: ['zattia'] }).error).toMatch(/No encuentro/)
  })

  it('avisa si se pide más de lo que hay', () => {
    expect(armar({ productos: [{ id: '10/1', cantidad: 5 }] }).avisos).toEqual(['BOMBACHA JULIET S: se piden 5 y hay 4.'])
  })
})
