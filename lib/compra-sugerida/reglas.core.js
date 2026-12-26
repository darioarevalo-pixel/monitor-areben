/**
 * Compra sugerida: las reglas, como DATO. El cálculo (`core.core.js`) ⛔ lleva adentro ni una fecha ni un proveedor.
 *
 * 🔑 Son las decisiones de Bruno sobre qué y cuánto comprar (reposicion.md, reglas 9 a 35). Cambiar una es cambiarla acá.
 * 🔑 Las claves de proveedor van normalizadas (`normal`): sin acentos y en mayúsculas.
 */

/** Cuántos días a cubrir se pueden elegir (Bruno, 25-dic-2026). El primero que se muestra es `DIAS_POR_DEFECTO`. */
export const DIAS_A_CUBRIR = [7, 15, 20]
export const DIAS_POR_DEFECTO = 15

/** Los proveedores con Compra sugerida. */
export const PROVEEDORES = {
  'NATURAL IND': {},
  // No reponen el mismo producto: se ve lo que vendió, ⛔ una cantidad (Bruno, 25-dic).
  PSYCHIC: { sinCantidad: true },
  ASKDENIM: { sinCantidad: true },
  'KNIT STUDIO': {},
  // Repone siempre: ⛔ hace falta estirar (Bruno, 29-nov).
  'CONTAMINA BY LATTE CHIC': { diasMax: 15, topeNivel: 4 / 3 },
  // `nuevas`: una variante que todavía ⛔ existe en el ERP, con su mínimo por modelo (Bruno, 25-dic: «pediria minimo 3 de los 44»).
  PLAC: { minimoPorTalle: 2, nuevas: [{ nombre: '44', minimo: 3, tipo: 'MINI' }] },
  NOX: {},
  EFFIE: {},
  FEI: {},
  MAIE: {},
}

/** La curva de talles: la propia del proveedor si tiene ventas para medirla, y si no la general. Medidas con stock el 25-dic-2026. */
export const CURVA_GENERAL = { 34: 0.16, 36: 0.23, 38: 0.28, 40: 0.18, 42: 0.15 }
export const CURVAS = { PLAC: { 36: 0.17, 38: 0.26, 40: 0.32, 42: 0.25 } }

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
export const CERRADO = ['2026-12-25']

/** Lo que ⛔ se pide aunque venda. `que` es el nombre o una palabra del nombre; `*` = de cualquier proveedor. */
export const NO_SE_PIDE = [
  { que: 'JEAN', proveedor: '*' }, // verano: se vuelve a mirar en otoño
  { que: 'VESTIDO DARING', proveedor: 'EFFIE' },
  { que: 'SHORT CLOUD', proveedor: 'NOX' },
  { que: 'FOXY', proveedor: 'PSYCHIC' },
  { que: 'WAR', proveedor: 'PSYCHIC' },
  { que: 'ACCESORIO', proveedor: '*' },
  { que: 'FLUTTER', proveedor: '*' },
  { que: 'MYA', proveedor: '*' },
  { que: 'ORLA', proveedor: '*' },
  { que: 'CORSET', proveedor: '*' },
  { que: 'SIENA', proveedor: 'KNIT' },
]
