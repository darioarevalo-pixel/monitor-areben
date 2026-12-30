/** Reposición › Pedir, del lado de la pantalla. Las reglas viven en `pide-local.core.js`. */
import { apiFetch } from '@/lib/api-fetch'
import type { NroPedido } from './paraPedido'
import type { LineaZ } from './porVentas'
import * as nucleo from './pide-local.core.js'
import { storeDeLinea, type LineaPedido } from './armado'

export type EstadoPideLocal = 'pendiente' | 'para_preparar' | 'preparado' | 'no_encontrado' | 'sacado'
export type PideLocal = {
  id: string
  tipo: 'producto' | 'insumo'
  /** Producto: su variante. Insumo: el id del catálogo de Insumos (vacío = uno nuevo, escrito a mano). */
  vid: string
  name: string
  /** Insumo: la unidad (paquete, rollo…). */
  size: string
  sku: string
  /** Pendiente: lo que falta. Una parte pudo salir en una reposición anterior. */
  cant: number
  /** El N° de orden de Tienda Nube; `null` = otro motivo. */
  nro: number | null
  texto: string
  estado: EstadoPideLocal
  creado_en: string
}
export type InsumoPedible = { id: string; nombre: string; unidad: string }
export type NuevoPideLocal = Pick<PideLocal, 'tipo' | 'vid' | 'name' | 'size' | 'sku' | 'cant' | 'nro' | 'texto'>
export type Reparto = Record<string, { va: number; espera: number }>

export const MOTIVO_TN = nucleo.MOTIVO_TN
export const faltaMotivo = nucleo.faltaMotivo
export const yaSale: (p: { nro: number | null }, linea: LineaPedido | undefined, numeros?: NroPedido[]) => number = nucleo.yaSale
export const repartir: (pedidos: PideLocal[], calculado: LineaPedido[], deposito: (vid: string) => number, numeros?: Record<string, NroPedido[]>) => Reparto = nucleo.repartir
export const sumarLoDelLocal: (calculado: LineaPedido[], pedidos: PideLocal[], reparto: Reparto, lineaNueva: (vid: string, n: number) => LineaPedido | undefined) => LineaPedido[] = nucleo.sumarLoDelLocal

export const yaPedido: (pedidos: PideLocal[], x: Pick<PideLocal, 'tipo' | 'vid' | 'name' | 'nro'>) => string | null = nucleo.yaPedido
export const losQueVan: (pedidos: PideLocal[], reparto: Reparto, calculado: LineaPedido[], numeros?: Record<string, NroPedido[]>) => string[] = nucleo.losQueVan

const API = (l: LineaZ) => `/api/datos?recurso=repo-armado&store=${storeDeLinea(l)}`
async function leer<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await apiFetch(url, init)
  const d = await r.json().catch(() => null)
  if (!r.ok || !d?.ok) throw new Error((d && d.error) || 'No se pudo leer lo que pide el Local.')
  return d as T
}
const escribir = (l: LineaZ, action: string, datos: Record<string, unknown>) =>
  leer<{ pedidos: PideLocal[] }>(API(l), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, store: storeDeLinea(l), linea: l, ...datos }) })

export const leerPideLocal = async (l: LineaZ): Promise<{ pedidos: PideLocal[]; insumos: InsumoPedible[] }> => {
  const d = await leer<{ pedidos?: PideLocal[]; insumos?: InsumoPedible[] }>(`${API(l)}&action=pide-local&linea=${l}&nc=${Date.now()}`)
  return { pedidos: d.pedidos || [], insumos: d.insumos || [] }
}
export const pedirDelLocal = (l: LineaZ, renglones: NuevoPideLocal[]) => escribir(l, 'pide-local-pedir', { renglones })
export const sacarDelLocal = (l: LineaZ, id: string) => escribir(l, 'pide-local-sacar', { id })
