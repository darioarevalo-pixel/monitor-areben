/**
 * Las solicitudes de Sesión de fotos, para que las lea Claude (Bruno, 30-dic-2026: Lorena pidió «las que cerré hoy»). Puro.
 * LISTA CERRADA de campos: ⛔ salen precios, ventas de GN ni el historial de cambios. ⛔ Escribe nada.
 * El estado, lo que salió y a dónde volvió son los de la pantalla (`lib/sesionfotos/pos.core.js`).
 */
import { destinoDe, enSalida, estadoPos, faltaRecibir, ladoDe, ORIGENES } from '../sesionfotos/pos.core.js'
import { coincideTexto } from './lecturas.core.js'

/** Hasta cuántos renglones por página. Una solicitud ⛔ se parte: la que es más grande va sola. */
export const TOPE_RENGLONES_VER = 200
export const ESTADOS_FOTOS = Object.freeze({ pendiente: 'Pendiente', preparada: 'Preparada', cerrada: 'Cerrada' })
const LADO = { deposito: 'Depósito', local: 'Local' }

const num = (x) => Number(x) || 0
const suma = (l, f) => l.reduce((a, x) => a + f(x), 0)
const enArgentina = (ms) => new Date(ms - 3 * 3600_000).toISOString()
const diaDe = (ms) => enArgentina(ms).slice(0, 10)
const horaDe = (ms) => enArgentina(ms).slice(0, 16).replace('T', ' ')
/** Cuándo se cerró. Las de antes del 12-dic-2026 ⛔ lo tienen anotado. */
const cierreDe = (s) => (estadoPos(s) === 'cerrada' && num(s.recibio?.ts) ? num(s.recibio.ts) : null)

/** Un producto de la solicitud, para afuera. */
function renglon(s, i) {
  const volvio = num((s.devuelto || {})[i.vid])
  const a = {}
  for (let u = 0; u < volvio; u++) { const d = LADO[destinoDe(s, i, u)]; a[d] = (a[d] ?? 0) + 1 }
  const falta = faltaRecibir(s, i), noEncontrado = num((s.noEncontrado || {})[i.vid])
  return {
    producto: i.nombre, color_talle: i.variante || null, sku: i.sku || null, cantidad: num(i.qty),
    // Una vieja sin salida anotada: lo que volvió, salió.
    salio: Math.max(enSalida(s, i), volvio), volvio, ...(volvio ? { entro_a: a } : {}),
    ...(falta ? { falta_que_vuelva: falta } : {}), ...(noEncontrado ? { no_encontrado: noEncontrado } : {}), ...(i.manual ? { sin_codigo: true } : {}),
  }
}

export function solicitudParaVer(s) {
  const productos = (s.items || []).map((i) => renglon(s, i))
  const estado = estadoPos(s), cierre = cierreDe(s)
  const entro = {}
  for (const p of productos) for (const [d, n] of Object.entries(p.entro_a ?? {})) entro[d] = (entro[d] ?? 0) + n
  const salidas = ORIGENES.flatMap((o) => ladoDe(s, o).salidas.flatMap((t) => (t.docs || []).filter((d) => d.numero).map((d) => `S-${d.numero}`)))
  return {
    solicitud: String(s.id), motivo: s.descripcion || null, fecha: s.fecha ?? null, estado: ESTADOS_FOTOS[estado], pedida_por: s.creadoPor || null,
    ...(estado === 'cerrada' ? { cerrada_por: s.recibio?.por || null, cerrada_el: cierre && horaDe(cierre), ...(cierre ? {} : { cierre: 'No quedó anotado quién la cerró ni cuándo.' }) } : {}),
    salidas, unidades: { pedidas: suma(productos, (p) => p.cantidad), salieron: suma(productos, (p) => p.salio), volvieron: suma(productos, (p) => p.volvio), entraron_a: entro, falta_que_vuelvan: suma(productos, (p) => p.falta_que_vuelva ?? 0) },
    productos,
  }
}

/** «hoy» o AAAA-MM-DD ⇒ el día; null si no se entiende. */
const diaPedido = (v, hoy) => {
  if (v === 'hoy') return hoy
  const d = /^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? new Date(`${v}T00:00:00Z`) : null
  return d && !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v ? v : null
}

/**
 * @param {any[]} lista los documentos guardados, de la más nueva a la más vieja
 * @param {{ estado?: string, cerrada_desde?: string, cerrada_hasta?: string, buscar?: string, pagina?: number, ahora: number }} p
 */
export function solicitudesPara(lista, { estado, cerrada_desde, cerrada_hasta, buscar, pagina = 1, ahora }) {
  if (estado !== undefined && !Object.hasOwn(ESTADOS_FOTOS, estado)) return { error: 'El estado es pendiente, preparada o cerrada.' }
  const hoy = diaDe(ahora)
  const porFecha = cerrada_desde !== undefined || cerrada_hasta !== undefined
  const desde = cerrada_desde === undefined ? '0000' : diaPedido(cerrada_desde, hoy), hasta = cerrada_hasta === undefined ? '9999' : diaPedido(cerrada_hasta, hoy)
  if (!desde || !hasta) return { error: 'La fecha va AAAA-MM-DD, o «hoy».' }
  if (desde > hasta) return { error: 'La fecha desde es posterior a la fecha hasta.' }
  if (porFecha && estado && estado !== 'cerrada') return { error: 'La fecha de cierre es sólo de las cerradas.' }

  const base = lista.filter((s) => (!estado || estadoPos(s) === estado)
    && (!buscar || coincideTexto(buscar, { nombre: s.descripcion, talle: '', sku: '' }) || (s.items || []).some((i) => coincideTexto(buscar, { nombre: i.nombre, talle: i.variante, sku: i.sku }))))
  const todas = porFecha ? base.filter((s) => { const c = cierreDe(s); return c && diaDe(c) >= desde && diaDe(c) <= hasta }) : base
  const sinFecha = porFecha ? base.filter((s) => estadoPos(s) === 'cerrada' && !cierreDe(s)).length : 0

  const paginas = [[]]
  let van = 0
  for (const s of todas) {
    const n = (s.items || []).length
    if (van && van + n > TOPE_RENGLONES_VER) { paginas.push([]); van = 0 }
    paginas[paginas.length - 1].push(s)
    van += n || 1
  }
  const faltan = suma(paginas.slice(pagina), (x) => x.length)
  return {
    hoy, total_solicitudes: todas.length, total_unidades_que_volvieron: suma(todas, (s) => suma(s.items || [], (i) => num((s.devuelto || {})[i.vid]))),
    solicitudes: (paginas[pagina - 1] ?? []).map(solicitudParaVer), pagina, quedaron_afuera: faltan,
    ...(faltan ? { sigue: `Faltan ${faltan} solicitudes: pedí lo mismo con pagina ${pagina + 1}.` } : {}),
    ...(sinFecha ? { sin_fecha_de_cierre: `${sinFecha} cerradas viejas no tienen anotada la fecha de cierre y no entran en esta búsqueda.` } : {}),
  }
}
