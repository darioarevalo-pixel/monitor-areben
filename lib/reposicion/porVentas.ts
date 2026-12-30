/**
 * Reposición **según ventas** (Zattia desde el 11-oct-2026, BDI desde el 12-oct): cuánto tiene que
 * haber de cada variante en el local, qué llevar desde el depósito y qué devolver. Puro, sin DOM ni
 * red. El mínimo fijo por modelo de `core.ts` quedó sin pantalla.
 *
 * # BDI (Darío, 12-oct-2026)
 *
 * - **Mínimo 1 por variante** y **2 para los modelos de iPhone que más venden** (`umbralModelo`
 *   fundas por semana en el local, sumando todos los diseños del modelo; empezó en 10 = la línea 17),
 *   ⛔ **siempre que el diseño venda** (`ventaDisenoMin` en 60 días, sumando sus modelos): un diseño
 *   que no vende no lleva 2 aunque su modelo sea el que más vende.
 *   «Hoy no se devuelven fundas y eso es lo que más me preocupa, porque se podrían vender»: la funda
 *   guardada en el local no se vende online, la del depósito sí.
 * - **Siempre queda `reservaDeposito` (1) en el depósito**: la venta online sale de ahí.
 *   🔑 Y nunca menos que lo de los pedidos web sin armar (`reservadoPedidos`, Darío 30-nov-2026).
 * - Cuentan **sólo las ventas del local** (`ventasLocal`): el online no descuenta del local.
 * - Ni «para exhibir» ni «todo exhibido» por nombre: son de la ropa.
 *
 * # Las reglas (Darío, 11-oct-2026 — la nota viva está en la memoria del proyecto)
 *
 * - **"Local" en Gestión Nube = lo colgado + el depósito del local.** Con 1 en Local, ese 1 es el
 *   exhibido, y descolgarlo cuesta (precio, alarma, lugar). Por eso nunca hay menos de 1 exhibida +
 *   1 de reserva. Si vende, la reserva cubre `coberturaDias` de venta.
 * - **Va y viene.** Lo que está por encima del objetivo vuelve al depósito: la falta de este camino
 *   es lo que llenó el local. Primero lo que no vendió nada; tope diario, porque armar el carro es
 *   lo lento (la limpieza grande inicial se hace aparte, con el escaneo).
 * - **Se repone todos los días, de a una si hace falta** (`loteMin` 1, decidido el 11-oct: «al ser
 *   una estructura chica sirve»). Con `loteMin` > 1, sólo se pide cuando faltan al menos esos, o
 *   cuando en el local quedó sólo la exhibida.
 * - **El mínimo depende de lo que vende**: 2 (1 exhibida + 1 de reserva) para lo que vende menos de
 *   1 por semana; 3 para lo que vende más; y lo que vende mucho, la reserva de `coberturaDias`.
 * - **Lo que va a un local en 0 sale marcado para exhibir**: la primera se prepara con alarma y las
 *   dos etiquetas (precio y formas de pago) antes de mandarla.
 * - **"Todo exhibido"** (OUTLET «SIN CAMBIO», ACCESORIOS) no entra en ninguna de las dos listas.
 * - **Lo nuevo no se juzga** hasta tener `diasNuevo` de vida: no se devuelve, y el ritmo se mide
 *   sobre los días que lleva vivo y no sobre toda la ventana.
 */

import { enPreparacion } from './enPreparacion'
import { cmpRecorrido } from './orden'
import { tipoBdi as tipoBdiJs } from './tipo-bdi.core.js'
import type { RepoCfg, RepoItem } from './tipos'

/**
 * `online` = **Exclusivo online** (Bruno, 1-nov-2026): se decidió que no se exhibe en el local, pero se vende
 * por la tienda. El objetivo en el local es 0: sólo se lleva lo vendido (el negativo) y lo que quede vuelve.
 */
export type Modo = 'ventas' | 'exhibido' | 'fija' | 'online'

/** Una marca puesta a mano (por categoría o por producto). `hasta` vencido = no existe. */
export type MarcaModo = { modo: Modo; n?: number; hasta?: string; motivo?: string; /** «Cantidad fija» por talle (Darío, 7-dic-2026: bikinis S 4 · M 4 · L 2). El talle que no está usa `n`. */ porTalle?: Record<string, number> }

/** El talle de una variante para «Cantidad fija» por talle: «S», «M», «L»… o, si no es uno de esos, el talle entero. */
export function claveTalle(size: string): string {
  const m = String(size || '').toUpperCase().match(/\b(XXXL|XXL|XXS|XL|XS|S|M|L)\b/)
  return m ? m[1] : String(size || '').trim().toUpperCase()
}

export type CfgVentas = {
  /** Piso por variante en el local (exhibida + reserva) para lo que vende `umbralSemana` o más. */
  minimo: number
  /** Piso para lo que vende menos de `umbralSemana` por semana (1 exhibida + 1 de reserva). */
  minimoBajo: number
  /** Unidades por semana desde las que una variante «vende» y lleva el `minimo` alto. */
  umbralSemana: number
  /** Días de venta que cubre la reserva. */
  coberturaDias: number
  /** Días de ventas que se miran. */
  ventanaDias: number
  /** No se pide al depósito menos que esto, salvo que en el local quede sólo la exhibida. */
  loteMin: number
  /** Prendas por día en la lista de devolución. */
  topeDevolucion: number
  /** Antes de esta edad (días) un producto no se devuelve. */
  diasNuevo: number
  /**
   * Piso para las fundas de los modelos de iPhone que más venden (BDI). 0 = no hay piso por modelo
   * (Zattia). Un modelo «vende» con `umbralModelo` fundas o más por semana, sumando sus diseños.
   */
  minimoModelo: number
  umbralModelo: number
  /**
   * Y el DISEÑO tiene que vender: el piso del modelo vale sólo si el producto (sumando todos sus
   * modelos) vendió esto o más en la ventana. Darío, 12-oct-2026: «FLUX CASE no vende nada de nada y
   * pide 2» — el modelo vendía, el diseño no.
   */
  ventaDisenoMin: number
  /** Unidades que siempre quedan en el depósito (BDI: la venta online sale de ahí). */
  reservaDeposito: number
  /**
   * BDI, vidrios templados que venden: se llevan **por caja** (10), no de a 1 o 2 (Darío, 12-oct-2026:
   * «una locura»). Se pide cuando en el local quedan `diasPedidoTemplado` días de venta o menos. 0 o 1
   * = sin caja (la regla común).
   */
  cajaTemplado: number
  diasPedidoTemplado: number
  /**
   * Desde cuántos vidrios por semana se lleva por caja. Debajo, de a 1 como las fundas: uno que vende
   * 1 por mes no puede recibir una caja de 10 (Darío, 12-oct-2026). Con 2, la caja dura 5 semanas o menos.
   */
  umbralCaja: number
  /** Piso de los vidrios (BDI): son baratos y «lo peor sería no tener» (Darío, 12-oct-2026). 0 = sin piso propio. */
  minimoTemplado: number
  /**
   * BDI, accesorios que venden `umbralAccesorio` o más por semana: en el local, lo que se vende en
   * `diasAccesorio` días (Darío, 12-oct-2026: «vamos a ir agregando más accesorios y gadgets, es
   * esencial que de todo haya la cantidad justa»). Sale solo de las ventas: un gadget nuevo entra solo.
   */
  umbralAccesorio: number
  diasAccesorio: number
  modosCat: Record<string, MarcaModo>
  modosProd: Record<string, MarcaModo>
  /**
   * Productos que van SIN etiqueta de precio y con alarma en TODAS las unidades (Darío, 12-oct-2026:
   * las bikinis en la caja «todo a $5.000», todo exhibido). No cambia cuánto se lleva: sólo el aviso
   * a Lorena al escanear. `hasta` vencido = no existe.
   * 🩱 `exhibe` (Bruno 30-nov, las bikinis nuevas): igual, pero con el local en 0 la PRIMERA va «para exhibir» (alarma +
   * etiquetas), como cualquier prenda; las demás, con alarma y sin precio. Sólo el talle S (Lorena, 21-dic): `exhibeTalle`.
   */
  sinPrecio: Record<string, { hasta?: string; exhibe?: boolean }>
  /**
   * Devolución: si el producto vuelve en su bolsa con la etiqueta de 10 × 15 (`true`) o suelto en el
   * carro (`false`). Lo elige Darío o Bruno al confirmar y queda recordado; sin elegir, decide el
   * nombre (`bolsaPorDefecto`: jeans, shorts y bermudas van sueltos — Darío, 15-oct-2026).
   */
  bolsaProd: Record<string, boolean>
}

/**
 * Lo decidido con Darío y su socio el 11-oct-2026, medido con las ventas reales: mínimo 2 para lo
 * que vende menos de 1 por semana y 3 para lo que vende más (2.055 u en el local contra 2.507 con 3
 * parejo, y 29 variantes en riesgo contra 91 con 2 parejo); se repone todos los días, así que la
 * reserva cubre 2 días y se trae de a 1.
 */
export const CFG_VENTAS_DEFAULT: CfgVentas = {
  minimo: 3,
  minimoBajo: 2,
  umbralSemana: 1,
  coberturaDias: 2,
  ventanaDias: 60,
  loteMin: 1,
  topeDevolucion: 30,
  diasNuevo: 21,
  minimoModelo: 0,
  umbralModelo: 0,
  ventaDisenoMin: 0,
  cajaTemplado: 0,
  diasPedidoTemplado: 3,
  umbralCaja: 2,
  minimoTemplado: 0,
  umbralAccesorio: 0,
  diasAccesorio: 7,
  reservaDeposito: 0,
  modosCat: {},
  modosProd: {},
  sinPrecio: {},
  bolsaProd: {},
}

/**
 * BDI (Darío, 12-oct-2026), medido con 60 días de ventas del local: de 1.834 variantes con stock,
 * 1.330 no vendieron ninguna en el local. Con mínimo 1 y 2 para la línea 17, el primer día hay unas
 * 1.100 fundas para devolver y ~150 para llevar. Devolución de a 100 por día; se repone de lunes a
 * viernes, todos los días.
 */
export const CFG_VENTAS_BDI: CfgVentas = {
  ...CFG_VENTAS_DEFAULT,
  minimo: 2,
  minimoBajo: 1,
  topeDevolucion: 100,
  minimoModelo: 2,
  umbralModelo: 10,
  ventaDisenoMin: 4,
  reservaDeposito: 1,
  cajaTemplado: 10,
  // Una semana (Darío, 12-oct-2026: «sino me pierdo ventas»): una regla que se entiende sola y cubre
  // el fin de semana sin reposición con margen.
  diasPedidoTemplado: 7,
  umbralCaja: 2,
  minimoTemplado: 2,
  umbralAccesorio: 2,
  diasAccesorio: 7,
}

/** Las líneas que reponen: las dos de Zattia (`ventas` / `ventasStunned`) y BDI (`ventas` de su propia config). */
export type LineaZ = 'zattia' | 'stunned' | 'bdi'
export const CAMPO_LINEA: Record<LineaZ, 'ventas' | 'ventasStunned'> = { zattia: 'ventas', stunned: 'ventasStunned', bdi: 'ventas' }

/** La config de ventas de una línea con los defaults rellenos (lo guardado puede ser de una versión anterior). */
export function cfgVentas(cfg: RepoCfg, linea: LineaZ = 'zattia'): CfgVentas {
  const v = cfg[CAMPO_LINEA[linea]] || {}
  const base = linea === 'bdi' ? CFG_VENTAS_BDI : CFG_VENTAS_DEFAULT
  return { ...base, ...v, modosCat: { ...(v.modosCat || {}) }, modosProd: { ...(v.modosProd || {}) }, sinPrecio: { ...(v.sinPrecio || {}) }, bolsaProd: { ...(v.bolsaProd || {}) } }
}

export type TipoBdi = 'funda' | 'templado' | 'accesorio'

/** Funda, vidrio o accesorio: la regla vive en `tipo-bdi.core.js` (la usan también los scripts). */
export const tipoBdi = tipoBdiJs as (it: Pick<RepoItem, 'name' | 'sku'>) => TipoBdi

/**
 * Las fundas con modelo de iPhone en el talle. Los templados también dicen «iPhone 17 Pro»: si
 * sumaran al modelo, el 15 pasaba el umbral por los vidrios.
 */
export function esFundaDeModelo(it: Pick<RepoItem, 'name' | 'modelo' | 'sku'>): boolean {
  return !!it.modelo && tipoBdi(it) === 'funda'
}

/** Unidades vendidas de cada producto en la ventana, sumando todos sus modelos. */
export function ventaPorDiseno(inv: RepoItem[]): Record<string, number> {
  const out: Record<string, number> = {}
  for (const it of inv) out[String(it.pid)] = (out[String(it.pid)] || 0) + (it.vv || 0)
  return out
}

/** Fundas vendidas por semana de cada modelo de iPhone, sumando todos sus diseños. */
export function ventaPorModelo(inv: RepoItem[], ventanaDias: number): Record<string, number> {
  const out: Record<string, number> = {}
  for (const it of inv) {
    if (!esFundaDeModelo(it)) continue
    out[it.modelo!] = (out[it.modelo!] || 0) + (it.vv || 0)
  }
  for (const k of Object.keys(out)) out[k] = r1((out[k] / Math.max(1, ventanaDias)) * 7)
  return out
}

/**
 * Reglas por nombre: el OUTLET y los accesorios no tienen categoría cargada en Gestión Nube, pero el
 * nombre los delata. Sirve para arrancar; una marca por producto le gana.
 */
export const REGLAS_NOMBRE: { re: RegExp; motivo: string }[] = [
  { re: /SIN CAMBIO/i, motivo: 'OUTLET (sin cambio)' },
  { re: /^\s*ACCESORIO/i, motivo: 'Accesorio' },
]

/**
 * BDI: el HIDROGEL se vende sólo en el local y cuando se compra va DIRECTO al local (Darío,
 * 12-oct-2026): no pasa por el depósito, así que no se repone ni se devuelve.
 */
export const REGLAS_NOMBRE_BDI: { re: RegExp; motivo: string }[] = [{ re: /HIDROGEL/i, motivo: 'Hidrogel: va directo al local' }]

/**
 * Los vidrios que vienen en CAJA CERRADA de 10: el 9D Premium y el 9D Antiespía Premium (Darío,
 * 12-oct-2026). El 9D común se está por discontinuar y los automáticos / con colocador no vienen así.
 */
export const VIENE_EN_CAJA = /9D.*PREMIUM/i

const vigente = (m: MarcaModo | undefined, hoy: string): m is MarcaModo => !!m && (!m.hasta || m.hasta >= hoy)

export type ModoResuelto = { modo: Modo; n?: number; porTalle?: Record<string, number>; origen: 'producto' | 'nombre' | 'categoría' | 'normal'; motivo: string }

/** Qué regla manda para esta variante: producto > nombre > categoría > según ventas. Las reglas por nombre son de Zattia. */
export function modoDe(it: Pick<RepoItem, 'pid' | 'name' | 'cat'>, cv: CfgVentas, hoy: string, porNombre = true): ModoResuelto {
  const p = cv.modosProd[String(it.pid)]
  if (vigente(p, hoy)) return { modo: p.modo, n: p.n, porTalle: p.porTalle, origen: 'producto', motivo: p.motivo || 'marcado a mano' }
  const regla = (porNombre ? REGLAS_NOMBRE : REGLAS_NOMBRE_BDI).find((r) => r.re.test(it.name || ''))
  if (regla) return { modo: 'exhibido', origen: 'nombre', motivo: regla.motivo }
  const c = cv.modosCat[it.cat]
  if (vigente(c, hoy)) return { modo: c.modo, n: c.n, porTalle: c.porTalle, origen: 'categoría', motivo: c.motivo || it.cat }
  return { modo: 'ventas', origen: 'normal', motivo: 'según ventas' }
}

export type Decision = {
  modo: ModoResuelto
  /** Unidades vendidas en la ventana (local + Tienda Nube). */
  vendidas: number
  /** Días sobre los que se midió (la ventana, o menos si el producto es nuevo). */
  dias: number
  /** Venta por semana, redondeada a un decimal: la mayor entre la de 7 días y la de la ventana. */
  porSemana: number
  /** La venta por semana salió de los últimos 7 días (algo que se disparó), no de la ventana larga. */
  pico: boolean
  /** Va a un local en 0: la primera hay que dejarla lista para exhibir (alarma + precio + formas de pago). */
  exhibir: boolean
  /** Sin etiqueta de precio: cada unidad que va al local sale con alarma, ninguna con etiquetas. */
  soloAlarma: boolean
  /** BDI, vidrios: se lleva por caja de este tamaño (las cajas cerradas no tienen etiqueta). */
  caja?: number
  nuevo: boolean
  /** Cuánto tiene que haber en el local. `null` = todo exhibido (no aplica). */
  objetivo: number | null
  llevar: number
  devolver: number
  /** En pocas palabras, por qué. Va a la pantalla y al papel. */
  porque: string
}

const r1 = (n: number) => Math.round(n * 10) / 10

/**
 * La decisión para una variante.
 *
 * `vendidas` = ventas de la variante en `cv.ventanaDias` (local + Tienda Nube). `diasVivo` del
 * producto, si se sabe, achica el denominador de lo nuevo.
 */
export type Contexto = {
  /** BDI: sin reglas por nombre ni «para exhibir», y la reserva redondea (ver abajo). */
  bdi?: boolean
  /** Fundas por semana de cada modelo (`ventaPorModelo`), para el piso por modelo. */
  ventaModelo?: Record<string, number>
  /** Unidades vendidas de cada producto (todos sus modelos) en la ventana (`ventaPorDiseno`). */
  ventaDiseno?: Record<string, number>
}

export function decidir(it: RepoItem, cfg: RepoCfg, cv: CfgVentas, hoy: string, ctx: Contexto = {}): Decision {
  const bdi = !!ctx.bdi
  const modo = modoDe(it, cv, hoy, !bdi)
  // Lo que queda en el depósito: la reserva fija para la venta online o, si es más, lo de los pedidos web sin armar.
  const enPedidos = Math.max(0, it.reservadoPedidos ?? 0)
  const guardar = Math.max(cv.reservaDeposito, enPedidos)
  const vendidas = it.vv || 0
  const vivo = it.diasVivo ?? null
  const dias = Math.max(1, vivo != null ? Math.min(cv.ventanaDias, vivo) : cv.ventanaDias)
  const nuevo = vivo != null && vivo < cv.diasNuevo
  // Sube rápido y baja despacio: manda la mayor entre la última semana y la ventana larga. Una
  // semana floja no devuelve al depósito lo que se vende; algo que se disparó recibe reserva ya.
  const porDiaLargo = vendidas / dias
  const porDiaCorto = (it.s7 || 0) / Math.min(7, dias)
  let pico = false
  const porDia = Math.max(porDiaLargo, porDiaCorto)
  const porSemana = r1(porDia * 7)
  const sp = cv.sinPrecio[String(it.pid)]
  const soloAlarma = !!sp && (!sp.hasta || sp.hasta >= hoy)
  const base = { modo, vendidas, dias, porSemana, nuevo, exhibir: false, soloAlarma: false }

  if (modo.modo === 'exhibido') {
    return { ...base, pico, objetivo: null, llevar: 0, devolver: 0, porque: `Todo exhibido (${modo.motivo})` }
  }

  if (modo.modo === 'online') {
    // ⛔ Sin «para exhibir» ni alarma: lo que viene va a un pedido. Sus ventas no cuentan, y apagado no lo frena.
    const llevarOnline = it.local < 0 ? Math.min(-it.local, Math.max(0, it.deposito - guardar)) : 0
    return { ...base, pico, objetivo: 0, llevar: llevarOnline, devolver: Math.max(0, it.local), porque: 'Exclusivo online' }
  }

  let objetivo: number
  let porque: string
  if (modo.modo === 'fija') {
    const delTalle = modo.porTalle?.[claveTalle(it.size)]
    objetivo = Math.max(0, delTalle ?? modo.n ?? cv.minimo)
    porque = 'Cantidad fija'
  } else {
    // Si «vende» o «vende poco» se decide con la ventana larga: una sola venta en la semana no
    // puede cambiarle el piso a una variante. La última semana sólo sube la reserva de lo que se
    // disparó (y ahí sí es `pico`).
    let piso = porDiaLargo * 7 >= cv.umbralSemana ? cv.minimo : cv.minimoBajo
    // El piso del modelo (BDI): las fundas de los modelos que más venden llevan `minimoModelo`.
    const ventaMod = esFundaDeModelo(it) ? ctx.ventaModelo?.[it.modelo!] : undefined
    // Un diseño NUEVO no tiene ventas todavía: en un modelo de venta alta arranca con el piso del modelo
    // (Darío, 12-oct-2026: un lanzamiento del 17 Pro no puede entrar al local con 1 sola). Pasados
    // `diasNuevo` días se lo mide como a todos.
    const nuevoDiseno = it.diasVivo != null && it.diasVivo < cv.diasNuevo
    const disenoVende = nuevoDiseno || (ctx.ventaDiseno?.[String(it.pid)] ?? 0) >= cv.ventaDisenoMin
    const modeloAlto = cv.minimoModelo > 0 && ventaMod != null && ventaMod >= cv.umbralModelo && disenoVende && cv.minimoModelo > piso
    if (modeloAlto) piso = cv.minimoModelo
    if (bdi && cv.minimoTemplado > piso && tipoBdi(it) === 'templado') piso = cv.minimoTemplado
    // Accesorio con variantes (BDI): si el PRODUCTO, sumando sus variantes, vende `umbralAccesorio` o
    // más por semana, cada variante lleva `minimo` (2). Darío, 12-oct-2026, con la funda para cargador:
    // 4,2 por semana entre 5 diseños, ninguno llegaba solo a 1 por semana.
    const prodSemana = ((ctx.ventaDiseno?.[String(it.pid)] ?? 0) / Math.max(1, cv.ventanaDias)) * 7
    const productoVende = bdi && cv.umbralAccesorio > 0 && prodSemana >= cv.umbralAccesorio && cv.minimo > piso && tipoBdi(it) === 'accesorio'
    if (productoVende) piso = cv.minimo
    // 🔑 En BDI la reserva REDONDEA y no sube al entero siguiente: con mínimo 1, `ceil` le daba 2 a
    // cualquier funda que vendió una sola vez en 60 días (~500 variantes), y se repone todos los
    // días. En Zattia el piso ya es 2 o 3, y `ceil` es lo que se midió el 11-oct: no se toca.
    const redondear = bdi ? Math.round : Math.ceil
    const resLargo = redondear(porDiaLargo * cv.coberturaDias)
    const resCorto = redondear(porDiaCorto * cv.coberturaDias)
    const reserva = Math.max(piso - 1, resLargo, resCorto)
    objetivo = 1 + reserva
    pico = resCorto > Math.max(piso - 1, resLargo)
    // Accesorio que vende (BDI): que alcance una semana en el local.
    let semanaAccesorio = false
    if (bdi && cv.umbralAccesorio > 0 && porDia * 7 >= cv.umbralAccesorio && tipoBdi(it) === 'accesorio') {
      const semana = Math.ceil(porDia * cv.diasAccesorio)
      if (semana > objetivo) {
        objetivo = semana
        semanaAccesorio = true
      }
    }
    // El motivo dice sólo lo que las columnas no dicen (Darío, 12-oct: «muy repetitivo»): la venta
    // semanal y el stock ideal ya están al lado. El caso normal (el mínimo) va vacío.
    porque = semanaAccesorio
      ? `Lo que se vende en ${cv.diasAccesorio} días`
      : pico
      ? `Pico de venta: ${it.s7} esta semana`
      : objetivo > piso
        ? 'Reserva por ventas'
        : productoVende
          ? `El producto vende ${r1(prodSemana).toLocaleString('es-AR')} por semana`
        : modeloAlto
          ? `Modelo de venta alta (${it.modelo}: ${ventaMod!.toLocaleString('es-AR')} por semana)`
          : vendidas === 0
            ? `Sin ventas en ${dias} días`
            : ''
  }
  // ⛔ Los «topes por producto» de la pantalla vieja NO se aplican acá (Darío, 11-oct-2026: «con
  // estos cambios queda completamente anticuado»): se pusieron para el mínimo fijo por categoría y
  // pisaban a las ventas (las bikinis en 4 aunque vendieran 6 por semana). Siguen guardados porque
  // BDI los usa. Para un número a mano en Zattia está «cantidad fija». Los apagados sí se respetan.

  // «En preparación» (BDI, 6-dic-2026): se está etiquetando, ⛔ va al local. Frena sólo el «llevar», como los apagados.
  const apagado = cfg.apagados.map(String).includes(String(it.pid)) || enPreparacion(cfg, it.pid)
  // Lo que se puede sacar del depósito sin tocar la reserva para la venta online ni lo de los pedidos sin armar (BDI).
  const disponible = Math.max(0, it.deposito - guardar)
  // Cuánto frenaron los pedidos: lo que se habría llevado con la reserva fija sola.
  const sinPedidos = Math.max(0, it.deposito - cv.reservaDeposito)

  // 🔑 BDI, vidrios que venden: POR CAJA. «Cuándo pedir» (quedan `diasPedidoTemplado` días de venta)
  // separado de «cuánto traer» (cajas enteras). Con la regla común salían de a 1 o 2 por día y el del
  // 17 Pro igual se quedaba sin stock. No se devuelve mientras no pase de lo que deja una caja.
  if (bdi && cv.cajaTemplado > 1 && modo.modo === 'ventas' && tipoBdi(it) === 'templado' && VIENE_EN_CAJA.test(it.name || '') && porDia * 7 >= cv.umbralCaja) {
    const punto = Math.max(objetivo, Math.ceil(porDia * cv.diasPedidoTemplado))
    const tope = punto + cv.cajaTemplado
    let llevarT = 0
    if (!apagado && it.local <= punto && disponible > 0) {
      const cajas = Math.ceil((punto + 1 - it.local) / cv.cajaTemplado)
      // Si en el depósito no hay una caja entera, se lleva lo que hay.
      llevarT = Math.min(cajas * cv.cajaTemplado, disponible)
    }
    const devolverT = !nuevo && it.local > tope ? it.local - tope : 0
    const porqueT = `Caja de ${cv.cajaTemplado}: se pide con ${punto} o menos en el local`
    return { ...base, porSemana: r1(porDia * 7), pico, objetivo: tope, llevar: llevarT, devolver: devolverT, porque: porqueT, exhibir: false, caja: cv.cajaTemplado }
  }

  const falta = objetivo - it.local
  let llevar = 0
  if (!apagado && falta > 0 && disponible > 0) {
    // Con `loteMin` > 1 no se camina el depósito por una sola, salvo que quede sólo la exhibida.
    if (falta >= cv.loteMin || it.local <= 1) llevar = Math.min(falta, disponible)
  }
  // Apagado no quiere decir que no se vende: con el Depósito en Tienda Nube (1-nov-2026) una venta online
  // deja el Local en negativo, y ese negativo es lo único que se lleva. BDI no entra: sus apagados son otra cosa.
  if (apagado && !bdi && it.local < 0 && disponible > 0) llevar = Math.min(-it.local, disponible)
  if (!apagado && falta > 0 && enPedidos > 0 && Math.min(falta, sinPedidos) > llevar) {
    porque = [porque, `${enPedidos} en pedidos web sin preparar`].filter(Boolean).join(' · ')
  }
  const devolver = !nuevo && it.local > objetivo ? it.local - objetivo : 0
  if (nuevo && it.local > objetivo) porque = [porque, 'Producto nuevo: no se devuelve'].filter(Boolean).join(' · ')
  // La columna «Vende x sem.» muestra el ritmo que decidió: el de la semana si se disparó, si no el largo.
  const ritmoSemana = r1((pico ? porDiaCorto : porDiaLargo) * 7)
  return { ...base, porSemana: ritmoSemana, pico, objetivo, llevar, devolver, porque, exhibir: !bdi && (!soloAlarma || (!!sp?.exhibe && exhibeTalle(it.size))) && llevar > 0 && it.local <= 0, soloAlarma: soloAlarma && llevar > 0 }
}

/**
 * De las bikinis con «Exhibir con etiquetas» se exhibe SÓLO el talle S (reporte #549ab407 de Lorena, 21-dic-2026; Bruno 26-nov: «todo
 * talle S, 1u de todo»). M y L van con alarma y sin precio. Un talle que ⛔ es de letra se exhibe como siempre.
 */
export function exhibeTalle(size: string | null | undefined): boolean {
  const t = String(size ?? '').trim().toUpperCase()
  return t === 'S' || !/^(X*S|M|X*L)$/.test(t)
}

export type FilaVentas = { it: RepoItem; d: Decision }

/**
 * Lo que falta en el Local para un cambio con envío se lleva SIEMPRE (Bruno 18-dic: «descuenta de local, pero si falta para cumplir repone»):
 * también de un «todo exhibido», y aunque sea la última del depósito (la reserva es para la venta online, y ésta ya está vendida).
 */
function conLoDeCambios(it: RepoItem, d: Decision): Decision {
  const faltan = Math.min(it.deCambios ?? 0, Math.max(0, -it.local), Math.max(0, it.deposito))
  return faltan > d.llevar ? { ...d, llevar: faltan, devolver: 0 } : d
}

/** Todas las decisiones, una por variante con stock, con la config de la línea. */
export function decidirTodo(inv: RepoItem[], cfg: RepoCfg, hoy: string, linea: LineaZ = 'zattia'): FilaVentas[] {
  const cv = cfgVentas(cfg, linea)
  const bdi = linea === 'bdi'
  const ctx: Contexto = cv.minimoModelo > 0 ? { bdi, ventaModelo: ventaPorModelo(inv, cv.ventanaDias), ventaDiseno: ventaPorDiseno(inv) } : { bdi }
  return inv.filter((it) => it.local > 0 || it.deposito > 0).map((it) => ({ it, d: conLoDeCambios(it, decidir(it, cfg, cv, hoy, ctx)) }))
}

/**
 * Lo que va del depósito al local: por la posición en el depósito y, dentro, las dos piezas de cada bikini seguidas
 * (`orden.ts`, Bruno 12-dic-2026); lo demás por SKU.
 */
export function listaLlevar(filas: FilaVentas[]): FilaVentas[] {
  return filas.filter((f) => f.d.llevar > 0).sort((a, b) => cmpRecorrido(a.it, b.it) || porSku(a, b))
}

/**
 * Lo que vuelve al depósito (lista de Camila).
 *
 * Primero lo que no vendió nada, después lo que más sobra. Con `tope`, corta ahí (puede partir la
 * última variante: lo que no entra hoy sale mañana). Sin tope = la lista entera, para la limpieza.
 * Devuelve las filas con `devolverHoy` y cuánto queda pendiente para otros días.
 */
export function listaDevolver(filas: FilaVentas[], tope: number | null): { filas: (FilaVentas & { devolverHoy: number })[]; pendiente: number; total: number } {
  const cand = filas
    .filter((f) => f.d.devolver > 0)
    .sort((a, b) => (a.d.vendidas === 0 ? 0 : 1) - (b.d.vendidas === 0 ? 0 : 1) || b.d.devolver - a.d.devolver || porProductoYTalle(a, b))
  const total = cand.reduce((s, f) => s + f.d.devolver, 0)
  const out: (FilaVentas & { devolverHoy: number })[] = []
  let resto = tope == null ? Infinity : tope
  for (const f of cand) {
    if (resto <= 0) break
    const n = Math.min(f.d.devolver, resto)
    out.push({ ...f, devolverHoy: n })
    resto -= n
  }
  // En el local se recorre por SKU (RTO-0065-BE, RTO-0065-BL, RTO-0066-NG…): así lo conocen las chicas.
  out.sort(porSku)
  const hoy = out.reduce((s, f) => s + f.devolverHoy, 0)
  return { filas: out, pendiente: total - hoy, total }
}

const ORDEN_TALLE = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL']

/** Los talles (S, M, L…) de una categoría o de un producto, de chico a grande, para «Cantidad fija» por talle. Vacío si no son talles de letra. */
export function tallesDe(filas: FilaVentas[], tipo: 'modosCat' | 'modosProd', clave: string): string[] {
  const set = new Set<string>()
  for (const f of filas) if ((tipo === 'modosCat' ? f.it.cat : String(f.it.pid)) === clave) set.add(claveTalle(f.it.size))
  const talles = [...set]
  if (talles.length < 2 || talles.some((t) => !ORDEN_TALLE.includes(t))) return []
  return talles.sort((a, b) => ORDEN_TALLE.indexOf(a) - ORDEN_TALLE.indexOf(b))
}

export function talleRank(size: string): number {
  const m = String(size || '').toUpperCase().match(/\b(XXXL|XXL|XXS|XL|XS|S|M|L)\b/)
  return m ? ORDEN_TALLE.indexOf(m[1]) : 99
}

/**
 * Por SKU, con los números en orden de número (RTO-0100 después de RTO-0099). Lo que no tiene SKU va
 * al final, por nombre y talle.
 */
export function porSku(a: FilaVentas, b: FilaVentas): number {
  const sa = a.it.sku || ''
  const sb = b.it.sku || ''
  if (!sa !== !sb) return sa ? -1 : 1
  return sa.localeCompare(sb, 'es', { numeric: true, sensitivity: 'base' }) || porProductoYTalle(a, b)
}

/** Por nombre de producto y, adentro, por talle de chico a grande (no alfabético). */
export function porProductoYTalle(a: FilaVentas, b: FilaVentas): number {
  return (
    (a.it.name || '').localeCompare(b.it.name || '', 'es') ||
    talleRank(a.it.size) - talleRank(b.it.size) ||
    (a.it.size || '').localeCompare(b.it.size || '', 'es', { numeric: true })
  )
}

/** Fecha de hoy en Argentina, `YYYY-MM-DD` (para vencer las marcas con `hasta`). */
export function hoyAR(ahoraMs = Date.now()): string {
  return new Date(ahoraMs - 3 * 3600_000).toISOString().slice(0, 10)
}
