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

import { reparte } from './reparto.mjs'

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

// Con REPARTO (sql/136, Stunned): lo mismo, por ubicación — lo que sale de cada una lo dice el pedido, ⛔ la cabecera de la venta.
const SQL_REPARTO = `
  with vivos as (
    select v.id, p.reparto from pedido_mayorista p join venta v on v.id = p.venta_id
    where p.marca = $1 and p.reparto is not null and p.anulado_en is null and p.preparado_en is null and p.despachado_en is null
      and v.estado = 'confirmada' and not v.prueba
  ), pedido as (
    select vivos.id as venta_id, r.product_id, r.size_id, r.deposito, sum(r.cantidad)::int as n
    from vivos cross join lateral jsonb_to_recordset(vivos.reparto) as r(product_id bigint, size_id bigint, deposito text, cantidad int)
    where r.deposito <> 'en_camino' and ($2::text is null or r.deposito = $2) group by 1, 2, 3, 4
  ), libro as (
    select vivos.id as venta_id, m.product_id, m.size_id, m.deposito, sum(m.cantidad)::int as n from stock_movimiento m
    join vivos on m.grupo = vivos.id::text where $2::text is null or m.deposito = $2 group by 1, 2, 3, 4
  )
  select p.product_id, p.size_id, p.n as pedido, coalesce(b.n, 0) as libro
  from pedido p left join libro b on b.venta_id = p.venta_id and b.product_id = p.product_id and b.size_id = p.size_id and b.deposito = p.deposito`

/**
 * Lo apartado por los mayoristas sin preparar que salen de ESE depósito (`null`: de todos, para la pantalla de Stock), por 'pid:sid'.
 * Una base sin pedidos mayoristas: vacío.
 * @param {any} db  cliente pg o `{ q }`  @param {string} marca  @param {string|null} deposito
 */
export async function apartadoMayoristaDe(db, marca, deposito) {
  if (!marca || deposito === undefined) return new Map()
  // Una base sin pedidos mayoristas en el ERP (Zattia: `pedido_mayorista` sin `venta_id`) ⛔ aparta nada.
  const [t] = await q(db, `select count(*) filter (where column_name = 'venta_id') > 0 as hay, count(*) filter (where column_name = 'reparto') > 0 as reparto
    from information_schema.columns where table_schema = 'public' and table_name = 'pedido_mayorista'`)
  if (!t.hay) return new Map()
  if (t.reparto && reparte(marca)) return apartadoDePedidos(await q(db, SQL_REPARTO, [marca, deposito]))
  return apartadoDePedidos(await q(db, SQL_VIVOS, [marca, deposito]))
}

/** Suma dos mapas 'pid:sid' → n (sin tocar ninguno). */
export function sumarApartado(a, b) {
  const out = new Map(a)
  for (const [k, n] of b) out.set(k, (out.get(k) ?? 0) + n)
  return out
}

// ── El CAMBIO CON ENVÍO en curso (sql/106, `lib/venta/cambio-envio.mjs`) ──
// Vive acá, ⛔ allá: la Caja (`registrarCambio`) y la pantalla de Stock lo leen sin cargar el motor de Tienda Nube.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** ¿La base tiene la sql/106? Sin ella ⛔ hay cambios con envío y todo lo demás sigue igual. */
export const hayCambioEnvio = async (db) => (await q(db, `select to_regclass('cambio_envio') is not null as hay`))[0].hay

/** El que ya SALIÓ y espera que vuelva el viejo (sql/121) sigue en curso, pero ya es una venta: ahí se descuenta, ⛔ acá. Por `to_jsonb`: sin la 121, null. */
const SIN_SALIR = `to_jsonb(c)->>'salio_en' is null`

/** Cuántas unidades de cada línea de venta están en un cambio con envío EN CURSO: `venta_linea.id` → unidades. */
export async function enCambioConEnvio(db, lineaIds) {
  const ids = [...new Set((lineaIds || []).map(String).filter((x) => UUID.test(x)))]
  if (!ids.length || !(await hayCambioEnvio(db))) return new Map()
  const filas = await q(db, `select l.venta_linea_id::text as id, sum(l.cantidad)::int as n from cambio_envio_linea l join cambio_envio c on c.id = l.cambio_id
    where l.lado = 'sale' and c.estado = 'en_curso' and ${SIN_SALIR} and l.venta_linea_id = any($1::uuid[]) group by 1`, [ids])
  return new Map(filas.map((f) => [f.id, f.n]))
}

/**
 * Lo que apartan los cambios con envío en curso que salen de ESE depósito (`null`: de todos), por 'pid:sid'. La unidad nueva sigue en el
 * estante: el Físico baja recién cuando sale. Una venta anulada ⛔ aparta.
 */
export async function apartadoPorCambiosDe(db, marca, deposito) {
  if (!marca || deposito === undefined || !(await hayCambioEnvio(db))) return new Map()
  const filas = await q(db, `select l.product_id, l.size_id, sum(l.cantidad)::int as n from cambio_envio_linea l join cambio_envio c on c.id = l.cambio_id join venta v on v.id = c.venta_id
    where c.marca = $1 and ($2::text is null or c.deposito = $2) and c.estado = 'en_curso' and ${SIN_SALIR} and l.lado = 'entra' and v.estado = 'confirmada' and not c.prueba group by 1, 2`, [marca, deposito])
  return new Map(filas.map((f) => [`${Number(f.product_id)}:${Number(f.size_id)}`, f.n]))
}

/** Lo apartado que ⛔ es de un pedido de Tienda Nube: los mayoristas sin preparar y los cambios con envío. UN camino para todos los que restan. */
export async function apartadoFueraDeTN(db, marca, deposito) {
  return sumarApartado(await apartadoMayoristaDe(db, marca, deposito), await apartadoPorCambiosDe(db, marca, deposito))
}

/**
 * CUÁNDO cambió por última vez lo apartado fuera de Tienda Nube, por 'pid:sid' (Ger 30-dic): apartar ⛔ mueve el libro ni toca un pedido de
 * TN, y sin esto `GET /stock` cambiaba `reserved` con el `updated_at` viejo ⇒ `updated_since` ⛔ lo traía.
 * Mayoristas: el que aparta (sin preparar), por su versión, y el anulado, por cuándo se anuló. Del preparado en adelante manda el libro. ⛔ la
 * versión de todos: un pago de la clienta mueve la de TODOS sus pedidos (sql/071). Lo que se SACÓ de un pedido o de un cambio sale de su historial.
 * Puede traer de más (el pedido cambió y ese talle no); ⛔ de menos.
 */
export async function cambiosFueraDeTN(db, marca) {
  const out = new Map()
  if (!marca) return out
  const sumar = (filas) => {
    for (const f of filas) {
      const k = `${Number(f.product_id)}:${Number(f.size_id)}`, y = out.get(k)
      if (f.cuando && (!y || new Date(f.cuando) > new Date(y))) out.set(k, f.cuando)
    }
  }
  const [t] = await q(db, `select count(*) filter (where column_name in ('venta_id', 'actualizado_en')) = 2 as hay, to_regclass('public.pedido_mayorista_cambio') is not null as historial
    from information_schema.columns where table_schema = 'public' and table_name = 'pedido_mayorista'`)
  if (t.hay) {
    sumar(await q(db, `with p as (select id, lineas, anulado_en, preparado_en, despachado_en, actualizado_en from pedido_mayorista where marca = $1 and venta_id is not null),
        l as (select lineas, coalesce(anulado_en, actualizado_en) as cuando from p where anulado_en is not null or (preparado_en is null and despachado_en is null)
          ${t.historial ? "union all select c.antes->'lineas', c.cuando from pedido_mayorista_cambio c join p on p.id = c.pedido_id" : ''})
      select r.product_id, r.size_id, max(l.cuando) as cuando
      from l cross join lateral jsonb_to_recordset(case when jsonb_typeof(l.lineas) = 'array' then l.lineas else '[]' end) as r(product_id bigint, size_id bigint)
      where r.size_id is not null group by 1, 2`, [marca]))
  }
  if (await hayCambioEnvio(db)) {
    sumar(await q(db, `select l.product_id, l.size_id, max(c.actualizado_en) as cuando from cambio_envio c join cambio_envio_linea l on l.cambio_id = c.id and l.lado = 'entra'
      where c.marca = $1 and not c.prueba group by 1, 2`, [marca]))
    const [h] = await q(db, `select to_regclass('cambio_envio_pago') is not null as hay`)
    if (h.hay) sumar(await q(db, `select (x->>'product_id')::bigint as product_id, (x->>'size_id')::bigint as size_id, max(e.en) as cuando
      from cambio_envio_pago e join cambio_envio c on c.id = e.cambio_id cross join lateral jsonb_array_elements(case when jsonb_typeof(e.detalle->'productos') = 'array' then e.detalle->'productos' else '[]' end) x
      where c.marca = $1 and not c.prueba and e.que = 'sacado' and x->>'size_id' is not null group by 1, 2`, [marca]))
  }
  return out
}
