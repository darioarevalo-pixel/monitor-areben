// «Exhibido» y «Pendiente de exhibición» en la Caja (Bruno, 26-dic). La regla vive en `lib/caja/exhibicion.core.js`.
//
//   GET  ?recurso=caja&action=exhibicion                     → { habilitado, pendientes }
//   GET  ?recurso=caja&action=exhibicion-buscar&q=           → { productos, exacto }
//   POST ?recurso=caja { action: 'exhibicion-agregar', product_id, size_id }           → { habilitado, pendientes }
//   POST ?recurso=caja { action: 'exhibicion-cerrar', codigo | product_id + size_id }  → { habilitado, pendientes, exhibido }
//
// 🔑 La llave es la tabla (`sql/migrate-caja-exhibicion.sql`): sin ella contesta `habilitado: false` y la pantalla ⛔ muestra nada.
// ⛔ Archivo `_`: NO es una ruta, entra por `api/_caja.js`.
import { claveVariante, cuenta, filasDeVenta, pendientesDe } from '../lib/caja/exhibicion.core.js'
import { palabrasDeBusqueda } from '../lib/caja/buscar.core.js'
import { lineaDe } from '../lib/lineas.core.js'

const ABIERTAS = 1000
const HALLADOS = 6
const APAGADO = { habilitado: false, pendientes: [] }
export const faltaExhibicion = (e) => !!e && (e.code === '42P01' || e.code === 'PGRST205' || /caja_exhibicion.*(does not exist|schema cache)/i.test(e.message || ''))

/** Con la venta ya guardada. 🔴 ⛔ Frena la venta: si ⛔ se pudo anotar, queda en el log (y `exhibido` en el renglón). */
export async function anotarExhibidos(sb, ventas) {
  const filas = ventas.filter((v) => v.store === 'zattia').flatMap(filasDeVenta)
  if (!filas.length) return
  try {
    const { error } = await sb.from('caja_exhibicion').insert(filas)
    if (error) throw new Error(error.message)
  } catch (e) {
    console.error('[caja] exhibido sin anotar:', e && e.message)
  }
}

/** @param {any} o `deps`: lo que la Caja sabe leer (`porCodigo`, `porNombre`, `exactas` → [{ variante, espejo }], `stockLocal`) */
export async function exhibicion({ accion, metodo, sb, store, puesto, q, b, quien, deps }) {
  const ok = (body) => ({ status: 200, body })
  const mal = (status, error) => ({ status, body: { error } })
  if ((metodo === 'GET') !== ['exhibicion', 'exhibicion-buscar'].includes(accion)) return mal(405, 'Método no permitido.')
  // El evento vende sólo Stunned, y BDI ⛔ lo usa.
  if (store !== 'zattia' || puesto !== 'local') return accion === 'exhibicion' ? ok(APAGADO) : mal(400, 'Pendiente de exhibición es del local de Zattia.')

  /** El stock del local AHORA; si Areben Gestión ⛔ contesta, el de anoche. */
  const conStock = async (vs) => {
    const vivo = vs.length ? await deps.stockLocal(vs.map((v) => v.variante)).catch((e) => ({ error: e && e.message })) : new Map()
    if (vivo instanceof Map) return new Map(vs.map((v) => [claveVariante(v.variante), vivo.get(claveVariante(v.variante)) ?? 0]))
    console.warn('[caja] exhibición, stock de anoche:', vivo.error)
    return new Map(vs.map((v) => [claveVariante(v.variante), v.espejo.local]))
  }
  const leer = async () => {
    const { data, error } = await sb.from('caja_exhibicion').select('id, product_id, size_id, sku, nombre, talle, origen, venta:caja_venta(estado, anulada)')
      .eq('store', store).is('cerrado_en', null).order('creado_en', { ascending: true }).limit(ABIERTAS)
    if (faltaExhibicion(error)) return null
    if (error) throw new Error(error.message)
    const filas = (data || []).filter(cuenta)
    const vs = filas.length ? await deps.exactas([...new Set(filas.map((f) => Number(f.product_id)))]) : []
    const claves = new Set(filas.map(claveVariante))
    const mias = vs.filter((v) => claves.has(claveVariante(v.variante)))
    return { filas, pendientes: pendientesDe(filas, await conStock(mias), new Map(mias.map((v) => [claveVariante(v.variante), v.variante.barcode]))) }
  }
  const lista = (x) => ({ habilitado: true, pendientes: x.pendientes })

  if (accion === 'exhibicion') {
    const x = await leer()
    return ok(x ? lista(x) : APAGADO)
  }

  if (accion === 'exhibicion-buscar') {
    const texto = String(q.q || '').trim().slice(0, 80)
    if (texto.length < 2) return ok({ productos: [], exacto: false })
    const deZattia = (vs) => vs.filter((v) => lineaDe(store, v.variante.sku) === 'zattia')
    let vs = deZattia(await deps.porCodigo(texto))
    const exacto = vs.length > 0
    if (!exacto) {
      const palabras = palabrasDeBusqueda(texto)
      vs = palabras.length ? deZattia(await deps.porNombre(palabras)) : []
    }
    vs = vs.slice(0, HALLADOS)
    const local = await conStock(vs)
    return ok({ exacto, productos: vs.map(({ variante: v }) => ({ product_id: v.product_id, size_id: v.size_id, sku: v.sku ?? null, barcode: v.barcode ?? null, nombre: v.product_name ?? '', talle: v.size_name ?? '', local: local.get(claveVariante(v)) ?? 0 })) })
  }

  const pid = Number(b.product_id), sid = Number(b.size_id)
  const conVariante = pid > 0 && sid > 0
  const x = await leer()
  if (!x) return mal(409, 'Falta correr sql/migrate-caja-exhibicion.sql en la base de la marca.')

  if (accion === 'exhibicion-agregar') {
    if (!conVariante) return mal(400, 'Falta el producto.')
    const k = `${pid}_${sid}`
    if (x.pendientes.some((p) => claveVariante(p) === k)) return ok(lista(x))
    const [v] = (await deps.exactas([pid])).filter((y) => claveVariante(y.variante) === k)
    if (!v) return mal(404, 'Ese producto no está en el inventario.')
    if (lineaDe(store, v.variante.sku) !== 'zattia') return mal(400, 'Pendiente de exhibición es sólo de Zattia.')
    if (!((await conStock([v])).get(k) > 0)) return mal(409, 'Sin stock en el local.')
    const { error } = await sb.from('caja_exhibicion').insert([{ store, product_id: pid, size_id: sid, sku: v.variante.sku ?? null, nombre: v.variante.product_name ?? null, talle: v.variante.size_name ?? null, origen: 'manual', creado_por: quien }])
    if (error) throw new Error(error.message)
    return ok(lista(await leer()))
  }

  if (accion === 'exhibicion-cerrar') {
    const codigo = String(b.codigo || '').trim().slice(0, 80)
    if (!codigo && !conVariante) return mal(400, 'Falta el producto.')
    const claves = new Set(codigo ? (await deps.porCodigo(codigo)).map((v) => claveVariante(v.variante)) : [`${pid}_${sid}`])
    const p = x.pendientes.find((y) => claves.has(claveVariante(y)))
    // Con el tilde, si otra computadora ya lo cerró, la lista al día alcanza: ⛔ es un error.
    if (!p) return codigo ? mal(404, 'Ese producto no está pendiente de exhibición.') : ok(lista(x))
    // Sólo las filas que se están mostrando: la de una venta que todavía espera la transferencia sigue abierta.
    const ids = x.filas.filter((f) => claveVariante(f) === claveVariante(p)).map((f) => f.id)
    const { error } = await sb.from('caja_exhibicion').update({ cerrado_en: new Date().toISOString(), cerrado_por: quien, cierre: codigo ? 'lector' : 'tilde' }).in('id', ids).is('cerrado_en', null)
    if (error) throw new Error(error.message)
    return ok({ habilitado: true, pendientes: x.pendientes.filter((y) => y !== p), exhibido: { nombre: p.nombre, talle: p.talle } })
  }
  return mal(400, 'Acción desconocida.')
}
