/** El dibujo del aviso de fotos de Zattia. Puro. Reglas de un mail: todo inline y en tablas, fotos por URL. */
import { LOGOS, miniatura } from '../parte/fotos.core.js'
import { adminBaseUrl } from '../tienda.core.js'

const C = { lienzo: '#eaeff5', carta: '#ffffff', tinta: '#0f1729', texto: '#334155', gris: '#64748b', linea: '#e2e8f0', indigo: '#4f46e5', indigoFondo: '#e0e7ff', rojo: '#dc2626', verde: '#15803d', fluo: '#39ff14' }
const F = "'DM Sans',Arial,Helvetica,sans-serif"
const esc = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const lindo = (n) => String(n || '').toLowerCase().replace(/(^|\s)(\p{L})/gu, (_, a, b) => a + b.toUpperCase())
const cuantos = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`
const lista = (x) => x.colores.map((c) => `${lindo(c.color)} (${c.stock} u.)`).join(', ')
const faltan = (x) => (x.alguno ? `Falta alguno: ${lista(x)}` : `Sin foto: ${lista(x)}`)
const malas = (x) => (x.verdes === x.total ? 'Solo tiene la foto del proveedor: ocultar' : `Eliminar ${cuantos(x.verdes, 'foto', 'fotos')} del proveedor`)

const fila = (x, texto, color, borde) => `<tr><td width="68" valign="top" style="padding:10px 0;border-top:1px solid ${C.linea}"><img src="${esc(miniatura(x.foto, 56))}" width="56" height="56" alt="" style="display:block;border-radius:10px;${borde ? `border:2px solid ${C.fluo};` : ''}"></td>
<td valign="middle" style="padding:10px 0;border-top:1px solid ${C.linea};font-family:${F}"><a href="${esc(`${adminBaseUrl('zattia')}/${x.id}`)}" style="font:bold 15px ${F};color:${C.tinta};text-decoration:none">${esc(lindo(x.nombre))}</a>${x.nuevo ? ` <span style="padding:2px 8px;border-radius:999px;background:${C.indigoFondo};color:${C.indigo};font:bold 11px ${F}">Nuevo</span>` : ''}
<div style="font:14px/1.4 ${F};color:${color};margin-top:2px">${esc(texto)}</div></td></tr>`
const seccion = (titulo, filas) => `<tr><td style="padding:22px 20px 12px"><div style="font:bold 18px ${F};color:${C.tinta};margin-bottom:10px">${esc(titulo)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${filas}</table></td></tr>`

/** @param {{conVerde:any[], sinFoto:any[], sinMirar:number, fecha:string}} m */
export function armarAvisoFotos(m) {
  const partes = []
  if (m.conVerde.length) partes.push(cuantos(m.conVerde.length, 'publicado con borde verde', 'publicados con borde verde'))
  if (m.sinFoto.length) partes.push(cuantos(m.sinFoto.length, 'producto con colores sin foto', 'productos con colores sin foto'))
  if (!partes.length) partes.push('revisión incompleta')
  const asunto = `Fotos Zattia: ${partes.join(' y ')}`
  const aviso = m.sinMirar ? `No se pudieron revisar ${m.sinMirar} fotos: puede faltar algún borde verde.` : ''
  const texto = [
    asunto, '',
    ...(m.conVerde.length ? ['BORDE VERDE A LA VENTA', ...m.conVerde.map((x) => `- ${lindo(x.nombre)}: ${malas(x)}`), ''] : []),
    ...(m.sinFoto.length ? ['COLORES SIN FOTO', ...m.sinFoto.map((x) => `- ${lindo(x.nombre)}${x.nuevo ? ' [nuevo]' : ''}: ${faltan(x)}`), ''] : []),
    aviso,
  ].join('\n').trim()
  const verde = m.conVerde.length
    ? seccion('Con borde verde a la venta', m.conVerde.map((x) => fila(x, malas(x), C.rojo, true)).join(''))
    : m.sinMirar ? '' : `<tr><td style="padding:18px 20px 0;font:15px ${F};color:${C.verde}">Ningún producto a la venta con borde verde.</td></tr>`
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;700&display=swap" rel="stylesheet"></head>
<body style="margin:0;padding:0;background:${C.lienzo}"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.lienzo}"><tr><td align="center" style="padding:16px 8px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:${C.carta};border-radius:16px">
<tr><td style="padding:20px 20px 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td><img src="${esc(LOGOS.zattia.url)}" height="32" alt="Zattia" style="display:block;height:32px"></td><td align="right" style="font:13px ${F};color:${C.gris}">${esc(m.fecha)}</td></tr></table></td></tr>
${verde}
${m.sinFoto.length ? seccion('Colores a la venta sin foto', m.sinFoto.map((x) => fila(x, faltan(x), C.texto)).join('')) : ''}
${aviso ? `<tr><td style="padding:0 20px 20px;font:13px ${F};color:${C.rojo}">${esc(aviso)}</td></tr>` : ''}
</table></td></tr></table></body></html>`
  return { asunto, texto, html }
}
