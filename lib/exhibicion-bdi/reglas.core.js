/**
 * Las reglas de la pared de fundas de BDI, sin pantalla ni base (Bruno, 23-dic-2026; maqueta aprobada por Darío:
 * https://claude.ai/artifact/LCXEKQiGo19GET7pKcjAqj). Qué funda se cambia, por cuál, en qué orden y qué hace cada escaneo.
 *
 * 🔑 Corre en el SERVIDOR: la propuesta que se manda a Reposición es la que calcula él, ⛔ la que diga el navegador.
 *
 * Un DISEÑO es un producto: `{ id, nombre, color, estilo, nueva, importada, n30, total, venta30, celulares, v: Variante[] }`.
 * Una VARIANTE es un celular: `{ t, celular, sku, barcode, dep, libre, loc, exh, v30 }`. `libre` = Depósito − lo ya pedido para la pared.
 * Una FUNDA (lo que ocupa un lugar) es `{ p, t }`: producto y variante.
 *
 * Los números los puso la sesión y Bruno aprobó la pared hecha con ellos (⛔ los dictó): PISO, PISO_CEL, DIAS_VENTA y el 50.
 */
export const COLS = 19
export const FILAS = 'ABCDEFGH'
/** Bruno, 23-dic: «17 pro max y 18 pro max». En ese orden de prioridad. */
export const CELULARES = ['18 Pro Max', '17 Pro Max']
/** Para ENTRAR a la pared: unidades del diseño en Depósito, unidades de ese celular y días de venta que tiene que alcanzar. */
export const PISO = 100
export const PISO_CEL = 5
export const DIAS_VENTA = 14
/** «Próximas»: las que llegan al mínimo dentro de estos días. */
export const DIAS_PROXIMAS = 14
export const STOCK_MINIMO = 50
/** Cuántos lugares puede ocupar un diseño: de la colección nueva y de las anteriores. */
export const MAX_NUEVA = 4
export const MAX_ANTERIOR = 1
/** Entre dos fundas iguales, al menos estas columnas o filas de por medio. */
const DISTANCIA = 4

/** Las franjas de color: si no queda ninguna del mismo color, entra una de la misma franja. */
const FRANJAS = [['Rojos', 'Rosas'], ['Amarillos', 'Marrones y naranjas'], ['Azules', 'Verdes y celestes']]
const franja = (c) => FRANJAS.find((f) => f.includes(c)) || [c]

// ── Los lugares ─────────────────────────────────────────────────────────────────────────────────

export const codigoDe = (i) => FILAS[Math.floor(i / COLS)] + (i % COLS + 1)
/** `A1` → 0. Un lugar que ⛔ existe (A19, Z3, texto suelto) ⇒ -1. */
export function indiceDe(lugar) {
  const m = /^([A-H])([1-9]|1[0-9])$/.exec(String(lugar ?? ''))
  return !m || lugar === 'A19' ? -1 : FILAS.indexOf(m[1]) * COLS + Number(m[2]) - 1
}
/** Los 151, de A1 a H19. */
export const LUGARES = Object.freeze([...Array(FILAS.length * COLS).keys()].map(codigoDe).filter((l) => l !== 'A19'))
/** El recorrido (Bruno: «de abajo a arriba, de izquierda a derecha»). */
export const paso = (i) => (FILAS.length - 1 - Math.floor(i / COLS)) * COLS + (i % COLS)
export const porRecorrido = (a, b) => paso(indiceDe(a.lugar)) - paso(indiceDe(b.lugar))
/** El centro, C a F y columnas 6 a 14: Bruno, «que en el centro quede todo lo nuevo». */
export const esCentro = (i) => { const f = Math.floor(i / COLS), c = i % COLS + 1; return f >= 2 && f <= 5 && c >= 6 && c <= 14 }

// ── Los diseños ─────────────────────────────────────────────────────────────────────────────────

/** `iPhone 17 Pro Max - DORADO` → `17 Pro Max`. */
export const celularDe = (talle) => String(talle ?? '').replace(/ - .*/, '').replace(/iphone/i, '').trim()
const acabadoDe = (talle) => (String(talle ?? '').includes(' - ') ? String(talle).split(' - ')[1].trim() : '')
export const sirve = (talle) => CELULARES.includes(celularDe(talle))
const prioridad = (talle) => CELULARES.indexOf(celularDe(talle))
export const nombreCorto = (nombre) => String(nombre ?? '').replace(/\s+CASE\b/i, '').replace(/\s+/g, ' ').trim()

export const varianteDe = (disenos, f) => (f && disenos.get(f.p)?.v.find((x) => x.t === f.t)) || null
const total = (disenos, p) => disenos.get(p)?.total ?? 0
const corto = (disenos, p, minimo) => total(disenos, p) <= minimo
const seVende = (d) => d.nueva || (d.importada && d.n30 >= 3) || d.n30 >= 5
/** Cuántos días alcanza el Depósito al ritmo de los últimos 30. */
export const diasDeVenta = (d) => (d.venta30 > 0 ? (d.total / d.venta30) * 30 : Infinity)

/** 18 Pro Max y, si no hay, 17 Pro Max; del mismo acabado si `acabado` viene. */
export function mejorCelular(disenos, p, acabado = null) {
  return (disenos.get(p)?.v ?? [])
    .filter((x) => sirve(x.celular) && x.libre >= PISO_CEL && (acabado == null || acabadoDe(x.celular) === acabado))
    .sort((a, b) => prioridad(a.celular) - prioridad(b.celular) || b.libre - a.libre)[0] ?? null
}

/** ¿El diseño `p` puede ir en el lugar `i`? `pared[i]` = la funda de cada lugar, o null. */
export function entra(disenos, pared, i, p, minimo) {
  const d = disenos.get(p)
  if (!d || d.total < Math.max(PISO, minimo + 1) || diasDeVenta(d) <= DIAS_VENTA || !seVende(d)) return false
  if (esCentro(i) && !d.nueva) return false
  const usados = pared.map((f, k) => (f && k !== i && f.p === p ? k : -1)).filter((k) => k >= 0)
  if (usados.length >= (d.nueva ? MAX_NUEVA : MAX_ANTERIOR)) return false
  if (usados.some((k) => Math.abs(k % COLS - i % COLS) < DISTANCIA && Math.abs(Math.floor(k / COLS) - Math.floor(i / COLS)) < DISTANCIA)) return false
  const c = i % COLS
  const alLado = [c > 0 ? i - 1 : -1, c < COLS - 1 ? i + 1 : -1, i - COLS, i + COLS]
  return !alLado.some((k) => d.estilo && pared[k] && disenos.get(pared[k].p)?.estilo === d.estilo)
}

/** El reemplazo por otro diseño: del mismo color o, si no, de su franja; primero las importadas y las que más venden. */
function otroDiseno(disenos, pared, i, sale, minimo) {
  const color = disenos.get(sale)?.color
  if (!color) return null
  const fr = franja(color)
  return [...disenos.values()]
    .filter((d) => d.id !== sale && d.color && fr.includes(d.color) && entra(disenos, pared, i, d.id, minimo) && mejorCelular(disenos, d.id))
    .sort((a, b) => Number(b.color === color) - Number(a.color === color) || Number(b.importada) - Number(a.importada) || b.n30 - a.n30 || a.id - b.id)[0]?.id ?? null
}

/** Qué poner en `i` en lugar de `sale`: el mismo diseño mientras tenga stock; si no, otro. Null = se elige a mano. */
export function reemplazo(disenos, pared, i, sale, minimo) {
  if (!corto(disenos, sale.p, minimo)) {
    const v = mejorCelular(disenos, sale.p, acabadoDe(varianteDe(disenos, sale)?.celular))
    if (v) return { p: sale.p, t: v.t }
  }
  const p = otroDiseno(disenos, pared, i, sale.p, minimo)
  return p == null ? null : { p, t: mejorCelular(disenos, p).t }
}

/** Aparta del Depósito lo ya pedido para la pared y todavía sin preparar. Devuelve diseños nuevos: ⛔ toca los que recibe. */
function conLibres(disenos, cambios) {
  const pedidas = new Map()
  for (const c of cambios) if (c.entra && ['pendiente', 'en_reposicion'].includes(c.estado)) { const k = `${c.entra.p}:${c.entra.t}`; pedidas.set(k, (pedidas.get(k) ?? 0) + 1) }
  return new Map([...disenos].map(([id, d]) => [id, { ...d, v: d.v.map((x) => ({ ...x, libre: x.dep - (pedidas.get(`${id}:${x.t}`) ?? 0) })) }]))
}

/**
 * La pared entera: lo que se propone cambiar y lo que viene.
 * @param {{ lugares: {lugar: string, funda: {p:number,t:number}|null}[], cambios: any[], disenos: Map<number, any>, minimo: number }} e
 *   `cambios`: sólo los abiertos.
 * @returns `{ disenos, propuestas: [{ lugar, sale, entra, motivo }], proximas: string[] }` — propuestas en el orden del recorrido
 */
export function armarPared({ lugares, cambios, disenos: crudos, minimo }) {
  const disenos = conLibres(crudos, cambios)
  const abierto = new Map(cambios.map((c) => [c.lugar, c]))
  const pared = Array(FILAS.length * COLS).fill(null)
  for (const l of lugares) pared[indiceDe(l.lugar)] = abierto.get(l.lugar)?.entra ?? l.funda
  const propuestas = [], proximas = []
  for (const l of [...lugares].sort(porRecorrido)) {
    if (!l.funda || abierto.has(l.lugar)) continue
    const i = indiceDe(l.lugar), f = l.funda
    const motivo = corto(disenos, f.p, minimo) ? 'diseno' : !sirve(varianteDe(disenos, f)?.celular) ? 'modelo' : null
    if (!motivo) {
      const d = disenos.get(f.p)
      if (d.total - (d.venta30 / 30) * DIAS_PROXIMAS <= minimo) proximas.push(l.lugar)
      continue
    }
    const e = reemplazo(disenos, pared, i, f, minimo)
    if (e) { pared[i] = e; varianteDe(disenos, e).libre -= 1 }
    propuestas.push({ lugar: l.lugar, sale: f, entra: e, motivo })
  }
  return { disenos, propuestas, proximas }
}

/** ¿Se puede elegir a mano esta funda? Null = sí; si no, por qué. A mano ⛔ corren color, estilo ni distancia: manda la persona. */
export function porQueNoSeElige(disenos, f) {
  const v = varianteDe(disenos, f)
  if (!v) return 'Ese producto no tiene stock en Depósito.'
  if (!sirve(v.celular)) return `En la pared van ${[...CELULARES].reverse().join(' y ')}.`
  if (v.libre < 1) return `${disenos.get(f.p).nombre} ${v.celular} no tiene stock en Depósito.`
  return null
}

// ── El escaneo en el Local ──────────────────────────────────────────────────────────────────────

const limpio = (s) => String(s ?? '').trim().toUpperCase()
/** El lector lee el código de barras; el SKU vale para cargarlo a mano (hay SKU repetidos entre celulares: primero el código). */
export function coincide(v, codigo) {
  const k = limpio(codigo)
  return !!v && !!k && (limpio(v.barcode) === k || limpio(v.sku) === k)
}

/** Lo que sigue: primero se termina el lugar con la funda ya retirada; después, el recorrido. */
export function siguiente(cambios) {
  const enOrden = [...cambios].sort(porRecorrido)
  return enOrden.find((c) => c.estado === 'retirada') ?? enOrden.find((c) => c.estado === 'preparada') ?? null
}
/** Qué se escanea de ese cambio: la que se retira o la que se exhibe. */
export const espera = (c) => (c.estado === 'preparada' && c.sale ? 'retirar' : 'exhibir')

/**
 * Un código leído en el Local. `{ cambio, accion: 'retirar' | 'exhibir' }` o `{ error }`.
 * 🔴 Con una retirada sin reemplazar ⛔ se sigue con otro lugar: quedaría un gancho vacío sin que nadie lo sepa.
 */
export function leerCodigo(cambios, disenos, codigo) {
  const nombre = (f) => `${disenos.get(f.p)?.nombre ?? 'el producto'} ${varianteDe(disenos, f)?.celular ?? ''}`.trim()
  if (!limpio(codigo)) return { error: 'Escaneá la funda.' }
  const abierta = cambios.find((c) => c.estado === 'retirada')
  if (abierta) return coincide(varianteDe(disenos, abierta.entra), codigo) ? { cambio: abierta, accion: 'exhibir' } : { error: `En ${abierta.lugar} va ${nombre(abierta.entra)}.` }
  const c = cambios.filter((x) => x.estado === 'preparada').sort(porRecorrido)
    .find((x) => coincide(varianteDe(disenos, espera(x) === 'retirar' ? x.sale : x.entra), codigo))
  return c ? { cambio: c, accion: espera(c) } : { error: 'No está en la lista.' }
}
