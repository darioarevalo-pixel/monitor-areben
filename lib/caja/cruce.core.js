// El cruce de la transferencia con Mercado Pago: cuántos días se leen, cuánto antes se ofrece un pago y
// cuántos se muestran. Lo usan la Caja (`api/_caja.js`) y el cambio del ERP (`api/_erp.js`) ⇒ vive acá y
// ⛔ en un handler (el ERP importaba el handler de la Caja entero para leer tres constantes).
import { diaArgentino } from '../envios/portal.core.js'
import { VENTANA_ANTES_MS, dentroDeTolerancia, diferenciaDe } from '../pagos-recibidos/core.core.js'

const DIA_MS = 86_400_000

/** Hasta cuánto atrás otra venta esperando el mismo monto obliga a elegir el pago a mano. */
export const COMPETIDORAS_MS = 12 * 3600 * 1000
/** Cuántos pagos recientes se muestran al confirmar una transferencia (los del monto, siempre). */
export const RECIENTES_CAJA = 5
/** Y cuántos cuando la cajera está sumando cobros (Bruno, 12-oct: «13.300 + 100»). */
export const RECIENTES_SUMAR = 20
/** Cuántos días de Mercado Pago lee el cruce, desde el de la venta (A4). */
export const DIAS_CRUCE = 3
/**
 * Hasta cuánto ANTES de la venta un pago se OFRECE para elegir (A4): la venta que se canceló y se volvió
 * a escanear nace después del pago. Como se lee desde el día de la venta, en la práctica es desde su
 * medianoche. ⛔ Entra solo nunca: lo elige la cajera.
 */
export const ANTES_MANUAL_MS = 24 * 3600 * 1000
/**
 * Los días argentinos desde el de la venta hasta hoy. Con más de `DIAS_CRUCE`: el de la venta y los
 * últimos (el pago que llega tarde llega HOY).
 */
export function diasDelCruce(creada, ahora) {
  const hoy = diaArgentino(ahora)
  const dias = []
  for (let t = creada; t <= ahora + DIA_MS; t += DIA_MS) {
    const d = diaArgentino(t)
    if (!dias.includes(d)) dias.push(d)
    if (d === hoy) break
  }
  return dias.length <= DIAS_CRUCE ? dias : [dias[0], ...dias.slice(-(DIAS_CRUCE - 1))]
}

/** Cuántos intentos de cruce guarda cada venta (`caja_venta.mp_intentos`): los últimos. */
export const INTENTOS_TOPE = 40
/** Cada cuánto se vuelve a anotar un intento que dio lo MISMO que el anterior. */
export const INTENTO_REPETIDO_MS = 60_000

/**
 * Lo que vio un intento de cruce, para explicar al día siguiente una venta que ⛔ entró sola (Bruno, 3-dic, la #32342: el
 * pago llegó 11 s después y ⛔ se sabe por qué no cruzó; Vercel guarda los logs ~1 h). ⛔ Datos de la clienta: MP ⛔ los
 * manda acá (`limpiarPagos`), y se guardan sólo id, monto y hora de los pagos del monto (±`tolerancia`).
 * @param {{ en: string, monto: number, tolerancia: number, pagos: Array<{ id: string, monto: number, cuando: string }>, reclamados: Iterable<string>, competidoras: number, resultado: { estado: string, motivo?: string, por?: string, pago?: { id: string } } }} a
 */
export function intentoDeCruce({ en, monto, tolerancia, pagos, reclamados, competidoras, resultado }) {
  const usados = new Set([...(reclamados || [])].map(String))
  const centavos = (n) => Math.round(Number(n) * 100)
  const delMonto = (pagos || [])
    .filter((p) => Math.abs(centavos(p.monto) - centavos(monto)) <= tolerancia * 100)
    .map((p) => ({ id: String(p.id), monto: Number(p.monto), cuando: p.cuando, ...(usados.has(String(p.id)) ? { tomado: true } : {}) }))
  return {
    en,
    leidos: (pagos || []).length,
    delMonto,
    competidoras: Number(competidoras) || 0,
    estado: resultado.estado,
    ...(resultado.por ? { por: resultado.por } : {}),
    ...(resultado.pago ? { pago: String(resultado.pago.id) } : {}),
    ...(resultado.motivo ? { motivo: resultado.motivo } : {}),
  }
}

/** Qué cambió entre dos intentos (sin la hora): el MISMO resultado cada 5 s ⛔ se repite, se le actualiza `hasta`. */
const firma = (i) => JSON.stringify([i.leidos, i.delMonto, i.competidoras, i.estado, i.por ?? null, i.pago ?? null])

/**
 * La lista de intentos con uno más: si es igual al último (salvo la hora) sólo le corre `hasta` y `veces`; si no, lo suma.
 * Quedan los últimos `INTENTOS_TOPE`, pero el PRIMERO se conserva siempre (es el que dice qué había al guardar la venta).
 * Devuelve `null` cuando ⛔ hace falta escribir: igual al último y hace menos de `INTENTO_REPETIDO_MS` que se anotó (la
 * pantalla pregunta cada 5 s: ⛔ una escritura por pregunta).
 */
export function sumarIntento(lista, nuevo) {
  const previos = Array.isArray(lista) ? lista : []
  const ultimo = previos[previos.length - 1]
  if (ultimo && firma(ultimo) === firma(nuevo)) {
    if (Date.parse(nuevo.en) - Date.parse(ultimo.hasta || ultimo.en) < INTENTO_REPETIDO_MS) return null
    return [...previos.slice(0, -1), { ...ultimo, hasta: nuevo.en, veces: (ultimo.veces || 1) + 1 }]
  }
  const todos = [...previos, nuevo]
  return todos.length <= INTENTOS_TOPE ? todos : [todos[0], ...todos.slice(-(INTENTOS_TOPE - 1))]
}

/**
 * «Comprobante verificado» (Bruno, 4-dic): la búsqueda de Mercado Pago muestra un pago con MINUTOS de demora (medido el
 * 4-dic: el de $99.400 de las 14:14 ⛔ aparecía a las ~14:25) y la cajera ⛔ puede esperar («tienen el cliente ahí»). La
 * venta sale en el momento y el pago se ATA DESPUÉS, solo (`api/_caja-atar.js`, el cron). Si en `AVISO_SIN_PAGO_MS` ⛔
 * apareció, mail a Dirección.
 *
 * 🔴 **Después del aviso la venta ⛔ busca más** (10-dic, Zattia): la de Camila de las 12:11 ($45.000, el pago nunca llegó)
 * se llevó a las 17:30 el pago de una venta de Josefina de las 17:25. Ahora sólo le sirve un pago que entró hasta
 * `AVISO_SIN_PAGO_MS` después de la venta (la hora del pago, ⛔ la de la búsqueda: un pago de las 12:50 que MP muestra a las
 * 13:20 se ata igual). Pasado eso, queda para revisar a mano y ⛔ compite con las nuevas.
 */
export const AVISO_SIN_PAGO_MS = 60 * 60 * 1000
/** Hasta cuánto atrás el cron lee ventas con comprobante: sólo para mandar el aviso de las que ⛔ lo tienen. */
export const PENDIENTE_HASTA_MS = 48 * 3600 * 1000

/**
 * Qué pago de MP le toca a cada venta con comprobante que todavía ⛔ tiene uno, y a cuáles hay que avisar.
 * El pago: del monto (±tolerancia), sin tomar, entre `VENTANA_ANTES_MS` antes y `AVISO_SIN_PAGO_MS` después de la venta.
 * 🔑 **Gana el par venta–pago MÁS CERCANO en horario** (10-dic: antes iba de la venta más vieja a la más nueva y la vieja
 * se llevaba el pago de la nueva): con el comprobante en la mano, la clienta transfirió en ese momento. Un pago atado ⛔ se
 * ofrece a otra venta.
 * @param {{ ventas: Array<{ id: string, espera_monto: number|string, creada_en: string, confirmacion?: any }>, pagos: Array<{ id: string, monto: number, cuando: string }>, reclamados: Iterable<string>, ahora: number }} a
 * @returns {{ atar: Array<{ id: string, pago: { id: string, monto: number, cuando: string, diferencia: number } }>, avisar: string[] }}
 */
export function atarPendientes({ ventas, pagos, reclamados, ahora }) {
  if (!Number.isFinite(ahora)) throw new Error('Atar pendientes: falta la hora (ahora)')
  const usados = new Set([...(reclamados || [])].map(String))
  const lista = ventas || []
  const pares = []
  for (const v of lista) {
    const t0 = Date.parse(v.creada_en)
    const objetivo = Number(v.espera_monto)
    if (!Number.isFinite(t0) || !(Math.round(objetivo * 100) > 0)) throw new Error('Atar: faltan el monto o la hora de la venta')
    for (const p of pagos || []) {
      if (usados.has(String(p.id)) || !dentroDeTolerancia(p.monto, objetivo)) continue
      const dt = Date.parse(p.cuando) - t0
      if (dt < -VENTANA_ANTES_MS || dt > AVISO_SIN_PAGO_MS) continue
      pares.push({ v, p, t0, dist: Math.abs(dt) })
    }
  }
  // El más cercano primero; empatados, la venta más vieja (el orden de antes).
  pares.sort((a, b) => a.dist - b.dist || a.t0 - b.t0)
  const atadas = new Map()
  for (const { v, p } of pares) {
    if (atadas.has(v.id) || usados.has(String(p.id))) continue
    usados.add(String(p.id))
    atadas.set(v.id, { ...p, diferencia: diferenciaDe(p.monto, Number(v.espera_monto)) })
  }
  const orden = [...lista].sort((a, b) => Date.parse(a.creada_en) - Date.parse(b.creada_en))
  const atar = orden.filter((v) => atadas.has(v.id)).map((v) => ({ id: v.id, pago: atadas.get(v.id) }))
  const avisar = orden
    .filter((v) => !atadas.has(v.id) && ahora - Date.parse(v.creada_en) >= AVISO_SIN_PAGO_MS && !(v.confirmacion && v.confirmacion.aviso))
    .map((v) => v.id)
  return { atar, avisar }
}
