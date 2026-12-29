/**
 * ALERTAS DEL CATÁLOGO — la 1ª tanda que eligió Bruno el 28-nov (las palabras, aprobadas: «dale asi, me parece perfecto»):
 *   - **Oculto con stock**: el producto está oculto en Tiendanube y tiene stock para vender (plata quieta que nadie ve).
 *   - **Publicado sin stock**: está publicado y no le queda stock en ninguna variante.
 * Puro: lo usa `api/_alertas.js` con lo que lee de la base del ERP de cada marca (`tn_producto` / `tn_variante`, la copia
 * de la tienda que el motor mantiene al día; ⛔ se llama a Tiendanube). El stock es el DE LA TIENDA, como las tarjetas
 * «Mostrar con stock» y «Ocultar agotados» de Tienda Nube (`lib/tncat/agotados.ts`).
 *
 * 🔑 Una alerta por producto (`<tipo>:<tienda>:<tn_id>`): si el problema vuelve, se REABRE la misma. Y se CIERRA SOLA
 * («Resuelta · Se corrigió») cuando la tienda ya no lo muestra así — pero sólo en una tienda que se leyó bien
 * (`leidas`): una lectura que falló ⛔ cierra nada.
 *
 * ⛔ «Stock distinto» (la 3ª de la tanda) no está: desde el corte el ERP le manda el stock a Tiendanube solo, cada pocos
 * minutos (medido 9-dic: Zattia 2.638 de 2.672 variantes iguales; el resto, 34 variantes sin vínculo) ⇒ la alerta
 * casi nunca tendría casos. Se define con Bruno qué medir en su lugar.
 */

export const TIPOS_CATALOGO = {
  'oculto-con-stock': 'Oculto con stock',
  'publicado-sin-stock': 'Publicado sin stock',
}

/** Partes sueltas de bikini (bombacha / corpiño): están ocultas A PROPÓSITO, se venden por el conjunto (28-nov). */
export const PARTES_BIKINI = /^(BKB|BKC)-/i

export const claveCatalogo = (tipo, tienda, tnId) => `${tipo}:${tienda}:${tnId}`

/** La marca (base) de cada tienda: Stunned vive en la base de Zattia. */
export const storeDeTienda = (tienda) => (tienda === 'bdi' ? 'bdi' : 'zattia')

/** ¿Entra como alerta? Saca lo que está así a propósito. */
export function entra(d) {
  if (!d || !TIPOS_CATALOGO[d.tipo]) return false
  if (d.tipo === 'oculto-con-stock' && PARTES_BIKINI.test(String(d.sku || ''))) return false
  return true
}

/**
 * 🏁 Bruno 28-nov: las fundas de BF de BDI que dejó ocultas el 26-nov van **Sin aviso**. ⛔ hay una lista guardada de
 * cuáles eran ⇒ la PRIMERA vez que BDI se lee para «Oculto con stock», las fundas (`F-`) ocultas con stock nacen Sin aviso.
 * Las que se oculten después avisan como cualquiera.
 */
export const naceSinAviso = (d, primeraVezBdi) => !!primeraVezBdi && d.tienda === 'bdi' && d.tipo === 'oculto-con-stock' && /^F-/i.test(String(d.sku || ''))

const historial = (a) => (Array.isArray(a?.historial) ? a.historial : [])
const VIVAS = ['abierta', 'reabierta']

const NOTA_CIERRE = {
  'oculto-con-stock': 'Ya no está oculto con stock (se publicó o se vendió)',
  'publicado-sin-stock': 'Ya no está publicado sin stock (se ocultó o entró stock)',
}

/**
 * @param {{ detectados: {tipo:string, tienda:string, tn_id:string, nombre:string, sku?:string|null, stock:number}[],
 *           leidas: string[], existentes: any[], ahora: string }} p
 *   `leidas` = las tiendas que se leyeron bien (sólo en esas se cierra lo que ya no aparece).
 *   `existentes` = las alertas de estos tipos que ya hay.
 * @returns {{ nuevas: any[], cambios: { id: string, estado: string, cambios: any }[] }}
 *   `nuevas` se insertan (upsert por clave); `cambios` se aplican sólo si la fila sigue en ese estado.
 */
export function alertasDeCatalogo({ detectados, leidas, existentes, ahora }) {
  const porClave = new Map((existentes || []).map((a) => [a.clave, a]))
  const primeraVezBdi = !(existentes || []).some((a) => a.tipo === 'oculto-con-stock' && a.store === 'bdi')
  const vistas = new Set()
  const nuevas = []
  const cambios = []

  for (const d of detectados || []) {
    if (!entra(d) || !leidas.includes(d.tienda)) continue
    const clave = claveCatalogo(d.tipo, d.tienda, d.tn_id)
    if (vistas.has(clave)) continue
    vistas.add(clave)
    const datos = { tnId: String(d.tn_id), sku: d.sku || '', name: d.nombre, stock: Number(d.stock) || 0, tienda: d.tienda }
    const previa = porClave.get(clave)
    if (!previa) {
      const sinAviso = naceSinAviso(d, primeraVezBdi)
      nuevas.push({
        clave, tipo: d.tipo, store: storeDeTienda(d.tienda), linea: d.tienda, titulo: d.nombre, datos,
        estado: sinAviso ? 'sin_aviso' : 'abierta', abierta_en: ahora, actualizada_en: ahora,
        historial: [{ cuando: ahora, que: 'abierta', nota: sinAviso ? 'Funda de Black Friday que se dejó oculta el 26-nov: sin aviso' : `${TIPOS_CATALOGO[d.tipo]} · ${datos.stock} u` }],
      })
      continue
    }
    if (previa.estado === 'resuelta') {
      cambios.push({
        id: previa.id, estado: previa.estado,
        cambios: { estado: 'reabierta', resuelta_en: null, resuelta_por: null, como: null, nota: null, titulo: d.nombre, datos, actualizada_en: ahora, historial: [...historial(previa), { cuando: ahora, que: 'reabierta', nota: `${TIPOS_CATALOGO[d.tipo]} otra vez · ${datos.stock} u` }] },
      })
      continue
    }
    // Viva o sin aviso: sólo se refresca el stock (⛔ se ensucia el historial con cada lectura).
    if (Number(previa.datos?.stock) !== datos.stock || previa.titulo !== d.nombre) {
      cambios.push({ id: previa.id, estado: previa.estado, cambios: { titulo: d.nombre, datos, actualizada_en: ahora } })
    }
  }

  // Lo que estaba vivo y la tienda (leída bien) ya no muestra así ⇒ se corrigió.
  for (const a of existentes || []) {
    if (!TIPOS_CATALOGO[a.tipo] || !VIVAS.includes(a.estado) || vistas.has(a.clave)) continue
    const tienda = a.linea || a.datos?.tienda
    if (!leidas.includes(tienda)) continue
    const nota = NOTA_CIERRE[a.tipo]
    cambios.push({
      id: a.id, estado: a.estado,
      cambios: { estado: 'resuelta', como: 'se_corrigio', resuelta_en: ahora, resuelta_por: null, nota, actualizada_en: ahora, historial: [...historial(a), { cuando: ahora, que: 'resuelta', nota }] },
    })
  }
  return { nuevas, cambios }
}

/**
 * La consulta, en la base del ERP de cada marca. Devuelve los productos detectados y, aparte, una fila `_leida` por cada
 * tienda cuya copia está fresca (⛔ se decide con una copia vieja: el motor la relee cada pocos minutos).
 * El stock de un producto = la suma de sus variantes (un negativo cuenta 0); una variante sin límite (`stock` null) lo saca.
 */
export const SQL_CATALOGO = `
with lect as (
  select tienda from tn_catalogo_lectura
   where stock_leido_en > now() - interval '6 hours' and leida_en > now() - interval '12 hours'
), v as (
  select tienda, tn_product_id, bool_or(stock is null) ilim, sum(greatest(coalesce(stock, 0), 0))::int st, min(sku) sku
    from tn_variante group by 1, 2
)
select case when p.publicado then 'publicado-sin-stock' else 'oculto-con-stock' end tipo,
       p.tienda, p.tn_id::text tn_id, p.nombre, v.sku, v.st stock
  from tn_producto p join v on v.tienda = p.tienda and v.tn_product_id = p.tn_id
 where p.tienda in (select tienda from lect) and not v.ilim
   and ((not p.publicado and v.st > 0) or (p.publicado and v.st = 0))
union all
select '_leida', tienda, null, null, null, null from lect`

/**
 * Separa lo que devolvió la consulta: los detectados y las tiendas leídas. `ignorados` = los `tn_id` de `tn_ignorados` de esa
 * base («no revisar» de Tienda Nube): ⛔ avisan. 🔴 Esa tabla la lee el cliente de Supabase, ⛔ la conexión del motor (9-dic:
 * «permission denied for table tn_ignorados» en prod).
 */
export function leerFilas(rows, ignorados = new Set()) {
  const leidas = []
  const detectados = []
  for (const r of rows || []) {
    if (!r || typeof r.tipo !== 'string') continue
    if (r.tipo === '_leida') { if (r.tienda) leidas.push(String(r.tienda)); continue }
    if (TIPOS_CATALOGO[r.tipo] && r.tn_id && !ignorados.has(String(r.tn_id))) detectados.push({ tipo: r.tipo, tienda: String(r.tienda), tn_id: String(r.tn_id), nombre: String(r.nombre || ''), sku: r.sku || null, stock: Number(r.stock) || 0 })
  }
  return { leidas, detectados }
}
