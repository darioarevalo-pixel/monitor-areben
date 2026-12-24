/**
 * Lo que la pared de fundas de BDI lee del ERP: stock por ubicación (el libro) y ventas de 30 días. Las consultas las corre
 * `api/_exhibicion-bdi.js`; acá está también cómo se arma cada diseño para `reglas.core.js`. Sin red ni base.
 *
 * 🔑 DOS ventas distintas (medidas el 24-dic contra la planilla con la que se armó la pared: iguales en 145 de 155 diseños):
 *  - `v30` = todo lo que salió, mayorista incluido: dice cuánto DURA el Depósito.
 *  - `sin_sale` = local y online, sin lo vendido con 25 % o más abajo del precio de lista de ese día: dice si el diseño SE VENDE
 *    (regla de Bruno: el sale se separa siempre de la demanda).
 */
import { nombreCorto, sirve } from './reglas.core.js'

/** `$1`/`$2` = productos y variantes que hay que traer aunque ⛔ tengan stock (lo que está en la pared o en un cambio). */
export const SQL_CATALOGO = `with st as (
    select product_id, size_id,
           coalesce(sum(cantidad) filter (where deposito = 'deposito_minorista'), 0)::int as dep,
           coalesce(sum(cantidad) filter (where deposito = 'local'), 0)::int as loc,
           coalesce(sum(cantidad) filter (where deposito = 'exhibicion'), 0)::int as exh
      from stock_movimiento where linea = 'bdi' group by 1, 2),
  ve as (
    select l.product_id, l.size_id, sum(l.cantidad)::int as v30,
           coalesce(sum(l.cantidad) filter (where v.canal in ('local', 'online') and (pp.precio is null or l.precio >= pp.precio * 0.75)), 0)::int as sin_sale
      from venta v
      join venta_linea l on l.venta_id = v.id
      left join lateral (
        select p.precio from producto_precio p
         where p.product_id = l.product_id and p.lista = case v.canal when 'local' then 'local' else 'online' end
           and p.precio is not null and p.vigente_desde <= v.ocurrida_en
         order by p.vigente_desde desc limit 1) pp on v.canal in ('local', 'online')
     where v.marca = 'bdi' and v.estado = 'confirmada' and not v.prueba and v.ocurrida_en >= now() - interval '30 days'
     group by 1, 2)
  select p.id::text as producto, p.nombre, v.size_id::text as variante, v.talle, v.sku, v.barcode,
         coalesce(st.dep, 0) as dep, coalesce(st.loc, 0) as loc, coalesce(st.exh, 0) as exh,
         coalesce(ve.v30, 0) as v30, coalesce(ve.sin_sale, 0) as sin_sale
    from producto p
    join variante v on v.empresa_id = p.empresa_id and v.product_id = p.id
    left join st on st.product_id = v.product_id and st.size_id = v.size_id
    left join ve on ve.product_id = v.product_id and ve.size_id = v.size_id
   where p.marca = 'bdi'
     and ((p.categoria ilike '%funda%' and v.talle ilike '%iphone%'
           and (coalesce(st.dep, 0) > 0 or coalesce(st.loc, 0) > 0 or coalesce(st.exh, 0) <> 0 or coalesce(ve.v30, 0) <> 0))
       or (p.id, v.size_id) in (select * from unnest($1::bigint[], $2::bigint[])))`

/**
 * Las filas de `SQL_CATALOGO` + lo que se sabe de cada diseño (`exhibicion_diseno`) ⇒ `Map<producto, diseño>`.
 * Los totales se suman con TODOS los celulares; las variantes que quedan son las que la pared puede usar o ya usa.
 * @param {any[]} filas @param {any[]} fichas @param {{ p: number, t: number }[]} usadas
 */
export function catalogoDe(filas, fichas, usadas) {
  const ficha = new Map(fichas.map((f) => [Number(f.product_id), f]))
  const enUso = new Set(usadas.map((f) => `${f.p}:${f.t}`))
  const out = new Map()
  for (const r of filas) {
    const id = Number(r.producto), t = Number(r.variante)
    let d = out.get(id)
    if (!d) {
      const f = ficha.get(id)
      d = { id, nombre: nombreCorto(r.nombre), color: f?.color ?? null, estilo: f?.estilo ?? null, nueva: f?.nueva === true, importada: f?.importada === true, n30: 0, total: 0, venta30: 0, celulares: 0, v: [] }
      out.set(id, d)
    }
    const dep = Math.max(0, Number(r.dep)), v30 = Number(r.v30)
    d.total += dep; d.venta30 += v30; d.n30 += Number(r.sin_sale)
    if (dep > 0) d.celulares += 1
    if ((sirve(r.talle) && (dep > 0 || Number(r.exh) !== 0)) || enUso.has(`${id}:${t}`)) {
      d.v.push({ t, celular: r.talle, sku: r.sku || null, barcode: r.barcode || null, dep, libre: dep, loc: Number(r.loc), exh: Number(r.exh), v30 })
    }
  }
  return out
}

const funda = (p, t) => (p == null ? null : { p: Number(p), t: Number(t) })
export const lugarDe = (r) => ({ lugar: r.lugar, funda: funda(r.product_id, r.size_id) })
export const cambioDe = (r) => ({
  id: r.id, lugar: r.lugar, sale: funda(r.sale_product_id, r.sale_size_id), entra: funda(r.entra_product_id, r.entra_size_id),
  motivo: r.motivo, estado: r.estado, exhibidoEn: r.exhibido_en ? new Date(r.exhibido_en).toISOString() : null,
})
/** La retirada que todavía está en el Local. */
export const esRetiradaEnLocal = (r) => r.sale_product_id != null && r.retiro_ref == null && ['retirada', 'exhibida'].includes(r.estado)
