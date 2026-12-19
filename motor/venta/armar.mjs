/**
 * La venta propia, sin red ni base: valida lo que entra y arma las filas que `registrar.mjs` escribe en
 * UNA transacción. El contrato (lo que recibe y devuelve, y por qué) es
 * `~/Documents/erp-monitor/contrato-venta.md` ⇒ un cambio acá es un cambio allá primero.
 *
 * 🔑 Las líneas y los pagos tienen la forma de `Fila` y `Pago` de `lib/caja/core.core.js` del monitor:
 * la Caja le pasa al motor lo mismo que hoy arma para GN, ⛔ lo rearma.
 *
 * Devuelve `{ ok: true, … }` o `{ ok: false, error: { codigo, mensaje, campo? } }`: ⛔ lanza por un error
 * de negocio (la pantalla tiene que poder mostrarlo).
 */
import { randomUUID } from 'node:crypto'
import { TIPOS_PAGO, cobroReal } from '../cuentas/cuentas.mjs'
import { conjuntoIncompleto, conjuntosDe } from './conjuntos.mjs'

export { conjuntoIncompleto }

export const ORIGENES = ['caja', 'tn', 'mayorista', 'postventa', 'ml', 'manual']
/** Los canales de la semilla (005). Manda la tabla `canal` (`conf.canales`); esto es para cuando no viene (tests). */
export const CANALES = ['local', 'online', 'mayorista', 'ml']
/** Diferencia que se tolera al sumar pesos (el redondeo de la Caja es en pesos enteros, pero GN guarda 2 decimales). */
const TOLERANCIA = 0.01

const fallo = (codigo, mensaje, campo) => ({ ok: false, error: campo ? { codigo, mensaje, campo } : { codigo, mensaje } })
const num = (x) => (x === null || x === undefined || x === '' ? NaN : Number(x))
const pesos = (x) => Math.round(num(x) * 100) / 100
const cierra = (a, b) => Math.abs(a - b) <= TOLERANCIA

/**
 * La configuración que lee `registrar.mjs` de las tablas de §3 (marca, deposito, cuenta_cobro).
 * @typedef {{ marcas: Record<string, { empresa_id: string, depositos: string[] }>,
 *   cuentas: Array<{ id: string, marca: string, gn_cuenta_id: number | null, activa?: boolean, medio?: string, nombre?: string }>, canales?: string[],
 *   rutas?: any[], cuentasReales?: Array<{ id: string, activa: boolean }> }} Conf  rutas y cuentasReales: sql/019-020
 */

/** La cuenta de cobro de un pago: por su uuid o, mientras la Caja guarda ésos, por el id de GN. */
export function cuentaDe(conf, marca, cuenta) {
  const deLaMarca = conf.cuentas.filter((c) => c.marca === marca && c.activa !== false)
  if (typeof cuenta === 'string' && !/^\d+$/.test(cuenta)) return deLaMarca.find((c) => c.id === cuenta) ?? null
  const n = Number(cuenta)
  return Number.isInteger(n) && n > 0 ? deLaMarca.find((c) => Number(c.gn_cuenta_id) === n) ?? null : null
}

/** Las líneas: cada una con su importe, y que la suma dé el `subtotal`. `signo` −1 para las devueltas. */
function validarLineas(lineas, campo) {
  if (!Array.isArray(lineas) || lineas.length === 0) return fallo('ENTRADA_INVALIDA', 'La venta no tiene prendas', campo)
  for (const [i, l] of lineas.entries()) {
    const c = `${campo}[${i}]`
    if (!l || typeof l !== 'object') return fallo('ENTRADA_INVALIDA', 'Prenda vacía', c)
    if (!(Number.isInteger(num(l.product_id)) && num(l.product_id) > 0)) return fallo('ENTRADA_INVALIDA', 'Falta el producto', `${c}.product_id`)
    if (!(Number.isInteger(num(l.size_id)) && num(l.size_id) > 0)) return fallo('ENTRADA_INVALIDA', 'Falta el talle', `${c}.size_id`)
    if (!(Number.isInteger(num(l.cantidad)) && num(l.cantidad) > 0)) return fallo('ENTRADA_INVALIDA', 'La cantidad tiene que ser un entero mayor que 0', `${c}.cantidad`)
    for (const k of ['precio', 'importe']) if (!(Number.isFinite(num(l[k])) && num(l[k]) >= 0)) return fallo('ENTRADA_INVALIDA', `Falta el ${k}`, `${c}.${k}`)
  }
  return null
}

/**
 * Los pagos. En la venta, `Σ monto = total`. En el cambio (`base`, §6.1) la forma de pago lleva su descuento,
 * como `cobro()` de la Caja: `Σ base = diferencia` y por pago `monto = base − descuento + redondeo`; el total
 * es lo que se cobró (`Σ monto`). `usa_saldo`: lo que se paga con la cuenta «Saldo a favor» (§6.2). `usa_cuenta`: lo que
 * queda DEBIENDO, la cuenta «Cuenta corriente» (§15, sql/025). `usa_entrega`: lo que cobra el CADETE al entregar,
 * la cuenta «Contraentrega» (§20, sql/032; ⛔ pide cliente).
 */
function validarPagos(pagos, conf, marca, total, { base = null, comisionConocida = false } = {}) {
  if (!Array.isArray(pagos)) return { error: fallo('ENTRADA_INVALIDA', 'Faltan los pagos', 'pagos') }
  const filas = [], cuentas = []
  let usa_saldo = 0, usa_cuenta = 0, usa_entrega = 0
  for (const [i, p] of pagos.entries()) {
    const cuenta = p && cuentaDe(conf, marca, p.cuenta)
    if (!cuenta) return { error: fallo('CUENTA_DESCONOCIDA', `La cuenta de cobro ${p && p.cuenta} no es de ${marca}`, `pagos[${i}].cuenta`) }
    if (!Number.isFinite(num(p.monto))) return { error: fallo('ENTRADA_INVALIDA', 'Falta el monto', `pagos[${i}].monto`) }
    const f = { cuenta_cobro_id: cuenta.id, base: pesos(p.base ?? p.monto), porcentaje: num(p.porcentaje) || 0, descuento: pesos(p.descuento || 0), redondeo: pesos(p.redondeo || 0), monto: pesos(p.monto) }
    if (base != null && !cierra(f.base - f.descuento + f.redondeo, f.monto)) {
      return { error: fallo('PAGOS_NO_CIERRAN', `El pago ${i + 1}: ${f.base} − ${f.descuento} + ${f.redondeo} no da ${f.monto}`, `pagos[${i}].monto`) }
    }
    // El cheque entra por «Cobrar» (un pago a cuenta, sql/079), ⛔ como pago de una venta.
    if (cuenta.medio === 'cheque') return { error: fallo('CUENTA_DESCONOCIDA', 'El cheque se carga desde «Cobrar», como un pago a la cuenta del cliente', `pagos[${i}].cuenta`) }
    if (cuenta.medio === 'saldo') usa_saldo += f.monto
    // 🎁 La gift card (sql/120): lo que se descuenta de la tarjeta, exacto (⛔ % ni redondeo: la prenda va a lista). La tarjeta y
    // su saldo los cuida el monitor (`caja_gift_card`); acá sólo el pago.
    if (cuenta.medio === 'gift') {
      if (!(f.monto > 0)) return { error: fallo('ENTRADA_INVALIDA', 'Lo que se paga con gift card es un monto mayor a 0', `pagos[${i}].monto`) }
      if (f.descuento !== 0 || f.redondeo !== 0) return { error: fallo('ENTRADA_INVALIDA', 'La gift card paga a lista: sin descuento ni redondeo', `pagos[${i}].monto`) }
    }
    if (cuenta.medio === 'cuenta') {
      if (!(f.monto > 0)) return { error: fallo('ENTRADA_INVALIDA', 'Lo que queda a cuenta es un monto mayor a 0', `pagos[${i}].monto`) }
      usa_cuenta += f.monto
    }
    if (cuenta.medio === 'entrega') {
      if (!(f.monto > 0)) return { error: fallo('ENTRADA_INVALIDA', 'Lo que se cobra en la entrega es un monto mayor a 0', `pagos[${i}].monto`) }
      usa_entrega += f.monto
    }
    // Con qué se pagó dentro del medio (sql/061: la tasa de MP cambia con el tipo y las cuotas). Opcional.
    const tipo_pago = p.tipo_pago ?? null
    if (tipo_pago != null && !TIPOS_PAGO.includes(tipo_pago)) return { error: fallo('ENTRADA_INVALIDA', `Tipo de pago desconocido: ${tipo_pago}`, `pagos[${i}].tipo_pago`) }
    const cuotas = p.cuotas == null || p.cuotas === '' ? null : num(p.cuotas)
    if (cuotas != null && !(Number.isInteger(cuotas) && cuotas >= 1 && cuotas <= 24)) return { error: fallo('ENTRADA_INVALIDA', 'Las cuotas van de 1 a 24', `pagos[${i}].cuotas`) }
    // 🔑 La comisión REAL que informa la plataforma (Mercado Libre: `sale_fee`, sql/068; Bruno 15-nov). Sólo la trae la venta
    // de ML (`comisionConocida`); en las demás la calcula la ruta (`cobroReal`) y ⛔ se acepta de afuera.
    let comision = null
    if (p.comision != null) {
      if (!comisionConocida) return { error: fallo('ENTRADA_INVALIDA', 'La comisión del cobro la pone la ruta de gerencia', `pagos[${i}].comision`) }
      comision = num(p.comision)
      if (!(Number.isFinite(comision) && comision >= 0 && comision <= f.monto)) return { error: fallo('ENTRADA_INVALIDA', 'La comisión va de 0 al monto del pago', `pagos[${i}].comision`) }
    }
    // «Cambiar cuenta» (Bruno 13-dic): la plata fue a otra cuenta real que la de la ruta, autorizado (`cobroReal`, `fueraDeRuta`).
    if (p.fuera_de_ruta != null && typeof p.fuera_de_ruta !== 'boolean') return { error: fallo('ENTRADA_INVALIDA', 'fuera_de_ruta es sí o no', `pagos[${i}].fuera_de_ruta`) }
    if (p.fuera_de_ruta === true && !p.cuenta_real) return { error: fallo('ENTRADA_INVALIDA', 'Fuera de ruta sin la cuenta real', `pagos[${i}].cuenta_real`) }
    filas.push(f)
    cuentas.push({ cuenta, elegida: p.cuenta_real ?? null, fueraDeRuta: p.fuera_de_ruta === true, tipo_pago, cuotas, comision })
  }
  const suma = filas.reduce((s, p) => s + p.monto, 0)
  if (base != null) {
    const sumaBase = filas.reduce((s, p) => s + p.base, 0)
    if (!cierra(sumaBase, base)) return { error: fallo('PAGOS_NO_CIERRAN', `Los pagos cubren ${pesos(sumaBase)} y la diferencia es ${base}`, 'pagos') }
    return { filas, cuentas, total: pesos(suma), usa_saldo: pesos(usa_saldo), usa_cuenta: pesos(usa_cuenta), usa_entrega: pesos(usa_entrega) }
  }
  if (!cierra(suma, total)) return { error: fallo('PAGOS_NO_CIERRAN', `Los pagos suman ${pesos(suma)} y la venta es de ${total}`, 'pagos') }
  return { filas, cuentas, total, usa_saldo: pesos(usa_saldo), usa_cuenta: pesos(usa_cuenta), usa_entrega: pesos(usa_entrega) }
}

/**
 * Los pagos listos para escribir, con su medio, su cuenta REAL y su comisión (sql/020, `cobroReal`). Sin rutas en la
 * configuración (una base sin la 019) los campos van null y `insertar` los ignora si la tabla ⛔ los tiene.
 */
function pagosConCuenta(p, conf, venta) {
  const pagos = []
  for (const [i, f] of p.filas.entries()) {
    const { cuenta, elegida, fueraDeRuta, tipo_pago, cuotas, comision } = p.cuentas[i]
    const r = cobroReal({ monto: f.monto, elegida, fueraDeRuta, tipo_pago, cuotas, comision }, cuenta, { marca: venta.marca, canal: venta.canal, en: venta.ocurrida_en }, conf)
    if (!r.ok) return { error: fallo(r.codigo, r.mensaje, `pagos[${i}].cuenta_real`) }
    pagos.push({ id: randomUUID(), venta_id: venta.id, ...f, ...r.cobro })
  }
  return { pagos }
}

/** Lo común a la venta y al cambio: origen, marca, depósito, usuario. */
function validarCabecera(e) {
  if (!e || typeof e !== 'object') return fallo('ENTRADA_INVALIDA', 'Falta la venta')
  if (!ORIGENES.includes(e.origen)) return fallo('ENTRADA_INVALIDA', `Origen desconocido: ${e.origen}`, 'origen')
  if (!(typeof e.origen_ref === 'string' && e.origen_ref.trim())) return fallo('ENTRADA_INVALIDA', 'Falta origen_ref (la clave que evita duplicar)', 'origen_ref')
  if (!(typeof e.usuario === 'string' && e.usuario.trim())) return fallo('ENTRADA_INVALIDA', 'Falta quién la hizo', 'usuario')
  if (typeof e.prueba !== 'boolean') return fallo('ENTRADA_INVALIDA', 'Falta decir si es de prueba', 'prueba')
  if (e.ocurrida_en != null && Number.isNaN(Date.parse(e.ocurrida_en))) return fallo('ENTRADA_INVALIDA', 'Fecha inválida', 'ocurrida_en')
  return null
}

function validarLugar(e, conf) {
  const m = conf.marcas[e.marca]
  if (!m) return fallo('MARCA_DESCONOCIDA', `Marca desconocida: ${e.marca}`, 'marca')
  if (!m.depositos.includes(e.deposito)) return fallo('DEPOSITO_DESCONOCIDO', `${e.deposito} no es un depósito de ${e.marca}`, 'deposito')
  return null
}

/** Una línea guardada: la de la entrada, con su id, su número y el costo que le pone `registrar.mjs`. */
const filaDeLinea = (venta_id, l, n, signo, extra = {}) => ({
  id: randomUUID(), venta_id, n,
  product_id: num(l.product_id), size_id: num(l.size_id), sku: l.sku ?? null, barcode: l.barcode ?? null,
  cantidad: signo * num(l.cantidad), precio: pesos(l.precio), descuento: pesos(l.descuento || 0),
  rebaja: pesos(l.rebaja || 0), importe: signo * pesos(l.importe), costo_unitario: null, costo_fuente: null,
  linea_origen_id: null, ...extra,
})

/** La venta de TN de después del corte: su stock lo mueve el armado del pedido (`detalle.stock_por_armado`, `planVentasTN`). */
export const porArmado = (v) => !!v && v.detalle?.stock_por_armado === true

/**
 * ¿La venta mueve el stock del libro DESDE EL MOTOR? ⛔ si es de prueba, y ⛔ si GN también la tiene (`gn_sale_id` en la
 * columna o en `detalle`): mientras GN viva, el libro la cuenta por GN (fuentes `caja`/`gn`) ⇒ si el motor también
 * la moviera, se contaría DOS veces (contrato-venta.md, «Al cortar GN»). Al cortar, la venta ⛔ trae id de GN y la
 * mueve el motor: el corte es dejar de mandar a GN, ⛔ un interruptor aparte.
 * 🔴 El id de GN tiene que estar al REGISTRAR (la Caja anota en el motor DESPUÉS de que GN la aceptó): una venta
 * que se registra sin él y después se manda a GN quedaría contada por los dos.
 */
export function mueveStock(v) {
  if (!v || v.prueba) return false
  // 🔑 Bruno 16-nov: la venta de TN de DESPUÉS del corte ⛔ mueve el libro: lo mueve el ARMADO (`lib/tn/armado.mjs`).
  if (porArmado(v)) return false
  if (v.gn_sale_id != null) return false
  const g = v.detalle && v.detalle.gn_sale_id
  return !(g != null && g !== '')
}

/**
 * ¿La ANULACIÓN devuelve la prenda al libro? Lo mismo que al registrar (`mueveStock`) y, además, la venta de GN DESPUÉS del
 * corte (Bruno, 21-oct): GN descontó todo pedido, entregado o no (⛔ tiene estado de estantería) ⇒ anularla SIEMPRE suma,
 * sea devolución o pedido que nunca salió. `corte`: GN ya ⛔ alimenta el libro de esa marca (lo decide `registrar.mjs` con
 * `mandaEn`); antes, la devolución entra por GN (fuentes `gn`/`gn_borrada`) y si el motor también sumara, contaría doble.
 * `sigueGN`: la anulación que COPIA una de GN (`bin/mayorista`) ⛔ suma nunca: la prenda ya la devolvió GN.
 */
export function vuelveAlAnular(v, { corte = false, sigueGN = false } = {}) {
  if (porArmado(v)) return false // la funda vuelve por el DESARME (`lib/tn/armado.mjs`), ⛔ por la anulación
  if (mueveStock(v)) return true
  return !!v && !v.prueba && corte && !sigueGN
}

/** El movimiento del libro de una línea (`stock_movimiento` de sql/001-libro.sql). ⛔ hay si es de prueba. */
export function movimientoDe(venta, linea, tipo) {
  return {
    linea: venta.marca, product_id: linea.product_id, size_id: linea.size_id, sku: linea.sku, barcode: linea.barcode,
    deposito: venta.deposito, cantidad: -linea.cantidad, tipo, origen: 'motor',
    clave: `${venta.id}:${linea.id}`, origen_ref: `${venta.id}:${linea.id}`,
    ocurrido_en: venta.ocurrida_en, hora_exacta: true, grupo: venta.id, detalle: { venta_numero: null },
  }
}

/**
 * La venta lista para escribir: `{ ok, venta, lineas, pagos, movimientos }`. ⛔ incluye el `numero`
 * (lo da la base, por marca) ni el costo (lo pone `registrar.mjs` con lo vigente).
 * @param {any} e la entrada del contrato (§1 registrarVenta) @param {Conf} conf @param {{ ahora?: Date }} [op]
 */
export function armarVenta(e, conf, { ahora = new Date() } = {}) {
  const mal = validarCabecera(e) || validarLugar(e, conf)
  if (mal) return mal
  if (!(conf.canales ?? CANALES).includes(e.canal)) return fallo('CANAL_DESCONOCIDO', `Canal desconocido: ${e.canal}`, 'canal')
  const malas = validarLineas(e.lineas, 'lineas')
  if (malas) return malas
  const subtotal = pesos(e.subtotal), total = pesos(e.total)
  if (!Number.isFinite(subtotal) || !Number.isFinite(total)) return fallo('ENTRADA_INVALIDA', 'Faltan el subtotal y el total', 'total')
  const sumaLineas = e.lineas.reduce((s, l) => s + pesos(l.importe), 0)
  if (!cierra(sumaLineas, subtotal)) return fallo('TOTAL_NO_CIERRA', `Las prendas suman ${pesos(sumaLineas)} y el subtotal es ${subtotal}`, 'subtotal')
  const p = validarPagos(e.pagos, conf, e.marca, total, { comisionConocida: e.origen === 'ml' })
  if (p.error) return p.error

  const venta = {
    id: randomUUID(), empresa_id: conf.marcas[e.marca].empresa_id, marca: e.marca, tipo: 'venta', estado: 'confirmada',
    origen: e.origen, origen_ref: e.origen_ref.trim(), canal: e.canal, deposito: e.deposito,
    cliente_id: e.cliente_id ?? null, venta_original_id: null, subtotal, total, prueba: e.prueba,
    usuario: e.usuario.trim(), ocurrida_en: new Date(e.ocurrida_en ?? ahora).toISOString(), detalle: e.detalle ?? {},
  }
  const lineas = e.lineas.map((l, i) => filaDeLinea(venta.id, l, i + 1, 1))
  const c = pagosConCuenta(p, conf, venta)
  if (c.error) return c.error
  const { pagos } = c
  const movimientos = mueveStock(venta) ? lineas.map((l) => movimientoDe(venta, l, 'venta')) : []
  return { ok: true, venta, lineas, pagos, movimientos, usa_saldo: p.usa_saldo, usa_cuenta: p.usa_cuenta, usa_entrega: p.usa_entrega }
}

/**
 * 🔑 **El cambio vale SIEMPRE la LISTA** (Bruno, 22-nov): el redondeo y el descuento de la forma de pago quedan en el pago.
 * La Caja ya escribe así sus ventas (renglón a lista, redondeo en `pagos[].redondeo`), pero las que mandó a GN antes del
 * corte llevaban el redondeo PARA ARRIBA sumado al `unit_price` (GN ⛔ acepta descuento negativo: `armarVentaGN` del
 * monitor) y así se trajeron (`origen = 'gn'`): la BERMUDA de lista $ 49.490 quedó en $ 49.500. `venta_linea` es inmutable
 * ⇒ el cambio toma lo que guardó la Caja (`caja_venta.renglones`: importe = lista − rebaja de la cajera, por unidad).
 * Sólo BAJA: lo de la Caja nunca sube lo que se devuelve. Sin renglón de la Caja para ese producto y variante, igual que antes.
 * Medido 22-nov: Zattia 125 renglones y BDI 3 en los 30 días del plazo de cambio, de $ 2 a $ 18.
 * @param {any[]} lineas las de la venta original @param {any[] | null} renglones `caja_venta.renglones`, o null si ⛔ hay
 * @returns {any[]} las líneas, con `importe` a la lista de la Caja donde hacía falta
 */
export function aLaListaDeLaCaja(lineas, renglones) {
  if (!Array.isArray(renglones) || !renglones.length) return lineas
  const porVariante = new Map()
  for (const r of renglones) {
    const k = `${Number(r?.product_id)}:${Number(r?.size_id)}`
    const a = porVariante.get(k) || { importe: 0, cantidad: 0 }
    a.importe += num(r?.importe); a.cantidad += num(r?.cantidad)
    porVariante.set(k, a)
  }
  return lineas.map((l) => {
    const c = porVariante.get(`${Number(l.product_id)}:${Number(l.size_id)}`)
    if (!c || !(c.cantidad > 0) || !(c.importe > 0) || !(num(l.cantidad) > 0)) return l
    const lista = pesos(c.importe / c.cantidad)
    return lista < pesos(num(l.importe) / num(l.cantidad)) ? { ...l, importe: pesos(lista * num(l.cantidad)) } : l
  })
}

/**
 * 🔑 Bruno 19-dic, las bikinis: «entra lo que dice el escaneado». Una devuelta puede traer `volvio: { size_id, sku?, barcode? }`, el talle que
 * volvió de verdad: la línea del cambio —y el stock que entra— son de ESE talle; la plata y lo ya cambiado siguen por la línea vendida.
 * Devuelve la línea con el talle que volvió, o el error. `venta`: sólo para una parte de una bikini de ESA venta (null: ⛔ se sabe, GN).
 */
function conElTalleQueVolvio(l, volvio, venta, campo) {
  if (volvio == null) return { linea: l }
  const size_id = num(volvio.size_id)
  if (!(Number.isInteger(size_id) && size_id > 0)) return { error: fallo('ENTRADA_INVALIDA', 'Falta el talle que volvió', campo) }
  if (size_id === num(l.size_id)) return { linea: l }
  if (venta && !conjuntosDe(venta).some((c) => (c.piezas || []).some((pz) => num(pz.product_id) === num(l.product_id) && num(pz.size_id) === num(l.size_id)))) {
    return { error: fallo('ENTRADA_INVALIDA', 'Sólo la parte de una bikini puede volver en otro talle que el vendido', campo) }
  }
  return { linea: { ...l, size_id, sku: volvio.sku ?? null, barcode: volvio.barcode ?? null } }
}
/** Suma a `talles` (línea ⇒ talles que volvieron) lo que volvió de esa línea. */
const anotarTalle = (talles, id, size_id, cantidad) => talles.set(id, [...(talles.get(id) ?? []), { size_id: num(size_id), cantidad }])

/**
 * El cambio: UNA venta de tipo `cambio` con las devueltas en negativo (al precio que se PAGARON) y las
 * nuevas en positivo. `original` = `{ venta, lineas }` como están en la base, con `cambiado` por línea
 * (lo ya devuelto en cambios anteriores).
 * @param {any} e la entrada del contrato (§1 registrarCambio) @param {Conf} conf
 * @param {{ venta: any, lineas: any[] }} original @param {{ ahora?: Date }} [op]
 */
export function armarCambio(e, conf, original, { ahora = new Date(), yaDevueltas = new Map(), origenes = new Map() } = {}) {
  const mal = validarCabecera(e)
  if (mal) return mal
  if (esCambioSuelto(e)) return armarCambioSuelto(e, conf, { ahora, yaDevueltas, origenes })
  if (!original || !original.venta) return fallo('NO_ENCONTRADA', 'No está la venta que se cambia', 'venta_original_id')
  const o = original.venta
  if (o.estado === 'anulada') return fallo('ANULADA', `La venta ${o.numero} está anulada`, 'venta_original_id')
  if (o.prueba !== e.prueba) return fallo('ENTRADA_INVALIDA', 'Una venta de prueba se cambia con un cambio de prueba (y al revés)', 'prueba')
  const lugar = validarLugar({ marca: o.marca, deposito: e.deposito }, conf)
  if (lugar) return lugar
  if (!Array.isArray(e.devueltas) || e.devueltas.length === 0) return fallo('ENTRADA_INVALIDA', 'No hay prendas devueltas', 'devueltas')
  const nuevasMal = e.nuevas && e.nuevas.length ? validarLineas(e.nuevas, 'nuevas') : null
  if (nuevasMal) return nuevasMal

  const venta = {
    id: randomUUID(), empresa_id: conf.marcas[o.marca].empresa_id, marca: o.marca, tipo: 'cambio', estado: 'confirmada',
    origen: e.origen, origen_ref: e.origen_ref.trim(), canal: o.canal, deposito: e.deposito,
    cliente_id: o.cliente_id ?? null, venta_original_id: o.id, subtotal: 0, total: 0, prueba: e.prueba,
    usuario: e.usuario.trim(), ocurrida_en: new Date(e.ocurrida_en ?? ahora).toISOString(), detalle: e.detalle ?? {},
  }
  const porId = new Map(original.lineas.map((l) => [l.id, l]))
  const devueltasPorLinea = new Map(), talles = new Map()
  const lineas = []
  for (const [i, d] of e.devueltas.entries()) {
    const l = porId.get(d && d.linea_id)
    if (!l || l.cantidad <= 0) return fallo('ENTRADA_INVALIDA', 'Esa prenda no es de la venta', `devueltas[${i}].linea_id`)
    const cant = num(d.cantidad)
    if (!(Number.isInteger(cant) && cant > 0)) return fallo('ENTRADA_INVALIDA', 'La cantidad tiene que ser un entero mayor que 0', `devueltas[${i}].cantidad`)
    const ya = (devueltasPorLinea.get(l.id) || 0) + cant
    if (ya + (num(l.cambiado) || 0) > l.cantidad) return fallo('DEVUELVE_DE_MAS', `Se vendieron ${l.cantidad} y ya se cambiaron ${num(l.cambiado) || 0}`, `devueltas[${i}].cantidad`)
    devueltasPorLinea.set(l.id, ya)
    const v = conElTalleQueVolvio(l, d.volvio, o, `devueltas[${i}].volvio`)
    if (v.error) return v.error
    anotarTalle(talles, l.id, v.linea.size_id, cant)
    // Al precio que se PAGÓ: el importe de la línea prorrateado por unidad, ⛔ el de hoy.
    const unitario = pesos(l.importe / l.cantidad)
    lineas.push(filaDeLinea(venta.id, { ...v.linea, cantidad: cant, importe: unitario * cant }, lineas.length + 1, -1, {
      linea_origen_id: l.id, costo_unitario: l.costo_unitario ?? null, costo_fuente: l.costo_fuente ?? null,
    }))
  }
  const incompleto = conjuntoIncompleto(o, original.lineas, devueltasPorLinea, e.nuevas || [], talles)
  if (incompleto) return fallo('CONJUNTO_INCOMPLETO', incompleto, 'devueltas')
  return cerrarCambio(e, conf, venta, lineas)
}

/**
 * El CAMBIO CON ENVÍO que salió (sql/108), como venta tipo `cambio`. ⛔ pasa por `cerrarCambio`: ya está cobrado, y el envío va en el mismo pago
 * que la diferencia. Como en un pedido de Tienda Nube: `subtotal` los productos (a lista), `total` lo cobrado con el envío, `detalle.envio` el envío.
 * @param {any} c el cambio (`unCambio`) @param {Conf} conf @param {{ venta: any, lineas: any[] }} original
 * @param {{ pagos: any[], en: string|Date, origen_ref: string }} x `pagos`: las filas `cobro` de `cambio_envio_pago`. Quien vende es quien cargó el cambio
 */
export function armarCambioEnviado(c, conf, original, { pagos, en, origen_ref }) {
  const o = original.venta, vuelve = c.camino !== 'novuelve'
  const venta = {
    id: randomUUID(), empresa_id: conf.marcas[o.marca].empresa_id, marca: o.marca, tipo: 'cambio', estado: 'confirmada', origen: 'postventa', origen_ref, canal: o.canal, deposito: c.deposito,
    cliente_id: o.cliente_id ?? null, venta_original_id: o.id, subtotal: 0, total: pesos(pagos.reduce((s, p) => s + num(p.monto), 0)), prueba: o.prueba, usuario: c.usuario, ocurrida_en: new Date(en).toISOString(),
    detalle: { envio: pesos(pagos.reduce((s, p) => s + num(p.monto_envio), 0)), cambio_envio: c.numero, ...(vuelve ? { vuelta_aparte: true } : { no_vuelve: true }) },
  }
  const lineas = []
  for (const s of c.sale) {
    const l = original.lineas.find((x) => x.id === s.linea_id)
    if (!l) return fallo('NO_ENCONTRADA', 'Un producto del cambio ya no está en la venta', 'sale')
    if (num(s.cantidad) + (num(l.cambiado) || 0) > l.cantidad) return fallo('DEVUELVE_DE_MAS', `${s.nombre} ya se cambió`, 'sale')
    lineas.push(filaDeLinea(venta.id, { ...l, cantidad: s.cantidad, importe: pesos(s.precio * s.cantidad) }, lineas.length + 1, -1, { linea_origen_id: l.id, costo_unitario: l.costo_unitario ?? null, costo_fuente: l.costo_fuente ?? null }))
  }
  for (const x of c.entra) lineas.push(filaDeLinea(venta.id, { ...x, importe: pesos(x.precio * x.cantidad) }, lineas.length + 1, 1))
  venta.subtotal = pesos(lineas.reduce((s, l) => s + l.importe, 0))
  // El descuento de la forma de pago es SÓLO de la diferencia: lo pagado por ella es el 90% de su lista.
  const filas = pagos.map((p) => {
    const porcentaje = p.detalle?.forma === 'Transferencia' && num(p.monto_diferencia) > 0 ? 10 : 0, descuento = porcentaje ? pesos(num(p.monto_diferencia) / 0.9 - num(p.monto_diferencia)) : 0
    return { id: p.id, venta_id: venta.id, cuenta_cobro_id: p.cuenta_cobro_id, base: pesos(num(p.monto) + descuento), porcentaje, descuento, redondeo: 0, monto: pesos(p.monto),
      medio: p.medio, cuenta_real_id: p.cuenta_real_id, comision: p.comision == null ? null : num(p.comision), acredita_el: p.acredita_el, cobrado_en: p.cobrado_en, cerrado_por: p.usuario }
  })
  // Lo que tenía la clienta ⛔ entra acá: si vuelve, lo suma quien lo RECIBE, donde llegó y cuando llegó (`recibirCambio`).
  const mueven = mueveStock(venta) ? lineas.filter((l) => l.cantidad > 0) : []
  return { ok: true, venta, lineas, pagos: filas, movimientos: mueven.map((l) => movimientoDe(venta, l, 'cambio_sale')) }
}

/** Lo común a los dos cambios: las nuevas, la diferencia, su cobro y los movimientos. */
function cerrarCambio(e, conf, venta, lineas) {
  for (const l of e.nuevas || []) lineas.push(filaDeLinea(venta.id, l, lineas.length + 1, 1))
  const diferencia = pesos(lineas.reduce((s, l) => s + l.importe, 0))
  venta.subtotal = diferencia
  // §6.1: lo que se cobra de más lleva el descuento de la forma de pago ⇒ el total es lo cobrado.
  const p = diferencia > 0 ? validarPagos(e.pagos || [], conf, venta.marca, null, { base: diferencia }) : validarPagos(e.pagos || [], conf, venta.marca, 0)
  if (p.error) return p.error
  // La Contraentrega es de la venta que sale con el cadete (§20); el cambio se hace en el local.
  if (p.usa_entrega > 0) return fallo('ENTRADA_INVALIDA', 'Un cambio no se cobra contra entrega', 'pagos')
  venta.total = p.total
  const c = pagosConCuenta(p, conf, venta)
  if (c.error) return c.error
  const { pagos } = c
  const movimientos = mueveStock(venta) ? lineas.map((l) => movimientoDe(venta, l, l.cantidad < 0 ? 'cambio_entra' : 'cambio_sale')) : []
  return { ok: true, venta, lineas, pagos, movimientos, diferencia, a_favor: diferencia < 0 ? -diferencia : 0, usa_saldo: p.usa_saldo, usa_cuenta: p.usa_cuenta, usa_entrega: p.usa_entrega }
}

/**
 * ¿Es un cambio SIN venta del ERP detrás (Bruno, 27-oct)? La venta se hizo en GN (antes del corte) o la clienta no trae
 * ticket: las devueltas vienen con su prenda y el precio que se pagó, ⛔ con `linea_id`. «El cambio es una venta +1 −1.»
 */
export function esCambioSuelto(e) {
  return !!e && !e.venta_original_id && Array.isArray(e.devueltas) && e.devueltas.length > 0 &&
    e.devueltas.every((d) => d && typeof d === 'object' && d.linea_id == null && (d.product_id != null || d.linea_origen_id != null))
}

/**
 * 🔑 Un cambio con prendas de VARIAS ventas del ERP (Bruno 7-dic, «el punto intermedio»): cada devuelta viene con
 * `linea_origen_id` (la línea de SU venta) y el cambio ⛔ se cuelga de una sola venta (`venta_original_id` null, como el
 * suelto). De la línea salen la prenda y el precio que se PAGÓ (⛔ lo escribe la cajera) y contra ella se cuenta lo ya
 * cambiado (`cambiado`, por `linea_origen_id`: el mismo conteo del cambio de una venta). `origenes`: `venta_id → { venta,
 * lineas }` como `leerParaCambiar`. Devuelve las devueltas con la prenda puesta, o el error.
 */
function devueltasDeVentas(e, origenes) {
  const porLinea = new Map()
  for (const o of origenes.values()) for (const l of o.lineas) porLinea.set(l.id, { l, o })
  const pedidas = new Map(), talles = new Map()
  const usadas = new Map()
  const devueltas = []
  for (const [i, d] of e.devueltas.entries()) {
    if (d.linea_origen_id == null) { devueltas.push(d); continue }
    const x = porLinea.get(d.linea_origen_id)
    if (!x || x.l.cantidad <= 0) return { error: fallo('ENTRADA_INVALIDA', 'Esa prenda no es de una venta de Areben Gestión', `devueltas[${i}].linea_origen_id`) }
    const v = x.o.venta
    if (v.estado === 'anulada') return { error: fallo('ANULADA', `La venta ${v.numero} está anulada`, `devueltas[${i}].linea_origen_id`) }
    if (v.marca !== e.marca) return { error: fallo('OTRA_MARCA', 'Todavía no se puede hacer un cambio entre marcas', `devueltas[${i}].linea_origen_id`) }
    if (v.prueba !== e.prueba) return { error: fallo('ENTRADA_INVALIDA', 'Una venta de prueba se cambia con un cambio de prueba (y al revés)', 'prueba') }
    const cant = num(d.cantidad)
    if (!(Number.isInteger(cant) && cant > 0)) return { error: fallo('ENTRADA_INVALIDA', 'La cantidad tiene que ser un entero mayor que 0', `devueltas[${i}].cantidad`) }
    const ya = (pedidas.get(x.l.id) || 0) + cant
    if (ya + (num(x.l.cambiado) || 0) > x.l.cantidad) return { error: fallo('DEVUELVE_DE_MAS', `De la venta ${v.numero} se vendieron ${x.l.cantidad} y ya se cambiaron ${num(x.l.cambiado) || 0}`, `devueltas[${i}].cantidad`) }
    pedidas.set(x.l.id, ya)
    usadas.set(v.id, x.o)
    const t = conElTalleQueVolvio(x.l, d.volvio, v, `devueltas[${i}].volvio`)
    if (t.error) return { error: t.error }
    anotarTalle(talles, x.l.id, t.linea.size_id, cant)
    // Al precio que se PAGÓ, como el cambio de una venta: el importe de la línea por unidad.
    devueltas.push({
      product_id: x.l.product_id, size_id: t.linea.size_id, sku: t.linea.sku ?? null, barcode: t.linea.barcode ?? null, cantidad: cant,
      precio: pesos(x.l.importe / x.l.cantidad), linea_origen_id: x.l.id, costo_unitario: x.l.costo_unitario ?? null, costo_fuente: x.l.costo_fuente ?? null,
    })
  }
  // 🩱 Cada bikini se mira contra SU venta (la regla del cambio de una venta).
  for (const o of usadas.values()) {
    const incompleto = conjuntoIncompleto(o.venta, o.lineas, pedidas, e.nuevas || [], talles)
    if (incompleto) return { error: fallo('CONJUNTO_INCOMPLETO', incompleto, 'devueltas') }
  }
  return { devueltas, ventas: [...usadas.values()].map((o) => ({ id: o.venta.id, numero: o.venta.numero ?? null })) }
}

/**
 * El cambio suelto. `e.original_gn` = la venta de GN de la que vuelve la prenda (`{ sale_id, numero?, fecha?, lineas:
 * [{ product_id, size_id, cantidad }] }`, la lee el monitor del espejo): con ella ⛔ se devuelve más de lo comprado,
 * contando lo ya cambiado (`yaDevueltas`, clave `producto:talle`). Sin ella es «sin ticket» ⇒ PIN (`registrar.mjs`).
 * 🔑 La marca del detalle es `cambio_de`, ⛔ `gn_sale_id`: con ese nombre `mueveStock` lo tomaría por una venta de GN.
 */
function armarCambioSuelto(e, conf, { ahora, yaDevueltas, origenes = new Map() }) {
  const canal = e.canal ?? 'local'
  const lugar = validarLugar({ marca: e.marca, deposito: e.deposito }, conf)
  if (lugar) return lugar
  if (!(conf.canales ?? CANALES).includes(canal)) return fallo('CANAL_DESCONOCIDO', `Canal desconocido: ${canal}`, 'canal')
  const deVentas = devueltasDeVentas(e, origenes)
  if (deVentas.error) return deVentas.error
  const devueltas = deVentas.devueltas.map((d) => ({ ...d, importe: pesos(num(d.precio) * num(d.cantidad)) }))
  const malas = validarLineas(devueltas, 'devueltas') || (e.nuevas && e.nuevas.length ? validarLineas(e.nuevas, 'nuevas') : null)
  if (malas) return malas
  const g = e.original_gn ?? null
  if (g != null) {
    if (!(g && g.sale_id != null && String(g.sale_id).trim() && Array.isArray(g.lineas))) return fallo('ENTRADA_INVALIDA', 'La venta de GN viene incompleta', 'original_gn')
    const pedidas = new Map()
    for (const [i, d] of devueltas.entries()) {
      if (d.linea_origen_id != null) continue // la de una venta del ERP ya se controló contra SU línea
      const k = `${num(d.product_id)}:${num(d.size_id)}`
      const compradas = g.lineas.filter((l) => `${num(l.product_id)}:${num(l.size_id)}` === k).reduce((s, l) => s + num(l.cantidad), 0)
      if (!compradas) return fallo('ENTRADA_INVALIDA', 'Esa prenda no es de la venta', `devueltas[${i}].product_id`)
      const ya = num(yaDevueltas.get(k) || 0)
      pedidas.set(k, (pedidas.get(k) || 0) + num(d.cantidad))
      if (pedidas.get(k) + ya > compradas) return fallo('DEVUELVE_DE_MAS', `Se vendieron ${compradas} y ya se cambiaron ${ya}`, `devueltas[${i}].cantidad`)
    }
  }
  // Lo controlado arriba es el talle VENDIDO; lo que se escribe es el que volvió. Una venta de GN ⛔ tiene línea acá: la diferencia queda
  // anotada en `cambio_de.otro_talle`, de donde la lee el conteo de lo ya cambiado (`devueltasDeGN`).
  const otro_talle = []
  for (const [i, d] of devueltas.entries()) {
    if (d.linea_origen_id != null || d.volvio == null) continue
    if (!g) return fallo('ENTRADA_INVALIDA', 'Sin la venta, el talle es el que vuelve', `devueltas[${i}].volvio`)
    const t = conElTalleQueVolvio(d, d.volvio, null, `devueltas[${i}].volvio`)
    if (t.error) return t.error
    if (t.linea.size_id !== num(d.size_id)) otro_talle.push({ product_id: num(d.product_id), vendido: num(d.size_id), volvio: t.linea.size_id, cantidad: num(d.cantidad) })
    devueltas[i] = t.linea
  }
  const sueltas = devueltas.some((d) => d.linea_origen_id == null)
  const cambio_de = {
    ...(g ? { gn_venta: String(g.sale_id).trim(), numero: g.numero ?? null, fecha: g.fecha ?? null, ...(otro_talle.length ? { otro_talle } : {}) } : sueltas ? { sin_ticket: true } : {}),
    ...(deVentas.ventas.length ? { ventas: deVentas.ventas } : {}),
  }
  const venta = {
    id: randomUUID(), empresa_id: conf.marcas[e.marca].empresa_id, marca: e.marca, tipo: 'cambio', estado: 'confirmada',
    origen: e.origen, origen_ref: e.origen_ref.trim(), canal, deposito: e.deposito,
    cliente_id: e.cliente_id ?? null, venta_original_id: null, subtotal: 0, total: 0, prueba: e.prueba,
    usuario: e.usuario.trim(), ocurrida_en: new Date(e.ocurrida_en ?? ahora).toISOString(), detalle: { ...(e.detalle ?? {}), cambio_de },
  }
  const lineas = devueltas.map((d, i) => filaDeLinea(venta.id, d, i + 1, -1, d.linea_origen_id != null
    ? { linea_origen_id: d.linea_origen_id, costo_unitario: d.costo_unitario ?? null, costo_fuente: d.costo_fuente ?? null }
    : {}))
  return cerrarCambio(e, conf, venta, lineas)
}

/**
 * La anulación: la fila y los movimientos contrarios (lo que salió vuelve al depósito de la venta).
 * @param {{ venta: any, lineas: any[], tieneCambio?: boolean }} actual
 * @param {{ motivo: string, usuario: string, devolucion?: Array<{ cuenta: any, monto: number }>, sigue_gn?: boolean }} e
 * @param {{ ahora?: Date, corte?: boolean }} [op] `corte`: ver `vuelveAlAnular`
 */
export function armarAnulacion(actual, e, { ahora = new Date(), corte = false } = {}) {
  if (!actual || !actual.venta) return fallo('NO_ENCONTRADA', 'No está la venta')
  const v = actual.venta
  if (v.estado === 'anulada') return fallo('YA_ANULADA', `La venta ${v.numero} ya está anulada`)
  if (actual.tieneCambio) return fallo('TIENE_CAMBIO', `La venta ${v.numero} tiene un cambio: primero se anula el cambio`)
  if (!(e && typeof e.motivo === 'string' && e.motivo.trim())) return fallo('FALTA_MOTIVO', 'Falta el motivo', 'motivo')
  if (!(typeof e.usuario === 'string' && e.usuario.trim())) return fallo('ENTRADA_INVALIDA', 'Falta quién la anula', 'usuario')
  const en = ahora.toISOString()
  const anulacion = { venta_id: v.id, motivo: e.motivo.trim(), usuario: e.usuario.trim(), anulada_en: en, devolucion: e.devolucion ?? null }
  return { ok: true, anulacion, movimientos: movimientosDeAnulacion(v, actual.lineas, en, { corte, sigueGN: e.sigue_gn === true }) }
}

/**
 * Lo contrario de la venta en el libro: lo que salió, vuelve (`vuelveAlAnular`). `en`: al anular, o al confirmar que la
 * prenda volvió (sql/028, «a desarmar» / «a recibir»).
 */
export function movimientosDeAnulacion(v, lineas, en, op = {}) {
  if (!vuelveAlAnular(v, op)) return []
  const contra = { ...v, ocurrida_en: en }
  return lineas.map((l) => ({
    ...movimientoDe(contra, l, 'anulacion'),
    cantidad: l.cantidad,
    clave: `${v.id}:${l.id}`, origen_ref: `${v.id}:${l.id}:anulacion`,
  }))
}
