/**
 * Qué le toca hoy a una persona: lo que cae, lo que quedó debiendo y lo que se hizo tarde. Salió de `lib/agenda/index.ts` el
 * 30-dic-2026, tal cual, porque también lo usa el servidor (`lib/mcp/ver-operacion.core.js`) y `api/` ⛔ puede importar TypeScript.
 * La cara tipada sigue siendo `lib/agenda/index.ts`.
 */
import { sumarDias } from '../calendario/fechas.core.js'
import { aplicaEn } from './reglas.core.js'

export function vaEl(item, fecha) {
  return item.activo && !item.plantilla && aplicaEn(item.regla, fecha)
}

/** El tilde de este ítem en este día, o `null` si nadie lo marcó. La ausencia ES "no está hecho". */
export function hechoDe(hechos, itemId, fecha) {
  return hechos.find((h) => h.itemId === itemId && h.fecha === fecha) ?? null
}

/**
 * Hasta dónde mira hacia atrás el arrastre.
 *
 * 🔴 **No es una preferencia: es el techo del dato.** Más atrás de lo que el GET manda, el navegador
 * **no puede saber si la ocurrencia se tildó**, y mirar más lejos que eso sería inventar un
 * pendiente sobre una ausencia de datos: la peor clase de rojo, el que no se puede apagar.
 *
 * ⚠️ Por eso este número **no se toca solo**: es el espejo del tramo profundo del GET
 * (`api/_agenda.js`), que manda el acuse viejo de los ítems que arrastran. Los dos lados o ninguno.
 */
/** Espejo de `DIAS_ARRASTRE` (`lib/agenda/tipos.ts`); lo cuida `tests/mcp-ver-operacion.test.ts`. */
export const VENTANA_ARRASTRE = 120

/**
 * Cuántos días puede deberse este ítem: su tope, acotado por el techo del dato.
 *
 * `arrastraDias` en `null` o ausente es **sin tope**, que es lo que tienen las reuniones y los
 * clones del ingreso: quedan hasta que alguien los tilde. Un tope más largo que la ventana no
 * agranda nada — lo que el GET no mandó no se puede mirar igual.
 */
export function topeArrastre(item) {
  const tope = item.arrastraDias
  if (typeof tope !== 'number' || !Number.isFinite(tope) || tope < 0) return VENTANA_ARRASTRE
  return Math.min(tope, VENTANA_ARRASTRE)
}

/** El día del último tilde de este ítem, mirando hasta `hasta` inclusive. `null` si nunca se tildó. */
function ultimoTilde(hechos, itemId, hasta) {
  /** @type {string | null} */
  let ultimo = null
  for (const h of hechos) {
    if (h.itemId !== itemId || h.fecha > hasta) continue
    if (!ultimo || h.fecha > ultimo) ultimo = h.fecha
  }
  return ultimo
}

/**
 * El día en que el ítem cayó por última vez, mirando desde `hasta` hacia atrás.
 *
 * 🔑 **Es adónde va el tilde de un pendiente que arrastra**, y por eso no puede ser "hoy" a secas:
 * `api/_agenda.js` rechaza un tilde en un día en que la regla no corre, y con razón. La reunión de
 * los martes que se hace el jueves se asienta en **el martes**, que es la ocurrencia que cierra.
 */
export function ultimaOcurrencia(item, hasta) {
  const piso = item.creado ? item.creado.slice(0, 10) : null
  for (let i = 0; i <= VENTANA_ARRASTRE; i++) {
    const f = sumarDias(hasta, -i)
    if (piso && f < piso) return null
    if (aplicaEn(item.regla, f)) return f
  }
  return null
}

/**
 * La ocurrencia más vieja que quedó sin hacer y **sigue debiéndose** hoy, o `null`.
 *
 * Sólo para los ítems con `arrastra`. Tres cosas que no se deducen del nombre:
 *
 * 1. 🔑 **El arrastre se corta con el último tilde.** Todo lo anterior a ese día está cerrado, aunque
 *    tuviera ocurrencias sin tildar: son la misma reunión, no cuatro. Es lo que hace que **tildar
 *    una vez cierre las cuatro semanas** — si cada ocurrencia se cerrara sola, cuatro semanas sin
 *    hacerla pedirían cuatro tildes y el renglón reaparecería tres veces.
 * 2. **Nada anterior al día en que se cargó el ítem**: una rutina cargada hoy no viene debiendo de
 *    antes. Mismo criterio que `cumplimiento()`.
 * 3. **Un ítem apagado no arrastra.** Apagarlo dice "ya no va", y lo que ya no va no se debe.
 * 4. **El tope del ítem manda sobre los tres anteriores** (`arrastraDias`): pasado el tope, la
 *    ocurrencia deja de deberse aunque nadie la haya tildado. Es lo que separa una reunión —que es
 *    la misma dentro de tres semanas— de una pasada rutinaria, que al tercer día ya no se hace.
 */
export function ocurrenciaAbierta(item, hechos, hasta) {
  if (!item.arrastra || !item.activo || item.plantilla) return null
  const corte = ultimoTilde(hechos, item.id, hasta)
  const piso = item.creado ? item.creado.slice(0, 10) : null
  const tope = topeArrastre(item)
  /** @type {string | null} */
  let abierta = null
  for (let i = 0; i <= tope; i++) {
    const f = sumarDias(hasta, -i)
    if (corte && f <= corte) break
    if (piso && f < piso) break
    if (aplicaEn(item.regla, f)) abierta = f
  }
  return abierta
}

/**
 * Los pendientes de una persona en un día, con su acuse.
 *
 * 🔑 **Es LA función: la usan la pestaña Hoy, el bloque de Inicio y el número del menú.** Si el badge
 * contara con un criterio propio, mostraría un 1 que no se corresponde con ninguna fila de ninguna
 * pantalla, y el número que no se puede apagar se vuelve invisible en una semana.
 *
 * Sólo lo que es `paraMi`: el destino ya se filtró en el servidor, pero quien carga recibe todos los
 * ítems para administrarlos y no le corresponde tildar los ajenos.
 *
 * 🔑 **Acá, y sólo acá, se resuelve el arrastre.** Un ítem con `arrastra` cae hoy también si quedó
 * debiendo de antes, y en ese caso **es UNA fila, no una por semana**: dos ocurrencias abiertas
 * colapsan en la más vieja, que es la que el renglón nombra. `opts.arrastre = false` lo apaga, y lo
 * usa la grilla del Mes, que muestra lo programado y no la deuda.
 */
export function pendientesDe(items, hechos, fecha, opts = {}) {
  const { marca, arrastre = true } = opts
  return items
    .filter((i) => i.clase === 'pendiente' && i.paraMi)
    .filter((i) => !marca || i.marcas.length === 0 || i.marcas.includes(marca))
    .sort((a, b) => a.titulo.localeCompare(b.titulo, 'es'))
    .map((item) => {
      const abierta = arrastre ? ocurrenciaAbierta(item, hechos, fecha) : null
      // Con algo abierto, el tilde va a la última vez que cayó —la que el handler acepta— y cierra
      // todo lo que venía atrás. Sin nada abierto, esto es el pendiente de siempre: el de hoy.
      const dia = abierta ? ultimaOcurrencia(item, fecha) : (vaEl(item, fecha) ? fecha : null)
      if (!dia) {
        // 🔑 **Lo atrasado que se hizo HOY sigue en el día de hoy, hecho** (Darío, 26-oct-2026: «le
        // asigné a Lorena una tarea que ella tildó, y no la veo como finalizada»). El tilde queda en
        // su ocurrencia —el 23, la que cierra—, así que al tildarla dejaba de deberse y desaparecía
        // de la pantalla en el mismo momento. Se rescata por la HORA del tilde, en Argentina.
        if (!arrastre || !item.arrastra) return null
        const tarde = hechos.find((h) => h.itemId === item.id && h.fecha < fecha && !!h.hechoAt && diaArgentina(h.hechoAt) === fecha)
        return tarde ? { item, hecho: tarde, fecha: tarde.fecha, desde: tarde.fecha } : null
      }
      return {
        item,
        hecho: hechoDe(hechos, item.id, dia),
        fecha: dia,
        desde: abierta && abierta !== fecha ? abierta : null,
      }
    })
    .filter((p) => p !== null)
}

/** El día, en Argentina, de un momento guardado en UTC (el `hecho_at` del tilde). */
export function diaArgentina(isoUtc) {
  return new Date(Date.parse(isoUtc) - 3 * 3600_000).toISOString().slice(0, 10)
}
