/**
 * Conteos pedidos (Darío 1-dic), del lado del cliente (`/api/deposito?recurso=conteo-pedidos`). La regla: `core.core.js`.
 */
import { apiFetch } from '@/lib/api-fetch'
import type { Marca } from '@/lib/nav.datos'

const API = '/api/deposito?recurso=conteo-pedidos'

export type ConteoPedido = {
  id: number
  store: Marca
  titulo: string
  productos: { pid: string; name: string }[]
  origen: 'a-mano' | 'alertas'
  estado: 'pendiente' | 'hecho' | 'cancelado'
  creado_por: string | null
  creado_en: string
}

async function pedir<T>(url: string, init: RequestInit | undefined, siFalla: string): Promise<T> {
  const r = await apiFetch(url, init)
  const d = await r.json().catch(() => null)
  if (!r.ok || !d?.ok) throw new Error((d && d.error) || siFalla)
  return d as T
}

/** Los pendientes de la marca. Los que ya se contaron enteros, el servidor los da por hechos antes de contestar. */
export const leerConteoPedidos = (store: Marca) =>
  pedir<{ pedidos: ConteoPedido[] }>(`${API}&store=${store}&nc=${Date.now()}`, undefined, 'No se pudieron leer los conteos enviados.').then((d) => d.pedidos)

const post = <T>(body: Record<string, unknown>, siFalla: string) =>
  pedir<T>(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ recurso: 'conteo-pedidos', ...body }) }, siFalla)

/** Sólo admin. */
export const enviarConteo = (store: Marca, productos: { pid: string; name: string }[], opts: { titulo?: string; origen?: 'a-mano' | 'alertas' } = {}) =>
  post<{ pedido: ConteoPedido }>({ action: 'crear', store, productos, ...opts }, 'No se pudo enviar el conteo.').then((d) => d.pedido)

/** Sólo admin. */
export const cancelarConteo = (id: number) => post<{ pedido: ConteoPedido }>({ action: 'cancelar', id }, 'No se pudo cancelar.').then((d) => d.pedido)
