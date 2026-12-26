/**
 * Lo que se cargó y todavía no subió. En las galerías de Flores la señal se corta: todo se guarda PRIMERO en el celular
 * (IndexedDB, con sus fotos) y después se sube; si falla, queda acá y se reintenta.
 *
 * 🔑 Cada guardado lleva un sello nuevo: si la compra se edita mientras se está subiendo, al terminar esa subida la
 * versión nueva sigue en la cola y ⛔ se pierde.
 * 🔑 En orden: el proveedor nuevo sube antes que su compra.
 */
import { almacenActivo } from '@/lib/almacen'
import type { RespuestaNueva } from '@/lib/compra-sugerida/tipos'
import type { Compra } from './tipos'

export type ProveedorNuevo = { id: string; nombre: string; whatsapp: string }
export type EnCola = { sello: string; error?: string } & (
  | { tipo: 'compra'; marca: string; compra: Compra }
  | { tipo: 'proveedor'; marca: string; proveedor: ProveedorNuevo }
  | { tipo: 'respuesta'; marca: string; respuesta: RespuestaNueva }
)
type Nuevo = { tipo: 'compra'; marca: string; compra: Compra } | { tipo: 'proveedor'; marca: string; proveedor: ProveedorNuevo } | { tipo: 'respuesta'; marca: string; respuesta: RespuestaNueva }

export type Subidores = {
  compra: (c: Compra, alSubir: (c: Compra) => Promise<void>) => Promise<Compra>
  proveedor: (marca: string, p: ProveedorNuevo) => Promise<unknown>
  respuesta: (marca: string, r: RespuestaNueva) => Promise<unknown>
  /** ¿El servidor contestó que no? (⛔ es falta de señal: se muestra). */
  esRechazo: (e: unknown) => boolean
}

const CLAVE = 'compras-flores:cola'
const idDe = (x: Nuevo) => (x.tipo === 'compra' ? `c:${x.compra.id}` : x.tipo === 'proveedor' ? `p:${x.proveedor.id}` : `r:${x.respuesta.id}`)

export const leerCola = async (): Promise<EnCola[]> => (await almacenActivo().leer<EnCola[]>(CLAVE)) ?? []

/** Leer, cambiar y guardar van de a uno: dos a la vez se pisarían. */
let turno: Promise<unknown> = Promise.resolve()
function cambiar(f: (cola: EnCola[]) => EnCola[]): Promise<void> {
  const p = turno.then(async () => almacenActivo().guardar(CLAVE, f(await leerCola())))
  turno = p.catch(() => {})
  return p
}

let n = 0
const selloNuevo = () => `${Date.now()}_${++n}_${Math.random().toString(36).slice(2, 8)}`

/** Guarda en el celular. Si ⛔ hay lugar, tira: quien llama lo dice, ⛔ hace de cuenta que quedó. */
export function encolar(x: Nuevo): Promise<void> {
  const nuevo = { ...x, sello: selloNuevo() } as EnCola
  return cambiar((cola) => {
    const i = cola.findIndex((y) => idDe(y) === idDe(x))
    return i < 0 ? [...cola, nuevo] : cola.map((y, j) => (j === i ? nuevo : y))
  })
}

export const sacarDeCola = (idCompra: string) => cambiar((cola) => cola.filter((y) => idDe(y) !== `c:${idCompra}`))

let subiendo: Promise<number> | null = null

/** Sube lo que haya, en orden. Devuelve cuántas subieron. Dos llamadas a la vez son una sola subida. */
export function vaciarCola(s: Subidores): Promise<number> {
  subiendo ??= subirTodo(s).finally(() => { subiendo = null })
  return subiendo
}

async function subirTodo(s: Subidores): Promise<number> {
  let subidas = 0
  const vistos = new Set<string>()
  for (;;) {
    // Se relee en cada vuelta: lo que se guardó mientras tanto también sube.
    const x = (await leerCola()).find((y) => !vistos.has(y.sello))
    if (!x) return subidas
    vistos.add(x.sello)
    const mia = (y: EnCola) => y.sello === x.sello
    try {
      if (x.tipo === 'proveedor') await s.proveedor(x.marca, x.proveedor)
      else if (x.tipo === 'respuesta') await s.respuesta(x.marca, x.respuesta)
      else await s.compra(x.compra, (c) => cambiar((cola) => cola.map((y) => (mia(y) ? { ...x, compra: c } : y))))
      await cambiar((cola) => cola.filter((y) => !mia(y)))
      subidas++
    } catch (e) {
      // Sin señal ⛔ sirve seguir con las otras. Un rechazo es de ésa sola: se anota y se sigue.
      if (!s.esRechazo(e)) return subidas
      await cambiar((cola) => cola.map((y) => (mia(y) ? { ...y, error: e instanceof Error ? e.message : String(e) } : y)))
    }
  }
}

/** Lo del servidor con lo del celular encima. */
export function conLoDelCelular(compras: Compra[], cola: EnCola[], marca: string): Compra[] {
  const mias = cola.flatMap((x) => (x.tipo === 'compra' && x.marca === marca ? [x.compra] : []))
  const ids = new Set(mias.map((c) => c.id))
  return [...mias, ...compras.filter((c) => !ids.has(c.id))].sort((a, b) => (a.fecha === b.fecha ? (a.id < b.id ? 1 : -1) : a.fecha < b.fecha ? 1 : -1))
}
