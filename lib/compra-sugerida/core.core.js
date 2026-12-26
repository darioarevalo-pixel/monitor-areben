/**
 * Compra sugerida: el cálculo. JS plano porque lo importa `api/_compras-flores.js` (Node, sin el compilador de Next);
 * `core.ts` lo re-exporta tipado.
 *
 * Son dos pasos, y ése es el corte entre el servidor y el celular:
 *   1. `armarRitmos` (servidor): de las ventas y el stock de cada día, cuánto vende cada variante en una SEMANA NORMAL.
 *   2. `sugerir` (celular): con los días a cubrir, lo que hay, lo que está en camino y lo que contestó el proveedor, cuánto
 *      pedir. Corre sin señal.
 *
 * 🔑 El ritmo cuenta sólo los días CON stock: lo que se agotó ⛔ vende poco, ⛔ tuvo qué vender.
 * 🔑 Es la misma cuenta que `/reposicion` (visita.mjs). Un solo cálculo: si cambia uno, cambia el otro.
 */
import { masDias, normal } from '../compras-flores/core.core.js'
import {
  CERRADO, CORTES, CURVA_GENERAL, DIAS_SI_REPONE, ESTIRA, EVENTO, INICIALES, NO_SE_PIDE, OFERTA, REGLAS_VACIAS, SEMANA_NORMAL, SEMANAS_FUERTES, TOPE_SI_REPONE,
} from './reglas.core.js'

const suma = (a, f) => a.reduce((s, x) => s + f(x), 0)
const DIA_MS = 86_400_000
const PROPIOS = new Set(['ZATTIA', 'AREBEN', 'STUNNED'])
/** Cuánta historia de ventas entra en la cuenta. */
export const DIAS_DE_HISTORIA = 130

/** @param {Record<string, object> | null | undefined} guardadas  por nombre normalizado, como las manda el servidor */
export const reglasDe = (guardadas, proveedor) => guardadas?.[normal(proveedor)] || INICIALES[normal(proveedor)] || REGLAS_VACIAS
export const curvaDe = (reglas) => reglas.curva || CURVA_GENERAL
const esTalle = (n) => /^\d\d$/.test(n)
const pega = (que, nombre) => ` ${normal(nombre)} `.includes(` ${normal(que)} `)

/** El precio de lista de un producto en un día: online y, si no hay, local. */
function listaPorDia(precios) {
  const h = new Map()
  for (const p of [...precios].sort((a, b) => (a.dia < b.dia ? -1 : a.dia > b.dia ? 1 : 0))) {
    if (!h.has(p.producto)) h.set(p.producto, { online: [], local: [] })
    h.get(p.producto)[p.lista]?.push(p)
  }
  return (producto, dia) => {
    for (const k of ['online', 'local']) {
      const a = h.get(producto)?.[k]
      if (!a?.length) continue
      let r = a[0]
      for (const x of a) if (x.dia <= dia) r = x
      return Number(r.precio)
    }
    return 0
  }
}

/**
 * Cuánto pesa cada día: 1 es una semana normal. En una fuerte (Navidad) todo el catálogo vende más, y eso ⛔ es que un
 * producto se haya vuelto ganador.
 */
function pesosDe(dias, vendidas, conStock) {
  const tasa = ({ desde, hasta }) => {
    const w = dias.filter((d) => d >= desde && d <= hasta)
    const den = suma(w, (d) => conStock[d] || 0)
    return den ? suma(w, (d) => vendidas[d] || 0) / den : 0
  }
  const base = tasa(SEMANA_NORMAL)
  const fuertes = SEMANAS_FUERTES.map((s) => ({ ...s, peso: (base && tasa(s) / base) || 1 }))
  return Object.fromEntries(dias.map((d) => [d, CERRADO.includes(d) ? 0 : fuertes.find((s) => d >= s.desde && d <= s.hasta)?.peso ?? 1]))
}

/**
 * De lo que vendió y tuvo cada variante, su ritmo y su nivel. Sólo los proveedores con Compra sugerida.
 *
 * @param {object} x
 * @param {string} x.hoy
 * @param {{ id, nombre, codigo, sku, proveedor }[]} x.productos  `proveedor` es el NOMBRE
 * @param {{ producto, variante, nombre }[]} x.variantes
 * @param {Map<string, number>} x.stock                      `producto|variante` → unidades de hoy
 * @param {{ dia, producto, variante, cantidad, precio }[]} x.ventas
 * @param {{ dia, producto, variante, unidades }[]} x.fotos  el stock de cada día, hasta que empezó el libro del ERP
 * @param {{ dia, producto, variante, unidades, ingreso }[]} x.movimientos
 * @param {{ producto, lista, precio, dia }[]} x.precios
 * @param {Record<string, object>} x.reglas  las guardadas, por nombre de proveedor normalizado
 * @returns {Record<string, object[]>} por nombre de proveedor
 */
export function armarRitmos({ hoy, productos, variantes, stock, ventas, fotos, movimientos, precios, reglas: guardadas }) {
  const D90 = masDias(hoy, -89)
  const D30 = masDias(hoy, -29)
  const D7 = masDias(hoy, -6)
  const viejo = masDias(hoy, -DIAS_DE_HISTORIA)
  const clave = (p, v, d) => `${p}|${v}|${d}`

  // ── Ventas por día: [a lista, de evento, en oferta]. Un regalo (precio 0) ⛔ cuenta.
  const listaDe = listaPorDia(precios)
  const V = new Map()
  for (const v of ventas) {
    const precio = Number(v.precio)
    if (!(precio > 0) || v.dia < viejo || v.dia > hoy) continue
    const l = listaDe(v.producto, v.dia)
    const baja = l ? 1 - precio / l : 0
    const k = clave(v.producto, v.variante, v.dia)
    const o = V.get(k) || [0, 0, 0]
    o[baja >= OFERTA ? 2 : baja >= EVENTO ? 1 : 0] += v.cantidad
    V.set(k, o)
  }
  const vendidasEl = (p, v, d) => { const x = V.get(clave(p, v, d)); return x ? x[0] + x[1] : 0 }

  // ── El stock de cada día: la foto hasta donde llega, y de ahí en más el libro hacia atrás desde hoy.
  const F = new Map(fotos.map((x) => [clave(x.producto, x.variante, x.dia), x.unidades]))
  const M = new Map(movimientos.map((x) => [clave(x.producto, x.variante, x.dia), x.unidades]))
  const ultimaFoto = fotos.reduce((a, x) => (x.dia > a ? x.dia : a), '')
  const primero = [...fotos, ...movimientos].reduce((a, x) => (x.dia < a ? x.dia : a), hoy)
  const inicio = primero > viejo ? primero : viejo
  const dias = []
  for (let d = inicio; d <= hoy; d = masDias(d, 1)) dias.push(d)

  const susVariantes = new Map()
  for (const v of variantes) {
    if (!susVariantes.has(v.producto)) susVariantes.set(v.producto, [])
    susVariantes.get(v.producto).push(v)
  }
  const ST = new Map()
  const conStock = {}
  const vendidas = {}
  for (const p of productos) {
    if (!p.proveedor || PROPIOS.has(normal(p.proveedor))) continue
    for (const v of susVariantes.get(p.id) || []) {
      let queda = stock.get(`${p.id}|${v.variante}`) || 0
      const st = {}
      for (let i = dias.length - 1; i >= 0; i--) {
        const d = dias[i]
        const k = clave(p.id, v.variante, d)
        if (d > ultimaFoto) { st[d] = queda; queda -= M.get(k) || 0 } else st[d] = F.get(k) || 0
        if (st[d] > 0) conStock[d] = (conStock[d] || 0) + 1
        vendidas[d] = (vendidas[d] || 0) + vendidasEl(p.id, v.variante, d)
      }
      ST.set(`${p.id}|${v.variante}`, st)
    }
  }
  const peso = pesosDe(dias, vendidas, conStock)

  // ── Cuándo entró cada producto, y qué entró en cada variante.
  const ingresos = new Map()
  const aparece = new Map()
  const vio = (p, d) => { if (!aparece.has(p) || d < aparece.get(p)) aparece.set(p, d) }
  for (const f of fotos) vio(f.producto, f.dia)
  for (const m of movimientos) {
    vio(m.producto, m.dia)
    if (!(m.ingreso > 0)) continue
    if (!ingresos.has(m.producto)) ingresos.set(m.producto, [])
    ingresos.get(m.producto).push({ dia: m.dia, variante: m.variante, unidades: m.ingreso })
  }

  const salida = {}
  for (const p of productos) {
    const reglas = reglasDe(guardadas, p.proveedor || '')
    if (reglas.cantidad === 'no') continue
    let vs = (susVariantes.get(p.id) || []).map((v) => ({ id: v.variante, n: String(v.nombre || '').trim(), st: Math.max(0, stock.get(`${p.id}|${v.variante}`) || 0) }))
    let evento = 0
    let aLista = 0
    for (const v of vs) {
      Object.assign(v, { v7: 0, v30: 0, v90: 0, oferta: 0, tot: 0, e30: 0, u30: 0, eT: 0, uT: 0, dT: 0, l30: 0, lT: 0, cuando: [] })
      const st = ST.get(`${p.id}|${v.id}`) || {}
      let ayer = 0
      for (let d = viejo; d <= hoy; d = masDias(d, 1)) {
        const x = V.get(clave(p.id, v.id, d))
        const u = x ? x[0] + x[1] : 0
        if (x) {
          v.tot += u
          if (d >= D90) { v.v90 += u; v.oferta += x[2]; aLista += x[0]; evento += x[1] }
          if (d >= D30) v.v30 += u
          if (d >= D7) v.v7 += u
          if (u > 0) v.cuando.push(d)
        }
        if (d < inicio) continue
        const s = st[d]
        const habia = ayer > 0 || s > 0 || x
        ayer = s
        if (!habia) continue
        v.dT++; v.eT += peso[d]; v.uT += u; v.lT += x ? x[0] : 0
        if (d >= D30) { v.e30 += peso[d]; v.u30 += u; v.l30 += x ? x[0] : 0 }
      }
    }
    const S = (k) => suma(vs, (v) => v[k])
    const g = { st: S('st'), v7: S('v7'), v30: S('v30'), v90: S('v90'), oferta: S('oferta'), tot: S('tot') }
    if (!g.tot && !g.oferta) continue

    const entro = (ingresos.get(p.id) || []).sort((a, b) => (a.dia < b.dia ? -1 : 1))
    const ventas1 = vs.flatMap((v) => v.cuando).sort()[0]
    // El día que apareció. Si ya estaba cuando empezó el registro del stock, o se había agotado antes, es de antes: `viejo`.
    const visto = aparece.get(p.id)
    const desde = [visto && visto > primero ? visto : null, entro[0]?.dia].filter(Boolean).sort()[0] || viejo
    const jean = vs.some((v) => esTalle(v.n))
    const curva = curvaDe(reglas)
    const esEvento = evento > aLista && evento >= 3

    // ── De dónde sale el ritmo: los últimos 30 días; casi sin stock, toda la historia; agotado hace rato, desde que entró.
    const activas = vs.filter((v) => v.dT > 0 || v.cuando.length)
    const prom = (k) => suma(activas, (v) => v[k]) / Math.max(1, activas.length)
    let [U, E, L] = ['u30', 'e30', 'l30']
    let base = '30'
    if (prom('e30') < 8) { [U, E, L] = ['uT', 'eT', 'lT']; base = 'historia' }
    if (E === 'eT' && prom('eT') < 5) {
      for (const v of activas) {
        const a = v.cuando[0]
        const b = v.cuando[v.cuando.length - 1]
        v.eV = a ? Math.max(14, (Date.parse(b) - Math.max(Date.parse(desde), Date.parse(a) - 7 * DIA_MS)) / DIA_MS) : 14
      }
      ;[U, E, L] = ['tot', 'eV', null]
      base = 'agotado'
    }
    // Si más de la mitad fue en evento, cuenta sólo lo vendido a precio de lista.
    if (esEvento && L) U = L
    for (const v of vs) { v.u = v[U] || 0; v.e = v[E] || 0 }
    const u = suma(activas, (v) => v.u)
    let sem
    if (jean) {
      const den = suma(vs, (v) => v.e * (curva[v.n] || 0))
      sem = den ? 7 * u / Math.max(den, 5) : 0
      for (const t in curva) if (!vs.some((v) => v.n === t)) vs.push({ id: null, n: t, st: 0, v7: 0, v30: 0, v90: 0, tot: 0, u: 0, e: 0, cuando: [] })
      vs = vs.filter((v) => curva[v.n] || v.tot || v.st).sort((a, b) => Number(a.n) - Number(b.n))
      for (const v of vs) v.r = sem * (curva[v.n] || 0)
    } else {
      const med = u / Math.max(1, suma(activas, (v) => v.e))
      for (const v of vs) v.r = activas.includes(v) ? 7 * (v.u + 7 * med) / (v.e + 7) : 0
      sem = suma(vs, (v) => v.r)
    }

    // ── Lo que voló: 3 o más vendidas y agotado en 7 días o menos desde que entró. En «7 días» ya ⛔ aparece.
    for (const v of vs) {
      const st = ST.get(`${p.id}|${v.id}`)
      if (!st) continue
      const s = (d) => st[d] || 0
      for (let i = 1; i < dias.length; i++) {
        if (!(s(dias[i - 1]) <= 0 && s(dias[i]) + vendidasEl(p.id, v.id, dias[i]) >= 2)) continue
        let n = 0
        for (let j = i; j < Math.min(i + 7, dias.length); j++) {
          n += vendidasEl(p.id, v.id, dias[j])
          if (s(dias[j]) > 0) continue
          if (n >= 3) v.volo = { unidades: n, dias: j - i + 1 }
          break
        }
      }
    }
    const nivel = (r, vendio, c, min) => (esEvento || vendio < min ? null : r >= c.super ? 'super' : r >= c.ganador ? 'ganador' : null)
    for (const v of vs) {
      v.nivel = jean ? nivel(sem, g.tot, CORTES.jean, CORTES.jean.vendidas)
        : nivel(v.r, v.tot, CORTES.color, v.volo ? CORTES.color.vendidasSiVolo : CORTES.color.vendidas)
    }

    const reciente = desde >= masDias(hoy, -40)
    const fuera = [...NO_SE_PIDE, ...reglas.noSePide].some((que) => pega(que, p.nombre)) ? 'No se pide'
      : !g.v90 ? 'Sin ventas en 90 días'
        : g.oferta > g.v90 && g.oferta >= 4 ? 'Se vendió en oferta' : null
    const corte = masDias(hoy, -60)
    const porDia = new Map()
    for (const x of entro) {
      if (!porDia.has(x.dia)) porDia.set(x.dia, {})
      const n = vs.find((v) => v.id === x.variante)?.n
      if (n != null) porDia.get(x.dia)[n] = (porDia.get(x.dia)[n] || 0) + x.unidades
    }
    // El primer ingreso es el lanzamiento, salvo que el producto ya se vendiera de antes.
    const diasDeIngreso = [...porDia.keys()].sort()
    const reingreso = diasDeIngreso.filter((d) => ventas1 && d > ventas1).at(-1) || null
    ;(salida[p.proveedor] ??= []).push({
      id: p.id, nombre: String(p.nombre).trim(), codigo: p.codigo || null, sku: p.sku || null, jean, base, evento: esEvento, oferta: g.oferta, reciente, fuera,
      v7: g.v7, v30: g.v30, v90: g.v90, sem,
      // Vende bien, o es nuevo y arrancó bien.
      gana: sem >= 1.5 || (sem >= 1 && (reciente || g.tot < 5) && u >= 2),
      // Ganador agotado: se sugiere aunque lleve más de 30 días sin stock.
      ganador: g.v90 >= 6 && sem >= 1 && !esEvento,
      // La primera vez que se vio. La historia de ventas tiene tope: si ya se vendía al empezar, ⛔ se sabe.
      lanzamiento: visto && visto > primero ? [visto, ventas1].filter(Boolean).sort()[0] : ventas1 && ventas1 > masDias(viejo, 14) ? ventas1 : null,
      ultimaVenta: vs.flatMap((v) => v.cuando).sort().at(-1) || null,
      reingreso: reingreso ? {
        dia: reingreso, unidades: suma(Object.values(porDia.get(reingreso)), (n) => n),
        vendidas: suma(vs, (v) => (v.id ? suma(dias.filter((d) => d >= reingreso), (d) => vendidasEl(p.id, v.id, d)) : 0)),
      } : null,
      ingresos: diasDeIngreso.filter((d) => d >= corte).map((dia) => ({ dia, variantes: porDia.get(dia) })),
      variantes: vs.filter((v) => v.st || v.tot || v.r > 0 || jean).map((v) => ({
        n: v.n, st: v.st, v7: v.v7, v30: v.v30, v90: v.v90, tot: v.tot, u: v.u, r: v.r, nivel: v.nivel, ...(v.volo ? { volo: v.volo } : {}),
      })),
    })
  }
  return salida
}

/** Cuánto pedir para que haya `necesita`. Por color, 3 o nada («1u de cada uno, terrible»); por talle, desde 1. */
function cantidad(v, necesita, g, reglas) {
  if (g.jean) return necesita >= 0.7 ? Math.max(reglas.minimo, Math.round(necesita)) : 0
  const hace = necesita >= 1.5 || (necesita >= 1 && !v.st && v.u >= 2) || (necesita >= 0.7 && v.v30 > 0 && g.sem >= 0.5)
  return hace ? Math.max(/^(XS|S|M|L|XL) - /i.test(v.n) ? 2 : 3, Math.round(necesita)) : 0
}

/**
 * Cuánto pedir de un producto.
 *
 * @param {object} g          uno de `armarRitmos`
 * @param {object} reglas  las del proveedor (`reglasDe`)
 * @param {number} diasElegidos
 * @param {object} [o]
 * @param {Record<string, number>} [o.camino]  en camino, por variante
 * @param {Record<string, object>} [o.respuestas]  lo que contestó el proveedor, por variante (`respuestasDe`)
 * @param {boolean} [o.largo]  el súper ganador, con la segunda cantidad
 */
export function sugerir(g, reglas, diasElegidos, { camino = {}, respuestas = {}, largo = false } = {}) {
  const sinCantidad = reglas.cantidad === 'sin'
  const base = reglas.reponeSiempre ? Math.min(diasElegidos, DIAS_SI_REPONE) : diasElegidos
  const estira = (n) => (reglas.reponeSiempre ? Math.min(n, TOPE_SI_REPONE) : n)
  const st = suma(g.variantes, (v) => v.st)
  const vs = g.variantes.map((v) => {
    const encamino = camino[v.n] || 0
    const dias = Math.round(base * (v.nivel ? estira(ESTIRA[v.nivel]) : 1))
    const necesita = v.r * dias / 7 - v.st - encamino
    return { ...v, camino: encamino, dias, necesita, pedir: cantidad(v, necesita, g, reglas) }
  })
  // Vende bien y la falta está repartida entre colores: 3 al que más le falta, hasta cubrir.
  if (!g.jean && g.sem >= 1.5) {
    for (const v of [...vs].sort((a, b) => b.necesita - a.necesita)) {
      const falta = suma(vs, (x) => Math.max(0, x.necesita) - x.pedir)
      if (falta < 1.5 || v.necesita < 0.7) break
      if (!v.pedir) v.pedir = 3
    }
  }
  if (!sinCantidad) {
    for (const v of vs) {
      // «Una que vendió en 90 días pero no en 30 ni en 7 no puede sugerirse», salvo el ganador agotado (Bruno, 25-dic).
      const vale = (g.jean ? g.v30 : v.v30) || (g.ganador && !v.st)
      if (!vale) v.pedir = 0
      if (v.nivel !== 'super' || reglas.reponeSiempre) continue
      const dias = Math.round(base * ESTIRA.superLargo)
      const necesita = v.r * dias / 7 - v.st - v.camino
      const mas = !vale ? 0 : g.jean ? cantidad(v, necesita, g, reglas) : necesita >= 1.5 ? Math.max(3, Math.round(necesita)) : 0
      v.largo = { dias, necesita, pedir: Math.max(v.pedir, mas) }
    }
  }

  const total = suma(vs, (v) => v.pedir)
  const agotada = vs.some((v) => !v.st && v.tot)
  const cubre = g.sem ? Math.round(7 * st / g.sem) : 99
  let grupo = 'no'
  let motivo = ''
  if (g.fuera) motivo = g.fuera
  else if (!sinCantidad && !g.v30 && !total) motivo = 'Sin ventas en 30 días'
  else if ((g.gana && (sinCantidad || total >= (g.jean ? 4 : 3))) || (!sinCantidad && g.sem >= 0.5 && total >= 2)) grupo = 'pedir'
  else if (g.gana && !agotada) motivo = 'Alcanza el stock'
  else if (g.gana || (g.sem >= 0.5 && agotada)) { grupo = 'mirar'; motivo = st ? 'Alcanza el stock' : 'Vende poco' }
  else if (g.sem >= 0.5 && cubre < base) { grupo = 'mirar'; motivo = 'Vende más lento, queda poco' }
  else motivo = g.sem >= 0.5 ? 'Alcanza el stock' : 'Vende lento'

  // Una variante nueva, sin ventas para la curva: completar el mínimo, en los modelos que se piden.
  if (grupo === 'pedir') {
    for (const n of g.jean ? reglas.nuevas : []) {
      if (n.modelo && normal(g.nombre).split(' ')[0] !== normal(n.modelo)) continue
      let v = vs.find((x) => x.n === n.nombre)
      if (!v) vs.push(v = { n: n.nombre, st: 0, v7: 0, v30: 0, v90: 0, tot: 0, u: 0, r: 0, nivel: null, dias: 0, camino: camino[n.nombre] || 0 })
      v.nueva = true
      v.necesita = n.minimo - v.st - v.camino
      v.pedir = Math.max(0, v.necesita)
    }
  }

  // Lo que el proveedor ⛔ tiene ⛔ suma en ninguna de las dos.
  const hay = vs.filter((v) => !respuestas[v.n])
  const opciones = vs.some((v) => v.largo) ? [
    { largo: false, dias: vs.find((v) => v.largo).dias, unidades: suma(hay, (v) => v.pedir) },
    { largo: true, dias: vs.find((v) => v.largo).largo.dias, unidades: suma(hay, (v) => (v.largo ? v.largo.pedir : v.pedir)) },
  ] : null
  for (const v of vs) {
    if (largo && v.largo) { v.dias = v.largo.dias; v.necesita = v.largo.necesita; v.pedir = v.largo.pedir }
    delete v.largo
    // Lo que se pediría si el proveedor tuviera, y lo que se sugiere.
    v.falta = v.pedir
    v.respuesta = respuestas[v.n] || null
    if (v.respuesta) v.pedir = 0
  }
  const unidades = suma(vs, (v) => v.pedir)
  const niveles = vs.map((v) => v.nivel)
  const seSugiere = grupo === 'pedir' || (grupo === 'mirar' && !!sinCantidad)
  return {
    ...g, variantes: vs, st, grupo, motivo, cubre, opciones, unidades, falta: suma(vs, (v) => v.falta),
    nivel: niveles.includes('super') ? 'super' : niveles.includes('ganador') || g.ganador ? 'ganador' : null,
    // Sin stock · Poco stock · Proveedor sin stock · No se sugieren
    lista: !unidades && vs.some((v) => v.respuesta) ? 'proveedor' : !seSugiere ? 'no' : st ? 'poco' : 'sin',
  }
}

/**
 * Reparte un total entre las variantes que el proveedor tiene, según su curva. Es para un modelo nuevo o un proveedor nuevo:
 * lo que ya se vende tiene su propia sugerencia. Lo que se devuelve siempre suma `total`.
 */
export function repartir(total, reglas, hay) {
  const curva = curvaDe(reglas)
  const nuevas = reglas.nuevas.filter((n) => hay.includes(n.nombre))
  const salida = Object.fromEntries(variantesDe(reglas).map((n) => [n, 0]))
  const con = hay.filter((n) => curva[n])
  let queda = Math.max(0, Math.round(total) || 0)
  for (const n of nuevas) { salida[n.nombre] = con.length ? Math.min(n.minimo, queda) : queda; queda -= salida[n.nombre] }
  if (!con.length) return salida
  const peso = suma(con, (n) => curva[n])
  const justo = con.map((n) => queda * curva[n] / peso)
  const entero = justo.map(Math.floor)
  const sobra = queda - suma(entero, (n) => n)
  justo.map((x, i) => [x - entero[i], i]).sort((a, b) => b[0] - a[0]).slice(0, sobra).forEach(([, i]) => { entero[i]++ })
  con.forEach((n, i) => { salida[n] = entero[i] })
  return salida
}

/** Las variantes que se pueden repartir: las de la curva y las que el proveedor sumó. */
export const variantesDe = (reglas) => [...new Set([...Object.keys(curvaDe(reglas)), ...reglas.nuevas.map((n) => n.nombre)])]

const TALLE = /^\d\d$/
/** El primer motivo por el que unas reglas ⛔ se pueden guardar, o `''`. */
export function errorDeReglas(r) {
  if (!['con', 'sin', 'no'].includes(r?.cantidad)) return 'Falta si va con cantidad.'
  const curva = r.curva ? Object.entries(r.curva) : []
  if (r.curva && !curva.length) return 'Falta la curva.'
  if (curva.some(([n]) => !TALLE.test(n))) return 'Las variantes de la curva son de dos números.'
  if (curva.some(([, x]) => !(x > 0 && x <= 1))) return 'Cada variante de la curva va con su porcentaje.'
  if (curva.length && Math.abs(suma(curva, ([, x]) => x) - 1) > 0.005) return `La curva suma ${Math.round(suma(curva, ([, x]) => x) * 100)} %, tiene que sumar 100 %.`
  if (!(Number.isInteger(r.minimo) && r.minimo >= 1 && r.minimo <= 20)) return 'El mínimo va de 1 a 20.'
  const nuevas = r.nuevas || []
  if (nuevas.some((n) => !TALLE.test(n.nombre))) return 'Las variantes nuevas son de dos números.'
  if (nuevas.some((n) => !(Number.isInteger(n.minimo) && n.minimo >= 1 && n.minimo <= 20))) return 'El mínimo de una variante nueva va de 1 a 20.'
  if (new Set(nuevas.map((n) => n.nombre)).size !== nuevas.length) return 'Hay una variante nueva repetida.'
  const ya = nuevas.find((n) => curvaDe(r)[n.nombre])
  return ya ? `${ya.nombre} ya está en la curva.` : ''
}

/** Sólo los campos que se conocen, con su forma: es lo que se guarda y lo que se lee. */
export function limpiarReglas(r) {
  const palabra = (x) => normal(String(x || '')).slice(0, 60)
  return {
    cantidad: r?.cantidad, reponeSiempre: !!r?.reponeSiempre,
    curva: r?.curva && typeof r.curva === 'object' ? Object.fromEntries(Object.entries(r.curva).slice(0, 20).map(([n, x]) => [n.trim(), Number(x)])) : null,
    minimo: Number(r?.minimo),
    nuevas: (Array.isArray(r?.nuevas) ? r.nuevas : []).slice(0, 10).map((n) => ({ nombre: String(n?.nombre || '').trim(), minimo: Number(n?.minimo), modelo: palabra(n?.modelo) })),
    noSePide: [...new Set((Array.isArray(r?.noSePide) ? r.noSePide : []).map(palabra).filter(Boolean))].slice(0, 60),
  }
}

export const RESPUESTAS = ['sin_stock', 'discontinuado', 'repone']

/** El primer motivo por el que una respuesta ⛔ se puede guardar, o `''`. */
export function errorDeRespuesta(r) {
  if (!String(r?.proveedor || '').trim()) return 'Falta el proveedor.'
  if (!String(r.producto_id || '').trim()) return 'Falta el producto.'
  if (!RESPUESTAS.includes(r.respuesta)) return 'Falta lo que contestó el proveedor.'
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(r.fecha || ''))) return 'Falta la fecha.'
  return ''
}

/**
 * Lo que vale hoy de lo que contestó el proveedor, por variante. Manda lo último: de la variante o de todo el producto.
 * «Proveedor sin stock» se cae solo cuando esa variante vuelve a entrar; «Discontinuado», ⛔.
 */
export function respuestasDe(g, respuestas) {
  const suyas = respuestas.filter((r) => String(r.producto_id) === String(g.id)).sort((a, b) => (a.fecha + (a.creado_en || '') < b.fecha + (b.creado_en || '') ? -1 : 1))
  const salida = {}
  const nombres = [...new Set([...g.variantes.map((v) => v.n), ...suyas.map((r) => r.variante).filter(Boolean)])]
  for (const n of nombres) {
    const r = suyas.filter((x) => !x.variante || x.variante === n).at(-1)
    if (!r || r.respuesta === 'repone') continue
    if (r.respuesta === 'sin_stock' && (g.ingresos || []).some((i) => i.dia > r.fecha && i.variantes[n] > 0)) continue
    salida[n] = { respuesta: r.respuesta, fecha: r.fecha }
  }
  return salida
}

/** Una compra que ⛔ entró en este tiempo ya ⛔ se espera: sin este tope, una olvidada taparía la falta para siempre. */
export const DIAS_EN_CAMINO = 45

/** Lo que entró de un producto comprado, por variante, desde el día de la compra. `null` si todavía ⛔ entró nada. */
export function ingresadoDe(compra, producto, g) {
  const suyos = (g?.ingresos || []).filter((i) => i.dia >= compra.fecha)
  if (!suyos.length) return null
  const m = {}
  for (const i of suyos) for (const n in i.variantes) m[n] = (m[n] || 0) + i.variantes[n]
  return m
}

/**
 * Una compra con cantidades: ¿ya entró? Los modelos nuevos ⛔ cuentan: todavía ⛔ están en el ERP. `null` si ⛔ se sabe.
 * @param {(id: string) => object | undefined} buscar  el producto de `armarRitmos`
 */
export function ingresoDe(compra, buscar, hoy) {
  const suyos = (compra.productos || []).filter((p) => p.cantidades && !p.nuevo && buscar(p.id))
  if (!suyos.length) return null
  const entraron = suyos.map((p) => [p, ingresadoDe(compra, p, buscar(p.id))])
  if (entraron.every(([, x]) => !x)) return compra.fecha < masDias(hoy, -DIAS_EN_CAMINO) ? null : { estado: 'camino', faltan: 0 }
  const faltan = suma(entraron, ([p, x]) => suma(Object.entries(p.cantidades), ([n, u]) => (x ? Math.max(0, u - (x[n] || 0)) : u)))
  return { estado: faltan ? 'faltan' : 'ingresada', faltan }
}

/**
 * Pasa a la compra lo que se eligió. Lo que ya estaba y ⛔ salió de Compra sugerida queda; lo que se había pasado antes
 * (`pasados`) y ya ⛔ se lleva, sale.
 */
export function pasarACompra(productos, elegidos, pasados = []) {
  const ids = new Set([...elegidos.map((p) => p.id), ...pasados])
  return [...elegidos, ...productos.filter((p) => !ids.has(p.id))]
}

/** @returns {Record<string, number>} lo comprado que todavía ⛔ entró, por variante. Cuando entra algo del producto, lo que ⛔ vino es faltante, ⛔ en camino. */
export function enCaminoDe(g, compras, hoy) {
  /** @type {Record<string, number>} */
  const m = {}
  for (const c of compras) {
    if (c.fecha < masDias(hoy, -DIAS_EN_CAMINO)) continue
    for (const p of c.productos || []) {
      if (String(p.id) !== String(g.id) || !p.cantidades || ingresadoDe(c, p, g)) continue
      for (const n in p.cantidades) m[n] = (m[n] || 0) + p.cantidades[n]
    }
  }
  return m
}
