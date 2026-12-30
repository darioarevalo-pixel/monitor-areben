/**
 * El ESTADO DE PAGO de un pedido de Tienda Nube: UNA regla para el motor y para el monitor. Puro.
 *
 * 🔑 Bruno, 15-oct (❓ c): `authorized` es PAGADO (la venta nace ahí), ⛔ «sin pagar». Antes la pantalla del monitor
 * «Pedidos sin pagar» tenía su propia lista (`pending` + `authorized`) y contaba como sin pagar lo que el motor ya
 * registraba como venta. Vive en `lib/venta` porque es lo que el monitor trae con `traer-motor`; `lib/tn` lo
 * re-exporta.
 */

/**
 * 🔑 Bruno, 3-nov: a los 15 días de creado, el pedido sin pagar se avisa «para cancelar». Se cancela a mano en TN: el ERP
 * ⛔ escribe ahí, y el pedido sigue reteniendo hasta que lo cancelen.
 */
export const DIAS_PARA_CANCELAR = 15

export const PAGADA = new Set(['paid', 'partially_paid', 'authorized'])
export const DEVUELTA = new Set(['refunded', 'voided', 'partially_refunded'])
/**
 * 🔑 Lo que ANULA la venta: devuelto ENTERO o anulado. «Devuelto parcialmente» ⛔ (Bruno 12-dic, punto 3 del doc de Darío
 * «Pedidos BDI»: las ventas 33799 y 33727 se anularon enteras por una devolución de una parte). La venta queda entera y sale en
 * ERP › Ventas › Cobros › Para revisar hasta que alguien diga qué producto volvió y por qué. TN sólo informa el estado: ⛔ el monto
 * ni el producto. ⛔ Cambia el resto de `DEVUELTA` (reserva, Para desarmar, Logística): eso es el punto 4, sin decidir.
 */
export const ANULA_VENTA = new Set(['refunded', 'voided'])
/**
 * 🔑 DEVUELTO EN PARTE (Bruno 29-dic, Zattia #7914): el pedido SIGUE — reserva, Logística lo ve pagado y se entrega. Sólo lo devuelto
 * ENTERO o anulado (`ANULA_VENTA`) lo da por caído. ⛔ Es «sin pagar» (⛔ se cobra de nuevo) ni hace nacer una venta.
 */
export const devueltoEnParte = (o) => o.payment_status === 'partially_refunded'

/** ¿Es venta para el motor? La condición de `planVentasTN` (un pedido pagado sin `pagada_en` ⛔ es venta todavía). */
export const esVentaTN = (o) => PAGADA.has(o.payment_status) && !!o.pagada_en

/**
 * 🔑 Bruno, 16-nov (escrito): **la funda de un pedido web DESPUÉS del corte se mueve por el ARMADO, ⛔ por el pago.**
 *   «Pedido armado descuenta el físico; pedido que entra aumenta reservado, pero si no está armado no descuenta el físico;
 *   pedido que se cancela no aumenta el físico hasta que se desarme» (el disponible sí sube: la unidad está en una bolsa).
 * Armado = el estado de envío de TN que mueve Logística (`envio_estado`, `envioEstado` de `lib/tn/orden.mjs`). Lo que ya se
 * despachó o entregó también salió del estante. Lo de ANTES del corte sigue como estaba (pre-corte va por ajuste).
 */
export const ARMADO = new Set(['PACKED', 'READY_FOR_PICKUP'])
export const SALIO_DEL_ESTANTE = new Set([...ARMADO, 'DISPATCHED', 'DELIVERED'])
const envio = (o) => String(o.envio_estado ?? '').toUpperCase()

/** ¿Salió del estante? Armado, despachado o entregado (TN ⛔ lo vuelve atrás al cancelar: eso lo dice el desarme). */
export const salioDelEstanteTN = (o) => SALIO_DEL_ESTANTE.has(envio(o))

/**
 * ¿El pedido es de DESPUÉS del corte de su tienda? `corte` es OBLIGATORIO: el ISO de `erp_corte` de la tienda, o `null` si
 * todavía ⛔ cortó. Sin decirlo, TIRA (⛔ se elige callado una regla u otra).
 */
export function despuesDelCorteTN(o, corte) {
  if (corte === undefined) throw new Error('falta el corte de la tienda (null = todavía no cortó)')
  return corte != null && Date.parse(o.creada_en) > Date.parse(corte)
}

/** Los estados de un pedido de LOGÍSTICA que dicen que el pedido entero ya salió del estante (Bruno 9-dic). */
export const LOGISTICA_ARMADO = new Set(['ready', 'dispatched'])

/**
 * ¿Retiene stock (RESERVADO, lo que se le resta al libro)? `open` (⛔ cancelado ni archivado), ⛔ devuelto, y:
 *  - después del corte: ⛔ salió del estante (sin armar, pagado o no; armado ya ⛔ está en el libro);
 *  - antes del corte: todavía ⛔ es venta (la venta ya bajó el libro al pagar).
 * @param {{ corte: string | null }} op
 */
export function esReservaTN(o, { corte } = {}) {
  const post = despuesDelCorteTN(o, corte)
  // Antes del corte, devuelto en parte ya bajó el libro al pagar: ⛔ se vuelve a apartar.
  if (o.status !== 'open' || (post ? ANULA_VENTA : DEVUELTA).has(o.payment_status)) return false
  return post ? !salioDelEstanteTN(o) : !esVentaTN(o)
}

/**
 * «PARA DESARMAR»: después del corte, ABIERTO, con el pago anulado o devuelto y ARMADO. La funda está en una bolsa y ⛔ en el
 * estante: queda apartada hasta que se desarme (Logística, o TN vuelve a sin armar) o se cancele.
 */
export const esParaDesarmarTN = (o, { corte } = {}) => despuesDelCorteTN(o, corte) && o.status === 'open' && ANULA_VENTA.has(o.payment_status) && ARMADO.has(envio(o))

/**
 * ¿La funda tiene que estar FUERA del estante (en el libro)? Después del corte, salió del estante y ⛔ se desarmó ni volvió
 * (`desarmado`: Logística publicó el desarme, o la vuelta de la venta anulada ya se confirmó). Lo usa el conciliador
 * (`lib/tn/armado.mjs`), que escribe en el libro la diferencia.
 */
export const fueraDelEstanteTN = (o, { corte, desarmado } = {}) => despuesDelCorteTN(o, corte) && salioDelEstanteTN(o) && !desarmado

/**
 * ¿EN BOLSAS? Cancelado, después del corte, ⛔ despachado ni entregado (eso vuelve «a recibir»). Las unidades son las que el
 * libro del pedido tiene FUERA del estante (`tn_pedido_libro` negativo): las armadas en TN o las ESCANEADAS en Logística (Bruno
 * 9-dic), todavía sin desarmar. ⛔ suman al físico hasta que se desarme, pero SÍ al disponible (Bruno 16-nov: favorece el conteo).
 */
export const esEnBolsasTN = (o, { corte } = {}) => despuesDelCorteTN(o, corte) && o.status === 'cancelled' && !['DISPATCHED', 'DELIVERED'].includes(envio(o))

/**
 * Las unidades de UNA variante que siguen en el paquete de un pedido cancelado: lo que su libro tiene fuera del estante
 * (`neto` de `tn_pedido_libro`, negativo = fuera) MENOS lo que ya se resolvió en ERP › Stock › «Pedidos cancelados»
 * (`resuelto`, una fila de `tn_paquete_resuelto`, motor sql/098): desempaquetado (vuelve al Físico) o no encontrado (deja de
 * contarse). Bruno 11-dic. Puro. @param {number} neto @param {{ cantidad: number } | null | undefined} resuelto
 */
export const enPaqueteTN = (neto, resuelto) => Math.max(0, -Number(neto || 0) - (resuelto ? Number(resuelto.cantidad || 0) : 0))

/**
 * Lo que un pedido de DESPUÉS del corte sigue reservando: lo que lleva MENOS lo que ya salió del estante (Bruno 9-dic: el
 * escaneo de Logística también saca del estante, renglón por renglón). `piezas`: 'pid:sid' → unidades del pedido · `fuera`:
 * 'pid:sid' → el libro del pedido (`tn_pedido_libro`, negativo = fuera del estante). Puro. @returns {Map<string, number>}
 */
export function reservaSinLoArmado(piezas, fuera) {
  const m = new Map()
  for (const [k, n] of piezas) {
    const resto = n - Math.max(0, -Number(fuera?.get(k) ?? 0))
    if (resto > 0) m.set(k, resto)
  }
  return m
}

/**
 * 🔴 Un pedido con estado PAGADO ⛔ vence nunca, aunque le falte `pagada_en` (y por eso todavía ⛔ sea venta):
 * cancelarlo sería cancelar una venta cobrada. Medido 15-oct (seco en prod): BDI 84 «vencidas», casi todas `paid`.
 */
export const puedeVencer = (o) => !PAGADA.has(o.payment_status)

/**
 * ¿Está SIN PAGAR? Abierto, ⛔ devuelto y sin estado pagado: lo que hay que cobrar o soltar (la pantalla del monitor, y lo
 * que vence). ⛔ depende del corte ni del armado: un sin pagar ARMADO (efectivo) igual hay que cobrarlo. Un pagado sin
 * `pagada_en` ⛔ está sin pagar: le falta la fecha, ⛔ la plata.
 */
export const esSinPagarTN = (o) => o.status === 'open' && !DEVUELTA.has(o.payment_status) && !PAGADA.has(o.payment_status)

/**
 * ¿ENTREGADO SIN COBRAR? Cerrado en TN (`closed`: entregado o archivado) sin estado pagado ni devuelto. 🔑 Bruno, 19-oct:
 * sigue en «Sin pagar», con el aviso «entregado sin cobrar», hasta que se cobre o se cancele. Medido 19-oct: 6 (BDI
 * 21745/21865/21870, Zattia 7197/7206/7268), todos «Efectivo» de retiro: cobrados en el local sin marcar pagado en TN.
 * ⛔ retiene stock (la prenda ya se fue) ni vence: ⛔ es reserva, sólo falta cobrarlo o cancelarlo.
 */
export const esEntregadoSinCobrarTN = (o) => o.status === 'closed' && !PAGADA.has(o.payment_status) && !DEVUELTA.has(o.payment_status)

/** Lo que va en «Sin pagar» de la pantalla: lo sin pagar que retiene + lo entregado sin cobrar. */
export const esPorCobrarTN = (o) => esSinPagarTN(o) || esEntregadoSinCobrarTN(o)

/** El `grupo` de los movimientos del libro que escribe el armado de un pedido de TN (`lib/tn/armado.mjs`, `lib/stock/sin-stock.mjs`). */
export const grupoTN = (tienda, tnId) => `tn:${tienda}:${tnId}`
