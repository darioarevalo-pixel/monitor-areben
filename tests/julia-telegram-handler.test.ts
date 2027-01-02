// JulIA en Telegram, entera, contra una base falsa que filtra y guarda y un Telegram falso que anota lo que se le manda.
// El oráculo es lo que quedó en las tablas y lo que recibió cada chat.
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'

type Fila = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
const PK: Record<string, string> = { julia_personas: 'telegram_id', julia_temas: 'tema', julia_sistemas: 'sistema', julia_central: 'tema', julia_preguntas: 'numero', julia_avisos_telegram: 'update_id', bot_preguntas: 'id', manuales: 'id' }
let t: Record<string, Fila[]> = {}, n = 0
const uid = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`
const DE_FABRICA: Record<string, () => Fila> = {
  bot_preguntas: () => ({ id: uid(++n), revision: null, util: null, revisadas: [], creado_en: new Date().toISOString() }),
  julia_preguntas: () => ({ numero: 100 + ++n, estado: 'sin_respuesta', urgente: false, avisos: 0, respuesta: null, tarjeta_id: null, espera_desde: new Date().toISOString() }),
  julia_personas: () => ({ activo: false, revisa: false }), julia_temas: () => ({ responsable: null }), julia_avisos_telegram: () => ({ recibido_en: new Date().toISOString() }),
}
function consulta(tabla: string) {
  const f: ((x: Fila) => boolean)[] = [], filas = () => (t[tabla] ??= []), van = () => filas().filter((x) => f.every((p) => p(x)))
  let hacer = (): Fila => ({ data: van().map((x) => ({ ...x })), error: null })
  const uno = async () => { const r = hacer(); return { ...r, data: Array.isArray(r.data) ? (r.data[0] ?? null) : r.data } }
  const poner = (x: Fila, pisa: boolean) => () => {
    const ya = filas().find((y) => y[PK[tabla]] === x[PK[tabla]])
    if (ya && !pisa) return { data: null, error: { code: '23505', message: 'duplicate key' } }
    if (ya) { Object.assign(ya, x); return { data: [{ ...ya }], error: null } }
    const nueva = { ...DE_FABRICA[tabla]?.(), ...x }; filas().push(nueva); return { data: [{ ...nueva }], error: null }
  }
  const q: Fila = {
    select: () => q, limit: () => q, order: () => q,
    eq: (c: string, v: unknown) => { f.push((x) => x[c] === v); return q },
    lt: (c: string, v: string) => { f.push((x) => x[c] < v); return q },
    in: (c: string, v: unknown[]) => { f.push((x) => v.includes(x[c])); return q },
    not: (c: string) => { f.push((x) => x[c] != null); return q },
    insert: (x: Fila) => { hacer = poner(x, false); return q }, upsert: (x: Fila) => { hacer = poner(x, true); return q },
    update: (x: Fila) => { hacer = () => { const l = van(); l.forEach((y) => Object.assign(y, x)); return { data: l.map((y) => ({ ...y })), error: null } }; return q },
    delete: () => { hacer = () => { const l = van(); t[tabla] = filas().filter((y) => !l.includes(y)); return { data: null, error: null } }; return q },
    single: uno, maybeSingle: uno, then: (ok: (v: unknown) => unknown, no?: (e: unknown) => unknown) => Promise.resolve().then(() => hacer()).then(ok, no),
  }
  return q
}
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ from: consulta, rpc: async () => ({ data: '0', error: null }) }) }))

const LOCAL = 11, LORENA = 22, BRUNO = 33, AJENO = 99, GRUPO = -1001234, ZATTIA = 5, PRODUCCION = 6
const SECRETO = 's'.repeat(40), CLAVE = '123:CLAVE-DEL-BOT'
const SABE = { estado: 'contestada', respuesta: 'Pedile una **foto**.', guias: ['Falla'], falta: '' }
const NO_SABE = { estado: 'falta_regla', respuesta: 'No está en los manuales.', guias: [], falta: 'Qué se hace.' }
let enviados: Fila[], ia: Mock<() => Fila>, rechaza: (m: string, b: Fila) => string | null, miembros: number[] = [], up = 0, mid = 1000, handler: (a: unknown, b: unknown) => Promise<unknown>

beforeEach(async () => {
  t = { manuales: [{ id: 'm1', titulo: 'Falla', cuerpo: 'Pedir foto.', publicado: true }],
    julia_personas: [{ telegram_id: LOCAL, nombre: 'Local Zattia', activo: true, revisa: false }, { telegram_id: LORENA, nombre: 'Lorena', activo: true, revisa: false }, { telegram_id: BRUNO, nombre: 'Bruno', activo: true, revisa: true }],
    julia_temas: [{ tema: 'local-zattia', chat_id: GRUPO, hilo_id: ZATTIA, responsable: LORENA }, { tema: 'produccion', chat_id: GRUPO, hilo_id: PRODUCCION, responsable: BRUNO }] }
  n = 0; enviados = []; ia = vi.fn(() => NO_SABE); rechaza = () => null; miembros = []
  for (const [k, v] of Object.entries({ TELEGRAM_BOT_TOKEN: CLAVE, TELEGRAM_SECRETO: SECRETO, ANTHROPIC_API_KEY: 'x', SUPABASE_SERVICE_KEY: 'x', CRON_SECRET: 'reloj' })) vi.stubEnv(k, v)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.stubGlobal('fetch', vi.fn(async (url: string, o: { body: string }) => {
    if (String(url).includes('api.anthropic.com')) return { ok: true, status: 200, json: async () => ({ stop_reason: 'end_turn', usage: { input_tokens: 100, output_tokens: 10 }, content: [{ type: 'text', text: JSON.stringify(ia()) }] }) }
    const metodo = String(url).split('/').pop()!, b = JSON.parse(o.body), no = rechaza(metodo, b)
    if (no) return { ok: false, status: 403, json: async () => ({ ok: false, error_code: 403, description: no }) }
    const message_id = ++mid; enviados.push({ metodo, message_id, ...b })
    return { ok: true, status: 200, json: async () => ({ ok: true, result: { message_id, status: miembros.includes(b.user_id) ? 'member' : 'left' } }) }
  }))
  handler = (await import('../api/_julia-telegram.js')).default as unknown as typeof handler
})
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); vi.useRealTimers() })

async function pedir(r: Fila) {
  const s: Fila = { code: 0, body: null, setHeader() {}, status(c: number) { s.code = c; return s }, json(b: Fila) { s.body = b; return s } }
  await handler({ method: 'POST', headers: {}, query: {}, ...r }, s)
  return { code: s.code, body: s.body }
}
const llega = (u: Fila, headers: Fila = { 'x-telegram-bot-api-secret-token': SECRETO }) => pedir({ headers, body: { update_id: ++up, ...u } })
const de = (id: number) => ({ id, first_name: `P${id}`, is_bot: false })
/** Como llega de verdad: en un tema, todo mensaje «contesta» al que lo creó. */
const enTema = (quien: number, text: string, hilo = ZATTIA, a: Fila | null = null) => { const message_id = ++mid; return llega({ message: { message_id, from: de(quien), chat: { id: GRUPO, type: 'supergroup' }, is_topic_message: true, message_thread_id: hilo, text, reply_to_message: a ?? { message_id: hilo, from: de(BRUNO), forum_topic_created: {} } } }).then(() => message_id) }
const privado = (quien: number, text: string, a: Fila | null = null) => llega({ message: { message_id: ++mid, from: de(quien), chat: { id: quien, type: 'private' }, text, ...(a ? { reply_to_message: a } : {}) } })
const toca = (quien: number, data: string, chat: Fila = { id: GRUPO, type: 'supergroup' }, extra: Fila = {}) => llega({ callback_query: { id: 'cb', from: de(quien), data, message: { message_id: 1, text: 'x', chat, ...(chat.type === 'private' ? {} : { is_topic_message: true, message_thread_id: ZATTIA }), ...extra } } })
const P = () => t.julia_preguntas ?? [], a = (chat: number) => enviados.filter((e) => e.metodo === 'sendMessage' && e.chat_id === chat), carteles = () => enviados.filter((e) => e.metodo === 'answerCallbackQuery').map((e) => e.text)
const delBot = (text: string) => ({ message_id: 1, from: { id: 7, is_bot: true }, text })

describe('la puerta', () => {
  it('🔴 sin el secreto, o con otro, ⛔ hace nada', async () => {
    expect((await llega({ message: { from: de(LOCAL) } }, {})).code).toBe(401)
    expect((await llega({ message: { from: de(LOCAL) } }, { 'x-telegram-bot-api-secret-token': 'x' })).code).toBe(401)
    vi.stubEnv('TELEGRAM_SECRETO', ''); expect((await llega({}, { 'x-telegram-bot-api-secret-token': '' })).code).toBe(503)
    expect(enviados).toEqual([]); expect(t.julia_avisos_telegram).toBeUndefined()
  })
  it('🔴 el mismo aviso dos veces se atiende una', async () => {
    const m = { message: { message_id: 1, from: de(LOCAL), chat: { id: GRUPO, type: 'supergroup' }, is_topic_message: true, message_thread_id: ZATTIA, text: '¿Qué hago?' } }
    await llega(m); up--; const r = await llega(m)
    expect(r).toEqual({ code: 200, body: { ok: true, repetido: true } }); expect(P()).toHaveLength(1)
  })
  it('🔴 un desconocido ⛔ gasta ni ve nada: el que revisa recibe el pedido, una sola vez, y le da acceso', async () => {
    await enTema(AJENO, '¿Cuánto vendimos?'); expect(a(BRUNO)).toHaveLength(1); expect(t.bot_preguntas).toBeUndefined(); await privado(AJENO, '¿Cuánto vendimos?')
    expect(ia).not.toHaveBeenCalled(); expect(P()).toEqual([])
    expect(a(BRUNO)).toHaveLength(1); expect(a(AJENO).map((e) => e.text)).toEqual(['Sin acceso.']); expect(a(GRUPO)).toEqual([])
    await toca(LORENA, `p:1:${AJENO}`); expect(t.julia_personas.find((p) => p.telegram_id === AJENO)!.activo).toBe(false)
    await toca(BRUNO, `p:1:${AJENO}`, { id: BRUNO, type: 'private' }); expect(t.julia_personas.find((p) => p.telegram_id === AJENO)!.activo).toBe(true)
  })
  it('🔴 otro grupo ⛔ se atiende', async () => {
    await llega({ message: { message_id: 1, from: de(LOCAL), chat: { id: -100999, type: 'supergroup' }, text: '¿Qué hago?' } })
    expect(ia).not.toHaveBeenCalled(); expect(enviados).toEqual([])
  })
  it('🔴 la clave del bot ⛔ sale en el registro', async () => {
    rechaza = () => 'Forbidden'; await enTema(LOCAL, '¿Qué hago?')
    const log = (console.error as unknown as Mock).mock.calls.flat().join(' ')
    expect(log).toContain('Forbidden'); expect(log).not.toContain('CLAVE-DEL-BOT'); expect(log).not.toContain('Qué hago')
  })
  it('el primer alta es una sola y con el código', async () => {
    const { codigoDeAlta } = await import('../api/_julia-telegram.js'); t.julia_personas = []
    await privado(BRUNO, `/start ${'0'.repeat(32)}`); expect(t.julia_personas[0]).toMatchObject({ activo: false, revisa: false })
    await privado(BRUNO, `/start ${codigoDeAlta(SECRETO)}`); expect(t.julia_personas[0]).toMatchObject({ activo: true, revisa: true })
    await privado(AJENO, `/start ${codigoDeAlta(SECRETO)}`); expect(t.julia_personas.find((p) => p.telegram_id === AJENO)).toMatchObject({ activo: false, revisa: false })
  })
})

describe('en el grupo', () => {
  it('contesta con el manual y ⛔ queda pregunta', async () => {
    ia.mockReturnValue(SABE); const m = await enTema(LOCAL, '¿Qué hago con una falla?')
    expect(a(GRUPO)).toHaveLength(1); expect(a(GRUPO)[0]).toMatchObject({ message_thread_id: ZATTIA, reply_parameters: { message_id: m } })
    expect(a(GRUPO)[0].text).toContain('Manual: Falla'); expect(P()).toEqual([])
  })
  it('la charla ⛔ gasta ni se registra', async () => {
    await enTema(LOCAL, 'Buen día'); await enTema(LOCAL, '¿Vos qué decís?', ZATTIA, { message_id: 3, from: de(LORENA), text: 'hola' })
    expect(ia).not.toHaveBeenCalled(); expect(enviados).toEqual([])
  })
  it('lo que ⛔ sabe queda con su responsable, y le llega en privado', async () => {
    await enTema(LOCAL, '¿Y si falta uno?')
    expect(P()[0]).toMatchObject({ responsable: LORENA, autor: LOCAL, estado: 'sin_respuesta', motivo: 'No está en los manuales.', tarjeta_id: a(GRUPO)[0].message_id })
    expect(a(LORENA)[0].text).toContain('Nueva pregunta'); expect(a(BRUNO)).toEqual([])
  })
  it('la pregunta del propio responsable va al que revisa', async () => { await enTema(LORENA, '¿Qué hago?'); expect(P()[0].responsable).toBe(BRUNO) })
  it('sin IA (Producción), registra y ⛔ gasta; con la IA caída, también registra', async () => {
    await enTema(LOCAL, '¿Corto el negro?', PRODUCCION); expect(ia).not.toHaveBeenCalled(); expect(P()[0]).toMatchObject({ responsable: BRUNO, motivo: null })
    vi.stubEnv('ANTHROPIC_API_KEY', ''); await enTema(LOCAL, '¿Y si falta uno?'); expect(P()).toHaveLength(2)
  })
  it('«No» en «¿Fue útil?» la deja como pregunta; ⛔ la marca otro ni dos veces', async () => {
    ia.mockReturnValue(SABE); await enTema(LOCAL, '¿Qué hago con una falla?'); const id = t.bot_preguntas[0].id
    await toca(LORENA, `u:0:${id}`); expect(P()).toEqual([])
    await toca(LOCAL, `u:0:${id}`); await toca(LOCAL, `u:0:${id}`)
    expect(P()).toHaveLength(1); expect(P()[0].motivo).toBe('Respuesta incorrecta.'); expect(t.bot_preguntas[0]).toMatchObject({ util: false, revision: 'pendiente' })
  })
})

describe('responder y aprender', () => {
  beforeEach(async () => { await enTema(LOCAL, '¿Y si falta uno?') })
  const num = () => P()[0].numero
  it('🔴 responde sólo el responsable o el que revisa', async () => {
    await toca(LOCAL, `r:${num()}`); expect(carteles()).toContain('Responde Lorena.')
    await enTema(LOCAL, 'Se lo mandamos', ZATTIA, delBot(`Responder · Pregunta ${num()}\nx`)); expect(P()[0].estado).toBe('sin_respuesta')
  })
  it('desde el privado: la respuesta sale en el tema y a Bruno le llega «Para revisar»', async () => {
    await toca(LORENA, `r:${num()}`, { id: LORENA, type: 'private' }); const pide = a(LORENA).at(-1)!
    expect(pide.reply_markup.force_reply).toBe(true)
    await privado(LORENA, 'Pedile una foto.', delBot(pide.text.replace(/<[^>]+>/g, '')))
    expect(P()[0]).toMatchObject({ estado: 'respondida', respuesta: 'Pedile una foto.', respondio: LORENA })
    expect(a(GRUPO).at(-1)!.text).toContain('Pedile una foto.'); expect(a(BRUNO).at(-1)!.text).toContain('Para revisar')
  })
  it('contestarle a la persona en el grupo, como en cualquier chat, vale', async () => {
    await enTema(LORENA, 'Pedile una foto.', ZATTIA, { message_id: P()[0].mensaje_id, from: de(LOCAL), text: 'x' })
    expect(P()[0].estado).toBe('respondida'); expect(a(GRUPO)).toHaveLength(1)
  })
  it('🔴 JulIA la aprende RECIÉN con el OK de Bruno; ⛔ con el de Lorena', async () => {
    await enTema(LORENA, 'Pedile una foto.', ZATTIA, { message_id: P()[0].mensaje_id, from: de(LOCAL), text: 'x' })
    expect(t.bot_preguntas[0].respuesta_correcta).toBeUndefined()
    await toca(LORENA, `k:g:${num()}`); expect(t.bot_preguntas[0].respuesta_correcta).toBeUndefined()
    await toca(BRUNO, `k:g:${num()}`, { id: BRUNO, type: 'private' })
    expect(t.bot_preguntas[0]).toMatchObject({ revision: 'corregida', respuesta_correcta: 'Pedile una foto.', revisado_por: 'Bruno' })
  })
  it('«Editar» guarda lo que escribe Bruno; «Descartar» ⛔ enseña nada', async () => {
    await privado(BRUNO, 'Pedile foto y número.', delBot(`Editar respuesta · Pregunta ${num()}\nx`))
    expect(t.bot_preguntas[0].respuesta_correcta).toBe('Pedile foto y número.')
    await enTema(LOCAL, '¿Y si está roto?'); await toca(BRUNO, `k:d:${P()[1].numero}`, { id: BRUNO, type: 'private' })
    expect(t.bot_preguntas[1]).toMatchObject({ revision: 'descartada' }); expect(t.bot_preguntas[1].respuesta_correcta).toBeUndefined()
  })
  it('asignar, urgente, resolver y reabrir', async () => {
    await toca(LOCAL, `a:${num()}`); expect(P()[0].responsable).toBe(LORENA)
    await toca(LOCAL, `g:${num()}`); expect(P()[0].urgente).toBe(true); expect(a(BRUNO).at(-1)!.text).toContain('Urgente')
    await toca(LORENA, `a:${num()}`); expect(P()[0].responsable).toBe(BRUNO)
    await toca(LOCAL, `s:${num()}`); expect(P()[0].estado).toBe('sin_respuesta')
    await enTema(BRUNO, 'Sí.', ZATTIA, delBot(`Responder · Pregunta ${num()}\nx`)); await toca(LOCAL, `s:${num()}`); expect(P()[0].estado).toBe('resuelta')
    await toca(LOCAL, `o:${num()}`); expect(P()[0]).toMatchObject({ estado: 'sin_respuesta', avisos: 0 })
  })
})

describe('en privado', () => {
  it('lo que ⛔ sabe pregunta el tema, y desde ahí va al grupo una sola vez', async () => {
    await privado(LOCAL, 'cierro antes el viernes'); const id = t.bot_preguntas[0].id
    expect(P()).toEqual([]); expect(a(LOCAL).at(-1)!.reply_markup.inline_keyboard.flat().map((b: Fila) => b.text)).toEqual(['Local Zattia', 'Producción'])
    await toca(LOCAL, `t:local-zattia:${id}`, { id: LOCAL, type: 'private' }); await toca(LOCAL, `t:local-zattia:${id}`, { id: LOCAL, type: 'private' })
    expect(P()).toHaveLength(1); expect(P()[0]).toMatchObject({ tema: 'local-zattia', responsable: LORENA })
  })
  it('/pendientes: Bruno ve todas; Lorena, las suyas', async () => {
    await enTema(LOCAL, '¿Y si falta uno?'); await enTema(LOCAL, '¿Corto el negro?', PRODUCCION)
    await privado(BRUNO, '/pendientes'); await privado(LORENA, '/pendientes')
    expect(a(BRUNO).at(-1)!.text).toContain('Pendientes (2)'); expect(a(LORENA).at(-1)!.text).toContain('Pendientes (1)')
  })
})

describe('los temas por lugar', () => {
  const GER = 44, SISTEMAS = 7
  beforeEach(() => {
    t.julia_personas.push({ telegram_id: GER, nombre: 'Ger', activo: true, revisa: false })
    t.julia_temas.push({ tema: 'sistemas', chat_id: GRUPO, hilo_id: SISTEMAS, responsable: BRUNO })
    t.julia_sistemas = [{ sistema: 'ingresos', responsable: GER }]
  })
  const sis = { message_thread_id: SISTEMAS }
  it('Sistemas: se elige cuál es, va a su responsable y recién ahí se avisa', async () => {
    await enTema(LOCAL, '¿Por qué no abre?', SISTEMAS); expect([a(BRUNO).length, a(GER).length]).toEqual([0, 0])
    const num = P()[0].numero; expect(P()[0].responsable).toBe(BRUNO)
    await toca(AJENO, `y:ingresos:${num}`, undefined, sis); await toca(LORENA, `y:ingresos:${num}`, undefined, sis); expect(P()[0].sistema).toBeUndefined()
    await toca(LOCAL, `y:ingresos:${num}`, undefined, sis)
    expect(P()[0]).toMatchObject({ sistema: 'ingresos', responsable: GER }); expect([a(BRUNO).length, a(GER).length]).toEqual([0, 1])
    await toca(LOCAL, `y:tablero:${num}`, undefined, sis); expect(P()[0].sistema).toBe('ingresos')
    await enTema(GER, 'Ya quedó.', SISTEMAS, { message_id: P()[0].tarjeta_id, from: { id: 7, is_bot: true }, text: 'x' }); expect(P()[0]).toMatchObject({ estado: 'respondida', respondio: GER })
  })
  it('un sistema sin responsable, o si pregunta él mismo, queda en el del tema', async () => {
    await enTema(LOCAL, '¿Por qué no abre?', SISTEMAS); await toca(LOCAL, `y:maketa:${P()[0].numero}`, undefined, sis)
    await enTema(GER, '¿Lo cambio?', SISTEMAS); await toca(GER, `y:ingresos:${P()[1].numero}`, undefined, sis)
    expect(P().map((p) => p.responsable)).toEqual([BRUNO, BRUNO]); expect(a(BRUNO)).toHaveLength(2)
  })
  it('/sistemas: sólo el que revisa', async () => {
    const mio = { id: BRUNO, type: 'private' }
    await privado(LORENA, '/sistemas'); expect(a(LORENA)).toEqual([]); await toca(LORENA, `z:monitor:${LORENA}`); expect(t.julia_sistemas).toHaveLength(1)
    await privado(BRUNO, '/sistemas'); expect(a(BRUNO).at(-1)!.text).toContain('Ingresos: Ger')
    await toca(BRUNO, 'z:monitor', mio); await toca(BRUNO, `z:monitor:${BRUNO}`, mio); expect(t.julia_sistemas).toContainEqual({ sistema: 'monitor', responsable: BRUNO })
  })
  it('la pregunta de un turno la cierra el otro; en otro tema ⛔', async () => {
    const TARDE = 55; t.julia_personas.push({ telegram_id: TARDE, nombre: 'Tarde', activo: true, revisa: false })
    await enTema(LOCAL, '¿Y si falta uno?'); await enTema(LOCAL, '¿Corto el negro?', PRODUCCION); P().forEach((p) => { p.estado = 'respondida' })
    for (const p of P()) await toca(TARDE, `s:${p.numero}`); expect(P().map((p) => p.estado)).toEqual(['resuelta', 'respondida'])
  })
  it('🔴 un tema viejo, por asunto, ⛔ contesta ni se ofrece', async () => {
    t.julia_temas.push({ tema: 'caja', chat_id: GRUPO, hilo_id: 9, responsable: BRUNO }); await enTema(LOCAL, '¿Cómo cierro?', 9); expect(enviados).toEqual([])
    await privado(LOCAL, 'cierro antes el viernes'); expect(JSON.stringify(a(LOCAL).at(-1))).not.toContain('t:caja')
  })
})

describe('un grupo por lugar y Areben Trabajo', () => {
  const LUGAR = -1007777, DARIO = 66
  const enLugar = (quien: number, text: string, mas: Fila = {}) => { const message_id = ++mid; return llega({ message: { message_id, from: de(quien), chat: { id: LUGAR, type: 'supergroup' }, text, ...mas } }).then(() => message_id) }
  const aLugar = (quien: number, data: string) => toca(quien, data, { id: LUGAR, type: 'supergroup' }, { is_topic_message: false, message_thread_id: undefined })
  const botones = (e: Fila) => e.reply_markup.inline_keyboard.flat().map((b: Fila) => b.text)
  const ultima = (chat: number, id: number) => enviados.filter((e) => e.metodo === 'editMessageText' && e.chat_id === chat && e.message_id === id).at(-1)!
  beforeEach(() => {
    t.julia_personas.push({ telegram_id: DARIO, nombre: 'Darío', activo: true, revisa: false })
    t.julia_temas = [{ tema: 'local-zattia', chat_id: LUGAR, hilo_id: 0, responsable: DARIO }, { tema: 'produccion', chat_id: GRUPO, hilo_id: PRODUCCION, responsable: BRUNO }, { tema: 'sistemas', chat_id: GRUPO, hilo_id: 7, responsable: BRUNO }]
    t.julia_central = [{ tema: 'local-zattia', chat_id: GRUPO, hilo_id: ZATTIA }, { tema: 'produccion', chat_id: GRUPO, hilo_id: PRODUCCION }, { tema: 'sistemas', chat_id: GRUPO, hilo_id: 7 }]
    miembros = [BRUNO, DARIO]
  })
  const delCentral = () => ({ message_id: P()[0].central_id, from: { id: 7, is_bot: true }, text: 'Local Zattia' })
  it('lo que JulIA sabe lo contesta en el lugar y a ellos ⛔ les llega nada', async () => {
    ia.mockReturnValue(SABE); await enLugar(LOCAL, '¿Qué hago con una falla?')
    expect(a(LUGAR)).toHaveLength(1); expect(a(GRUPO)).toEqual([]); expect(a(DARIO)).toEqual([])
  })
  it('la ida y la vuelta: se responde en Areben Trabajo y le llega a quien preguntó', async () => {
    const m = await enLugar(LOCAL, '¿Y si falta uno?'), [en, central] = [a(LUGAR)[0], a(GRUPO)[0]]
    expect(botones(en)).toEqual(['Es de un sistema', 'Marcar urgente']); expect(botones(central)).toEqual(['Responder', 'Asignar a Bruno', 'Marcar urgente'])
    expect(central).toMatchObject({ message_thread_id: ZATTIA }); expect(central.text).toContain('Local Zattia'); expect(central.text).toContain(`tg://user?id=${DARIO}`)
    expect(a(DARIO)).toEqual([]) // Ya la ve, nombrado, en Areben Trabajo.
    await toca(DARIO, `r:${P()[0].numero}`); expect(a(GRUPO).at(-1)!.text).toMatch(/Darío<\/a>, escribí la respuesta\.$/); expect(a(GRUPO).at(-1)!.reply_markup.force_reply).toBe(true)
    await enTema(DARIO, 'Se cancela.', ZATTIA, delBot(a(GRUPO).at(-1)!.text.replace(/<[^>]+>/g, '')))
    expect(a(LUGAR).at(-1)).toMatchObject({ reply_parameters: { message_id: m } }); expect(a(LUGAR).at(-1)!.text).toContain('Se cancela.')
    expect(P()[0]).toMatchObject({ estado: 'respondida', respondio: DARIO }); expect(a(GRUPO).at(-1)!.text).toBe('Respuesta enviada a Local Zattia.')
    expect(ultima(LUGAR, P()[0].tarjeta_id).text).toContain('Respondida'); expect(ultima(GRUPO, P()[0].central_id).text).toContain('Darío: Se cancela.')
  })
  it('🔴 lo que hablan entre ellos ⛔ le llega al lugar', async () => {
    await enLugar(LOCAL, '¿Y si falta uno?'); const antes = a(LUGAR).length
    await enTema(DARIO, '¿Esto lo ves vos?', ZATTIA); await enTema(DARIO, 'Ni idea, fijate', ZATTIA, delCentral()); await enTema(BRUNO, 'Dale', ZATTIA, { message_id: 9, from: de(DARIO), text: 'x' })
    expect(a(LUGAR)).toHaveLength(antes); expect(P()).toHaveLength(1); expect(P()[0].estado).toBe('sin_respuesta'); expect(ia).toHaveBeenCalledTimes(1)
    expect(a(GRUPO).at(-1)!.text).toContain('No se envió.')
  })
  it('🔴 si la respuesta ⛔ le llegó a quien preguntó, sigue sin respuesta y se avisa', async () => {
    await enLugar(LOCAL, '¿Y si falta uno?'); rechaza = (x, b) => (x === 'sendMessage' && b.chat_id === LUGAR ? 'Forbidden' : null)
    await enTema(BRUNO, 'Sí.', ZATTIA, delBot(`Responder · Pregunta ${P()[0].numero}\nx`))
    expect(P()[0]).toMatchObject({ estado: 'sin_respuesta', respuesta: null }); expect(a(GRUPO).at(-1)!.text).toContain('No se pudo enviar'); expect(a(BRUNO)).toEqual([])
  })
  it('si Areben Trabajo ⛔ anda, la pregunta queda y avisa en privado', async () => {
    rechaza = (x, b) => (x === 'sendMessage' && b.chat_id === GRUPO ? 'Forbidden' : null); await enLugar(LOCAL, '¿Y si falta uno?')
    expect(P()[0].central_id).toBeUndefined(); expect(botones(a(LUGAR)[0])).toContain('Responder'); expect(a(DARIO)[0].text).toContain('Nueva pregunta')
  })
  it('🔴 desde el lugar ⛔ se responde ni se asigna; resolver y reabrir, sí', async () => {
    await enLugar(LOCAL, '¿Y si falta uno?'); const k = P()[0].numero
    await aLugar(LOCAL, `r:${k}`); await aLugar(LOCAL, `a:${k}:${BRUNO}`); expect(P()[0]).toMatchObject({ estado: 'sin_respuesta', responsable: DARIO })
    await toca(DARIO, `a:${k}:${AJENO}`); expect(P()[0].responsable).toBe(DARIO)
    await toca(DARIO, `a:${k}:${BRUNO}`); expect(P()[0].responsable).toBe(BRUNO)
    P()[0].estado = 'respondida'; await aLugar(LOCAL, `s:${k}`); expect(P()[0].estado).toBe('resuelta'); await aLugar(LOCAL, `o:${k}`); expect(P()[0].estado).toBe('sin_respuesta')
  })
  it('algo de un sistema, desde el lugar: va a su responsable y la respuesta vuelve igual', async () => {
    const GER = 44; t.julia_personas.push({ telegram_id: GER, nombre: 'Ger', activo: true, revisa: false }); t.julia_sistemas = [{ sistema: 'logistica', responsable: GER }]
    await enLugar(LOCAL, '¿Por qué no abre?'); const k = P()[0].numero
    await aLugar(LOCAL, `x:${k}`); expect(botones(enviados.filter((e) => e.metodo === 'editMessageReplyMarkup').at(-1)!)).toEqual(expect.arrayContaining(['Logística', 'Volver']))
    await aLugar(LOCAL, `y:logistica:${k}`); expect(P()[0]).toMatchObject({ sistema: 'logistica', responsable: GER }); expect(a(GER)[0].text).toContain('Nueva pregunta')
    await privado(GER, 'Ya anda.', delBot(`Responder · Pregunta ${k}\nx`)); expect(a(LUGAR).at(-1)!.text).toContain('Ya anda.'); expect(a(GER).at(-1)!.text).toBe('Respuesta enviada a Local Zattia.')
  })
  it('en privado: la respuesta le vuelve a su privado, ⛔ al grupo de otro', async () => {
    await privado(LOCAL, 'cierro antes el viernes'); await toca(LOCAL, `t:local-zattia:${t.bot_preguntas[0].id}`, { id: LOCAL, type: 'private' })
    expect(P()[0]).toMatchObject({ chat_id: LOCAL, hilo_id: 0, central_chat: GRUPO }); expect(a(LUGAR)).toEqual([])
    await enTema(BRUNO, 'Sí.', ZATTIA, delBot(`Responder · Pregunta ${P()[0].numero}\nx`)); expect(a(LOCAL).at(-1)!.text).toContain('Sí.'); expect(a(LUGAR)).toEqual([])
  })
  const FOTO = { photo: [{ file_id: 'f' }] }, copias = (chat: number) => enviados.filter((e) => e.metodo === 'copyMessage' && e.chat_id === chat)
  it('la foto de la pregunta llega a Areben Trabajo, y la de la respuesta al lugar', async () => {
    const m = await enLugar(LOCAL, '', { ...FOTO, caption: '¿Esto es una falla?' }); expect(copias(GRUPO)).toEqual([expect.objectContaining({ from_chat_id: LUGAR, message_id: expect.any(Number), message_thread_id: ZATTIA, reply_parameters: expect.objectContaining({ message_id: P()[0].central_id }) })])
    const r = (mas: Fila) => llega({ message: { message_id: ++mid, from: de(BRUNO), chat: { id: GRUPO, type: 'supergroup' }, is_topic_message: true, message_thread_id: ZATTIA, ...FOTO, reply_to_message: delBot(`Responder · Pregunta ${P()[0].numero}\nx`), ...mas } })
    await r({}); expect(P()[0].estado).toBe('sin_respuesta'); expect(a(GRUPO).at(-1)!.text).toContain('Falta el texto')
    await r({ caption: 'Sí, mirá.' }); expect(P()[0].respuesta).toBe('Sí, mirá.'); expect(copias(LUGAR)[0]).toMatchObject({ from_chat_id: GRUPO, reply_parameters: { message_id: m } })
  })
  it('lo que agrega el lugar contestando su pregunta también les llega; ⛔ abre otra', async () => {
    const m = await enLugar(LOCAL, '¿Y si falta uno?'), suya = { message_id: m, from: de(LOCAL), text: 'x' }
    await enLugar(LOCAL, '', { ...FOTO, reply_to_message: suya }); expect(copias(GRUPO)).toHaveLength(1); expect(a(LUGAR).at(-1)!.text).toBe(`Agregado a la pregunta ${P()[0].numero}.`)
    await enLugar(LOCAL, 'Es el negro', { reply_to_message: { ...delBot('x'), message_id: P()[0].tarjeta_id } }); expect(a(GRUPO).at(-1)!.text).toContain('Es el negro'); expect(P()).toHaveLength(1)
  })
  it('🔴 si la foto ⛔ llegó, se avisa en el lugar', async () => {
    rechaza = (x) => (x === 'copyMessage' ? 'Forbidden' : null); await enLugar(LOCAL, '', { ...FOTO, caption: '¿Esto es una falla?' })
    expect(P()).toHaveLength(1); expect(a(LUGAR).at(-1)!.text).toBe('La foto no se pudo enviar.')
  })
  const delCartel = (de_: Fila) => ({ message_id: a(LUGAR).at(-1)!.message_id, is_topic_message: false, message_thread_id: undefined, reply_to_message: de_ })
  it('🔴 «no me da la caja», sin «?», se atiende; el saludo ⛔', async () => {
    await enLugar(LOCAL, 'Buen día'); expect(a(LUGAR)).toEqual([])
    await enLugar(LOCAL, 'no me da la caja'); expect(ia).toHaveBeenCalledTimes(1); expect(P()[0]).toMatchObject({ texto: 'no me da la caja', responsable: DARIO })
  })
  it('lo que ⛔ se reconoce se pregunta; con «Sí» se atiende, una sola vez y a nombre de quien escribió', async () => {
    const m = await enLugar(LOCAL, 'Ya lo despaché'); expect(a(LUGAR).at(-1)).toMatchObject({ text: '¿Es una pregunta?', reply_parameters: { message_id: m } }); expect(ia).not.toHaveBeenCalled(); expect(P()).toEqual([])
    const extra = delCartel({ message_id: m, from: de(LOCAL), text: 'Ya lo despaché' })
    await toca(BRUNO, 'q:1', { id: LUGAR, type: 'supergroup' }, extra); expect(P()[0]).toMatchObject({ autor: LOCAL, mensaje_id: m, texto: 'Ya lo despaché' })
    rechaza = (x) => (x === 'deleteMessage' ? 'message to delete not found' : null); await toca(LOCAL, 'q:1', { id: LUGAR, type: 'supergroup' }, extra); expect(P()).toHaveLength(1)
  })
  it('una foto sin texto: se pregunta, y con «Sí» va derecho al responsable, sin IA', async () => {
    const m = await enLugar(LOCAL, '', FOTO); expect(a(LUGAR).at(-1)!.text).toBe('¿Es una pregunta?')
    await toca(LOCAL, 'q:1', { id: LUGAR, type: 'supergroup' }, delCartel({ message_id: m, from: de(LOCAL), ...FOTO })); expect(ia).not.toHaveBeenCalled()
    expect(P()[0].texto).toBe('Foto'); expect(copias(GRUPO)[0]).toMatchObject({ from_chat_id: LUGAR, message_id: m })
  })
  it('/tema en el grupo de un lugar: se pregunta ahí, se recibe donde estaba, y ⛔ se nombra al responsable', async () => {
    t.julia_temas = [{ tema: 'local-zattia', chat_id: GRUPO, hilo_id: ZATTIA, responsable: DARIO }]
    await enLugar(BRUNO, '/tema@areben_julia_bot'); await aLugar(BRUNO, 'c:local-zattia')
    expect(t.julia_temas).toEqual([expect.objectContaining({ tema: 'local-zattia', chat_id: LUGAR, hilo_id: 0, responsable: DARIO })]); expect(t.julia_central).toContainEqual({ tema: 'local-zattia', chat_id: GRUPO, hilo_id: ZATTIA })
    expect(JSON.stringify(enviados)).not.toContain('Responsable')
    await toca(BRUNO, 'c:local-zattia'); await toca(BRUNO, `c:local-zattia:${BRUNO}`); expect(t.julia_temas[0]).toMatchObject({ chat_id: LUGAR, responsable: BRUNO })
  })
  it('el grupo cambia de número al agrandarse: sigue andando', async () => {
    await enLugar(LOCAL, '¿Y si falta uno?'); await enLugar(LOCAL, '', { migrate_to_chat_id: -1008888 })
    expect(t.julia_temas[0].chat_id).toBe(-1008888); expect(P()[0].chat_id).toBe(-1008888); expect(t.julia_central[0].chat_id).toBe(GRUPO)
  })
  it('alguien nuevo: dice de qué lugar es', async () => { await enLugar(AJENO, '¿Hola?'); expect(a(BRUNO)[0].text).toContain('Nueva persona</b> · Local Zattia'); expect(ia).not.toHaveBeenCalled() })
})

describe('los temas y el reloj', () => {
  it('/tema: sólo el que revisa; queda con su responsable', async () => {
    await enTema(LORENA, '/tema', 8); expect(enviados).toEqual([])
    await enTema(BRUNO, '/tema', 8); expect(a(GRUPO)[0].text).toBe('¿Qué tema es?')
    await toca(BRUNO, 'c:local-bdi', undefined, { message_thread_id: 8 }); await toca(BRUNO, `c:local-bdi:${LORENA}`, undefined, { message_thread_id: 8 })
    expect(t.julia_temas.find((x) => x.tema === 'local-bdi')).toMatchObject({ chat_id: GRUPO, hilo_id: 8, responsable: LORENA })
  })
  const reloj = (clave = 'reloj') => pedir({ method: 'GET', query: { tarea: 'avisos' }, headers: { authorization: `Bearer ${clave}` } })
  it('a las 4 horas a Lorena, a las 8 a Bruno, una vez cada uno', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-05T09:00:00-03:00') }); await enTema(LOCAL, '¿Y si falta uno?'); enviados = []
    expect((await reloj('otro')).code).toBe(401)
    const a_las = async (h: string) => { vi.setSystemTime(new Date(`2027-01-05T${h}:00-03:00`)); return (await reloj()).body.enviados }
    expect([await a_las('12:45'), await a_las('13:00'), await a_las('13:15'), await a_las('17:00'), await a_las('17:15')]).toEqual([0, 1, 0, 1, 0])
    expect([a(LORENA).length, a(BRUNO).length]).toEqual([1, 1])
  })
  it('🔴 quien nunca le habló a JulIA: el aviso sale en el tema, y si tampoco sale ⛔ se da por hecho', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-05T09:00:00-03:00') }); await enTema(LOCAL, '¿Y si falta uno?'); enviados = []
    vi.setSystemTime(new Date('2027-01-05T13:00:00-03:00'))
    rechaza = (m) => (m === 'sendMessage' ? 'Forbidden' : null); expect((await reloj()).body.enviados).toBe(0); expect(P()[0].avisos).toBe(0)
    rechaza = (_, b) => (b.chat_id === LORENA ? 'Forbidden' : null); expect((await reloj()).body.enviados).toBe(1); expect(a(GRUPO)[0].text).toContain(`tg://user?id=${LORENA}`)
  })
  it('sin conectar, el cron contesta bien', async () => { vi.stubEnv('TELEGRAM_BOT_TOKEN', ''); expect(await reloj()).toEqual({ code: 200, body: { ok: true, prendida: false } }) })
})
