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
