/** Compra sugerida de un proveedor, con lo que se va eligiendo en el celular. Sin red: se recalcula en cada toque. */
import { hoyEnArgentina, normal, repartirPago } from '@/lib/compras-flores/core'
import type { Compra, ProductoMarcado } from '@/lib/compras-flores/tipos'
import { DIAS_POR_DEFECTO, enCaminoDe, respuestasDe, sugerir } from './core'
import type { Lista, PlanDeCompra, ProductoConRitmo, Reglas, RespuestaDeProveedor, Sugerido } from './tipos'

export const planVacio = (): PlanDeCompra => ({ dias: DIAS_POR_DEFECTO, llevar: [], cantidades: {}, largos: [] })

export type EnLista = Sugerido & {
  largo: boolean
  llevar: boolean
  /** Las cantidades como quedaron: lo sugerido, o lo que se cambió a mano. */
  cantidades: Record<string, number>
  elegidas: number
}

export const LISTAS: { key: Lista; label: string }[] = [
  { key: 'sin', label: 'Sin stock' }, { key: 'poco', label: 'Poco stock' }, { key: 'proveedor', label: 'Proveedor sin stock' }, { key: 'no', label: 'No se sugieren' },
]
const ORDEN: Record<Lista, (a: EnLista, b: EnLista) => number> = {
  sin: (a, b) => b.sem - a.sem,
  // Primero los que venden bien, y entre ellos el que antes se queda sin nada.
  poco: (a, b) => Number(b.sem >= 1.5) - Number(a.sem >= 1.5) || a.st / a.sem - b.st / b.sem,
  proveedor: (a, b) => b.sem - a.sem,
  no: (a, b) => b.v30 - a.v30,
}

/** Los productos de un proveedor, por su nombre en el ERP. `null` si ese proveedor ⛔ tiene Compra sugerida. */
export function productosDe(ritmos: Record<string, ProductoConRitmo[]> | null, reglas: Reglas, proveedor: string): ProductoConRitmo[] | null {
  if (!ritmos || reglas.cantidad === 'no') return null
  const k = Object.keys(ritmos).find((n) => normal(n) === normal(proveedor))
  return k ? ritmos[k] : null
}

export function armarLista({ productos, reglas, plan, respuestas, compras, hoy = hoyEnArgentina() }: {
  productos: ProductoConRitmo[]; reglas: Reglas; plan: PlanDeCompra; respuestas: RespuestaDeProveedor[]
  /** Las guardadas, sin la que se está cargando: lo que ya se compró cuenta como en camino. */
  compras: Compra[]; hoy?: string
}): EnLista[] {
  return productos.map((g) => {
    const largo = plan.largos.includes(g.id)
    const s = sugerir(g, reglas, plan.dias, { largo, camino: enCaminoDe(g, compras, hoy), respuestas: respuestasDe(g, respuestas) })
    const mias = plan.cantidades[g.id]
    const cantidades = Object.fromEntries(s.variantes.map((v) => [v.n, v.respuesta ? 0 : mias?.[v.n] ?? v.falta]))
    const elegidas = Object.values(cantidades).reduce((a, n) => a + n, 0)
    return { ...s, largo, cantidades, elegidas, llevar: plan.llevar.includes(g.id) && elegidas > 0 }
  })
}

export const deLaLista = (l: EnLista[], k: Lista) => l.filter((x) => x.lista === k).sort(ORDEN[k])

/** Lo que se sugiere, en total. El costo es `null` si ⛔ se ve, y suma sólo los productos que lo tienen cargado. */
export function resumenDe(l: EnLista[]) {
  const s = l.filter((x) => x.lista === 'sin' || x.lista === 'poco')
  return {
    productos: s.length, sin: s.filter((x) => x.lista === 'sin').length, unidades: s.reduce((a, x) => a + x.unidades, 0),
    costo: l.some((x) => x.costo !== undefined) ? s.reduce((a, x) => a + x.unidades * (x.costo ?? 0), 0) : null,
  }
}

export const unidadesDe = (p: ProductoMarcado) => Object.values(p.cantidades ?? {}).reduce((a, n) => a + n, 0)
export const costoDe = (ps: ProductoMarcado[]) => ps.reduce((a, p) => a + unidadesDe(p) * (p.costo ?? 0), 0)

/** Cambiar los productos de una compra: el total los sigue, y con él los pagos. Un total escrito a mano ⛔ se toca. */
export function conProductos(f: Compra, productos: ProductoMarcado[]): Compra {
  const sigue = !f.total || f.total === Math.round(costoDe(f.productos))
  const total = sigue ? Math.round(costoDe(productos)) : f.total
  return { ...f, productos, total, pagos: total === f.total ? f.pagos : repartirPago(f.pagos, total) }
}

/** El costo ⛔ se guarda con la compra: al editarla vuelve el de hoy. Sin él, el total ⛔ seguiría a los productos. */
export const conCostos = (f: Compra, costo: (id: string) => number | null | undefined): Compra => ({
  ...f, productos: f.productos.map((p) => (p.cantidades && p.costo == null ? { ...p, costo: costo(p.id) ?? null } : p)),
})

/** Los que se llevan, como quedan en la compra. */
export const paraLaCompra = (l: EnLista[]): ProductoMarcado[] => l.filter((x) => x.llevar).map((x) => ({
  id: x.id, nombre: x.nombre, foto: x.foto ?? null, costo: x.costo ?? null,
  cantidades: Object.fromEntries(Object.entries(x.cantidades).filter(([, n]) => n > 0)),
}))
