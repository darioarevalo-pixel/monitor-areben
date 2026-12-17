/**
 * «Verificar stock» se cierra CONTANDO, ⛔ tildando (Bruno 17-dic-2026, Tablero 2271 › CODIGO 1134). El 17-dic había siete
 * tareas tildadas en tres segundos y los siete productos seguían como «No encontrado». Puro: lo usan `api/_agenda.js` (qué
 * viaja a la pantalla, qué tildes no valen) y `api/_verificar-stock.js` (el conteo).
 */
import { depositoDeAlerta } from './core.core.js'
import { CAMPO_NO_ENCONTRADO, UBICACION } from './agenda-no-encontrado.core.js'

/** ¿Esta fila de `agenda_items` es un «Verificar stock»? */
export const esVerificarStock = (item) => Boolean(item?.datos?.[CAMPO_NO_ENCONTRADO]?.clave)

/**
 * Los tildes que valen. El de un «Verificar stock» todavía ACTIVO ⛔ vale: la tarea sigue activa mientras la alerta sigue viva
 * (`conciliarTareas`) ⇒ se tildó sin contar. Se filtra al leer, ⛔ se elimina: queda quién lo tildó.
 */
export function tildesQueValen(hechos, items) {
  const sinContar = new Set((items || []).filter((i) => i.activo && esVerificarStock(i)).map((i) => i.id))
  return sinContar.size ? (hechos || []).filter((h) => !sinContar.has(h.item_id)) : hechos || []
}

/** Dónde se cuenta: el lugar donde no se encontró; la «Alerta de stock» mira todas las ubicaciones que tenían algo. */
export function lugaresDe(alerta) {
  const claves = alerta?.tipo === 'alerta-stock'
    ? Object.entries(alerta.datos?.quedan || {}).filter(([, n]) => Number(n) > 0).map(([k]) => k)
    : [depositoDeAlerta(alerta)]
  return claves.map((deposito) => ({ deposito, nombre: UBICACION[deposito] || deposito }))
}

/** Lo que viaja a la pantalla. ⛔ lleva el stock del sistema: el que lo ve antes de contar, lo copia. */
export const paraContar = (alerta) => (alerta ? { producto: alerta.titulo, lugares: lugaresDe(alerta) } : { producto: '', lugares: [] })

const esCantidad = (n) => Number.isInteger(n) && n >= 0 && n <= 9999

/** El conteo que mandó la pantalla: un entero por CADA lugar de la alerta, ni uno más. */
export function leerConteo(contado, lugares) {
  if (!contado || typeof contado !== 'object' || !lugares.length) return { error: 'Falta el conteo.' }
  if (Object.keys(contado).length !== lugares.length) return { error: 'Falta el conteo.' }
  const filas = []
  for (const { deposito, nombre } of lugares) {
    if (!esCantidad(contado[deposito])) return { error: `Falta el conteo en ${nombre}.` }
    filas.push({ deposito, nombre, contado: contado[deposito] })
  }
  return { filas }
}

/** Dónde lo contado ⛔ coincide con el stock de ahora. `stock`: { deposito: unidades }. */
export const diferenciasDe = (filas, stock) => filas
  .map((f) => ({ deposito: f.deposito, sistema: stock[f.deposito] ?? 0, contado: f.contado }))
  .filter((d) => d.sistema !== d.contado)

/** ¿Lo que se confirmó es EXACTAMENTE la diferencia de ahora? Si se vendió una en el medio, se vuelve a mostrar. */
export function estaConfirmada(diferencias, confirmadas) {
  if (!Array.isArray(confirmadas) || confirmadas.length !== diferencias.length) return false
  return diferencias.every((d) => confirmadas.some((c) => c?.deposito === d.deposito && c.sistema === d.sistema && c.contado === d.contado))
}

/** La nota con que se cierra la alerta: quién contó va aparte (`resuelta_por`). */
export function notaDeConteo(filas, numeros = []) {
  const que = `Contado: ${filas.map((f) => `${f.nombre} ${f.contado}`).join(' · ')}`
  return numeros.length ? `Ajuste de stock N° ${numeros.join(', ')} · ${que}` : `${que} · Coincide`
}
