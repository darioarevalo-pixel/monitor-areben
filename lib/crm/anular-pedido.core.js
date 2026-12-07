/**
 * Quién anula un pedido mayorista desde el panel: Darío o Bruno (Darío 15-nov) — y el usuario «CRM», que usa SÓLO Darío
 * (Darío 7-dic: «solo yo lo uso el usuario crm»; no podía cerrar el M-150 desde el panel). La misma regla en el servidor
 * (`api/_erp.js`) y en el botón (`PedidosMayoristas.tsx`).
 */
import { esAprobador } from '../reposicion/armado.core.js'

/** @param {{ name?: string, admin?: boolean } | null | undefined} perfil @param {string | null | undefined} usuario el login (en el servidor viene en `perfil.name`: `user` suele faltar) */
export function puedeAnularPedido(perfil, usuario) {
  return esAprobador(perfil) || String(usuario || '').trim().toUpperCase() === 'CRM'
}
