/**
 * Lo APARTADO por los pedidos mayoristas (Darío 9-dic, ítem 847; Bruno: el Físico baja «cuando se escanea, no cuando lo marca listo
 * completo»).
 *
 * 🔑 El pedido mayorista funciona como el de la tienda online: entra y APARTA (baja el Disponible) y el libro —el Físico— baja
 * recién cuando el depósito ESCANEA cada funda en Logística (`bajarLoEscaneado`); al quedar listo baja lo que falte (`bajarAlPreparar`). Antes del 9-dic la venta del pedido bajaba el libro al ENTRAR
 * y el conteo del estante nunca coincidía (M-163: MAPLE SYRUP 17 Pro, sistema 69 y estante 70).
 *
 * La cuenta es por pedido y talle: apartado = lo pedido (las líneas vivas de su venta) + lo que su venta YA movió del libro
 * (negativo). Así converge sin importar cuándo entró: el pedido viejo que ya bajó todo aparta 0 (⛔ se descuenta dos veces), el
 * nuevo aparta todo, y si a uno viejo se le devuelve el libro pasa solo a apartar.
 */

const q = async (db, sql, p = []) => (db.q ? db.q(sql, p) : (await db.query(sql, p)).rows)

/**
 * Puro. `filas`: una por (pedido, talle) con `pedido` (unidades vivas en la venta) y `libro` (lo que la venta movió, ≤ 0 si bajó).
 * @param {Array<{ product_id: any, size_id: any, pedido: number, libro: number }>} filas
 * @returns {Map<string, number>} 'pid:sid' → unidades apartadas
 */
export function apartadoDePedidos(filas) {
  const out = new Map()
  for (const f of filas) {
    const n = Math.max(0, Number(f.pedido) + Number(f.libro))
    if (!n) continue
    const k = `${Number(f.product_id)}:${Number(f.size_id)}`
    out.set(k, (out.get(k) ?? 0) + n)
  }
  return out
}

/** Lo que el pedido todavía ⛔ bajó del libro, por talle: el mismo cálculo, para UNA venta (lo que baja al quedar preparado). */
export const faltaBajar = apartadoDePedidos

// Lo que ya salió del estante (escaneado) ya está en el libro del pedido ⇒ deja de apartarse solo.
const SQL_VIVOS = `
  with vivos as (
    select v.id, v.deposito from pedido_mayorista p join venta v on v.id = p.venta_id
    where p.marca = $1 and ($2::text is null or v.deposito = $2) and p.anulado_en is null and p.preparado_en is null and p.despachado_en is null
      and v.estado = 'confirmada' and not v.prueba
  ), pedido as (
    select l.venta_id, l.product_id, l.size_id, sum(l.cantidad)::int as n from venta_linea l join vivos on vivos.id = l.venta_id
    where l.size_id is not null group by 1, 2, 3
  ), libro as (
    select vivos.id as venta_id, m.product_id, m.size_id, sum(m.cantidad)::int as n from stock_movimiento m
    join vivos on m.grupo = vivos.id::text and m.deposito = vivos.deposito group by 1, 2, 3
  )
  select coalesce(p.product_id, b.product_id) as product_id, coalesce(p.size_id, b.size_id) as size_id,
    coalesce(p.n, 0) as pedido, coalesce(b.n, 0) as libro
  from pedido p full join libro b on b.venta_id = p.venta_id and b.product_id = p.product_id and b.size_id = p.size_id`

/**
 * Lo apartado por los mayoristas sin preparar que salen de ESE depósito (`null`: de todos, para la pantalla de Stock), por 'pid:sid'.
 * Una base sin pedidos mayoristas: vacío.
 * @param {any} db  cliente pg o `{ q }`  @param {string} marca  @param {string|null} deposito
 */
export async function apartadoMayoristaDe(db, marca, deposito) {
  if (!marca || deposito === undefined) return new Map()
  // Una base sin pedidos mayoristas en el ERP (Zattia: `pedido_mayorista` sin `venta_id`) ⛔ aparta nada.
  const [t] = await q(db, `select exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'pedido_mayorista' and column_name = 'venta_id') as hay`)
  if (!t.hay) return new Map()
  return apartadoDePedidos(await q(db, SQL_VIVOS, [marca, deposito]))
}

/** Suma dos mapas 'pid:sid' → n (sin tocar ninguno). */
export function sumarApartado(a, b) {
  const out = new Map(a)
  for (const [k, n] of b) out.set(k, (out.get(k) ?? 0) + n)
  return out
}
