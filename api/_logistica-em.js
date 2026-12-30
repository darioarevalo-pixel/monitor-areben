// 🏷️ EM anotado antes de mandar a preparar (Darío 30-nov). La clienta nueva eligió EM y Envío Nube ya dio el número, pero
// todavía no pagó: el pedido no está en Logística (llega recién al mandarlo a preparar) y Darío tenía que dejar la ventana de
// Envío Nube abierta hasta que pagara. Ahora el número se anota en la hoja del pedido y, cuando el pedido llega a Logística,
// se le pone solo la forma de entrega EM y el número. Si nunca paga, nunca llega y no pasa nada.
//
// Dónde vive la nota: un archivo del Blob por pedido, `logistica/em-anotado/<numero>-<sello>.json` (el sello sale de la llave
// de Logística: el Blob es público y el nombre no se adivina). ⛔ No toca el pedido del ERP.
//
// Cuándo se carga en Logística (`aplicar`):
//   1. Al mandar a preparar (`api/_erp-pedido.js`), por detrás, unos 20 s.
//   2. Al anotarlo, si el pedido ya estaba en Logística.
//   3. El cron de vercel.json (cada 10 min) recorre las notas sin cargar: lo que quedó afuera de 1 entra acá. 🔑 Primero mira
//      los pedidos en el ERP (30-dic, Ger: el 189 anulado se pidió 2.377 veces): anulado ⇒ se borra la nota; sin mandar a
//      preparar ⇒ ⛔ se le pregunta a Logística, que todavía no lo puede tener.
// Lo que no se puede cargar (otro EM ya cargado, pedido cerrado o anulado) queda con `estado: 'error'` y el motivo, para
// que la hoja lo muestre. ⛔ Nunca pisa un EM que ya estaba.
import { createHmac } from 'node:crypto';
import { del, list, put } from '@vercel/blob';
import { emValido, queHacer, FORMA_EM } from '../lib/crm/em-anotado.core.js';

const BASE = 'https://logistica.arebensrl.com/api/ext/v1';
const PREFIJO = 'logistica/em-anotado/';
const ESPERA_MS = 10_000;
/** Las notas cargadas o con error se limpian a los 30 días. */
const OLVIDAR_MS = 30 * 24 * 3600 * 1000;
/** Al mandar a preparar: se mira a los 0, 2, 4, 6 y 8 s (Logística lo trae en ~2 s); lo demás lo levanta el cron. */
const ESPERAS_MS = [2000, 2000, 2000, 2000];

const conToken = () => (process.env.BLOB_READ_WRITE_TOKEN ? { token: process.env.BLOB_READ_WRITE_TOKEN } : {});
const numeroValido = (v) => (/^\d{1,12}$/.test(String(v ?? '')) ? String(Number(v)) : null);

function sello(numero) {
  return createHmac('sha256', process.env.LOGISTICA_TOKEN || process.env.CRON_SECRET || 'em').update(String(numero)).digest('hex').slice(0, 16);
}
const rutaDe = (numero) => `${PREFIJO}${numero}-${sello(numero)}.json`;

async function leerUrl(url) {
  const r = await fetch(`${url}?v=${Date.now()}`, { cache: 'no-store' });
  return r.ok ? r.json() : null;
}

/** La nota de un pedido, o null. */
export async function leerAnotado(numero) {
  const n = numeroValido(numero);
  if (!n) return null;
  const { blobs } = await list({ prefix: `${PREFIJO}${n}-`, limit: 5, ...conToken() });
  const b = blobs.find((x) => x.pathname === rutaDe(n));
  return b ? leerUrl(b.url) : null;
}

async function escribir(nota) {
  await put(rutaDe(nota.numero), JSON.stringify(nota), {
    access: 'public', contentType: 'application/json', addRandomSuffix: false, allowOverwrite: true, cacheControlMaxAge: 60, ...conToken(),
  });
  return nota;
}

/** Anotar (o cambiar) el EM de un pedido. `em` null lo saca. */
export async function anotar(numero, em, por) {
  const n = numeroValido(numero);
  if (!n) return { error: 'Falta el pedido.' };
  if (em == null) {
    const { blobs } = await list({ prefix: `${PREFIJO}${n}-`, limit: 5, ...conToken() });
    const b = blobs.find((x) => x.pathname === rutaDe(n));
    if (b) await del(b.url, conToken());
    return { nota: null };
  }
  const v = emValido(em);
  if (!v) return { error: 'El número de EM no es válido.' };
  return { nota: await escribir({ numero: n, em: v, por: por || null, en: new Date().toISOString(), estado: 'anotado', motivo: null }) };
}

async function logistica(ruta, metodo = 'GET', cuerpo) {
  const token = process.env.LOGISTICA_TOKEN;
  const r = await fetch(BASE + ruta, {
    method: metodo,
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', ...(cuerpo ? { 'Content-Type': 'application/json' } : {}) },
    ...(cuerpo ? { body: JSON.stringify(cuerpo) } : {}),
    signal: AbortSignal.timeout(ESPERA_MS),
  });
  return { status: r.status, ok: r.ok, d: await r.json().catch(() => null) };
}

/**
 * Cargar en Logística el EM anotado de un pedido. Vuelve `cargado`, `todavia` (no llegó a Logística: no pagó o tarda),
 * `error` (quedó anotado en la nota) o `nada` (sin nota pendiente). Repetirlo es seguro.
 */
export async function aplicar(numero) {
  if (!process.env.LOGISTICA_TOKEN) return 'nada';
  const nota = await leerAnotado(numero);
  if (!nota || nota.estado !== 'anotado') return 'nada';
  const fallar = async (motivo) => {
    await escribir({ ...nota, estado: 'error', motivo });
    return 'error';
  };
  try {
    const t = await logistica(`/orders/wholesale/${nota.numero}/refresh`, 'POST');
    if (t.status === 404) return 'todavia';
    if (!t.ok) return 'todavia';
    if (t.d?.result === 'ignored') return fallar(t.d?.detail || 'Logística no cargó el pedido.');
    const id = t.d?.order?.id;
    if (id == null || !/^\d{1,12}$/.test(String(id))) return 'todavia';
    const g = await logistica(`/mayorista/pedidos/${id}`);
    if (!g.ok || !g.d) return 'todavia';
    let p = g.d;
    let paso = queHacer(p, nota.em);
    if (paso.t === 'forma') {
      const f = await logistica(`/mayorista/pedidos/${id}`, 'PATCH', { dispatch_option: FORMA_EM, expected: { dispatch_option: paso.desde } });
      if (!f.ok) return fallar(f.d?.detail || `Logística no dejó poner la forma EM (${f.status}).`);
      p = f.d?.order ?? f.d ?? p;
      paso = queHacer(p, nota.em);
    }
    if (paso.t === 'numero') {
      const e = await logistica(`/mayorista/pedidos/${id}`, 'PATCH', { em: nota.em, expected: { em: null } });
      if (!e.ok) return fallar(e.d?.detail || `Logística no dejó cargar el EM (${e.status}).`);
      paso = { t: 'listo' };
    }
    if (paso.t === 'error') return fallar(paso.motivo);
    await escribir({ ...nota, estado: 'cargado', motivo: null, cargadoEn: new Date().toISOString() });
    return 'cargado';
  } catch (e) {
    console.warn('[logistica-em]', nota.numero, e?.message);
    return 'todavia';
  }
}

/** Al mandar a preparar: se prueba unas veces mientras Logística lo trae. Lo que no entre, lo levanta el cron. */
export async function aplicarConEspera(numero, esperar = (ms) => new Promise((r) => setTimeout(r, ms))) {
  let r = await aplicar(numero);
  for (const ms of ESPERAS_MS) {
    if (r !== 'todavia') return r;
    await esperar(ms);
    r = await aplicar(numero);
  }
  return r;
}

/**
 * Cómo están en el ERP los pedidos de las notas: `{ [numero]: { anulado, mandado } }`, o null si no se pudo leer.
 * @param {string[]} numeros
 */
async function estadosDelErp(numeros) {
  try {
    const { conMotor } = await import('./_caja-atar.js');
    const r = await conMotor('bdi', 'Los EM anotados', async (pg) => ({
      filas: (await pg.query(
        `select numero::text, anulado_en is not null as anulado, a_preparar_en is not null as mandado
         from pedido_mayorista where marca = 'bdi' and numero::text = any($1)`, [numeros])).rows,
    }));
    if (!Array.isArray(r?.filas)) return null;
    return Object.fromEntries(r.filas.map((f) => [f.numero, { anulado: f.anulado, mandado: f.mandado }]));
  } catch (e) {
    console.warn('[logistica-em] los pedidos del ERP:', e?.message);
    return null;
  }
}

/**
 * El cron: las notas sin cargar se prueban; las viejas cargadas o con error se limpian. Si el ERP no contesta, no se borra
 * nada y se prueba como siempre.
 */
export async function barrer(deps = {}) {
  const { blobs } = await list({ prefix: PREFIJO, limit: 200, ...conToken() });
  const limite = Date.now() - OLVIDAR_MS;
  const hechos = { cargado: 0, todavia: 0, error: 0, limpiados: 0, anulados: 0, sinMandar: 0 };
  const notas = [];
  for (const b of blobs) {
    const nota = await leerUrl(b.url).catch(() => null);
    if (nota) notas.push({ b, nota });
  }
  const anotados = notas.filter((x) => x.nota.estado === 'anotado').map((x) => String(x.nota.numero));
  const erp = anotados.length ? await (deps.estados || estadosDelErp)(anotados) : null;
  for (const { b, nota } of notas) {
    if (nota.estado === 'anotado') {
      const p = erp?.[String(nota.numero)];
      if (p?.anulado) {
        await del(b.url, conToken());
        hechos.anulados++;
        continue;
      }
      if (p && !p.mandado) {
        hechos.sinMandar++;
        continue;
      }
      const r = await aplicar(nota.numero);
      if (r in hechos) hechos[r]++;
    } else if (Date.parse(nota.cargadoEn || nota.en) < limite) {
      await del(b.url, conToken());
      hechos.limpiados++;
    }
  }
  return hechos;
}
