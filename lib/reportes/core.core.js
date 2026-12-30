/**
 * Reportes («Ayuda / problemas», Bruno 12-oct): la validación de lo que se carga. JS plano porque la
 * usan el handler (`api/_reportes.js`) y la pantalla (`components/reportes/BotonReportes.tsx`).
 */

export const TIPOS_REPORTE = Object.freeze(['falta', 'problema']);
export const MAX_TEXTO_REPORTE = 4000;
export const MAX_FOTOS_REPORTE = 5;

/** Las fotos de un reporte (Lorena, `#39bf9fcd`): sólo URLs de NUESTRO Blob y de la carpeta `reportes/`, sin repetir. Otra cosa ⇒ se ignora. */
export const fotosDeReporte = (/** @type {unknown} */ v) =>
  [...new Set(Array.isArray(v) ? v : [])]
    .filter((u) => typeof u === 'string' && u.length <= 500 && /^https:\/\/[a-z0-9-]+\.public\.blob\.vercel-storage\.com\/reportes\/[^\s"'<>]+$/i.test(u))
    .slice(0, MAX_FOTOS_REPORTE);

/**
 * La gravedad de un PROBLEMA (Bruno, 24-dic-2026), de la más a la menos grave. Una propuesta de mejora ⛔ lleva.
 * `ayuda`: qué quiere decir, para que ⛔ sea todo urgente.
 */
export const GRAVEDADES = Object.freeze([
  { v: 'urgente', txt: 'Urgente', ayuda: 'Frena el trabajo', tono: 'danger' },
  { v: 'importante', txt: 'Importante', ayuda: 'Complica el trabajo', tono: 'warning' },
  { v: 'media', txt: 'Media', ayuda: 'Puede esperar', tono: 'neutral' },
]);
/** @param {unknown} g */
export const gravedadValida = (g) => GRAVEDADES.some((x) => x.v === g);
/** @param {string | null | undefined} g */
const pesoGravedad = (g) => {
  const i = GRAVEDADES.findIndex((x) => x.v === g);
  return i < 0 ? GRAVEDADES.length : i;
};

/**
 * La lista del admin: primero lo abierto, de lo más grave a lo menos (sin gravedad, al final) y a igual gravedad lo más
 * viejo arriba, que es lo que más esperó. Lo resuelto, abajo, lo último primero.
 * @template {{ estado: string, gravedad?: string | null, creado_en: string }} T
 * @param {readonly T[]} lista
 * @returns {T[]}
 */
export function ordenarReportes(lista) {
  const cuando = (/** @type {T} */ r) => Date.parse(r.creado_en) || 0;
  const abiertos = lista.filter((r) => r.estado === 'abierto');
  const resueltos = lista.filter((r) => r.estado !== 'abierto');
  return [
    ...abiertos.sort((a, b) => pesoGravedad(a.gravedad) - pesoGravedad(b.gravedad) || cuando(a) - cuando(b)),
    ...resueltos.sort((a, b) => cuando(b) - cuando(a)),
  ];
}

/**
 * Los reportes del panel de WhatsApp son de Darío (14-dic-2026: «que sea algo para mí, no para Bruno: Bruno edita cosas
 * generales del sistema, yo me encargo del ERP»). Se reconocen por el lugar: «Panel CRM» o «Panel CRM › <cliente>».
 * La lista general (admin) ⛔ los muestra; el panel muestra sólo éstos.
 */
export const SECCION_PANEL = 'Panel CRM';
/** @param {string | null | undefined} seccion */
export const esDelPanel = (seccion) => String(seccion || '').startsWith(SECCION_PANEL);

/**
 * Lo que manda la pantalla, limpio. Lanza con el motivo si ⛔ sirve. El autor ⛔ viaja: sale de la sesión.
 * @param {any} b
 * La gravedad es opcional acá: una pestaña abierta de antes y el panel de WhatsApp ⛔ la mandan. En una mejora se ignora.
 * @returns {{ tipo: 'falta' | 'problema', texto: string, seccion: string | null, url: string | null, gravedad: string | null, fotos: string[] }}
 */
export function reporteValido(b) {
  if (!b || typeof b !== 'object') throw new Error('Falta el reporte');
  if (!TIPOS_REPORTE.includes(b.tipo)) throw new Error('Elegí si es un problema o una mejora');
  const texto = String(b.texto ?? '').trim();
  if (!texto) throw new Error('Contá qué pasó o qué falta');
  if (texto.length > MAX_TEXTO_REPORTE) throw new Error(`El texto pasa los ${MAX_TEXTO_REPORTE} caracteres`);
  const corto = (/** @type {unknown} */ x, /** @type {number} */ n) => (x == null || x === '' ? null : String(x).slice(0, n));
  const gravedad = b.tipo === 'problema' && b.gravedad ? b.gravedad : null;
  if (gravedad && !gravedadValida(gravedad)) throw new Error('Gravedad inválida');
  return { tipo: b.tipo, texto, gravedad, seccion: corto(b.seccion, 80), url: corto(b.url, 500), fotos: fotosDeReporte(b.fotos) };
}

/**
 * El reporte que manda el servidor de Maketa (Bruno, 30-dic-2026), listo para insertar. La misma validación, más el
 * autor (viaja: acá no hay sesión) y la marca «Maketa» adelante del lugar, que se pone de ESTE lado para que nunca falte.
 * @param {any} b
 */
export function reporteDeMaketa(b) {
  const autor = String(b?.autor ?? '').trim().slice(0, 80);
  if (!autor) throw new Error('Falta quién reporta');
  const lugar = String(b.seccion ?? '').trim();
  return { ...reporteValido({ ...b, seccion: lugar ? `Maketa › ${lugar}` : 'Maketa' }), autor };
}
