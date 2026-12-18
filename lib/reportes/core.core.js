/**
 * Reportes («Ayuda / problemas», Bruno 12-oct): la validación de lo que se carga. JS plano porque la
 * usan el handler (`api/_reportes.js`) y la pantalla (`components/reportes/BotonReportes.tsx`).
 */

export const TIPOS_REPORTE = Object.freeze(['falta', 'problema']);
export const MAX_TEXTO_REPORTE = 4000;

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
 * @returns {{ tipo: 'falta' | 'problema', texto: string, seccion: string | null, url: string | null }}
 */
export function reporteValido(b) {
  if (!b || typeof b !== 'object') throw new Error('Falta el reporte');
  if (!TIPOS_REPORTE.includes(b.tipo)) throw new Error('Elegí si es un problema o una mejora');
  const texto = String(b.texto ?? '').trim();
  if (!texto) throw new Error('Contá qué pasó o qué falta');
  if (texto.length > MAX_TEXTO_REPORTE) throw new Error(`El texto pasa los ${MAX_TEXTO_REPORTE} caracteres`);
  const corto = (/** @type {unknown} */ x, /** @type {number} */ n) => (x == null || x === '' ? null : String(x).slice(0, n));
  return { tipo: b.tipo, texto, seccion: corto(b.seccion, 80), url: corto(b.url, 500) };
}
