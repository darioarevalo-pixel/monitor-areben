/**
 * LA «ALERTA DE STOCK» DE UN PRODUCTO QUE FALTÓ (Bruno 13-dic, «Cambiar producto»; 14-dic, «Cancelar» con «Sin stock»: «si igual que
 * cambiar producto»). ⛔ Archivo `_`: NO es una ruta. La usan `api/_erp-cambio-tn.js` y `api/_erp-cancelar.js`: UNA sola forma.
 *
 * Después del ajuste «Sin stock», si al producto le quedan unidades en CUALQUIER ubicación (menos el depósito mayorista y Exhibición) ⇒ una fila en
 * Alertas (`alertaDeCambio`) y la tarea de Lorena en la Agenda (`tareasDeAgenda`). Si falla, ⛔ deshace nada: lo hecho ya está; se
 * devuelve `{ error }` para decirlo.
 */
import { createClient } from '@supabase/supabase-js'
import { cfgDeMarca } from './_recepciones-base.js'
import { alertaDeCambio, claveStock } from '../lib/alertas/stock-cambio.core.js'
import { vendeDesde } from '../lib/erp/stock.core.js'

/**
 * @param {{ marca: string, linea: string, deposito: string, items: Array<{ product_id: any, size_id: any, nombre?: string|null }>,
 *   pedido: number|string|null, venta: number|string|null, usuario: string|null, que: string }} x
 * @param {{ conMotor: Function, supabase?: Function }} deps
 * @returns {Promise<Array<{ titulo: string, quedan: Record<string, number> } | { error: string }>>}
 */
export async function alertasSinStock({ marca, linea, deposito, items, pedido, venta, usuario, que }, deps) {
  const alertas = []
  if (!items?.length) return alertas
  try {
    const quedanEn = await deps.conMotor(marca, `${que} · alerta`, async (pg) => {
      const out = []
      for (const s of items) {
        const rows = (await pg.query(`select deposito, sum(cantidad)::int as n from stock_movimiento where linea = $1 and product_id = $2 and size_id = $3 group by deposito`, [linea, s.product_id, s.size_id])).rows
        const [v] = (await pg.query('select sku from variante where product_id = $1 and size_id = $2 limit 1', [s.product_id, s.size_id])).rows
        out.push({ ...s, sku: v?.sku ?? null, quedan: Object.fromEntries(rows.filter((r) => r.deposito !== 'deposito_mayorista' && vendeDesde(r.deposito)).map((r) => [r.deposito, Number(r.n)])) })
      }
      return out
    })
    const conQuedan = Array.isArray(quedanEn) ? quedanEn.filter((x) => Object.values(x.quedan).some((n) => n > 0)) : []
    if (conQuedan.length) {
      const cfg = cfgDeMarca('bdi')
      const sb = (deps.supabase ?? createClient)(cfg.url, cfg.key)
      const ahora = new Date().toISOString()
      for (const x of conQuedan) {
        const clave = claveStock(marca, x.product_id, x.size_id)
        const { data: previa } = await sb.from('alertas').select('*').eq('clave', clave).maybeSingle()
        const fila = alertaDeCambio({ store: marca, linea, pid: x.product_id, sid: x.size_id, sku: x.sku, titulo: x.nombre ?? x.sku ?? `Producto ${x.product_id}`,
          deposito, quedan: x.quedan, pedido, venta, persona: usuario }, previa ?? null, ahora)
        if (!fila) continue
        const { id: _id, ...sinId } = fila
        const { error } = await sb.from('alertas').upsert(sinId, { onConflict: 'clave' })
        if (error) throw error
        alertas.push({ titulo: fila.titulo, quedan: x.quedan })
      }
      // ⛔ import fijo: `_alertas.js` trae el motor (`motor/tn/paquete.mjs` ⇒ `db.mjs`), y `_erp.js` lo arrastraría entero.
      const { tareasDeAgenda } = await import('./_alertas.js')
      await tareasDeAgenda(sb)
    }
  } catch (e) {
    // Lo hecho ya está: la alerta que ⛔ se pudo abrir se dice, ⛔ deshace nada.
    console.error(`[erp] ${que}: alerta de stock`, e)
    alertas.push({ error: 'No se pudo abrir la alerta de stock.' })
  }
  return alertas
}
