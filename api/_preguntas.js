// Arebot: el equipo pregunta cómo se hace algo y contesta la IA con los manuales PUBLICADOS (Bruno, 28 al 30-dic-2026).
//
//   POST { recurso:'preguntas', action:'preguntar', texto, seccion?, anteriores? }  → { ok, id, estado, respuesta, guias, revisada }
//   GET  ?recurso=preguntas&vista=estado                                           → { ok, activo }   ¿está conectada la IA? Sin eso ⛔ sale el botón
//   POST { recurso:'preguntas', action:'valorar', id, sirvio, detalle? }            sólo quien la hizo
//   GET  ?recurso=preguntas                                                        → { ok, lista, gasto }   ⚠️ SOLO admin
//   POST { recurso:'preguntas', action:'responder', id, respuesta }                 ⚠️ SOLO admin
//   POST { recurso:'preguntas', action:'descartar', id }                            ⚠️ SOLO admin
//
// Archivo `_`: ⛔ es ruta, entra por `api/datos.js`. Tabla `bot_preguntas`, base de BDI (⛔ tiene marca). Ficha: `docs/secciones/arebot.md`.
//
// 1. 🔴 **Gasta plata.** El tope del mes se mira ANTES de llamar, y la fila se crea ANTES con un costo estimado de más, que
//    después se pisa con el real: si algo se corta en el medio, el tope cuenta de más y ⛔ de menos.
// 2. 🔴 **El que ve Arebot lo dice `veArebot`**, la misma función que usa la pantalla.
// 3. ⛔ Recibe instrucciones del navegador: sólo la pregunta. El pedido se arma acá, con los manuales de la base.
// 4. El autor sale de la sesión, ⛔ del body.
// 🔑 `api/_julia-telegram.js` usa las mismas funciones: la JulIA de Telegram y la del monitor son una (Bruno, 31-dic).
// 5. ⛔ Sin SDK, como `_tn-desc-ia.js`: es un `fetch`. Es el ÚNICO archivo que sabe con qué IA se habla.
import { createClient } from '@supabase/supabase-js';
import { exigirUsuario } from './_auth.js';
import { esAdmin } from '../lib/permisos.core.js';
import {
  MAX_CORRECTA, TOPE_USD, agruparRevision, armarPedido, claveDePregunta, costoDe, costoSinRespuesta, desdeDelMes, leerRespuesta, preguntaValida, veArebot,
} from '../lib/preguntas/core.core.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const API = 'https://api.anthropic.com/v1/messages';
/** `api/datos.js` corta a los 30 s: se corta antes para poder anotar el gasto y contestar. */
const ESPERA_MS = 22000;
const NO_SE_PUDO = 'No se pudo: volvé a intentar.';
const TODAVIA_NO = 'Todavía no disponible.';

/** Un error que ya sabe qué se le dice a la persona. `detalle`: sólo para un admin y el registro. */
export class Aviso extends Error {
  constructor(status, mensaje, detalle = '') { super(mensaje); this.status = status; this.detalle = detalle; }
}

export const cfgMaestra = () => ({
  url: process.env.SUPABASE_URL || 'https://srqzzffmiiescffabtlc.supabase.co',
  key: process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_KEY,
});

/** El resultado de una consulta, o el error dicho. Sin la tabla (falta el SQL) ⇒ «Todavía no disponible.» */
export function datos({ data, error }) {
  if (!error) return data;
  const m = String(error.message || '');
  if (/bot_preguntas|bot_gasto_desde/.test(m) && /does not exist|schema cache|could not find/i.test(m)) throw new Aviso(503, TODAVIA_NO, 'Falta correr sql/migrate-bot-preguntas.sql en la base de BDI.');
  throw new Error(m || 'error de la base');
}

const gastoDelMes = async (sb) => Number(datos(await sb.rpc('bot_gasto_desde', { desde: desdeDelMes() }))) || 0;

/** Una llamada. `usd` va SIEMPRE, también cuando falla: es lo que se anota. */
async function llamar(cuerpo, clave) {
  let r, j;
  try {
    r = await fetch(API, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': clave, 'anthropic-version': '2026-10-21' },
      body: JSON.stringify(cuerpo),
      signal: AbortSignal.timeout(ESPERA_MS),
    });
    j = await r.json();
  } catch (e) {
    // Un error con cuerpo ilegible ⛔ se cobra; un corte sin respuesta, puede que sí.
    return { falla: `sin respuesta de la IA (${e?.name || 'error'})`, uso: { entrada: 0, salida: 0, usd: r && !r.ok ? 0 : costoSinRespuesta(cuerpo) } };
  }
  if (!r.ok) return { falla: `la IA contestó ${r.status}: ${j?.error?.message || j?.error?.type || ''}`, uso: { entrada: 0, salida: 0, usd: 0 } };
  return { j, uso: costoDe(j.usage) };
}

export async function preguntar(sb, b, yo) {
  let p;
  try { p = preguntaValida(b); } catch (e) { throw new Aviso(400, e.message); }
  const clave = process.env.ANTHROPIC_API_KEY;
  if (!clave) throw new Aviso(503, TODAVIA_NO, 'Falta ANTHROPIC_API_KEY en Vercel.');

  const [gasto, manuales, corregidas] = await Promise.all([
    gastoDelMes(sb),
    sb.from('manuales').select('id, seccion, titulo, cuerpo').eq('publicado', true).order('orden').order('titulo').then(datos),
    sb.from('bot_preguntas').select('id, pregunta, respuesta_correcta').eq('revision', 'corregida').not('respuesta_correcta', 'is', null).order('revisado_en', { ascending: false }).limit(300).then(datos),
  ]);
  if (gasto >= TOPE_USD) throw new Aviso(429, 'Se llegó al tope de gasto del mes. Buscá en Manuales.');
  if (!manuales?.length) throw new Aviso(503, TODAVIA_NO, 'No hay ningún manual publicado.');

  // Dos correcciones de la misma pregunta: vale la última.
  const vistas = new Set();
  const vigentes = (corregidas || []).filter((c) => { const k = claveDePregunta(c.pregunta); return !vistas.has(k) && vistas.add(k); });
  const pedido = armarPedido({ manuales, corregidas: vigentes, ...p });

  const { id } = datos(await sb.from('bot_preguntas').insert({ autor: yo, seccion: p.seccion, pregunta: p.texto, costo_usd: Number(costoSinRespuesta(pedido.cuerpo).toFixed(6)) }).select('id').single());
  const anotar = async (campos) => datos(await sb.from('bot_preguntas').update(campos).eq('id', id));

  const { j, falla, uso } = await llamar(pedido.cuerpo, clave);
  const costo = { tokens_entrada: uso.entrada, tokens_salida: uso.salida, costo_usd: Number(uso.usd.toFixed(6)) };
  let r = null, motivo = falla;
  if (!falla) try { r = leerRespuesta(j, pedido, p.texto); } catch (e) { motivo = e.message; }
  if (!r) {
    await anotar({ ...costo, estado: 'error' });
    throw new Aviso(502, NO_SE_PUDO, motivo);
  }
  await anotar({ ...costo, estado: r.estado, respuesta: r.respuesta, guias: r.guias, revisadas: r.revisadas, falta: r.falta || null, revision: r.estado === 'falta_regla' ? 'pendiente' : null });
  return { id, estado: r.estado, respuesta: r.respuesta, guias: r.guias, revisada: r.revisadas.length > 0 };
}

export async function valorar(sb, b, yo) {
  const fila = datos(await sb.from('bot_preguntas').select('id, autor, revision').eq('id', b.id).maybeSingle());
  if (!fila || fila.autor !== yo) throw new Aviso(404, 'Esa pregunta no existe.');
  if (typeof b.sirvio !== 'boolean') throw new Aviso(400, 'Falta si fue útil.');
  const mala = !b.sirvio;
  // Una que un admin ya revisó ⛔ vuelve a la lista por un voto tardío.
  const revision = mala && !fila.revision ? { revision: 'pendiente' } : {};
  datos(await sb.from('bot_preguntas').update({ util: b.sirvio, detalle: mala ? String(b.detalle || '').trim().slice(0, 1000) || null : null, ...revision }).eq('id', b.id));
  return {};
}

const pendientes = async (sb) => datos(await sb.from('bot_preguntas').select('id, creado_en, autor, seccion, pregunta, respuesta, falta, util, detalle, revisadas').eq('revision', 'pendiente').order('creado_en', { ascending: false }).limit(500)) || [];

/** Cierra la elegida y las que preguntan lo mismo. Con `correcta`, esa respuesta es la que usa después. */
export async function cerrar(sb, b, yo, correcta) {
  const todas = await pendientes(sb), fila = todas.find((f) => f.id === b.id);
  if (!fila) throw new Aviso(409, 'Esa pregunta ya se revisó.');
  const mismas = todas.filter((f) => f.id === fila.id || claveDePregunta(f.pregunta) === claveDePregunta(fila.pregunta));
  const sello = { revision: correcta ? 'corregida' : 'descartada', revisado_por: yo, revisado_en: new Date().toISOString() };
  if (correcta) {
    datos(await sb.from('bot_preguntas').update({ ...sello, respuesta_correcta: correcta }).eq('id', fila.id));
    // 🔑 Si contestó mal POR una corrección vieja, esa corrección deja de valer: si ⛔, seguiría contestando con las dos.
    const viejas = [...new Set(mismas.filter((f) => f.util === false).flatMap((f) => f.revisadas || []))];
    if (viejas.length) datos(await sb.from('bot_preguntas').update({ respuesta_correcta: null }).in('id', viejas));
  }
  const resto = mismas.map((f) => f.id).filter((id) => !correcta || id !== fila.id);
  if (resto.length) datos(await sb.from('bot_preguntas').update(sello).in('id', resto));
  return {};
}

export default async function handler(req, res) {
  const perfil = await exigirUsuario(req, res);
  if (!perfil) return;
  const admin = esAdmin(perfil);
  if (!veArebot(perfil)) return res.status(403).json({ error: 'Tu usuario no tiene acceso a JulIA.' });
  const yo = perfil.name || null;
  if (!yo) return res.status(400).json({ error: 'La sesión no tiene nombre; volvé a entrar.' });

  // Antes que nada y sin tocar la base: lo pide cada carga de página de quien lo ve.
  if (req.method === 'GET' && String(req.query?.vista || '') === 'estado') return res.status(200).json({ ok: true, activo: !!process.env.ANTHROPIC_API_KEY });

  try {
    const b = req.body || {}, accion = req.method === 'GET' ? 'lista' : String(b.action || '');
    if (!['GET', 'POST'].includes(req.method)) throw new Aviso(405, 'Método no permitido');
    if (['lista', 'responder', 'descartar'].includes(accion) && !admin) throw new Aviso(403, 'Las preguntas las revisa un administrador.');
    if (['valorar', 'responder', 'descartar'].includes(accion) && !UUID.test(String(b.id || ''))) throw new Aviso(400, 'id inválido.');
    const correcta = String(b.respuesta || '').trim();
    if (accion === 'responder' && (!correcta || correcta.length > MAX_CORRECTA)) throw new Aviso(400, correcta ? `La respuesta pasa los ${MAX_CORRECTA} caracteres.` : 'Falta la respuesta.');

    const cfg = cfgMaestra();
    if (!cfg.url || !cfg.key) throw new Aviso(503, TODAVIA_NO, 'Faltan credenciales de Supabase.');
    const sb = createClient(cfg.url, cfg.key);
    let r;
    if (accion === 'lista') {
      const [lista, usado] = await Promise.all([pendientes(sb), gastoDelMes(sb)]);
      r = { lista: agruparRevision(lista), gasto: { usado, tope: TOPE_USD } };
    } else if (accion === 'preguntar') r = await preguntar(sb, b, yo);
    else if (accion === 'valorar') r = await valorar(sb, b, yo);
    else if (accion === 'responder') r = await cerrar(sb, b, yo, correcta);
    else if (accion === 'descartar') r = await cerrar(sb, b, yo, null);
    else throw new Aviso(400, 'action inválida (preguntar, valorar, responder, descartar)');
    return res.status(200).json({ ok: true, ...r });
  } catch (e) {
    const aviso = e instanceof Aviso, detalle = aviso ? e.detalle : e?.message || 'error';
    // ⛔ La pregunta en el registro: puede traer datos de una clienta.
    if (detalle) console.error('[arebot]', detalle);
    return res.status(aviso ? e.status : 500).json({ error: `${aviso ? e.message : NO_SE_PUDO}${admin && detalle ? ` (${detalle})` : ''}` });
  }
}
