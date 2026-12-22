/**
 * «Publicidad» en el POS (Bruno, 25-nov): la MISMA venta, con la persona (nombre, DNI o @instagram) y lo que tiene a favor, que se
 * descuenta del total. Si se lleva más, se cobra la diferencia como en una venta (con el % de la forma de pago). Si se lleva menos,
 * **lo que sobra le queda a favor** y «luego organiza con quien acordo el monto».
 * ⛔ «Canje»: «una sesion de fotos que te pago en ropa no es canje».
 *
 * 🔑 Cómo queda (Bruno, 25-nov, eligió las opciones):
 * - Lo a favor ES el descuento a la venta en pesos (`descuentoVenta`, el MISMO camino de `cobro()` y del ERP), pero ⛔ cuenta como
 *   descuento a mano: `caja_venta.a_mano.venta` queda en 0 y la persona y la plata van en `a_mano.publicidad` (el turno ⛔ lo suma
 *   como descuento a mano; ⛔ migración: `a_mano` ya es jsonb). Al ERP va en `detalle.publicidad` («Publicidad · persona»).
 * - Lo que sobra queda en la venta y en la lista «Publicidad con saldo» de la pestaña Caja (⛔ cuenta de la clienta).
 * - Persona y monto A MANO; lo automático con Canjes es otra tanda. Reemplaza al descuento a mano a la venta y a la promo de compra.
 *
 * JS plano: lo importan `api/_caja.js` y la pantalla.
 */

import { cobro, subtotal } from './core.core.js';

export const MAX_PERSONA = 80;
/** Tope del monto a favor: el mismo de un movimiento de la Caja. */
export const MAX_A_FAVOR = 50_000_000;

/**
 * 🔑 El CANJE DE BIKINIS en el POS (Bruno, 1/2-dic, para el evento del 4/12): «al poner el nombre, que traiga solo lo acordado». Lo
 * acordado vive en Cupones › Canjes (Bruno eligió: las invitadas se cargan ahí) y es una CANTIDAD de bikinis (`tope_unidades`). En el
 * POS, la Publicidad toma el canje: lo a favor = lo que valen en ESTE ticket las N bikinis más caras (el importe ya con promos), así
 * esas N salen $0 y lo demás se cobra. El canje queda entregado con la venta (la venta del POS ya descuenta el stock).
 */
/** Los estados en los que un canje se puede retirar en el POS: aprobado y mandado, acordado o preparándose; ⛔ entregado. */
export const ESTADOS_CANJE_POS = ['enviada', 'acuerdo', 'preparando'];
/** Las marcas con bikinis: el canje por bikinis en el POS es sólo de Zattia. */
export const MARCAS_CANJE_POS = ['zattia'];

/** Cuántas bikinis tiene acordadas un canje (por unidades); 0 si es por monto o ⛔ tiene. @param {any} c */
export function bikinisDelCanje(c) {
  if (!c || c.tope_tipo !== 'unidades') return 0;
  return (Array.isArray(c.tope_unidades) ? c.tope_unidades : []).reduce((t, u) => t + (Number(u && u.cantidad) || 0), 0);
}

/** `null` si el canje se puede retirar en el POS de esta marca, o el porqué. @param {any} c @param {string} store */
export function canjeNoVaAlPos(c, store) {
  if (!c) return 'Lo acordado no existe en Canjes.';
  // Las bikinis son de Zattia: en BDI los canjes por unidades son de fundas, ⛔ bikinis (medido en producción, 2-dic).
  if (!MARCAS_CANJE_POS.includes(store)) return 'Lo acordado en bikinis es sólo de Zattia.';
  if (c.store !== store) return 'Lo acordado es de otra marca.';
  if (c.entregado_at) return 'Lo acordado ya figura entregado en Canjes.';
  if (!ESTADOS_CANJE_POS.includes(c.estado)) return 'Todavía no está acordado en Canjes.';
  if (bikinisDelCanje(c) <= 0) return 'No tiene bikinis acordadas: cargale la cantidad en Canjes.';
  return null;
}

/** Cómo se lee la persona del canje en el POS y en el ERP: «Nombre Apellido (@ig) · CJ-0123». @param {any} p persona @param {string} numero */
export function personaDeCanje(p, numero) {
  const nombre = [p && p.nombre, p && p.apellido].filter(Boolean).join(' ').trim();
  const ig = p && p.instagram ? `@${p.instagram}` : '';
  const quien = nombre && ig ? `${nombre} (${ig})` : nombre || ig || 'Sin nombre';
  return `${quien} · ${numero}`.slice(0, MAX_PERSONA);
}

/**
 * Lo que vale cada bikini del ticket (una por unidad), de la más cara a la más barata. Una bikini = sus partes con la misma
 * `conjunto.variant_id`; cuántas = la parte con menos unidades. `items[i]` y `filas[i]` van juntos (`filas = renglones(items)`).
 * @param {any[]} items los renglones con `conjunto` @param {Array<{ importe: number, cantidad: number }>} filas
 * @returns {number[]}
 */
export function bikinisDelTicket(items, filas) {
  /** @type {Map<number, Map<number, { cantidad: number, importe: number }>>} */
  const porBikini = new Map();
  (items || []).forEach((it, i) => {
    const m = it && it.conjunto;
    const f = filas && filas[i];
    if (!m || !f) return;
    const v = Number(m.variant_id), n = Number(m.n);
    if (!porBikini.has(v)) porBikini.set(v, new Map());
    const partes = porBikini.get(v);
    const p = partes.get(n) || { cantidad: 0, importe: 0 };
    partes.set(n, { cantidad: p.cantidad + Number(f.cantidad), importe: p.importe + Number(f.importe) });
  });
  /** @type {number[]} */
  const valores = [];
  for (const partes of porBikini.values()) {
    const ps = [...partes.values()];
    const cuantas = Math.min(...ps.map((p) => p.cantidad));
    const una = centavos(ps.reduce((t, p) => t + p.importe / p.cantidad, 0));
    for (let k = 0; k < cuantas; k++) valores.push(una);
  }
  return valores.sort((a, b) => b - a);
}

/**
 * Lo a favor de un canje en ESTE ticket: lo que valen las N bikinis más caras (N = las acordadas). Si lleva menos, lo que no llevó
 * ⛔ queda a favor (es una cantidad de bikinis, ⛔ plata).
 * @param {number} n @param {any[]} items @param {Array<{ importe: number, cantidad: number }>} filas
 * @returns {{ aFavor: number, lleva: number }}
 */
export function aFavorDeCanje(n, items, filas) {
  const todas = bikinisDelTicket(items, filas);
  const usa = todas.slice(0, Math.max(0, n));
  return { aFavor: centavos(usa.reduce((t, x) => t + x, 0)), lleva: usa.length };
}

const centavos = (n) => Math.round(n * 100) / 100;

/**
 * La publicidad que manda la pantalla, limpia; `null` si ⛔ hay. Tira con el porqué si viene a medias.
 * @param {any} x @returns {{ persona: string, aFavor: number } | null}
 */
export function limpiarPublicidad(x) {
  if (x == null) return null;
  if (typeof x !== 'object') throw new Error('La publicidad no es válida.');
  // Con un canje (2-dic): la persona y lo a favor los pone el SERVIDOR desde el canje (`deCanje`); de la pantalla sólo vale el id.
  if (x.canjeId != null) {
    const canjeId = Number(x.canjeId);
    if (!(Number.isInteger(canjeId) && canjeId > 0)) throw new Error('Lo acordado de la publicidad no es válido.');
    return { persona: '', aFavor: 0, canjeId };
  }
  const persona = typeof x.persona === 'string' ? x.persona.trim().replace(/\s+/g, ' ') : '';
  if (persona.length < 2) throw new Error('Falta la persona de la publicidad: nombre, DNI o @instagram.');
  if (persona.length > MAX_PERSONA) throw new Error(`La persona de la publicidad tiene más de ${MAX_PERSONA} letras.`);
  const aFavor = Number(x.aFavor);
  if (!(Number.isFinite(aFavor) && aFavor > 0)) throw new Error('Falta cuánto tiene a favor.');
  if (aFavor > MAX_A_FAVOR) throw new Error('El monto a favor no es válido.');
  return { persona, aFavor: centavos(aFavor) };
}

/**
 * El descuento a la venta que sale de lo a favor: en pesos, sobre TODA la venta (también la oferta: es plata a favor, ⛔ una promo),
 * cortado en el subtotal (`cobro()` ⛔ acepta un descuento que pase el total).
 * @param {{ aFavor: number }} p @param {number} sub el subtotal de las filas
 * @returns {{ tipo: 'pesos', valor: number }}
 */
export function descuentoDePublicidad(p, sub) {
  return { tipo: 'pesos', valor: centavos(Math.max(0, Math.min(p.aFavor, Number(sub) || 0))) };
}

/**
 * Lo que falta escribir en la Publicidad, o null si está todo.
 * @param {string | null | undefined} persona @param {number | null} aFavor @returns {string | null}
 */
export function faltaEnPublicidad(persona, aFavor) {
  const sinPersona = (persona || '').trim().length < 2;
  const sinMonto = !(aFavor != null && aFavor > 0);
  if (sinPersona && sinMonto) return 'Falta la persona y cuánto tiene a favor.';
  if (sinPersona) return 'Falta la persona.';
  return sinMonto ? 'Falta cuánto tiene a favor.' : null;
}

/** ¿Lo a favor cubre toda la compra? Entonces el total da $0 y ⛔ hay forma de pago. */
export function cubreTodo(p, filas) {
  const sub = subtotal(filas);
  return sub > 0 && p.aFavor >= sub;
}

/**
 * El cobro de una venta con publicidad. Si se lleva más, la diferencia se cobra como en una venta: `cobro()` con lo a favor como
 * descuento a la venta. 🔑 Si lo a favor cubre todo, el total da $0 SIN pagos (`cobro()` ⛔ deja un pago en $0) y `pagos` tiene que
 * venir vacío: ⛔ se le cobra nada.
 * @param {{ filas: any[], pagos: any[], reglas: any, publicidad: { persona: string, aFavor: number } }} a
 */
export function cobroConPublicidad({ filas, pagos, reglas, publicidad }) {
  const sub = subtotal(filas);
  if (cubreTodo(publicidad, filas)) {
    if (Array.isArray(pagos) && pagos.length > 0) throw new Error('Lo que tiene a favor cubre toda la compra: no se cobra con ninguna forma de pago.');
    return { subtotal: sub, aVenta: sub, pagos: [], total: 0, descuentoVenta: sub };
  }
  return cobro({ filas, pagos, reglas, descuentoVenta: descuentoDePublicidad(publicidad, sub) });
}

/**
 * Lo que queda guardado: cuánto tenía, cuánto usó (lo que `cobro()` rebajó a la venta) y lo que sobra.
 * @param {{ persona: string, aFavor: number }} p @param {number} usado `c.aVenta`
 */
export function resumenDePublicidad(p, usado) {
  const u = centavos(Math.max(0, Math.min(p.aFavor, Number(usado) || 0)));
  return { persona: p.persona, a_favor: p.aFavor, usado: u, sobra: centavos(p.aFavor - u), ...(p.canjeId ? { canje_id: p.canjeId, ...(p.fundas != null ? { fundas: p.fundas, de_mas: p.deMas ?? 0, ...(p.bonificado && p.bonificado.length ? { bonificado: p.bonificado } : {}) } : { bikinis: p.bikinis ?? null }), lleva: p.lleva ?? null } : {}) };
}

/**
 * Las ventas con publicidad a las que les SOBRÓ algo, de la más nueva a la más vieja: la lista «Publicidad con saldo».
 * Una anulada o descartada ⛔ cuenta (⛔ se usó nada).
 * @param {any[]} ventas filas de `caja_venta` con `a_mano`
 */
export function conSaldo(ventas) {
  return (ventas || [])
    .filter((v) => v && v.a_mano && v.a_mano.publicidad && Number(v.a_mano.publicidad.sobra) > 0)
    .filter((v) => !v.anulada && !['cancelada', 'descartada'].includes(v.estado))
    .sort((a, b) => String(b.creada_en).localeCompare(String(a.creada_en)));
}
