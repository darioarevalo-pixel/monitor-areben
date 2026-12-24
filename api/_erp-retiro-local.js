/**
 * «RETIRA EN EL LOCAL» (Bruno 22-dic-2026): lo que la Caja y Reposición necesitan de las solicitudes. ⛔ Archivo `_`: NO es una ruta.
 *
 * La solicitud vive en el motor (`cambio_envio`, camino `retira`, sql/132): se pide y se cancela por `api/_erp-cambio-envio.js`, y la CIERRA el
 * cambio de la Caja (`registrarCambio` con `cambio_retiro_id`). Acá: marcar las que llegaron, encontrarlas por su CB y decir qué vuelve al depósito.
 */
import { esRetiro, venceRetiro } from '../lib/erp/cambio-envio.core.js'
import { SQL_STOCK_VARIANTE_LIBRO, stockDeVarianteLibro } from '../lib/stunned/inventario-erp.core.js'
import { MARCAS_RETIRO } from '../motor/venta/cambio-envio.core.mjs'

const REPO_ONLINE = 'https://bdi-catalogo.vercel.app/api/reposicion?store=zattia&solo=online'

/** `{ '12_34': 2 }` (la tanda de Reposición) o renglones ⇒ 'pid:sid' → unidades. */
const unidadesDe = (x) => {
  const filas = Array.isArray(x) ? x.map((r) => [`${Number(r.product_id)}:${Number(r.size_id)}`, Number(r.recibida ?? r.cantidad)]) : Object.entries(x ?? {}).map(([k, n]) => [k.replace('_', ':'), Number(n)])
  return filas.reduce((m, [k, n]) => (n > 0 ? m.set(k, (m.get(k) ?? 0) + n) : m), new Map())
}

/**
 * Marca las que ya están en el local. 🔴 ⛔ Lanza ni frena a quien la llama: la transferencia ya se hizo. Lo que falle queda en el log y lo levanta
 * la vuelta siguiente (cada vez que se abre Reposición).
 * @param {{ linea: string, llegaron?: any, usuario?: string | null }} que @param {{ conMotor: any }} deps
 */
export async function marcarLlegados({ linea, llegaron, usuario }, { conMotor }) {
  if (!MARCAS_RETIRO.includes(linea)) return []
  try {
    const { marcarEnLocal } = await import('../motor/venta/cambio-envio.mjs')
    const r = await conMotor('zattia', 'Retira en el local · llegó', (pg) => marcarEnLocal(pg, { marca: linea, usuario: usuario || 'reposicion', llegaron: unidadesDe(llegaron) }))
    if (!r.ok) throw new Error(r.error?.mensaje ?? r.error)
    return r.marcados
  } catch (e) {
    console.error(`[retira en el local] marcar ${linea}: ${e?.message ?? e}`)
    return []
  }
}

const sinRetiros = (e) => ['42P01', '42703', 'PGRST204', 'PGRST205'].includes(e?.code)

/** El CB escrito ⇒ la venta que lo tiene en curso, o null. */
export async function ventaDelCB(sb, numero) {
  const { data, error } = await sb.from('cambio_envio').select('venta_id').eq('camino', 'retira').eq('estado', 'en_curso').eq('numero', numero).limit(1)
  if (error) { if (!sinRetiros(error)) console.error('[retira en el local] buscar', error.message); return null }
  return data?.[0]?.venta_id ?? null
}

/**
 * Las ventas con su `retira`: lo que devuelve y lo que se lleva, para que la Caja lo abra cargado. Si todavía ⛔ está en el local va
 * en `enCamino` (Bruno 24-dic: que lo diga la fila), ⛔ en `retira`: así ⛔ se abre. Sin poder leerlo,
 * las ventas salen igual (y el motor ⛔ deja cambiarla sin su CB).
 */
export async function conRetiros(sb, marca, ventas, { conMotor, nombres }) {
  const ids = marca === 'zattia' ? ventas.filter((v) => MARCAS_RETIRO.includes(v.marca)).map((v) => v.id) : []
  if (!ids.length) return ventas
  try {
    const { data, error } = await sb.from('cambio_envio').select('id, venta_id, marca, numero, camino, estado, en_local_en, cambio_envio_linea(n, lado, venta_linea_id, product_id, size_id, sku, nombre, cantidad)')
      .in('venta_id', ids).eq('camino', 'retira').eq('estado', 'en_curso').eq('prueba', false)
    if (error) { if (!sinRetiros(error)) throw new Error(error.message); return ventas }
    if (!data?.length) return ventas
    const llegaron = data.filter((c) => c.en_local_en)
    const enCamino = new Map(data.filter((c) => esRetiro(c) && !c.en_local_en).map((c) => [c.venta_id, { numero: Number(c.numero), devuelve: c.cambio_envio_linea.filter((l) => l.lado === 'sale').sort((a, b) => a.n - b.n).map((l) => ({ lineaId: l.venta_linea_id, cantidad: l.cantidad })) }]))
    const conCamino = (v) => (enCamino.has(v.id) ? { ...v, enCamino: enCamino.get(v.id) } : v)
    if (!llegaron.length) return ventas.map(conCamino)
    const lineas = llegaron.flatMap((c) => c.cambio_envio_linea.filter((l) => l.lado === 'entra').map((l) => ({ ...l, marca: c.marca })))
    const [deNombre, stock] = await Promise.all([
      nombres(sb, lineas.map((l) => l.product_id)),
      conMotor(marca, 'Retira en el local · stock', async (pg) => {
        const por = new Map()
        for (const l of lineas) por.set(`${l.product_id}/${l.size_id}`, stockDeVarianteLibro((await pg.query(SQL_STOCK_VARIANTE_LIBRO, [String(l.product_id), String(l.size_id), l.marca])).rows))
        return { por }
      }),
    ])
    if (!stock.por) throw new Error(stock.error)
    const porVenta = new Map(llegaron.filter(esRetiro).map((c) => {
      const de = (lado) => c.cambio_envio_linea.filter((l) => l.lado === lado).sort((a, b) => a.n - b.n)
      return [c.venta_id, {
        id: c.id, numero: Number(c.numero), hasta: venceRetiro(c),
        devuelve: de('sale').map((l) => ({ lineaId: l.venta_linea_id, cantidad: l.cantidad })),
        lleva: de('entra').map((l) => {
          const k = `${l.product_id}/${l.size_id}`, n = deNombre.get(k), s = stock.por.get(k)
          return { cantidad: l.cantidad, stock: { local: s.local, deposito: s.deposito, fuente: 'erp', atras: [] },
            variante: { product_id: Number(l.product_id), size_id: Number(l.size_id), product_name: n?.nombre ?? l.nombre, size_name: n?.talle ?? '', sku: l.sku ?? '', barcode: n?.codigo ?? '' } }
        }),
      }]
    }))
    return ventas.map(conCamino).map((v) => ({ ...v, retira: porVenta.get(v.id) ?? null }))
  } catch (e) {
    console.error('[retira en el local] ventas', e?.message ?? e)
    return ventas
  }
}

/** Por qué ese CB ⛔ se puede retirar, ANTES de esperar la transferencia de la clienta. El motor vuelve a mirar todo al guardar. */
export async function frenoDelRetiro(db, { id, ventaId, cambioRef, cancela = false }) {
  // El reintento del cambio que SÍ entró: lo contesta el motor («ya existía»).
  if ((await db.query(`select 1 from venta where origen = 'caja' and origen_ref = $1`, [cambioRef])).rows.length) return null
  const [c] = (await db.query(`select numero::int, estado, to_jsonb(c)->>'en_local_en' as llego from cambio_envio c where id = $1 and venta_id = $2 and camino = 'retira'`, [id, ventaId])).rows
  if (!c) return 'Ese cambio no es de esta venta.'
  // Se cancela con un cambio común: ya cancelado o sin llegar, da igual; retirado, ⛔.
  if (cancela && c.estado !== 'cerrado') return null
  if (c.estado !== 'en_curso') return `El CB-${c.numero} ${c.estado === 'cerrado' ? 'ya se retiró' : 'está cancelado'}.`
  return c.llego ? null : `El CB-${c.numero} todavía no está en el local.`
}

/** Los Exclusivo online, de la config de Reposición. Hoy sólo publica los de Zattia: los de Stunned ⛔ salen por acá (los propone igual Devolución). */
let guardado = { en: 0, online: /** @type {Set<string> | null} */ (null) }
/** @returns {Promise<Set<string>>} */
export async function leerOnline() {
  if (guardado.online && Date.now() - guardado.en < 5 * 60_000) return guardado.online
  const r = await fetch(REPO_ONLINE, { signal: AbortSignal.timeout(2500) })
  const d = r.ok ? await r.json() : null
  if (!Array.isArray(d?.online)) throw new Error(`Reposición contestó ${r.status}`)
  const online = new Set(d.online.map(String))
  guardado = { en: Date.now(), online }
  return online
}

const SQL_VOLVIO = `select l.product_id::text as p, p.nombre, va.talle, (-l.cantidad)::int as cantidad from venta_linea l join venta v on v.id = l.venta_id
    left join producto p on p.empresa_id = v.empresa_id and p.id = l.product_id left join variante va on va.empresa_id = v.empresa_id and va.product_id = l.product_id and va.size_id = l.size_id
  where l.venta_id = $1 and l.cantidad < 0 order by l.n`
const SQL_SOLICITADO = `select l.product_id::text as p, l.nombre, l.cantidad - coalesce((select sum(v.cantidad) from venta_linea v
      where v.venta_id = $2 and v.cantidad > 0 and v.product_id = l.product_id and v.size_id = l.size_id), 0)::int as cantidad
  from cambio_envio_linea l where l.cambio_id = $1 and l.lado = 'entra' order by l.n`

/**
 * «Exclusivo online, no exhibir» (Bruno 22-dic; reporte de Darío, Tablero 1100: en TODOS los cambios de la Caja): de lo que quedó en el local —lo que
 * devolvió y, de un CB retirado o cancelado por este cambio, lo solicitado que ⛔ se llevó—, lo que vuelve al depósito. Es un aviso: el cambio ya está hecho, así que si algo ⛔ se puede
 * leer, ninguno.
 * @param {any} db @param {{ ventaId: string, cambioId?: string | null }} cambio la venta del cambio, y el CB que cerró
 */
export async function alDepositoDe(db, { ventaId, cambioId = null }, { leer = leerOnline } = {}) {
  try {
    const online = await leer()
    const quedo = [...(await db.query(SQL_VOLVIO, [ventaId])).rows, ...(cambioId ? (await db.query(SQL_SOLICITADO, [cambioId, ventaId])).rows : [])]
    return quedo.filter((l) => online.has(String(l.p)) && l.cantidad > 0).map((l) => [l.nombre, l.talle].filter(Boolean).join(' · ') + (l.cantidad > 1 ? ` × ${l.cantidad}` : ''))
  } catch (e) {
    console.error('[retira en el local] al depósito', e?.message ?? e)
    return []
  }
}
