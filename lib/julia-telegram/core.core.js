/**
 * JulIA en Telegram (Bruno, 31-dic-2026): la regla, pura. ⛔ Habla con nadie: qué es una pregunta, quién puede qué, cuándo se avisa y
 * qué dice cada mensaje. La contestación sale de `api/_preguntas.js`, la misma que la del monitor. Ficha: `docs/secciones/julia-telegram.md`.
 */

/**
 * Los temas del grupo: uno por LUGAR, con los dos turnos juntos (Bruno, 1-ene-2027: en el local hay una persona por turno).
 * `ia`: contesta con los manuales; sin eso, sólo registra. `mudo`: ⛔ registra ni contesta. `turnos`: la pregunta de un turno la sigue el otro.
 */
export const TEMAS = Object.freeze({
  'local-zattia': { nombre: 'Local Zattia', ia: true, turnos: true },
  'local-bdi': { nombre: 'Local BDI', ia: true, turnos: true },
  deposito: { nombre: 'Depósito', ia: true },
  marketing: { nombre: 'Marketing' },
  produccion: { nombre: 'Producción' },
  sistemas: { nombre: 'Sistemas' },
  novedades: { nombre: 'Novedades', mudo: true },
})
/** En Sistemas responde el responsable de cada uno (Bruno, 1-ene-2027). Quién es vive en `julia_sistemas`, ⛔ acá. */
export const SISTEMAS = Object.freeze({
  monitor: 'Monitor', ingresos: 'Ingresos', logistica: 'Logística', tablero: 'Tablero', produccion: 'Areben Producción', maketa: 'Maketa', otro: 'Otro',
})
/** @param {string} t */
export const nombreTema = (t) => /** @type {Record<string, { nombre: string }>} */ (TEMAS)[t]?.nombre ?? t

/** @typedef {{ telegram_id: number, nombre: string, activo: boolean, revisa: boolean }} Persona */
/** @typedef {{ numero: number, tema: string, autor: number, texto: string, responsable: number, estado: string, urgente: boolean, motivo: string | null, respuesta: string | null, avisos: number, espera_desde: string, sistema?: string | null, respondio?: number | null }} Pregunta */

const ESTADO = /** @type {Record<string, string>} */ ({ sin_respuesta: 'Sin respuesta', respondida: 'Respondida', resuelta: 'Resuelta' })

/** Lo que viene de una persona o de la IA ⛔ puede armar etiquetas: los mensajes salen con `parse_mode: HTML`. @param {unknown} t */
export const esc = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
/** Telegram corta en 4.096 caracteres. Se recorta ANTES de escapar: cortar un `&amp;` al medio rechaza el mensaje. @param {unknown} t @param {number} max */
export const recortar = (t, max) => { const s = String(t ?? '').trim(); return s.length > max ? `${s.slice(0, max - 1)}…` : s }
/** La respuesta de la IA viene con la negrita y los títulos de Manuales. @param {unknown} t */
export const sinMarcas = (t) => String(t ?? '').replace(/^#{1,4}\s+/gm, '').replace(/\*\*/g, '')

const INTERROGATIVA = /^(?:que|como|cuando|cuanto|cuanta|cuantos|cuantas|donde|quien|quienes|cual|cuales|puedo|podemos|se puede|hay que|tengo que)\b/
/**
 * ¿Es una pregunta? Lo demás es charla: ⛔ gasta ni se registra. Nombrar a JulIA alcanza.
 * @param {unknown} texto
 */
export function esPregunta(texto) {
  const t = String(texto ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim()
  if (!/[a-z]{2}/.test(t)) return false
  return t.includes('?') || INTERROGATIVA.test(t) || /(?:^|[^a-z])julia(?:$|[^a-z])/.test(t)
}

const plano = (/** @type {unknown} */ t) => String(t ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/([a-z])\1{2,}/g, '$1').trim()
const CORTESIA = /\b(?:buen dia|buenos dias|buenas tardes|buenas noches|buenas|hola|chau|hasta (?:manana|luego|el lunes)|nos vemos|(?:muchas |mil )?gracias|(?:de|por) nada|ok(?:a|ey|is|i)?|dale|list[oa]|perfecto|genial|barbaro|buenisimo|joya|excelente|(?:que )?bueno|(?:todo |muy |que )?bien|ya esta|que (?:tal|lindo|genial)|como (?:estas|estan|andas|andan)|por favor|entendido|recibido|igualmente|saludos|besos|feliz ano(?: nuevo)?|(?:ja)+j?|si|no|a todos|a todas|chicas|chicos)\b/g
const NO_ES_PROBLEMA = /\b(?:(?:sin|ningun|no hay|no es) (?:ningun )?(?:problemas?|drama)|no (?:falta|pasa) nada)\b/g
// Como escribe la gente en el local: «no me da la caja», «no anda el lector», «falta un vestido», «se trabó».
const PROBLEMA = new RegExp('\\b(?:no (?:me |se |le |nos |les |lo |la |los |las )*(?:da|dan|dio|anda|andan|anduvo|funciona|funcionan|puedo|podemos|puede|pueden|pude|deja|dejan|dejo|aparece|aparecen|aparecio|sale|salen|salio|abre|abren|abrio|imprime|imprimen|imprimio|encuentro|encontramos|esta|estan|hay|tengo|tenemos|llega|llegan|llego|llegaron|carga|cargan|cargo|coincide|coinciden|cierra|cierran|entra|entran|prende|prenden|conecta|lee|toma|reconoce|figura|figuran|se|sabe|sabemos|entiendo|entendemos|cobra|pasa|pasan|paso|existe|responde|guarda|guardo)'
  + '|faltan?|faltaron|sobran?|error(?:es)?|fallas?|fallad[oa]s?|fallo|rot[oa]s?|rompio|rompieron|se (?:corto|colgo|cayo|perdio|borro|apago|trabo|tildo)|trabad[oa]s?|tildad[oa]s?|perdi|perdimos|problemas?|equivocad[oa]s?|equivoque|equivocamos|equivoco|necesit(?:o|a|an|amos)|quieren?|piden?|reclaman?|duplicad[oa]s?|de (?:mas|menos)|diferencia|ayuda|dudas?|consultas?'
  + '|(?:que|como) (?:hago|hacemos|hacer)|se puede|puedo|podemos)\\b')

/**
 * Qué hacer con lo que se escribe en el grupo de un lugar. 🔴 «no me da la caja» se perdía callado por ⛔ tener «?» (Bruno, 1-ene-2027):
 * sólo un saludo o un «ok» quedan sin contestar; lo que ⛔ se reconoce es `duda` y se pregunta.
 * @param {unknown} texto @param {string[]} [nombres] los de las personas, para «gracias Bruno» @returns {'pregunta' | 'charla' | 'duda'}
 */
export function queEs(texto, nombres = []) {
  const t = plano(texto)
  if (!/[a-z0-9]/.test(t)) return 'charla'
  const quienes = new Set(['julia', ...nombres.flatMap((n) => plano(n).split(/\s+/))])
  const sin = t.replace(CORTESIA, ' ')
  if (sin !== t && !(sin.match(/[a-z0-9]+/g) || []).some((p) => !quienes.has(p))) return 'charla'
  return esPregunta(t) || PROBLEMA.test(t.replace(NO_ES_PROBLEMA, ' ')) ? 'pregunta' : 'duda'
}

/** Horario hábil (Bruno, 31-dic: «de 9 a 19hs pone»). Lunes a sábado: supuesto de la sesión. Los feriados cuentan como hábiles. */
export const HABIL = Object.freeze({ desde: 9, hasta: 19, dias: [1, 2, 3, 4, 5, 6] })
const HORA = 3600e3, DIA = 24 * HORA
/** Horas hábiles entre dos momentos, en hora de Argentina (UTC-3, sin horario de verano). @param {string | number | Date} desde @param {string | number | Date} hasta */
export function horasHabiles(desde, hasta) {
  const a = new Date(desde).getTime() - 3 * HORA, b = new Date(hasta).getTime() - 3 * HORA
  let total = 0
  for (let d = Math.floor(a / DIA) * DIA; d < b; d += DIA) {
    if (!HABIL.dias.includes(new Date(d).getUTCDay())) continue
    total += Math.max(0, Math.min(b, d + HABIL.hasta * HORA) - Math.max(a, d + HABIL.desde * HORA))
  }
  return total / HORA
}
/** A las 4 horas, al responsable; a las 8, al que revisa. Devuelve el aviso que toca (1 o 2) o 0. @param {Pick<Pregunta, 'estado' | 'avisos' | 'espera_desde'>} p @param {Date | number} ahora */
export function avisoQueToca(p, ahora) {
  if (p.estado !== 'sin_respuesta') return 0
  const h = horasHabiles(p.espera_desde, ahora)
  if (h >= 8 && p.avisos < 2) return 2
  return h >= 4 && p.avisos < 1 ? 1 : 0
}

/** Responde y asigna el responsable o el que revisa. @param {Pregunta} p @param {Persona} yo */
export const puedeResponder = (p, yo) => yo.activo && (yo.revisa || p.responsable === yo.telegram_id)
/** Cierra, reabre, marca urgente y dice qué sistema es: además, quien preguntó; en un local, también el otro turno. @param {Pregunta} p @param {Persona} yo */
export const puedeCerrar = (p, yo) => puedeResponder(p, yo) || (yo.activo && (p.autor === yo.telegram_id || !!(/** @type {Record<string, { turnos?: boolean }>} */ (TEMAS)[p.tema]?.turnos)))
/** Falta decir de qué sistema es: hasta entonces la tiene el responsable del tema. @param {Pregunta} p */
export const faltaSistema = (p) => p.tema === 'sistemas' && !p.sistema && p.estado === 'sin_respuesta'

/** @typedef {[texto: string, dato: string]} Boton */
/** De a dos por renglón. `callback_data` admite 64 bytes. @param {Boton[]} l */
export const teclado = (l) => {
  const filas = []
  for (let i = 0; i < l.length; i += 2) filas.push(l.slice(i, i + 2).map(([text, callback_data]) => ({ text, callback_data })))
  return { inline_keyboard: filas }
}
/** `accion:resto`. @param {unknown} d */
export function leerDato(d) {
  const m = /^([a-z]{1,2}):(.+)$/.exec(String(d ?? ''))
  return m ? { accion: m[1], resto: m[2].split(':') } : null
}

/**
 * La tarjeta de una pregunta. `unica`: se pregunta y se responde en el mismo tema. Con un grupo por lugar son dos: la de `lugar`, para
 * quien pregunta, y la de `central`, en Areben Trabajo, donde se responde.
 * @param {Pregunta} p @param {(id: number) => string} nombre @param {number | null} revisa quién revisa, para «Asignar a»
 * @param {'unica' | 'lugar' | 'central'} [vista] @param {number[]} [equipo] a quiénes se puede asignar desde la central
 */
export function tarjeta(p, nombre, revisa, vista = 'unica', equipo = []) {
  const central = vista === 'central', quien = esc(nombre(p.responsable))
  const lineas = [
    ...(central ? [`<b>${esc(nombreTema(p.tema))}</b>`] : []),
    `<blockquote>${esc(nombre(p.autor))}: ${esc(recortar(p.texto, 700))}</blockquote>`,
    ...(p.motivo ? [esc(p.motivo)] : []),
    `Pregunta <b>${p.numero}</b>${p.urgente ? ' · <b>Urgente</b>' : ''}`,
    ...(p.sistema ? [`Sistema: ${esc(/** @type {Record<string, string>} */ (SISTEMAS)[p.sistema] ?? p.sistema)}`] : []),
    // Nombrada así, a esa persona le suena aunque tenga el grupo silenciado.
    `Responsable: ${central ? `<a href="tg://user?id=${Number(p.responsable)}">${quien}</a>` : quien}`,
    `Estado: <b>${ESTADO[p.estado] ?? esc(p.estado)}</b>`,
    ...(faltaSistema(p) && !central ? ['\n¿Qué sistema es?'] : []),
    ...(central && p.respuesta && p.estado !== 'sin_respuesta' ? [`\n${esc(nombre(Number(p.respondio)))}: ${esc(recortar(p.respuesta, 1500))}`] : []),
  ]
  /** @type {Boton[]} */
  const b = faltaSistema(p) && !central ? botonesSistema(p) : p.estado === 'sin_respuesta' && vista === 'lugar' ? [
    ...(p.sistema ? [] : [/** @type {Boton} */ (['Es de un sistema', `x:${p.numero}`])]),
    ...(p.urgente ? [] : [/** @type {Boton} */ (['Marcar urgente', `g:${p.numero}`])]),
  ] : p.estado === 'sin_respuesta' ? [
    ['Responder', `r:${p.numero}`],
    ...(central ? equipo.filter((id) => id !== Number(p.responsable)).map((id) => /** @type {Boton} */ ([`Asignar a ${nombre(id)}`, `a:${p.numero}:${id}`])) : revisa && p.responsable !== revisa ? [/** @type {Boton} */ ([`Asignar a ${nombre(revisa)}`, `a:${p.numero}`])] : []),
    ...(p.urgente ? [] : [/** @type {Boton} */ (['Marcar urgente', `g:${p.numero}`])]),
  ] : p.estado === 'respondida' ? [['Marcar resuelta', `s:${p.numero}`], ['Reabrir', `o:${p.numero}`]] : [['Reabrir', `o:${p.numero}`]]
  return { text: lineas.join('\n'), reply_markup: teclado(b) }
}

/** @param {Pregunta} p @returns {Boton[]} */
export const botonesSistema = (p) => Object.entries(SISTEMAS).map(([k, n]) => [n, `y:${k}:${p.numero}`])

/** El aviso privado de una pregunta. @param {string} titulo @param {Pregunta} p @param {(id: number) => string} nombre @param {string | null} enlace */
export function avisoPrivado(titulo, p, nombre, enlace) {
  const cab = `<b>${esc(titulo)}</b> · ${esc(nombreTema(p.tema))}`
  const text = `${cab}\nPregunta ${p.numero} · Responsable: ${esc(nombre(p.responsable))}\n<blockquote>${esc(nombre(p.autor))}: ${esc(recortar(p.texto, 700))}</blockquote>`
  const fila = [{ text: 'Responder', callback_data: `r:${p.numero}` }, ...(enlace ? [{ text: `${nombreTema(p.tema)} ↗`, url: enlace }] : [])]
  return { text, reply_markup: { inline_keyboard: [fila] } }
}

/** El enlace al mensaje: sólo lo abre quien está en el grupo. Un supergrupo es `-100<id>`. @param {number | string} chat @param {number} hilo @param {number | null} mensaje */
export function enlaceA(chat, hilo, mensaje) {
  const m = /^-100(\d+)$/.exec(String(chat))
  return m && mensaje ? `https://t.me/c/${m[1]}/${hilo ? `${hilo}/` : ''}${mensaje}` : null
}

/** Lo que se le contesta a una persona, con la fuente y «¿Fue útil?». @param {{ id: string, respuesta: string, guias: { titulo: string }[], revisada: boolean }} r */
export function contestacion(r) {
  const fuente = r.guias.length ? `Manual: ${r.guias.map((g) => g.titulo).join(' · ')}` : r.revisada ? 'Respuesta revisada' : ''
  return {
    text: `${esc(recortar(sinMarcas(r.respuesta), 3300))}${fuente ? `\n\n<i>${esc(recortar(fuente, 300))}</i>` : ''}\n\n¿Fue útil?`,
    reply_markup: teclado([['Sí', `u:1:${r.id}`], ['No', `u:0:${r.id}`]]),
  }
}

/** «Para revisar»: lo que JulIA aprende espera el OK de Bruno (31-dic: «espera mi okey, inicialmente»). @param {Pregunta} p @param {string} quien */
export const paraRevisar = (p, quien) => ({
  text: `<b>Para revisar</b> · Pregunta ${p.numero}\n<blockquote>${esc(recortar(p.texto, 700))}</blockquote>\n${esc(quien)}: ${esc(recortar(p.respuesta, 2500))}`,
  reply_markup: teclado([['Guardar', `k:g:${p.numero}`], ['Editar', `k:e:${p.numero}`], ['Descartar', `k:d:${p.numero}`]]),
})

/**
 * El mensaje que pide escribir algo. La contestación llega como respuesta a ESTE mensaje: de su primer renglón sale de qué pregunta
 * es, y por eso ⛔ hay que guardar en la base quién está escribiendo qué.
 * @param {'Responder' | 'Editar respuesta'} que @param {Pregunta} p
 */
export const pedirTexto = (que, p) => ({
  text: `${que} · Pregunta ${p.numero}\n<blockquote>${esc(recortar(que === 'Responder' ? p.texto : p.respuesta, 2500))}</blockquote>`,
  reply_markup: { force_reply: true, selective: true, input_field_placeholder: que },
})
/** @param {unknown} texto  el del mensaje de JulIA al que contestaron */
export function leerPedido(texto) {
  const m = /^(Responder|Editar respuesta) · Pregunta (\d+)/.exec(String(texto ?? ''))
  return m ? { que: m[1] === 'Responder' ? 'responder' : 'editar', numero: Number(m[2]) } : null
}

/** Las pendientes que le tocan: el que revisa ve todas; el resto, las suyas y las que preguntó. @param {Pregunta[]} lista @param {Persona} yo @param {(id: number) => string} nombre */
export function pendientes(lista, yo, nombre) {
  const mias = lista.filter((p) => p.estado === 'sin_respuesta' && (yo.revisa || p.responsable === yo.telegram_id || p.autor === yo.telegram_id))
    .sort((a, b) => Number(b.urgente) - Number(a.urgente) || a.numero - b.numero)
  if (!mias.length) return { text: 'Ninguna pregunta pendiente.' }
  const ver = mias.slice(0, 15)
  return {
    text: `<b>Pendientes (${mias.length})</b>\n\n${ver.map((p) => `<b>${p.numero}</b> · ${esc(nombreTema(p.tema))} · ${esc(nombre(p.responsable))}${p.urgente ? ' · <b>Urgente</b>' : ''}\n${esc(recortar(p.texto, 140))}`).join('\n\n')}${mias.length > ver.length ? `\n\n${ver.length} de ${mias.length}` : ''}`,
    reply_markup: teclado(ver.filter((p) => puedeResponder(p, yo)).slice(0, 10).map((p) => [`Responder ${p.numero}`, `r:${p.numero}`])),
  }
}
