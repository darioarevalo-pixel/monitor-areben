/**
 * «Sin reponer»: el producto se apaga de la reposición y ⛔ se vuelve a mandar al local hasta que alguien lo prende en
 * Configurar. Usa la lista de `cfg.apagados` de siempre (la que ya respeta `porVentas.decidir`): frena sólo el «llevar»,
 * no el «devolver».
 *
 * 🔑 **Se prende SOLO** en Stunned (en Zattia pasa a Exclusivo online desde el 25-dic, ver `pasarAExclusivoOnline`; Bruno 12-dic-2026): si una devolución deja el local en 0 de un producto, la Reposición no lo vuelve
 * a mandar. Antes se apagaba al CONFIRMAR la solicitud (Darío 26-oct-2026: «de forma definitiva; si luego se quiere volver
 * a vender, hay que prenderlo manualmente»); la solicitud ya ⛔ existe (Devolución = Reposición al revés).
 */

import { cfgVentas } from './porVentas'
import type { RepoCfg } from './tipos'

/** Suma estos productos a los apagados (sin repetir). */
export function apagarProductos(cfg: RepoCfg, pids: string[]): RepoCfg {
  const apagados = [...new Set([...cfg.apagados.map(String), ...pids.map(String)])]
  return apagados.length === cfg.apagados.length ? cfg : { ...cfg, apagados }
}

/** Vuelve a reponer estos productos. */
export function prenderProductos(cfg: RepoCfg, pids: string[]): RepoCfg {
  const fuera = new Set(pids.map(String))
  return { ...cfg, apagados: cfg.apagados.map(String).filter((p) => !fuera.has(p)) }
}

/**
 * Zattia: lo que una devolución deja con el local en 0 pasa a **Exclusivo online** (Bruno 25-dic-2026: «si se deja en cero para a
 * exclusivo online directamente»). En «Sin reponer» su pedido online salía en Reposición, sin número ni bolsa (#7887, SHORT DOK).
 * Le gana a otra marca del producto y lo saca de «Sin reponer»: si alguien lo saca de Exclusivo online, vuelve a reponerse.
 */
export function pasarAExclusivoOnline(cfg: RepoCfg, pids: string[]): RepoCfg {
  if (!pids.length) return cfg
  const cv = cfgVentas(cfg, 'zattia')
  const modosProd = { ...cv.modosProd }
  for (const pid of pids) modosProd[String(pid)] = { modo: 'online' }
  return prenderProductos({ ...cfg, ventas: { ...cfg.ventas, modosProd } }, pids)
}

/**
 * Los productos que una devolución deja con el local en 0. `local` = lo que había en el local de cada producto ANTES de
 * transferir, sumando TODAS sus variantes (⛔ sólo las de la lista: un talle que no vuelve sigue colgado); `vuelven` = lo
 * que se transfirió al depósito por variante. Puro.
 */
export function quedanEnCero(pedido: { vid: string; pid: string }[], vuelven: Record<string, number>, local: Record<string, number>): string[] {
  const porPid: Record<string, number> = {}
  for (const l of pedido) porPid[l.pid] = (porPid[l.pid] || 0) + Math.max(0, vuelven[l.vid] || 0)
  return Object.keys(porPid).filter((pid) => porPid[pid] > 0 && porPid[pid] >= Math.max(0, local[pid] || 0))
}

/** Lo que había en el local de cada producto, sumando sus variantes (lo negativo cuenta 0). */
export function localPorProducto(inv: { pid: string; local: number }[]): Record<string, number> {
  const out: Record<string, number> = {}
  for (const it of inv) out[String(it.pid)] = (out[String(it.pid)] || 0) + Math.max(0, it.local)
  return out
}
