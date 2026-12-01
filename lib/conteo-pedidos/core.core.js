/**
 * CONTEOS PEDIDOS (Darío 1-dic-2026: «quiero mandarle yo el trabajo que tienen que hacer»). Puro: lo usan el handler
 * (`api/_conteo-pedidos.js`) y la pantalla (Conteo de depósito, Alertas). JS plano porque lo importa el servidor.
 *
 * Un admin elige QUÉ contar y se lo envía al depósito: en el Conteo de depósito aparece con SOLO esos productos. Se da por
 * hecho solo cuando TODOS sus productos tienen un conteo de depósito guardado después de enviarlo (`cubiertos`).
 * Tabla `conteo_pedidos` (base de BDI, `sql/migrate-conteo-pedidos.sql`).
 */

export const MAX_PRODUCTOS = 500

/** Los productos de un pedido, limpios: `{ pid, name }`, sin repetidos ni vacíos. */
export function limpiarProductos(lista) {
  const vistos = new Set()
  const out = []
  for (const p of Array.isArray(lista) ? lista : []) {
    const pid = p && p.pid != null ? String(p.pid).trim() : ''
    if (!pid || vistos.has(pid)) continue
    vistos.add(pid)
    out.push({ pid, name: String((p && p.name) || '').trim().slice(0, 200) || pid })
  }
  return out
}

/** El título que se ve si no se escribe uno: «Chrome Case, Clear Premium y 3 más». */
export function tituloPorDefecto(productos) {
  const n = productos.length
  if (!n) return 'Conteo'
  if (n <= 2) return productos.map((p) => p.name).join(' y ')
  return `${productos.slice(0, 2).map((p) => p.name).join(', ')} y ${n - 2} más`
}

/** ¿Es un conteo de DEPÓSITO? La tabla `conteos_deposito` la comparten los cuatro conteos y se separan por `resumen.modo`. */
export const esDeDeposito = (c) => {
  const modo = c && c.resumen && c.resumen.modo
  return !modo || modo === 'deposito'
}

/**
 * Los productos del pedido que ya se contaron: un conteo de depósito de la marca, guardado DESPUÉS de enviarlo, que los trae
 * en `resumen.productos`.
 * @param {{ creado_en: string, productos: { pid: string }[] }} pedido
 * @param {{ fecha_aplicado?: string, resumen?: { modo?: string, productos?: { pid: string|number }[] } }[]} conteos
 * @returns {string[]} los pid contados
 */
export function cubiertos(pedido, conteos) {
  const desde = String(pedido.creado_en || '')
  const contados = new Set()
  for (const c of conteos || []) {
    if (!esDeDeposito(c) || String(c.fecha_aplicado || '') < desde) continue
    for (const p of (c.resumen && c.resumen.productos) || []) contados.add(String(p.pid))
  }
  return (pedido.productos || []).map((p) => String(p.pid)).filter((pid) => contados.has(pid))
}

/** ¿Ya está hecho? Todos sus productos contados. */
export const completo = (pedido, conteos) => (pedido.productos || []).length > 0 && cubiertos(pedido, conteos).length === pedido.productos.length

/** Los productos de las alertas «No encontrado» vivas de una marca, para enviarlas a contar (uno por producto, ⛔ por talle). */
export function productosDeAlertas(alertas, store) {
  return limpiarProductos(
    (alertas || [])
      .filter((a) => a && a.tipo === 'no-encontrado' && a.store === store && (a.estado === 'abierta' || a.estado === 'reabierta') && a.datos && a.datos.pid)
      .map((a) => ({ pid: a.datos.pid, name: a.datos.name || a.titulo })),
  )
}

/** Los pid que ya están en un conteo enviado PENDIENTE (Darío 1-dic: «Enviar a contar» no se tiene que poder repetir). */
export function pidsEnviados(pedidos) {
  const out = new Set()
  for (const p of pedidos || []) {
    if (!p || p.estado !== 'pendiente') continue
    for (const x of p.productos || []) out.add(String(x.pid))
  }
  return out
}

/** De `productos`, los que todavía no están en un conteo enviado pendiente. */
export const sinEnviar = (productos, pedidos) => {
  const ya = pidsEnviados(pedidos)
  return (productos || []).filter((p) => !ya.has(String(p.pid)))
}
