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

import { contraSemana, fechaLarga, plataCorta, entero } from '../parte/formato.core.js'
import { sumarDias } from '../fechas/dia.core.js'
import { dibujarParteBdi } from './html.core.js'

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
    todos: conPct, mejores: listar ? conPct.slice(0, 3) : [], peores: listar ? conPct.slice(-3).reverse() : [],
    frenados,
  }
}

const MES_CORTO = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const MES_LARGO = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre']
const DIA_INICIAL = ['D', 'L', 'M', 'M', 'J', 'V', 'S']
const diaSemana = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay() }

/** Título de la compra: «4 dic, 16 diseños» o, hasta 4, sus nombres («18 nov, Plaid»). */
function tituloCompra(r) {
  const [, m, d] = r.fecha.split('-').map(Number)
  const que = r.nombres.length <= 4 ? r.nombres.map(tituloCaso).join(', ') : `${r.cantidadDisenos} diseños`
  return `${d} ${MES_CORTO[m - 1]}, ${que}`
}

function etiquetaPeriodo(p) {
  if (p.desde === p.hasta) return fechaLarga(p.hasta)
  return `${fechaLarga(p.desde)} y ${fechaLarga(p.hasta)}`
}

/** Cuántos clientes y diseños se listan como mucho (en el texto plano). */
export const TOPE_CLIENTES = 10
export const TOPE_DISENOS = 5
/** Desde cuántos días sin comprar se marca «volvió». */
export const DIAS_VOLVIO = 45
/** Cuántos días muestran las barritas de arriba. */
export const DIAS_BARRITAS = 7

/**
 * @param {{
 *   hoy: string,
 *   periodo: { desde: string, hasta: string, finde: boolean },
 *   diarias: { dia: string, plata: number, pedidos: number, fundas: number }[],
 *   clientes: { nombre: string, plata: number, fundas: number, diasSinComprar: number|null, primera: boolean }[],
 *   disenos: { nombre: string, fundas: number }[],
 *   compras: { fecha: string, dias: number, disenos: any[] }[],
 *   fotos?: Record<string, string>,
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
  const compras = d.compras.map(resumirCompra).sort((a, b) => (a.fecha < b.fecha ? 1 : -1)).map((c) => ({ ...c, titulo: tituloCompra(c) }))
  const paradoTotal = compras.reduce((s, c) => s + c.parado, 0)
  const cuando = p.finde ? 'el finde' : 'ayer'

  // Las barritas: los últimos días hábiles (⛔ domingos: casi nunca hay pedidos y achican todo).
  const barras = []
  for (let dia = p.hasta; barras.length < DIAS_BARRITAS; dia = sumarDias(dia, -1)) {
    if (diaSemana(dia) === 0 && dia !== p.hasta) continue
    barras.unshift({ dia, inicial: DIA_INICIAL[diaSemana(dia)], plata: sumarTramo(d.diarias, { desde: dia, hasta: dia }).plata, ultimo: dia >= p.desde })
  }

  const asunto = `BDI · mayorista ${cuando}: ${plataCorta(ahora.plata)} (${ahora.pedidos} ${ahora.pedidos === 1 ? 'pedido' : 'pedidos'})${compras[0] ? ` · último ingreso ${Math.round(compras[0].pct)}%` : ''}`

  // ── Texto plano (para los clientes de mail que ⛔ muestran HTML) ──
  const T = []
  T.push(`BDI, ${etiquetaPeriodo(p)}`, '')
  T.push(`Mayorista ${cuando}: ${plataCorta(ahora.plata)}, ${ahora.pedidos} pedidos, ${entero(ahora.fundas)} fundas (${dSem.texto} que la semana pasada)`)
  T.push(`${MES_LARGO[Number(mes.desde.slice(5, 7)) - 1]}: ${plataCorta(enMes.plata)} (${dMes.texto})`)
  for (const c of d.clientes.slice(0, TOPE_CLIENTES)) T.push(`  ${c.nombre}: ${plataCorta(c.plata)}${c.primera ? ' (nuevo)' : c.diasSinComprar >= DIAS_VOLVIO ? ` (volvió, ${c.diasSinComprar} días)` : ''}`)
  if (d.clientes.length > TOPE_CLIENTES) T.push(`  y ${d.clientes.length - TOPE_CLIENTES} más`)
  if (d.disenos.length) T.push(`Lo más pedido: ${d.disenos.slice(0, TOPE_DISENOS).map((x) => `${tituloCaso(x.nombre)} ${x.fundas}`).join(', ')}`)
  T.push('', `Ingresos (${plataCorta(paradoTotal)} parados al costo)`)
  for (const c of compras) {
    T.push(`${c.titulo}: ${Math.round(c.pct)}% a los ${c.dias} días, lo normal ${Math.round(c.ritmo.esperado)}%. Quedan ${entero(c.queda)} (${plataCorta(c.parado)}).`)
    if (c.mejores.length) T.push(`  Mejores: ${c.mejores.map((x) => `${tituloCaso(x.nombre)} ${Math.round(x.pct)}%`).join(', ')}`)
    if (c.peores.length) T.push(`  Más lentos: ${c.peores.map((x) => `${tituloCaso(x.nombre)} ${Math.round(x.pct)}%`).join(', ')}`)
    if (c.frenados.length) T.push(`  Sin ventas en 7 días: ${c.frenados.map((x) => tituloCaso(x.nombre)).join(', ')}`)
  }
  if (d.problemas.length) T.push('', `No se pudo leer: ${d.problemas.join(', ')}`)
  const texto = T.join('\n')

  const [, mh, dh] = p.hasta.split('-').map(Number)
  const html = dibujarParteBdi({
    fechaCorta: p.desde === p.hasta ? `${['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'][diaSemana(p.hasta)]} ${dh} de ${MES_LARGO[mh - 1].toLowerCase()}` : `Finde ${Number(p.desde.slice(8))} y ${dh} de ${MES_LARGO[mh - 1].toLowerCase()}`,
    cuando, cuandoMayus: p.finde ? 'El finde' : 'Ayer',
    ahora, dSem, enMes, dMes, barras,
    mesNombre: MES_LARGO[Number(mes.desde.slice(5, 7)) - 1], mesPasadoNombre: MES_LARGO[Number(mesPasado.desde.slice(5, 7)) - 1].toLowerCase(),
    clientes: d.clientes, disenos: d.disenos, diasVolvio: DIAS_VOLVIO,
    compras, paradoTotal, fotos: d.fotos || {}, problemas: d.problemas,
  })

  return { asunto, texto, html, compras, ahora, antes, enMes, enMesPasado }
}
