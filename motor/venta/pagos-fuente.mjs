/**
 * De dónde se leen los pagos de una venta: `venta_pago_vigente` (sql/042: el pago con su última corrección de medio) o, en
 * una base que ⛔ tiene la 042, `venta_pago` como siempre. Así el código se puede desplegar antes que la migración.
 */
export async function fuentePagos(db) {
  const { rows: [r] } = await db.query(`select to_regclass('venta_pago_vigente') is not null as hay`)
  return r.hay ? 'venta_pago_vigente' : 'venta_pago'
}

/**
 * La plata de los cambios con envío que todavía ⛔ son una venta (sql/107): Cobros, la facturación y las comisiones la suman aparte. ¿Está la
 * vista en esta base?
 */
export async function hayPlataDeCambios(db) {
  const { rows: [r] } = await db.query(`select to_regclass('cambio_envio_plata') is not null as hay`)
  return r.hay === true
}

/** Con qué nombre queda en el historial de la tarjeta lo pagado desde un cambio con envío: esto + el renglón del cobro. */
export const REF_GIFT = 'cambio-envio:'
/** Lo pagado con gift card vuelve a la tarjeta. Aparte: al ANULAR la venta el saldo ya lo da vuelta `anularVenta`, la tarjeta ⛔. Repetible. */
export async function soltarGift(db, { cambio_id, usuario }) {
  for (const x of (await db.query(`select id::text from cambio_envio_pago where cambio_id = $1 and que = 'cobro' and medio = 'gift'`, [cambio_id])).rows) {
    await db.query('select cambio_envio_gift_volver($1, $2)', [REF_GIFT + x.id, usuario])
  }
}
