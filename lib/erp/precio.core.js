/**
 * ERP › Precios (paso 5, sólo lectura por ahora): el precio de un producto en cada LISTA (local, online, mayorista) y su
 * COSTO, como los tiene el motor (`precio_vigente` / `costo_vigente`, sql/009), con de dónde salió cada uno, y al lado
 * lo que dicen GN (el espejo `productos`) y Tienda Nube (`tn_variante`). Puro: el handler lee las filas.
 *
 * 🔑 Bruno, 14-oct: el precio del LOCAL sale de TN **o** de una lista PROPIA (conviven); el COSTO lo trae la importación
 * de TN. Mientras GN vive, el motor COPIA precio y costo de GN (`fuente = 'gn'`); lo que se cargue en el ERP (`carga`/`oc`)
 * ⛔ lo pisa la copia. Por eso la ficha avisa cuando TN y el ERP no dicen lo mismo: es lo que hay que mirar al cortar.
 * Precio y costo son POR PRODUCTO (⛔ variante): medido 14-oct, 0 productos con precios distintos por variante en TN.
 */

import { parsearMonto } from '../compromisos/plata.core.js'
import { esStunned } from '../lineas.core.js'
// Lo que COBRA TN (la promo si es menor): la MISMA regla que la Caja y que la copia del motor (sql/018).
import { ofertaVigente } from '../tienda.core.js'

/** Las listas en el orden en que se muestran (las que la base tenga de más van al final). */
export const ORDEN_LISTAS = ['local', 'online', 'oferta', 'mayorista']

/** De dónde salió un precio o un costo, para la pantalla. */
// `suelta` (motor sql/018): la fila que deshace una carga; la lista vuelve a seguir a la suya.
export const NOMBRE_FUENTE = { gn: 'Inicial', carga: 'Cargado', tn: 'Tienda Nube', oc: 'Orden de compra', suelta: 'Igualado a otra lista' }

const num = (x) => (x == null || x === '' ? null : Number(x))

/**
 * La `marca` del motor de un producto = su LÍNEA. En la base de Zattia es `stunned` si CUALQUIER variante tiene SKU `STU…`
 * (la MISMA regla que la copia de GN del motor): mirar una variante sola puede caer en una sin SKU y escribir la carga en
 * `zattia` mientras la copia escribe en `stunned` ⇒ dos filas vigentes del mismo producto, inmutables.
 */
export function lineaDelProducto(marca, skus) {
  if (marca !== 'zattia') return marca
  return (skus || []).some((s) => esStunned(s)) ? 'stunned' : 'zattia'
}
const distinto = (a, b) => a != null && b != null && Math.abs(Number(a) - Number(b)) > 1

/** El valor que más se repite (y si hubo más de uno): el producto de TN puede tener una variante con otro precio. */
function elQueMas(valores) {
  const n = new Map()
  // Un 0 en TN es que falta (la copia del motor tampoco lo copia): ⛔ cuenta.
  for (const v of valores) if (v != null && v > 0) n.set(v, (n.get(v) || 0) + 1)
  const [valor = null] = [...n.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([v]) => v)
  return { valor, distintos: n.size > 1 }
}

/**
 * `efectivos` = `precio_lista` (sql/011, si ya está): el precio que vale de verdad en cada lista (el local SIGUE al online
 * salvo que tenga uno cargado). Sin ella, lo vigente de cada lista tal cual. Con 018 el local sigue a `oferta` (lo que COBRA
 * TN) y una lista con precio cargado que sigue a otra se puede SOLTAR (`puedeSoltar`).
 * @param {{ listas: Array<{ id: string, nombre: string, sigue?: string | null }>, vigentes: any[], efectivos?: any[] | null, costo: any | null, historialPrecio?: any[],
 *   historialCosto?: any[], gn?: { retailer_price?: any, wholesaler_price?: any, unit_cost?: any } | null,
 *   tn?: Array<{ tienda: string, precio: any, precio_promocional: any, costo: any }>, proveedorFicha?: { id: string, nombre: string } | null,
 *   proveedorProducto?: { id: string, nombre: string, oc: { label: string|null, fecha: string } | null } | null,
 *   feria?: number | null }} x  `feria`: el precio de su campaña de Liquidación si la prenda es de feria (lo que cobra la Caja).
 */
export function armarPrecioDeProducto({ listas, vigentes, efectivos = null, costo, historialPrecio = [], historialCosto = [], gn = null, tn = [], proveedorFicha = null, proveedorProducto = null, feria = null }) {
  const orden = (id) => { const i = ORDEN_LISTAS.indexOf(id); return i < 0 ? ORDEN_LISTAS.length : i }
  const porLista = new Map(vigentes.map((v) => [v.lista, v]))
  const efectivo = new Map((efectivos || []).map((e) => [e.lista, e]))
  const filas = [...listas].sort((a, b) => orden(a.id) - orden(b.id) || a.id.localeCompare(b.id)).map((l) => {
    const e = efectivo.get(l.id)
    const de = efectivos ? (e?.de_lista ?? null) : l.id
    const v = de ? porLista.get(de) : null
    return {
      lista: l.id, nombre: l.nombre, precio: num(efectivos ? e?.precio : v?.precio), fuente: (efectivos ? e?.fuente : v?.fuente) ?? null,
      desde: v?.vigente_desde ?? null, usuario: v?.usuario ?? null, motivo: v?.motivo ?? null, deLista: de && de !== l.id ? de : null,
      sigue: l.sigue ?? null, puedeSoltar: !!l.sigue && (efectivos ? e?.fuente : v?.fuente) === 'carga',
    }
  })
  const precioTN = elQueMas(tn.map((v) => num(v.precio)))
  const promoTN = elQueMas(tn.map((v) => num(v.precio_promocional)))
  const costoTN = elQueMas(tn.map((v) => num(v.costo)))
  const tnResumen = tn.length
    ? { tienda: tn[0].tienda, variantes: tn.length, precio: precioTN.valor, promocional: promoTN.valor, cobra: ofertaVigente(precioTN.valor, promoTN.valor).aCobrar, costo: costoTN.valor, distintos: precioTN.distintos || costoTN.distintos }
    : null
  // `proveedorFicha` (sql/013): el proveedor del costo como ficha del ERP; sin ficha, el texto (el de GN o el escrito).
  const c = costo ? { costo: num(costo.costo), proveedor: proveedorFicha?.nombre ?? costo.proveedor ?? null, proveedorId: proveedorFicha?.id ?? null, fuente: costo.fuente, desde: costo.vigente_desde, usuario: costo.usuario, motivo: costo.motivo ?? null } : null

  const avisos = []
  // 🔑 La prenda de FERIA la Caja la cobra al precio de SU campaña (13-oct), ⛔ al de TN: TN tiene encima la «Feria Online»
  // (feria ÷ 0,9). Es la capa de campañas, ⛔ la lista ⇒ la pantalla lo dice aparte (`feria`); ⛔ es un aviso: ⛔ hay nada que resolver.
  const precioFeria = num(feria)
  // Darío 21-nov: la diferencia de precio con TN ya la marca la tabla en rojo; sin carteles que la repitan.
  if (distinto(c?.costo, tnResumen?.costo)) avisos.push(`Costo distinto en Tienda Nube: $ ${Number(tnResumen.costo).toLocaleString('es-AR')}.`)
  if (tnResumen?.distintos) avisos.push('Variantes con precios distintos en Tienda Nube.')

  const historial = [
    ...historialPrecio.map((h) => ({ que: 'precio', lista: h.lista, valor: num(h.precio), fuente: h.fuente, desde: h.vigente_desde, usuario: h.usuario, motivo: h.motivo ?? null })),
    ...historialCosto.map((h) => ({ que: 'costo', lista: null, valor: num(h.costo), fuente: h.fuente, desde: h.vigente_desde, usuario: h.usuario, motivo: h.motivo ?? null, proveedor: h.proveedor ?? null })),
  ].sort((a, b) => Date.parse(b.desde) - Date.parse(a.desde))

  // El proveedor DEL PRODUCTO (Bruno, 18-oct: nace en Ingresos, motor sql/021): el de su última OC, o el texto de GN si ⛔
  // entró por ninguna. Puede ser otro que el del costo (el costo de GN ⛔ sabe de la OC).
  const proveedor = proveedorProducto ? { id: proveedorProducto.id, nombre: proveedorProducto.nombre, origen: proveedorProducto.oc ? 'ingresos' : 'gn', oc: proveedorProducto.oc ?? null } : null
  return {
    listas: filas, costo: c, feria: precioFeria, proveedor,
    gn: gn ? { precio: num(gn.retailer_price), mayorista: num(gn.wholesaler_price), costo: num(gn.unit_cost) } : null,
    tn: tnResumen, avisos, historial, costos: true,
  }
}

/**
 * La ficha SIN COSTO, para quien ⛔ tiene `costos` (todos menos Admin y Administración; Bruno 30-oct: la ficha se abre a todos,
 * el costo ⛔). Saca el costo del ERP, el de GN, el de TN, sus avisos y sus renglones del historial: ⛔ viajan.
 * @param {ReturnType<typeof armarPrecioDeProducto>} a
 */
export function sinCostos(a) {
  const { costo: _c, ...gn } = a.gn ?? {}
  const { costo: _t, ...tn } = a.tn ?? {}
  return {
    ...a, costo: null, costos: false,
    gn: a.gn ? gn : null,
    tn: a.tn ? tn : null,
    avisos: a.avisos.filter((t) => !/costo/i.test(t)),
    historial: a.historial.filter((h) => h.que !== 'costo'),
  }
}

/**
 * El cuerpo de «Cargar precio» / «Cargar costo», validado: `{ que: 'precio'|'costo', producto, monto, lista?, desde?,
 * motivo?, proveedor?, proveedorId? }` (`proveedorId`: la ficha del ERP, sql/013; manda sobre el texto). El monto es en pesos, ≥ 0 (un 0 se puede cargar a propósito: el motor lo guarda). `desde`
 * vacío = ya; si viene, una fecha (AAAA-MM-DD, desde las 00:00 de Argentina).
 */
export function leerCarga(body, { hoy } = {}) {
  const que = body?.que === 'costo' ? 'costo' : body?.que === 'precio' ? 'precio' : null
  if (!que) return { error: 'Falta qué se carga.' }
  const producto = String(body?.producto ?? '')
  if (!/^\d+$/.test(producto)) return { error: 'Producto inválido' }
  // El MISMO parser de plata del monitor (`parsearMonto`): «1.500» son mil quinientos y «1500.50» ⛔ son 150.050.
  const monto = parsearMonto(body?.monto)
  if (!Number.isFinite(monto) || monto < 0) return { error: 'Monto inválido.' }
  const lista = String(body?.lista ?? '')
  if (que === 'precio' && !lista) return { error: 'Elegí la lista.' }
  const d = String(body?.desde ?? '').trim()
  if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) return { error: 'Fecha inválida.' }
  // 🔴 Hoy = AHORA: a las 00:00 perdería contra la copia de GN de esta mañana (vale la fila MÁS NUEVA). Y hacia atrás ⛔:
  // por la misma razón, quedaría tapada sin que nadie lo vea.
  if (d && hoy && d < hoy) return { error: 'La fecha tiene que ser de hoy en adelante.' }
  // Qué hacer con la oferta al cambiar el Online (`planDePrecio`): 'dejar', 'sacar' o su precio nuevo.
  const dec = body?.oferta
  const decision = dec == null || dec === '' ? null : dec === 'dejar' || dec === 'sacar' ? dec : parsearMonto(dec)
  if (typeof decision === 'number' && !(decision > 0)) return { error: 'Precio de oferta inválido.' }
  const pid = body?.proveedorId
  if (que === 'costo' && pid != null && pid !== '' && !/^\d{1,15}$/.test(String(pid))) return { error: 'Proveedor inválido' }
  const futuro = d && (!hoy || d > hoy)
  const corto = (v, n) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : null)
  return {
    que, producto, monto: Math.round(monto * 100) / 100, lista: que === 'precio' ? lista : null, decision: typeof decision === 'number' ? Math.round(decision * 100) / 100 : decision,
    desde: futuro ? `${d}T00:00:00-03:00` : null, motivo: corto(body?.motivo, 200), proveedor: que === 'costo' ? corto(body?.proveedor, 120) : null,
    proveedorId: que === 'costo' && /^\d{1,15}$/.test(String(body?.proveedorId ?? '')) ? String(body.proveedorId) : null,
  }
}

/** ¿Hay una oferta de verdad? Sólo si es MÁS BAJA que el Online (lo mismo que mira Tienda Nube y `promoDeseada` del motor). */
export const hayOferta = (online, oferta) => Number(oferta) > 0 && Number(online) > 0 && Number(oferta) < Number(online)

/**
 * Qué se carga al cambiar el precio ONLINE o la OFERTA, y a cuánto se vende después (reporte de Darío #c79b8036).
 * 🔑 Bruno, 16-dic: «si no hay promo, solo tiene que estar el de lista» y «hay que ver si cambió el promocional o el de lista».
 *
 * Una campaña que se saca deja la Oferta CARGADA = el precio de lista de ese momento (`cargaDeCampania`): ⛔ es una oferta, pero
 * subiendo sólo el Online quedaba más baja y Tienda Nube la mostraba como promo ⇒ se seguía vendiendo al precio anterior.
 *
 * ONLINE · sin oferta ⇒ el nuevo, y la Oferta cargada vieja se va con él · con oferta y el nuevo la alcanza hacia abajo ⇒ la
 * oferta termina (una promo más cara que la lista frena el envío de TODA la tienda, `frenoPrecio`) · con oferta más baja ⇒ lo
 * decide la persona (`decision`: 'dejar' | 'sacar' | el precio nuevo de la oferta); sin decidir, `falta`.
 * OFERTA · más alta que el Online ⇒ error (la tienda seguiría vendiendo al Online) · igual ⇒ la oferta termina.
 * @param {{ lista: 'online'|'oferta', online?: number|null, oferta?: number|null, fuente?: string|null, nuevo: number, decision?: 'dejar'|'sacar'|number|null }} p
 *   `online`, `oferta` y `fuente` (de la oferta) = lo vigente ANTES
 * @returns {{ error: string|null, falta: boolean, cargaOferta: number|null, vende: number|null, termina: boolean }}
 */
export function planDePrecio({ lista, online, oferta, fuente, nuevo, decision = null }) {
  const n = Number(nuevo), o = Number(oferta), l = Number(online)
  const plan = { error: null, falta: false, cargaOferta: null, vende: n > 0 ? n : null, termina: false }
  const pesos = (x) => `$ ${x.toLocaleString('es-AR')}`
  const hay = hayOferta(l, o)
  if (!(n > 0)) return plan
  if (lista === 'oferta') {
    if (l > 0 && n > l) return { ...plan, error: `La oferta no puede ser más alta que el precio Online (${pesos(l)}).` }
    return { ...plan, termina: hay && n === l }
  }
  if (!hay) return { ...plan, cargaOferta: l > 0 && o > 0 && fuente === 'carga' && o !== n ? n : null }
  if (n <= o) return { ...plan, cargaOferta: n, termina: true }
  if (decision === 'dejar') return { ...plan, vende: o }
  if (decision === 'sacar') return { ...plan, cargaOferta: n, termina: true }
  if (decision == null) return { ...plan, falta: true, vende: null }
  const d = Number(decision)
  if (!(d > 0) || d >= n) return { ...plan, vende: null, error: `La oferta tiene que ser más baja que el precio Online (${pesos(n)}).` }
  return { ...plan, cargaOferta: d, vende: d }
}

/** El cuerpo de «Volver a seguir»: `{ producto, lista, motivo? }`. */
export function leerSoltar(body) {
  const producto = String(body?.producto ?? '')
  if (!/^\d+$/.test(producto)) return { error: 'Producto inválido' }
  const lista = String(body?.lista ?? '')
  if (!/^[a-z]+$/.test(lista)) return { error: 'Elegí la lista.' }
  const motivo = typeof body?.motivo === 'string' && body.motivo.trim() ? body.motivo.trim().slice(0, 200) : null
  return { producto, lista, motivo }
}
