/**
 * Arebot (Bruno, 28 al 30-dic-2026): la regla, pura. JS plano porque la usan el handler (`api/_preguntas.js`) y la app.
 * ⛔ Habla con nadie: qué se le manda al modelo, cómo se lee lo que contesta, cuánto costó y quién lo ve.
 * Ficha: `docs/secciones/arebot.md`.
 */
import { esAdmin, puedeVer } from '../permisos.core.js'

export const MODELO = 'claude-haiku-5-5'
/** US$ por mes calendario de Argentina (Bruno, 30-dic). Lo corta el servidor. */
export const TOPE_USD = 10
export const MAX_PREGUNTA = 600
export const MAX_CORRECTA = 4000
/** Techo de salida: pensar cuenta adentro. En la prueba salieron ~1.250 de promedio. */
export const MAX_SALIDA = 4000
/**
 * 🔴 Haiku 5.5 cobra 5 veces más por el pedido ENTERO si la entrada pasa los 100.000 tokens. Medido el 30-dic: ~2,1 caracteres
 * por token ⇒ 150.000 caracteres son ~71.000 tokens, con aire para las instrucciones y las respuestas revisadas.
 */
export const MAX_CARACTERES_MANUALES = 150_000
export const MAX_CARACTERES_REVISADAS = 20_000
const LARGO = 100_000
const PRECIO = { corto: { entrada: 0.1, salida: 0.5 }, largo: { entrada: 0.5, salida: 2.5 } }

/** @typedef {{ id: string, titulo: string, cuerpo: string, seccion?: string | null }} ManualDeBot */
/** @typedef {{ id: string, pregunta: string, respuesta_correcta: string }} Corregida */

/**
 * Quién lo ve: todo el personal (Bruno, 30-dic: «lo liberaria a todo el personal»), o sea quien tiene una función cargada y ve
 * Manuales, que es de donde contesta. Una cuenta de afuera (sin función, como Logística) ⛔.
 * @param {any} perfil
 */
export function veArebot(perfil) {
  if (!perfil) return false
  if (esAdmin(perfil)) return true
  const marcas = perfil.cuenta ? [perfil.cuenta] : ['zattia', 'bdi']
  return Array.isArray(perfil.funcion) && perfil.funcion.length > 0 && marcas.some((m) => puedeVer(perfil, m, 'manuales'))
}

/** La pregunta sin tildes, signos ni mayúsculas: dos iguales cuentan como la misma. @param {unknown} t */
export const claveDePregunta = (t) => String(t ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()

const VACIAS = new Set('que los las una uno del por para con pero como cuanto cuantos hay esta este esto me se la el lo de en y a un no si al es mi le ya o su sin mas cuando donde quiere puedo hago'.split(' '))
/** @param {unknown} t */
const raices = (t) => claveDePregunta(t).split(' ').filter((p) => p.length > 1 && !VACIAS.has(p)).map((p) => p.slice(0, 5))

/**
 * Los que entran en el techo, los más parecidos a la pregunta primero. Si entran todos, van todos y en su orden.
 * El título pesa más que el cuerpo, y una palabra que está en todos los manuales pesa menos que una que está en uno.
 * @template T
 * @param {readonly T[]} lista
 * @param {(x: T) => { titulo: string, cuerpo: string }} leer
 * @param {string} pregunta
 * @param {number} techo
 * @returns {T[]}
 */
export function losQueEntran(lista, leer, pregunta, techo) {
  const fichas = lista.map((x, i) => { const { titulo, cuerpo } = leer(x); return { x, i, largo: titulo.length + cuerpo.length, titulo: new Set(raices(titulo)), cuerpo: new Set(raices(cuerpo)) } })
  if (fichas.reduce((a, f) => a + f.largo, 0) <= techo) return [...lista]
  const buscadas = [...new Set(raices(pregunta))]
  const peso = new Map(buscadas.map((p) => [p, Math.log(1 + fichas.length / (1 + fichas.filter((f) => f.titulo.has(p) || f.cuerpo.has(p)).length))]))
  const puntos = (/** @type {typeof fichas[number]} */ f) => buscadas.reduce((a, p) => a + (peso.get(p) ?? 0) * ((f.titulo.has(p) ? 3 : 0) + (f.cuerpo.has(p) ? 1 : 0)), 0)
  let queda = techo
  return fichas.map((f) => ({ f, p: puntos(f) })).sort((a, b) => b.p - a.p || a.f.i - b.f.i)
    .filter(({ f }) => { if (f.largo > queda) return false; queda -= f.largo; return true })
    .sort((a, b) => a.f.i - b.f.i).map(({ f }) => f.x)
}

const INSTRUCCIONES = `Sos Arebot, el asistente interno de Areben. El equipo (locales, depósito, Administración) te pregunta cómo se hace algo en el monitor y en Areben Gestión. Las marcas son Zattia, Stunned y BDI. No ves el sistema: no podés mirar una venta, el stock ni un pedido, ni hacer cambios.

Contestás sólo con los manuales de abajo, que son los aprobados por la empresa. La persona está trabajando, muchas veces con una clienta adelante: necesita saber qué hacer ahora.

Cómo se escribe la respuesta:
- Castellano rioplatense, corto. Empezá por lo que hay que hacer. Si es un procedimiento, pasos numerados, con los nombres de los botones tal como figuran en el manual.
- Contestá lo que preguntó y nada más: no agregues otros temas del mismo manual.
- Si la respuesta cambia según el caso (si ya salió el pedido, si compró online o en el local, la marca) y la persona no lo dijo, poné cada caso con su respuesta en una o dos líneas. Ella después pide el detalle del suyo.
- Interpretá la pregunta como la situación que la persona tiene enfrente. «Ya hice la etiqueta y cancela» es: la clienta cancela, la etiqueta ya está hecha, ¿qué hago?
- Todo lo que afirmes o recomiendes tiene que estar en un manual. Una regla o un consejo inventado hace que el equipo le diga algo falso a una clienta. Tampoco mandes a consultar a alguien si el manual no lo dice: de lo que falta se encarga el sistema.
- Que el sistema deje hacer algo no quiere decir que esté permitido. Si preguntan si se puede, si corresponde o cuál es el plazo, y ningún manual lo dice con esas palabras, no lo deduzcas de los pasos: es "falta_regla".

Elegí el estado:
- "contestada": los manuales responden, aunque la respuesta sea «no se puede».
- "falta_regla": es una pregunta sobre cómo se trabaja y los manuales no la responden, o responden sólo una parte. En la respuesta, la primera frase dice qué es lo que no está en los manuales; después, sólo si ayuda a esa pregunta, lo que sí dicen. No hagas una lista de temas parecidos.
- "no_corresponde": pide un dato y no una forma de trabajar (el stock de un producto, el estado de una venta, un precio, un horario), o pregunta por costos, márgenes, sueldos o datos de una persona. Decí en una o dos frases que desde acá no se puede ver o contestar y, si un manual dice en qué pantalla se mira, cuál es. También si es un saludo, un agradecimiento o algo que no es una pregunta de trabajo: contestá en una frase.

En "guias" van los títulos exactos de los manuales de donde sale la respuesta; vacío si ninguno.
En "falta" va, sólo con "falta_regla", lo que la empresa tiene que definir, escrito para alguien que no leyó la conversación. Es la duda de la persona, no una pregunta para ella. En los otros estados, vacío.
No escribas en "respuesta" el estado, el nombre de estos campos ni la lista de manuales usados.`

const CON_REVISADAS = `

Además de los manuales tenés las respuestas revisadas, al final. Las escribió la empresa para completar lo que falta en los manuales y corregir lo que contestaste mal: valen igual que un manual, y si se contradicen vale la respuesta revisada. Leelas ANTES de elegir el estado. Si una responde la situación de la persona, aunque esté preguntada con otras palabras, el estado es "contestada" (nunca "falta_regla"), contestás con lo que dice y ponés su código en "revisadas". Si es de otro tema, no la uses. "revisadas" va vacío si no usaste ninguna.`

/** Un título o un texto cargado a mano ⛔ puede cerrar la etiqueta que lo contiene. @param {unknown} t */
const limpio = (t) => String(t ?? '').replace(/<(?=\/?(?:manual|manuales|revisada|revisadas|conversacion|pregunta|pantalla)\b)/gi, '‹')

/**
 * El pedido a la API, entero. `usados` y `revisadas` son lo que viajó: contra eso se lee la respuesta.
 * @param {{ manuales: readonly ManualDeBot[], corregidas?: readonly Corregida[], texto: string, seccion?: string | null, anteriores?: readonly { pregunta: string, respuesta: string }[] }} p
 */
export function armarPedido({ manuales, corregidas = [], texto, seccion = null, anteriores = [] }) {
  // «¿y si es de BDI?» sola ⛔ dice el tema: para elegir manuales cuentan también las preguntas de antes.
  const tema = [...anteriores.map((a) => a.pregunta), texto].join(' ')
  const usados = losQueEntran(manuales, (m) => m, tema, MAX_CARACTERES_MANUALES)
  const revisadas = losQueEntran(corregidas, (c) => ({ titulo: c.pregunta, cuerpo: c.respuesta_correcta }), tema, MAX_CARACTERES_REVISADAS).map((c, i) => ({ codigo: `R${i + 1}`, ...c }))
  const system = INSTRUCCIONES + (revisadas.length ? CON_REVISADAS : '')
    + `\n\n<manuales>\n${usados.map((m) => `<manual titulo="${limpio(m.titulo).replace(/"/g, "'")}">\n${limpio(m.cuerpo)}\n</manual>`).join('\n')}\n</manuales>`
    + (revisadas.length ? `\n\n<revisadas>\n${revisadas.map((r) => `<revisada codigo="${r.codigo}">\nPregunta: ${limpio(r.pregunta)}\nRespuesta: ${limpio(r.respuesta_correcta)}\n</revisada>`).join('\n')}\n</revisadas>` : '')
  const mensaje = (seccion ? `<pantalla>${limpio(seccion)}</pantalla>\n` : '')
    + (anteriores.length ? `<conversacion>\n${anteriores.map((a) => `Persona: ${limpio(a.pregunta)}\nArebot: ${limpio(a.respuesta)}`).join('\n')}\n</conversacion>\n` : '')
    + `<pregunta>${limpio(texto)}</pregunta>`
  /** @type {Record<string, unknown>} */
  const properties = {
    estado: { type: 'string', enum: ['contestada', 'falta_regla', 'no_corresponde'] },
    respuesta: { type: 'string' },
    // Todos los títulos y ⛔ sólo los que viajaron: el esquema se compila y se guarda; si cambia en cada pregunta, tarda de más.
    guias: { type: 'array', items: { type: 'string', enum: [...new Set(manuales.map((m) => m.titulo.replace(/"/g, "'")))] } },
    falta: { type: 'string' },
    ...(revisadas.length ? { revisadas: { type: 'array', items: { type: 'string' } } } : {}),
  }
  return {
    usados,
    revisadas,
    cuerpo: {
      model: MODELO,
      max_tokens: MAX_SALIDA,
      system,
      messages: [{ role: 'user', content: mensaje }],
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: { type: 'object', additionalProperties: false, required: Object.keys(properties), properties } } },
    },
  }
}

const n = (/** @type {unknown} */ x) => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : 0)

/** Lo que costó, por el `usage` de la API. @param {any} uso */
export function costoDe(uso) {
  const escrita = n(uso?.cache_creation_input_tokens), leida = n(uso?.cache_read_input_tokens), nueva = n(uso?.input_tokens), salida = n(uso?.output_tokens)
  const entrada = nueva + escrita + leida
  const p = entrada > LARGO ? PRECIO.largo : PRECIO.corto
  return { entrada, salida, usd: ((nueva + escrita * 1.25 + leida * 0.1) * p.entrada + salida * p.salida) / 1e6 }
}

/**
 * Se cortó esperando: la API pudo cobrar y ⛔ sabemos cuánto. Se anota de más, para que el tope ⛔ se pase sin que se vea.
 * @param {{ system: string, messages: { content: string }[] }} cuerpo
 */
export const costoSinRespuesta = (cuerpo) => costoDe({ input_tokens: Math.ceil((cuerpo.system.length + cuerpo.messages[0].content.length) / 2), output_tokens: MAX_SALIDA }).usd

/**
 * Lo que contestó la API, revisado. Lanza con el motivo (para el registro, ⛔ para la pantalla) si ⛔ sirve.
 * 🔴 «contestada» sin ningún manual ni respuesta revisada atrás ⛔ se muestra como regla: pasa a «falta_regla».
 * @param {any} j
 * @param {{ usados: readonly ManualDeBot[], revisadas: readonly { codigo: string, id: string }[] }} p
 * @param {string} pregunta
 */
export function leerRespuesta(j, p, pregunta) {
  if (j?.stop_reason !== 'end_turn') throw new Error(`la respuesta terminó en ${j?.stop_reason ?? 'nada'}`)
  // Puede empezar con un bloque de pensamiento: se lee por tipo, ⛔ por posición.
  const texto = (Array.isArray(j.content) ? j.content : []).filter((/** @type {any} */ b) => b?.type === 'text').map((/** @type {any} */ b) => b.text).join('')
  /** @type {any} */
  let d
  try { d = JSON.parse(texto) } catch { throw new Error('la respuesta no es JSON') }
  const respuesta = String(d?.respuesta ?? '').trim()
  let estado = String(d?.estado ?? '').toLowerCase()
  if (!respuesta || !['contestada', 'falta_regla', 'no_corresponde'].includes(estado)) throw new Error('la respuesta vino incompleta')
  // La API ⛔ garantiza las mayúsculas de un `enum`.
  const iguales = (/** @type {unknown} */ a, /** @type {string} */ b) => String(a).toLowerCase() === b.toLowerCase()
  const lista = (/** @type {unknown} */ x) => (Array.isArray(x) ? x : [])
  const guias = p.usados.filter((m) => lista(d.guias).some((g) => iguales(g, m.titulo.replace(/"/g, "'")))).map(({ id, titulo }) => ({ id, titulo }))
  const revisadas = p.revisadas.filter((r) => lista(d.revisadas).some((c) => iguales(c, r.codigo))).map((r) => r.id)
  if (estado === 'contestada' && !guias.length && !revisadas.length) estado = 'falta_regla'
  return { estado, respuesta, guias, revisadas, falta: estado === 'falta_regla' ? String(d.falta ?? '').trim() || pregunta : '' }
}

/** El 1° del mes en Argentina (UTC-3), en ISO. @param {Date} [ahora] */
export function desdeDelMes(ahora = new Date()) {
  const ar = new Date(ahora.getTime() - 3 * 3600e3)
  return new Date(Date.UTC(ar.getUTCFullYear(), ar.getUTCMonth(), 1, 3)).toISOString()
}

/**
 * «Para revisar»: las pendientes, juntando las que preguntan lo mismo. Manda la última; las más repetidas arriba.
 * @param {readonly any[]} filas  de la más nueva a la más vieja
 */
export function agruparRevision(filas) {
  /** @type {Map<string, any>} */
  const grupos = new Map()
  for (const f of filas) {
    const k = claveDePregunta(f.pregunta) || f.id, ya = grupos.get(k)
    if (ya) { ya.veces += 1; continue }
    const incorrecta = f.util === false
    grupos.set(k, { id: f.id, motivo: incorrecta ? 'incorrecta' : 'sin_respuesta', pregunta: f.pregunta, respuesta: f.respuesta ?? '', detalle: (incorrecta ? f.detalle : f.falta) ?? '', autor: f.autor, seccion: f.seccion ?? null, veces: 1, creado_en: f.creado_en })
  }
  return [...grupos.values()].sort((a, b) => b.veces - a.veces || Date.parse(b.creado_en) - Date.parse(a.creado_en))
}

/** Lo que manda la pantalla, limpio. Lanza con el motivo para mostrar. @param {any} b */
export function preguntaValida(b) {
  const texto = String(b?.texto ?? '').trim()
  if (!texto) throw new Error('Falta la pregunta.')
  if (texto.length > MAX_PREGUNTA) throw new Error(`La pregunta pasa los ${MAX_PREGUNTA} caracteres.`)
  const anteriores = (Array.isArray(b.anteriores) ? b.anteriores : []).slice(-3)
    .map((/** @type {any} */ a) => ({ pregunta: String(a?.pregunta ?? '').slice(0, MAX_PREGUNTA), respuesta: String(a?.respuesta ?? '').slice(0, 3000) }))
    .filter((/** @type {{ pregunta: string }} */ a) => a.pregunta)
  return { texto, seccion: b.seccion ? String(b.seccion).slice(0, 80) : null, anteriores }
}
