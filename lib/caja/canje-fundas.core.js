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
