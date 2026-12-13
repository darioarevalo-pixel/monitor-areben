/**
 * **«Cambiar cuenta»: la transferencia que fue a OTRA cuenta** (Bruno, 12-oct; ventana nueva 13-dic, Tablero 2529).
 *
 * La clienta transfirió, pero ⛔ a la cuenta de MP que mira la Caja. La cuenta la configuran Bruno y Darío; si la
 * clienta pagó a otra, la venta sale YA con 10 s de espera + PIN de la encargada, y Darío y Bruno reciben un mail.
 *
 * 🔑 **Adónde fue la plata lo dice la CUENTA REAL** (Bruno 13-dic, elegido: «ERP sin CG»; la de cobro queda la de
 * transferencia). Areben Comercial ⇒ su Cuenta Corriente de MP · Darío ⇒ su Caja de Ahorro de MP · Terceros ⇒ la cuenta
 * real «Terceros» (cualquier cuenta que ⛔ es nuestra; se concilia después). Bruno ⛔ está (⛔ tiene MP como cuenta real).
 * Las cuentas reales se copian del dashboard (`motor/cuentas/cuentas.mjs`): «Terceros» se da de alta allá.
 * 🔑 La cuenta de GN (sólo ventas viejas que todavía van a GN) sale del titular si la tienda se la cargó
 * (`reglas.titulares`); Terceros ⛔ tiene: el pago queda en la de siempre.
 */
import { codigoCaja, medioDeCuenta } from './core.core.js';

/**
 * Los 10 s que «Comprobante verificado» y «Cambiar cuenta» quedan bloqueados desde que se guarda la venta (Bruno 10-dic: «tiene
 * que estar aprox 10 segundos bloqueado… para que no sea la salida facil»; 13-dic: 10 s). Lo cumplen la pantalla Y el servidor.
 */
export const ESPERA_SALIDA_MS = 10_000;

/** ¿Ya pasaron los 10 s desde que se guardó la venta? (½ s de margen por el reloj de la compu del local). */
export const pasoLaEspera = (/** @type {string} */ creadaEn, ahora = Date.now()) => ahora - Date.parse(creadaEn) >= ESPERA_SALIDA_MS - 500;

/** @typedef {'areben' | 'dario' | 'terceros'} IdTitular */
/** @typedef {{ id: IdTitular, nombre: string, cuenta: number | null }} Titular */
/** @typedef {{ id: string, titular: string | null, nombre: string | null, banco: string | null, activa: boolean }} CuentaReal */

/** Las opciones de «Cambiar cuenta» (Bruno 10/13-dic). @type {ReadonlyArray<{ id: IdTitular, nombre: string }>} */
export const TITULARES = Object.freeze([
  Object.freeze({ id: /** @type {IdTitular} */ ('areben'), nombre: 'Areben Comercial' }),
  Object.freeze({ id: /** @type {IdTitular} */ ('dario'), nombre: 'Darío Arévalo' }),
  Object.freeze({ id: /** @type {IdTitular} */ ('terceros'), nombre: 'Terceros' }),
]);

/**
 * El titular, con la cuenta de GN que la tienda le cargó (null si ⛔ tiene), o null si el id ⛔ es una opción.
 * @param {unknown} id @param {{ titulares?: Partial<Record<string, number>> } | null} reglas @returns {Titular | null}
 */
export function titularDe(id, reglas) {
  const t = TITULARES.find((x) => x.id === id);
  if (!t) return null;
  const cuenta = reglas && reglas.titulares ? Number(reglas.titulares[t.id]) : NaN;
  return { ...t, cuenta: Number.isInteger(cuenta) && cuenta > 0 ? cuenta : null };
}

/** Las tres opciones, para elegir. @param {{ titulares?: Partial<Record<string, number>> } | null} reglas @returns {Titular[]} */
export const titularesDe = (reglas) => /** @type {Titular[]} */ (TITULARES.map((t) => titularDe(t.id, reglas)));

const plano = (/** @type {unknown} */ s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();

/**
 * La cuenta REAL de cada opción, entre las de `cuenta_real` (activas). null = ⛔ está (Terceros sin dar de alta en el dashboard).
 * @param {IdTitular} id @param {CuentaReal[]} cuentas @returns {string | null}
 */
export function cuentaRealDe(id, cuentas) {
  const activas = (cuentas || []).filter((c) => c && c.activa);
  const mp = (/** @type {CuentaReal} */ c) => plano(c.banco) === 'mercado pago';
  const hallada = id === 'areben' ? activas.find((c) => plano(c.titular) === 'areben' && mp(c) && plano(c.nombre) === 'cuenta corriente')
    : id === 'dario' ? activas.find((c) => plano(c.titular) === 'dario' && mp(c))
    : id === 'terceros' ? activas.find((c) => plano(c.nombre) === 'terceros')
    : null;
  return hallada ? String(hallada.id) : null;
}

/**
 * Los pagos (y el pedido a GN) con las transferencias a la cuenta elegida: cada pago de transferencia lleva la cuenta REAL
 * (`cuenta_real`, la lee `entradaDelMotor`). Si el titular tiene cuenta de GN en la tienda, la de GN también pasa a ésa (las
 * «normales», `medios.transferencia.opciones`; la de oferta ⛔ cambia). 🔴 Con descuentos distintos el monto cambiaría: tira.
 * @param {{ pagos: Array<{ cuenta: number, monto: number, nombre?: string, cuenta_real?: string }>, payload: any, titular: Titular, cuentaReal: string, reglas: any }} args
 */
export function aOtraCuenta({ pagos, payload, titular, cuentaReal, reglas }) {
  if (!cuentaReal) throw new Error(`Falta la cuenta de ${titular.nombre}.`);
  const opciones = (reglas && reglas.medios && reglas.medios.transferencia.opciones) || [];
  const esTransf = (/** @type {number} */ c) => medioDeCuenta(c, reglas) === 'transferencia';
  if (!pagos.some((p) => esTransf(p.cuenta))) throw new Error('La venta no tiene un pago por transferencia.');
  const gn = titular.cuenta != null && opciones.includes(titular.cuenta) ? titular.cuenta : null;
  const cambia = (/** @type {number} */ c) => gn != null && opciones.includes(Number(c)) && Number(c) !== gn;
  for (const p of pagos) {
    if (cambia(p.cuenta)) {
      const antes = reglas.cuentas[p.cuenta], despues = reglas.cuentas[/** @type {number} */ (gn)];
      if (!antes || !despues || antes.descuento !== despues.descuento) throw new Error('Las cuentas de transferencia tienen descuentos distintos: confirmala a mano desde la Caja.');
    }
  }
  const conPayload = payload && Array.isArray(payload.payments) && payload.payments.length === pagos.length;
  return {
    pagos: pagos.map((p) => (esTransf(p.cuenta) ? { ...p, cuenta: cambia(p.cuenta) ? /** @type {number} */ (gn) : p.cuenta, cuenta_real: cuentaReal } : p)),
    payload: conPayload
      ? { ...payload, payments: payload.payments.map((/** @type {any} */ x, /** @type {number} */ i) => (cambia(pagos[i].cuenta) ? { ...x, account_id: gn } : x)) }
      : payload,
  };
}

const pesos = (/** @type {number} */ n) => `$${Number(n).toLocaleString('es-AR')}`;
const esc = (/** @type {unknown} */ s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] || c);

/**
 * El mail EN EL MOMENTO a Bruno y Darío (Bruno 10-dic: «si marca algo de cambiar cuenta o comprobante verificado, que se
 * emita un mail alerta»): qué se usó, la venta, la cuenta, quién autorizó, la nota. Sale por el Mailer (SES).
 * `tipo: 'cambio'` (el cambio con transferencia, misma ventana): dice «Cambio» y, sin el pago atado, que se verifique a mano
 * (el cron de la hora mira sólo ventas de la Caja).
 * @param {{ que: 'comprobante' | 'cuenta', tipo?: 'venta' | 'cambio', marca: string, venta: { id: string, total: number, espera_monto?: number | null, gn_number?: number | null, erp_numero?: number | null, creada_en: string, renglones?: Array<{ nombre?: string | null, talle?: string | null, cantidad: number }> }, configurada: string | null, titular?: Titular | null, banco?: string | null, autoriza: string, por: string | null, nota?: string | null, operacion?: string | null, pago?: { monto: number, cuando: string, id: string } | null }} a
 * @returns {{ asunto: string, texto: string, html: string }}
 */
export function mailAlerta({ que, tipo = 'venta', marca, venta, configurada, titular, banco, autoriza, por, nota, operacion, pago }) {
  const cambio = tipo === 'cambio';
  const numero = venta.erp_numero ? `#${venta.erp_numero}` : venta.gn_number ? `#${venta.gn_number}` : `provisoria ${codigoCaja(venta.id)}`;
  const monto = Number(venta.espera_monto || venta.total);
  const hora = (/** @type {string} */ iso) => new Date(iso).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const titulo = que === 'cuenta' ? 'Cambiar cuenta' : 'Comprobante verificado';
  const asunto = `Caja ${marca} · ${cambio ? 'Cambio ' : ''}${numero} · ${titulo} · ${pesos(monto)}`;
  const prendas = (venta.renglones || []).map((r) => `${r.cantidad} × ${r.nombre || 'Producto'}${r.talle ? ` (${r.talle})` : ''}`);
  /** @type {Array<[string, string]>} */
  const filas = [
    [cambio ? 'Cambio' : 'Venta', `${numero} · ${hora(venta.creada_en)} · ${cambio ? 'cobro' : 'total'} ${pesos(venta.total)}`],
    ['Cuenta', que === 'cuenta' && titular ? `${titular.nombre}${banco ? ` · ${banco}` : ''} (configurada: ${configurada || '—'})` : configurada || '—'],
    ...(pago ? /** @type {Array<[string, string]>} */ ([['Pago', `${pesos(pago.monto)} · ${hora(pago.cuando)} · ····${String(pago.id).slice(-4)}`]]) : []),
    ...(operacion ? /** @type {Array<[string, string]>} */ ([['N° de operación', operacion]]) : []),
    ['Encargada', autoriza],
    ['Cajera', por || '—'],
    ...(nota ? /** @type {Array<[string, string]>} */ ([['Nota', nota]]) : []),
  ];
  const cierre = que === 'cuenta'
    ? 'Verificar que la transferencia entró en esa cuenta.'
    : pago ? `El pago ya está atado ${cambio ? 'al cambio' : 'a la venta'}.`
      : cambio ? 'Verificar en Mercado Pago que la transferencia entró: en el cambio no sale el mail de la hora.' : 'Si en una hora el pago no aparece en Mercado Pago, sale otro mail.';
  const texto = [...filas.map(([k, v]) => `${k}: ${v}`), '', 'Productos:', ...prendas.map((p) => `· ${p}`), '', cierre].join('\n');
  const html = `<p><b>${esc(titulo)}</b> en la Caja de ${esc(marca)}: ${esc(pesos(monto))}.</p>`
    + `<table cellpadding="4">${filas.map(([k, v]) => `<tr><td>${esc(k)}</td><td><b>${esc(v)}</b></td></tr>`).join('')}</table>`
    + `<p>Productos:</p><ul>${prendas.map((p) => `<li>${esc(p)}</li>`).join('')}</ul><p>${esc(cierre)}</p>`;
  return { asunto, texto, html };
}

/**
 * El mail de una venta cobrada con «Comprobante verificado» (4-dic) cuyo pago ⛔ apareció en Mercado Pago en una hora:
 * el comprobante pudo ser falso, o la transferencia fue a otra cuenta. Lo manda el cron que ata (`api/_caja-atar.js`).
 * @param {{ venta: any, cuenta: string | null }} a
 */
export function mailComprobanteSinPago({ venta, cuenta }) {
  const numero = venta.erp_numero ? `#${venta.erp_numero}` : venta.gn_number ? `#${venta.gn_number}` : `provisoria ${codigoCaja(venta.id)}`;
  const monto = Number(venta.espera_monto || venta.total);
  const hora = new Date(venta.creada_en).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const conf = venta.confirmacion || {};
  const por = conf.por || 'sin nombre';
  const op = conf.operacion ? `N° de operación que anotó: ${conf.operacion}` : 'Sin N° de operación anotado.';
  const asunto = `Caja: la transferencia de ${pesos(monto)} (${numero}) no apareció en Mercado Pago — verificar`;
  const donde = cuenta ? `la cuenta de Mercado Pago ${cuenta}` : 'la cuenta de Mercado Pago de la tienda';
  const lineas = [
    `En la Caja se cobró la venta ${numero} (${hora}) con una transferencia de ${pesos(monto)}: la cajera vio el comprobante en el teléfono de la clienta.`,
    `Pasó una hora y en ${donde} no apareció ningún pago de ese monto.`,
    '',
    `Cobró: ${por}`,
    op,
    '',
    'Verificá si la transferencia entró en otra cuenta. Si no entró, hay que hablar con la cajera.',
  ];
  const html = `<p>En la Caja se cobró la venta <b>${esc(numero)}</b> (${esc(hora)}) con una transferencia de <b>${esc(pesos(monto))}</b>: la cajera vio el comprobante en el teléfono de la clienta.</p>`
    + `<p>Pasó una hora y en ${esc(donde)} <b>no apareció ningún pago de ese monto</b>.</p>`
    + `<p>Cobró: <b>${esc(por)}</b><br>${esc(op)}</p>`
    + '<p><b>Verificá si la transferencia entró en otra cuenta.</b> Si no entró, hay que hablar con la cajera.</p>';
  return { asunto, texto: lineas.join('\n'), html };
}
