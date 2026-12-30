/**
 * Cuántas prendas de cada renglón del armado son de un pedido web y van a la bolsa (Bruno y Darío,
 * 1-nov-2026, al sumar el Depósito a Tienda Nube). Puro.
 *
 * 🔑 **La regla son las DOS cosas, y manda la menor**: el Local en negativo (lo que el depósito le debe
 * al local) y un pedido sin armar que lleve la prenda.
 * - Pedido con stock en el Local: se saca de ahí, no va nada a la bolsa.
 * - Negativo sin pedido (error de stock, venta de la Caja): va al perchero, la bolsa quedaría sin dueño.
 *
 * 🔴 **El cruce es por SKU, y en Zattia hay SKU repetidos**: el corpiño y la bombacha Tayra de un color
 * y talle comparten el suyo (medido el 1-nov: 17 SKU). Con un SKU repetido el nombre y el talle
 * desempatan; si no coinciden, no hay alerta: mejor perchero que la prenda de otro pedido en la bolsa.
 */

import type { FilaVentas } from './porVentas'
import type { RepoItem } from './tipos'

/** El número del pedido de Tienda Nube, o el de un cambio con envío («CB-1001», Bruno 18-dic). */
export type NroPedido = number | string
const esCambio = (n: NroPedido) => typeof n === 'string'

/** Una prenda de un pedido sin armar, como la manda `action=pedidos-web` de `repo-armado`. */
export type PrendaPedido = {
  numero?: NroPedido
  sku: string
  nombre: string
  cantidad: number
  reserva?: boolean
  /** Lo que el PEDIDO entero ya tiene fuera del estante (escaneado en Logística), por variante: ya bajó del libro, ⛔ se cuenta de nuevo. */
  fuera?: Record<string, number>
}

type Variante = Pick<RepoItem, 'vid' | 'sku' | 'name' | 'size' | 'local'>

const clave = (sku: string | null | undefined) => String(sku ?? '').trim().toUpperCase()
const plano = (s: string) =>
  s
    .toUpperCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()

/** TN nombra la línea «CORPIÑO TAYRA - VIOLETA (S)»: producto y, entre paréntesis, la variante. */
function esLaMismaPrenda(v: Pick<Variante, 'name' | 'size'>, nombre: string): boolean {
  const n = plano(nombre)
  const producto = plano(v.name)
  if (!n.startsWith(producto)) return false
  const variante = n.slice(producto.length)
  return plano(v.size)
    .split(/[^A-Z0-9]+/)
    .filter(Boolean)
    .every((palabra) => variante.split(/[^A-Z0-9]+/).includes(palabra))
}

/**
 * Qué variante es cada prenda pedida (una línea de bikini son dos) y cuántas FALTAN preparar. En el orden de `prendas`.
 * 🔴 Lo ya escaneado (`fuera`) ⛔ cuenta: bajó del libro aunque Tienda Nube diga «sin empaquetar» (24-dic-2026). `fuera` es del pedido
 * entero: dos líneas con la misma variante lo consumen entre las dos.
 */
function cruzar(todas: Variante[], prendas: PrendaPedido[]): { vid: string; p: PrendaPedido; n: number }[] {
  const porSku = new Map<string, Variante[]>()
  for (const v of todas) {
    const k = clave(v.sku)
    if (k) porSku.set(k, [...(porSku.get(k) ?? []), v])
  }
  const out: { vid: string; p: PrendaPedido; n: number }[] = []
  const usadas = new Map<string, number>()
  for (const p of prendas) {
    // 🔴 La bikini 2027 se vende en TN como CONJUNTO y la línea trae el SKU de sus partes unido con «+»
    // (`BKC-0008-S+BKB-0008-M`: corpiño S + bombacha M; medido 26-nov en #7583 y #7586). En el inventario están
    // las partes sueltas ⇒ sin partirlo ⛔ cruzaba nada y el pedido ⛔ salía en Reposición. Cada parte cuenta la
    // cantidad entera; si una parte tiene el SKU repetido, el nombre de la línea (el de la bikini) ⛔ desempata ⇒ sin alerta.
    const partes = clave(p.sku).split('+').map((s) => s.trim()).filter(Boolean)
    for (const parte of partes) {
      const candidatas = porSku.get(parte)
      if (!candidatas) continue
      const v = candidatas.length === 1 ? candidatas[0] : partes.length === 1 ? candidatas.find((c) => esLaMismaPrenda(c, p.nombre)) : undefined
      if (!v) continue
      const k = `${p.numero}|${v.vid}`
      const ya = Math.min(p.cantidad, Math.max(0, (p.fuera?.[v.vid] ?? 0) - (usadas.get(k) ?? 0)))
      if (ya) usadas.set(k, (usadas.get(k) ?? 0) + ya)
      if (p.cantidad > ya) out.push({ vid: v.vid, p, n: p.cantidad - ya })
    }
  }
  return out
}

/** `{ vid: unidades de esa variante en pedidos sin armar }`. `todas` es el inventario de la línea, para ver qué SKU se repiten. */
export function unidadesEnPedidos(todas: Variante[], prendas: PrendaPedido[]): Record<string, number> {
  const out: Record<string, number> = {}
  for (const { vid, n } of cruzar(todas, prendas)) out[vid] = (out[vid] || 0) + n
  return out
}

/** `{ vid: el número de pedido de cada unidad }`, del pedido más viejo al más nuevo (así los manda el servidor). */
export function numerosEnPedidos(todas: Variante[], prendas: PrendaPedido[]): Record<string, NroPedido[]> {
  const out: Record<string, NroPedido[]> = {}
  for (const { vid, p, n } of cruzar(todas, prendas)) (out[vid] ||= []).push(...Array<NroPedido>(n).fill(p.numero ?? 0))
  return out
}

/**
 * De qué pedido es cada unidad que se lleva (Darío 15-dic-2026: «se confunden de bolsas»): el más viejo primero.
 * 🔑 Lo que el Local YA tiene es de los más viejos: si a la mañana se llevó la de #7758 y después entró #7764, la que se lleva
 * ahora es de #7764, ⛔ otra vez de #7758. Sin el número de alguna ⇒ lista vacía: mejor sin número que con el de otro. Puro.
 */
export function pedidosDeLoQueSeLleva(numeros: NroPedido[], local: number, cant: number): NroPedido[] {
  const n = paraPedidoDe(local, numeros.length, cant)
  const yaEnLocal = numeros.length - Math.min(Math.max(0, -local), numeros.length)
  const out = numeros.slice(yaEnLocal, yaEnLocal + n)
  return out.every((x) => esCambio(x) || Number(x) > 0) ? out : []
}

/** Los números para mostrar, sin repetir: «#7758 · #7764». */
export const textoPedidos = (nros: NroPedido[] | undefined) => [...new Set(nros ?? [])].map((n) => (esCambio(n) ? n : `#${n}`)).join(' · ')

/**
 * Lo que dice arriba la etiqueta de 50 × 25: el número grande y, si es de un cambio que se retira, «Retira en el local» en su propio renglón
 * (23-dic-2026: todo junto bajaba la letra de 19 a 10 y se cortaba en la vista previa). Puro.
 */
export function tituloEtiquetaPedido(n: NroPedido): { titulo: string; nota: string } {
  if (!esCambio(n)) return { titulo: `PEDIDO ${n}`, nota: '' }
  const [titulo, ...nota] = n.split(' · ')
  return { titulo, nota: nota.join(' · ') }
}

const CLAVE_ETIQUETA = 'repo-etiqueta-pedido'
/** ¿Sale sola la etiqueta del pedido al escanear? Se elige en la preparación y la recuerda esta compu (Bruno 16-dic-2026). */
export function leerEtiquetaPedido(): boolean {
  try {
    return localStorage.getItem(CLAVE_ETIQUETA) !== 'no'
  } catch {
    return true
  }
}
export function guardarEtiquetaPedido(si: boolean) {
  try {
    localStorage.setItem(CLAVE_ETIQUETA, si ? 'si' : 'no')
  } catch {
    /* sin lugar o bloqueado: vale para esta vez */
  }
}

/** Adónde va lo del pedido, en el cartel del escaneo y en los papeles. */
export const avisoBolsa = (nros: NroPedido[] | undefined) => (nros?.length ? `${nros.every(esCambio) ? '' : 'Pedido '}${textoPedidos(nros)}: a la bolsa` : 'Pedido: a la bolsa')

/**
 * 🔴 **Después del corte el pedido RESERVA y el libro baja recién al ARMAR** (Bruno 16-nov, `esReservaTN` del motor). La
 * Reposición lee el libro físico: una prenda pedida que está sólo en el depósito deja el Local en 0, ⛔ en negativo, y la
 * alerta «Pedido» nunca se disparaba (medido 25-nov: 0 renglones de pedido desde el corte de Zattia, contra 1 a 12 por día
 * antes; 4 pedidos de retiro esperando hasta 61 h). Lo que el Local tiene para exhibir es lo físico MENOS lo reservado:
 * con eso el negativo vuelve a ser «lo que el depósito le debe al Local por pedidos». Sólo las prendas `reserva`: un pedido
 * de antes del corte ya pagado bajó el libro al pagar y restarlo de nuevo lo contaría dos veces. Puro.
 */
export function descontarReservas<T extends Pick<RepoItem, 'vid' | 'local'>>(inv: T[], reservadas: Record<string, number>): T[] {
  return inv.map((it) => {
    const r = Math.max(0, reservadas[it.vid] || 0)
    return r ? { ...it, local: it.local - r } : it
  })
}

/** Unidades de un pedido que ya se llevaron al Local, y lo que el Local debía justo antes (`api/_repo-al-dia.js`). */
export type LlevadoAntes = { vid: string; numero: NroPedido; n: number; deuda: number }

/**
 * 🔴 **Lo ya llevado para un pedido ⛔ paga una deuda vieja del Local** (Lorena 30-dic-2026, #7939). Si el Local arrastraba un negativo cuando
 * llegó la prenda, el libro sigue en negativo y el pedido parecía sin cubrir: se volvía a pedir. Mientras ese pedido siga sin preparar, la
 * deuda de ese momento se suma. Si después la prenda se vende, el libro baja y se vuelve a pedir, como corresponde. Puro.
 */
export function sumarDeudaVieja<T extends Variante>(inv: T[], prendas: PrendaPedido[], llevado: LlevadoAntes[] = []): T[] {
  if (!llevado.length) return inv
  const faltan = new Map<string, number>()
  const fuera = new Map<string, number>()
  for (const { vid, p, n } of cruzar(inv, prendas)) {
    const k = `${p.numero}|${vid}`
    faltan.set(k, (faltan.get(k) ?? 0) + n)
    fuera.set(k, p.fuera?.[vid] ?? 0)
  }
  const van = new Map<string, number>()
  for (const l of llevado) van.set(`${l.numero}|${l.vid}`, (van.get(`${l.numero}|${l.vid}`) ?? 0) + l.n)
  const deuda = new Map<string, number>()
  for (const l of llevado) {
    const k = `${l.numero}|${l.vid}`
    // Lo que ese pedido ya tiene en el Local y todavía ⛔ se escaneó.
    if (Math.min(faltan.get(k) ?? 0, van.get(k)! - (fuera.get(k) ?? 0)) > 0) deuda.set(l.vid, Math.max(deuda.get(l.vid) ?? 0, l.deuda))
  }
  return inv.map((it) => { const d = deuda.get(it.vid); return d ? { ...it, local: it.local + d } : it })
}

/** Cada variante sabe cuántas de sus unidades son de cambios con envío (`numeros` con «CB-…»). Puro. */
export function conCambios<T extends Pick<RepoItem, 'vid' | 'deCambios'>>(inv: T[], numeros: Record<string, NroPedido[]>): T[] {
  return inv.map((it) => { const n = (numeros[it.vid] ?? []).filter(esCambio).length; return n ? { ...it, deCambios: n } : it })
}

/** Las unidades RESERVADAS (pedidos sin armar de después del corte) por variante. */
export const reservadasEnPedidos = (todas: Variante[], prendas: PrendaPedido[]) => unidadesEnPedidos(todas, prendas.filter((p) => p.reserva))

/** Una variante con el Local en negativo que ningún pedido sin armar explica: cuántas faltan explicar. */
export type NegativoSinPedido<T> = { it: T; sinPedido: number }

/**
 * 🔑 **Un negativo en el Local sin pedido detrás es un error de stock, no algo para reponer** (Darío, 12-nov-2026: «estaría
 * mal que un producto en negativo en local pida 1u y no es de un pedido»). La venta online descuenta del Local aunque la
 * prenda esté en el depósito (motor `DEPOSITO_ONLINE`): ese negativo es lo que el depósito le debe al Local SÓLO mientras
 * haya un pedido sin armar que lleve la prenda. Sin pedido, la prenda ya salió por otro lado (una venta de la Caja de una
 * que el sistema no tenía en el Local, un pedido armado desde el depósito sin transferir): pedirla haría buscar en el
 * depósito algo que no está, o colgar una de más. Reemplaza la regla del 1-nov («negativo sin pedido → al perchero»).
 *
 * Devuelve el inventario con el Local de esas variantes subido hasta lo que cubren los pedidos (sin pedido ⇒ 0), para que
 * el cálculo no lleve por esa diferencia, y la lista «A revisar». Puro.
 */
export function separarNegativos<T extends Pick<RepoItem, 'vid' | 'local'>>(inv: T[], enPedidos: Record<string, number>): { inv: T[]; revisar: NegativoSinPedido<T>[] } {
  const revisar: NegativoSinPedido<T>[] = []
  const out = inv.map((it) => {
    if (it.local >= 0) return it
    const cubierto = Math.min(-it.local, Math.max(0, enPedidos[it.vid] || 0))
    const sinPedido = -it.local - cubierto
    if (sinPedido <= 0) return it
    revisar.push({ it, sinPedido })
    return { ...it, local: cubierto > 0 ? -cubierto : 0 }
  })
  return { inv: out, revisar }
}

/** La menor entre lo que debe el Local y lo que hay en pedidos, sin pasarse de lo que se lleva. */
export function paraPedidoDe(local: number, enPedidos: number, cant: number): number {
  return Math.max(0, Math.min(-local, enPedidos, cant))
}

/**
 * Los grupos de la lista de reposición, en el orden en que se preparan (Bruno y Darío, 12-dic-2026): **Pedidos** y
 * **Reposición**. «Para exhibir» ⛔ es un grupo: es una MARCA del producto (la lista dice la cantidad entera y el escaneo
 * separa la primera). Antes eran tres (1-nov-2026).
 */
export const GRUPOS_REPOSICION = [
  { clave: 'pedidos', titulo: 'Pedidos' },
  { clave: 'reposicion', titulo: 'Reposición' },
] as const
export type ClaveGrupo = (typeof GRUPOS_REPOSICION)[number]['clave']

/**
 * El 3er grupo, **Manual** (Bruno 12-dic-2026): lo que se agrega con «Agregar productos». Existe SÓLO en la lista: en la
 * preparación ⛔ dice «Manual», se ordena con el resto (ver `manual.ts`).
 */
export const GRUPO_MANUAL = { clave: 'manual', titulo: 'Manual' } as const

/**
 * BDI, **Exhibición** (Bruno 23-dic-2026: «en reposicion tednria que cargarse un grupo que se llame exhibicion en bdi, que es bastante
 * ocasional»): las fundas que van a la pared del local, una por lugar. ⛔ Es Reposición: van a la ubicación Exhibición.
 */
export const GRUPO_EXHIBICION = { clave: 'exhibicion', titulo: 'Exhibición' } as const

/** El título del grupo de un renglón de la preparación. */
export const tituloDeLinea = (l: { paraPedido?: number; exhib?: unknown }): string =>
  l.exhib ? GRUPO_EXHIBICION.titulo : GRUPOS_REPOSICION.find((g) => g.clave === grupoDe(l.paraPedido || 0))!.titulo

/** Pedidos si alguna unidad es de un pedido (sólo Exclusivo online, ver `paraPedidoFila`): el lector avisa cuál es cuál. */
export function grupoDe(paraPedido: number): ClaveGrupo {
  return paraPedido > 0 ? 'pedidos' : 'reposicion'
}

/**
 * 🔑 **«Pedido» es sólo de los Exclusivo online** (Bruno 11-dic-2026: «si una bikini que tiene mucho stock y se repone mucho
 * también se vendió, que no aparezca en pedidos, pq no es raro, solo se repone y luego se arma el pedido, mientras que los
 * productos exclusivo online si, pq se repone solo para cumplir el pedido»). El resto va al local y el pedido se arma allá.
 * Lo de un CAMBIO con envío va siempre a su bolsa, sea lo que sea (Bruno 18-dic: «para pedir ese producto en el depósito … para poder
 * armarlo»): `numeros` dice cuáles son.
 */
export function paraPedidoFila(f: Pick<FilaVentas, 'it' | 'd'>, enPedidos: Record<string, number>, cant: number, numeros: Record<string, NroPedido[]> = {}): number {
  return paraPedidoDe(f.it.local, f.d.modo.modo === 'online' ? enPedidos[f.it.vid] || 0 : numerosDeFila(f, numeros).length, cant)
}
/** Los números que van a la bolsa en ese producto: todos en los Exclusivo online; en el resto, sólo los de cambios. */
export const numerosDeFila = (f: Pick<FilaVentas, 'it' | 'd'>, numeros: Record<string, NroPedido[]>) => (numeros[f.it.vid] ?? []).filter((n) => f.d.modo.modo === 'online' || esCambio(n))

/** En Pedidos la cantidad es FIJA (Bruno 12-dic-2026: «es la unica que no se tendria que poder subir o bajar»). */
export const cantidadFija = (grupo: ClaveGrupo | typeof GRUPO_MANUAL.clave) => grupo === 'pedidos'

/** La lista partida en grupos, sin los vacíos y conservando el orden de cada uno. */
export function agruparLista(filas: FilaVentas[], enPedidos: Record<string, number>, cantidad: (f: FilaVentas) => number, numeros: Record<string, NroPedido[]> = {}) {
  return GRUPOS_REPOSICION.map((g) => ({
    ...g,
    filas: filas.filter((f) => grupoDe(paraPedidoFila(f, enPedidos, cantidad(f), numeros)) === g.clave),
  })).filter((g) => g.filas.length > 0)
}

/** Productos sin nada en el local y con stock en el depósito: los candidatos a Exclusivo online. */
export function soloEnDeposito(filas: Pick<FilaVentas, 'it'>[]): string[] {
  const por = new Map<string, { local: number; deposito: number }>()
  for (const { it } of filas) {
    const o = por.get(it.pid) ?? { local: 0, deposito: 0 }
    o.local += Math.max(0, it.local)
    o.deposito += Math.max(0, it.deposito)
    por.set(it.pid, o)
  }
  return [...por].filter(([, o]) => o.local === 0 && o.deposito > 0).map(([pid]) => pid)
}
