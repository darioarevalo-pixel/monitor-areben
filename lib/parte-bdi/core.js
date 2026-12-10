/**
 * **El parte de BDI para Darío** (10-dic-2026): cada mañana, cómo viene la venta mayorista y cómo se
 * vienen vendiendo los últimos ingresos. Puro: recibe lo que leyó `api/_parte-bdi.js` y devuelve
 * asunto, texto y HTML. Lo dispara el reloj de Vercel (`vercel.json`) de lunes a sábado a las 8.
 *
 * Darío: *«me gustaría saber cómo viene todo, inclusive algo de ventas mayoristas diarias»*. Lo pidió
 * después de medir los ingresos a mano (estampadas 12 % a los 6 días, ¿es poco o es normal?). Por eso
 * cada compra se compara contra el RITMO DE REFERENCIA, y no sola.
 *
 * 🔑 El lunes junta el sábado y el domingo (Darío: «el lunes, que junta las ventas del finde»).
 *
 * Las reglas de un mail (todo inline, en tablas, Arial) son las de `lib/parte/html.core.js`.
 */

import { BASE, contraSemana, fechaLarga, plataCorta, entero } from '../parte/formato.core.js'
import { sumarDias } from '../fechas/dia.core.js'

/**
 * **El ritmo de referencia**: % vendido según los días desde que entró la compra. Medido el 10-dic-2026
 * sobre las importaciones de China de agosto (OC-0143/0145/0146/0147, 11.236 u.) y septiembre
 * (OC-1580, 14.185 u.), que terminaron en 92 % y 83 %. Es la vara para decir si una compra va bien.
 */
export const RITMO = [[0, 0], [7, 10], [30, 48], [60, 73], [90, 83], [150, 90]]

/** Cuánto % «debería» llevar vendido una compra de `d` días, interpolando `RITMO`. */
export function esperadoA(d) {
  if (!(d > 0)) return 0
  for (let i = 1; i < RITMO.length; i++) {
    const [d1, p1] = RITMO[i]
    const [d0, p0] = RITMO[i - 1]
    if (d <= d1) return p0 + ((p1 - p0) * (d - d0)) / (d1 - d0)
  }
  return RITMO[RITMO.length - 1][1]
}

/** Cuánto se aparta del ritmo para dejar de decir «en ritmo». */
const MARGEN_ADELANTE = 5
const MARGEN_ATRAS = 8

export function estadoDeRitmo(pct, dias) {
  const esp = esperadoA(dias)
  if (pct >= esp + MARGEN_ADELANTE) return { clave: 'adelante', texto: 'por encima del ritmo', esperado: esp }
  if (pct <= esp - MARGEN_ATRAS) return { clave: 'atras', texto: 'por debajo del ritmo', esperado: esp }
  return { clave: 'ritmo', texto: 'en ritmo', esperado: esp }
}

/**
 * **Qué días cuenta el parte de `hoy`.** Lunes: sábado y domingo. Martes a sábado: el día anterior.
 * (El domingo ⛔ sale, pero si se pide a mano cuenta el sábado.)
 */
export function periodoDelParte(hoy) {
  const [y, m, d] = hoy.split('-').map(Number)
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
  if (dow === 1) return { desde: sumarDias(hoy, -2), hasta: sumarDias(hoy, -1), finde: true }
  const ayer = sumarDias(hoy, -1)
  return { desde: ayer, hasta: ayer, finde: false }
}

/** `[desde, hasta]` una semana antes: la comparación justa (mismo día de la semana). */
export function semanaAntes(p) {
  return { desde: sumarDias(p.desde, -7), hasta: sumarDias(p.hasta, -7) }
}

/** Del 1 del mes de `hasta` hasta `hasta`, y el mismo tramo del mes anterior (recortado a su largo). */
export function tramosDelMes(hasta) {
  const [y, m, d] = hasta.split('-').map(Number)
  const pm = m === 1 ? 12 : m - 1
  const py = m === 1 ? y - 1 : y
  const largoPrev = new Date(Date.UTC(py, pm, 0)).getUTCDate()
  const iso = (yy, mm, dd) => `${yy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`
  return {
    mes: { desde: iso(y, m, 1), hasta },
    mesPasado: { desde: iso(py, pm, 1), hasta: iso(py, pm, Math.min(d, largoPrev)) },
  }
}

/** Suma las filas diarias `{ dia, plata, pedidos, fundas }` que caen en `[desde, hasta]`. */
export function sumarTramo(filas, t) {
  const r = { plata: 0, pedidos: 0, fundas: 0 }
  for (const f of filas) {
    if (f.dia < t.desde || f.dia > t.hasta) continue
    r.plata += Number(f.plata) || 0
    r.pedidos += Number(f.pedidos) || 0
    r.fundas += Number(f.fundas) || 0
  }
  return r
}

/** Desde cuántos diseños una compra muestra «los que más se venden» y «los más lentos». */
export const MIN_DISENOS_LISTA = 6
/** Qué parte de lo que entró tiene que quedar para que un diseño sin ventas se marque como frenado. */
export const MIN_QUEDA_FRENADO = 0.25

const pct = (a, b) => (b > 0 ? (a / b) * 100 : 0)
const nombreCorto = (n) => String(n || '').replace(/\s+CASE\b/i, '').replace(/\s+/g, ' ').trim()
const tituloCaso = (n) => nombreCorto(n).toLowerCase().replace(/(^|[\s&-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase())

/**
 * Arma el resumen de UNA compra a partir de sus diseños. `disenos`: `{ nombre, entro, vendido, queda,
 * ult7, enPeriodo, costo }`. `dias`: desde que entró.
 */
export function resumirCompra(c) {
  const ds = c.disenos
  const entro = ds.reduce((s, x) => s + x.entro, 0)
  const vendido = ds.reduce((s, x) => s + x.vendido, 0)
  const queda = ds.reduce((s, x) => s + Math.max(0, x.queda), 0)
  const parado = ds.reduce((s, x) => s + Math.max(0, x.queda) * (x.costo || 0), 0)
  const enPeriodo = ds.reduce((s, x) => s + x.enPeriodo, 0)
  const p = pct(vendido, entro)
  const conPct = ds.map((x) => ({ ...x, pct: pct(x.vendido, x.entro) })).sort((a, b) => b.pct - a.pct)
  // Frenado = sin ventas en 7 días y con stock que pesa (un diseño casi agotado que ⛔ vende no preocupa).
  const frenados = c.dias >= 7 ? conPct.filter((x) => x.ult7 <= 0 && x.queda >= Math.max(10, x.entro * MIN_QUEDA_FRENADO)) : []
  // Con pocos diseños, mejores y más lentos se pisan: se listan sólo desde MIN_DISENOS_LISTA.
  const listar = ds.length >= MIN_DISENOS_LISTA
  return {
    fecha: c.fecha, dias: c.dias, cantidadDisenos: ds.length, nombres: ds.map((x) => x.nombre), entro, vendido, queda, parado, enPeriodo,
    pct: p, ritmo: estadoDeRitmo(p, c.dias),
    mejores: listar ? conPct.slice(0, 3) : [], peores: listar ? conPct.slice(-3).reverse() : [],
    frenados,
  }
}

/** Etiqueta de la compra: «4-dic · 16 diseños». */
function etiquetaCompra(r) {
  const [, m, d] = r.fecha.split('-').map(Number)
  const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
  // Hasta 4 diseños se nombran: «18-nov · Plaid» dice más que «18-nov · 1 diseño».
  const que = r.nombres.length <= 4 ? r.nombres.map(tituloCaso).join(', ') : `${r.cantidadDisenos} diseños`
  return `${d}-${MES[m - 1]} · ${que}`
}

function etiquetaPeriodo(p) {
  if (p.desde === p.hasta) return fechaLarga(p.hasta)
  return `${fechaLarga(p.desde)} y ${fechaLarga(p.hasta)}`
}

const C = {
  pagina: '#eef0f4', carta: '#ffffff', borde: '#e5e7eb', tinta: '#111827', texto: '#374151', gris: '#6b7280', fondoGris: '#f3f4f6',
  indigo: '#4f46e5', rojo: '#dc2626', rojoFondo: '#fef2f2', verde: '#15803d', verdeFondo: '#f0fdf4', ambar: '#b45309', ambarFondo: '#fffbeb',
}
const FUENTE = 'Arial,Helvetica,sans-serif'
const esc = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const chip = (texto, color, fondo) =>
  `<span style="display:inline-block;padding:1px 7px;margin:2px 3px 2px 0;border-radius:9px;background:${fondo};color:${color};font-size:12px">${esc(texto)}</span>`
function chipDelta(d, contra) {
  if (!d || d.pct == null) return chip(`sin datos ${contra}`, C.gris, C.fondoGris)
  const [col, fon] = d.pct > 0 ? [C.verde, C.verdeFondo] : d.pct < 0 ? [C.rojo, C.rojoFondo] : [C.gris, C.fondoGris]
  return chip(`${d.texto} ${contra}`, col, fon)
}
const RITMO_COLOR = { adelante: [C.verde, C.verdeFondo], ritmo: [C.gris, C.fondoGris], atras: [C.rojo, C.rojoFondo] }
const fila = (html) => `<tr><td style="padding:14px 20px;border-top:1px solid ${C.borde};font-family:${FUENTE}">${html}</td></tr>`
const titulo = (t) => `<div style="font-size:12px;color:${C.gris};text-transform:uppercase;letter-spacing:.04em;margin-bottom:6px">${esc(t)}</div>`
const renglon = (izq, der, extra = '') =>
  `<tr><td style="font-size:13px;color:${C.texto};padding:3px 0">${izq}</td><td align="right" style="font-size:13px;color:${C.tinta};padding:3px 0;white-space:nowrap">${der}</td></tr>${extra}`
const tabla = (c) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse">${c}</table>`

/** Cuántos clientes y diseños se listan como mucho. */
export const TOPE_CLIENTES = 10
export const TOPE_DISENOS = 5
/** Desde cuántos días sin comprar se marca «volvió». */
export const DIAS_VOLVIO = 45

/**
 * @param {{
 *   hoy: string,
 *   periodo: { desde: string, hasta: string, finde: boolean },
 *   diarias: { dia: string, plata: number, pedidos: number, fundas: number }[],
 *   clientes: { nombre: string, plata: number, fundas: number, diasSinComprar: number|null, primera: boolean }[],
 *   disenos: { nombre: string, fundas: number }[],
 *   compras: { fecha: string, dias: number, disenos: any[] }[],
 *   problemas: string[],
 * }} d
 */
export function armarParteBdi(d) {
  const p = d.periodo
  const ant = semanaAntes(p)
  const { mes, mesPasado } = tramosDelMes(p.hasta)
  const ahora = sumarTramo(d.diarias, p)
  const antes = sumarTramo(d.diarias, ant)
  const enMes = sumarTramo(d.diarias, mes)
  const enMesPasado = sumarTramo(d.diarias, mesPasado)
  const dSem = contraSemana(ahora.plata, antes.plata)
  const dMes = contraSemana(enMes.plata, enMesPasado.plata)
  const compras = d.compras.map(resumirCompra).sort((a, b) => (a.fecha < b.fecha ? 1 : -1))
  const paradoTotal = compras.reduce((s, c) => s + c.parado, 0)
  const cuando = p.finde ? 'el finde' : 'ayer'

  const asunto = `BDI · mayorista ${cuando}: ${plataCorta(ahora.plata)} (${ahora.pedidos} ${ahora.pedidos === 1 ? 'pedido' : 'pedidos'})${compras[0] ? ` · último ingreso ${Math.round(compras[0].pct)}%` : ''}`

  // ── Texto plano ───────────────────────────────────────────────────────────────────────────
  const T = []
  T.push(`BDI — ${etiquetaPeriodo(p)}`, '')
  T.push(`MAYORISTA ${cuando.toUpperCase()}: ${plataCorta(ahora.plata)} · ${ahora.pedidos} pedidos · ${entero(ahora.fundas)} fundas (${dSem.texto} vs. semana pasada)`)
  T.push(`Mes: ${plataCorta(enMes.plata)} (${dMes.texto} vs. mismo tramo del mes pasado)`)
  for (const c of d.clientes.slice(0, TOPE_CLIENTES)) T.push(`  · ${c.nombre}: ${plataCorta(c.plata)} (${entero(c.fundas)} f.)${c.primera ? ' — primera compra' : c.diasSinComprar >= DIAS_VOLVIO ? ` — volvió tras ${c.diasSinComprar} días` : ''}`)
  if (d.clientes.length > TOPE_CLIENTES) T.push(`  y ${d.clientes.length - TOPE_CLIENTES} más`)
  if (d.disenos.length) T.push(`Lo más pedido: ${d.disenos.slice(0, TOPE_DISENOS).map((x) => `${tituloCaso(x.nombre)} ${x.fundas}`).join(' · ')}`)
  T.push('', `ÚLTIMOS INGRESOS (queda al costo ${plataCorta(paradoTotal)})`)
  for (const c of compras) {
    T.push(`${etiquetaCompra(c)}: ${Math.round(c.pct)}% vendido a los ${c.dias} días — ${c.ritmo.texto} (lo normal: ${Math.round(c.ritmo.esperado)}%). ${cuando === 'ayer' ? 'Ayer' : 'El finde'}: ${entero(c.enPeriodo)}. Queda ${entero(c.queda)} (${plataCorta(c.parado)}).`)
    if (c.mejores.length) T.push(`  Mejores: ${c.mejores.map((x) => `${tituloCaso(x.nombre)} ${Math.round(x.pct)}%`).join(', ')}`)
    if (c.peores.length) T.push(`  Más lentos: ${c.peores.map((x) => `${tituloCaso(x.nombre)} ${Math.round(x.pct)}%`).join(', ')}`)
    if (c.frenados.length) T.push(`  Sin ventas en 7 días: ${c.frenados.map((x) => tituloCaso(x.nombre)).join(', ')}`)
  }
  if (d.problemas.length) T.push('', `No se pudo leer: ${d.problemas.join(' · ')}`)
  const texto = T.join('\n')

  // ── HTML ──────────────────────────────────────────────────────────────────────────────────
  const marcaCliente = (c) => (c.primera ? ` ${chip('primera compra', C.indigo, '#eef2ff')}` : c.diasSinComprar >= DIAS_VOLVIO ? ` ${chip(`volvió · ${c.diasSinComprar} días`, C.verde, C.verdeFondo)}` : '')
  const clientesHtml = d.clientes.length
    ? tabla(d.clientes.slice(0, TOPE_CLIENTES).map((c) => renglon(`${esc(c.nombre)}${marcaCliente(c)}`, `${esc(plataCorta(c.plata))} <span style="color:${C.gris};font-size:12px">· ${entero(c.fundas)} f.</span>`)).join(''))
      + (d.clientes.length > TOPE_CLIENTES ? `<div style="font-size:12px;color:${C.gris};margin-top:4px">y ${d.clientes.length - TOPE_CLIENTES} más</div>` : '')
    : `<div style="font-size:13px;color:${C.gris}">No entraron pedidos.</div>`
  const disenosHtml = d.disenos.length
    ? `<div style="margin-top:10px;font-size:12px;color:${C.gris}">Lo más pedido</div><div>${d.disenos.slice(0, TOPE_DISENOS).map((x) => chip(`${tituloCaso(x.nombre)} · ${x.fundas}`, C.texto, C.fondoGris)).join('')}</div>`
    : ''

  const mayoristaHtml = fila(`${titulo(`Mayorista · ${cuando}`)}
<div style="font-size:24px;font-weight:bold;color:${C.tinta}">${esc(plataCorta(ahora.plata))}</div>
<div style="font-size:13px;color:${C.texto};margin:2px 0 6px">${ahora.pedidos} ${ahora.pedidos === 1 ? 'pedido' : 'pedidos'} · ${entero(ahora.fundas)} fundas</div>
<div>${chipDelta(dSem, 'vs. semana pasada')}</div>
<div style="font-size:13px;color:${C.texto};margin:8px 0 10px">En el mes: <b>${esc(plataCorta(enMes.plata))}</b> ${chipDelta(dMes, 'vs. mes pasado')}</div>
${clientesHtml}${disenosHtml}`)

  const compraHtml = (c) => {
    const [col, fon] = RITMO_COLOR[c.ritmo.clave]
    const lista = (rotulo, xs, conPct = true) => (xs.length
      ? `<div style="font-size:12px;color:${C.gris};margin-top:6px">${rotulo}</div><div>${xs.map((x) => chip(conPct ? `${tituloCaso(x.nombre)} ${Math.round(x.pct)}%` : tituloCaso(x.nombre), C.texto, C.fondoGris)).join('')}</div>` : '')
    return fila(`<div style="font-size:15px;font-weight:bold;color:${C.tinta}">${esc(etiquetaCompra(c))} <span style="font-weight:normal;font-size:12px;color:${C.gris}">hace ${c.dias} días</span></div>
<div style="margin:6px 0 4px"><span style="font-size:20px;font-weight:bold;color:${C.tinta}">${Math.round(c.pct)}%</span> <span style="font-size:13px;color:${C.texto}">vendido</span> ${chip(`${c.ritmo.texto} · lo normal ${Math.round(c.ritmo.esperado)}%`, col, fon)}</div>
<div style="font-size:13px;color:${C.texto}">${p.finde ? 'El finde' : 'Ayer'}: ${entero(c.enPeriodo)} · Queda ${entero(c.queda)} de ${entero(c.entro)} (${esc(plataCorta(c.parado))} al costo)</div>
${lista('Los que más se venden', c.mejores)}${lista('Los más lentos', c.peores)}${c.frenados.length ? `<div style="margin-top:6px;padding:6px 10px;border-radius:8px;background:${C.rojoFondo};color:${C.rojo};font-size:12px">Sin ventas en 7 días: ${esc(c.frenados.map((x) => tituloCaso(x.nombre)).join(', '))}</div>` : ''}`)
  }

  const html = `<!doctype html><html><head><meta charset="utf-8"></head>
<body style="margin:0;padding:0;background:${C.pagina}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.pagina}"><tr><td align="center" style="padding:16px 8px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:${C.carta};border-radius:12px;border:1px solid ${C.borde}">
<tr><td style="padding:18px 20px 10px;font-family:${FUENTE}"><div style="font-size:12px;color:${C.gris};text-transform:uppercase;letter-spacing:.04em">BDI · ${esc(etiquetaPeriodo(p))}</div></td></tr>
${mayoristaHtml}
${fila(`${titulo('Últimos ingresos')}<div style="font-size:13px;color:${C.texto}">Queda al costo: <b>${esc(plataCorta(paradoTotal))}</b>. «Lo normal» es cómo se vendieron las importaciones de agosto y septiembre.</div>`)}
${compras.map(compraHtml).join('\n')}
${d.problemas.length ? fila(`<div style="font-size:12px;color:${C.rojo}">No se pudo leer: ${esc(d.problemas.join(' · '))}</div>`) : ''}
<tr><td style="padding:12px 20px 18px;border-top:1px solid ${C.borde};font-family:${FUENTE}"><a href="${BASE}" style="color:${C.indigo};text-decoration:none;font-weight:bold;font-size:13px">Abrir el Monitor →</a></td></tr>
</table></td></tr></table></body></html>`

  return { asunto, texto, html, compras, ahora, antes, enMes, enMesPasado }
}
