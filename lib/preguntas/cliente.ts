/** Preguntas al bot de consultas (Bruno, 28 al 30-dic-2026): el pedido y los tipos. Contesta sólo con los manuales publicados. */
import { apiFetch } from '@/lib/api-fetch'

export type EstadoPregunta = 'contestada' | 'falta_regla' | 'no_corresponde'
export type GuiaCitada = { id: string; titulo: string }
export type Contestada = { id: string; estado: EstadoPregunta; respuesta: string; guias: GuiaCitada[]; revisada?: boolean }
export type ParaRevisar = {
  id: string
  motivo: 'sin_respuesta' | 'incorrecta'
  pregunta: string
  respuesta: string
  /** Lo que hay que definir (sin respuesta) o lo que dijo quien la marcó (incorrecta). */
  detalle: string
  autor: string
  seccion: string | null
  veces: number
  creado_en: string
}
export type Revision = { lista: ParaRevisar[]; gasto: { usado: number; tope: number } }

const URL = '/api/datos?recurso=preguntas'

async function pedir<T>(body?: Record<string, unknown>): Promise<T> {
  const r = await apiFetch(URL, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ recurso: 'preguntas', ...body }) } : undefined)
  const d = await r.json().catch(() => null)
  if (!r.ok || !d?.ok) throw new Error(d?.error || 'No se pudo: volvé a intentar.')
  return d as T
}

export const preguntar = (texto: string, seccion: string | null, anteriores: { pregunta: string; respuesta: string }[]) => pedir<Contestada>({ action: 'preguntar', texto, seccion, anteriores })
export const valorar = (id: string, sirvio: boolean, detalle = '') => pedir<{ ok: true }>({ action: 'valorar', id, sirvio, detalle })
/** ¿Está conectada la IA? Si no se puede saber, no: el botón ⛔ sale y la pantalla sigue igual. */
export const arebotActivo = () => apiFetch(`${URL}&vista=estado`).then((r) => (r.ok ? r.json() : null)).then((d) => !!d?.activo).catch(() => false)
export const leerRevision = () => pedir<Revision>()
export const responder = (id: string, respuesta: string) => pedir<{ ok: true }>({ action: 'responder', id, respuesta })
export const descartar = (id: string) => pedir<{ ok: true }>({ action: 'descartar', id })
