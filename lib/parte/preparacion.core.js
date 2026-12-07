/**
 * «En preparación» en el parte de la mañana (Darío, 6-dic-2026): los diseños nuevos de BDI que llevan `DIAS` días o más
 * sin «Listo para local» (Reposición › BDI). Lo de menos días ⛔ va: todavía lo están etiquetando.
 * La lista la da bdi-catalogo (`?kind=reposicion&solo=preparacion`, con la llave del reloj). Puro: lo prueba
 * `tests/parte-preparacion.test.ts`. ⚠️ El número es el mismo `DIAS_AVISO` de `lib/reposicion/enPreparacion.ts`.
 */

export const DIAS = 3

const dia = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10))

/** `enPreparacion` (pid → { desde, nombre }) → renglones del bloque «Sin terminar», lo más viejo primero. */
export function preparacionVencida(enPreparacion, hoy) {
  return Object.entries(enPreparacion || {})
    .filter(([, e]) => e && typeof e.desde === 'string')
    .map(([pid, e]) => ({ titulo: `${e.nombre || `Producto ${pid}`} — sin «Listo para local»`, fecha: e.desde, dias: Math.max(0, Math.round((dia(hoy) - dia(e.desde)) / 86_400_000)) }))
    .filter((i) => i.dias >= DIAS)
    .sort((a, b) => b.dias - a.dias || a.titulo.localeCompare(b.titulo, 'es'))
}
