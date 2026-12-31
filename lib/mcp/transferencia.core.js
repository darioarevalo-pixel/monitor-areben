/**
 * Transferir de Local a Depósito por el MCP (Bruno, 30-dic-2026: «tambien podria transferir stock de local a deposito», con confirmación
 * y en las tres marcas). Puro. Es una transferencia suelta de Areben Gestión (`motor/stock/transferencia.mjs`), a nombre de la persona.
 *  - Un solo sentido: de Depósito a Local se lleva por Reposición.
 *  - 🔴 El motor sólo AVISA si en el Local no alcanza; acá se FRENA: lo que falta se cuenta primero.
 *  - Al confirmar ENTRA al Depósito, como Reposición (`RECIBIR_DE_LINEA`: al armar): si quedara «En camino», no se podría vender hasta
 *    que alguien la reciba en el monitor.
 */
import { DEPOSITO_DE } from '../erp/salida-solicitud.core.js'
import { TOPE_CANTIDAD, claveDe, como, variantesPedidas } from './carga-stock.core.js'

export const refDeTransferencia = (codigo) => `mcp:${codigo}`
export const puntasDe = (marca) => ({ desde: DEPOSITO_DE[marca].local, hacia: DEPOSITO_DE[marca].deposito })

/** Lo que ⛔ alcanza en el Local, en palabras; null si está todo. */
export function noAlcanza(renglones, niveles) {
  const faltan = renglones.filter((r) => (niveles.get(claveDe(r)) ?? 0) < r.cantidad)
  return faltan.length ? `En el Local no alcanza: ${faltan.map((r) => `${como(r)} (hay ${Math.max(0, niveles.get(claveDe(r)) ?? 0)}, son ${r.cantidad})`).join(', ')}. Si los productos están, primero hay que contarlos en el Local.` : null
}

/** @returns {{ error: string } | { transferencia: any }} @param {{ marca: string, productos: any[], nota?: string }} pedido @param {{ filas: any[], niveles: Map<string, number> }} x `niveles`: el Físico del Local AHORA */
export function armarTransferencia({ marca, productos, nota: n }, { filas, niveles }) {
  const nota = String(n ?? '').trim()
  if (nota.length > 200) return { error: 'La nota es muy larga (hasta 200 letras).' }
  const v = variantesPedidas(productos, { filas, marca })
  if (v.error) return v
  const renglones = v.variantes.map((x, i) => ({ ...x, cantidad: productos[i].cantidad, hay: niveles.get(claveDe(x)) ?? 0 }))
  const mal = renglones.find((r) => !Number.isInteger(r.cantidad) || r.cantidad < 1 || r.cantidad > TOPE_CANTIDAD)
  if (mal) return { error: `La cantidad de ${como(mal)} no se entiende.` }
  const falta = noAlcanza(renglones, niveles)
  return falta ? { error: falta } : { transferencia: { clase: 'transferencia', marca, nota, renglones } }
}

export const resumenDeTransferencia = (t) => ({
  marca: t.marca, de: 'Local', a: 'Depósito', nota: t.nota || null, unidades: t.renglones.reduce((a, r) => a + r.cantidad, 0),
  productos: t.renglones.map((r) => ({ producto: r.nombre, talle: r.talle || null, cantidad: r.cantidad, quedan_en_local: r.hay - r.cantidad })),
})

/** Los renglones como los pide el motor. */
export const paraMotor = (t) => t.renglones.map(({ product_id, size_id, sku, barcode, cantidad }) => ({ product_id, size_id, sku, barcode, cantidad }))
