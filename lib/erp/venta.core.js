/**
 * Buscador y ficha de una venta propia (pestaña `erp › Ventas`), contra el contrato de la venta
 * (`~/Documents/erp-monitor/contrato-venta.md`, §2): se LEE directo de la base (`venta`, `venta_ficha`);
 * escribir es del motor (`motor/venta/`). Puro: el handler (`api/_erp.js`) lee las filas y esto las arma.
 *
 * 🔑 Una venta ⛔ se edita: anular es otra fila (`venta_anulacion`) y cambiar es otra venta de tipo
 * `cambio` atada a la original ⇒ la ficha muestra la original Y sus cambios.
 * 🔑 `prueba`: lo que entra por `erp › Caja` antes del corte de GN ⛔ movió el libro ni se facturó ⇒
 * se ve marcado, siempre.
 */

import { cobro, idsDeFeria, medioDeCuenta, montoAEsperar, renglones } from '../caja/core.core.js'
import { aplicarPromos } from '../caja/promos.core.js'

/** Lo que alcanza para que un motivo diga algo («x» ⛔). */
export const MOTIVO_MINIMO = 5

/**
 * La forma en que YA está cobrada ⛔ se ofrece (Bruno 24-dic: «si está efectivo, ¿por qué aparece la opción efectivo?»).
 * Transferencia sí: así se corrige a qué cuenta llegó o se conecta el pago (8 veces al 24-dic; de las otras, ninguna).
 * @param {string} forma @param {Array<{ medio?: string | null }>} cobros
 */
export const seOfreceLaForma = (forma, cobros) => forma === 'transferencia' || !(cobros.length === 1 && cobros[0].medio === forma)

/**
 * Las cuentas reales que se ofrecen al corregir una forma de pago. Una transferencia ⛔ termina en «Areben · Efectivo»
 * (Bruno 24-dic: «no hay ningun caso, sacala»).
 * @template {{ banco: string | null, nombre: string }} T @param {T[]} cuentas @param {string} medio @returns {T[]}
 */
export const cuentasParaElegir = (cuentas, medio) => (medio === 'transferencia' ? cuentas.filter((c) => !(c.banco === 'Areben' && c.nombre === 'Efectivo')) : cuentas)

/**
 * Cómo se lee el texto del buscador: un número de venta (`123` o `#123`; sin `#`, hasta 6 cifras), un rango de fechas
 * (`desde`/`hasta`, YYYY-MM-DD) o un cliente (nombre, DNI, mail, WhatsApp). Sin nada: las últimas.
 * @param {{ q?: any, desde?: any, hasta?: any }} x
 * @returns {{ numero: number | null, cliente: string | null, desde: string | null, hasta: string | null, error?: undefined } | { error: string }}
 */
export function leerBusqueda({ q, desde, hasta }) {
  const t = String(q ?? '').trim()
  const fecha = (s) => (s && /^\d{4}-\d{2}-\d{2}$/.test(String(s)) ? String(s) : null)
  const r = { numero: null, cb: null, cliente: null, desde: fecha(desde), hasta: fecha(hasta) }
  if ((desde && !r.desde) || (hasta && !r.hasta)) return { error: 'Fecha inválida' }
  if (r.desde && r.hasta && r.desde > r.hasta) return { error: 'La fecha «desde» es posterior a «hasta».' }
  // `#123` siempre es número; sin `#`, hasta 6 cifras es número y de 7 en adelante es un DNI o CUIT (cliente).
  const num = t.replace(/^#/, '')
  // «CB-1001»: el cambio que se retira en el local (Bruno 22-dic).
  const cb = /^cb[-\s]?(\d{1,9})$/i.exec(t)
  if (cb) r.cb = Number(cb[1])
  else if (/^\d{1,9}$/.test(num) && (t.startsWith('#') || num.length <= 6)) r.numero = Number(num)
  else if (t.length >= 3) r.cliente = t.replace(/[%_,()]/g, ' ')
  else if (t.length) return { error: 'Escribí el número de venta o al menos 3 letras del cliente.' }
  return r
}

/**
 * El día argentino (UTC−3, sin horario de verano) como rango ISO, para filtrar `ocurrida_en`.
 * `hasta` incluye el día entero.
 */
export function rangoDeDias(desde, hasta) {
  return {
    desde: desde ? `${desde}T03:00:00.000Z` : null,
    hasta: hasta ? new Date(Date.parse(`${hasta}T03:00:00.000Z`) + 86_400_000).toISOString() : null,
  }
}

const num = (x) => (x == null ? null : Number(x))

/** Una fila de `venta` para la lista del buscador. */
export function filaDeVenta(v) {
  return {
    id: v.id, numero: Number(v.numero), marca: v.marca, tipo: v.tipo, estado: v.estado, origen: v.origen,
    canal: v.canal, deposito: v.deposito, total: Number(v.total), prueba: !!v.prueba, ocurridaEn: v.ocurrida_en,
    cliente: v.cliente ? (v.cliente.nombre || v.cliente.doc || null) : null,
    // Su copia en las tablas del sistema anterior (la historia, por `gn_sale_id`: su `id_espejo` ⛔ está ahí; las nuevas, por `id_espejo`): con ella el buscador del cambio la muestra UNA vez (Bruno 24-dic).
    ...(v.gn_sale_id ?? v.id_espejo ? { copia: String(v.gn_sale_id ?? v.id_espejo) } : {}),
  }
}

/**
 * Los renglones de una VENTA como quedaron después de corregir sus productos (motor sql/088): la corrección ⛔ edita, AGREGA
 * líneas — la negativa (`correccion_id` + `linea_origen_id`) es lo que se sacó de la original, la positiva es lo que se agregó.
 * Acá la negativa se descuenta de su original (cantidad e importe; la que queda en 0 sale) y la agregada queda como un renglón
 * más, marcado. Un CAMBIO ⛔ se netea: sus negativas son lo devuelto. Puro; recibe y devuelve las filas de `venta_ficha.lineas`.
 * @param {Array<any>} lineas @param {string} [tipo] el de la venta
 */
export function netearLineas(lineas, tipo = 'venta') {
  const todas = Array.isArray(lineas) ? lineas : []
  if (tipo !== 'venta') return todas
  const sacado = new Map()
  for (const l of todas) {
    if (!l || !l.correccion_id || !(Number(l.cantidad) < 0) || !l.linea_origen_id) continue
    const a = sacado.get(l.linea_origen_id) || { cantidad: 0, importe: 0 }
    sacado.set(l.linea_origen_id, { cantidad: a.cantidad + Number(l.cantidad), importe: a.importe + Number(l.importe) })
  }
  const out = []
  for (const l of todas) {
    if (l && l.correccion_id && Number(l.cantidad) < 0) continue
    const s = sacado.get(l.id)
    if (!s) { out.push(l); continue }
    const cantidad = Number(l.cantidad) + s.cantidad
    if (cantidad <= 0) continue
    out.push({ ...l, cantidad, importe: Math.round((Number(l.importe) + s.importe) * 100) / 100, cantidad_original: Number(l.cantidad) })
  }
  return out
}

/**
 * La ficha a partir de la fila de `venta_ficha` (líneas y pagos como jsonb), con el nombre de cada
 * prenda (del espejo de GN, `inventario`: `nombres` = Map `product_id/size_id` → { nombre, talle }),
 * los cambios que salieron de ella y, si es un cambio, la original.
 */
export function armarFicha(f, { nombres = new Map(), cambios = [], original = null, cambiadas = new Map(), montos = new Map(), devolucion = null } = {}) {
  const lineas = netearLineas(f.lineas, f.tipo).map((l) => {
    const n = nombres.get(`${l.product_id}/${l.size_id}`) || {}
    return {
      id: l.id, n: l.n, producto: String(l.product_id), talle: String(l.size_id), nombre: n.nombre ?? null, talleNombre: n.talle ?? null,
      sku: l.sku ?? null, cantidad: Number(l.cantidad), precio: Number(l.precio), descuento: Number(l.descuento || 0),
      rebaja: Number(l.rebaja || 0), importe: Number(l.importe), devuelta: Number(l.cantidad) < 0, lineaOrigenId: l.linea_origen_id ?? null,
      cambiado: Number(cambiadas.get(l.id) || 0), codigo: n.codigo ?? null,
      // Corregida (sql/088): `agregada` = nació de una corrección; `cantidadOriginal` = la vendida, si se sacó algo.
      agregada: !!l.correccion_id, cantidadOriginal: l.cantidad_original ?? null,
    }
  })
  const pagos = (f.pagos || []).map((p) => ({ ...(p.id ? { id: p.id } : {}), cuenta: p.cuenta ?? null, medio: p.medio ?? null, monto: Number(p.monto), base: num(p.base), porcentaje: num(p.porcentaje) }))
  const anulacion = f.anulacion ? { motivo: f.anulacion.motivo, usuario: f.anulacion.usuario, anuladaEn: f.anulacion.anulada_en, devolucion: f.anulacion.devolucion ?? null, vuelta: f.anulacion.vuelta ?? 'ya' } : null
  const facturas = (f.facturas || []).map((x) => ({ facturaId: x.factura_id, tipo: x.tipo }))
  const facturada = facturas.some((x) => x.tipo === 'factura')
  const conNotaDeCredito = facturas.some((x) => x.tipo === 'nc')
  const acreditadaEntera = estaAcreditadaEntera(facturas, montos)
  return {
    venta: { ...filaDeVenta(f), totalOriginal: f.total_original == null ? null : Number(f.total_original), subtotal: Number(f.subtotal), usuario: f.usuario, registradaEn: f.registrada_en, origenRef: f.origen_ref, gnSaleId: f.gn_sale_id ?? null, ventaOriginalId: f.venta_original_id ?? null },
    cliente: f.cliente ? { nombre: f.cliente.nombre ?? null, doc: f.cliente.doc ?? null, email: f.cliente.email ?? null, whatsapp: f.cliente.whatsapp ?? null } : null,
    lineas, pagos, anulacion, facturas, facturada, conNotaDeCredito, acreditadaEntera, devolucion,
    cambios: cambios.map(filaDeVenta),
    original: original ? filaDeVenta(original) : null,
    puedeAnular: puedeAnular(f),
  }
}

/**
 * ¿Las NC atadas ya acreditan la factura ENTERA? Con montos (`montos` = Map facturaId → total, de `facturas`), ⛔ con
 * «hay alguna NC»: la PARCIAL de un cambio también se ata a la original y deja saldo por acreditar al anular.
 * Sin montos ⇒ false (la ficha ofrece la NC y el servidor, que sabe los montos, frena). Caminado 16-oct, #235: con la NC
 * de la anulación hecha la ficha seguía ofreciendo «Hacer nota de crédito».
 */
export function estaAcreditadaEntera(facturas, montos) {
  const c = (x) => Math.round(Number(montos.get(x.facturaId)) * 100)
  // Con «Facturar a otra empresa» (21-dic) hay DOS facturas: la vieja con su NC y la nueva ⇒ se suman todas contra todas las NC.
  const fs = facturas.filter((x) => x.tipo === 'factura')
  if (!fs.length || fs.some((x) => !montos.has(x.facturaId))) return false
  const ncs = facturas.filter((x) => x.tipo === 'nc' && montos.has(x.facturaId))
  return ncs.length > 0 && ncs.reduce((a, x) => a + c(x), 0) >= fs.reduce((a, x) => a + c(x), 0)
}

/**
 * §17 Lo que la ficha necesita para anular y desarmar, armado de lo leído: lo pagado en PLATA (lo que vuelve con «la
 * plata») y su valor a precio de LISTA (lo que queda con «saldo a favor»), adónde iría la prenda si se anula hoy
 * (`vueltaSiAnula`, del `vueltaDe` del motor), lo ya devuelto y si la prenda ya volvió.
 * @param {{ plata: number, subtotal: number, total: number, vueltaSiAnula: string, pin: boolean,
 *   devoluciones?: any[], volvio?: { usuario: string, vuelta_en: string } | null, conDevolucion: boolean, pendiente?: any }} x
 */
export function devolucionDeFicha({ plata, subtotal, total, vueltaSiAnula, pin, devoluciones = [], volvio = null, conDevolucion, pendiente = null }) {
  const p = Math.round(plata * 100) / 100
  return {
    conDevolucion, pin, vueltaSiAnula,
    pagadoEnPlata: p, aLista: Number(total) > 0 ? Math.round((p * Number(subtotal)) / Number(total) * 100) / 100 : 0,
    devoluciones: devoluciones.map((d) => ({ forma: d.forma, cuenta: d.cuenta?.nombre ?? null, medio: d.medio ?? null, monto: Number(d.monto), usuario: d.usuario, en: d.ocurrida_en })),
    volvio: volvio ? { usuario: volvio.usuario, en: volvio.vuelta_en } : null,
    // «Pendiente de devolución» (motor sql/104): la plata de TN que devuelve Administración; `registradaEn` = ya la devolvió.
    pendiente: pendiente ? { monto: Number(pendiente.monto), medio: pendiente.medio ?? null, usuario: pendiente.usuario, en: pendiente.creada_en,
      registradaPor: pendiente.registrada_por ?? null, registradaEn: pendiente.registrada_en ?? null } : null,
  }
}

/** Lo que frena el anular ANTES de mandarlo (el motor vuelve a chequear todo). null = se puede. */
export function puedeAnular(f) {
  if (f.estado === 'anulada') return 'Ya está anulada.'
  if (f.tiene_cambio) return 'Tiene un cambio: primero se anula el cambio.'
  return null
}

/** El cuerpo del POST de anular, validado. */
export function leerAnular(body) {
  const ventaId = String(body?.ventaId ?? '')
  const motivo = String(body?.motivo ?? '').trim()
  if (!/^[0-9a-f-]{36}$/i.test(ventaId)) return { error: 'Venta inválida' }
  if (motivo.length < MOTIVO_MINIMO) return { error: `Escribí el motivo (al menos ${MOTIVO_MINIMO} letras).` }
  // §17: la pantalla SIEMPRE dice cómo vuelve lo pagado (plata por el mismo medio, o saldo a favor a precio de lista).
  const forma = body?.devolucion?.forma
  if (forma !== 'plata' && forma !== 'saldo') return { error: 'Elegí cómo se devuelve lo pagado: la plata o saldo a favor.' }
  const c = body?.cliente
  const cliente = c && (String(c.doc ?? '').trim() || String(c.nombre ?? '').trim()) ? { doc: String(c.doc ?? '').trim() || null, nombre: String(c.nombre ?? '').trim() || null } : null
  return { ventaId, motivo, devolucion: { forma }, cliente }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Cuánto de cada línea ya volvió en cambios CONFIRMADOS: `filas` = las `venta_linea` de los cambios
 * (`linea_origen_id`, `cantidad` negativa). Map línea original → unidades.
 */
export function cambiadasDe(filas) {
  const m = new Map()
  for (const f of filas || []) if (f.linea_origen_id && Number(f.cantidad) < 0) m.set(f.linea_origen_id, (m.get(f.linea_origen_id) || 0) - Number(f.cantidad))
  return m
}

/**
 * 🔑 Lo que ya volvió en cambios hechos desde la COPIA del sistema anterior (`yaCambiadoDeGN`, `producto:talle ⇒ unidades`) repartido entre
 * las líneas de la venta: esos cambios ⛔ apuntan a la línea, y sin esto el mismo producto se podía cambiar dos veces (24-dic).
 * @param {Array<{ id: string, product_id: any, size_id: any, cantidad: number, cambiado?: number }>} lineas @param {Map<string, number>} copia
 * @returns {Map<string, number>} línea ⇒ unidades
 */
export function repartirCopia(lineas, copia) {
  const queda = new Map(copia)
  const m = new Map()
  for (const l of lineas) {
    const k = `${Number(l.product_id)}:${Number(l.size_id)}`
    const n = Math.min(queda.get(k) || 0, Math.max(0, Number(l.cantidad) - Number(l.cambiado || 0)))
    if (n > 0) { m.set(l.id, n); queda.set(k, queda.get(k) - n) }
  }
  return m
}

const pesos = (x) => Math.round(Number(x) * 100) / 100

/**
 * La diferencia del cambio, con la MISMA cuenta que el motor (`armarCambio`): lo devuelto al precio que se
 * PAGÓ (el importe de la línea por unidad, ⛔ el de hoy) en negativo, lo nuevo en positivo.
 * > 0: paga la clienta · < 0: queda a favor · 0: sin diferencia.
 * @param {{ lineas: Array<{ id: string, cantidad: number, importe: number }>, devueltas: Array<{ lineaId: string, cantidad: number }>, nuevas: Array<{ importe: number }> }} x
 */
/**
 * La diferencia del cambio SUELTO: lo nuevo menos lo devuelto al precio pagado (`precio` por unidad, del espejo de GN o
 * el que puso la cajera sin ticket). Misma cuenta que `armarCambioSuelto` del motor.
 * @param {{ devueltas: Array<{ precio: number, cantidad: number }>, nuevas: Array<{ importe: number }> }} c
 */
/**
 * 🔑 LO QUE SE LLEVA en un cambio, VENDIDO como una venta normal (Bruno 7-dic: «una cosa es vender, y otra cosa es cobrar, el cambio va
 * por el lado de cobro»): la lista con las promos del día —por cantidad (`aplicarPromos`, la MISMA de la venta) y la de compra
 * (monto mínimo), repartida entre lo que ⛔ es oferta, como `descuentoVenta` con `sinFeria`—. Lo devuelto es una FORMA DE COBRO a
 * su lista: lo resta `diferenciaDeCambio`. La pantalla y el servidor, igual.
 * @param {{ items: any[], reglas: any, hoy: string }} x  `items` como los de la venta (`product_id`, `size_id`, `cantidad`, `precio`, `categorias`…)
 * @returns {{ nuevas: any[], venta: { nombre: string, pesos: number } | null }} `nuevas` = `renglones()` con la rebaja de las promos
 */
export function nuevasDelCambio({ items, reglas, hoy }) {
  if (!Array.isArray(items) || !items.length) return { nuevas: [], venta: null }
  const feria = idsDeFeria(reglas)
  const conPromo = aplicarPromos({ items, promos: reglas?.promos, feriaIds: feria, hoy })
  const filas = renglones(conPromo.items).map((f, i) => ({ ...f, ...(conPromo.items[i]?.promos?.length ? { promos: conPromo.items[i].promos } : {}) }))
  const deCompra = conPromo.venta ? pesos(conPromo.venta.pesos) : 0
  const base = filas.filter((f) => !feria.has(Number(f.product_id)) && f.importe > 0)
  const suma = base.reduce((s, f) => s + f.importe, 0)
  if (!(deCompra > 0) || !(suma > 0)) return { nuevas: filas, venta: null }
  const total = Math.min(deCompra, pesos(suma))
  let resto = total
  const ultima = base[base.length - 1]
  const nuevas = filas.map((f) => {
    if (!base.includes(f)) return f
    const parte = f === ultima ? pesos(resto) : pesos(total * f.importe / suma)
    resto = pesos(resto - parte)
    return { ...f, rebaja: pesos((Number(f.rebaja) || 0) + parte), importe: pesos(f.importe - parte), promos: [...(f.promos || []), conPromo.venta.nombre] }
  })
  return { nuevas, venta: { nombre: conPromo.venta.nombre, pesos: total } }
}

export function diferenciaDeCambioSuelto({ devueltas, nuevas }) {
  const vuelve = devueltas.reduce((s, d) => s + pesos(Number(d.precio) * Number(d.cantidad)), 0)
  return pesos(nuevas.reduce((s, n) => s + Number(n.importe), 0) - vuelve)
}

/**
 * El precio de LISTA por unidad de cada renglón de una venta de GN (espejo `venta_detalles`), para el cambio.
 * 🔑 **El cambio es SIEMPRE a precio de lista, a los dos lados** (Bruno, 28-oct): ⛔ «lo que pagó» con el descuento de la
 * forma de pago (la REMERA VINTAGE L de la #30970, lista $12.990 en efectivo, volvía a $11.700). Lista = `unit_price`;
 * sin él, el total del renglón por unidad. Sólo renglones con cantidad positiva (las devueltas de GN ⛔ cuentan).
 * @param {Array<{ product_id: number, size_id: number, quantity: number, unit_price: number | null, total: number | null }>} detalles
 */
export function listaEnGN(detalles) {
  return detalles.filter((d) => Number(d.quantity) > 0).map((d) => {
    const lista = Number(d.unit_price) > 0 ? Number(d.unit_price) : (d.total != null ? Number(d.total) : 0) / Number(d.quantity)
    return { product_id: Number(d.product_id), size_id: Number(d.size_id), cantidad: Number(d.quantity), precio: pesos(lista) }
  })
}

export function diferenciaDeCambio({ lineas, devueltas, nuevas }) {
  const porId = new Map(lineas.map((l) => [l.id, l]))
  const vuelve = devueltas.reduce((s, d) => {
    const l = porId.get(d.lineaId)
    return l && l.cantidad > 0 ? s + pesos(l.importe / l.cantidad) * d.cantidad : s
  }, 0)
  return pesos(nuevas.reduce((s, n) => s + Number(n.importe), 0) - vuelve)
}

/**
 * 🎁 «Bonificar la diferencia» del cambio en la Caja (Bruno 21-dic: «hacer 100% de descuento en la diferencia», con el PIN de la
 * encargada y motivo obligatorio). La diferencia ENTERA se baja de lo que se lleva, repartida por su importe (el último renglón con
 * importe se lleva el resto, a centavos): así el motor ve un cambio SIN diferencia y sin pagos, ⛔ hace falta tocarlo. Cada renglón
 * suma la bonificación a su `rebaja` (`importe = bruto − rebaja`, la cuenta de `renglones`). ⛔ Más que lo que se lleva.
 * @template {{ importe: number, rebaja?: number }} T
 * @param {T[]} nuevas @param {number} monto @returns {T[]}
 */
export function bonificarNuevas(nuevas, monto) {
  const total = pesos((nuevas || []).reduce((s, n) => s + Number(n.importe || 0), 0))
  const m = pesos(monto)
  if (!(m > 0)) throw new Error('No hay diferencia para bonificar.')
  if (m > total + 0.004) throw new Error('La bonificación pasa lo que se lleva.')
  const ultimo = nuevas.map((n, i) => (Number(n.importe) > 0 ? i : -1)).reduce((a, b) => Math.max(a, b), -1)
  let resto = m
  return nuevas.map((n, i) => {
    const imp = Number(n.importe || 0)
    if (!(imp > 0)) return n
    const parte = i === ultimo ? resto : Math.min(imp, pesos((m * imp) / total))
    resto = pesos(resto - parte)
    return { ...n, importe: pesos(imp - parte), rebaja: pesos(Number(n.rebaja || 0) + parte) }
  })
}

/** El motivo de una bonificación o de una venta en $0: lo escribe la cajera (obligatorio, Bruno 21-dic). */
export const MOTIVO_MIN = 3
export const MOTIVO_MAX = 200

/**
 * El cuerpo del POST de cambiar, validado. `id` lo genera la pantalla (uuid): es la clave que evita
 * duplicar el cambio si se aprieta dos veces. Lo nuevo se arma con `renglones` de la Caja (el MISMO
 * código: el importe de cada prenda), ⛔ una copia.
 */
export function leerCambiar(body) {
  const id = String(body?.id ?? '')
  const ventaId = String(body?.ventaId ?? '')
  // 🔑 Cambio SUELTO (Bruno, 27-oct): la venta es de GN (`gnVentaId`) o ⛔ hay ticket (`sinTicket`). La prenda viaja con
  // su producto y talle; el precio pagado lo pone el SERVIDOR leyendo el espejo de GN, salvo sin ticket (lo pone la cajera, con PIN).
  const gnVentaId = body?.gnVentaId == null || body.gnVentaId === '' ? null : String(body.gnVentaId).trim()
  const sinTicket = body?.sinTicket === true
  // 🔑 VARIAS ventas del ERP en un cambio (Bruno 7-dic): cada producto devuelto viaja con la línea de SU venta y el cambio ⛔ se
  // cuelga de ninguna. El precio lo pone el motor con la línea (lo que se pagó), ⛔ la pantalla.
  const varias = body?.varias === true
  const modo = gnVentaId ? 'gn' : sinTicket ? 'sin_ticket' : varias ? 'varias' : 'erp'
  const porLinea = modo === 'erp' || modo === 'varias'
  if (!UUID.test(id)) return { error: 'Volvé a empezar el cambio.' }
  if (modo === 'erp' && !UUID.test(ventaId)) return { error: 'Venta inválida' }
  if (modo === 'gn' && !/^\d{1,12}$/.test(gnVentaId)) return { error: 'Venta del sistema anterior: el número no sirve' }
  const devueltas = Array.isArray(body?.devueltas) ? body.devueltas : []
  if (!devueltas.length) return { error: 'Marcá qué producto devuelve.' }
  for (const d of devueltas) {
    if (!(Number.isInteger(Number(d?.cantidad)) && Number(d.cantidad) > 0)) return { error: 'Producto devuelto inválido' }
    if (porLinea && !UUID.test(String(d?.lineaId ?? ''))) return { error: 'Producto devuelto inválido' }
    if (!porLinea && !(Number.isInteger(Number(d?.productId)) && Number(d.productId) > 0 && Number.isInteger(Number(d?.sizeId)) && Number(d.sizeId) > 0)) return { error: 'Producto devuelto inválido' }
    if (d?.volvio != null && !(Number.isInteger(Number(d.volvio)) && Number(d.volvio) > 0)) return { error: 'Producto devuelto inválido' }
    if (modo === 'sin_ticket' && !(Number(d?.precio) > 0)) return { error: 'Falta el precio del producto que devuelve.' }
  }
  // 🔑 Bruno (14-nov): lo que queda a favor se puede DESESTIMAR (la clienta lo deja), SIEMPRE con el PIN de la encargada.
  const desestimar = body?.desestimar === true
  // 🎁 Bonificar la diferencia (Bruno 21-dic): PIN de la encargada y motivo, siempre.
  let bonificar = null
  if (body?.bonificar != null) {
    const motivo = String(body.bonificar?.motivo ?? '').trim()
    if (motivo.length < MOTIVO_MIN || motivo.length > MOTIVO_MAX) return { error: 'Escribí el motivo.' }
    if (desestimar) return { error: 'Con la diferencia bonificada no queda saldo para desestimar.' }
    bonificar = { motivo }
  }
  // La venta que pasó los 30 días se cambia con el PIN de la encargada (Bruno 24-dic). Si pasó o no, lo mira el servidor.
  const fueraDePlazo = body?.fueraDePlazo === true && modo !== 'sin_ticket'
  const pin = modo === 'sin_ticket' || desestimar || bonificar || fueraDePlazo ? { persona: String(body?.pinPersona ?? '').trim(), pin: String(body?.pin ?? '').trim() } : null
  if (pin && !(pin.persona && pin.pin)) return { error: bonificar ? 'Bonificar la diferencia necesita el PIN de la encargada.' : desestimar && modo !== 'sin_ticket' ? 'Desestimar el saldo necesita el PIN de la encargada.' : fueraDePlazo ? 'Pasaron más de 30 días: necesita el PIN de la encargada.' : 'Un cambio sin ticket necesita el PIN de la encargada.' }
  const items = Array.isArray(body?.items) ? body.items : []
  let nuevas = []
  try {
    nuevas = items.length ? renglones(items).map((f, i) => ({ ...f, ...(items[i]?.sku ? { sku: String(items[i].sku).slice(0, 80) } : {}) })) : []
  } catch (e) {
    return { error: e.message }
  }
  // Los pagos como los pide la Caja (`PagoPedido`: cuenta y, salvo el último, la base): el SERVIDOR les
  // pone el descuento y el redondeo con `cobroDelCambio`, ⛔ los trae la pantalla.
  const crudos = Array.isArray(body?.pagos) ? body.pagos : []
  const pagos = crudos.map((p, i) => (i === crudos.length - 1 ? { cuenta: Number(p?.cuenta) } : { cuenta: Number(p?.cuenta), base: Number(p?.base) }))
  if (pagos.some((p) => !(Number.isInteger(p.cuenta) && p.cuenta > 0))) return { error: 'Pago inválido' }
  const total = body?.total == null ? null : Number(body.total)
  if (total != null && !(Number.isFinite(total) && total >= 0)) return { error: 'Total inválido' }
  const desde = Date.parse(String(body?.desde ?? ''))
  const pago = body?.pago == null || body.pago === '' ? null : String(body.pago).slice(0, 60)
  const comprobante = String(body?.comprobante ?? '').trim().slice(0, 200) || null
  const salida = leerSalidaCambio(body?.salida)
  // «Cambiar en el local» de una FALLA (parte 6c, Bruno 21-dic): el cambio de su venta; lo que vuelve va a «Fallado» (lo hace el motor).
  const fallaId = body?.fallaId == null || body.fallaId === '' ? null : String(body.fallaId)
  if (fallaId && (modo !== 'erp' || !UUID.test(fallaId))) return { error: 'La falla se cambia con su venta.' }
  // El CB que se retira en el local (Bruno 22-dic): este cambio lo cierra. Siempre con su venta.
  const cambioId = body?.cambioId == null || body.cambioId === '' ? null : String(body.cambioId)
  if (cambioId && (modo !== 'erp' || fallaId || !UUID.test(cambioId))) return { error: 'El cambio que se retira va con su venta.' }
  // Trajo otra cosa que la del CB (Bruno 24-dic): este cambio común lo cancela, en la misma transacción.
  const cancelaCambioId = body?.cancelaCambioId == null || body.cancelaCambioId === '' ? null : String(body.cancelaCambioId)
  if (cancelaCambioId && (modo !== 'erp' || cambioId || fallaId || !UUID.test(cancelaCambioId))) return { error: 'El cambio que se cancela va con su venta.' }
  if (salida && salida.error) return { error: salida.error }
  const cliente = leerClienteCambio(body?.cliente)
  if (cliente && cliente.error) return { error: cliente.error }
  const saldo = body?.saldo == null || body.saldo === '' ? 0 : Number(body.saldo)
  if (!(Number.isFinite(saldo) && saldo >= 0)) return { error: 'El saldo a usar no es válido.' }
  if (saldo > 0 && !cliente) return { error: 'Para usar el saldo a favor, cargá el DNI y el nombre de la clienta.' }
  if (bonificar && (pagos.length || saldo > 0)) return { error: 'Con la diferencia bonificada no hay forma de pago.' }
  return {
    id, modo, ventaId: modo === 'erp' ? ventaId : null, gnVentaId, pin, desestimar, bonificar, fueraDePlazo, fallaId, cambioId, cancelaCambioId,
    // Lo que se lleva TAL COMO LLEGÓ: el servidor le pone las promos del día con sus reglas (`nuevasDelCambio`, Bruno 7-dic).
    items,
    // `volvio`: el talle que volvió de verdad, cuando ⛔ es el del ticket (las bikinis, Bruno 19-dic). Sin ticket ya viaja el que vuelve.
    devueltas: porLinea
      ? devueltas.map((d) => ({ linea_id: String(d.lineaId), cantidad: Number(d.cantidad), ...(d.volvio != null ? { volvio: Number(d.volvio) } : {}) }))
      : devueltas.map((d) => ({ product_id: Number(d.productId), size_id: Number(d.sizeId), cantidad: Number(d.cantidad), sku: d?.sku ? String(d.sku).slice(0, 80) : null, ...(modo === 'sin_ticket' ? { precio: Math.round(Number(d.precio) * 100) / 100 } : d.volvio != null ? { volvio: Number(d.volvio) } : {}) })),
    nuevas, pagos, total,
    desde: Number.isFinite(desde) ? desde : null, pago, comprobante, cliente: cliente || null, saldo: Math.round(saldo * 100) / 100,
    salida: salida || null, todos: body?.todos === true,
  }
}

/**
 * Las salidas de «Validar transferencia» en el CAMBIO (ventana nueva, Bruno 10/13-dic, Tablero 2529: «El cambio, igual que la
 * venta»). El cambio ⛔ se guarda esperando: cada salida viaja en el pedido del cambio y el servidor la valida y registra igual
 * que la venta (`confirmar-comprobante`, `confirmar-otra-cuenta`, `confirmar-varios` de la Caja).
 *   - `comprobante`: encargada + PIN, nota y N° de operación opcionales, y el pago que eligió (puede ⛔ ser del monto).
 *   - `cuenta`: «Cambiar cuenta»: el titular (areben, dario, terceros), encargada + PIN, banco y nota opcionales.
 *   - `varios`: los pagos de Mercado Pago que juntos completan el cobro.
 *   - `sin_cuenta`: la tienda sin Mercado Pago conectado; N° de operación opcional.
 * Sin nada ⇒ null.
 */
export function leerSalidaCambio(x) {
  if (x == null) return null
  if (typeof x !== 'object') return { error: 'Salida inválida' }
  const tipo = String(x.tipo ?? '')
  const corto = (v, n) => String(v ?? '').trim().slice(0, n) || null
  if (tipo === 'varios') {
    const pagos = Array.isArray(x.pagos) ? [...new Set(x.pagos.map((p) => String(p ?? '').slice(0, 60)).filter(Boolean))] : []
    if (!pagos.length || pagos.length > 10) return { error: 'Elegí los pagos que completan el cobro.' }
    return { tipo, pagos }
  }
  // La tienda SIN Mercado Pago conectado: «Comprobante verificado» con el N° de operación opcional (como la venta, V4 12-oct).
  if (tipo === 'sin_cuenta') return { tipo, operacion: corto(x.operacion, 60) }
  if (tipo !== 'comprobante' && tipo !== 'cuenta') return { error: 'Salida inválida' }
  const persona = String(x.encargada?.persona ?? '').trim()
  const pin = String(x.encargada?.pin ?? '')
  if (!persona || !pin) return { error: 'Tocá la inicial de la encargada y escribí su PIN.' }
  const comun = { tipo, encargada: { persona, pin }, nota: corto(x.nota, 300) }
  if (tipo === 'comprobante') return { ...comun, operacion: corto(x.operacion, 60), pago: x.pago == null || x.pago === '' ? null : String(x.pago).slice(0, 60) }
  const titular = String(x.titular ?? '')
  if (!titular) return { error: 'Falta la cuenta.' }
  return { ...comun, titular, banco: corto(x.banco, 80) }
}

/**
 * La clienta del cambio (para guardarle el SALDO A FAVOR: Bruno, 14-oct). Sin nada ⇒ null; con algo, el
 * documento y el nombre son obligatorios (el motor la busca por documento).
 */
export function leerClienteCambio(x) {
  if (!x || typeof x !== 'object') return null
  const doc = String(x.doc ?? '').replace(/\D/g, '')
  const nombre = String(x.nombre ?? '').trim().slice(0, 120)
  const whatsapp = String(x.whatsapp ?? '').replace(/[^\d+]/g, '').slice(0, 20) || null
  const email = String(x.email ?? '').trim().slice(0, 120) || null
  if (!doc && !nombre && !whatsapp && !email) return null
  if (!/^\d{7,11}$/.test(doc)) return { error: 'El DNI o CUIT de la clienta: 7 a 11 números.' }
  if (nombre.length < 3) return { error: 'Falta el nombre de la clienta.' }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: 'El mail de la clienta no es válido.' }
  return { doc, nombre, whatsapp, email }
}

/**
 * La diferencia del cambio repartida entre lo que se lleva, por importe (Σ exacta), para que `cobro()` le ponga a cada parte el %
 * de SU prenda. Sin importes, UN renglón sin producto: paga el % de la cuenta.
 * @param {number} diferencia @param {Array<{ product_id: number, importe?: number }> | null | undefined} nuevas
 */
export function filasDeLaDiferencia(diferencia, nuevas) {
  const conImporte = (nuevas || []).filter((n) => Number(n.importe) > 0)
  const suma = conImporte.reduce((s, n) => s + Number(n.importe), 0)
  if (!(suma > 0)) return [{ product_id: 0, size_id: 0, cantidad: 1, precio: diferencia, descuento: 0, rebaja: 0, importe: diferencia }]
  let resto = diferencia
  return conImporte.map((n, i) => {
    const parte = i === conImporte.length - 1 ? pesos(resto) : pesos(diferencia * Number(n.importe) / suma)
    resto = pesos(resto - parte)
    return { ...n, cantidad: 1, precio: parte, descuento: 0, rebaja: 0, importe: parte }
  }).filter((f) => f.importe > 0)
}

/**
 * 🔑 El cobro de la diferencia del cambio, con el DESCUENTO de la forma de pago (Bruno, 14-oct: «como la
 * Caja»): es `cobro()` de la Caja sobre UN renglón por la diferencia, sin rebaja a la venta. La pantalla y
 * el servidor, igual. Devuelve también lo que hay que ESPERAR por transferencia (`montoAEsperar`).
 * 🔑 El descuento depende de la prenda que se lleva (Bruno, 3-nov): una de % de campaña paga el suyo; con varias, el % PESADO
 * por importe, como en la venta (`pctDeCuenta`).
 * 🔴 Con una prenda de FERIA entre lo nuevo ⛔ se cobra acá: la feria tiene precio final y cuenta propia
 * (`exigirFeria`), y repartir una diferencia entre feria y normal ⛔ está decidido (pregunta para Bruno).
 * 🔑 SALDO A FAVOR (Bruno, 14-oct): `saldo` = cuánto del saldo de la clienta paga la diferencia. Va PRIMERO,
 * sin descuento (es plata que ya pagó) y con la cuenta `'saldo'` (el servidor la cambia por la del motor); el
 * resto, con la forma de pago y su descuento. Si el saldo alcanza, ⛔ hace falta otra forma de pago.
 * @param {{ diferencia: number, pagos: Array<{ cuenta: number, base?: number }>, reglas: any, nuevas: Array<{ product_id: number }>, saldo?: number }} x
 */
export function cobroDelCambio({ diferencia, pagos, reglas, nuevas, saldo = 0 }) {
  if (!(diferencia > 0)) return { pagos: [], total: 0, espera: 0 }
  const usado = pesos(Math.min(Math.max(Number(saldo) || 0, 0), diferencia))
  const deSaldo = usado > 0 ? [{ cuenta: 'saldo', base: usado, porcentaje: 0, descuento: 0, redondeo: 0, monto: usado }] : []
  if (usado > 0) {
    const resto = pesos(diferencia - usado)
    if (!(resto > 0)) return { pagos: deSaldo, total: usado, espera: 0 }
    const r = cobroDelCambio({ diferencia: resto, pagos, reglas, nuevas })
    return { pagos: [...deSaldo, ...r.pagos], total: pesos(usado + r.total), espera: r.espera }
  }
  if (!Array.isArray(pagos) || !pagos.length) throw new Error('Falta la forma de pago de la diferencia.')
  for (const p of pagos) if (!medioDeCuenta(p.cuenta, reglas)) throw new Error('Esa forma de pago no está en la Caja.')
  const feria = idsDeFeria(reglas)
  if ((nuevas || []).some((n) => feria.has(Number(n.product_id)))) throw new Error('Con un producto en oferta de precio final entre lo que se lleva, este cambio todavía no se puede cobrar.')
  const filas = filasDeLaDiferencia(diferencia, nuevas)
  const c = cobro({ filas, pagos, reglas, descuentoVenta: null })
  const conDescuento = c.pagos.map(({ rebaja: _r, ...p }) => p)
  return { pagos: conDescuento, total: c.total, espera: montoAEsperar(c.pagos, reglas) }
}

/** Qué dice cada error del motor, en palabras del equipo. */
export const MENSAJE_ERROR_MOTOR = {
  NO_ENCONTRADA: 'La venta no existe.',
  YA_ANULADA: 'La venta ya estaba anulada.',
  TIENE_CAMBIO: 'La venta tiene un cambio: primero se anula el cambio.',
  FALTA_MOTIVO: 'Falta el motivo.',
  ANULADA: 'La venta está anulada: no se puede cambiar.',
  CAMBIO_EN_CURSO: 'Ese producto tiene un cambio con envío en curso.',
  DEVUELVE_DE_MAS: 'Se devuelve más de lo vendido. ¿Se escaneó dos veces?',
  PAGOS_NO_CIERRAN: 'La diferencia cambió: recargá la venta y volvé a cobrar.',
  CUENTA_DESCONOCIDA: 'Esa forma de pago no está cargada en Areben Gestión.',
  CONFLICTO_IDEMPOTENCIA: 'Con este número ya se registró otro cambio: empezá uno nuevo.',
  OTRA_MARCA: 'Un cambio entre marcas todavía no se puede.',
  FALTA_CLIENTE: 'Para dejarle saldo a favor, cargá el DNI y el nombre de la clienta.',
  SALDO_INSUFICIENTE: 'La clienta no tiene saldo a favor suficiente.',
  SALDO_USADO: 'El saldo a favor de este cambio ya se usó: primero se anula la venta que lo usó.',
  SIN_FACTURA: 'La venta no tiene factura: la nota de crédito va contra una factura.',
}

/**
 * El texto de un error del motor para la pantalla. Un código sin traducción cae al `mensaje` del motor, que está escrito
 * como nota (con «⛔» por «no»): en pantalla el ⛔ se lee como emoji y la frase dice lo contrario.
 * @param {{ codigo: string, mensaje: string }} error
 */
export function textoDelMotor(error) {
  return MENSAJE_ERROR_MOTOR[error.codigo] || String(error.mensaje || '').replace(/\u26D4\s*/g, 'no ')
}

/** Cómo se lee cada valor en pantalla. */
export const NOMBRE_ORIGEN_VENTA = { caja: 'Caja', tn: 'Tienda Nube', mayorista: 'Mayorista', postventa: 'Postventa', ml: 'Mercado Libre', manual: 'Manual' }
export const NOMBRE_CANAL = { local: 'Local', online: 'Online', mayorista: 'Mayorista', ml: 'Mercado Libre' }
export const NOMBRE_MARCA = { bdi: 'BDI', zattia: 'Zattia', stunned: 'Stunned' }
