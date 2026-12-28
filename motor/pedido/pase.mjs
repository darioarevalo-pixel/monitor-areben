/**
 * LO QUE EL LOCAL LE TIENE QUE MANDAR AL DEPÓSITO por los pedidos mayoristas (sql/137), y lo que ⛔ hay en ningún lado.
 */
import { publicarSiEstaCompleto } from './camino.mjs'
import { DEPOSITO_PREPARA, EN_CAMINO, moverEnReparto, porVariante, reparte } from './reparto.mjs'
import { candadoReparto, nivelesPorUbicacion, salioDe } from './venta.mjs'

const q = async (db, sql, p = []) => (await db.query(sql, p)).rows

const vivos = (db, marca, extra = '') => q(db, `select p.id::text, p.numero::int, p.venta_id::text, p.reparto, p.a_preparar_en, p.preparacion_en, c.nombre as cliente
  from pedido_mayorista p join venta v on v.id = p.venta_id left join cliente c on c.id = p.cliente_id
  where p.marca = $1 and p.reparto is not null and p.anulado_en is null and p.preparado_en is null and p.despachado_en is null
    and v.estado = 'confirmada' and not v.prueba ${extra} order by p.numero`, [marca])

/**
 * Lo que estaba asignado al Local y ahora HAY en el Depósito pasa a salir del Depósito (Bruno 28-dic: lo que se estampa entra al Depósito), el
 * pedido más viejo primero. ⛔ mueve el libro: sólo cambia de dónde sale. Lo que ya se empezó a preparar ⛔ se toca. Publica lo que quedó
 * completo. Repetible: corre con cada lectura de Logística.
 * @param {import('pg').ClientBase} db sin transacción @param {string} marca @returns {Promise<{ movidas: number, publicados: number }>}
 */
export async function acomodarPedidos(db, marca) {
  const out = { movidas: 0, publicados: 0 }
  if (!reparte(marca)) return out
  const conLocal = (await vivos(db, marca, 'and p.preparacion_en is null')).filter((p) => p.reparto.some((r) => r.deposito === 'local'))
  for (const { id } of conLocal) {
    await db.query('begin')
    try {
      await candadoReparto(db, marca)
      const [p] = await q(db, `select id::text, reparto from pedido_mayorista where id = $1 and anulado_en is null and preparacion_en is null and preparado_en is null for update`, [id])
      if (p) {
        const del = [...porVariante(p.reparto)].filter(([, m]) => m.get('local') > 0)
          .map(([k, m]) => ({ product_id: Number(k.split(':')[0]), size_id: Number(k.split(':')[1]), n: m.get('local') }))
        // Sin lo suyo en el Local: si no, la falta del propio pedido se comería lo que acaba de entrar al Depósito.
        const niveles = await nivelesPorUbicacion(db, marca, del, { suelto: new Map(del.map((l) => [`${l.product_id}:${l.size_id}`, { local: l.n }])) })
        let reparto = p.reparto, movidas = 0
        for (const l of del) {
          const n = Math.min(l.n, niveles.get(`${l.product_id}:${l.size_id}`)?.[DEPOSITO_PREPARA] ?? 0)
          if (n > 0) { reparto = moverEnReparto(reparto, l, 'local', DEPOSITO_PREPARA, n); movidas += n }
        }
        if (movidas) await q(db, 'update pedido_mayorista set reparto = $2::jsonb where id = $1', [p.id, JSON.stringify(reparto)])
        out.movidas += movidas
        if (await publicarSiEstaCompleto(db, p.id)) out.publicados++
      }
      await db.query('commit')
    } catch (e) {
      await db.query('rollback').catch(() => {})
      throw e
    }
  }
  return out
}

/**
 * Por pedido vivo: lo que el Local tiene que `mandar`, lo que `falta` (⛔ hay: se estampa) y lo que está `en_camino`. Lo del Local se reparte
 * por orden de pedido. `enviado`: ya se mandó a preparar (al Local se le pide sólo eso; lo que falta se mira en todos). Sólo lee.
 * @param {import('pg').ClientBase} db @param {string} marca
 * @returns {Promise<Array<{ numero: number, cliente: string|null, enviado: boolean, renglones: Array<{ product_id: number, size_id: number, sku: string|null, barcode: string|null, nombre: string|null, talle: string|null, mandar: number, falta: number, en_camino: number }> }>>}
 */
export async function loDelLocal(db, marca) {
  if (!reparte(marca)) return []
  const pedidos = (await vivos(db, marca)).map((p) => ({ ...p, por: porVariante(p.reparto) }))
    .filter((p) => [...p.por.values()].some((m) => m.get('local') > 0 || m.get(EN_CAMINO) > 0))
  if (!pedidos.length) return []
  const claves = [...new Set(pedidos.flatMap((p) => [...p.por.keys()]))].map((k) => k.split(':').map(Number))
  const args = [claves.map((k) => k[0]), claves.map((k) => k[1])]
  const [fisico, fichas] = [
    await q(db, `select product_id, size_id, sum(cantidad)::int as n from stock_movimiento where linea = $1 and deposito = 'local'
      and (product_id, size_id) in (select * from unnest($2::bigint[], $3::bigint[])) group by 1, 2`, [marca, ...args]),
    await q(db, `select v.product_id, v.size_id, v.sku, v.barcode, v.talle, p.nombre from variante v join producto p on p.empresa_id = v.empresa_id and p.id = v.product_id
      where (v.product_id, v.size_id) in (select * from unnest($1::bigint[], $2::bigint[]))`, args),
  ]
  const clave = (x) => `${Number(x.product_id)}:${Number(x.size_id)}`
  const hay = new Map(fisico.map((f) => [clave(f), Math.max(0, f.n)])), ficha = new Map(fichas.map((f) => [clave(f), f]))
  const out = []
  for (const p of pedidos) {
    const salio = p.preparacion_en ? await salioDe(db, p.venta_id) : new Map()
    const renglones = []
    for (const [k, m] of p.por) {
      const debe = Math.max(0, (m.get('local') ?? 0) - (salio.get(`${k}:local`) ?? 0)), camino = m.get(EN_CAMINO) ?? 0
      if (!debe && !camino) continue
      const mandar = Math.min(debe, hay.get(k) ?? 0)
      hay.set(k, (hay.get(k) ?? 0) - mandar)
      const [product_id, size_id] = k.split(':').map(Number), f = ficha.get(k)
      renglones.push({ product_id, size_id, sku: f?.sku ?? null, barcode: f?.barcode ?? null, nombre: f?.nombre ?? null, talle: f?.talle ?? null, mandar, falta: debe - mandar, en_camino: camino })
    }
    if (renglones.length) out.push({ numero: p.numero, cliente: p.cliente ?? null, enviado: !!p.a_preparar_en, renglones })
  }
  return out
}
