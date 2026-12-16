/**
 * Los errores que se guardan solos (Bruno, 16-dic-2026): qué se acepta, cómo se limpia el texto y cómo se juntan los iguales.
 * JS plano porque lo usan el navegador (`lib/errores/anotar.ts`) y el handler (`api/_errores.js`).
 */

/**
 * rechazo: el servidor contestó que no (4xx) · caida: ⛔ contestó o se rompió (sin red, 5xx) · cartel: un cartel rojo que salió de la
 * pantalla · rota: un error de programa.
 */
export const TIPOS_ERROR = Object.freeze(['rechazo', 'caida', 'cartel', 'rota']);
export const MAX_TEXTO_ERROR = 400;
export const MAX_POR_ENVIO = 20;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * El texto sin datos de personas ni credenciales: mails, @usuarios, direcciones web, claves largas y números de 7 cifras o más
 * (teléfono, DNI, tarjeta). La plata («$114.960») queda.
 * @param {unknown} t
 */
export function limpiarTexto(t) {
  return String(t ?? '')
    .replace(/https?:\/\/\S+/gi, '[dirección]')
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[mail]')
    .replace(/(^|[^\w])@[\w.]+/g, '$1[usuario]')
    .replace(/\b(?=[\w-]*\d)(?=[\w-]*[a-z])[\w-]{24,}\b/gi, '[clave]')
    .replace(/\+?\d(?:[ -]?\d){6,}/g, '[número]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_TEXTO_ERROR);
}

/**
 * Lo que hace que dos errores sean «el mismo»: dónde, qué se pedía y el texto sin los números.
 * @param {{ pantalla: string, tipo: string, accion?: string | null, texto: string }} e
 */
export function huellaDe(e) {
  return [e.pantalla, e.tipo, e.accion || '', e.texto.toLowerCase().replace(/\d+(?:[.,]\d+)*/g, '#')].join('|').slice(0, 600);
}

/**
 * Un error que mandó la pantalla, limpio. null si ⛔ sirve. El usuario ⛔ viaja: sale de la sesión.
 * @param {any} e
 * @param {number} [ahora]
 */
export function errorValido(e, ahora = Date.now()) {
  if (!e || typeof e !== 'object' || !UUID.test(String(e.id || '')) || !TIPOS_ERROR.includes(e.tipo)) return null;
  const texto = limpiarTexto(e.texto);
  if (!texto) return null;
  const corto = (/** @type {unknown} */ x, /** @type {number} */ n) => (x == null || x === '' ? null : limpiarTexto(x).slice(0, n) || null);
  // El reloj del equipo puede estar mal: si cae en el futuro o hace más de una semana, vale la hora de llegada.
  const t = Date.parse(String(e.ocurrio_en || ''));
  const ocurrio = Number.isFinite(t) && t <= ahora + 60_000 && t >= ahora - 7 * 864e5 ? t : ahora;
  const base = { pantalla: corto(e.pantalla, 80) || '¿?', tipo: e.tipo, accion: corto(e.accion, 60), texto };
  const estado = Number(e.estado);
  return {
    id: String(e.id).toLowerCase(),
    ocurrio_en: new Date(ocurrio).toISOString(),
    marca: ['bdi', 'zattia'].includes(e.marca) ? e.marca : null,
    ...base,
    estado: Number.isInteger(estado) && estado >= 100 && estado < 600 ? estado : null,
    huella: huellaDe(base),
    normal: e.normal === true,
  };
}

/**
 * Los iguales, juntos: cuántas veces, a cuántas personas y la última vez. Primero las fallas, la que más se repite arriba.
 * @param {Array<{ huella: string, ocurrio_en: string, usuario: string, marca: string | null, pantalla: string, tipo: string, accion: string | null, estado: number | null, texto: string, normal: boolean }>} filas
 */
export function agruparErrores(filas) {
  const por = new Map();
  for (const f of filas) {
    const k = `${f.huella}|${f.marca || ''}|${f.normal}`;
    const g = por.get(k);
    if (!g) {
      por.set(k, { pantalla: f.pantalla, marca: f.marca, tipo: f.tipo, accion: f.accion, estado: f.estado, texto: f.texto, normal: f.normal, veces: 1, usuarios: [f.usuario], primera: f.ocurrio_en, ultima: f.ocurrio_en });
      continue;
    }
    g.veces++;
    if (!g.usuarios.includes(f.usuario)) g.usuarios.push(f.usuario);
    if (f.ocurrio_en < g.primera) g.primera = f.ocurrio_en;
    if (f.ocurrio_en > g.ultima) Object.assign(g, { ultima: f.ocurrio_en, texto: f.texto, estado: f.estado });
  }
  return [...por.values()].sort((a, b) => Number(a.normal) - Number(b.normal) || b.veces - a.veces || (a.ultima < b.ultima ? 1 : -1));
}
