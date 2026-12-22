/**
 * ERP › Ventas, el PILOTO del diseño aprobado (`~/Documents/erp-monitor/diseno.md`, 18-oct): UNA lista con todas las
 * ventas del motor (Caja, Tienda Nube, mayoristas, cambios) y los pedidos de TN SIN PAGAR, con vistas, resumen arriba,
 * columnas a elección y la ficha al costado. Puro: el handler (`api/_erp-ventas.js`) lee las filas y esto las arma.
 *
 * 🔑 Lo que la base del motor ⛔ tiene todavía, se dice de dónde sale:
 *  - el CLIENTE: ninguna venta del motor trae `cliente_id` (medido 18-oct: 0 de ~950) ⇒ el nombre sale del espejo de GN
 *    (por la venta de GN, o por el número de pedido de TN) y la pantalla dice «de GN». Lo del ERP, si está, manda.
 *  - el ESTADO del pedido de TN: `tn_orden.estado` (la regla `estadoPedido` del motor, contrato §14.1).
 *  - la FACTURA: la del ERP (`venta_factura`) o la de GN (`ventas_factura_gn`, por la venta de GN).
 *  - el SALDO: la parte pagada «a cuenta» (`venta_pago.medio = 'cuenta'`, contrato §15). Cuando A entregue
 *    `pendienteDeVentas` (§16), el servidor lo pasa en `pendiente` y manda sobre esta cuenta.
 */

import { estadoCambioEnvio } from './cambio-envio.core.js'
import { rangoDeMes } from './meses.core.js'
import { alternarColumnaDe, moverColumna, normalizarPrefsDe } from './lista-columnas.core.js'
import { NOMBRE_MEDIO_TN } from './pedidos-tn.core.js'
import { GRACIA_GN_MS } from './corte.core.js'
import { cobroPorDiferencia, estadoConDiferencia, hechosDeDiferencia } from './diferencia.core.js'

/**
 * Cómo se nombra cada origen: sigla de la fila y nombre largo.
 * @type {Record<string, { sigla: string, nombre: string }>}
 */
export const ORIGEN = {
  caja: { sigla: 'CJ', nombre: 'Caja' },
  tn: { sigla: 'Tienda Nube', nombre: 'Tienda Nube' },
  ml: { sigla: 'Mercado Libre', nombre: 'Mercado Libre' },
  mayorista: { sigla: 'MY', nombre: 'Mayorista' },
  manual: { sigla: 'MA', nombre: 'Manual' },
}

const NOMBRE_LINEA = { bdi: 'BDI', zattia: 'Zattia', stunned: 'Stunned' }

/**
 * El chip de estado: [tono, texto]. Ámbar (warning) = alguien tiene que hacer algo · azul/índigo (action/brand) = en
 * curso · verde = cumplido · rojo = anulado · gris = neutro (diseño §1).
 * @type {Record<string, [import('../../components/ui/tokens').Tone, string]>}
 */
export const ESTADO = {
  pedido: ['warning', 'Pedido'],
  a_preparar: ['warning', 'A preparar'],
  en_preparacion: ['action', 'En preparación'],
  listo_retira: ['brand', 'Listo para retirar'],
  listo_envio: ['brand', 'Listo para despachar'],
  // Con la diferencia de un «Cambiar producto» sin cobrar (Bruno 14-dic): el envío espera; el que retira la paga al retirar.
  espera_cobro: ['warning', 'Espera el cobro'],
  cobra_al_retirar: ['warning', 'Se cobra al retirar'],
  // El cambio con envío en curso (Bruno 17-dic): dice lo que FALTA (`estadoCambioEnvio`).
  cambio_envio: ['brand', 'Cambio · Envío pendiente'],
  cambio_forma: ['brand', 'Cambio · Forma de pago pendiente'],
  cambio_cobro: ['brand', 'Cambio · A cobrar'],
  cambio_cobromp: ['brand', 'Cambio · A cobrar · Mercado Pago'],
  cambio_etiqueta: ['brand', 'Cambio · Etiqueta pendiente'],
  cambio_vuelta: ['brand', 'Cambio · Etiqueta de vuelta pendiente'],
  cambio_recibido: ['brand', 'Cambio · A recibir'],
  cambio_orden: ['brand', 'Cambio · A enviar a preparar'],
  cambio_preparado: ['brand', 'Cambio · A preparar'],
  cambio_salio: ['brand', 'Cambio · Lista'],
  // Lo que se retira en el local (Bruno 22-dic); vencido ⛔ se cancela solo: avisa.
  cambio_enlocal: ['brand', 'Cambio · A llevar al local'],
  cambio_retirado: ['brand', 'Cambio · A retirar en el local'],
  cambio_vencido: ['warning', 'Cambio · No lo retiró'],
  // Ya salió y le queda plata a favor: sigue en «Cambios» hasta que se le devuelve o queda de saldo.
  cambio_devolver: ['brand', 'Cambio · A devolver'],
  retirado: ['success', 'Retirada'],
  despachado: ['success', 'Despachada'],
  entregado: ['success', 'Entregada'],
  sin_pedido: ['neutral', 'Sin pedido'],
  pendiente_gn: ['warning', 'Compra pendiente en el sistema anterior'],
  cerrada_gn: ['success', 'Cerrada en el sistema anterior'],
  cancelado: ['danger', 'Cancelado en Tienda Nube'],
  anulada: ['danger', 'Anulada'],
  // §17 (37a): anulada con el paquete armado o ya salido ⇒ la prenda vuelve recién al escanear el desarme.
  a_desarmar: ['warning', 'A desarmar'],
  a_recibir: ['warning', 'A recibir'],
  sin_estado: ['neutral', 'Sin estado de Tienda Nube'],
  // Mercado Libre sin pedido en Logística (las de antes de que el motor la leyera): ⛔ se inventa un estado.
  sin_estado_ml: ['neutral', 'Sin estado de Mercado Libre'],
  cancelado_ml: ['danger', 'Cancelado en Mercado Libre'],
}

/** El chip del cobro: [tono, texto]. @type {Record<string, [import('../../components/ui/tokens').Tone, string]>} */
export const COBRO = {
  cobrada: ['success', 'Cobrada'],
  saldo: ['warning', 'Pendiente'],
  sinpagar: ['warning', 'Sin pagar'],
  devuelta: ['neutral', 'Devuelta'],
  // «Cancelar» de una venta de Tienda Nube con «Devolver la plata» (Bruno 14-dic): hasta que Administración la registra.
  a_devolver: ['warning', 'Pendiente de devolución'],
  // La diferencia a favor de un «Cambiar producto»: todavía ⛔ se eligió si va la plata o queda de saldo.
  a_favor: ['info', 'A devolver'],
}

const pesos = (x) => Math.round(Number(x || 0) * 100) / 100
/** «$ 18.990» como lo escribe la pantalla (sin centavos, como `formatMoney`). */
export const plata = (x) => `$ ${Math.round(Number(x || 0)).toLocaleString('es-AR')}`

/**
 * Los pesos que se le descontaron a un producto de la venta (reporte #45aa8d32, Bruno 19-dic: «se aplico 20% de descuento
 * en la venta y aparece como $20»). 🔴 `descuento` de la línea ⛔ dice lo mismo en todas: la Caja lo guarda en % (`renglones`
 * de `lib/caja/core.core.js`) y la venta a mano del ERP en pesos (`nueva-venta.core.js`). El importe sí es siempre lo que se
 * cobró ⇒ el descuento sale de lista − importe (incluye la rebaja). Un precio redondeado para arriba ⇒ 0, ⛔ negativo.
 * @param {{ cantidad: number, precio: number, importe: number }} l
 */
export function descuentoDeLinea(l) {
  const d = Math.round((Number(l.cantidad) * Number(l.precio) - Number(l.importe)) * 100) / 100
  return d > 0 ? d : 0
}

/** Desde cuántos días un pedido sin pagar se marca como viejo (a cobrar o cancelar ya). */
export const PEDIDO_VIEJO_DIAS = 3

/** La etapa del pedido mayorista en las claves de `ESTADO`: la marca Logística, la última que pasó manda. */
export function etapaDePedido(p) {
  if (!p) return null
  if (p.anulado_en) return null
  if (p.despachado_en) return 'despachado'
  if (p.preparado_en) return 'listo_envio'
  if (p.preparacion_en) return 'en_preparacion'
  return p.a_preparar_en ? 'a_preparar' : 'sin_pedido'
}

/** El estado de Logística (`logistica_pedido.estado`, canal `mercadolibre`) en las claves de `ESTADO`. */
export const ESTADO_LOGISTICA_ML = { pending: 'a_preparar', preparing: 'en_preparacion', ready: 'listo_envio', dispatched: 'despachado', cancelled: 'cancelado_ml' }

/**
 * ¿«Cambiar producto» de esta venta online es un cambio EN EL LOCAL? (Bruno 17-dic, Tablero 2557). La clienta ya tiene el producto
 * (entregada o retirada): el pedido de Tienda Nube ⛔ se toca y se abre la Caja en Cambio con la venta, como una del local.
 * `despachado` ⛔ entra: todavía está en camino.
 */
export const cambiaEnElLocal = (f) => f.kind === 'venta' && f.origen === 'tn' && !f.anulada && (f.estadoKey === 'entregado' || f.estadoKey === 'retirado')

/** El estado de una venta (⛔ de un pedido sin pagar: ése es siempre `pedido`). */
export function estadoDeVenta(r) {
  if (r.estado === 'anulada') return r.vueltaPendiente === 'a_desarmar' || r.vueltaPendiente === 'a_recibir' ? r.vueltaPendiente : 'anulada'
  if (r.origen === 'caja') return 'retirado'
  if (r.origen === 'mayorista') {
    // Desde el corte manda el pedido; la de prueba sigue diciendo lo de Gestión Nube, que es quien la atiende (Bruno, 9-nov).
    if (!r.prueba && r.pedidoEtapa) return r.pedidoEtapa
    if (!r.gnEstado && !r.prueba) return 'sin_pedido'
    return /cerrad/i.test(String(r.gnEstado || '')) ? 'cerrada_gn' : 'pendiente_gn'
  }
  // Mercado Libre: el estado lo da Logística, que la arma como a todas (Bruno, 14-nov). ⛔ el de un pedido de Tienda Nube.
  if (r.origen === 'ml') return ESTADO_LOGISTICA_ML[r.mlEstado] ?? 'sin_estado_ml'
  if (r.origen === 'tn') {
    const e = r.tnEstado
    if (e === 'listo') return r.envioTipo === 'pickup' ? 'listo_retira' : 'listo_envio'
    if (e && ESTADO[e]) return e
    return 'sin_estado'
  }
  return r.tipo === 'cambio' ? 'retirado' : 'sin_estado'
}

/**
 * Lo que la venta todavía debe: `pendiente` del motor si vino (§16, `pendienteDeVentas`); si no, lo pagado «a cuenta».
 * Una anulada ⛔ debe nada (`anularVenta` da vuelta lo que dejó a cuenta).
 */
export function saldoDeVenta(r) {
  if (r.estado === 'anulada') return 0
  if (r.pendiente != null) return pesos(r.pendiente)
  return pesos((r.pagos || []).filter((p) => p.medio === 'cuenta').reduce((a, p) => a + Number(p.monto || 0), 0))
}

/** Quién vendió, como lo lee el equipo (los usuarios técnicos del motor ⛔ se muestran). */
export function vendioDe(usuario) {
  if (!usuario) return '—'
  if (usuario === 'tienda-nube') return 'Tienda Nube'
  if (usuario === 'gn-mayorista') return 'Sistema anterior'
  return usuario
}

/**
 * Nombre del cliente y de dónde salió (`de`: 'erp' · 'gn' · 'tn' · 'falta' · null): el del ERP manda; si no, el del espejo de GN;
 * si no, el de TN (`clienteTn`, pedidos sin pagar: de su ficha desde la sql/059, o EN VIVO si ⛔ la tiene); Caja o mayorista sin nadie = consumidor final.
 */
export function clienteDe(r) {
  const erp = r.cliente && (r.cliente.nombre || r.cliente.doc)
  if (erp) return { nombre: erp, de: 'erp' }
  const gn = String(r.clienteGn || '').trim()
  if (gn && !/^consumidor final$/i.test(gn)) return { nombre: gn, de: 'gn' }
  const tn = String(r.clienteTn || '').trim()
  if (tn) return { nombre: tn, de: 'tn' }
  // Un pedido online SIEMPRE tiene comprador: si el espejo de GN todavía ⛔ lo trajo (llega al otro día), ⛔ es «consumidor final».
  if (r.kind === 'pedido' || r.origen === 'tn' || r.origen === 'ml') return { nombre: 'Sin nombre todavía', de: 'falta' }
  return { nombre: 'Consumidor final', de: null }
}

/**
 * Las ventas de TN que ⛔ tienen nombre de ningún lado (ni el ERP ni el espejo de GN): las de una marca SIN GN detrás (Stunned
 * desde el corte) y las que el espejo todavía ⛔ trajo. Hay que pedirlas a TN EN VIVO, como los pedidos sin pagar (⛔ se guarda).
 * Tope: una lista de un mes entera ⛔ puede esperar cientos de lecturas; van las primeras (las más recientes).
 * @param {Array<{ origen: string, origen_ref?: string | null, cliente?: any, clienteGn?: string | null }>} filas
 * @returns {Array<{ i: number, tienda: string, tnId: string }>}
 */
export function ventasDeTnSinNombre(filas, max = 120) {
  const out = []
  filas.forEach((f, i) => {
    if (f.origen !== 'tn' || out.length >= max) return
    if (f.cliente && (f.cliente.nombre || f.cliente.doc)) return
    const gn = String(f.clienteGn || '').trim()
    if (gn && !/^consumidor final$/i.test(gn)) return
    const [tienda, tnId] = String(f.origen_ref || '').split(':')
    if (tienda && /^\d+$/.test(tnId ?? '')) out.push({ i, tienda, tnId })
  })
  return out
}

/** «Tienda Nube · 21938 · retira», «Caja · Zattia», «Mayorista · BDI». */
export function origenTexto(r) {
  const o = ORIGEN[r.origen]?.nombre ?? r.origen
  const linea = NOMBRE_LINEA[r.linea] ?? r.linea
  if (r.tipo === 'cambio') return `Cambio · ${r.originalNumero != null ? `de la #${r.originalNumero}` : linea}`
  if (r.origen === 'tn') return [o, r.tnNumero, r.envioTipo === 'pickup' ? 'retira' : r.envioTipo === 'ship' ? 'envío' : null].filter(Boolean).join(' · ')
  return `${o} · ${linea}`
}

/**
 * 🔑 La FECHA de la fila es la del PEDIDO, siempre (Bruno, 19-oct): en una venta de TN, cuando entró el pedido (`tn_orden.creada_en`),
 * ⛔ cuando se pagó (`ocurrida_en`: con esa, tres pedidos de días distintos pagados juntos parecían entrar juntos). Sin pedido
 * (Caja, mayorista), la de la venta. El PERÍODO sigue contando por la venta (`ocurrida_en`, lo que lee el servidor).
 */
export function pedidoEn(r) {
  return r.tnCreadaEn && Date.parse(r.tnCreadaEn) < Date.parse(r.ocurridaEn) ? r.tnCreadaEn : r.ocurridaEn
}

/**
 * Una fila de la lista a partir de lo que leyó el servidor. `r.kind`: 'venta' (del motor) o 'pedido' (TN sin pagar).
 * @returns {any} la fila lista para pintar y filtrar (su forma: `FilaVentaLista` de `lib/erp/cliente.ts`).
 */
export function armarFila(r) {
  if (r.kind === 'pedido') {
    const cliente = clienteDe(r)
    const medio = (r.medio && NOMBRE_MEDIO_TN[r.medio]) || r.gateway || null
    return {
      kind: 'pedido', id: `tn:${r.tienda}:${r.tnId}`, numero: null, ref: `Tienda Nube ${r.tnNumero}`, linea: r.tienda, origen: 'tn',
      tipo: 'venta', ocurridaEn: r.creadaEn, pedidoEn: r.creadaEn, cliente: cliente.nombre, clienteDe: cliente.de, total: pesos(r.total), saldo: pesos(r.total),
      // «A preparar» sólo si el motor lo dejó así (interruptor `sin_pagar_a_preparar`, sql/040); el resto sigue siendo `pedido`, como antes.
      estadoKey: r.estado === 'a_preparar' ? 'a_preparar' : 'pedido', cobroKey: 'sinpagar', origenTexto: `Tienda Nube · ${r.tnNumero} · sin pagar${medio ? ` · ${medio}` : ''}`, vendio: 'Tienda Nube',
      factura: null, facturada: false, nota: null, prueba: false, anulada: false, link: r.link ?? null, unidades: r.unidades ?? null,
      // Lo que tenía la pestaña «Pedidos sin pagar» (Bruno, 17-oct: se va adentro de Ventas): hace cuánto, cómo eligió pagar y qué retiene.
      dias: r.dias ?? null, medio, prendas: r.prendas ?? [],
      // Cerrado en TN sin pago (Bruno, 19-oct): sigue en la lista hasta cobrarlo o cancelarlo, pero ⛔ retiene stock.
      entregadoSinCobrar: !!r.entregadoSinCobrar,
      paraCancelar: !!r.paraCancelar,
      // Después del corte, abierto, con el pago anulado y preparado (Bruno 16-nov): la funda está en una bolsa.
      paraDesarmar: !!r.paraDesarmar,
      busca: normal([r.tnNumero, cliente.nombre, ...(r.prendas ?? []).map((x) => x.nombre ?? x.sku ?? '')].join(' ')),
      numeros: numerosDe([r.tnNumero]),
    }
  }
  const cliente = clienteDe(r)
  const estadoKey = estadoDeVenta(r)
  const anulada = r.estado === 'anulada'
  // La diferencia de un «Cambiar producto» (motor sql/105): lo que falta cobrar suma al saldo de la venta; lo que sobró va aparte.
  const dif = !anulada && r.diferencia && Math.abs(r.diferencia.pendiente) > 0.01 ? r.diferencia : null
  const cambioEnvio = !anulada && r.cambioEnvio?.estado !== 'cancelado' && r.cambioEnvio ? r.cambioEnvio : null
  // Del cambio con envío, lo que Administración tiene que devolver: todo lo de uno cancelado, o la diferencia a favor ya pedida.
  const devuelveCambio = (r.cambioEnvio?.aDevolver ?? 0) > 0 || cambioEnvio?.plata?.pendiente_devolucion > 0
  const saldo = pesos(saldoDeVenta(r) + (dif ? Math.max(dif.pendiente, 0) : 0))
  const factura = r.facturaErp || r.facturaGn || null
  return {
    kind: 'venta', id: r.id, numero: Number(r.numero), ref: `#${r.numero}`, linea: r.linea, origen: r.origen, canal: r.canal ?? null, tipo: r.tipo,
    ocurridaEn: r.ocurridaEn, pedidoEn: pedidoEn(r), cliente: cliente.nombre, clienteDe: cliente.de, total: pesos(r.total), saldo,
    estadoKey, estadoVisto: cambioEnvio ? estadoCambioEnvio(cambioEnvio) : estadoConDiferencia(estadoKey, dif?.pendiente), ...(cambioEnvio ? { cambioEnvio } : {}), diferencia: dif ? { pendiente: pesos(dif.pendiente), forma: dif.forma ?? null, pidePlata: !!dif.pide_plata_en } : null,
    ...(r.fueraDelPeriodo ? { fueraDelPeriodo: true } : {}),
    cobroKey: anulada ? (r.aDevolver > 0 || devuelveCambio ? 'a_devolver' : 'devuelta') : cobroPorDiferencia(dif) ?? (devuelveCambio ? 'a_devolver' : saldo > 0 ? 'saldo' : 'cobrada'), origenTexto: origenTexto(r), vendio: vendioDe(r.usuario),
    factura: factura ? { numero: factura, de: r.facturaErp ? 'erp' : 'gn' } : null, facturada: !!factura,
    nota: r.nota ?? null, clienteId: r.clienteId ?? null, entrega: r.entrega ?? null, prueba: !!r.prueba, anulada, tieneCambio: !!r.tieneCambio, link: r.link ?? null, unidades: r.unidades ?? null,
    busca: normal([r.numero, r.tnNumero, r.gnNumero, factura, cliente.nombre, r.nota?.texto, ...codigosDelCambio(r.cambioEnvio)].filter(Boolean).join(' ')),
    numeros: numerosDe([r.numero, r.tnNumero, r.gnNumero, factura]),
  }
}

/** Con qué se busca un cambio con envío: la precarga (Bruno 18-dic), los códigos de seguimiento y su número. */
const codigosDelCambio = (c) => (c ? [c.precarga, c.precarga_vuelta, c.seguimiento, c.seguimiento_vuelta, c.numero && `CB-${c.numero}`] : [])

/**
 * ¿Se busca esta venta en la COPIA de Gestión Nube (número, cliente y factura de GN)? Sólo si es de antes del corte de su
 * línea (+ el día de gracia de `gnSeSaltea`). 📏 9-dic-2026: de las ventas de diciembre NINGUNA encontraba nada ahí (BDI 0 de
 * 171, Zattia 0 de 357) y el cruce era parte de los 0,9-2,3 s de «afuera» en BDI (Bruno: «si dale»). Sin cortes leídos ⇒ sí
 * (más lento, ⛔ se pierde nada).
 * @param {{ origen: string, marca: string, ocurrida_en: string }} v @param {Record<string, string> | null} cortes
 */
export function cruzaConGn(v, cortes) {
  if (v.origen === 'gn' || !cortes) return true
  const c = cortes[v.marca]
  return !c || Date.parse(v.ocurrida_en) < Date.parse(c) + GRACIA_GN_MS
}

/** Un número sin los ceros de adelante: «00012351» y «12351» son el mismo. */
const sinCeros = (n) => n.replace(/^0+(?=\d)/, '')

/**
 * Los números con los que se busca una fila (venta, pedido de Tienda Nube, Gestión Nube, factura): cada tramo de cifras,
 * sin ceros adelante. La factura «00005-00012351» da «5» y «12351».
 */
export function numerosDe(valores) {
  return valores.filter((v) => v != null && v !== '').flatMap((v) => String(v).match(/\d+/g) ?? []).map(sinCeros)
}

/** Minúsculas y sin tildes: el buscador lee «Lucia» y «Lucía» igual. */
export function normal(s) {
  return String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

/**
 * Las vistas: [clave, nombre, predicado]. Se entra filtrado; el número de cada una sale del período elegido.
 * @type {Array<[string, string, (f: any) => boolean]>}
 */
export const VISTAS = [
  ['todas', 'Todas', () => true],
  ['preparar', 'A preparar', (f) => f.estadoKey === 'a_preparar' || f.estadoKey === 'en_preparacion' || f.estadoKey === 'pendiente_gn'],
  ['listas', 'Listas', (f) => f.estadoKey === 'listo_retira' || f.estadoKey === 'listo_envio'],
  // El cambio con envío en curso, sea del mes que sea (Bruno 14-dic, Tablero 2557).
  ['cambios', 'Cambios', (f) => !!f.cambioEnvio],
  ['desarmar', 'A desarmar', (f) => f.estadoKey === 'a_desarmar' || f.estadoKey === 'a_recibir'],
  ['sinpagar', 'Sin pagar', (f) => f.cobroKey === 'sinpagar'],
  ['cancelar', 'Para cancelar', (f) => !!f.paraCancelar],
  ['saldo', 'Pendientes', (f) => f.cobroKey === 'saldo' || f.cobroKey === 'a_favor' || (f.cobroKey === 'a_devolver' && !!f.diferencia)],
  // Lo que Administración tiene que devolver en Tienda Nube (Bruno 14-dic: «ella gestiona las devoluciones»).
  ['devolver', 'Pendiente de devolución', (f) => f.cobroKey === 'a_devolver'],
  // Un cambio ⛔: se factura con la original (NC por lo devuelto + factura por lo nuevo, `facturarCambio`).
  ['sinfactura', 'Sin factura', (f) => f.kind === 'venta' && f.tipo === 'venta' && !f.anulada && !f.facturada],
  ['anuladas', 'Anuladas', (f) => f.anulada],
]

/** Cuántas filas tiene cada vista. */
export function contarVistas(filas) {
  return Object.fromEntries(VISTAS.map(([k, , p]) => [k, filas.filter(p).length]))
}

/**
 * Las filas de la vista, del origen elegido y que lean el texto buscado (número, pedido de TN, cliente, nota).
 * @param {any[]} filas
 * @param {{ vista?: string, q?: string, origenes?: string[] }} f
 */
export function filtrar(filas, { vista = 'todas', q = '', origenes = [] } = {}) {
  const p = (VISTAS.find((v) => v[0] === vista) || VISTAS[0])[2]
  const palabras = normal(q).split(/\s+/).map((w) => w.replace(/^#/, '')).filter(Boolean)
  return filas.filter((f) => p(f) && (!origenes.length || origenes.includes(f.origen)) && palabras.every((w) => leeLaPalabra(f, w)))
}

/**
 * ¿La fila lee esta palabra? 🔑 Bruno 9-dic-2026 («el buscador quedó raro»): por PALABRAS, en cualquier orden («perez juan»
 * encuentra a «Juan Pérez»), y un NÚMERO va entero: «345» trae la #345, ⛔ la #1345 ni la #3450 ni un pedido que lo
 * tenga adentro. El número también encuentra la factura («12351» ⇒ 00005-00012351) y un número suelto de la nota.
 */
function leeLaPalabra(f, w) {
  if (/^\d+$/.test(w)) {
    const n = sinCeros(w)
    return (f.numeros ?? []).includes(n) || (f.busca.match(/\d+/g) ?? []).some((x) => sinCeros(x) === n)
  }
  return f.busca.includes(w)
}

/**
 * Las palabras que se le piden al SERVIDOR, que busca en TODAS las fechas (Bruno 9-dic-2026, «el buscador quedó raro»):
 * lo que no está en el período, el producto de la venta y el DNI / CUIT del cliente. Un número con puntos o guiones
 * (`20-12345678-9`) va sólo con sus cifras y sin ceros adelante; el de una factura (`00005-00012351`), sólo el número del
 * comprobante (`12351`). null si no alcanza (ningún número ni palabra de 3 letras):
 * con «an» se queda en lo cargado.
 * @param {string} q
 * @returns {string[] | null}
 */
export function busquedaDelServidor(q) {
  const palabras = normal(q).split(/\s+/)
    .map((w) => w.replace(/^#/, ''))
    .map((w) => (/\d/.test(w) && /^[\d.\-/]+$/.test(w) ? sinCeros(/^\d{1,5}-\d{1,8}$/.test(w) ? w.split('-')[1] : w.replace(/\D/g, '')) : w.replace(/[%_\\]/g, '')))
    .filter((w) => w.length >= 2 || /^\d+$/.test(w))
  if (!palabras.some((w) => /^\d+$/.test(w) || w.length >= 3)) return null
  return [...new Set(palabras)].slice(0, 6)
}

/**
 * Lo que se ve al buscar: las del período que leen el texto, MÁS las que encontró el servidor (las del período por el
 * producto o el documento, que la fila ⛔ trae; y las de otras fechas, al final). Cada una una sola vez.
 * @param {any[]} locales las del período ya filtradas por el texto
 * @param {any[]} delPeriodo todas las del período (para sumar las que el servidor encontró adentro)
 * @param {{ ids: string[], filas: any[] } | null} servidor
 * @param {string[]} origenes
 */
export function sumarDelServidor(locales, delPeriodo, servidor, origenes = []) {
  if (!servidor) return locales
  const ya = new Set(locales.map((f) => f.id))
  const ids = new Set(servidor.ids)
  const deOrigen = (f) => !origenes.length || origenes.includes(f.origen)
  const adentro = delPeriodo.filter((f) => ids.has(f.id) && !ya.has(f.id) && deOrigen(f))
  for (const f of adentro) ya.add(f.id)
  const afuera = servidor.filas.filter((f) => !ya.has(f.id) && deOrigen(f)).map((f) => ({ ...f, deOtraFecha: true }))
  return [...locales, ...adentro, ...afuera]
}

/**
 * El resumen del filtro, ARRIBA (diseño §3): vendido (lo confirmado; un cambio suma su diferencia), cantidad de ventas
 * (sin cambios ni pedidos sin pagar), ticket promedio y por cobrar (saldo de las ventas + pedidos sin pagar aparte).
 */
export function resumen(filas) {
  const vivas = filas.filter((f) => f.kind === 'venta' && !f.anulada)
  // Una de otro mes que entró por su diferencia (`fueraDelPeriodo`) ⛔ es una venta de este período: sólo cuenta lo que falta cobrar.
  const delPeriodo = vivas.filter((f) => !f.fueraDelPeriodo)
  const vendido = pesos(delPeriodo.reduce((a, f) => a + f.total, 0))
  const ventas = delPeriodo.filter((f) => f.tipo === 'venta').length
  return {
    vendido, ventas, ticket: ventas ? Math.round(vendido / ventas) : 0,
    porCobrar: pesos(vivas.reduce((a, f) => a + f.saldo, 0)),
    sinPagar: pesos(filas.filter((f) => f.kind === 'pedido').reduce((a, f) => a + f.total, 0)),
  }
}

/** Ordena por una columna que ordena. Sin orden: la más nueva arriba. */
export function ordenar(filas, orden) {
  const k = orden?.col
  const dir = orden?.dir === 'asc' ? 1 : -1
  const val = (f) => (k === 'total' ? f.total : k === 'n' ? (f.numero ?? -1) : k === 'c' ? normal(f.cliente) : Date.parse(f.pedidoEn))
  return filas.slice().sort((a, b) => {
    const x = val(a), y = val(b)
    if (!k) return Date.parse(b.pedidoEn) - Date.parse(a.pedidoEn)
    return (x > y ? 1 : x < y ? -1 : 0) * dir
  })
}

/**
 * Las columnas de la lista: clave → [título, ancho de la grilla, ordena, fija]. Las fijas (Nº, Cliente, Total) van
 * siempre; el resto se muestra, se oculta y se reordena desde «Columnas», y queda guardado por usuario.
 * 🔴 Cada ancho lleva su MÍNIMO en px (`ListaTrabajo` › `anchoMinimo`): todas las filas miden igual y las `fr` reparten
 *    lo que sobra igual en todas (con `max-content` la #348 de Zattia, nombre largo, corría la fila: 19-oct). Las de siempre
 *    suman ~1.030 px con el tilde y los íconos: entran en el monitor de Bruno (1333 px) al lado del menú del ERP (216 px);
 *    con 1.200 px el Total quedaba cortado a la derecha (19-oct). Lo que no entra, «…» y el texto entero al pasar el mouse.
 * @type {Record<string, [string, string, boolean, boolean]>}
 */
export const COLUMNAS = {
  n: ['Nº', '56px', true, true],
  h: ['Fecha', '84px', true, false],
  c: ['Cliente', 'minmax(130px, 1.2fr)', true, true],
  o: ['Origen', 'minmax(150px, 1.3fr)', false, false],
  e: ['Estado', '150px', false, false],
  p: ['Cobro', '100px', false, false],
  total: ['Total', '104px', true, true],
  fac: ['Factura', '150px', false, false],
  ven: ['Vendió', '120px', false, false],
  nota: ['Nota', 'minmax(200px, 1.3fr)', false, false],
  linea: ['Marca', '84px', false, false],
}

/** Las de siempre: el orden y cuáles se ven al entrar (o con «Volver a las de siempre»). */
export const COLUMNAS_DE_SIEMPRE = { orden: ['n', 'h', 'c', 'o', 'e', 'p', 'total', 'fac', 'ven', 'nota', 'linea'], visibles: ['n', 'h', 'c', 'o', 'e', 'p', 'total'] }

/**
 * Lo guardado (puede venir viejo, roto o de otra versión) → preferencias válidas: ⛔ columnas que ya no existen, las
 * nuevas al final y ocultas, las fijas siempre visibles.
 * La cuenta es la de todas las listas del ERP (`lista-columnas.core.js`), con las columnas de Ventas.
 * @param {any} raw
 * @returns {import('./lista-columnas.core.js').Prefs}
 */
export const normalizarPrefs = (raw) => normalizarPrefsDe(COLUMNAS, COLUMNAS_DE_SIEMPRE, raw)

/** Muestra u oculta una columna (las fijas ⛔ se ocultan). */
export const alternarColumna = (prefs, col) => alternarColumnaDe(COLUMNAS, prefs, col)

export { moverColumna }

/**
 * Los íconos de la fila (lista de TRABAJO, a la izquierda; diseño §4): $ cobro, lápiz editar, factura.
 * `puede` = lo que el motor ya sabe hacer desde acá (`{ cobrar, editar }`): sin la función, el ícono avisa por qué.
 */
export function accionesDeFila(f, puede = {}) {
  if (f.kind === 'pedido') {
    return {
      cobro: { activo: true, verde: true, label: 'Cobrar' },
      editar: { activo: false, label: 'Pedido sin pagar.' },
      factura: { activo: false, verde: false, label: 'Se factura cuando se pague' },
    }
  }
  const debe = f.saldo > 0
  const dif = f.diferencia
  return {
    cobro: dif
      ? { activo: true, verde: true, label: dif.pendiente > 0 ? `Registrar cobro · ${plata(dif.pendiente)}` : dif.pidePlata ? 'Registrar devolución' : `A devolver · ${plata(-dif.pendiente)}` }
      : debe
      ? { activo: true, verde: true, label: puede.cobrar ? `Registrar cobro · saldo ${plata(f.saldo)}` : 'Registrar cobro (todavía no disponible)' }
      : { activo: true, verde: false, label: f.anulada ? 'Anulada · ver los pagos' : 'Cobrada · ver cobros' },
    editar: f.anulada ? { activo: false, label: 'Anulada: no se edita' } : { activo: true, label: 'Editar' },
    factura: f.facturada
      ? { activo: true, verde: true, label: `Factura ${f.factura.numero}${f.factura.de === 'gn' ? ' (sistema anterior)' : ''}` }
      : { activo: !f.anulada && f.tipo === 'venta', verde: false, label: f.anulada ? 'Anulada: sin factura' : 'Sin factura' },
  }
}

/**
 * El HISTORIAL de una venta: todo lo que le pasó, con quién y cuándo, del más viejo al más nuevo. Sale de lo que la
 * base ya tiene (la venta, sus pagos, su factura, el pedido de TN, sus cambios, la anulación) + las ediciones y notas
 * del motor cuando existan (§16: `historialDe`, `notasDe`). Una edición muestra antes → después.
 * @returns {Array<{ cuando: string, titulo: string, detalle: string, icono: string, tono: string, antes?: string, despues?: string, sale?: string[], entra?: string[] }>}
 */
const NOMBRE_DEPOSITO_PEDIDO = { local: 'Local', deposito: 'Depósito', deposito_minorista: 'Depósito minorista', deposito_mayorista: 'Depósito mayorista' }
const conCantidad = (x) => (Number(x?.cantidad) > 1 ? `${x.nombre} × ${x.cantidad}` : String(x?.nombre ?? ''))

/**
 * Los «Cambiar producto» hechos sobre un PEDIDO de Tienda Nube sin pagar (motor `pedido_cambio`, sql/103): el cambio (lo que salió →
 * lo que entró, Antes → Ahora), el ajuste si fue «Sin stock» y la bonificación. Los usa la ficha del pedido y, nacida la venta, la suya.
 * @param {Array<{ en: string, numero: number|string, motivo: string, usuario: string, sale: any[], entra: any[], total_antes: any, total_despues: any, detalle: any }>} cambios
 * @returns {Array<{ cuando: string, titulo: string, detalle: string, icono: string, tono: string, antes?: string, despues?: string, sale?: string[], entra?: string[] }>}
 */
export function hechosDeCambiosDePedido(cambios) {
  /** @type {Array<{ cuando: string, titulo: string, detalle: string, icono: string, tono: string, antes?: string, despues?: string, sale?: string[], entra?: string[] }>} */
  const h = []
  for (const k of cambios || []) {
    const d = k.detalle || {}
    const sale = (k.sale || []).map(conCantidad).filter(Boolean)
    const entra = (k.entra || []).map(conCantidad).filter(Boolean)
    h.push({ cuando: k.en, titulo: `Producto cambiado · ${k.motivo}`, detalle: [`pedido ${k.numero}`, k.usuario, d.notificar ? 'cliente avisado' : null].filter(Boolean).join(' · '),
      icono: 'cambios', tono: 'brand', antes: k.total_antes == null ? undefined : plata(Number(k.total_antes)), despues: k.total_despues == null ? undefined : plata(Number(k.total_despues)), sale, entra })
    if (d.ajuste) h.push({ cuando: k.en, titulo: `Ajuste de stock · ${NOMBRE_DEPOSITO_PEDIDO[d.ajuste.deposito] ?? d.ajuste.deposito ?? ''}`.trim(), detalle: sale.join(', '), icono: 'deposito', tono: 'warning' })
    if (Number(d.bonificacion) > 0) h.push({ cuando: k.en, titulo: `Bonificación · ${plata(Number(d.bonificacion))}`, detalle: k.usuario || '', icono: 'pesos', tono: 'success' })
  }
  return h
}

/** El historial de un PEDIDO sin pagar (todavía sin venta): entró, cada cambio y sus Alertas de stock, en orden. */
/**
 * @param {{ tn?: { numero: number|string, creadaEn: string } | null, cambiosPedido?: any[], alertasStock?: Array<{ cuando: string, titulo: string, quedan: string|null }> }} [x]
 * @returns {Array<{ cuando: string, titulo: string, detalle: string, icono: string, tono: string, antes?: string, despues?: string, sale?: string[], entra?: string[] }>}
 */
export function historialDePedido({ tn = null, cambiosPedido = [], alertasStock = [] } = {}) {
  /** @type {Array<{ cuando: string, titulo: string, detalle: string, icono: string, tono: string, antes?: string, despues?: string, sale?: string[], entra?: string[] }>} */
  const h = []
  if (tn?.creadaEn) h.push({ cuando: tn.creadaEn, titulo: 'Entró el pedido', detalle: `Tienda Nube · pedido ${tn.numero}`, icono: 'tienda-nube', tono: 'neutral' })
  h.push(...hechosDeCambiosDePedido(cambiosPedido))
  for (const a of alertasStock) h.push({ cuando: a.cuando, titulo: 'Alerta de stock', detalle: [a.titulo, a.quedan].filter(Boolean).join(' · '), icono: 'alertas', tono: 'danger' })
  return h.map((x, i) => ({ x, i })).sort((a, b) => Date.parse(a.x.cuando) - Date.parse(b.x.cuando) || a.i - b.i).map((y) => y.x)
}

/** «16/12 10:50», hora argentina. */
const cuandoDe = (iso) => { const t = new Date(Date.parse(iso) - 3 * 3600_000).toISOString(); return `${t.slice(8, 10)}/${t.slice(5, 7)} ${t.slice(11, 16)}` }

export function historialDeVenta(ficha, extra = {}) {
  const v = ficha.venta
  const h = []
  const o = ORIGEN[v.origen]?.nombre ?? v.origen
  h.push({ cuando: v.ocurridaEn, titulo: v.tipo === 'cambio' ? 'Cambio realizado' : 'Venta realizada', detalle: [o, vendioDe(v.usuario)].join(' · '), icono: 'ventas', tono: 'neutral' })
  if (extra.tn?.creadaEn && extra.tn.creadaEn < v.ocurridaEn) {
    h.push({ cuando: extra.tn.creadaEn, titulo: 'Entró el pedido', detalle: `Tienda Nube · pedido ${extra.tn.numero}`, icono: 'tienda-nube', tono: 'neutral' })
  }
  // Lo que cobró o devolvió la diferencia de un «Cambiar producto» tiene su propio hecho, con SU fecha (`hechosDeDiferencia`).
  const dif = extra.diferencia ?? null
  const deLaDif = new Set((dif?.eventos || []).map((e) => e.venta_pago_id).filter(Boolean))
  for (const p of ficha.pagos || []) {
    if (p.id && deLaDif.has(p.id)) continue
    h.push({ cuando: v.ocurridaEn, titulo: p.medio === 'cuenta' ? `Quedó a cuenta · ${plata(p.monto)}` : `Cobro recibido · ${plata(p.monto)}`, detalle: [p.cuenta, normal(p.medio ?? '') === normal(p.cuenta ?? '') ? null : p.medio].filter(Boolean).join(' · '), icono: 'efectivo', tono: p.medio === 'cuenta' ? 'warning' : 'success' })
  }
  for (const f of extra.facturas || []) {
    h.push({ cuando: f.cuando || v.ocurridaEn, titulo: f.tipo === 'nc' ? `Nota de crédito ${f.numero}` : `Factura ${f.numero}`, detalle: '', icono: 'factura', tono: 'neutral' })
  }
  if (extra.tn?.estado && ESTADO[extra.tn.estado] && extra.tn.actualizadaEn) {
    // Con la diferencia de un cambio sin cobrar, listo ⇒ «Espera el cobro» / «Se cobra al retirar» (Bruno 14-dic).
    const k = estadoConDiferencia(extra.tn.estado === 'listo' ? (extra.tn.envioTipo === 'pickup' ? 'listo_retira' : 'listo_envio') : extra.tn.estado, extra.diferencia?.pendiente)
    h.push({ cuando: extra.tn.actualizadaEn, titulo: (ESTADO[k] || ESTADO.sin_estado)[1], detalle: 'Tienda Nube', icono: 'envios', tono: (ESTADO[k] || ESTADO.sin_estado)[0] })
  }
  if (ficha.original) h.push({ cuando: v.ocurridaEn, titulo: `Es un cambio de la venta #${ficha.original.numero}`, detalle: '', icono: 'cambios', tono: 'brand' })
  for (const c of ficha.cambios || []) {
    h.push({ cuando: c.ocurridaEn, titulo: `Hizo un cambio · #${c.numero}`, detalle: `diferencia ${plata(c.total)}${c.estado === 'anulada' ? ' · anulado' : ''}`, icono: 'cambios', tono: 'brand' })
  }
  for (const e of extra.ediciones || []) {
    h.push({ cuando: e.cuando, titulo: `Editó ${e.campo}`, detalle: e.usuario || '', icono: 'lapiz', tono: 'brand', antes: e.antes ?? '—', despues: e.despues ?? '—' })
  }
  for (const n of extra.notas || []) {
    h.push({ cuando: n.cuando, titulo: n.reemplaza ? 'Cambió la nota' : 'Agregó una nota', detalle: n.de || '', icono: 'nota', tono: 'warning', ...(n.reemplaza ? { antes: n.reemplaza, despues: n.texto } : {}) })
  }
  // Las correcciones (motor sql/036, 088 y 090): la venta ⛔ se edita, la corrección queda aparte con su motivo y quién. La de un
  // PEDIDO mayorista (090) es el cambio del pedido desde el panel, con el MISMO número (Bruno 18-nov).
  const NOMBRE_DEPOSITO_HIST = { local: 'Local', deposito: 'Depósito', deposito_minorista: 'Depósito minorista', deposito_mayorista: 'Depósito mayorista' }
  const TITULO_CORRECCION = { productos: 'Corrigió los productos', pedido: 'Cambió el pedido', precio: 'Corrigió el precio', descuento: 'Corrigió los descuentos', cobro: 'Corrigió el cobro' }
  // Los descuentos (motor sql/129): lo que quedó de cada producto, el de la venta y la forma de pago.
  const textoDescuento = (x) => (x.descuento > 0 ? `${x.descuento}%` : x.rebaja > 0 ? `− ${plata(x.rebaja)}` : 'sin descuento')
  const queDescuento = (d) => [
    ...(d?.lineas || []).map((x) => `${x.sku || `renglón ${x.n}`}: ${textoDescuento(x.despues || {})}`),
    ...(d?.estado ? [d.estado.forma === false ? 'sin el % de la forma de pago' : null, d.estado.venta ? `a la venta ${d.estado.venta.tipo === 'pct' ? `${d.estado.venta.valor}%` : plata(d.estado.venta.valor)}` : null] : []),
  ].filter(Boolean).join(', ')
  for (const k of extra.correcciones?.correcciones || []) {
    const que = k.tipo === 'productos' || k.tipo === 'pedido'
      ? (k.renglones || []).map((r) => `${r.cantidad > 0 ? '+' : '−'}${Math.abs(r.cantidad)} ${r.sku || `producto ${r.product_id}`}`).join(', ')
      : k.tipo === 'descuento' ? queDescuento(k.detalle)
        : (k.lineas || []).map((l) => `renglón ${l.n}: ${plata(l.precio_antes)} → ${plata(l.precio_despues)}`).join(', ')
    const d = k.detalle
    if (k.tipo === 'diferencia') continue
    if (d?.cambio_tn) {
      // «Cambiar producto» de Tienda Nube (Bruno 13-dic; maqueta v6.6): el cambio, el ajuste si fue «Sin stock», la bonificación y la
      // diferencia con su forma de pago, cada uno con su ícono.
      // Lo que salió (tachado) → lo que entró, con su nombre y variante (la maqueta: chips rojo y verde).
      const nombreDe = (r) => {
        const l = (ficha.lineas || []).find((x) => String(x.producto) === String(r.product_id) && String(x.talle) === String(r.size_id))
        const t = [l?.nombre, l?.talleNombre].filter(Boolean).join(' · ') || r.sku || `producto ${r.product_id}`
        return Math.abs(r.cantidad) > 1 ? `${t} × ${Math.abs(r.cantidad)}` : t
      }
      const sale = (k.renglones || []).filter((r) => r.cantidad < 0).map(nombreDe)
      const entra = (k.renglones || []).filter((r) => r.cantidad > 0).map(nombreDe)
      h.push({ cuando: k.creada_en, titulo: d.ml ? k.motivo : `Producto cambiado · ${k.motivo}`, detalle: [d.ml?.vuelta === 'a_recibir' ? 'el paquete ya había salido' : d.ml?.vuelta === 'a_desarmar' ? 'estaba empaquetado' : null, d.pedido ? `pedido ${d.pedido}` : null, k.usuario, d.notificar ? 'cliente avisado' : null].filter(Boolean).join(' · '), icono: 'cambios', tono: 'brand', antes: plata(k.total_antes), despues: plata(k.total_despues), sale, entra })
      const salen = (k.renglones || []).filter((r) => r.cantidad < 0)
      if (d.sin_stock && salen.length) h.push({ cuando: k.creada_en, titulo: `Ajuste de stock · ${NOMBRE_DEPOSITO_HIST[v.deposito] ?? v.deposito ?? ''}`.trim(), detalle: salen.map((r) => `−${Math.abs(r.cantidad)} ${r.sku || `producto ${r.product_id}`}`).join(', '), icono: 'deposito', tono: 'warning' })
      if (d.bonificacion > 0) h.push({ cuando: k.creada_en, titulo: `Bonificación · ${plata(d.bonificacion)}`, detalle: k.usuario || '', icono: 'pesos', tono: 'success' })
      const dif = Math.round((k.total_despues - k.total_antes) * 100) / 100
      if (dif > 0.01) h.push({ cuando: k.creada_en, titulo: `A cobrar · ${plata(dif)}`, detalle: d.forma ? `${d.forma}${d.porcentaje ? ` −${d.porcentaje}%` : ''}` : '', icono: 'efectivo', tono: 'warning' })
      if (dif < -0.01) h.push({ cuando: k.creada_en, titulo: `A devolver · ${plata(-dif)}`, detalle: '', icono: 'efectivo', tono: 'neutral' })
      continue
    }
    h.push({ cuando: k.creada_en, titulo: TITULO_CORRECCION[k.tipo] || TITULO_CORRECCION.precio, detalle: [que, `«${k.motivo}»`, k.usuario].filter(Boolean).join(' · '), icono: 'lapiz', tono: 'brand', antes: plata(k.total_antes), despues: plata(k.total_despues) })
  }
  h.push(...hechosDeDiferencia({ eventos: dif?.eventos, correcciones: extra.correcciones?.correcciones, plata, cuando: cuandoDe }))
  // Lo que se cambió cuando todavía era PEDIDO (motor sql/103, Bruno 13-dic: «que se siga viendo el historial completo»).
  h.push(...hechosDeCambiosDePedido(extra.cambiosPedido || []))
  // La «Alerta de stock» que abrió un cambio «Sin stock» de este pedido (vive en Alertas; `extraDeVenta` la trae).
  for (const a of extra.alertasStock || []) {
    h.push({ cuando: a.cuando, titulo: 'Alerta de stock', detalle: [a.titulo, a.quedan].filter(Boolean).join(' · '), icono: 'alertas', tono: 'danger' })
  }
  if (ficha.anulacion) h.push({ cuando: ficha.anulacion.anuladaEn, titulo: 'Anulada', detalle: `${ficha.anulacion.usuario} · «${ficha.anulacion.motivo}»`, icono: 'anular', tono: 'danger' })
  // §17: la plata que se devolvió (o el saldo que quedó) y el desarme, cada uno en su fecha.
  // 🔑 «Cancelar» de una venta de Tienda Nube (Bruno 14-dic): la plata la devuelve Administración en TN ⇒ hasta que la registra es
  // «Pendiente de devolución», ⛔ «Se devolvieron» («me da miedo que por haber cancelado piensen que esta devuelto»).
  const pend = ficha.devolucion?.pendiente ?? null
  for (const d of ficha.devolucion?.devoluciones || []) {
    if (pend && d.forma === 'plata') {
      h.push({ cuando: d.en, titulo: `Pendiente de devolución · ${plata(pend.monto)}`, detalle: [pend.medio, 'la devuelve y la registra Administración'].filter(Boolean).join(' · '), icono: 'reloj', tono: 'warning' })
      if (pend.registradaEn) h.push({ cuando: pend.registradaEn, titulo: `Se devolvieron ${plata(pend.monto)}`, detalle: [pend.medio, pend.registradaPor].filter(Boolean).join(' · '), icono: 'anular', tono: 'danger' })
      continue
    }
    h.push({ cuando: d.en, titulo: d.forma === 'saldo' ? `Quedó ${plata(d.monto)} de saldo a favor` : `Se devolvieron ${plata(d.monto)}`, detalle: [d.forma === 'saldo' ? '' : d.cuenta ?? d.medio, d.usuario].filter(Boolean).join(' · '), icono: 'anular', tono: 'danger' })
  }
  if (ficha.devolucion?.volvio) {
    h.push({ cuando: ficha.devolucion.volvio.en, titulo: ficha.anulacion?.vuelta === 'a_recibir' ? 'Se recibieron los productos' : 'Se desarmó el paquete', detalle: `${ficha.devolucion.volvio.usuario} · volvieron al stock`, icono: 'envios', tono: 'success' })
  }
  return h.map((x, i) => ({ x, i })).sort((a, b) => Date.parse(a.x.cuando) - Date.parse(b.x.cuando) || a.i - b.i).map((y) => y.x)
}

/** El rango del período: 'mes' (este mes), 'anterior', '7d', '30d' o un mes de antes (`m:AAAA-MM`, `meses.core.js`). Días argentinos (YYYY-MM-DD). */
export function rangoDePeriodo(periodo, hoy) {
  const delMes = rangoDeMes(periodo, hoy)
  if (delMes) return delMes
  const [a, m] = hoy.split('-').map(Number)
  const dia = (d) => d.toISOString().slice(0, 10)
  const atras = (n) => dia(new Date(Date.parse(`${hoy}T12:00:00Z`) - n * 86_400_000))
  if (periodo === 'anterior') {
    const ini = new Date(Date.UTC(a, m - 2, 1)), fin = new Date(Date.UTC(a, m - 1, 0))
    return { desde: dia(ini), hasta: dia(fin) }
  }
  if (periodo === '7d') return { desde: atras(6), hasta: hoy }
  if (periodo === '30d') return { desde: atras(29), hasta: hoy }
  return { desde: `${hoy.slice(0, 7)}-01`, hasta: hoy }
}

/**
 * 🔑 Bruno 9-dic-2026: la lista entra SIN filtro de fecha («la vista general de ventas sin filtro»). «Todas las fechas» lee
 * el mes (el resumen de arriba sigue siendo del mes) y detrás las anteriores, de a `TANDA_ANTERIORES`, hasta ver al menos esas.
 */
export const TANDA_ANTERIORES = 300
/** @type {Array<[string, string]>} */
export const PERIODOS = [['mes', 'Este mes'], ['anterior', 'El mes pasado'], ['7d', 'Últimos 7 días'], ['30d', 'Últimos 30 días']]
/** Los de la lista de Ventas: «Todas las fechas» primero (Por producto ⛔ la tiene: suma un período). @type {Array<[string, string]>} */
export const PERIODOS_VENTAS = [['todas', 'Todas las fechas'], ...PERIODOS]

/**
 * Lo vendido por día, de `desde` a `hasta` (inclusive): las mismas ventas que cuenta `resumen` (vivas, ⛔ pedidos sin pagar).
 * @param {Array<{ kind: string, anulada: boolean, total: number, pedidoEn: string }>} filas
 * @param {(iso: string) => string} diaDe el día argentino de una fecha
 */
export function vendidoPorDia(filas, desde, hasta, diaDe) {
  const suma = new Map()
  for (const f of filas) {
    if (f.kind !== 'venta' || f.anulada || f.fueraDelPeriodo) continue
    const d = diaDe(f.pedidoEn)
    suma.set(d, (suma.get(d) ?? 0) + f.total)
  }
  const dias = []
  for (let t = Date.parse(`${desde}T12:00:00Z`), fin = Date.parse(`${hasta}T12:00:00Z`); t <= fin; t += 86_400_000) {
    const dia = new Date(t).toISOString().slice(0, 10)
    dias.push({ dia, vendido: pesos(suma.get(dia) ?? 0) })
  }
  return dias
}

/** El mes pasado hasta el mismo día que hoy (si el mes pasado es más corto, hasta su último día). */
export function mismoTramoDelMesPasado(hoy) {
  const [a, m, d] = hoy.split('-').map(Number)
  const ultimo = new Date(Date.UTC(a, m - 1, 0)).getUTCDate()
  const dia = (x) => x.toISOString().slice(0, 10)
  return { desde: dia(new Date(Date.UTC(a, m - 2, 1))), hasta: dia(new Date(Date.UTC(a, m - 2, Math.min(d, ultimo)))) }
}

/** Cuánto cambió, en % entero. `null` si antes no hubo nada con qué comparar. */
export const variacion = (ahora, antes) => (antes > 0 ? Math.round(((ahora - antes) / antes) * 100) : null)
