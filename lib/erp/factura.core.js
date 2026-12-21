/**
 * La factura A PEDIDO de una venta propia (`erp › Caja`): la clienta pide factura en el mostrador y sale una
 * sola, con su CAE, por el MISMO `facturarLote` que la facturación masiva. Acá, lo puro: qué se le pide a
 * la cajera, de qué venta sale el comprobante y con qué clave queda en `facturas`.
 *
 * 🔑 **La clave en `facturas.venta_id` es la venta de GN si la hay** (`detalle.gn_sale_id`, la que anota la
 * Caja→motor), si no el uuid del motor. Mientras conviven, la MISMA venta está en GN (la ve la masiva por
 * `ventas_cobros`) y en el motor: con la misma clave, `ventasFacturadas` del lote frena la segunda factura
 * venga por donde venga, y la masiva la da por facturada (`yaFacturadas`).
 * 🔴 **Una venta de PRUEBA ⛔ se factura en producción** (`contrato-venta.md`: «prueba ⛔ mueve el libro ni se
 * factura»): hasta el corte, la factura real del local sale de GN. En homologación sí: no tiene valor fiscal.
 */
import { CBTE, COND_IVA, DOC, cuitValido } from '../../motor/arca/arca.core.js'
import { netearLineas } from './venta.core.js'
import { conjuntosDe, lineasParaMostrar } from '../../motor/venta/conjuntos.mjs'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * ¿La factura es de una VENTA PROPIA del motor? Su clave es el uuid del motor (la de GN es un número). Su NC ⛔ sale
 * desde Facturación: va por la venta, que la exige ANULADA y la ata a la ficha (caminado 16-oct, venta #236).
 */
export const esDeVentaPropia = (ventaId) => UUID.test(String(ventaId ?? ''))
export const NC_DESDE_LA_VENTA = 'Es la factura de una venta de Areben Gestión: anulá la venta en Areben Gestión › Ventas y la nota de crédito sale desde su ficha.'
const centavos = (x) => Math.round(Number(x) * 100)
/** Un texto de la cajera: sin espacios de más y con tope. '' si viene vacío. */
const textoCorto = (v, tope) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, tope) : '')

/** La condición de IVA de la ficha (código de ARCA) ⇒ la opción de la pantalla; null si ⛔ es de factura A. */
export const opcionDeCondicion = (cond) => Object.keys(CONDICION_A).find((k) => CONDICION_A[k] === Number(cond)) ?? null

/** Las condiciones de IVA que la cajera puede elegir para una factura A. */
export const CONDICION_A = { ri: COND_IVA.RESPONSABLE_INSCRIPTO, monotributo: COND_IVA.MONOTRIBUTO }

/**
 * El cuerpo del POST, validado: `{ ventaId, clase: 'B'|'A', doc?, nombre?, condicion?, razonSocial?, domicilio? }`.
 * B: sin documento = consumidor final sin identificar; 7-8 cifras = DNI; 11 = CUIT (consumidor final).
 * A: CUIT válido, responsable inscripto o monotributista, la RAZÓN SOCIAL (va impresa y es el nombre de la ficha
 * de la clienta, contrato §11) y el DOMICILIO (Bruno, 15-oct: «creo que sí es obligatorio» ⇒ se pide). Vuelven en
 * `cliente` para guardar la ficha.
 */
export function leerFacturar(body) {
  const ventaId = String(body?.ventaId ?? '')
  if (!UUID.test(ventaId)) return { error: 'Venta inválida' }
  const clase = String(body?.clase ?? 'B').toUpperCase()
  const doc = String(body?.doc ?? '').replace(/\D/g, '')
  if (clase === 'A') {
    if (!cuitValido(doc)) return { error: 'La factura A necesita el CUIT de la clienta (11 números, válido).' }
    const condicionIva = CONDICION_A[String(body?.condicion ?? '')]
    if (!condicionIva) return { error: 'Elegí si es responsable inscripta o monotributista.' }
    const razonSocial = textoCorto(body?.razonSocial, 120)
    if (!razonSocial || razonSocial.length < 2) return { error: 'La factura A lleva la razón social de la clienta.' }
    const domicilio = textoCorto(body?.domicilio, 200)
    if (!domicilio || domicilio.length < 3) return { error: 'La factura A lleva el domicilio de la clienta.' }
    return { ventaId, tipo: CBTE.FACTURA_A, receptor: { docTipo: DOC.CUIT, docNro: Number(doc), condicionIva }, cliente: { razonSocial, domicilio } }
  }
  if (clase !== 'B') return { error: 'La factura es A o B.' }
  const cf = COND_IVA.CONSUMIDOR_FINAL
  // 🔑 La B con documento Y nombre deja la FICHA de la clienta y la asocia a la venta (Bruno, 22-nov: «crear cliente,
  // asociar la factura al cliente y emitirle la factura, todo desde el POS»). Sin nombre, como antes: sólo el documento.
  const nombre = textoCorto(body?.nombre, 120)
  if (doc && nombre && nombre.length < 2) return { error: 'El nombre de la clienta es muy corto.' }
  const ficha = doc && nombre ? { cliente: { nombre } } : {}
  if (!doc) {
    if (nombre) return { error: 'Para guardar la clienta hace falta su DNI o CUIT.' }
    return { ventaId, tipo: CBTE.FACTURA_B, receptor: { docTipo: DOC.SIN_IDENTIFICAR, docNro: 0, condicionIva: cf } }
  }
  if (/^\d{7,8}$/.test(doc)) return { ventaId, tipo: CBTE.FACTURA_B, receptor: { docTipo: DOC.DNI, docNro: Number(doc), condicionIva: cf }, ...ficha }
  if (doc.length === 11) {
    if (!cuitValido(doc)) return { error: 'Ese CUIT no es válido.' }
    return { ventaId, tipo: CBTE.FACTURA_B, receptor: { docTipo: DOC.CUIT, docNro: Number(doc), condicionIva: cf }, ...ficha }
  }
  return { error: 'El documento es un DNI (7 u 8 números) o un CUIT (11).' }
}

/**
 * El receptor de una factura B de la facturación del mes, con el documento de la FICHA de la clienta (Darío, 9-dic-2026:
 * «que facture a cada provincia si tenemos el dato; si no lo tenemos no pasa nada»). 7-8 números = DNI; 11 y CUIT
 * válido = CUIT; otra cosa o nada = consumidor final sin identificar, como antes. Siempre consumidor final.
 */
export function receptorDeFicha(doc) {
  const cf = COND_IVA.CONSUMIDOR_FINAL
  const d = String(doc ?? '').replace(/\D/g, '')
  if (/^\d{7,8}$/.test(d) && Number(d) >= 1000000) return { docTipo: DOC.DNI, docNro: Number(d), condicionIva: cf }
  if (d.length === 11 && cuitValido(d)) return { docTipo: DOC.CUIT, docNro: Number(d), condicionIva: cf }
  return { docTipo: DOC.SIN_IDENTIFICAR, docNro: 0, condicionIva: cf }
}

/** La clave de la venta en `facturas.venta_id`: la de GN si la refleja una, si no la del motor. */
export function claveDeFactura(f) {
  const gn = f?.detalle?.gn_sale_id ?? f?.gn_sale_id
  return gn != null && String(gn).trim() !== '' ? String(gn) : String(f.id)
}

/**
 * Todas las claves con que esa venta pudo quedar en `facturas` (la de GN del detalle, la de la columna —se llena
 * después—, y el uuid). La factura de la venta se busca por TODAS: si la clave cambió, ⛔ sale una segunda.
 */
export function clavesDeFactura(f) {
  return [...new Set([f?.detalle?.gn_sale_id, f?.gn_sale_id, f?.id].filter((x) => x != null && String(x).trim() !== '').map(String))]
}

/**
 * ¿La factura que ya tiene la venta es la que se pide? null = sí (se devuelve la misma). Si no, por qué no:
 * otra clase u otro receptor se hace con nota de crédito y factura nueva, ⛔ se devuelve la vieja callado.
 * @param {{ tipo: any, doc_tipo: any, doc_nro: any }} ya @param {{ tipo: number, receptor: { docTipo: number, docNro: number } }} pedida
 */
export function distintaDeLaPedida(ya, pedida) {
  if (Number(ya.tipo) === pedida.tipo && Number(ya.doc_tipo) === pedida.receptor.docTipo && Number(ya.doc_nro) === Number(pedida.receptor.docNro)) return null
  return 'La venta ya tiene factura: primero va la nota de crédito.'
}

/** El mes argentino (YYYY-MM) en que ocurrió la venta: el del techo por el que se factura. */
export function mesDeVenta(iso) {
  return new Date(Date.parse(iso) - 3 * 3600_000).toISOString().slice(0, 7)
}

/**
 * Lo que frena facturar esa venta ANTES de pedir el CAE (el lote vuelve a validar el comprobante). null = sale.
 * 🔑 `conPartes`: la venta ya se facturó POR PARTES (facturación de mayoristas, `facturas.clase = 'parte'`) ⇒ la entera
 * ⛔ sale. La base también lo frena (`facturas_no_pasarse`), pero contesta un error crudo: acá sale con el motivo.
 * @param {any} f la fila de `venta_ficha` @param {{ ambiente: string, facturada: boolean, conPartes?: boolean }} ctx
 */
export function puedeFacturar(f, { ambiente, facturada, conPartes = false }) {
  if (!f) return 'La venta no existe.'
  // 🔴 La historia de GN vive en `venta` con su número de GN (`origen = 'gn'`, Bruno 14-nov): se factura en GN, ⛔ acá
  // (si ya se facturó allá, saldría dos veces).
  if (f.origen === 'gn') return 'Es una venta del sistema anterior: se factura allá.'
  if (f.estado !== 'confirmada') return 'La venta está anulada: no se factura.'
  if (f.tipo !== 'venta') return 'Un cambio se factura con «Facturar el cambio»: nota de crédito por lo devuelto y factura por lo nuevo.'
  if (!(Number(f.total) > 0)) return 'La venta no tiene importe para facturar.'
  if (!(totalAFacturar(f) > 0)) return 'Se pagó toda con gift card: ya se facturó al vender la tarjeta.'
  if (facturada) return 'La venta ya tiene factura.'
  if (conPartes) return 'Esta venta ya se factura por partes: seguí desde la hoja del pedido.'
  if (f.prueba && ambiente === 'produccion') return 'Venta de prueba: no se factura.'
  return null
}

/**
 * ¿La venta sale en la lista de «Facturar una venta»? La MISMA vara que `puedeFacturar` para el origen: la de GN ⛔.
 * @param {{ estado: string, origen: string }} v la fila del buscador
 */
export const seOfreceParaFacturar = (v) => v.estado === 'confirmada' && v.origen !== 'gn'

/**
 * El ENVÍO del pedido mayorista que va dentro del total de su venta (`detalle.envio`, sql/084 del motor; Darío 15-nov). 0 si ⛔ tiene.
 * @param {any} f la fila de `venta_ficha`
 */
export const envioDeVenta = (f) => (f?.origen === 'mayorista' && Number(f?.detalle?.envio) > 0 ? Number(f.detalle.envio) : 0)

/**
 * Lo que se factura de la venta: el total, o el total SIN el envío (casilla «Incluir el envío» destildada, Bruno 15-nov).
 * @param {any} f la fila de `venta_ficha` @param {{ sinEnvio?: boolean }} [o]
 */
export const totalAFacturar = (f, { sinEnvio = false } = {}) => (centavos(f.total) - (sinEnvio ? centavos(envioDeVenta(f)) : 0) - centavos(pagadoConGift(f))) / 100

/**
 * 🎁 Lo pagado con GIFT CARD (cuenta «Gift card», `medio = 'gift'`, sql/120 del motor; Darío y Bruno 13-dic): ⛔ se factura, porque se
 * facturó al VENDER la tarjeta (según cómo la pagaron). 0 si ⛔ tiene.
 * @param {any} f la fila de `venta_ficha`
 */
export const pagadoConGift = (f) => (Array.isArray(f?.pagos) ? f.pagos : []).filter((p) => p && p.medio === 'gift').reduce((s, p) => s + centavos(p.monto), 0) / 100

/**
 * Los renglones del PDF: las prendas de la venta, el ENVÍO del pedido mayorista en su renglón (si va en la factura), y lo que va
 * de su suma al total (el descuento de la forma de pago, o un recargo) en un renglón aparte, como GN imprime el descuento. Así
 * suman lo facturado.
 * @param {any} f la fila de `venta_ficha` @param {Map<string, { nombre?: string, talle?: string }>} nombres
 * @param {{ sinEnvio?: boolean }} [o]
 */
export function renglonesDeVenta(f, nombres = new Map(), { sinEnvio = false } = {}) {
  // Corregida (motor sql/088): los renglones como quedaron (lo sacado descontado de su original), ⛔ la historia.
  const lineas = netearLineas(f.lineas, f.tipo)
  const describir = (l) => {
    const n = nombres.get(`${l.product_id}/${l.size_id}`) || {}
    return { nombre: n.nombre || l.sku || `Producto ${l.product_id}`, talle: n.talle || null }
  }
  // 🩱 Cada bikini en UNA línea (Bruno 22-nov: «ticket y factura en una línea»): la regla del motor (`lineasParaMostrar`), la misma
  // del ticket de la Caja. Sin conjuntos en la venta, un renglón por línea como siempre.
  const conjuntos = conjuntosDe(f)
  const r = conjuntos.length
    ? lineasParaMostrar(lineas.map((l) => ({ ...l, cantidad: Number(l.cantidad), importe: Number(l.importe) })), conjuntos).map((x) => {
      const cantidad = Number(x.cantidad), importe = Number(x.importe)
      const descripcion = x.conjunto
        ? [x.nombre || 'Conjunto', x.partes.map((p) => { const d = describir(p); return [String(d.nombre).split(/\s+/)[0], d.talle].filter(Boolean).join(' ') }).join(' / ')].filter(Boolean).join(' - ')
        : (() => { const d = describir(x.linea); return [d.nombre, d.talle].filter(Boolean).join(' - ') })()
      return { descripcion, cantidad, unitario: cantidad ? importe / cantidad : importe, importe }
    })
    : lineas.map((l) => {
      const d = describir(l)
      const cantidad = Number(l.cantidad), importe = Number(l.importe)
      return { descripcion: [d.nombre, d.talle].filter(Boolean).join(' - '), cantidad, unitario: cantidad ? importe / cantidad : importe, importe }
    })
  const envio = envioDeVenta(f)
  if (envio && !sinEnvio) {
    const transporte = typeof f.detalle?.transporte === 'string' && f.detalle.transporte.trim() ? ` (${f.detalle.transporte.trim()})` : ''
    r.push({ descripcion: `Envío${transporte}`, cantidad: 1, unitario: envio, importe: envio })
  }
  // 🎁 Lo pagado con gift card en su renglón, en negativo: ya se facturó al vender la tarjeta (`totalAFacturar` lo descuenta).
  const gift = pagadoConGift(f)
  if (gift) r.push({ descripcion: 'Pagado con gift card', cantidad: 1, unitario: -gift, importe: -gift })
  const resto = Math.round(totalAFacturar(f, { sinEnvio }) * 100) - r.reduce((a, x) => a + centavos(x.importe), 0)
  if (resto) r.push({ descripcion: resto < 0 ? 'Descuento' : 'Recargo', cantidad: 1, unitario: resto / 100, importe: resto / 100 })
  return r
}

/**
 * Lo que frena la NC de una venta propia desde su ficha. null = sale.
 * @param {{ estado: string, facturas?: Array<{ tipo: string }> }} f la fila de `venta_ficha`
 */
export function puedeHacerNC(f) {
  const tipos = (f.facturas || []).map((x) => x.tipo)
  if (!tipos.includes('factura')) return 'La venta no tiene factura.'
  // Una 'nc' atada puede ser la PARCIAL de un cambio: si ya está la de la anulación (o la factura quedó acreditada
  // entera) lo dice `notaDeCredito`, que sabe los montos.
  if (f.estado !== 'anulada') return 'La nota de crédito sale al anular la venta: primero se anula.'
  return null
}

const pesos2 = (c) => Math.round(c) / 100

/**
 * ¿Se puede facturar este CAMBIO? null = sí. Con factura en la original, lo devuelto se acredita contra ELLA. 🔑 Sin
 * factura en la original (Bruno, 15-oct: «se factura lo que paga ese día»), se factura sólo lo COBRADO hoy: si ⛔ se
 * cobró nada, ⛔ hay qué facturar.
 * @param {any} cambio la ficha del cambio (`venta_ficha`) @param {any} original la de la venta original
 */
export function puedeFacturarCambio(cambio, original, { ambiente, facturaOriginal }) {
  if (!cambio) return 'El cambio no existe.'
  if (cambio.tipo !== 'cambio') return 'Eso no es un cambio.'
  if (cambio.estado !== 'confirmada') return 'El cambio está anulado: no se factura.'
  if (!original) return 'No está la venta original del cambio.'
  if (cambio.prueba && ambiente === 'produccion') return 'Cambio de prueba: no se factura.'
  if (!facturaOriginal) return centavos(cambio.total) > 0 ? null : 'La venta original no tiene factura y en el cambio no se cobró nada: no hay qué facturar.'
  if (facturaOriginal.estado !== 'autorizada' || facturaOriginal.ambiente !== ambiente) return 'La factura de la venta original no está autorizada en este modo de ARCA (prueba o real).'
  return null
}

/**
 * El CAMBIO facturado (Bruno, 14-oct): **NC por lo devuelto + factura por lo nuevo**, con la clase y el receptor de
 * la factura de la venta ORIGINAL (la clienta es la misma).
 * - Lo devuelto se acredita al valor que se FACTURÓ: sus importes por `k = total ÷ subtotal` de la original (el
 *   descuento de la forma de pago de ese día). 🔴 Nunca más de lo que a esa factura le queda sin acreditar.
 * - Lo nuevo se factura por lo que se PAGÓ con eso: el crédito que se usó (lo nuevo hasta lo devuelto, también por `k`)
 *   + lo que se cobró hoy (`cambio.total`, ya con el descuento de la forma de pago de hoy). Si lo devuelto vale más,
 *   lo que sobra queda como saldo a favor y ⛔ entra en la factura nueva.
 * Los renglones son las prendas, y lo que va de su suma al total en un renglón aparte (como la factura de una venta).
 * @param {{ cambio: any, original: any, facturaOriginal: { total: any } | null, acreditado?: number, nombres?: Map<string, any> }} x
 * @returns {{ error: string } | { nc: { total: number, renglones: any[] } | null, factura: { total: number, renglones: any[] } | null, k: number }}
 */
export function armarFacturaDelCambio({ cambio, original, facturaOriginal, acreditado = 0, nombres = new Map() }) {
  // Original SIN factura: ⛔ NC (no hay contra qué acreditar); la factura es lo cobrado hoy, con las prendas que se
  // llevó y las que devolvió (en negativo) y lo que va al total en un renglón aparte, para que sumen.
  if (!facturaOriginal) {
    const hoy = centavos(cambio.total)
    return { k: 1, nc: null, factura: hoy > 0 ? { total: pesos2(hoy), renglones: renglonesDeVenta({ lineas: cambio.lineas || [], total: pesos2(hoy) }, nombres) } : null }
  }
  const sub = centavos(original.subtotal), tot = centavos(original.total)
  const k = sub > 0 ? tot / sub : 1
  const lineas = cambio.lineas || []
  const devueltas = lineas.filter((l) => Number(l.cantidad) < 0).map((l) => ({ ...l, cantidad: -Number(l.cantidad), importe: -Number(l.importe) }))
  const nuevas = lineas.filter((l) => Number(l.cantidad) > 0)
  const D = devueltas.reduce((a, l) => a + centavos(l.importe), 0)
  const N = nuevas.reduce((a, l) => a + centavos(l.importe), 0)
  const nc = Math.round(D * k)
  const queda = centavos(facturaOriginal.total) - centavos(acreditado)
  if (nc > queda) return { error: `Lo devuelto ($${pesos2(nc)}) es más de lo que a la factura original le queda sin acreditar ($${pesos2(queda)}).` }
  const factura = Math.round(Math.min(N, D) * k) + centavos(cambio.total)
  return {
    k,
    nc: nc > 0 ? { total: pesos2(nc), renglones: renglonesDeVenta({ lineas: devueltas, total: pesos2(nc) }, nombres) } : null,
    factura: factura > 0 ? { total: pesos2(factura), renglones: renglonesDeVenta({ lineas: nuevas, total: pesos2(factura) }, nombres) } : null,
  }
}

/**
 * La factura VIGENTE de una venta = la última que se le ató (`venta_factura.creada_en`). Con «Facturar a otra empresa» una venta
 * puede tener DOS: la vieja (acreditada entera por su NC) y la nueva. Antes había una sola y daba igual cuál se tomaba.
 * @param {Array<{ tipo: string, factura_id: string, creada_en?: string }>} facturas las de `venta_ficha.facturas` @returns {any}
 */
export function ultimaFacturaAtada(facturas) {
  const fs = (facturas || []).filter((x) => x.tipo === 'factura')
  return fs.reduce((a, x) => (!a || String(x.creada_en ?? '') >= String(a.creada_en ?? '') ? x : a), null)
}

/**
 * «Facturar a otra empresa» (Darío 21-dic: Juan Dotti pidió su factura a otra razón social; también la B a consumidor final que
 * después pide A con su CUIT). Sale la NC de la factura vigente ENTERA y una factura nueva por el MISMO importe al receptor nuevo;
 * la venta, el stock y la cuenta ⛔ se tocan. La factura nueva lleva otra clave (`claveDeRefactura`): la base deja una por clave.
 * @param {string} ventaId el uuid de la venta del motor
 */
export const claveDeRefactura = (ventaId) => `${ventaId}:refactura:${globalThis.crypto.randomUUID()}`

/**
 * Las facturas (A/B, autorizadas) de una venta, con lo que les acreditaron sus NC: cuál sigue VIVA y cuáles quedaron en cero.
 * @param {Array<{ id: string, tipo: any, total: any, estado: string, clase?: string, asociado_id?: string|null }>} filas las de `facturas`
 */
export function vivasYAcreditadas(filas) {
  const esFactura = (t) => Number(t) === CBTE.FACTURA_A || Number(t) === CBTE.FACTURA_B
  const esNC = (t) => Number(t) === CBTE.NC_A || Number(t) === CBTE.NC_B
  const acreditado = new Map()
  for (const f of filas) if (esNC(f.tipo) && f.estado !== 'rechazada' && f.asociado_id) acreditado.set(String(f.asociado_id), (acreditado.get(String(f.asociado_id)) || 0) + centavos(f.total))
  const facturas = filas.filter((f) => esFactura(f.tipo) && f.estado === 'autorizada').map((f) => ({ ...f, acreditado: (acreditado.get(String(f.id)) || 0) / 100 }))
  return {
    vivas: facturas.filter((f) => centavos(f.total) - centavos(f.acreditado) > 0),
    acreditadas: facturas.filter((f) => centavos(f.total) - centavos(f.acreditado) <= 0),
  }
}

/**
 * ¿Se puede «Facturar a otra empresa»? null = sí. `vivas`/`acreditadas` de `vivasYAcreditadas`; `pedida` de `leerFacturar`.
 * Sin factura viva pero con una acreditada entera (la NC salió y la factura nueva no) ⇒ se puede: sale sólo la factura nueva.
 * @param {any} f la fila de `venta_ficha`
 */
export function puedeRefacturar(f, { vivas, acreditadas, pedida }) {
  if (!f) return 'La venta no existe.'
  if (f.origen === 'gn') return 'Es una venta del sistema anterior: se corrige allá.'
  if (f.estado !== 'confirmada') return 'La venta está anulada: va sólo la nota de crédito.'
  if (f.tipo !== 'venta') return 'Un cambio no se pasa a otra empresa: se corrige la venta original.'
  if (vivas.length > 1) return 'La venta tiene más de una factura vigente: se corrige a mano.'
  const [viva] = vivas
  if (!viva && !acreditadas.length) return 'La venta no tiene factura: se factura con «Facturar».'
  if (viva && viva.clase && viva.clase !== 'venta') return 'Esta venta se facturó por partes: se corrige desde la hoja del pedido.'
  if (viva && centavos(viva.acreditado) > 0) return 'La factura ya tiene una nota de crédito de un cambio: se corrige a mano.'
  if (viva && Number(viva.tipo) === pedida.tipo && Number(viva.doc_tipo) === pedida.receptor.docTipo && Number(viva.doc_nro) === Number(pedida.receptor.docNro)) {
    return 'La factura ya está a ese nombre.'
  }
  return null
}
