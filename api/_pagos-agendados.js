// 📅 Fechas de pago de un pedido (Darío 30-nov): al cliente con crédito se le arregla cuándo paga cada pedido. Se anotan en la
// hoja del pedido y el día que vence aparece arriba de la solapa Agenda; cuando el pago entra al ERP, se va solo (la regla, pura,
// en `lib/crm/pagos-agendados.core.js`).
//
// Dónde vive: un archivo del Blob por pedido, `crm/pagos-agendados/<numero>-<sello>.json`, como el EM anotado
// (`_logistica-em.js`): el Blob es público y el nombre ⛔ se adivina. 🔑 Adentro van SÓLO el número, las fechas y los montos:
// el cliente y su teléfono se leen del ERP al mostrar (⛔ datos de personas en un archivo público). ⛔ Toca el pedido del ERP.
import { createHmac } from 'node:crypto';
import { del, list, put } from '@vercel/blob';
import { validarCuotas } from '../lib/crm/pagos-agendados.core.js';

const PREFIJO = 'crm/pagos-agendados/';

const conToken = () => (process.env.BLOB_READ_WRITE_TOKEN ? { token: process.env.BLOB_READ_WRITE_TOKEN } : {});
const numeroValido = (v) => (/^\d{1,12}$/.test(String(v ?? '')) ? String(Number(v)) : null);

function sello(numero) {
  return createHmac('sha256', process.env.LOGISTICA_TOKEN || process.env.CRON_SECRET || 'pagos').update(`pagos:${numero}`).digest('hex').slice(0, 16);
}
const rutaDe = (numero) => `${PREFIJO}${numero}-${sello(numero)}.json`;

async function leerUrl(url) {
  const r = await fetch(`${url}?v=${Date.now()}`, { cache: 'no-store' });
  return r.ok ? r.json() : null;
}

/** Las fechas de un pedido, o null. */
export async function leerAgenda(numero) {
  const n = numeroValido(numero);
  if (!n) return null;
  const { blobs } = await list({ prefix: `${PREFIJO}${n}-`, limit: 5, ...conToken() });
  const b = blobs.find((x) => x.pathname === rutaDe(n));
  return b ? leerUrl(b.url) : null;
}

/** Guardar las fechas de un pedido (reemplaza las que había). Lista vacía = sacarlas. `base` = lo pagado hasta hoy. */
export async function guardarAgenda(numero, cuotas, por, base = 0) {
  const n = numeroValido(numero);
  if (!n) return { error: 'Falta el pedido.' };
  const v = validarCuotas(cuotas);
  if ('error' in v) return { error: v.error };
  if (!v.cuotas.length) {
    const { blobs } = await list({ prefix: `${PREFIJO}${n}-`, limit: 5, ...conToken() });
    const b = blobs.find((x) => x.pathname === rutaDe(n));
    if (b) await del(b.url, conToken());
    return { nota: null };
  }
  // `base`: lo pagado al anotarlas (las fechas reparten lo que faltaba); lo pagado después va a la primera fecha.
  const b = Math.max(0, Math.round(Number(base) * 100) / 100 || 0);
  const nota = { numero: Number(n), cuotas: v.cuotas, base: b, por: por || null, en: new Date().toISOString() };
  await put(rutaDe(n), JSON.stringify(nota), {
    access: 'public', contentType: 'application/json', addRandomSuffix: false, allowOverwrite: true, cacheControlMaxAge: 60, ...conToken(),
  });
  return { nota };
}

/** Todas las fechas anotadas (para el aviso del día). Las que no se pueden leer, se saltean. */
export async function todasLasAgendas() {
  const notas = [];
  let cursor;
  do {
    const r = await list({ prefix: PREFIJO, limit: 500, cursor, ...conToken() });
    const leidas = await Promise.all(r.blobs.map((b) => leerUrl(b.url).catch(() => null)));
    for (const n of leidas) if (n && Array.isArray(n.cuotas)) notas.push(n);
    cursor = r.hasMore ? r.cursor : undefined;
  } while (cursor);
  return notas;
}

/** Sacar la nota de un pedido que ya no la necesita (pagado del todo o anulado). ⛔ Tira. */
export async function olvidarAgenda(numero) {
  try {
    await guardarAgenda(numero, [], null);
  } catch (e) {
    console.warn('[pagos-agendados] olvidar', numero, e?.message);
  }
}

/** Las notas que ya ⛔ sirven: pedido anulado, o pagado del todo con la última fecha hace más de 30 días. */
function sobra(nota, e, hoy) {
  if (!e) return false
  if (e.anulado) return true
  const ultima = nota.cuotas.map((c) => c.fecha).sort().pop()
  return e.pago === 'pagado' && !!ultima && Date.parse(`${hoy}T12:00:00Z`) - Date.parse(`${ultima}T12:00:00Z`) > 30 * 86_400_000
}

/**
 * Lo que hay que cobrar hoy (arriba de la solapa Agenda): las notas cruzadas con lo PAGADO de cada pedido en el ERP
 * (`estadoDePedidosDelPanel`, la misma llave que el resto del panel). De paso se limpian las que ya ⛔ sirven.
 * @param {{ usuario?: any }} p @param {{ conMotor: Function, prendido?: boolean, todas?: Function, olvidar?: Function }} deps
 */
export async function cobrosDelPanel({ usuario = null }, deps) {
  const [{ estadoDePedidosDelPanel }, { cobrosDeHoy }, { diaArgentino }] = await Promise.all([
    import('./_erp-pedido.js'), import('../lib/crm/pagos-agendados.core.js'), import('../lib/envios/portal.core.js'),
  ])
  const hoy = diaArgentino(Date.now())
  const notas = await (deps.todas || todasLasAgendas)()
  if (!notas.length) return { prendido: true, hoy, cobros: [] }
  const r = await estadoDePedidosDelPanel({ numeros: notas.map((n) => n.numero).join(','), usuario }, deps)
  if (r.status || !r.prendido) return r
  const viejas = notas.filter((n) => sobra(n, r.estados[String(n.numero)], hoy))
  if (viejas.length) await Promise.all(viejas.map((n) => (deps.olvidar || olvidarAgenda)(n.numero)))
  return { prendido: true, hoy, cobros: cobrosDeHoy(notas, r.estados, hoy) }
}
