/** Exhibición de BDI, del lado del cliente (`/api/datos?recurso=exhibicion-bdi`). Qué hace cada verbo: `api/_exhibicion-bdi.js`. */
import { apiFetch } from '@/lib/api-fetch'

const API = '/api/datos?recurso=exhibicion-bdi'

export type Funda = { p: number; t: number }
export type VarianteFunda = { t: number; celular: string; sku: string | null; barcode: string | null; dep: number; libre: number; loc: number; exh: number; v30: number }
export type Diseno = {
  id: number; nombre: string; color: string | null; estilo: string | null; nueva: boolean; importada: boolean
  n30: number; total: number; venta30: number; celulares: number; v: VarianteFunda[]
}
export type MotivoCambio = 'armado' | 'diseno' | 'modelo' | 'manual' | 'fallado' | 'faltante'
export type EstadoCambio = 'pendiente' | 'en_reposicion' | 'preparada' | 'retirada' | 'exhibida'
export type Cambio = { id: string; lugar: string; sale: Funda | null; entra: Funda | null; motivo: MotivoCambio; estado: EstadoCambio; exhibidoEn: string | null }
export type Propuesta = { lugar: string; sale: Funda; entra: Funda | null; motivo: MotivoCambio }
export type ParedBdi = {
  lugares: { lugar: string; funda: Funda | null }[]
  cambios: Cambio[]
  /** Los exhibidos en los últimos 7 días. */
  recientes: Cambio[]
  /** Fundas retiradas que siguen en el Local, sin transferir. */
  retiradas: Cambio[]
  propuestas: Propuesta[]
  proximas: string[]
  disenos: Diseno[]
  stockMinimo: number
  coleccion: string
  /** La ubicación Exhibición está activa en el ERP. */
  activa: boolean
  leidoEn: string
  puede: { editar: boolean }
}
export type DestinoRetiradas = 'deposito_minorista' | 'local'
type ConLugar = Funda & { lugar: string }

async function leerRespuesta<T>(r: Response): Promise<T> {
  const d = await r.json().catch(() => null)
  if (!r.ok || !d?.ok) throw new Error(d?.error || 'No se pudo: volvé a intentar.')
  return d as T
}

export async function leerPared(): Promise<ParedBdi> {
  return leerRespuesta(await apiFetch(`${API}&nc=${Date.now()}`))
}

async function accion<T>(nombre: string, datos: object): Promise<T> {
  return leerRespuesta(await apiFetch(API, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ recurso: 'exhibicion-bdi', accion: nombre, ...datos }),
  }))
}

export const elegirFundas = (cambios: ConLugar[]) => accion('elegir', { cambios })
export const deshacerCambio = (id: string) => accion('deshacer', { id })
export const enviarAReposicion = (cambios: ConLugar[]) => accion<{ enviadas: number }>('enviar', { cambios })
export const escanearFunda = (codigo: string) => accion<{ accion: 'retirar' | 'exhibir'; id: string; lugar: string; nombre: string }>('escanear', { codigo })
export const transferirRetiradas = (destino: DestinoRetiradas) => accion<{ numero: number; unidades: number; recibida: boolean }>('transferir', { destino })
export const ajustarExhibida = (lugar: string, motivo: 'fallado' | 'faltante') => accion<{ numero: number }>('ajuste', { lugar, motivo })
export const configurarExhibicion = (stockMinimo: number) => accion('configurar', { stockMinimo })
