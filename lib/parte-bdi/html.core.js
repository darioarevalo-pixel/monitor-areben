/**
 * **El dibujo del parte de BDI.** Puro: recibe el modelo que arma `core.js` y devuelve el HTML.
 *
 * Darío, 10-dic-2026, viendo la primera versión: *«la parte estética se ve re mal… no tiene nada y
 * muchísimo texto»*. Por eso el protagonista son **las fotos de los diseños con su % abajo**: de un
 * vistazo se ve qué se vende y qué no, sin leer nombres. Cada compra es una barra con una rayita en
 * «lo normal» (el ritmo de ago/sep). El resto, callado.
 *
 * Reglas de un mail (las de `lib/parte/html.core.js`): todo inline y en tablas, ⛔ SVG ni base64,
 * fotos por URL pública (weserv, jpg). DM Sans se pide, pero Gmail cae a Arial: el diseño ⛔ depende
 * de la fuente.
 */

import { BASE, plataCorta, entero } from '../parte/formato.core.js'
import { LOGOS } from '../parte/fotos.core.js'

// Los tokens del Monitor (`app/tokens.css`): lienzo, tinta del sidebar, índigo de acento.
const C = {
  lienzo: '#eaeff5', carta: '#ffffff', tinta: '#0f1729', texto: '#334155', gris: '#64748b', suave: '#94a3b8', linea: '#e2e8f0', vacio: '#eef2f7',
  indigo: '#4f46e5', indigoSuave: '#c7d2fe', verde: '#15803d', verdeFondo: '#dcfce7', rojo: '#dc2626', rojoFondo: '#fee2e2',
}
const F = "'DM Sans',Arial,Helvetica,sans-serif"
const esc = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const T = (c, estilo = '') => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;${estilo}">${c}</table>`
const COLOR_RITMO = { adelante: C.verde, ritmo: C.indigo, atras: C.rojo }
const PALABRA_RITMO = { adelante: 'Va bien', ritmo: 'Normal', atras: 'Va lento' }
const nombreCorto = (n) => String(n || '').replace(/\s+CASE\b/i, '').replace(/\s+/g, ' ').trim().toLowerCase().replace(/(^|[\s&-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase())

/** La foto cuadrada de un diseño, o un cuadrado con la inicial si la tienda ⛔ la tiene. */
function foto(url, nombre, lado) {
  if (url) return `<img src="${esc(url)}" width="${lado}" height="${lado}" alt="${esc(nombreCorto(nombre))}" style="display:block;width:${lado}px;height:${lado}px;border-radius:10px;object-fit:cover;background:${C.vacio}">`
  return `<div style="width:${lado}px;height:${lado}px;line-height:${lado}px;border-radius:10px;background:${C.vacio};color:${C.suave};text-align:center;font:bold 18px ${F}">${esc(nombreCorto(nombre).charAt(0))}</div>`
}

/** Una tira de fotos con un dato abajo de cada una. `items`: `{ nombre, url, dato, color }`. */
function tira(items, lado = 64) {
  if (!items.length) return ''
  const celdas = items.map((x) => `<td valign="top" style="padding:0 8px 0 0;width:${lado}px">${foto(x.url, x.nombre, lado)}
<div style="font:bold 13px ${F};color:${x.color || C.tinta};margin-top:4px">${esc(x.dato)}</div>
<div style="font:11px ${F};color:${C.gris};width:${lado}px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">${esc(nombreCorto(x.nombre))}</div></td>`).join('')
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse"><tr>${celdas}</tr></table>`
}

/**
 * La barra de una compra: lo vendido pintado del color del ritmo y una rayita oscura en «lo normal».
 * En un mail ⛔ hay posicionamiento: son celdas con ancho en %.
 */
function barra(pct, esperado, color) {
  const v = Math.max(0, Math.min(100, Math.round(pct)))
  const e = Math.max(1, Math.min(99, Math.round(esperado)))
  // La rayita de «lo normal» es el borde izquierdo de la celda que empieza ahí: una celda propia de
  // 2 px se aplasta cuando las demás suman 100 %.
  const celda = (w, fondo, marca = false) => (w > 0 ? `<td width="${w}%" style="background:${fondo};height:10px;font-size:0;line-height:0;${marca ? `border-left:3px solid ${C.tinta};` : ''}">&nbsp;</td>` : '')
  const partes = v < e
    ? celda(v, color) + celda(e - v, C.vacio) + celda(100 - e, C.vacio, true)
    : v === e
      ? celda(e, color) + celda(100 - e, C.vacio, true)
      : celda(e, color) + celda(v - e, color, true) + celda(100 - v, C.vacio)
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse"><tr>${partes}</tr></table>`
}

/** Las barritas de los últimos días: el último, índigo; los anteriores, índigo claro. */
function barritas(dias) {
  const max = Math.max(1, ...dias.map((d) => d.plata))
  const ALTO = 44
  const cols = dias.map((d) => {
    const h = Math.max(2, Math.round((d.plata / max) * ALTO))
    return `<td valign="bottom" align="center" style="padding:0 2px">
<div style="width:14px;height:${h}px;border-radius:3px;background:${d.ultimo ? C.indigo : C.indigoSuave};font-size:0;line-height:0">&nbsp;</div>
<div style="font:11px ${F};color:${d.ultimo ? C.tinta : C.suave};margin-top:4px">${esc(d.inicial)}</div></td>`
  }).join('')
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;height:${ALTO + 18}px"><tr>${cols}</tr></table>`
}

function pastilla(texto, color, fondo) {
  return `<span style="display:inline-block;padding:3px 9px;border-radius:999px;background:${fondo};color:${color};font:bold 12px ${F}">${esc(texto)}</span>`
}

const bloque = (html, arriba = true) => `<tr><td style="padding:22px 20px;${arriba ? `border-top:1px solid ${C.linea};` : ''}font-family:${F}">${html}</td></tr>`
const subtitulo = (t, extra = '') => `<div style="font:bold 17px ${F};color:${C.tinta};margin:0 0 12px">${esc(t)}${extra ? ` <span style="font-weight:normal;font-size:13px;color:${C.gris}">${esc(extra)}</span>` : ''}</div>`

/** @param {any} m el modelo de `armarParteBdi` */
export function dibujarParteBdi(m) {
  const fotoDe = (n) => (m.fotos && m.fotos[String(n || '').toUpperCase().trim()]) || null
  const delta = (d, contra) => {
    if (!d || d.pct == null) return ''
    const [col, fon] = d.pct > 0 ? [C.verde, C.verdeFondo] : d.pct < 0 ? [C.rojo, C.rojoFondo] : [C.gris, C.vacio]
    return pastilla(`${d.pct > 0 ? '+' : d.pct < 0 ? '−' : '±'}${Math.abs(d.pct)}% ${contra}`, col, fon)
  }

  // ── Arriba: la plata del día y los últimos días ──
  const logo = LOGOS.bdi
  const cabecera = `<tr><td style="padding:20px 20px 0;font-family:${F}">${T(`<tr>
<td><img src="${esc(logo.url)}" height="${logo.alto}" alt="BDI" style="display:block;height:${logo.alto}px"></td>
<td align="right" style="font:13px ${F};color:${C.gris}">${esc(m.fechaCorta)}</td></tr>`)}</td></tr>`

  const heroe = bloque(T(`<tr>
<td valign="bottom">
<div style="font:13px ${F};color:${C.gris}">Mayorista ${esc(m.cuando)}</div>
<div style="font:bold 40px/1.1 ${F};color:${C.tinta};letter-spacing:-.02em;margin:4px 0 6px">${esc(plataCorta(m.ahora.plata))}</div>
<div style="font:14px ${F};color:${C.texto};margin-bottom:10px">${m.ahora.pedidos} ${m.ahora.pedidos === 1 ? 'pedido' : 'pedidos'}, ${entero(m.ahora.fundas)} u.</div>
${delta(m.dSem, 'que la semana pasada')}
</td>
<td valign="bottom" align="right" width="130">${barritas(m.barras)}</td></tr>`)
    + `<div style="font:13px ${F};color:${C.gris};margin-top:14px">${esc(m.mesNombre)}: <b style="color:${C.tinta}">${esc(plataCorta(m.enMes.plata))}</b> ${m.dMes && m.dMes.pct != null ? `(${m.dMes.pct > 0 ? '+' : m.dMes.pct < 0 ? '−' : '±'}${Math.abs(m.dMes.pct)}% que ${esc(m.mesPasadoNombre)} a esta altura)` : ''}</div>`, false)

  // ── Quién compró ──
  const TOPE = 6
  const etiqueta = (c) => (c.primera ? pastilla('Nuevo', C.indigo, '#e0e7ff') : c.diasSinComprar >= m.diasVolvio ? pastilla(`Volvió, ${c.diasSinComprar} días`, C.verde, C.verdeFondo) : '')
  const clientes = m.clientes.length
    ? bloque(subtitulo('Quién compró') + T(m.clientes.slice(0, TOPE).map((c) => `<tr>
<td style="padding:7px 0;border-bottom:1px solid ${C.linea};font:14px ${F};color:${C.texto}">${esc(c.nombre)} ${etiqueta(c)}</td>
<td align="right" style="padding:7px 0;border-bottom:1px solid ${C.linea};font:bold 14px ${F};color:${C.tinta};white-space:nowrap">${esc(plataCorta(c.plata))}</td></tr>`).join(''))
      + (m.clientes.length > TOPE ? `<div style="font:13px ${F};color:${C.gris};margin-top:8px">Y ${m.clientes.length - TOPE} más</div>` : ''))
    : bloque(subtitulo('Quién compró') + `<div style="font:14px ${F};color:${C.gris}">Nadie.</div>`)

  const pedido = m.disenos.length
    ? bloque(subtitulo('Lo más pedido') + tira(m.disenos.slice(0, 5).map((x) => ({ nombre: x.nombre, url: fotoDe(x.nombre), dato: `${x.fundas} u.` })), 52))
    : ''

  // ── Los ingresos ──
  const compra = (c) => {
    const color = COLOR_RITMO[c.ritmo.clave]
    const colorPct = (x) => (x.pct >= c.ritmo.esperado ? C.verde : x.pct < c.ritmo.esperado / 2 ? C.rojo : C.tinta)
    // Hasta 4 diseños se muestran todos; más, los 3 que más se venden y los 3 más lentos.
    const muestra = c.cantidadDisenos <= 4 ? c.todos : [...c.mejores, ...c.peores]
    const fotos = tira(muestra.map((x) => ({ nombre: x.nombre, url: fotoDe(x.nombre), dato: `${Math.round(x.pct)}%`, color: colorPct(x) })), muestra.length > 4 ? 44 : 56)
    return `<tr><td style="padding:18px 20px;border-top:1px solid ${C.linea};font-family:${F}">
${T(`<tr><td style="font:bold 15px ${F};color:${C.tinta}">${esc(c.titulo)}</td>
<td align="right" style="font:bold 22px ${F};color:${color};white-space:nowrap">${Math.round(c.pct)}%</td></tr>
<tr><td style="font:12px ${F};color:${C.gris};padding-bottom:8px">Hace ${c.dias} días</td>
<td align="right" style="font:12px ${F};color:${color};padding-bottom:8px;white-space:nowrap">${esc(PALABRA_RITMO[c.ritmo.clave])}</td></tr>`)}
${barra(c.pct, c.ritmo.esperado, color)}
<div style="font:13px ${F};color:${C.texto};margin:8px 0 12px">${esc(m.cuandoMayus)} ${entero(c.enPeriodo)}. Quedan ${entero(c.queda)} (${esc(plataCorta(c.parado))})</div>
${fotos}
${c.frenados.length ? `<div style="font:13px ${F};color:${C.rojo};margin-top:10px">Sin ventas en 7 días: ${esc(c.frenados.map((x) => nombreCorto(x.nombre)).join(', '))}</div>` : ''}
</td></tr>`
  }
  const ingresosCab = bloque(subtitulo('Ingresos', `${plataCorta(m.paradoTotal)} parados al costo`)
    + `<div style="font:12px ${F};color:${C.gris}"><span style="display:inline-block;width:2px;height:12px;background:${C.tinta};vertical-align:middle"></span>&nbsp; lo normal (agosto y septiembre)</div>`)

  const problemas = m.problemas.length ? bloque(`<div style="font:13px ${F};color:${C.rojo}">No se pudo leer: ${esc(m.problemas.join(', '))}</div>`) : ''

  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;700&display=swap" rel="stylesheet"></head>
<body style="margin:0;padding:0;background:${C.lienzo}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.lienzo}"><tr><td align="center" style="padding:16px 8px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:${C.carta};border-radius:16px">
${cabecera}
${heroe}
${clientes}
${pedido}
${ingresosCab}
${m.compras.map(compra).join('\n')}
${problemas}
<tr><td style="padding:16px 20px 22px;border-top:1px solid ${C.linea};font:13px ${F}"><a href="${BASE}" style="color:${C.indigo};text-decoration:none;font-weight:bold">Abrir el Monitor</a></td></tr>
</table></td></tr></table></body></html>`
}
