/**
 * El CANJE DE FUNDAS de BDI en la Caja (Bruno, 22-dic): el canje que se retira en el local se entrega en Caja › Publicidad. Al poner
 * el nombre trae las fundas acordadas y esas salen en $0. Es la hermana de las bikinis de Zattia (`publicidad.core.js`), con otra regla:
 *
 * - **Más fundas que las acordadas**: sólo con el PIN de la encargada y un motivo, y salen en $0. Sin PIN ⛔ se puede, ni pagándolas.
 * - **Lo que no es funda** (vidrio, accesorio): se cobra, o se bonifica con PIN y motivo. Bruno: «puede llegar a bonificarse con pin, o
 *   tambien cobrarse […] cuando la persona esta ahi pide de llevarse algo mas, se autoriza, pero no se carga en el canje».
 *
 * JS plano (sin red ni base): lo usan la pantalla y el servidor.
 */

import { tipoBdi } from '../reposicion/tipo-bdi.core.js';
import { MOTIVO_CERO_MAX, MOTIVO_CERO_MIN } from './cero.core.js';

const centavos = (/** @type {number} */ n) => Math.round(n * 100) / 100;

/** ¿Ocupa un lugar de las acordadas? @param {{ nombre?: string | null, sku?: string | null }} p */
export function esFundaDeCanje(p) {
  return tipoBdi({ name: p.nombre, sku: p.sku }) === 'funda';
}

/**
 * Cómo queda el pedido contra lo acordado. `aFavor` es lo que sale en $0: todas las fundas (las de más, con PIN) y lo bonificado.
 * @param {number} acordadas
 * @param {Array<{ nombre?: string | null, sku?: string | null, cantidad: number, importe: number, bonificar?: boolean }>} renglones
 * @returns {{ lleva: number, deMas: number, aFavor: number, otros: number[], bonificados: number[], pidePin: boolean }}
 *   `otros` y `bonificados`: los índices de los renglones que ⛔ son fundas, y de ésos los que se bonifican.
 */
export function repartoDeFundas(acordadas, renglones) {
  let lleva = 0, aFavor = 0;
  /** @type {number[]} */
  const otros = [];
  /** @type {number[]} */
  const bonificados = [];
  (renglones || []).forEach((r, i) => {
    if (esFundaDeCanje(r)) {
      lleva += Number(r.cantidad) || 0;
      aFavor += Number(r.importe) || 0;
      return;
    }
    otros.push(i);
    if (r.bonificar === true) {
      bonificados.push(i);
      aFavor += Number(r.importe) || 0;
    }
  });
  const deMas = Math.max(0, lleva - Math.max(0, Number(acordadas) || 0));
  return { lleva, deMas, aFavor: centavos(aFavor), otros, bonificados, pidePin: deMas > 0 || bonificados.length > 0 };
}

/** Las marcas con canje de fundas en la Caja. */
export const MARCAS_CANJE_FUNDAS = ['bdi'];
/** Ya lo aceptó y todavía no lo retiró (Bruno 11-ago: `propuesta` y `enviada` son una oferta). */
export const ESTADOS_CANJE_FUNDAS = ['acuerdo', 'preparando'];

/** Cuántas fundas tiene acordadas; 0 si es por monto o ⛔ tiene. @param {any} c */
export function fundasDeCanje(c) {
  if (!c || c.tope_tipo !== 'unidades') return 0;
  return (Array.isArray(c.tope_unidades) ? c.tope_unidades : []).reduce((/** @type {number} */ t, /** @type {any} */ u) => t + (Number(u && u.cantidad) || 0), 0);
}

/** `null` si se puede retirar en la Caja de esta marca, o el porqué. @param {any} c @param {string} store @returns {string | null} */
export function fundasNoVanALaCaja(c, store) {
  if (!c) return 'Lo acordado no existe en Canjes.';
  if (!MARCAS_CANJE_FUNDAS.includes(store) || c.store !== store) return 'Lo acordado es de otra marca.';
  if (c.entregado_at) return 'Lo acordado ya figura entregado en Canjes.';
  if (!c.retiro_local) return 'Lo acordado va con envío: no se retira en el local.';
  if (!ESTADOS_CANJE_FUNDAS.includes(c.estado)) return 'Todavía no está acordado en Canjes.';
  if (c.compra_estado === 'hecho' || c.envio_estado === 'hecho' || c.gn_venta_number || c.gn_venta_id) return 'Lo acordado ya tiene una venta en Canjes.';
  if (fundasDeCanje(c) <= 0) return 'No tiene fundas acordadas: cargale la cantidad en Canjes.';
  return null;
}

/**
 * Lo que manda la pantalla para lo que autoriza la encargada: el motivo y los renglones que se bonifican. TIRA si vienen mal.
 * @param {any} x `body.publicidad` @param {number} cuantos cuántos renglones tiene la venta
 * @returns {{ motivo: string | null, bonificados: number[] }}
 */
export function loQueAutoriza(x, cuantos) {
  const motivo = x && typeof x.motivo === 'string' ? x.motivo.trim() : '';
  if (motivo.length > MOTIVO_CERO_MAX) throw new Error('El motivo es muy largo.');
  const lista = x && Array.isArray(x.bonificados) ? x.bonificados : [];
  if (lista.some((/** @type {any} */ i) => !(Number.isInteger(i) && i >= 0 && i < cuantos))) throw new Error('Lo bonificado no es válido.');
  return { motivo: motivo.length >= MOTIVO_CERO_MIN ? motivo : null, bonificados: [...new Set(lista)] };
}

const fundas = (/** @type {number} */ n) => `${n} ${n === 1 ? 'funda' : 'fundas'}`;

/** Qué autorizó la encargada, en una línea: «6 de 4 fundas (2 de más) · Bonificado: VIDRIO». @param {any} p la publicidad de la venta */
export function queSeAutorizo(p) {
  const partes = [];
  if (p.de_mas > 0) partes.push(`${p.lleva} de ${fundas(p.fundas)} (${p.de_mas} de más)`);
  if (p.bonificado && p.bonificado.length) partes.push(`Bonificado: ${p.bonificado.join(', ')}`);
  return partes.join(' · ');
}

/** La nota de la venta: la de la cajera primero; después qué se autorizó, el motivo y quién. ⛔ Más de 300. @param {any} p @param {string | null} nota */
export function notaDePublicidad(p, nota) {
  const linea = ['Publicidad', queSeAutorizo(p), `Motivo: ${p.motivo}`, `Autorizó: ${p.autoriza}`].filter(Boolean).join(' · ');
  return (nota ? `${nota}\n${linea}` : linea).slice(0, 300);
}

/** Lo que queda en el historial del canje. @param {any} p @param {string | number} venta */
export function notaDeEntrega(p, venta) {
  const extra = p.autoriza ? ` · ${queSeAutorizo({ ...p, de_mas: 0 }) ? `${queSeAutorizo({ ...p, de_mas: 0 })} · ` : ''}autorizó ${p.autoriza}: ${p.motivo}` : '';
  return `retiró en el local ${p.lleva} de ${fundas(p.fundas)}${p.de_mas > 0 ? `, ${p.de_mas} de más` : ''}${extra} — venta ${venta}`;
}
