/**
 * «Agregar productos» (Bruno 12-dic-2026): en Reposición y en Devolución la lista sale calculada sola, y un botón al pie
 * abre el buscador para sumar «productos que le tenemos fe o se nos ocurre mandar más». Lo agregado forma el grupo
 * **Manual**, que existe SÓLO en la lista: en la preparación ⛔ dice «Manual», se ordena con el resto. Puro.
 *
 * 🔑 Las marcas (para exhibir, alarma) ⛔ se eligen a mano: salen solas de Configurar, igual que en lo calculado
 * (Bruno 12-dic: «que lo de etiquetas alarma y eso se haga automatico en base a la configuracion»).
 *
 * El buscador es el del ERP (`lib/erp/buscar-prenda.core.js`: el SKU o el código tal cual, o cada palabra en cualquier
 * orden como comienzo de una palabra del nombre o el talle) y en BDI también el del modelo (`buscar-modelo.core.js`,
 * Darío 24-nov: «templado premium 16 pro max», «16pm»). Corre sobre el inventario que la pantalla ya tiene.
 */

import { esLaBuscada, pedidoDeBusqueda, TOPE_PRODUCTOS } from '../erp/buscar-prenda.core.js'
import { filtrarPorModelo, separarModelo } from '../erp/buscar-modelo.core.js'
import { cfgVentas, exhibeTalle, type FilaVentas, type LineaZ } from './porVentas'
import type { RepoCfg } from './tipos'

/** Una fila del grupo Manual. */
export type FilaManual = FilaVentas & { manual: true }

/** Lo agregado a mano: `{ vid: cantidad }`. */
export type Agregados = Record<string, number>

/** El sentido de la lista: Reposición lleva al local, Devolución trae al depósito. */
type Sentido = 'llevar' | 'devolver'

/** Cuánto se puede agregar de una variante: lo que hay en el lugar de donde sale. */
export function maximoAgregar(f: Pick<FilaVentas, 'it'>, sentido: Sentido): number {
  return Math.max(0, sentido === 'llevar' ? f.it.deposito : f.it.local)
}

/**
 * Las variantes que encuentra lo buscado, agrupadas por producto como en el ERP (como mucho `TOPE_PRODUCTOS` productos, cada
 * uno con todas sus variantes). Sólo las que tienen algo en el lugar de donde salen. `enLista` = lo que ya está en la lista
 * (calculado o agregado): sigue saliendo, la pantalla lo marca. `conSinStock`: el Local puede pedir lo que ⛔ hay (30-dic-2026).
 */
export function buscarParaAgregar(filas: FilaVentas[], q: string, linea: LineaZ, sentido: Sentido, conSinStock = false): { filas: FilaVentas[]; cortado: boolean } {
  // BDI: «templado premium 16 pro max» ⇒ el producto con «templado premium», sólo el talle del modelo.
  const { producto, modelo } = linea === 'bdi' ? separarModelo(q) : { producto: q, modelo: [] as string[] }
  const pedido = pedidoDeBusqueda(producto)
  if (!pedido) return { filas: [], cortado: false }
  const hay = conSinStock ? filas : filas.filter((f) => maximoAgregar(f, sentido) > 0)
  const encontradas = hay.filter((f) => esLaBuscada({ product_name: f.it.name, size_name: f.it.size, sku: f.it.sku, barcode: f.it.barcode }, pedido))
  const porProducto = new Map<string, FilaVentas[]>()
  for (const f of encontradas) porProducto.set(f.it.pid, [...(porProducto.get(f.it.pid) ?? []), f])
  let productos = [...porProducto.values()].map((vs) => ({ nombre: vs[0].it.name, variantes: vs.map((f) => ({ talle: f.it.size, f })) }))
  if (modelo.length) productos = filtrarPorModelo(productos, modelo)
  productos.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
  return { filas: productos.slice(0, TOPE_PRODUCTOS).flatMap((p) => p.variantes.map((v) => v.f)), cortado: productos.length > TOPE_PRODUCTOS }
}

/**
 * Agrega (o cambia) la cantidad de una variante, sin pasarse de lo que hay. 0 la saca. Devuelve la lista nueva.
 */
export function agregar(agregados: Agregados, f: Pick<FilaVentas, 'it'>, cant: number, sentido: Sentido): Agregados {
  const n = Math.max(0, Math.min(Math.floor(cant) || 0, maximoAgregar(f, sentido)))
  const out = { ...agregados }
  if (n > 0) out[f.it.vid] = n
  else delete out[f.it.vid]
  return out
}

/**
 * Las filas del grupo Manual de la REPOSICIÓN, con la cantidad elegida y las marcas de Configurar para esa cantidad (las mismas
 * reglas que `decidir`): para exhibir si va a un local en 0; alarma si el producto está en «Sin etiqueta de precio». BDI ⛔
 * tiene ninguna de las dos. Lo que ya está en la lista calculada ⛔ se agrega de nuevo: manda el cálculo.
 */
export function filasManual(todas: FilaVentas[], agregados: Agregados, calculadas: Set<string>, cfg: RepoCfg, linea: LineaZ, hoy: string): FilaManual[] {
  const bdi = linea === 'bdi'
  const sinPrecio = cfgVentas(cfg, linea).sinPrecio
  return todas
    .filter((f) => (agregados[f.it.vid] || 0) > 0 && !calculadas.has(f.it.vid))
    .map((f) => {
      const llevar = Math.min(agregados[f.it.vid], maximoAgregar(f, 'llevar'))
      const sp = sinPrecio[String(f.it.pid)]
      const sa = !bdi && !!sp && (!sp.hasta || sp.hasta >= hoy)
      return { it: f.it, d: { ...f.d, llevar, exhibir: !bdi && (!sa || (!!sp?.exhibe && exhibeTalle(f.it.size))) && llevar > 0 && f.it.local <= 0, soloAlarma: sa && llevar > 0 }, manual: true as const }
    })
    .filter((f) => f.d.llevar > 0)
}
