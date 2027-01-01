/**
 * Compra sugerida: las reglas, como DATO. El cálculo (`core.core.js`) ⛔ lleva adentro ni una fecha ni un proveedor.
 *
 * 🔑 Son las decisiones de Bruno sobre qué y cuánto comprar (reposicion.md, reglas 9 a 35). Cambiar una es cambiarla acá.
 * 🔑 Las claves de proveedor van normalizadas (`normal`): sin acentos y en mayúsculas.
 */

/** Cuántos días a cubrir se pueden elegir (Bruno, 25-dic-2026). El primero que se muestra es `DIAS_POR_DEFECTO`. */
export const DIAS_A_CUBRIR = [7, 15, 20]
export const DIAS_POR_DEFECTO = 15

/** La curva de talles de Zattia, para el que ⛔ tiene una propia. Medida con stock el 25-dic-2026. */
export const CURVA_GENERAL = { 34: 0.16, 36: 0.23, 38: 0.28, 40: 0.18, 42: 0.15 }

/**
 * Las reglas de un proveedor. Se editan en su ficha y se guardan en `compra_flores_reglas`; el que ⛔ tiene nada guardado usa
 * las de `INICIALES`, y si tampoco está ahí, éstas: sin Compra sugerida.
 */
export const REGLAS_VACIAS = {
  /** `con` cantidad · `sin` cantidad (⛔ repone el mismo producto: se ve lo que vendió) · `no` tiene Compra sugerida. */
  cantidad: 'no',
  /** Repone siempre: ⛔ hace falta estirar. Se cubren hasta `DIAS_SI_REPONE` días. */
  reponeSiempre: false,
  /** La propia, o `null` = la general. */
  curva: null,
  /** Mínimo por talle, en jeans. */
  minimo: 1,
  /** Variantes sin ventas para la curva: completar el mínimo en los modelos que empiezan con `modelo` (vacío = todos). */
  nuevas: [],
  /** Palabras del nombre de lo que ⛔ se le pide. */
  noSePide: [],
}
const con = (x = {}) => ({ ...REGLAS_VACIAS, cantidad: 'con', ...x })
/** Las del 25-dic-2026. Sólo hasta que se guarda otra desde la ficha: ⛔ se tocan acá. */
export const INICIALES = {
  'NATURAL IND': con(),
  PSYCHIC: con({ cantidad: 'sin', noSePide: ['FOXY', 'WAR'] }),
  ASKDENIM: con({ cantidad: 'sin' }),
  'KNIT STUDIO': con({ noSePide: ['SIENA'] }),
  'CONTAMINA BY LATTE CHIC': con({ reponeSiempre: true }),
  PLAC: con({ minimo: 2, curva: { 36: 0.17, 38: 0.26, 40: 0.32, 42: 0.25 }, nuevas: [{ nombre: '44', minimo: 3, modelo: 'MINI' }] }),
  NOX: con({ noSePide: ['SHORT CLOUD'] }),
  EFFIE: con({ noSePide: ['VESTIDO DARING'] }),
  FEI: con(),
  MAIE: con(),
}
/** El que repone siempre: hasta cuántos días se cubren, y cuánto se estira un ganador (Contamina, Bruno 29-nov). */
export const DIAS_SI_REPONE = 15
export const TOPE_SI_REPONE = 4 / 3

/**
 * Nivel de cada variante, por lo que vende en una semana normal. ⚠️ Los cortes son propuesta de la sesión de reposición:
 * Bruno aprobó que haya niveles, ⛔ confirmó cada número.
 */
export const CORTES = {
  color: { super: 2, ganador: 1.2, vendidas: 4, vendidasSiVolo: 3 },
  // En jean el nivel es del modelo y la curva reparte: cada color ya es un modelo.
  jean: { super: 4, ganador: 2.5, vendidas: 8 },
}
/** Los días que se eligen son los del básico; el ganador y el súper ganador se estiran. El súper se elige entre dos. */
export const ESTIRA = { ganador: 28 / 15, super: 35 / 15, superLargo: 45 / 15 }

/** Desde qué descuento una venta es sale (⛔ cuenta) y desde cuál es de evento. */
export const OFERTA = 0.25
export const EVENTO = 0.05

/**
 * Semanas que venden distinto: cada día pesa según cuánto vendió todo el catálogo de terceros contra la semana normal.
 * Una fecha fuerte nueva se agrega acá; sin agregarla, sus ventas se toman como demanda de todos los días.
 */
export const SEMANA_NORMAL = { desde: '2026-11-30', hasta: '2026-12-13' }
export const SEMANAS_FUERTES = [
  { desde: '2026-12-14', hasta: '2026-12-20' },
  { desde: '2026-12-21', hasta: '2026-12-24' },
]
/** Los días con el local cerrado ⛔ cuentan como días de venta. */
export const CERRADO = ['2026-12-25', '2027-01-01']

/** Lo que ⛔ se le pide a NINGÚN proveedor, aunque venda. Lo de uno solo va en su ficha. */
export const NO_SE_PIDE = [
  'JEAN', // verano: se vuelve a mirar en otoño
  'ACCESORIO', 'FLUTTER', 'MYA', 'ORLA', 'CORSET',
]
