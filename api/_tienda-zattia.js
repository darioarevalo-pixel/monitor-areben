// Lo que la TIENDA ONLINE de Zattia (zattia.com.ar, tema `zattia-tema`) le pide al ERP. Sin sesión: lo pide el navegador
// de cualquier clienta, desde la tienda.
//
//   GET ?recurso=tienda-zattia
//     → { exclusivoOnline: ['<id de producto de TN>', …], masVendidosBikinis: ['<id>', …], hecho: ISO }
//
// · exclusivoOnline (Bruno 7-dic, Tablero 2504): el cartel «Exclusivo online» va en los productos MARCADOS «Exclusivo
//   online» en Reposición (lo que se decidió que no se exhibe: se queda en el depósito y, si se vende, Reposición lleva sólo
//   lo vendido) Y que ya están en el depósito: stock en el DEPÓSITO y NINGUNO en el LOCAL (producto entero). Bruno:
//   «cartel cuando se muevan». La marca vive en la config de Reposición (bdi-catalogo, `?solo=online`); el stock, en el
//   libro (`stock_movimiento`), al instante. ⛔ Alcanza con estar en el depósito: ahí también están los de otra temporada.
// · masVendidosBikinis (Bruno 7-dic, Tablero 2500): el orden de /bikinis/ = lo más vendido de los últimos 28 días, online
//   + local, SIN SALE (precio ≥25% abajo de la lista ⇒ ⛔ cuenta; el 10-15% de un evento SÍ). Una bikini es un kit de
//   piezas (`tn_kit_pieza`) ⇒ se cuentan sus piezas vendidas ÷ cuántas piezas tiene. TN ⛔ deja cargar un orden por API
//   (medido 7-dic): lo aplica el tema.
//
// 🔑 Devuelve SÓLO ids de producto de TN, que la tienda ya muestra: ⛔ cantidades, ⛔ precios, ⛔ ventas.
// Caché de la CDN 5 min: la tienda pide esto en cada página; la base la ve una vez cada 5 min.
import { conMotor as conMotorReal } from './_motor-pg.js'

const REPO_ONLINE = 'https://bdi-catalogo.vercel.app/api/reposicion?store=zattia&solo=online'
/** Los pids marcados «Exclusivo online» en Reposición. Falla ⇒ tira (503, ⛔ una lista vacía que apaga el cartel). */
async function leerMarcadosReal() {
  const r = await fetch(REPO_ONLINE, { signal: AbortSignal.timeout(5000) })
  const d = r.ok ? await r.json() : null
  if (!d || !Array.isArray(d.online)) throw new Error(`Reposición contestó ${r.status}`)
  return d.online.map(String)
}

const ORIGENES = ['https://zattia.com.ar', 'https://www.zattia.com.ar']
const SALE = 0.25 // ≥25% abajo de la lista es sale (la regla de demanda, 28-nov)

export const SQL_EXCLUSIVO = `
with s as (
  select product_id, size_id,
    coalesce(sum(cantidad) filter (where deposito = 'deposito'), 0) as dep,
    coalesce(sum(cantidad) filter (where deposito = 'local'), 0) as loc
  from stock_movimiento group by 1, 2)
select v.tn_product_id::text as id
from tn_vinculo x
join tn_variante v on v.tienda = x.tienda and v.variant_id = x.variant_id
left join s on s.product_id = x.product_id and s.size_id = x.size_id
where x.tienda = 'zattia' and x.product_id::text = any($1::text[])
group by 1
having sum(greatest(coalesce(s.dep, 0), 0)) > 0 and sum(greatest(coalesce(s.loc, 0), 0)) = 0
order by 1`

export const SQL_BIKINIS = `
with k as (
  select distinct v.tn_product_id::text as t, k.product_id::text as pid
  from tn_kit_pieza k join tn_variante v on v.tienda = k.tienda and v.variant_id = k.variant_id
  where k.tienda = 'zattia'),
piezas as (select t, count(distinct pid) as n from k group by 1),
-- 🔴 materialized + la unión por la clave numérica (21-dic, caída de BDI): sin esto, el plan volvía a recorrer
-- productos entera por cada venta de 28 días (1.395 veces por llamada, 1,5 s; 6,4 millones de recorridos desde abril).
-- Con esto: 1 recorrido, 87 ms, mismo resultado (medido contra la base de Zattia).
l as materialized (
  select l->>'product_id' as pid, (l->>'cantidad')::numeric as c, (l->>'precio')::numeric as p
  from venta_ficha v, jsonb_array_elements(v.lineas) l
  where v.estado = 'confirmada' and not v.prueba and v.tipo = 'venta' and v.ocurrida_en >= now() - interval '28 days'
    and l->>'product_id' ~ '^[0-9]+$')  -- el ::bigint de abajo tiraría error con un id raro (nunca uniría con productos)
select k.t as id, sum(l.c) / max(piezas.n) as u
from l
join k on k.pid = l.pid
join piezas on piezas.t = k.t
join productos pr on pr.id = l.pid::bigint
where l.p > 0 and pr.retailer_price > 0 and l.p > (1 - $1::numeric) * pr.retailer_price
group by 1
order by 2 desc, 1`

export default async function handler(req, res, deps = { conMotor: conMotorReal, leerMarcados: leerMarcadosReal }) {
  const origen = String(req.headers?.origin || '')
  if (ORIGENES.includes(origen)) res.setHeader('Access-Control-Allow-Origin', origen)
  res.setHeader('Vary', 'Origin')
  if (req.method !== 'GET') return res.status(405).json({ error: 'Método no permitido.' })

  const r = await (async () => {
    const marcados = await deps.leerMarcados()
    return deps.conMotor('zattia', 'La tienda de Zattia', async (pg) => {
    const [ex, bk] = await Promise.all([pg.query(SQL_EXCLUSIVO, [marcados]), pg.query(SQL_BIKINIS, [SALE])])
    return { exclusivoOnline: ex.rows.map((f) => String(f.id)), masVendidosBikinis: bk.rows.map((f) => String(f.id)) }
    })
  })().catch((e) => {
    console.error('[tienda-zattia]', e && e.message)
    return { status: 503, error: 'Todavía no disponible.' }
  })
  if (r.status) return res.status(r.status).json({ error: r.error })
  res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300, stale-while-revalidate=600')
  return res.status(200).json({ ...r, hecho: new Date().toISOString() })
}
