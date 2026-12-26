// Compra sugerida — lo que se lee del ERP para calcular cuánto vende cada variante. La cuenta: lib/compra-sugerida/core.core.js.
//
// ⛔ Archivo `_`: NO es una ruta. Lo llama `api/_compras-flores.js` (action=sugerida).
// 🔑 Todo sale del ERP, ⛔ del espejo de Gestión Nube.
import { armarRitmos, DIAS_DE_HISTORIA, errorDeReglas, limpiarReglas } from '../lib/compra-sugerida/core.core.js'
import { masDias, normal } from '../lib/compras-flores/core.core.js'

const AR = "at time zone 'America/Argentina/Buenos_Aires'"
/** Sólo lo que se le compra a otro: lo propio ⛔ pasa por Flores, y es la mitad de las filas. */
const DE_TERCEROS = `select p.id from producto p join proveedor pv on pv.id = p.proveedor_id where upper(pv.nombre) not in ('ZATTIA', 'AREBEN', 'STUNNED')`

/** La última de cada proveedor, por su nombre de HOY en el ERP: si lo renombran, sus reglas lo siguen. */
function reglasPorNombre(filas, nombres) {
  const m = {}
  for (const f of [...filas].sort((a, b) => (a.creado_en < b.creado_en ? -1 : 1))) {
    const reglas = limpiarReglas(f.reglas)
    if (!errorDeReglas(reglas)) m[normal(nombres.get(String(f.proveedor_erp_id)) || f.proveedor)] = reglas
  }
  return m
}

/**
 * Una consulta tras otra: un cliente de pg ⛔ corre dos a la vez.
 * @param {Promise<object[]> | object[]} guardadas  las filas de `compra_flores_reglas`
 */
export async function leerRitmos(pg, hoy, guardadas) {
  const filas = async (sql, p) => (await pg.query(sql, p)).rows
  const desde = masDias(hoy, -DIAS_DE_HISTORIA)
  const productos = await filas(`select p.id::text as id, p.nombre, p.codigo_proveedor as codigo, pv.nombre as proveedor,
      (select min(v.sku) from variante v where v.product_id = p.id and v.sku is not null) as sku
    from producto p join proveedor pv on pv.id = p.proveedor_id where p.id in (${DE_TERCEROS})`)
  const variantes = await filas(`select product_id::text as producto, size_id::text as variante, talle as nombre
    from variante where product_id in (${DE_TERCEROS}) order by product_id, size_id`)
  const stock = await filas(`select product_id::text as producto, size_id::text as variante, sum(cantidad)::int as unidades
    from stock_movimiento where deposito in ('local', 'deposito') and product_id in (${DE_TERCEROS}) group by 1, 2`)
  const ventas = await filas(`select (v.ocurrida_en ${AR})::date::text as dia, l->>'product_id' as producto, l->>'size_id' as variante,
      (l->>'cantidad')::int as cantidad, (l->>'precio')::numeric as precio
    from venta_ficha v, jsonb_array_elements(v.lineas) l
    where v.estado = 'confirmada' and not v.prueba and v.tipo = 'venta' and v.ocurrida_en >= ($1::date::timestamp ${AR})`, [desde])
  const fotos = await filas(`select fecha::text as dia, product_id::text as producto, size_id::text as variante, sum(cantidad)::int as unidades
    from stock_foto where fecha >= $1::date and product_id in (${DE_TERCEROS}) group by 1, 2, 3`, [desde])
  const movimientos = await filas(`select (ocurrido_en ${AR})::date::text as dia, product_id::text as producto, size_id::text as variante,
      sum(cantidad)::int as unidades, sum(case when tipo = 'ingreso' then cantidad else 0 end)::int as ingreso
    from stock_movimiento where product_id in (${DE_TERCEROS}) group by 1, 2, 3`)
  const precios = await filas(`select product_id::text as producto, lista, precio, (vigente_desde ${AR})::date::text as dia
    from producto_precio where lista in ('online', 'local') and precio is not null and product_id in (${DE_TERCEROS}) order by vigente_desde`)
  const nombres = new Map((await filas('select id::text as id, nombre from proveedor order by id')).map((p) => [p.id, p.nombre]))
  const reglas = reglasPorNombre(await guardadas, nombres)
  const ritmos = armarRitmos({
    hoy, reglas, productos, variantes, ventas, fotos, movimientos, precios,
    stock: new Map(stock.map((s) => [`${s.producto}|${s.variante}`, s.unidades])),
  })
  return { ritmos, reglas }
}
