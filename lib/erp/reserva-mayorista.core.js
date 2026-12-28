/**
 * EL VENCIMIENTO DE LA RESERVA de un pedido mayorista de Stunned que entró por el catálogo (Bruno 28-dic: 48 horas; «sabado y domingo no va,
 * pq se coordina el pago»; los feriados tampoco; un mail un día antes, sólo a él). Lo puro; el reloj está en `api/_erp-mayorista-vencer.js`.
 *
 * 🔑 Nunca se anula sin haber avisado: el vencimiento se FIJA al salir el mail (`fijarVencimiento`), con `MIN_AVISO_H` de aire aunque el mail
 * salga tarde. Los feriados son los de `lib/calendario/fechas.core.js`; un puente que salga por decreto se suma allá.
 */
import { feriadosDe } from '../crm/agenda.core.js'
import { codigoPedido } from './mayorista.core.js'

export const HORAS_RESERVA = 48
export const HORAS_HASTA_AVISO = 24
export const MIN_AVISO_H = 20
export const MOTIVO_VENCIDO = 'Venció la reserva de 48 horas'

const HORA = 3600e3, DIA = 24 * HORA, AR = -3 * HORA // Argentina ⛔ cambia la hora

/** ¿Ese día (AAAA-MM-DD) ⛔ corre el plazo? Navidad va aparte: en el calendario es una fecha comercial, ⛔ `feriado`. */
const esFeriado = (dia) => dia.endsWith('-12-25') || feriadosDe([Number(dia.slice(0, 4))]).has(dia)

/** `desde` + `horas`, sin contar sábado, domingo ni feriados (hora argentina). @param {Date|string|number} desde @param {number} horas @returns {Date} */
export function sumarHorasHabiles(desde, horas) {
  let t = new Date(desde).getTime() + AR
  if (!Number.isFinite(t)) throw new Error('fecha inválida')
  let faltan = horas * HORA
  for (;;) {
    const dia = new Date(t).getUTCDay(), manana = (Math.floor(t / DIA) + 1) * DIA
    if (dia === 0 || dia === 6 || esFeriado(new Date(t).toISOString().slice(0, 10))) { t = manana; continue }
    if (faltan <= manana - t) return new Date(t + faltan - AR)
    faltan -= manana - t
    t = manana
  }
}

/** ¿Es un pedido que puede vencer? Del catálogo, vivo, sin preparar, sin ningún pago y sin cuenta corriente. (La factura la mira el reloj.) */
export function puedeVencer(p) {
  return p.origen === 'catalogo' && p.etapa === 'pedido' && !!p.venta_id && p.pago === 'sin_pagar' && p.cuenta !== true
}

/** ¿Qué toca con este pedido ahora? @returns {'nada'|'avisar'|'anular'|'olvidar'} `olvidar` = ya ⛔ puede vencer: se borra lo fijado */
export function queToca(p, ahora) {
  const t = new Date(ahora).getTime(), fijado = p.vence ? new Date(p.vence).getTime() : NaN
  if (!puedeVencer(p)) return p.vence ? 'olvidar' : 'nada'
  if (Number.isFinite(fijado)) return t >= fijado ? 'anular' : 'nada'
  return t >= sumarHorasHabiles(p.recibido_en, HORAS_HASTA_AVISO).getTime() ? 'avisar' : 'nada'
}

/** Cuándo vence, dicho al avisar: a las 48 horas, o más tarde si el aviso salió tarde. */
export function fijarVencimiento(recibido_en, ahora) {
  return new Date(Math.max(sumarHorasHabiles(recibido_en, HORAS_RESERVA).getTime(), sumarHorasHabiles(ahora, MIN_AVISO_H).getTime()))
}

const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const plata = (n) => `$${Number(n).toLocaleString('es-AR', { maximumFractionDigits: 2 })}`
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
/** «martes 29/12 a las 15:30» @param {Date} f */
export function cuando(f) {
  const d = new Date(f.getTime() + AR), dos = (n) => String(n).padStart(2, '0')
  return `${DIAS[d.getUTCDay()]} ${d.getUTCDate()}/${d.getUTCMonth() + 1} a las ${dos(d.getUTCHours())}:${dos(d.getUTCMinutes())}`
}

/** El mail. 🔴 El nombre y el teléfono los escribió un desconocido en el catálogo: van escapados y ⛔ en el asunto. */
export function mailPorVencer(pedidos) {
  const uno = pedidos.length === 1
  const asunto = uno ? `Mayorista Stunned: el pedido ${codigoPedido(pedidos[0].numero)} está por vencer` : `Mayorista Stunned: ${pedidos.length} pedidos están por vencer`
  const pie = 'Si ya pagó, cargá el pago en Ventas › Mayorista y no se anula. Si no, se anula solo y los productos vuelven a estar disponibles.'
  const filas = pedidos.map((p) => ({ titulo: `${codigoPedido(p.numero)}: ${plata(p.total)}, ${p.unidades} ${Number(p.unidades) === 1 ? 'unidad' : 'unidades'}`, quien: p.quien || 'Sin nombre', vence: `Vence el ${cuando(p.vence)}` }))
  return {
    asunto,
    texto: [uno ? 'Este pedido no tiene ningún pago cargado.' : 'Estos pedidos no tienen ningún pago cargado.', ...filas.map((f) => `${f.titulo}\n${f.quien}\n${f.vence}`), pie].join('\n\n'),
    html: `<p>${uno ? 'Este pedido no tiene ningún pago cargado.' : 'Estos pedidos no tienen ningún pago cargado.'}</p>${filas.map((f) => `<p><b>${esc(f.titulo)}</b><br>${esc(f.quien)}<br>${esc(f.vence)}</p>`).join('')}<p>${pie}</p>`,
  }
}
