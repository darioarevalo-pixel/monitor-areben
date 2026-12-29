/**
 * El MAIL de las alertas (Bruno 28-nov): todos los días a las 16 h (19 UTC), a Bruno y a Darío, **también sin novedades**
 * («asi lo vemos mas tranquilo y lo metemos para trabajo del dia siguientes»): si un día ⛔ llega, se nota que algo se cayó.
 * Dice lo NUEVO de las últimas 24 h y cuántas siguen abiertas. Puro: lo arma `api/_alertas.js` (`tarea=mail`).
 * Sin siglas (Bruno 28-nov: «el vocabulario no me convence»).
 */
import { TIPOS } from './core.core.js'
import { TIPOS_CATALOGO } from './catalogo.core.js'
import { TIPOS_PAQUETE } from './pedidos-cancelados.core.js'
import { TIPOS_VENTA_ML } from './venta-ml.core.js'
import { TIPOS_CAMBIO_A_RECIBIR, TIPOS_VUELTA } from '../erp/a-recibir.core.js'

const NOMBRE = { ...TIPOS, ...TIPOS_CATALOGO, ...TIPOS_PAQUETE, ...TIPOS_VUELTA, ...TIPOS_CAMBIO_A_RECIBIR, ...TIPOS_VENTA_ML }
const VIVAS = ['abierta', 'reabierta']
const MARCA = { bdi: 'BDI', zattia: 'Zattia', stunned: 'Stunned' }
const URL = 'https://monitorareben.vercel.app/alertas'
const TOPE = 25

const esc = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const marcaDe = (a) => MARCA[a.linea] || MARCA[a.store] || a.store
const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb']
export function diaAR(iso) {
  const d = new Date(new Date(iso).getTime() - 3 * 3600_000)
  return `${DIAS[d.getUTCDay()]} ${d.getUTCDate()}/${d.getUTCMonth() + 1}`
}

/** ¿Se abrió o se reabrió en las últimas 24 h? */
export function esNueva(a, ahora) {
  if (!VIVAS.includes(a.estado)) return false
  const desde = new Date(new Date(ahora).getTime() - 24 * 3600_000).toISOString()
  const h = Array.isArray(a.historial) ? a.historial : []
  return h.some((x) => (x.que === 'abierta' || x.que === 'reabierta') && String(x.cuando || '') >= desde)
}

const u = (n) => `${n} u`

/** El bloque de la pasada de visibilidad en modo aviso: el título, la bajada y sus listas (enteras: son para revisar). */
function bloqueVisibilidad(p) {
  const titulo = `Visibilidad · ${MARCA[p.tienda] || p.tienda} (prueba: no se tocó nada)`
  if (!p.leida) return { titulo, bajada: 'Hoy no se pudo leer la tienda.', listas: [] }
  const listas = [
    ['Se mostrarían', p.mostrar.map((x) => `${x.nombre} · ${u(x.stock)}`)],
    ['Se ocultarían, sin stock', p.ocultar.map((x) => x.nombre)],
    ['Con stock, esperan foto', p.esperanFoto.map((x) => `${x.nombre} · ${u(x.stock)} · ${x.motivo}`)],
    ['No se pudo revisar la foto', p.sinRevisar.map((x) => `${x.nombre} · ${u(x.stock)}`)],
  ].filter(([, xs]) => xs.length)
  return { titulo, bajada: listas.length ? '' : 'Nada para mostrar ni para ocultar.', listas }
}

/**
 * @param {{ alertas: any[], ahora: string, visibilidad?: any[] }} p   `visibilidad` = los planes de `visibilidad.core.js`
 * @returns {{ asunto: string, html: string, texto: string, nuevas: number, abiertas: number }}
 */
export function armarMailAlertas({ alertas, ahora, visibilidad = [] }) {
  const bloques = visibilidad.map(bloqueVisibilidad)
  const vivas = (alertas || []).filter((a) => VIVAS.includes(a.estado))
  const nuevas = vivas.filter((a) => esNueva(a, ahora))
  const dia = diaAR(ahora)
  const asunto = nuevas.length
    ? `Alertas del monitor · ${dia} · ${nuevas.length} ${nuevas.length === 1 ? 'nueva' : 'nuevas'} · ${vivas.length} abiertas`
    : `Alertas del monitor · ${dia} · sin alertas nuevas · ${vivas.length} abiertas`

  // Lo abierto, por tipo y marca.
  const cuenta = new Map()
  for (const a of vivas) {
    const k = `${NOMBRE[a.tipo] || a.tipo} · ${marcaDe(a)}`
    cuenta.set(k, (cuenta.get(k) || 0) + 1)
  }
  const resumen = [...cuenta.entries()].sort((x, y) => y[1] - x[1])

  // Lo nuevo, agrupado por tipo.
  const grupos = new Map()
  for (const a of nuevas) {
    const k = NOMBRE[a.tipo] || a.tipo
    if (!grupos.has(k)) grupos.set(k, [])
    grupos.get(k).push(a)
  }
  const renglon = (a) => {
    const stock = a.datos && typeof a.datos.stock === 'number' && a.tipo === 'oculto-con-stock' ? ` · ${a.datos.stock} u` : ''
    const re = a.estado === 'reabierta' ? ' (reabierta)' : ''
    return `${a.titulo} · ${marcaDe(a)}${stock}${re}`
  }

  const texto = [
    asunto,
    '',
    nuevas.length ? 'NUEVAS (últimas 24 h)' : 'Sin alertas nuevas en las últimas 24 h.',
    ...[...grupos.entries()].flatMap(([k, xs]) => [`${k} (${xs.length})`, ...xs.slice(0, TOPE).map((a) => `  - ${renglon(a)}`), ...(xs.length > TOPE ? [`  … y ${xs.length - TOPE} más`] : [])]),
    '',
    `ABIERTAS: ${vivas.length}`,
    ...resumen.map(([k, n]) => `  ${k}: ${n}`),
    '',
    ...bloques.flatMap((b) => [b.titulo.toUpperCase(), ...(b.bajada ? [b.bajada] : []), ...b.listas.flatMap(([k, xs]) => [`${k} (${xs.length})`, ...xs.map((x) => `  - ${x}`)]), '']),
    `Ver y resolver: ${URL}`,
  ].join('\n')

  const C = { tinta: '#111827', gris: '#6b7280', borde: '#e5e7eb', indigo: '#4f46e5', fondo: '#eef0f4' }
  const html = `<div style="background:${C.fondo};padding:20px;font-family:Arial,Helvetica,sans-serif;color:${C.tinta}">
<div style="max-width:620px;margin:0 auto;background:#fff;border:1px solid ${C.borde};border-radius:10px;padding:20px">
<h2 style="margin:0 0 4px;font-size:18px">Alertas del monitor · ${esc(dia)}</h2>
<p style="margin:0 0 16px;color:${C.gris};font-size:14px">${nuevas.length ? `${nuevas.length} ${nuevas.length === 1 ? 'nueva' : 'nuevas'} en las últimas 24 h` : 'Sin alertas nuevas en las últimas 24 h'} · ${vivas.length} abiertas</p>
${[...grupos.entries()].map(([k, xs]) => `<h3 style="margin:16px 0 6px;font-size:15px">${esc(k)} (${xs.length})</h3>
<ul style="margin:0;padding-left:18px;font-size:14px">${xs.slice(0, TOPE).map((a) => `<li>${esc(renglon(a))}</li>`).join('')}${xs.length > TOPE ? `<li style="color:${C.gris}">… y ${xs.length - TOPE} más</li>` : ''}</ul>`).join('\n')}
<h3 style="margin:20px 0 6px;font-size:15px">Abiertas: ${vivas.length}</h3>
${resumen.length ? `<table style="border-collapse:collapse;font-size:14px">${resumen.map(([k, n]) => `<tr><td style="padding:2px 16px 2px 0">${esc(k)}</td><td style="text-align:right"><b>${n}</b></td></tr>`).join('')}</table>` : `<p style="font-size:14px;color:${C.gris}">No hay alertas abiertas.</p>`}
${bloques.map((b) => `<h3 style="margin:24px 0 6px;padding-top:16px;border-top:1px solid ${C.borde};font-size:15px">${esc(b.titulo)}</h3>
${b.bajada ? `<p style="font-size:14px;color:${C.gris};margin:0">${esc(b.bajada)}</p>` : ''}${b.listas.map(([k, xs]) => `<p style="margin:12px 0 4px;font-size:14px"><b>${esc(k)} (${xs.length})</b></p>
<ul style="margin:0;padding-left:18px;font-size:14px">${xs.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`).join('\n')}`).join('\n')}
<p style="margin:20px 0 0"><a href="${URL}" style="background:${C.indigo};color:#fff;text-decoration:none;padding:8px 14px;border-radius:8px;font-size:14px">Ver y resolver</a></p>
</div></div>`

  return { asunto, html, texto, nuevas: nuevas.length, abiertas: vivas.length }
}
