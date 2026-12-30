/**
 * El armado de la reposición con el lector, del lado de la pantalla: qué hacer con cada código y
 * cómo se habla con `/api/datos?recurso=repo-armado`. Las reglas que comparte con el servidor
 * (sanear, qué se transfiere) viven en `armado.core.js`.
 *
 * Lo arma Lorena en el depósito, en la COMPU, con el lector (Darío, 12-oct-2026).
 */

import { apiFetch } from '@/lib/api-fetch'
import { normCode } from '@/lib/exhib/core'
import { agruparLista, numerosDeFila, paraPedidoFila, pedidosDeLoQueSeLleva, type LlevadoAntes, type NroPedido, type PrendaPedido } from './paraPedido'
import type { FilaManual } from './manual'
import type { FilaVentas, LineaZ } from './porVentas'
import type { RepoItem } from './tipos'

import { vaAlDeposito } from './armado.core.js'

export { cierraSinEscanear, codigoArmado, faltaExhib, fechaAR, motivoRechazo, numeroMayorista, resumenArmado, trabado, transferidoDe, vaAlDeposito } from './armado.core.js'

export type LineaPedido = {
  vid: string
  pid: string
  sid: string
  sku: string
  barcode: string
  name: string
  size: string
  cant: number
  exhibir: boolean
  soloAlarma?: boolean
  /** Cuántas de este renglón son de un pedido web: las primeras que se escanean van a la bolsa (1-nov-2026). */
  paraPedido?: number
  /** De qué pedido es cada una de esas, en el orden en que se escanean (16-dic-2026). Falta en las preparaciones de antes. */
  nros?: NroPedido[]
  /**
   * Vidrios de BDI que van por caja: la caja cerrada NO tiene etiqueta (se etiqueta al abrirla, Darío
   * 12-oct-2026), así que no se puede escanear: se suma con el botón «Caja cerrada».
   */
  caja?: number
  /** Devolución: el producto vuelve en su bolsa con la etiqueta de 10 × 15 (Darío, 15-oct-2026). */
  bolsa?: boolean
  /** Cuántas se sumaron DE MÁS con el PIN de la encargada, y quién autorizó cada una (Bruno 30-nov). */
  deMas?: number
  autorizo?: string[]
  /** Agregado con «Agregar productos» (grupo Manual, Bruno 12-dic-2026). Sólo para el Historial: la preparación ⛔ lo dice. */
  manual?: boolean
  /** La posición en el depósito, congelada al mandar el pedido (el papel de «Para preparar» la imprime aunque se mire desde otra línea). */
  ubic?: string
  /** BDI: es una funda para la pared del local, con su lugar. `ref` = su cambio en Exhibición; `etiqueta` = el lugar con el que se imprimió. */
  exhib?: { ref: string; lugar: string; etiqueta: string }
}
/** El lugar y la etiqueta de cada funda para la pared, por renglón. */
export type ExhibArmado = Record<string, { lugar: string; etiqueta: string }>
export type MotivoFaltante = 'no-estaba' | 'despues' | 'rechazada'
export type EstadoArmado = 'sin_enviar' | 'para_preparar' | 'en_curso' | 'transfiriendo' | 'transferido' | 'revisar' | 'cancelado'
export type Sentido = 'llevar' | 'devolver'
/** Lo que el Local manda al Depósito por un pedido mayorista de Stunned (`mayorista-local.core.js`). */
export type SentidoArmado = Sentido | `mayorista:${number}`

/** Un insumo que va con la reposición. `listo` = lo marcó el Depósito al prepararlo (⛔ tiene código para el lector). */
export type InsumoArmado = { id: string; nombre: string; unidad: string; cant: number; listo?: boolean }
/** Los marcados, como los espera el servidor. */
export type InsumosMarcados = Record<string, boolean>

export type Armado = {
  id: string
  linea: LineaZ
  /** La línea ya cortó (`erp_corte`): su transferencia es del ERP, ⛔ de Gestión Nube. Lo trae la lectura de hoy. */
  en_erp?: boolean
  sentido: SentidoArmado
  fecha: string
  persona: string | null
  estado: EstadoArmado
  pedido: LineaPedido[]
  escaneos: Record<string, number>
  faltantes: Record<string, MotivoFaltante>
  transfer: {
    transfer_id?: string | number | null
    movement_id?: string | number | null
    /** Línea con la transferencia en el ERP: el número del documento (T-n) de la última tanda. */
    erp?: number | null
    /** Total transferido (todas las tandas). */
    unidades?: number
    /** «Transferir y continuar»: cada tanda con su transferencia de GN. */
    tandas?: { transfer_id: string | number | null; erp?: number | null; unidades: number; hora: string }[]
    /** Lo ya transferido por variante: no se vuelve a mandar ni se puede restar. */
    transferido?: Record<string, number>
    /** La tanda que salió para GN y todavía no se anotó cómo terminó (para el cartel de «sin confirmar»). */
    enCurso?: Record<string, number> | null
    descripcion?: string | null
    unidadesEnCurso?: number | null
    /** Devolución: quién envió la solicitud al local y cuándo. */
    solicitud?: { por: string | null; hora: string } | null
  } | null
  error: string | null
  creado_en: string
  actualizado_en: string
  cerrado_en: string | null
  /**
   * Salió de un pedido «Para preparar» (Bruno 12-dic-2026): quién lo mandó, cuándo y la lista como se mandó. `null` o
   * ausente = la preparación se abrió sin pedido (como hasta el 12-dic), o falta la migración.
   */
  enviado?: { por: string | null; en: string; pedido: LineaPedido[] } | null
  /** Unidades que ya ⛔ van desde que se envió (se escanearon, se canceló el pedido o ⛔ hay en el Depósito). Sólo en «Para preparar». */
  menos?: number
  /** Los insumos que pidió el Local y van con esta reposición (30-dic-2026). */
  insumos?: InsumoArmado[] | null
}

/**
 * Lo que se congela al empezar: la lista de «Llevar» tal como está en pantalla (con lo corregido a mano). Primero Pedidos,
 * después Reposición; lo agregado a mano (`manual`) entra con la Reposición: en la preparación ⛔ hay grupo Manual.
 */
export function pedidoDesde(filas: FilaVentas[], cantidad: (f: FilaVentas) => number, conCaja = false, enPedidos: Record<string, number> = {}, manual: FilaManual[] = [], numeros: Record<string, NroPedido[]> = {}): LineaPedido[] {
  const linea = (f: FilaVentas, cant: number, esManual: boolean): LineaPedido => {
    const paraPedido = esManual ? 0 : paraPedidoFila(f, enPedidos, cant, numeros)
    const nros = paraPedido > 0 ? pedidosDeLoQueSeLleva(numerosDeFila(f, numeros), f.it.local, cant) : []
    return {
      vid: f.it.vid,
      pid: f.it.pid,
      sid: f.it.sid,
      sku: f.it.sku,
      barcode: f.it.barcode || '',
      name: f.it.name,
      size: f.it.size,
      cant,
      exhibir: f.d.exhibir,
      soloAlarma: f.d.soloAlarma,
      ...(paraPedido > 0 ? { paraPedido } : {}),
      ...(nros.length ? { nros } : {}),
      ...(conCaja && f.d.caja ? { caja: f.d.caja } : {}),
      ...(esManual ? { manual: true } : {}),
      ...(f.it.ubic ? { ubic: f.it.ubic } : {}),
    }
  }
  const calculadas = agruparLista(filas, enPedidos, cantidad, numeros).flatMap((g) => g.filas.map((f) => linea(f, cantidad(f), false)))
  const ya = new Set(calculadas.map((l) => l.vid))
  const agregadas = manual.filter((f) => !ya.has(f.it.vid)).map((f) => linea(f, f.d.llevar, true))
  return [...calculadas, ...agregadas].filter((l) => l.cant > 0)
}

/** Qué pasó con un código que pasó por el lector. */
export type Lectura =
  | { tipo: 'suma'; linea: LineaPedido; n: number; faltan: number; exhibir: boolean; soloAlarma: boolean; pedido: boolean; /** De qué pedido es ésta. */ nro?: NroPedido }
  | { tipo: 'sobra'; linea: LineaPedido }
  | { tipo: 'no-pedida'; nombre: string; prenda: Prenda }
  | { tipo: 'desconocido' }

/** Barcode exacto → barcode normalizado → SKU normalizado; el primer escalón que da algo (como en Exhibición). */
function coinciden<T extends { barcode?: string; sku: string }>(items: T[], code: string): T[] {
  const nc = normCode(code)
  const exacto = items.filter((x) => !!x.barcode && x.barcode === code)
  if (exacto.length) return exacto
  const porBarcode = items.filter((x) => !!x.barcode && normCode(x.barcode) === nc)
  if (porBarcode.length) return porBarcode
  return items.filter((x) => !!x.sku && normCode(x.sku) === nc)
}

/**
 * Lee un código contra el pedido. ⛔ No suma nunca de más: lo que sobra o no estaba pedido frena la
 * pantalla, y la prenda se deja en el estante.
 *
 * Si el código engancha más de un renglón (dos variantes con el mismo SKU), suma en el primero que
 * todavía no está completo.
 */
export function leerCodigo(pedido: LineaPedido[], escaneos: Record<string, number>, codigo: string, inv: Pick<RepoItem, 'pid' | 'sid' | 'barcode' | 'sku' | 'name' | 'size'>[]): Lectura {
  const code = codigo.trim()
  if (!code) return { tipo: 'desconocido' }
  const enPedido = coinciden(pedido, code)
  if (enPedido.length) {
    const abierta = enPedido.find((l) => (escaneos[l.vid] || 0) < l.cant)
    if (!abierta) return { tipo: 'sobra', linea: enPedido[0] }
    const n = (escaneos[abierta.vid] || 0) + 1
    // Primero lo de los pedidos: esas van a la bolsa, sin alarma ni etiquetas (1-nov-2026).
    const deBolsa = abierta.paraPedido || 0
    const pedido = n <= deBolsa
    // La marca «para exhibir» va con la PRIMERA que va al perchero: es la que sale con alarma y etiquetas.
    // «Sin etiqueta de precio» va con TODAS las del perchero: cada una sale con alarma (todo exhibido). 🩱 Si además la primera
    // va para exhibir (las bikinis nuevas, Bruno 30-nov), ésa lleva etiquetas y ⛔ dice «sin precio».
    const exhibir = !!abierta.exhibir && n === deBolsa + 1
    return { tipo: 'suma', linea: abierta, n, faltan: abierta.cant - n, exhibir, soloAlarma: !pedido && !exhibir && !!abierta.soloAlarma, pedido, nro: pedido ? abierta.nros?.[n - 1] : undefined }
  }
  const otra = coinciden(inv.map((x) => ({ ...x, sku: x.sku || '', barcode: x.barcode || '' })), code)[0]
  return otra ? { tipo: 'no-pedida', nombre: `${otra.name}${talle(otra.size) ? ` ${talle(otra.size)}` : ''}`, prenda: { pid: otra.pid, sid: otra.sid, sku: otra.sku, barcode: otra.barcode, name: otra.name, size: otra.size } } : { tipo: 'desconocido' }
}

/** El talle para mostrar y decir: «Variante Única» no dice nada, así que no se muestra. */
export function talle(size: string): string {
  return /^variante\s+[uú]nica$/i.test(size.trim()) ? '' : size.trim()
}

/**
 * Lo que dice la voz con una prenda bien escaneada: NADA, salvo «Pedido», «Para exhibir» o «Alarma» (Darío, 12-oct-2026:
 * repetir cada producto «lo hace extenso» — la prenda ya está en la mano). El caso normal va sólo
 * con el pitido: uno si faltan más de esa prenda, dos cuando queda completa.
 */
export function frase(l: Extract<Lectura, { tipo: 'suma' }>): string | undefined {
  return l.pedido ? 'Pedido' : l.exhibir ? 'Para exhibir' : l.soloAlarma ? 'Alarma' : undefined
}

// ─── El servidor ────────────────────────────────────────────────────────────────────────────────

/** La base de cada línea: Stunned vive en la de Zattia (`docs/lineas.md`), BDI en la suya. */
export const storeDeLinea = (linea: LineaZ): 'bdi' | 'zattia' => (linea === 'bdi' ? 'bdi' : 'zattia')
/**
 * Cómo se llama lo que se prepara: **productos** en las tres líneas (§5, Bruno 11-dic-2026: ⛔ «prendas»; BDI decía «unidades»).
 * La línea queda en la firma por si una vuelve a necesitar su palabra.
 */
export function articuloDe(_linea: LineaZ): { singular: string; plural: string; ninguna: string } {
  return { singular: 'producto', plural: 'productos', ninguna: 'ningún producto' }
}
const API = (linea: LineaZ) => `/api/datos?recurso=repo-armado&store=${storeDeLinea(linea)}`

export class ErrorArmado extends Error {
  status: number
  datos: Record<string, unknown>
  constructor(msg: string, status: number, datos: Record<string, unknown>) {
    super(msg)
    this.status = status
    this.datos = datos
  }
}

async function pedir<T>(url: string, init?: RequestInit): Promise<T> {
  let r: Response
  try {
    r = await apiFetch(url, init)
  } catch {
    // Sin internet el navegador tira su propio error, en inglés («Failed to fetch»). status 0 = no se
    // sabe si el pedido llegó al servidor.
    throw new ErrorArmado('Sin conexión a internet.', 0, {})
  }
  const d = await r.json().catch(() => null)
  if (!r.ok || !d?.ok) throw new ErrorArmado((d && d.error) || 'No se pudo hablar con el servidor.', r.status, d || {})
  return d as T
}

const escribir = <T = { ok: true }>(linea: LineaZ, action: string, datos: Record<string, unknown>) =>
  pedir<T>(API(linea), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, store: storeDeLinea(linea), ...datos }) })

/** El armado abierto (de cualquier día) o, si no hay, el último de hoy. `null` si no hay ninguno. */
export async function leerArmadoHoy(linea: LineaZ, sentido: SentidoArmado): Promise<Armado | null> {
  return (await leerHoy(linea, sentido)).armado
}

/** Lo de hoy de una lista: la preparación (abierta o la última) y el pedido «Para preparar» sin empezar. */
export async function leerHoy(linea: LineaZ, sentido: SentidoArmado): Promise<{ armado: Armado | null; pedido: Armado | null }> {
  const d = await pedir<{ armado: Armado | null; pedido?: Armado | null }>(`${API(linea)}&action=hoy&linea=${linea}&sentido=${sentido}&nc=${Date.now()}`)
  return { armado: d.armado, pedido: d.pedido ?? null }
}

/** «Para preparar» (Bruno 12-dic-2026): los pedidos de una base (Zattia trae también Stunned), sin empezar, abiertos o preparados hoy. */
export async function leerParaPreparar(store: 'zattia' | 'bdi'): Promise<{ pedidos: Armado[]; sinMayorista: boolean }> {
  const d = await pedir<{ pedidos: Armado[]; sinMayorista?: boolean }>(`/api/datos?recurso=repo-armado&store=${store}&action=para-preparar&nc=${Date.now()}`)
  return { pedidos: d.pedidos || [], sinMayorista: d.sinMayorista === true }
}

/** «Enviar a preparar»: la lista queda fija en un pedido; reemplaza al que no se empezó. */
export async function enviarAPreparar(linea: LineaZ, sentido: Sentido, pedido: LineaPedido[], delLocal: string[] = []): Promise<{ pedido: Armado; reemplazo: boolean }> {
  const id = `ra${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  return escribir(linea, 'enviar', { id, linea, sentido, pedido, ...(delLocal.length ? { delLocal } : {}) })
}

/** Preparar desde «Para preparar»: el pedido pasa a ser la preparación de siempre. */
export const prepararPedido = (linea: LineaZ, id: string) => escribir<{ armado: Armado; yaHabia?: boolean }>(linea, 'preparar', { id })

export type PedidosSinArmar = { prendas: PrendaPedido[]; noLeidas: number; /** Lo que esos pedidos ya tienen en el Local. */ llevado?: LlevadoAntes[] }

/** Las prendas de los pedidos web sin armar, y cuántas órdenes no se pudieron leer. Tira error si Tienda Nube no contesta. */
export async function leerPedidosSinArmar(linea: LineaZ): Promise<PedidosSinArmar> {
  return pedir<PedidosSinArmar>(`${API(linea)}&action=pedidos-web&linea=${linea}&nc=${Date.now()}`)
}

/** BDI: las fundas que la pantalla Exhibición mandó y el Depósito todavía ⛔ preparó. `activa` = la ubicación está prendida. */
export type CambioEnReposicion = { id: string; lugar: string; pid: string; sid: string; name: string; size: string; sku: string | null; barcode: string | null }
export const leerExhibicion = () => pedir<{ activa: boolean; cambios: CambioEnReposicion[] }>(`${API('bdi')}&action=exhibicion&nc=${Date.now()}`)
/** Sacar del grupo Exhibición: vuelve a Pendientes de la pantalla Exhibición. */
export const sacarDeExhibicion = (cambio: string) => escribir('bdi', 'exhibicion-sacar', { cambio })

/** Los últimos armados de la línea (sin los descartados), del más nuevo al más viejo. */
export async function leerHistorial(linea: LineaZ, limit = 60): Promise<Armado[]> {
  const d = await pedir<{ armados: Armado[] }>(`${API(linea)}&action=historial&linea=${linea}&limit=${limit}&nc=${Date.now()}`)
  return d.armados || []
}

/** Lo que pasó con un renglón del pedido, para el detalle del historial. */
export type EstadoRenglon = 'completa' | 'parcial' | MotivoFaltante | 'sin-respuesta'
export function estadoRenglon(a: Pick<Armado, 'escaneos' | 'faltantes'>, l: LineaPedido): EstadoRenglon {
  const n = a.escaneos?.[l.vid] || 0
  if (n >= l.cant) return 'completa'
  const f = a.faltantes?.[l.vid]
  if (f) return f
  return n > 0 ? 'parcial' : 'sin-respuesta'
}

/** Cuántas unidades quedaron sin escanear marcadas «no encontrada» (o rechazadas por GN). */
export function noEncontradas(a: Pick<Armado, 'pedido' | 'escaneos' | 'faltantes'>): number {
  return a.pedido.reduce((s, l) => {
    const f = a.faltantes?.[l.vid]
    return f === 'no-estaba' || f === 'rechazada' ? s + l.cant - (a.escaneos?.[l.vid] || 0) : s
  }, 0)
}

/**
 * Las variantes que más veces aparecieron como no encontradas: la señal de un stock mal cargado
 * (el sistema dice que hay y en el estante no). Con `vivas`, sólo las que siguen sin encontrarse.
 */
export function masNoEncontradas(armados: Armado[], tope = 10, vivas?: Record<string, unknown>): { vid: string; name: string; size: string; sku: string; veces: number; unidades: number }[] {
  const m = new Map<string, { vid: string; name: string; size: string; sku: string; veces: number; unidades: number }>()
  for (const a of armados) {
    if (a.estado !== 'transferido') continue
    for (const l of a.pedido) {
      // 🔑 Sólo las que siguen sin encontrarse (Bruno 12-dic-2026): la que se encontró en una preparación posterior o se
      // corrigió con un ajuste de stock ya ⛔ está. `vivas` = las alertas «No encontrado» vivas (`noEncontradosVivos`).
      const vid = l.exhib ? `${l.pid}_${l.sid}` : l.vid
      if (vivas && !(vid in vivas)) continue
      const f = a.faltantes?.[l.vid]
      if (f !== 'no-estaba' && f !== 'rechazada') continue
      const x = m.get(vid) ?? { vid, name: l.name, size: l.size, sku: l.sku, veces: 0, unidades: 0 }
      x.veces++
      x.unidades += l.cant - (a.escaneos?.[l.vid] || 0)
      m.set(vid, x)
    }
  }
  return [...m.values()].sort((a, b) => b.veces - a.veces || b.unidades - a.unidades).slice(0, tope)
}

export async function abrirArmado(linea: LineaZ, sentido: Sentido, pedido: LineaPedido[]): Promise<{ armado: Armado; yaHabia?: boolean }> {
  const id = `ra${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  return escribir(linea, 'abrir', { id, linea, sentido, pedido })
}

/** La prenda que se suma de más: lo que identifica la variante. */
export type Prenda = Pick<LineaPedido, 'pid' | 'sid' | 'sku' | 'barcode' | 'name' | 'size'>

/** Suma una prenda DE MÁS con el PIN de la encargada (Bruno 30-nov). El servidor verifica el PIN y devuelve el armado con el renglón. */
export const sumarDeMasArmado = (linea: LineaZ, id: string, prenda: Prenda, persona: string, pin: string) =>
  escribir<{ ok: true; armado: Armado; autorizo: string }>(linea, 'de-mas', { id, prenda, persona, pin })

export const guardarArmado = (linea: LineaZ, id: string, escaneos: Record<string, number>, faltantes: Record<string, MotivoFaltante>, exhib?: ExhibArmado, insumos?: InsumosMarcados) =>
  escribir(linea, 'guardar', { id, escaneos, faltantes, ...(insumos ? { insumos } : {}), ...(exhib && Object.keys(exhib).length ? { exhib } : {}) })
export const cancelarArmado = (linea: LineaZ, id: string) => escribir(linea, 'cancelar', { id })
/**
 * Cambia cantidades con el armado empezado (Darío, 17-oct-2026): queda en el armado, así lo ve
 * cualquier compu. `topes`: los renglones que no se pudieron bajar de lo ya escaneado.
 */
export const cambiarCantidadesArmado = (linea: LineaZ, id: string, cambios: LineaPedido[]) =>
  escribir<{ ok: true; armado: Armado; topes: Record<string, number> }>(linea, 'cantidades', { id, cambios })
export const resolverArmado = (linea: LineaZ, id: string, hecha: boolean, transfer_id?: string) => escribir(linea, 'resolver', { id, hecha, transfer_id })

export type Rechazado = { vid: string; reason: string | null }

/** Hace la transferencia en Gestión Nube con lo escaneado. 422 = GN rechazó renglones y no movió nada. */
export async function transferirArmado(linea: LineaZ, id: string, escaneos: Record<string, number>, faltantes: Record<string, MotivoFaltante>, seguir = false, exhib?: ExhibArmado, insumos?: InsumosMarcados) {
  return escribir<{ ok: true; transfer: NonNullable<Armado['transfer']>; tanda: { transfer_id: string | number | null; unidades: number } | null }>(linea, 'transferir', { id, escaneos, faltantes, seguir, ...(insumos ? { insumos } : {}), ...(exhib && Object.keys(exhib).length ? { exhib } : {}) })
}

/** «depósito» o «local»: adónde va lo que se arma. */
export const destino = (sentido: SentidoArmado) => (vaAlDeposito(sentido) ? 'depósito' : 'local')
