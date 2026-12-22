/**
 * Alertas (la bandeja de administración, Bruno 30-nov), del lado del cliente (`/api/datos?recurso=alertas`).
 * La regla vive en `lib/alertas/core.core.js`.
 */
import { apiFetch } from '@/lib/api-fetch'
import type { Marca } from '@/lib/nav.datos'

const API = '/api/datos?recurso=alertas'

export type TipoAlerta = 'no-encontrado' | 'oculto-con-stock' | 'publicado-sin-stock' | 'pedido-cancelado' | 'venta-a-recibir' | 'cambio-a-recibir' | 'alerta-stock' | 'venta-ml-sin-registrar'
export type EstadoAlerta = 'abierta' | 'reabierta' | 'resuelta' | 'sin_aviso'
export type Alerta = {
  id: string
  clave: string
  tipo: TipoAlerta
  store: Marca
  linea: string | null
  titulo: string
  datos: { vid?: string; pid?: string | number; sku?: string; name?: string; size?: string; veces?: number; primera?: string; ultima?: string; persona?: string | null; tnId?: string; stock?: number; tienda?: string; /** «Pedido cancelado» */ numero?: number; canceladoEn?: string | null; productos?: number; empaquetadoEn?: string; /** «Venta a recibir» */ anuladaEn?: string | null; ventaId?: string; pedido?: number | string | null; /** «Cambio a recibir» */ desde?: string; /** «Venta sin registrar» */ porque?: string; detalle?: string; vendidaEn?: string | null }
  estado: EstadoAlerta
  abierta_en: string
  actualizada_en: string
  resuelta_en: string | null
  resuelta_por: string | null
  como: 'a_mano' | 'se_corrigio' | null
  nota: string | null
  historial: { cuando: string; que: string; quien?: string | null; nota?: string }[]
}

async function pedir<T>(url: string, init: RequestInit | undefined, siFalla: string): Promise<T> {
  const r = await apiFetch(url, init)
  const d = await r.json().catch(() => null)
  if (!r.ok || !d?.ok) throw new Error((d && d.error) || siFalla)
  return d as T
}

/** Sólo admin. */
export const leerAlertas = () => pedir<{ alertas: Alerta[] }>(`${API}&nc=${Date.now()}`, undefined, 'No se pudieron leer las alertas.').then((d) => d.alertas)
/** Sólo admin: las abiertas, para el número del menú. */
export const contarAlertas = () => pedir<{ abiertas: number }>(`${API}&vista=contador&nc=${Date.now()}`, undefined, 'No se pudo contar.').then((d) => d.abiertas)
/** Quien ve Reposición: los productos con una revisión abierta (la etiqueta «No encontrado»), vid → { veces, desde }. */
export const leerNoEncontrados = (store: Marca, linea: string) =>
  pedir<{ vivos: Record<string, { veces: number; desde: string | null }> }>(`${API}&vista=no-encontrados&store=${store}&linea=${linea}&nc=${Date.now()}`, undefined, 'No se pudieron leer los no encontrados.').then((d) => d.vivos)

export type AccionAlerta = 'resolver' | 'no-avisar' | 'volver-a-avisar'
/** ⚠️ El `Content-Type: application/json` NO es opcional: sin él Vercel no parsea el cuerpo. */
export const actuarSobreAlerta = (id: string, action: AccionAlerta, nota?: string) =>
  pedir<{ alerta: Alerta }>(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ recurso: 'alertas', action, id, ...(nota ? { nota } : {}) }) }, 'No se pudo cambiar la alerta.').then((d) => d.alerta)
