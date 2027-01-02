// JulIA en Telegram (Bruno, 31-dic-2026): contesta con los mismos manuales que la del monitor y, lo que ⛔ sabe, queda como pregunta
// con responsable, estado y aviso si nadie contesta.
//
//   POST ?recurso=julia-telegram                 ← lo llama Telegram por cada mensaje y cada botón
//   Cada lugar pregunta en su grupo y «Areben Trabajo», el de los responsables, recibe lo que ⛔ sabe; la respuesta vuelve al lugar (1-ene-2027).
//   GET  ?recurso=julia-telegram&tarea=avisos    ← el cron, cada 15 min: 4 horas hábiles al responsable, 8 al que revisa
//
// ⛔ Archivo `_`: NO es una ruta, entra por `api/datos.js`. Tablas `julia_*`, base de BDI (⛔ tiene marca). Ficha: `docs/secciones/julia-telegram.md`.
//
// 1. 🔴 **Sin sesión**: lo que protege es el secreto de la cabecera (`TELEGRAM_SECRETO`), y sin él está CERRADO. Después, la persona
//    tiene que estar dada de alta y el grupo, cargado. A un desconocido ⛔ se le contesta nada del negocio ni se gasta en la IA.
// 2. 🔴 La clave del bot viaja en la DIRECCIÓN de cada llamada a Telegram ⇒ ⛔ se registra ni se devuelve la dirección, tampoco en un error.
// 3. Telegram repite lo que ⛔ recibió un 200: cada aviso se anota antes de atenderlo, y después se contesta 200 siempre.
// 4. ⛔ El texto de un mensaje en el registro de Vercel: puede traer datos de una clienta.
// 5. La IA, el tope de gasto y lo que aprende viven en `api/_preguntas.js`. Acá ⛔ se copia nada de eso.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { Aviso, cerrar, cfgMaestra, preguntar, valorar } from './_preguntas.js';
import { MAX_CORRECTA, preguntaValida } from '../lib/preguntas/core.core.js';
import {
  SISTEMAS, TEMAS, avisoPrivado, avisoQueToca, botonesSistema, contestacion, enlaceA, esPregunta, esc, faltaSistema, leerDato, leerPedido, nombreTema, paraRevisar, pedirTexto, pendientes, queEs,
  puedeCerrar, puedeResponder, recortar, tarjeta, teclado,
} from '../lib/julia-telegram/core.core.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NO_ESTA = 'No está en los manuales.';
const SIN_ACCESO = 'Sin acceso.';

const leer = ({ data, error }) => { if (error) throw new Error(error.message || 'error de la base'); return data; };

/** Una llamada a Telegram. 🔴 El error lleva el método y lo que dijo Telegram, ⛔ la dirección (trae la clave). */
async function tg(metodo, cuerpo) {
  let r, j;
  try {
    r = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/${metodo}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo), signal: AbortSignal.timeout(8000),
    });
    j = await r.json();
  } catch (e) {
    throw new Error(`Telegram ${metodo}: sin respuesta (${e?.name || 'error'})`);
  }
  if (!j?.ok) throw new Error(`Telegram ${metodo}: ${j?.error_code ?? r.status} ${j?.description ?? ''}`);
  return j.result;
}
const HTML = { parse_mode: 'HTML', link_preview_options: { is_disabled: true } };
const NO_FUE = 'La foto no se pudo enviar.';
const responderA = (id) => (id ? { reply_parameters: { message_id: id, allow_sending_without_reply: true } } : {});
/** El tema General ⛔ lleva `message_thread_id`: mandarlo en 0 rechaza el mensaje. */
const enHilo = (chat, hilo) => ({ chat_id: chat, ...(hilo ? { message_thread_id: hilo } : {}) });
const mandar = (donde, m, extra = {}) => tg('sendMessage', { ...donde, ...HTML, ...m, ...extra });
const cartel = (cb, text) => tg('answerCallbackQuery', { callback_query_id: cb.id, ...(text ? { text: recortar(text, 190) } : {}) });
/** Los botones ya usados se van y queda dicho qué pasó. Que ⛔ se pueda editar ⛔ frena lo que ya se guardó. */
const cerrarBotones = (msg, nota) => tg('editMessageText', { chat_id: msg.chat.id, message_id: msg.message_id, ...HTML, text: `${esc(recortar(msg.text, 3500))}\n\n<b>${esc(nota)}</b>` }).catch(anotar);
const anotar = (e) => console.error('[julia-telegram]', e?.message || 'error');

const igual = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); };
/** El código del primer alta: sale del secreto, así que lo arma sólo quien lo tiene (`scripts/julia-telegram.mjs`). */
export const codigoDeAlta = (secreto) => createHmac('sha256', secreto).update('julia-alta').digest('hex').slice(0, 32);

/** Todo lo que se necesita para atender UN aviso. */
async function contexto() {
  const cfg = cfgMaestra();
  if (!cfg.url || !cfg.key) throw new Error('faltan credenciales de Supabase');
  const sb = createClient(cfg.url, cfg.key);
  const [personas, temas, sistemas, central] = await Promise.all(['julia_personas', 'julia_temas', 'julia_sistemas', 'julia_central'].map((t) => sb.from(t).select('*').then(leer)));
  // Un tema que ya ⛔ existe en el código (los del 31-dic eran por asunto) ⛔ atiende: se vuelve a cargar con /tema.
  const ctx = { sb, personas: personas || [], temas: (temas || []).filter((t) => Object.hasOwn(TEMAS, t.tema)), sistemas: sistemas || [], central: (central || []).filter((t) => Object.hasOwn(TEMAS, t.tema)) };
  ctx.persona = (id) => ctx.personas.find((p) => Number(p.telegram_id) === Number(id)) || null;
  ctx.nombre = (id) => ctx.persona(id)?.nombre || '—';
  ctx.revisa = ctx.personas.find((p) => p.revisa && p.activo) || null;
  /** A quiénes se les puede asignar: el que revisa y los que hoy son responsables de algo. */
  ctx.equipo = [...new Set([ctx.revisa?.telegram_id, ...ctx.temas.map((t) => t.responsable), ...ctx.sistemas.map((s) => s.responsable)].filter(Boolean).map(Number))].filter((id) => ctx.persona(id)?.activo);
  return ctx;
}
const unaPregunta = async (c, numero) => leer(await c.sb.from('julia_preguntas').select('*').eq('numero', Number(numero)).maybeSingle());
/** Cambia sólo si sigue en `desde`: dos personas a la vez ⛔ se pisan. Devuelve la fila nueva, o null si ya cambió. */
async function cambiar(c, p, desde, campos) {
  const filas = leer(await c.sb.from('julia_preguntas').update(campos).eq('numero', p.numero).eq('estado', desde).select('*'));
  return filas?.[0] || null;
}
const vistaDe = (c, p, vista) => tarjeta(p, c.nombre, c.revisa?.telegram_id ?? null, vista, c.equipo);
/** Las dos tarjetas dicen siempre lo mismo: la del lugar y la de Areben Trabajo. */
const pintar = (c, p) => Promise.all([[p.chat_id, p.tarjeta_id, p.central_chat ? 'lugar' : 'unica'], [p.central_chat, p.central_id, 'central']].filter(([, id]) => id)
  .map(([chat, id, vista]) => tg('editMessageText', { chat_id: chat, message_id: id, ...HTML, ...vistaDe(c, p, vista) }).catch((e) => { if (!/not modified/.test(e.message)) anotar(e); })));
const enlace = (p) => (p.central_id ? enlaceA(p.central_chat, Number(p.central_hilo), p.central_id) : enlaceA(p.chat_id, Number(p.hilo_id), p.tarjeta_id || p.mensaje_id));
/** Cómo se llama el lugar donde preguntó: en privado, la persona. */
const lugarDe = (c, p) => (Number(p.chat_id) > 0 ? c.nombre(p.autor) : nombreTema(p.tema));
const esAhi = (x, chat, hilo) => Number(x.chat_id) === Number(chat) && Number(x.hilo_id) === Number(hilo);
/** ¿Está en Areben Trabajo? Ahí ya la ve, nombrada: ⛔ se le manda además el privado. Ante la duda, se le manda. */
const estaEn = (chat, id) => tg('getChatMember', { chat_id: chat, user_id: Number(id) }).then((m) => ['creator', 'administrator', 'member', 'restricted'].includes(m?.status), () => false);

/** El aviso privado. Telegram ⛔ deja escribirle a quien nunca le habló a JulIA: ahí se la nombra en el tema. */
async function avisar(c, id, titulo, p) {
  try { await mandar({ chat_id: Number(id) }, avisoPrivado(titulo, p, c.nombre, enlace(p))); return true; } catch (e) { anotar(e); }
  // En el grupo de un lugar ⛔ se reclama a nadie: eso va a Areben Trabajo.
  const [chat, hilo, tarjetaId] = p.central_id ? [p.central_chat, p.central_hilo, p.central_id] : [p.chat_id, p.hilo_id, p.tarjeta_id];
  try { await mandar(enHilo(chat, Number(hilo)), { text: `<a href="tg://user?id=${Number(id)}">${esc(c.nombre(id))}</a> · ${esc(titulo)} · Pregunta ${p.numero}` }, responderA(tarjetaId)); return true; } catch (e) { anotar(e); return false; }
}

/** Deja la pregunta con su responsable. Al que pregunta ⛔ se le asigna la suya: va al que revisa. */
/** ¿Trae una foto, un video, un audio o un archivo? */
const trae = (m) => !!m && ['photo', 'video', 'document', 'voice', 'audio', 'video_note'].some((k) => m[k]);
/** La foto viaja con su pregunta: del lugar a Areben Trabajo, y la de la respuesta al revés. Dice si llegó. */
const copiar = (m, donde, numero, a) => tg('copyMessage', { ...donde, from_chat_id: m.chat.id, message_id: m.message_id, caption: `Pregunta ${numero}`, ...responderA(a) }).then(() => true, (e) => { anotar(e); return false; });

async function abrirPregunta(c, { tema, autor, texto, mensaje, motivo = null, bot = null, privado = null, origen = null }) {
  const elegido = tema.responsable && Number(tema.responsable) !== Number(autor.telegram_id) && c.persona(tema.responsable)?.activo ? tema.responsable : c.revisa?.telegram_id;
  if (!elegido) throw new Error('no hay quién revise: falta el primer alta');
  const lugar = privado ? { chat_id: privado, hilo_id: 0 } : { chat_id: tema.chat_id, hilo_id: tema.hilo_id };
  const central = c.central.find((t) => t.tema === tema.tema && !esAhi(t, lugar.chat_id, lugar.hilo_id));
  const p = leer(await c.sb.from('julia_preguntas').insert({
    tema: tema.tema, ...lugar, mensaje_id: mensaje, autor: autor.telegram_id, texto: recortar(texto, 3500), motivo, responsable: elegido, bot_pregunta: bot,
  }).select('*').single());
  // Primero a los responsables: si falla el aviso en el lugar, la pregunta igual les llegó.
  if (central) {
    try {
      const k = await mandar(enHilo(central.chat_id, Number(central.hilo_id)), vistaDe(c, p, 'central'));
      Object.assign(p, { central_chat: central.chat_id, central_hilo: central.hilo_id, central_id: k.message_id });
      leer(await c.sb.from('julia_preguntas').update({ central_chat: p.central_chat, central_hilo: p.central_hilo, central_id: p.central_id }).eq('numero', p.numero));
    } catch (e) { anotar(e); }
  }
  const m = await mandar(enHilo(p.chat_id, Number(p.hilo_id)), vistaDe(c, p, p.central_id ? 'lugar' : 'unica'), responderA(mensaje));
  p.tarjeta_id = m.message_id;
  if (p.central_id && trae(origen) && !await copiar(origen, enHilo(p.central_chat, Number(p.central_hilo)), p.numero, p.central_id)) await mandar(enHilo(p.chat_id, Number(p.hilo_id)), { text: NO_FUE }, responderA(mensaje)).catch(anotar);
  leer(await c.sb.from('julia_preguntas').update({ tarjeta_id: m.message_id }).eq('numero', p.numero));
  // En Sistemas se avisa cuando se sabe de cuál es; si nadie lo dice, a las 4 horas le llega al responsable del tema.
  if (!faltaSistema(p) && Number(p.responsable) !== Number(autor.telegram_id) && !(p.central_id && await estaEn(p.central_chat, p.responsable))) await avisar(c, p.responsable, 'Nueva pregunta', p);
  return p;
}

/** Le pregunta a la IA. Devuelve lo que contestó; `null` si ⛔ pudo (tope del mes, IA caída, texto largo): la pregunta la contesta una persona. */
async function consultar(c, texto, seccion, yo) {
  let b;
  try { b = preguntaValida({ texto, seccion }); } catch { return null; }
  try { return await preguntar(c.sb, { ...b, action: 'preguntar' }, yo.nombre); } catch (e) { anotar(e instanceof Aviso ? { message: e.detalle || e.message } : e); return null; }
}

async function guardarRespuesta(c, p, yo, texto, publicar) {
  const respuesta = String(texto).trim();
  const q = await cambiar(c, p, 'sin_respuesta', { estado: 'respondida', respuesta: recortar(respuesta, 3500), respondio: yo.telegram_id });
  if (!q) return null;
  if (publicar) {
    try { await mandar(enHilo(p.chat_id, Number(p.hilo_id)), { text: `<b>${esc(yo.nombre)}</b> · Pregunta ${p.numero}\n${esc(q.respuesta)}` }, responderA(p.mensaje_id)); } catch (e) {
      // 🔴 Si ⛔ le llegó a quien preguntó, ⛔ está respondida.
      anotar(e); await cambiar(c, p, 'respondida', { estado: 'sin_respuesta', respuesta: null, respondio: null });
      return { fallo: true };
    }
  }
  await pintar(c, q);
  // Sólo lo que preguntó la IA y ⛔ supo: es lo que después usa para contestar.
  if (q.bot_pregunta && c.revisa) {
    const fila = leer(await c.sb.from('bot_preguntas').select('id, revision').eq('id', q.bot_pregunta).maybeSingle());
    if (fila?.revision === 'pendiente') await mandar({ chat_id: Number(c.revisa.telegram_id) }, paraRevisar(q, yo.nombre)).catch(anotar);
  }
  return q;
}

/** Alguien que ⛔ está dado de alta: se anota una vez y se le pregunta al que revisa. */
async function desconocido(c, de, lugar = null) {
  if (de.is_bot || c.persona(de.id)) return;
  const nombre = recortar([de.first_name, de.last_name].filter(Boolean).join(' ') || String(de.id), 80);
  leer(await c.sb.from('julia_personas').insert({ telegram_id: de.id, nombre }));
  if (c.revisa) await mandar({ chat_id: Number(c.revisa.telegram_id) }, { text: `<b>Nueva persona</b>${lugar ? ` · ${esc(lugar)}` : ''}\n${esc(nombre)}${de.username ? ` · @${esc(de.username)}` : ''}`, reply_markup: teclado([['Dar acceso', `p:1:${de.id}`], ['Descartar', `p:0:${de.id}`]]) });
}

async function enPrivado(c, m, yo) {
  const texto = String(m.text || m.caption || '').trim(), chat = { chat_id: m.chat.id };
  const alta = /^\/start\s+([0-9a-f]{32})$/.exec(texto);
  if (alta && !c.revisa && igual(alta[1], codigoDeAlta(process.env.TELEGRAM_SECRETO))) {
    leer(await c.sb.from('julia_personas').upsert({ telegram_id: m.from.id, nombre: recortar(m.from.first_name || 'Bruno', 80), activo: true, revisa: true }));
    return mandar(chat, { text: 'Acceso activo.' });
  }
  if (!yo?.activo) { await desconocido(c, m.from); return mandar(chat, { text: SIN_ACCESO }); }

  const pedido = m.reply_to_message?.from?.is_bot ? leerPedido(m.reply_to_message.text) : null;
  if (pedido && (texto || trae(m))) return escribio(c, pedido, texto, yo, chat, m);
  if (/^\/(start|pendientes)\b/.test(texto)) {
    const abiertas = leer(await c.sb.from('julia_preguntas').select('*').eq('estado', 'sin_respuesta')) || [];
    return mandar(chat, pendientes(abiertas, yo, c.nombre));
  }
  if (/^\/sistemas\b/.test(texto) && yo.revisa) return mandar(chat, listaSistemas(c));
  if (!texto || texto.startsWith('/')) return null;
  await tg('sendChatAction', { ...chat, action: 'typing' }).catch(anotar);
  const r = await consultar(c, texto, null, yo);
  if (r?.estado === 'contestada') return mandar(chat, contestacion(r), responderA(m.message_id));
  if (!r) return mandar(chat, { text: 'No se pudo: volvé a intentar.' }, responderA(m.message_id));
  return mandar(chat, elegirTema(c, r.id), responderA(m.message_id));
}
/** Quién responde por cada sistema; sin cargar, el responsable del tema. */
const listaSistemas = (c) => {
  const de = (k) => c.sistemas.find((s) => s.sistema === k)?.responsable;
  return { text: `<b>Sistemas</b> · Responsable\n\n${Object.entries(SISTEMAS).map(([k, n]) => `${esc(n)}: ${de(k) ? esc(c.nombre(de(k))) : '—'}`).join('\n')}`, reply_markup: teclado(Object.entries(SISTEMAS).map(([k, n]) => [n, `z:${k}`])) };
};
const elegirTema = (c, id) => ({ text: `${NO_ESTA} ¿A qué tema va?`, reply_markup: teclado(c.temas.filter((t) => !TEMAS[t.tema]?.mudo).map((t) => [nombreTema(t.tema), `t:${t.tema}:${id}`])) });

/** Lo que alguien escribió contestando a «Responder» o «Editar respuesta». */
async function escribio(c, pedido, texto, yo, donde, m) {
  const p = await unaPregunta(c, pedido.numero);
  if (!p) return null;
  if (!texto) return mandar(donde, { text: 'Falta el texto: escribilo en el mismo mensaje.' }, responderA(m.message_id));
  // Escrita en el mismo lugar donde se preguntó, ya se ve: ⛔ se repite.
  const publicar = !esAhi(p, donde.chat_id, donde.message_thread_id ?? 0);
  if (pedido.que === 'editar') {
    if (!yo.revisa) return mandar(donde, { text: SIN_ACCESO });
    return mandar(donde, { text: esc(await aprender(c, p, yo, texto)) });
  }
  if (!puedeResponder(p, yo)) return mandar(donde, { text: `Responde ${esc(c.nombre(p.responsable))}.` });
  const q = await guardarRespuesta(c, p, yo, texto, publicar);
  if (!q) return mandar(donde, { text: `La pregunta ${p.numero} ya está respondida.` });
  if (q.fallo) return mandar(donde, { text: 'No se pudo enviar: volvé a intentar.' });
  if (publicar && trae(m) && !await copiar(m, enHilo(p.chat_id, Number(p.hilo_id)), p.numero, p.mensaje_id)) return mandar(donde, { text: `El texto se envió. ${NO_FUE}` });
  return publicar ? mandar(donde, { text: `Respuesta enviada a ${esc(lugarDe(c, p))}.` }) : null;
}

/** El OK de Bruno: desde acá la usa JulIA, en Telegram y en el monitor. Es el mismo «Para revisar» del monitor. */
async function aprender(c, p, yo, texto) {
  const correcta = String(texto || '').trim();
  if (!correcta || correcta.length > MAX_CORRECTA) return 'No se pudo: volvé a intentar.';
  try { await cerrar(c.sb, { id: p.bot_pregunta }, yo.nombre, correcta); return 'Guardado.'; } catch (e) { if (e instanceof Aviso) return e.message; throw e; }
}

/** Telegram cambia el número de un grupo cuando lo agranda (por ejemplo, al hacer administradora a JulIA). */
async function seMudo(c, de, a) {
  for (const tabla of ['julia_temas', 'julia_central', 'julia_preguntas']) leer(await c.sb.from(tabla).update({ chat_id: a }).eq('chat_id', de));
  leer(await c.sb.from('julia_preguntas').update({ central_chat: a }).eq('central_chat', de));
}

/** En Areben Trabajo se responde SÓLO con «Responder»: lo que se hablan entre ellos ⛔ le puede llegar al lugar. */
async function enCentral(c, m, yo, hilo, texto) {
  if (!yo?.activo) return desconocido(c, m.from, 'Areben Trabajo');
  const a = m.reply_to_message && !m.reply_to_message.forum_topic_created ? m.reply_to_message : null;
  if (!a?.from?.is_bot || !(texto || trae(m)) || texto.startsWith('/')) return null;
  const pedido = leerPedido(a.text);
  if (pedido) return escribio(c, pedido, texto, yo, enHilo(m.chat.id, hilo), m);
  const p = leer(await c.sb.from('julia_preguntas').select('*').eq('central_chat', m.chat.id).eq('central_id', a.message_id).maybeSingle());
  return p?.estado === 'sin_respuesta' ? mandar(enHilo(m.chat.id, hilo), { text: `No se envió. Para que le llegue a ${esc(lugarDe(c, p))}, tocá «Responder» en la pregunta.` }, responderA(m.message_id)) : null;
}

async function enGrupo(c, m, yo) {
  if (m.migrate_to_chat_id) return seMudo(c, m.chat.id, m.migrate_to_chat_id);
  const hilo = m.is_topic_message ? Number(m.message_thread_id) : 0;
  const texto = String(m.text || m.caption || '').trim();
  if (/^\/tema(@\w+)?$/.test(texto)) {
    if (!yo?.activo || !yo.revisa) return null;
    if (m.chat.is_forum && !hilo) return mandar({ chat_id: m.chat.id }, { text: 'Escribilo adentro de un tema.' });
    return mandar(enHilo(m.chat.id, hilo), { text: '¿Qué tema es?', reply_markup: teclado(Object.entries(TEMAS).map(([k, t]) => [t.nombre, `c:${k}`])) });
  }
  const tema = c.temas.find((t) => esAhi(t, m.chat.id, hilo));
  if (!tema && c.central.some((t) => esAhi(t, m.chat.id, hilo))) return enCentral(c, m, yo, hilo, texto);
  if (!tema || TEMAS[tema.tema]?.mudo) return null;
  if (!yo?.activo) return desconocido(c, m.from, nombreTema(tema.tema));
  if (!(texto || trae(m)) || texto.startsWith('/')) return null;

  // 🔑 En un grupo con temas TODO mensaje «contesta» al que creó el tema: ésa ⛔ es una respuesta a alguien.
  const a = m.reply_to_message && !m.reply_to_message.forum_topic_created ? m.reply_to_message : null;
  if (a) {
    const pedido = a.from?.is_bot ? leerPedido(a.text) : null;
    if (pedido) return escribio(c, pedido, texto, yo, enHilo(m.chat.id, hilo), m);
    // Contestarle a la persona, o a la tarjeta, como en cualquier chat: si es el responsable, vale como respuesta.
    const abiertas = leer(await c.sb.from('julia_preguntas').select('*').eq('chat_id', m.chat.id).eq('estado', 'sin_respuesta')) || [];
    const p = abiertas.find((x) => [Number(x.mensaje_id), Number(x.tarjeta_id)].includes(a.message_id));
    if (p && texto && puedeResponder(p, yo) && Number(p.autor) !== Number(yo.telegram_id)) return guardarRespuesta(c, p, yo, texto, false);
    // Lo que agrega el lugar contestando su pregunta (una foto, un dato) también les llega a los responsables.
    if (p?.central_id && (a.from?.is_bot || Number(p.autor) === Number(yo.telegram_id))) {
      const alla = enHilo(p.central_chat, Number(p.central_hilo));
      const fue = (!texto || await mandar(alla, { text: `<b>${esc(yo.nombre)}</b> · Pregunta ${p.numero}\n${esc(recortar(texto, 3500))}` }, responderA(p.central_id)).then(() => true, (e) => { anotar(e); return false; }))
        && (!trae(m) || await copiar(m, alla, p.numero, p.central_id));
      return mandar(enHilo(m.chat.id, hilo), { text: fue ? `Agregado a la pregunta ${p.numero}.` : 'No se pudo enviar: volvé a intentar.' }, responderA(m.message_id));
    }
    if (!a.from?.is_bot && a.from?.id !== m.from.id) return null; // Charla entre dos personas.
  }
  // Donde los responsables también hablan entre ellos, sólo lo que es una pregunta.
  if (c.central.some((t) => esAhi(t, m.chat.id, hilo))) return esPregunta(texto) ? atender(c, tema, yo, m, texto) : null;
  const es = texto ? queEs(texto, c.personas.map((p) => p.nombre)) : 'duda';
  if (es === 'charla' || (!texto && m.media_group_id)) return null;
  if (es === 'duda') return mandar(enHilo(m.chat.id, hilo), { text: '¿Es una pregunta?', reply_markup: teclado([['Sí', 'q:1']]) }, responderA(m.message_id));
  return atender(c, tema, yo, m, texto);
}

/** Contesta con los manuales o, si ⛔ está, la pasa al responsable. Sin texto (una foto, un audio) va derecho a él. */
async function atender(c, tema, yo, m, texto) {
  const hilo = m.is_topic_message ? Number(m.message_thread_id) : 0;
  if (!texto) return abrirPregunta(c, { tema, autor: yo, texto: m.photo ? 'Foto' : m.voice || m.audio ? 'Audio' : m.video || m.video_note ? 'Video' : 'Archivo', mensaje: m.message_id, origen: m });
  if (!TEMAS[tema.tema]?.ia) return abrirPregunta(c, { tema, autor: yo, texto, mensaje: m.message_id, origen: m });

  await tg('sendChatAction', { ...enHilo(m.chat.id, hilo), action: 'typing' }).catch(anotar);
  const r = await consultar(c, texto, nombreTema(tema.tema), yo);
  if (r?.estado === 'contestada') return mandar(enHilo(m.chat.id, hilo), contestacion(r), responderA(m.message_id));
  return abrirPregunta(c, { tema, autor: yo, texto, mensaje: m.message_id, origen: m, motivo: r ? NO_ESTA : null, bot: r?.id ?? null });
}

async function boton(c, cb) {
  const yo = c.persona(cb.from.id), d = leerDato(cb.data), msg = cb.message;
  if (!yo?.activo) return cartel(cb, SIN_ACCESO);
  if (!d || !msg?.chat) return cartel(cb);
  const [x, y] = d.resto, chat = msg.chat.id, hilo = msg.is_topic_message ? Number(msg.message_thread_id) : 0;

  if (d.accion === 'q') {
    const m = msg.reply_to_message, tema = c.temas.find((t) => esAhi(t, chat, hilo));
    if (!m?.from || !tema) return cartel(cb, 'Escribila de nuevo.');
    // Eliminar el cartel es lo que impide abrir dos con dos toques.
    try { await tg('deleteMessage', { chat_id: chat, message_id: msg.message_id }); } catch (e) { anotar(e); return cartel(cb, 'Ya cambió.'); }
    await cartel(cb);
    return atender(c, tema, c.persona(m.from.id) || yo, { ...m, chat: msg.chat }, String(m.text || m.caption || '').trim());
  }
  if (d.accion === 'p') {
    if (!yo.revisa) return cartel(cb, SIN_ACCESO);
    if (x === '1') {
      leer(await c.sb.from('julia_personas').update({ activo: true }).eq('telegram_id', Number(y)));
      await mandar({ chat_id: Number(y) }, { text: 'Acceso activo.' }).catch(anotar);
    }
    await cerrarBotones(msg, x === '1' ? 'Acceso activo.' : 'Descartado.');
    return cartel(cb);
  }
  if (d.accion === 'c') {
    if (!yo.revisa || !Object.hasOwn(TEMAS, x)) return cartel(cb, SIN_ACCESO);
    if (!y) {
      // Adentro de un tema es Areben Trabajo; en un grupo sin temas, el de un lugar. Se muda si ya estaba en otro lado, y el lugar deja
      // de ser del tema que tenía. Sin grupo propio, se pregunta en el mismo tema de Areben Trabajo.
      const ya = c.temas.find((t) => t.tema === x), fila = { tema: x, chat_id: chat, hilo_id: hilo };
      if (hilo) {
        leer(await c.sb.from('julia_central').delete().eq('chat_id', chat).eq('hilo_id', hilo));
        leer(await c.sb.from('julia_central').upsert(fila));
      }
      if (!hilo || !ya || (Number(ya.chat_id) === chat && Number(ya.hilo_id))) {
        leer(await c.sb.from('julia_temas').delete().eq('chat_id', chat).eq('hilo_id', hilo));
        leer(await c.sb.from('julia_temas').upsert({ ...fila, responsable: ya?.responsable ?? null }));
      }
      // Los responsables se eligen en Areben Trabajo, ⛔ delante del lugar.
      if (TEMAS[x].mudo || !hilo) await cerrarBotones(msg, nombreTema(x));
      else await tg('editMessageText', { chat_id: chat, message_id: msg.message_id, ...HTML, text: `<b>${nombreTema(x)}</b> · Responsable`, reply_markup: teclado(c.personas.filter((p) => p.activo).map((p) => [p.nombre, `c:${x}:${p.telegram_id}`])) });
      return cartel(cb);
    }
    if (!c.persona(y)?.activo) return cartel(cb, SIN_ACCESO);
    leer(await c.sb.from('julia_temas').update({ responsable: Number(y) }).eq('tema', x));
    await tg('editMessageText', { chat_id: chat, message_id: msg.message_id, ...HTML, text: `<b>${nombreTema(x)}</b> · Responsable: ${esc(c.nombre(y))}` });
    return cartel(cb);
  }
  if (d.accion === 'z') {
    if (!yo.revisa || !Object.hasOwn(SISTEMAS, x)) return cartel(cb, SIN_ACCESO);
    const editar = (m) => tg('editMessageText', { chat_id: chat, message_id: msg.message_id, ...HTML, ...m });
    if (!y) await editar({ text: `<b>${esc(SISTEMAS[x])}</b> · Responsable`, reply_markup: teclado(c.personas.filter((p) => p.activo).map((p) => [p.nombre, `z:${x}:${p.telegram_id}`])) });
    else {
      if (!c.persona(y)?.activo) return cartel(cb, SIN_ACCESO);
      leer(await c.sb.from('julia_sistemas').upsert({ sistema: x, responsable: Number(y) }));
      c.sistemas = [...c.sistemas.filter((s) => s.sistema !== x), { sistema: x, responsable: Number(y) }];
      await editar(listaSistemas(c));
    }
    return cartel(cb);
  }
  if (d.accion === 'u' || d.accion === 't') {
    if (!UUID.test(y || '')) return cartel(cb);
    const fila = leer(await c.sb.from('bot_preguntas').select('id, autor, pregunta').eq('id', y).maybeSingle());
    if (!fila || fila.autor !== yo.nombre) return cartel(cb, fila ? `La marca ${fila.autor}.` : '');
    const yaAbierta = leer(await c.sb.from('julia_preguntas').select('numero').eq('bot_pregunta', y)) || [];
    if (d.accion === 't') {
      const tema = c.temas.find((t) => t.tema === x);
      if (!tema || yaAbierta.length) return cartel(cb);
      // Con Areben Trabajo, la respuesta le vuelve a su privado: puede ⛔ estar en el grupo de ese lugar.
      if (c.central.some((k) => k.tema === x)) {
        await abrirPregunta(c, { tema, autor: yo, texto: fila.pregunta, mensaje: msg.reply_to_message?.message_id ?? null, motivo: NO_ESTA, bot: y, privado: chat, origen: msg.reply_to_message ? { ...msg.reply_to_message, chat: { id: chat } } : null });
        await cerrarBotones(msg, `Pregunta enviada a ${nombreTema(x)}.`);
        return cartel(cb);
      }
      const m = await mandar(enHilo(tema.chat_id, Number(tema.hilo_id)), { text: `<b>${esc(yo.nombre)}</b>\n${esc(fila.pregunta)}` });
      await abrirPregunta(c, { tema, autor: yo, texto: fila.pregunta, mensaje: m.message_id, motivo: NO_ESTA, bot: y });
      await cerrarBotones(msg, `Pregunta enviada a ${nombreTema(x)}.`);
      return cartel(cb);
    }
    if (yaAbierta.length) return cartel(cb);
    await valorar(c.sb, { id: y, sirvio: x === '1' }, yo.nombre);
    await tg('editMessageReplyMarkup', { chat_id: chat, message_id: msg.message_id }).catch(anotar);
    await cartel(cb, 'Guardado.');
    if (x === '1') return null;
    const tema = c.temas.find((t) => esAhi(t, chat, hilo));
    if (!tema) return mandar({ chat_id: chat }, elegirTema(c, y));
    return abrirPregunta(c, { tema, autor: yo, texto: fila.pregunta, mensaje: msg.reply_to_message?.message_id ?? null, motivo: 'Respuesta incorrecta.', bot: y });
  }

  const p = await unaPregunta(c, d.accion === 'k' || d.accion === 'y' ? y : x);
  if (!p) return cartel(cb);
  if (d.accion === 'k') {
    if (!yo.revisa) return cartel(cb, SIN_ACCESO);
    if (x === 'e') { await mandar({ chat_id: chat }, pedirTexto('Editar respuesta', p)); return cartel(cb); }
    if (x === 'g') { const nota = await aprender(c, p, yo, p.respuesta); await cerrarBotones(msg, nota); return cartel(cb, nota); }
    let nota = 'Descartado.';
    try { await cerrar(c.sb, { id: p.bot_pregunta }, yo.nombre, null); } catch (e) { if (!(e instanceof Aviso)) throw e; nota = e.message; }
    await cerrarBotones(msg, nota);
    return cartel(cb, nota);
  }
  const responde = d.accion === 'r' || d.accion === 'a';
  if (!(responde ? puedeResponder(p, yo) : puedeCerrar(p, yo))) return cartel(cb, `Responde ${c.nombre(p.responsable)}.`);
  const ahora = new Date().toISOString();
  if (d.accion === 'r') {
    if (p.estado !== 'sin_respuesta') return cartel(cb, 'Ya está respondida.');
    // En el grupo, `selective` abre el teclado sólo a quien se nombra. 🔑 El nombre suelto se leía como la respuesta (1-ene-2027).
    const pide = pedirTexto('Responder', p);
    await mandar(hilo || msg.chat.type !== 'private' ? enHilo(chat, hilo) : { chat_id: chat }, msg.chat.type === 'private' ? pide : { ...pide, text: `${pide.text}\n<a href="tg://user?id=${Number(yo.telegram_id)}">${esc(yo.nombre)}</a>, escribí la respuesta.` });
    return cartel(cb);
  }
  if (d.accion === 'x') {
    if (p.estado !== 'sin_respuesta' || p.sistema) return cartel(cb, 'Ya cambió.');
    await tg('editMessageReplyMarkup', { chat_id: chat, message_id: msg.message_id, reply_markup: teclado([...botonesSistema(p), ['Volver', `v:${p.numero}`]]) });
    return cartel(cb, '¿Qué sistema es?');
  }
  if (d.accion === 'v') { await pintar(c, p); return cartel(cb); }
  let q = null;
  if (d.accion === 'y') {
    if (p.estado !== 'sin_respuesta' || p.sistema || !Object.hasOwn(SISTEMAS, x)) return cartel(cb, 'Ya cambió.');
    // Al que pregunta ⛔ se le asigna la suya: queda en el responsable del tema.
    const suyo = c.sistemas.find((s) => s.sistema === x)?.responsable ?? c.temas.find((t) => t.tema === 'sistemas')?.responsable;
    const responsable = suyo && Number(suyo) !== Number(p.autor) && c.persona(suyo)?.activo ? suyo : p.responsable;
    q = await cambiar(c, p, 'sin_respuesta', { sistema: x, responsable });
  }
  // Desde Areben Trabajo se elige a quién; si ⛔, al que revisa.
  const a = y ? c.equipo.find((id) => id === Number(y)) : c.revisa?.telegram_id;
  if (d.accion === 'a' && a) q = await cambiar(c, p, 'sin_respuesta', { responsable: a, espera_desde: ahora, avisos: 0 });
  if (d.accion === 'g') q = await cambiar(c, p, 'sin_respuesta', { urgente: true });
  if (d.accion === 's') q = await cambiar(c, p, 'respondida', { estado: 'resuelta' });
  if (d.accion === 'o' && p.estado !== 'sin_respuesta') q = await cambiar(c, p, p.estado, { estado: 'sin_respuesta', espera_desde: ahora, avisos: 0 });
  if (!q) return cartel(cb, 'Ya cambió.');
  await pintar(c, q);
  await cartel(cb);
  if (d.accion === 'a' || (d.accion === 'y' && Number(q.responsable) !== Number(q.autor))) await avisar(c, q.responsable, 'Nueva pregunta', q);
  if (d.accion === 'g') for (const id of new Set([Number(q.responsable), Number(c.revisa?.telegram_id ?? q.responsable)])) if (id !== Number(yo.telegram_id)) await avisar(c, id, 'Urgente', q);
  return null;
}

/** El reloj. Se anota ANTES de avisar y se vuelve atrás si ⛔ salió: así ⛔ avisa dos veces ni se pierde. */
async function avisos(c) {
  const abiertas = leer(await c.sb.from('julia_preguntas').select('*').eq('estado', 'sin_respuesta')) || [];
  let enviados = 0;
  for (const p of abiertas) {
    const n = avisoQueToca(p, Date.now());
    if (!n) continue;
    const tomada = leer(await c.sb.from('julia_preguntas').update({ avisos: n }).eq('numero', p.numero).eq('avisos', p.avisos).eq('estado', 'sin_respuesta').select('numero'));
    if (!tomada?.length) continue;
    const a = n === 2 && c.revisa ? c.revisa.telegram_id : p.responsable;
    if (await avisar(c, a, `Sin respuesta · ${n === 2 ? 8 : 4} horas`, p)) enviados++;
    else leer(await c.sb.from('julia_preguntas').update({ avisos: p.avisos }).eq('numero', p.numero));
  }
  leer(await c.sb.from('julia_avisos_telegram').delete().lt('recibido_en', new Date(Date.now() - 7 * 86400e3).toISOString()));
  return { abiertas: abiertas.length, enviados };
}

export default async function handler(req, res) {
  const secreto = process.env.TELEGRAM_SECRETO || '', prendida = !!secreto && !!process.env.TELEGRAM_BOT_TOKEN;
  if (req.method === 'GET' && String(req.query?.tarea || '') === 'avisos') {
    const cron = process.env.CRON_SECRET || '';
    if (!cron) return res.status(503).json({ error: 'Falta CRON_SECRET.' });
    if (!igual(req.headers.authorization || '', `Bearer ${cron}`)) return res.status(401).json({ error: 'no autorizado' });
    // Sin prender todavía: ⛔ es una falla del cron.
    if (!prendida) return res.status(200).json({ ok: true, prendida: false });
    try { return res.status(200).json({ ok: true, ...(await avisos(await contexto())) }); } catch (e) { anotar(e); return res.status(500).json({ error: 'No se pudieron mandar los avisos.' }); }
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido' });
  if (!prendida) return res.status(503).json({ error: 'Todavía no disponible.' });
  if (!igual(req.headers['x-telegram-bot-api-secret-token'] || '', secreto)) return res.status(401).json({ error: 'no autorizado' });

  const u = req.body || {};
  if (!Number.isInteger(u.update_id)) return res.status(200).json({ ok: true });
  try {
    const c = await contexto();
    const { error } = await c.sb.from('julia_avisos_telegram').insert({ update_id: u.update_id });
    if (error) {
      if (error.code === '23505') return res.status(200).json({ ok: true, repetido: true });
      throw new Error(error.message);
    }
    if (u.callback_query) await boton(c, u.callback_query);
    else if (u.message?.from) {
      const yo = c.persona(u.message.from.id);
      if (u.message.chat.type === 'private') await enPrivado(c, u.message, yo);
      else await enGrupo(c, u.message, yo);
    }
  } catch (e) { anotar(e); }
  return res.status(200).json({ ok: true });
}
