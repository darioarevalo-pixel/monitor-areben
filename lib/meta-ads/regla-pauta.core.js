/**
 * LA REGLA de la pauta. UNA sola, y vive ACÁ: los dos partes la importan, y la corrida automática
 * también. ⛔ Ninguna pantalla ni sección calcula su propio veredicto.
 *
 * Por qué existe (28-dic-2026): el parte tenía dos secciones que juzgaban distinto. «A BAJAR» medía
 * desde el último cambio de presupuesto y decía PAUSAR; «EL TABLERO» aplicaba los cortes de Bruno y
 * decía BAJAR, sobre el mismo conjunto y en la misma corrida.
 *
 * Los cortes (Bruno, 22-oct-2026), sobre 7 días · 3 días · ayer, contra el techo de cada objeto:
 *   SUBIR   las 3 por debajo del 75%
 *   APAGAR  las 3 por encima del 150% Y que no deje plata (#853 y #854, 28-dic-2026)
 *   BAJAR   más de 100% en 2 de 3 (−20%)
 *   si no, NO TOCAR
 * ⛔ Acá no hay red, ni base, ni rutas de la Mac: entran filas, sale el veredicto.
 */

/**
 * EL CALENDARIO: días que ⛔ se juzgan. Sólo entran los que dijo Bruno, con su fuente.
 * El fin de semana SÍ se juzga, también en BDI (Bruno, 28-dic-2026: «si se cuenta igual sabado y
 * domingo. pq igual para apagarse son 3 ventanas»). ¿? los demás feriados.
 */
export const SIN_JUZGAR = {
  '2026-12-24': 'Bruno, 24-dic-2026: «no son días de ventas»',
  '2026-12-25': 'Bruno, 24-dic-2026: «no son días de ventas»',
  '2026-12-31': 'Bruno, 28-dic-2026: «si queres no juzguemos»',
  '2027-01-01': 'Bruno, 28-dic-2026: «si queres no juzguemos»',
}
export const seJuzga = (f) => !(f in SIN_JUZGAR)

export const PASO = 0.2
// Medido el 28-dic-2026: Meta rechazó bajar META1 de Zattia a $1.573 (#844).
export const MINIMO_META = 1635.77
// Un día con gasto y SIN compras es malo sólo si ya gastó la mitad del techo (Bruno, 24-oct-2026).
// Con menos es «sin dato»: una compra mueve el % cien puntos.
export const UMBRAL_CERO = 0.5

const n = (x) => Number(x || 0)
export const restarDias = (f, k) => { const d = new Date(f + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - k); return d.toISOString().slice(0, 10) }

/**
 * Los últimos `k` días que se juzgan, terminando en `hasta`. Los que no se juzgan ⛔ achican la
 * ventana: se saltean y la ventana se corre para atrás. Es como se decidió Zattia el 28-dic
 * (#826 a #837): «7 días» fueron el 19, 20, 21, 22, 23, 26 y 27.
 */
export function diasJuzgados(hasta, k) {
  const out = []
  for (let f = hasta; out.length < k; f = restarDias(f, 1)) if (seJuzga(f)) out.push(f)
  return out
}
/** Cuántos días de almanaque hay que leer para tener `k` días juzgados terminando en `hasta`. */
export const diasDeAlmanaque = (hasta, k) =>
  Math.round((new Date(hasta) - new Date(diasJuzgados(hasta, k).at(-1))) / 864e5) + 1

export const VENTANAS = [['7d', 7], ['3d', 3], ['ayer', 1]]
/** Suma gasto y resultado (`compras` o `seguidores`) de cada ventana. `datos` son 10 días juzgados. */
export function ventanas(filas, hasta, campo = 'compras') {
  const de = (dias) => {
    const w = filas.filter((x) => dias.includes(x.fecha) && n(x.spend) > 0)
    return { s: w.reduce((a, x) => a + n(x.spend), 0), c: w.reduce((a, x) => a + n(x[campo]), 0), d: new Set(w.map((x) => x.fecha)).size }
  }
  const out = Object.fromEntries(VENTANAS.map(([k, d]) => [k, de(diasJuzgados(hasta, d))]))
  out.anteayer = de(diasJuzgados(hasta, 2).slice(1))
  out.datos = de(diasJuzgados(hasta, 10))
  return out
}

/**
 * El veredicto. `vara` es el techo por compra, o el costo por seguidor si es tráfico.
 * `equilibrio` sólo se pasa donde vale «si deja plata, no se apaga» (BDI y Zattia, venta).
 * `frenoSubir`: por qué no conviene subir aunque los cortes lo den (no gasta lo que tiene, frecuencia).
 * `espera` es un motivo para no juzgar todavía: gana sobre los cortes.
 * `p` son los % de la vara en 7d · 3d · ayer: null = sin dato, Infinity = gastó y no trajo nada.
 */
export function veredicto({ v, vara, equilibrio = null, presupuesto = 0, ceroDesde = UMBRAL_CERO, frenoSubir = null, espera = null }) {
  const p = VENTANAS.map(([k]) => {
    const w = v[k]
    if (!w.d) return null
    if (w.c) return (w.s / w.c) / vara * 100
    return w.s >= vara * ceroDesde ? Infinity : null
  })
  const completo = p.every((x) => x != null)
  const deja = equilibrio == null ? null : v.datos.c * equilibrio - v.datos.s
  let accion = 'NO TOCAR', nota = ''
  if (completo && p.every((x) => x < 75)) accion = 'SUBIR'
  else if (completo && p.every((x) => x > 150)) accion = 'APAGAR'
  else if (p.filter((x) => x != null && x > 100).length >= 2) accion = 'BAJAR'
  // «Si deja plata los mantenemos» (Bruno, 28-dic-2026) saca la pausa, ⛔ el recorte: sigue pasando
  // el 100% en 2 de 3.
  if (accion === 'APAGAR' && deja != null && deja >= 0) { accion = 'BAJAR'; nota = 'las 3 pasan el 150% pero deja plata: no se apaga' }
  if (accion === 'SUBIR' && frenoSubir) { accion = 'NO TOCAR'; nota = `las 3 debajo del 75%, pero ${frenoSubir}` }
  let nuevo = accion === 'SUBIR' ? presupuesto * (1 + PASO) : accion === 'BAJAR' ? presupuesto * (1 - PASO) : null
  if (accion === 'BAJAR' && nuevo > 0 && nuevo < MINIMO_META) { accion = 'NO TOCAR'; nuevo = null; nota = 'daría bajar, pero Meta no acepta un presupuesto menor' }
  const segunCortes = accion
  if (espera) { accion = 'ESPERAR'; nuevo = null; nota = espera }
  return { accion, segunCortes, p, incompleto: !completo, deja, nuevo, nota }
}

/**
 * Lo que ya decidió Bruno sobre un objeto manda sobre los cortes: una decisión con `vence` lo congela
 * hasta esa fecha, y una de HOY ya lo resolvió (sin esto, la corrida siguiente pide el mismo −20% otra vez).
 */
export function esperaPorDecision(decs, hoy) {
  const c = decs.find((d) => d.vence && d.vence >= hoy)
  if (c) return `congelado por la decisión del ${c.fecha}, hasta el ${c.vence} inclusive`
  const h = decs.find((d) => d.fecha === hoy && !/TEST arranca/i.test(d.accion))
  return h ? `ya decidido hoy: «${String(h.accion).split(' -- ')[0].slice(0, 70)}»` : null
}
/** Un cambio de presupuesto reinicia el aprendizaje: pide 2 días cerrados que se juzguen. */
export const esperaPorCambio = (fechaCambio, dias) =>
  fechaCambio && dias < 2 ? `cambió de presupuesto el ${fechaCambio}: ${dias} día${dias === 1 ? '' : 's'} para juzgar, pide 2` : null
export const ICONO = { SUBIR: '🟢 SUBIR', BAJAR: '🟠 BAJAR', APAGAR: '🔴 APAGAR', 'NO TOCAR': '⚪ no tocar', ESPERAR: '⏳ esperar' }
export const verPct = (x) => (x == null ? 'sin dato' : x === Infinity ? 'gastó sin resultado' : `${x.toFixed(0)}%`)

// ── Las varas fijadas por Bruno ──────────────────────────────────────────────
// BDI y la venta de Stunned ⛔ están acá: salen de su ficha (y BDI, además, del ticket de 30 días).
export const TECHO_ZATTIA = 4000 // #851, 28-dic-2026: todo menos bikinis
export const TECHO_BIKINIS = 12600 // #598 y #851: los conjuntos que empiezan con BIKINIS
export const VARA_SEGUIDOR = { zattia: 100, stunned: 350 } // 11-dic y 9-nov-2026
export const esBikini = (linea, nombre) => linea === 'zattia' && /^BIKINIS\b/i.test(String(nombre || ''))

const PREFIJO_PRUEBA = /^(TEST|TANDA) /i
const APAGADO = ['PAUSED', 'ADSET_PAUSED', 'CAMPAIGN_PAUSED', 'ARCHIVED', 'DELETED', 'pausado']
/** El último estado CONOCIDO: un conjunto pausado deja de tener filas, y las que hay pueden venir en null. */
export function estaApagado(filas) {
  for (let i = filas.length - 1; i >= 0; i--) {
    const e = filas[i].estado_efectivo ?? filas[i].estado_real ?? filas[i].estado
    if (e != null) return APAGADO.includes(String(e))
  }
  return false
}

/**
 * Arma el juez con la foto entera y devuelve `juzgar(id, hasta)`. Lo usan el parte y la corrida de la
 * mañana: la entrada de la regla (espera, entrega, frecuencia, presupuesto) también se arma UNA vez.
 *   conjuntos, campanias   filas de `meta_ads_snapshot_dia`, ordenadas por fecha
 *   decisiones             `meta_ads_decision` de los últimos 60 días
 *   vara(linea, nombre, trafico)   el techo o el costo por seguidor; null = sin vara, ⛔ se juzga
 *   equilibrio(linea, nombre)      null = ahí no vale «si deja plata, no se apaga»
 *   sinMedir(linea, trafico)       motivo por el que la vara de hoy no sirve, o null
 */
export function armarJuez({ conjuntos, campanias, decisiones, hoy, vara, equilibrio, sinMedir = () => null }) {
  const ayer = restarDias(hoy, 1), desdeDatos = restarDias(hoy, diasDeAlmanaque(ayer, 10))
  const trafico = new Set(campanias.filter((x) => x.objetivo === 'OUTCOME_TRAFFIC').map((x) => x.objeto_id))
  const presCampania = new Map(), hermanos = new Map(), porId = new Map()
  for (const x of campanias) if (n(x.diario_crudo) > 0) presCampania.set(`${x.objeto_id}|${x.fecha}`, n(x.diario_crudo))
  for (const x of conjuntos) {
    if (!porId.has(x.objeto_id)) porId.set(x.objeto_id, [])
    porId.get(x.objeto_id).push(x)
    if (!x.campaign_id || !(n(x.spend) > 0)) continue
    const k = `${x.campaign_id}|${x.fecha}`
    if (!hermanos.has(k)) hermanos.set(k, new Set())
    hermanos.get(k).add(x.objeto_id)
  }
  // El presupuesto EFECTIVO: si el conjunto no tiene, lo pone su campaña (CBO).
  const presDe = (f) => {
    if (n(f.diario_crudo) > 0) return { crudo: n(f.diario_crudo), esCBO: false, hermanos: 1 }
    const p = presCampania.get(`${f.campaign_id}|${f.fecha}`)
    return p ? { crudo: p, esCBO: true, hermanos: hermanos.get(`${f.campaign_id}|${f.fecha}`)?.size || 1 } : { crudo: 0, esCBO: false, hermanos: 1 }
  }
  const ultimoCambio = (filas) => {
    let antes = null, out = null
    for (const x of filas) {
      const p = presDe(x).crudo
      if (!(p > 0)) continue
      if (antes && Math.abs(p - antes) / antes > 0.01) out = x.fecha
      antes = p
    }
    return out
  }
  const pruebas = new Set(decisiones.filter((d) => /TEST arranca/i.test(d.accion) && d.fecha >= desdeDatos).map((d) => String(d.objeto_id)))
  const esPrueba = (nombre, id) => PREFIJO_PRUEBA.test(String(nombre || '')) || pruebas.has(String(id))

  return function juzgar(id, hasta = ayer) {
    const todas = porId.get(id) || [], rs = todas.filter((x) => n(x.spend) > 0)
    if (!rs.length) return null
    const u = rs.at(-1), traf = trafico.has(u.campaign_id), t = vara(u.linea, u.nombre, traf), pres = presDe(todas.at(-1))
    const nacio = rs[0].fecha > desdeDatos ? rs[0].fecha : null
    const juzgados = rs.filter((x) => x.fecha <= hasta && seJuzga(x.fecha)), dias7 = diasJuzgados(hasta, 7)
    const corteCerrado = ultimoCambio(todas.filter((x) => x.fecha <= hasta))
    // Los 7 días, o desde el último cambio de presupuesto: sólo para medir entrega y frecuencia.
    const w = juzgados.filter((x) => dias7.includes(x.fecha) && (!corteCerrado || x.fecha >= corteCerrado))
    // 🔴 El día en que nació es parcial y ⛔ mide entrega; la de un CBO con varios conjuntos ⛔ se reparte.
    const conPres = w.filter((x) => x.fecha !== nacio).map((x) => ({ s: n(x.spend), p: presDe(x) })).filter((o) => o.p.crudo > 0)
    const repartido = conPres.some((o) => o.p.esCBO && o.p.hermanos > 1)
    const entrega = !conPres.length || repartido ? null : conPres.reduce((a, o) => a + o.s / (o.p.crudo / 100), 0) / conPres.length * 100
    // La frecuencia frena arriba de 1,6, o entre 1,3 y 1,6 sólo si CRECIÓ: alta y quieta ⛔ es fatiga.
    const frec = n(w.at(-1)?.frecuencia), desde = w[0]?.fecha ?? corteCerrado ?? restarDias(hoy, 7)
    const previos = rs.filter((x) => x.fecha < desde && x.fecha >= restarDias(desde, 7))
    const media = (a) => (a.length ? a.reduce((x, y) => x + n(y.frecuencia), 0) / a.length : 0)
    const frenoSubir = traf ? null
      : repartido ? `la entrega se mide en la CAMPAÑA: ${pres.hermanos} conjuntos la comparten`
        : entrega == null ? 'no se puede medir la entrega'
          : entrega < 85 ? `gasta el ${entrega.toFixed(0)}% de lo que tiene (pide 85%)`
            : frec >= 1.6 ? `frecuencia ${frec.toFixed(2)}, arriba de 1,6`
              : frec >= 1.3 && media(previos) > 0 && media(w) > media(previos) * 1.05 ? `frecuencia ${frec.toFixed(2)} y subiendo` : null
    // Lo que frena a los cortes, en orden: la vara sin medir, lo decidido, el cambio reciente, la prueba nueva.
    const suyas = decisiones.filter((d) => d.estado === 'vigente' && d.objeto_id && (d.objeto_id === id || (d.objeto_id === u.campaign_id && pres.esCBO)))
    // El cambio se busca en TODA la serie, HOY incluido: si no, lo tocado hoy se vuelve a pedir mañana.
    const cambio = ultimoCambio(todas)
    const diasCambio = cambio ? juzgados.filter((x) => x.fecha >= cambio).length : 0
    const completos = nacio ? juzgados.filter((x) => x.fecha > nacio).length : null
    const espera = sinMedir(u.linea, traf) || esperaPorDecision(suyas, hoy) || esperaPorCambio(cambio, diasCambio)
      || (nacio && completos < 2 && esPrueba(u.nombre, id) ? `prueba nueva: ${completos} día${completos === 1 ? '' : 's'} completo${completos === 1 ? '' : 's'}, pide 2` : null)
    const v = ventanas(rs, hasta, traf ? 'seguidores' : 'compras')
    const ver = t ? veredicto({ v, vara: t, presupuesto: pres.crudo / 100, frenoSubir, espera,
      equilibrio: traf ? null : equilibrio(u.linea, u.nombre), ceroDesde: traf ? 0 : undefined }) : null
    return { id, u, n: u.nombre, li: u.linea, trafico: traf, vara: t, v, ver, pres: pres.crudo / 100, esCBO: pres.esCBO, entrega, frec, apagado: estaApagado(todas) }
  }
}
