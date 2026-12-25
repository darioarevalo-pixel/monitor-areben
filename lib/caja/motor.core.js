/**
 * La venta de la Caja, anotada TAMBIÉN en el motor (la venta propia del ERP, `motor/venta/`). 🔑 Bruno,
 * 14-oct, opción (a): después del ERP GN desaparece ⇒ la Caja vende al motor sí o sí; mientras conviven,
 * vende a GN como siempre y ADEMÁS al motor con `prueba: true` (se guarda entera y ⛔ mueve el libro: el
 * libro todavía cuenta las ventas de la Caja desde `caja_venta`, ver `contrato-venta.md` «Al cortar GN»).
 *
 * 🔴 El motor ⛔ frena a la cajera: si falla, la venta en GN sale igual y se anota el error en el log. La
 * que quedó afuera la sube el repaso (`pendientesDelMotor`) en la próxima vuelta del POS.
 *
 * Se anota la venta YA EN GN (`en_gn`): una que espera la transferencia ⛔ es venta todavía, y una con error
 * de GN se puede cancelar. Al cortar GN el momento pasa a ser el cobro.
 *
 * JS plano (sin red ni base): lo importa `api/_caja-motor.js`, que corre en Node sin el compilador de Next.
 */

import { detalleDeConjuntos } from './conjuntos.core.js';

/** Cuántos días para atrás mira el repaso: lo de más atrás que siga afuera es un error que hay que leer. */
export const DIAS_REPASO = 3;
/** Cuántas sube el repaso por vuelta (el techo de la función es 30 s y comparte la vuelta con GN). */
export const REPASO_POR_VUELTA = 20;

/** Las columnas de `caja_venta` que necesita `entradaDelMotor`. */
export const COLUMNAS_MOTOR = 'id, store, estado, renglones, pagos, subtotal, total, paga_con, usuario, creada_en, en_gn_en, gn_sale_id, gn_number, mp_pago_id';

/**
 * La entrada de `registrarVenta` (contrato §1) desde una fila de `caja_venta`: las líneas y los pagos
 * son los que la Caja ya guardó (la forma de `Fila` y `Pago`), ⛔ se rearman. La clave es `caja_venta.id`,
 * el mismo uuid que el `integration_id` de GN ⇒ anotarla dos veces devuelve la misma venta.
 * @param {any} v la fila de `caja_venta`
 */
export function entradaDelMotor(v) {
  const n = (x) => Number(x || 0);
  const conjuntos = detalleDeConjuntos(v.renglones);
  return {
    origen: 'caja',
    origen_ref: String(v.id),
    marca: String(v.store),
    canal: 'local',
    // El depósito del ERP: el del TURNO de la venta (lo agrega `api/_caja.js`; el evento descuenta del Evento). Sin nada, el local.
    deposito: v.deposito === 'evento' ? 'evento' : 'local',
    usuario: (v.usuario && String(v.usuario).trim()) || 'caja',
    prueba: true,
    ocurrida_en: v.creada_en,
    lineas: (v.renglones || []).map((r) => ({
      product_id: Number(r.product_id), size_id: Number(r.size_id), cantidad: Number(r.cantidad),
      precio: n(r.precio), descuento: n(r.descuento), rebaja: n(r.rebaja), importe: n(r.importe),
      ...(r.sku ? { sku: String(r.sku) } : {}),
    })),
    pagos: (v.pagos || []).map((p) => ({
      cuenta: Number(p.cuenta), base: n(p.base ?? p.monto), porcentaje: n(p.porcentaje), descuento: n(p.descuento), redondeo: n(p.redondeo), monto: n(p.monto),
    })),
    subtotal: n(v.subtotal),
    total: n(v.total),
    detalle: {
      gn_sale_id: v.gn_sale_id ?? null, gn_number: v.gn_number ?? null,
      // Las bikinis (`conjuntos.core.js`): qué renglones forman cada una. El ticket, la factura y el cambio las leen de acá.
      ...(conjuntos.length ? { conjuntos } : {}),
      ...(v.paga_con != null ? { paga_con: Number(v.paga_con) } : {}),
      // Zattia y Stunned juntas (25-dic): el pago de Mercado Pago es uno y lo tiene la primera venta; la segunda lo trae en `a_mano.junta`.
      ...(v.mp_pago_id || v.a_mano?.junta?.mp_pago_id ? { mp_pago_id: String(v.mp_pago_id || v.a_mano.junta.mp_pago_id) } : {}),
      // «Publicidad» (Bruno, 25-nov): el descuento con nombre —la persona, lo que tenía, lo que usó y lo que sobra— (`lib/caja/publicidad.core.js`).
      ...(v.a_mano && v.a_mano.publicidad ? { publicidad: v.a_mano.publicidad } : {}),
      // La venta en $0 (Bruno 21-dic, `cero.core.js`): el motivo y quién la autorizó con su PIN.
      ...(v.a_mano && v.a_mano.cero ? { en_cero: v.a_mano.cero } : {}),
    },
  };
}

/**
 * 🎯 Bruno, 10-nov: «ERP sin CG; GN igual». «Transferencia CG» (Caja Gerencia: la plata que entra a una cuenta de Darío o de
 * Bruno) es una cuenta de GN que el POS pone SOLO (`transferenciaPorMp`, `transferenciaFija`, `titulares`). En el ERP adónde fue
 * la plata lo dice la CUENTA REAL (la ruta del medio, ⛔ la cuenta de cobro) ⇒ ahí va una sola «Transferencia»: la de Areben
 * (`titulares.areben`). Devuelve las cuentas de GN de transferencia que ⛔ son ésa, y la que las reemplaza. Sin reglas o sin
 * `titulares.areben` ⇒ nada que traducir (la venta va como antes). La feria (`transferencia.feria`) ⛔ se toca: es otra cuenta.
 * @param {any} reglas `caja_config.reglas` de la tienda, o null si ⛔ se pudieron leer
 * @returns {{ normal: number, cg: Set<number> } | null}
 */
export function cajaGerencia(reglas) {
  const tit = (reglas && reglas.titulares) || {};
  const normal = Number(tit.areben);
  if (!Number.isInteger(normal) || normal <= 0) return null;
  const opciones = (reglas.medios && reglas.medios.transferencia && reglas.medios.transferencia.opciones) || [];
  const cg = new Set([...opciones, reglas.transferenciaFija, tit.dario, tit.bruno]
    .map(Number).filter((n) => Number.isInteger(n) && n > 0 && n !== normal));
  return { normal, cg };
}

/**
 * Los pagos como entran al ERP: «Transferencia CG» ⇒ la «Transferencia» de Areben (`cajaGerencia`). La usan la venta de la Caja
 * (`entradaDelMotorErp`) y el CAMBIO (`cambiarVentaPropia`): el cambio ⛔ la traducía y en Stunned, con CG apagada, el motor contestaba
 * `CUENTA_DESCONOCIDA` con la transferencia YA adentro (Stunned #172, 23-dic).
 * @template {{ cuenta: any }} P @param {P[]} pagos @param {any} reglas @returns {P[]}
 */
export function pagosSinCajaGerencia(pagos, reglas) {
  const cg = cajaGerencia(reglas);
  return cg ? pagos.map((p) => (cg.cg.has(p.cuenta) ? { ...p, cuenta: cg.normal } : p)) : pagos;
}

/**
 * La venta de una línea que ya está en el ERP (`erp_corte`; Bruno, 26-oct: ⛔ vuelta a GN): la misma forma de
 * `entradaDelMotor` pero de la MARCA de su línea (`stunned` vive en la base de Zattia) y REAL (`prueba: false`, mueve el
 * libro): va al ERP ⇔ su línea cortó. ⛔ lleva datos de GN.
 * 🔑 `reglas` OBLIGATORIO (null = ⛔ se pudieron leer): el pago a «Transferencia CG» entra al ERP como la «Transferencia» de
 * Areben (`cajaGerencia`). `caja_venta.pagos` ⛔ cambia: la fila guarda lo que cobró el POS.
 * @param {any} v la fila de `caja_venta` @param {{ marca: string, reglas: any }} o
 */
export function entradaDelMotorErp(v, o) {
  const { marca } = o || {};
  if (!marca) throw new Error('entradaDelMotorErp: falta la marca de la línea.');
  if (!o || !('reglas' in o)) throw new Error('entradaDelMotorErp: faltan las reglas de la caja (null si no se pudieron leer).');
  const base = entradaDelMotor(v);
  const { gn_sale_id, gn_number, ...detalle } = base.detalle;
  const pagos = pagosSinCajaGerencia(base.pagos, o.reglas);
  // El PIN de la encargada lo verificó `confirmar` y lo guardó en el `payload` (⛔ viene del navegador): el motor anota qué contar.
  const autoriza = v.payload?.autoriza;
  // 💳 Pagó con saldo a favor (18-dic): la clienta va por DNI (el motor la busca; el nombre sólo si ⛔ estuviera) y el pago, con
  // `CUENTA_SALDO`, que `registrarEnErp` traduce a la cuenta «Saldo a favor» del motor (⛔ tiene número).
  const saldo = v.payload?.saldo;
  const cliente = saldo && saldo.doc ? { cliente: { doc: String(saldo.doc), nombre: String(saldo.nombre || 'Clienta') } } : {};
  return { ...base, marca: String(marca), prueba: false, pagos, detalle, ...cliente, ...(autoriza ? { autoriza } : {}) };
}

/**
 * Las ventas en GN de los últimos días que el motor todavía ⛔ tiene, para el repaso.
 * @param {any[]} enGN filas de `caja_venta` en `en_gn` @param {Iterable<string>} yaEnMotor los `origen_ref` de `venta` con origen `caja`
 */
export function faltanEnMotor(enGN, yaEnMotor) {
  const ya = new Set(yaEnMotor);
  return enGN.filter((v) => v.estado === 'en_gn' && !ya.has(String(v.id)));
}

/**
 * 🔴 La venta que se ANULA EN GN (a mano en la web de GN; el cierre o el sync la anotan en
 * `caja_venta.anulada_en_gn`) se anula TAMBIÉN en el motor: si no, queda `confirmada` y el ERP la cuenta
 * vendida. Las que el motor tiene confirmadas y GN ya ⛔ tiene. La anulación es la del contrato
 * (`anularVenta`), con el motivo que dice quién la vio.
 * @param {Array<{ id: string, anulada_en_gn: { por?: string, en?: string } | null }>} anuladas filas de `caja_venta`
 * @param {Array<{ id: string, origen_ref: string, estado: string }>} enMotor las `venta` del motor con esos `origen_ref`
 * @returns {Array<{ venta_id: string, motivo: string, usuario: string }>}
 */
export function anularEnMotor(anuladas, enMotor) {
  const porRef = new Map(enMotor.map((v) => [String(v.origen_ref), v]));
  return anuladas
    .filter((a) => a.anulada_en_gn && porRef.get(String(a.id))?.estado === 'confirmada')
    .map((a) => ({
      venta_id: String(porRef.get(String(a.id)).id),
      motivo: `Anulada en GN (la vio ${a.anulada_en_gn.por === 'sync' ? 'el sync diario' : 'el cierre de caja'})`,
      usuario: 'gn',
    }));
}
