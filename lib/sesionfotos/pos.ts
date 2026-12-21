/**
 * Sesión de fotos con la forma del POS (Bruno, 12-dic-2026): las reglas de la pantalla. Puras: la pantalla es una proyección de
 * esto, y los casos del prototipo (`probar3.py`) son sus tests (`tests/sesionfotos-pos.test.ts`).
 *
 * Lo que se comparte con el servidor (las tandas, el destino, la referencia de cada salida) está en `pos.core.js`.
 *
 * ⛔ Solicitudes internas ⛔ usa esto: sigue con el ciclo de siempre (`core.ts`, `escaneo.ts`).
 *
 * Estados: Pendiente → Preparada → Cerrada. Cada lado: Sin preparar → «x de n» → Preparada.
 */

import { refSalida as refSalidaJs, devolucionesErpDe, enSalida as enSalidaJs, faltaRecibir as faltaRecibirJs, ladoDe as ladoDeJs, ladosConItems as ladosConItemsJs } from './pos.core.js'
import { resolverItem } from './escaneo'
import type { Cambio, ItemSolicitud, Origen, Solicitud } from './tipos'

export { devolucionesErpDe }

/** Las palabras nuevas de la pantalla, en UN solo lugar: esperan la confirmación de Darío (13-dic). Si cambia una, se cambia acá. */
export const PALABRAS = {
  pendiente: 'Pendiente',
  preparada: 'Preparada',
  cerrada: 'Cerrada',
  sinPreparar: 'Sin preparar',
  preparar: 'Preparar',
  seguirPreparando: 'Seguir preparando',
  cerrarPreparacion: 'Cerrar preparación',
  listaParaEntregar: '✓ Lista para entregar',
  salida: 'Salida',
  noEncontrado: 'No encontrado',
  verificarStock: 'Verificar stock',
  recibir: 'Recibir',
  seguirRecibiendo: 'Seguir recibiendo',
  recibido: '✓ Recibido',
  cerrarRecepcion: 'Cerrar recepción',
  recepcion: 'Recepción',
  preparacion: 'Preparación',
  sinDevolver: 'Sin devolver',
  abiertas: 'Abiertas',
  preparadas: 'Preparadas',
  cerradas: 'Cerradas',
  destino: 'Destino',
  noEstaEnLista: 'No está en esta lista',
  // Recibir varias a la vez (Bruno 17-dic, Tablero 1090): esperan a Darío.
  seleccionarVarias: 'Seleccionar varias',
  tambienEsta: 'También está en',
} as const

export const NOMBRE_LADO: Record<Origen, string> = { deposito: 'Depósito', local: 'Local' }

export type Tanda = { tanda: number; por?: string; ts?: number; items: Record<string, number>; docs: Array<{ linea: string; numero?: number; ref: string }>; gn?: string | number }
export type Lado = { cerrada: boolean; por?: string; ts?: number; salidas: Tanda[] }
export type EstadoPos = 'pendiente' | 'preparada' | 'cerrada'
export type EstadoLado = 'sin_preparar' | 'a_medias' | 'preparada'

/** Lo que agrega la forma del POS a la solicitud (todo opcional: las de antes se leen con `ladoDe`). */
export type SolicitudPos = Solicitud & {
  lados?: Partial<Record<Origen, Lado>>
  noEncontrado?: Record<string, number>
  destinos?: Record<string, Origen[]>
  /** Quién cerró la recepción (a mano o sola, cuando volvió todo). */
  recibio?: { por: string; ts: number; aMano?: boolean }
  /** Las marcas de los últimos guardados que llegaron a la base (ver `baseConfirmada`). */
  guardados?: string[]
}

export const ladoDe = (s: SolicitudPos, o: Origen): Lado => ladoDeJs(s, o) as Lado
export const ladosConItems = (s: SolicitudPos): Origen[] => ladosConItemsJs(s) as Origen[]
export const enSalida = (s: SolicitudPos, it: ItemSolicitud): number => enSalidaJs(s, it)
export const faltaRecibir = (s: SolicitudPos, it: ItemSolicitud): number => faltaRecibirJs(s, it)
export const refSalida = (id: string, deposito: string, tanda: number): string => refSalidaJs(id, deposito, tanda)

const n = (x: unknown) => Number(x) || 0
const noEnc = (s: SolicitudPos, it: ItemSolicitud) => n((s.noEncontrado || {})[it.vid])
const prep = (s: SolicitudPos, it: ItemSolicitud) => n((s.verif || {})[it.vid])
const dev = (s: SolicitudPos, it: ItemSolicitud) => n((s.devuelto || {})[it.vid])

/** Cuánto hay que preparar de un producto: lo pedido menos lo que ya se dio por no encontrado. */
export const topePrep = (s: SolicitudPos, it: ItemSolicitud): number => Math.max(0, it.qty - noEnc(s, it))

/** Unidades que faltan recibir (de los lados `vis`, o de todos). */
export function porRecibir(s: SolicitudPos, vis?: Origen[]): number {
  return (s.items || []).filter((i) => !vis || vis.includes(i.origen)).reduce((a, i) => a + faltaRecibir(s, i), 0)
}

/** ¿Algún lado tiene salida? (con salida ⛔ se elimina la solicitud). */
export function conSalida(s: SolicitudPos): boolean {
  return (['deposito', 'local'] as Origen[]).some((o) => ladoDe(s, o).salidas.length > 0) || !!(s.ventas && Object.keys(s.ventas).length)
}

/**
 * El estado de la solicitud, para Marketing y Administración. Las de antes: `devuelta` (volvió todo) es Cerrada, y `cargada`
 * (con salida) es Preparada si salieron todos los lados.
 */
export function estadoPos(s: SolicitudPos): EstadoPos {
  if (s.estado === 'cerrada' || s.estado === 'devuelta') return 'cerrada'
  const lados = ladosConItems(s)
  if (!lados.length || !lados.every((o) => ladoDe(s, o).cerrada)) return 'pendiente'
  // Cerraron todos: si no hay nada por recibir (volvió todo, o no salió nada), se cerró sola.
  return porRecibir(s) > 0 ? 'preparada' : 'cerrada'
}

/**
 * El estado que ve quien trabaja UN lado (Local o Depósito): su parte. Lo ve en Preparadas apenas cierra lo suyo, y en
 * Cerradas cuando recibió todo lo suyo. Marketing y Administración (`vis` con los dos lados) ven `estadoPos`.
 */
export function estadoPara(s: SolicitudPos, vis: Origen[]): EstadoPos {
  const total = estadoPos(s)
  if (total === 'cerrada') return 'cerrada'
  const mios = ladosConItems(s).filter((o) => vis.includes(o))
  if (!mios.length || mios.length === ladosConItems(s).length) return total
  if (!mios.every((o) => ladoDe(s, o).cerrada)) return 'pendiente'
  return porRecibir(s, mios) > 0 ? 'preparada' : 'cerrada'
}

/** El estado de un lado y su cuenta («x de n»), para la fila y la solicitud. */
export function estadoLado(s: SolicitudPos, o: Origen): { estado: EstadoLado; hecho: number; total: number } {
  const its = (s.items || []).filter((i) => i.origen === o)
  const total = its.reduce((a, i) => a + topePrep(s, i), 0)
  const hecho = its.reduce((a, i) => a + Math.min(prep(s, i), topePrep(s, i)), 0)
  if (ladoDe(s, o).cerrada) return { estado: 'preparada', hecho, total }
  // Lo que ya está en una salida (de una tanda anterior) ⛔ cuenta como «a medias»: hay que escanear lo nuevo.
  const nuevo = its.some((i) => prep(s, i) > enSalida(s, i))
  return { estado: nuevo ? 'a_medias' : 'sin_preparar', hecho, total }
}

/** Mantiene el `estado` guardado igual al derivado (la columna `estado` de la tabla se filtra por él). */
export function conEstadoPos(s: SolicitudPos): SolicitudPos {
  const e = estadoPos(s)
  return s.estado === e ? s : { ...s, estado: e }
}

const registrar = (s: SolicitudPos, c: Cambio): SolicitudPos => ({ ...s, cambios: [...(s.cambios || []), c] })

// ── Preparar ──────────────────────────────────────────────────────────────────

export type ResultadoPrep =
  | { tipo: 'no-esta'; code: string }
  | { tipo: 'ya-completo'; item: ItemSolicitud }
  | { tipo: 'ok'; item: ItemSolicitud; hecho: number; tope: number; ladoCompleto: boolean }

/**
 * Escanear al PREPARAR: sólo lo de los lados que trabaja quien escanea (`vis`) y que ⛔ cerraron. Lo de otro lado, o lo que no
 * está, es «No está en esta lista» (la pantalla roja que frena).
 */
export function escanearPrep(s: SolicitudPos, code: string, mapa: Record<string, string>, vis: Origen[]): { sol: SolicitudPos; resultado: ResultadoPrep } {
  const arr = (s.items || []).filter((i) => vis.includes(i.origen) && !ladoDe(s, i.origen).cerrada && topePrep(s, i) > 0)
  const cand = arr.filter((i) => i === resolverItem([i], code, mapa, true))
  if (!cand.length) return { sol: s, resultado: { tipo: 'no-esta', code } }
  const it = cand.find((i) => prep(s, i) < topePrep(s, i))
  if (!it) return { sol: s, resultado: { tipo: 'ya-completo', item: cand[0] } }
  const sol: SolicitudPos = { ...s, verif: { ...(s.verif || {}), [it.vid]: prep(s, it) + 1 } }
  const ladoCompleto = (sol.items || []).filter((i) => i.origen === it.origen).every((i) => prep(sol, i) >= topePrep(sol, i))
  return { sol, resultado: { tipo: 'ok', item: it, hecho: prep(sol, it), tope: topePrep(sol, it), ladoCompleto } }
}

/** «a mano» − / + al preparar (lo sin código). Entre lo que ya salió y lo que hay que preparar. */
export function ajustarPrep(s: SolicitudPos, vid: string, delta: number): SolicitudPos {
  const it = (s.items || []).find((i) => i.vid === vid)
  if (!it || ladoDe(s, it.origen).cerrada) return s
  const v = Math.max(enSalida(s, it), Math.min(topePrep(s, it), prep(s, it) + delta))
  return { ...s, verif: { ...(s.verif || {}), [vid]: v } }
}

/** Lo que va a la salida de un lado al cerrar: lo escaneado que todavía ⛔ salió. Sólo lo que tiene variante (lo demás ⛔ va al ERP). */
export function pedidoDeLado(s: SolicitudPos, o: Origen): { tanda: number; items: Array<{ vid: string; product_id: string; size_id: string; quantity: number }> } {
  const items = (s.items || [])
    .filter((i) => i.origen === o && !i.nuevo && !i.manual && i.pid && i.sid)
    .map((i) => ({ vid: i.vid, product_id: String(i.pid), size_id: String(i.sid), quantity: Math.min(prep(s, i), i.qty) - enSalida(s, i) }))
    .filter((x) => x.quantity > 0)
  return { tanda: ladoDe(s, o).salidas.length + 1, items }
}

/** Lo que se va a decir en «¿Cerrar la preparación del Local?»: cuántos salen y cuántos quedan No encontrado. */
export function resumenCierre(s: SolicitudPos, o: Origen): { salen: number; noEncontrados: number } {
  const its = (s.items || []).filter((i) => i.origen === o)
  return {
    salen: its.reduce((a, i) => a + Math.max(0, Math.min(prep(s, i), i.qty) - enSalida(s, i)), 0),
    noEncontrados: its.reduce((a, i) => a + Math.max(0, topePrep(s, i) - prep(s, i)), 0),
  }
}

/**
 * «Cerrar preparación» de un lado, con lo que contestó Areben Gestión (`docs`: una salida por línea; vacío si no salió nada
 * con variante). Lo escaneado de este cierre queda en una TANDA; lo que no se escaneó, «No encontrado» (y su tarea en la Agenda
 * de Administración, que la abren las alertas). Si cerraron todos los lados, la solicitud pasa a Preparada.
 */
export function cerrarPreparacion(s: SolicitudPos, o: Origen, datos: { por: string; ts: number; docs: Tanda['docs'] }): { sol: SolicitudPos; noEncontrados: ItemSolicitud[] } {
  const l = ladoDe(s, o)
  if (l.cerrada) return { sol: s, noEncontrados: [] }
  const items: Record<string, number> = {}
  const noEncontrado = { ...(s.noEncontrado || {}) }
  const noEncontrados: ItemSolicitud[] = []
  for (const it of (s.items || []).filter((i) => i.origen === o)) {
    const sale = Math.min(prep(s, it), it.qty) - enSalida(s, it)
    if (sale > 0) items[it.vid] = sale
    const falta = topePrep(s, it) - prep(s, it)
    if (falta > 0) {
      noEncontrado[it.vid] = noEnc(s, it) + falta
      noEncontrados.push(it)
    }
  }
  const salidas = Object.keys(items).length ? [...l.salidas, { tanda: l.salidas.length + 1, por: datos.por, ts: datos.ts, items, docs: datos.docs || [] }] : l.salidas
  const nSalen = Object.values(items).reduce((a, x) => a + x, 0)
  const nNoEnc = noEncontrados.reduce((a, i) => a + (noEncontrado[i.vid] - noEnc(s, i)), 0)
  const docs = (datos.docs || []).map((d) => `S-${d.numero ?? '?'}`).join(' · ')
  let sol: SolicitudPos = { ...s, lados: { ...(s.lados || {}), [o]: { cerrada: true, por: datos.por, ts: datos.ts, salidas } }, noEncontrado }
  // Una de antes del 13-dic: el otro lado también pasa a `lados`, así ya ⛔ depende de `ventas`.
  for (const otro of ['deposito', 'local'] as Origen[]) if (otro !== o && !sol.lados?.[otro] && s.ventas?.[otro]) sol = { ...sol, lados: { ...sol.lados, [otro]: ladoDe(s, otro) } }
  sol = registrar(sol, {
    ts: datos.ts,
    por: datos.por,
    accion: 'editó',
    detalle: `Cerró la preparación de ${NOMBRE_LADO[o]}: ${nSalen ? `${nSalen} ${nSalen === 1 ? 'producto' : 'productos'}${docs ? ` → ${PALABRAS.salida} ${docs}` : ''}` : 'sin salida'}${nNoEnc ? ` · ${nNoEnc} ${PALABRAS.noEncontrado.toLowerCase()}` : ''}`,
  })
  return { sol: conEstadoPos(sol), noEncontrados }
}

/**
 * «Agregar productos» a una solicitud: el lado lo pone el stock (`itemDeVariante`, quien llama). Si ese lado ya había cerrado,
 * se REABRE: la próxima vez que cierre sale otra salida, sólo con lo nuevo. Si estaba Preparada, vuelve a Pendiente.
 */
export function agregarProducto(s: SolicitudPos, item: ItemSolicitud, datos: { por: string; ts: number; motivo?: string }): { sol: SolicitudPos; reabre: boolean } {
  const existe = (s.items || []).some((i) => i.vid === item.vid)
  const items = existe ? s.items.map((i) => (i.vid === item.vid ? { ...i, qty: i.qty + item.qty } : i)) : [...(s.items || []), item]
  const o = existe ? s.items.find((i) => i.vid === item.vid)!.origen : item.origen
  const l = ladoDe(s, o)
  const reabre = l.cerrada
  let sol: SolicitudPos = { ...s, items }
  if (reabre) sol = { ...sol, lados: { ...(s.lados || {}), [o]: { ...l, cerrada: false } } }
  if (sol.estado === 'cerrada') sol = { ...sol, estado: 'pendiente' }
  sol = registrar(sol, { ts: datos.ts, por: datos.por, accion: 'agregó', detalle: `${item.nombre} · ${item.variante} (${item.qty}) → ${NOMBRE_LADO[o]}`, motivo: datos.motivo })
  return { sol: conEstadoPos(sol), reabre }
}

// ── Recibir ───────────────────────────────────────────────────────────────────

/** A dónde entra lo que recibe quien mira: el Local en el Local, el Depósito en el Depósito; Administración elige (Depósito marcado). */
export function destinoPara(vis: Origen[], eligeDestino: boolean, elegido?: Origen): Origen {
  if (eligeDestino) return elegido || 'deposito'
  return vis.length === 1 ? vis[0] : 'deposito'
}

export type ResultadoRec =
  | { tipo: 'no-esta'; code: string }
  | { tipo: 'ya-completo'; item: ItemSolicitud }
  | { tipo: 'ok'; item: ItemSolicitud; hecho: number; tope: number; cerro: boolean; todoRecibido: boolean }

function sumarRecibido(s: SolicitudPos, it: ItemSolicitud, delta: number, destino: Origen): SolicitudPos {
  const lista = [...((s.destinos || {})[it.vid] || [])]
  const antes = dev(s, it)
  while (lista.length < antes) lista.push(it.origen) // lo recibido antes de anotar destinos entró a donde salió
  if (delta > 0) lista.push(destino)
  else lista.pop()
  return { ...s, devuelto: { ...(s.devuelto || {}), [it.vid]: antes + delta }, destinos: { ...(s.destinos || {}), [it.vid]: lista } }
}

/**
 * Escanear al RECIBIR: todo lo que salió y falta, venga del lado que venga. Lo escaneado entra al stock del `destino`. Si con
 * esto volvió todo y cerraron todos los lados, la solicitud se CIERRA SOLA (queda quién recibió).
 * También sirve para «Sin devolver» (una Cerrada a la que le falta algo).
 */
export function escanearRec(s: SolicitudPos, code: string, mapa: Record<string, string>, destino: Origen, datos: { por: string; ts: number }): { sol: SolicitudPos; resultado: ResultadoRec } {
  const arr = (s.items || []).filter((i) => enSalida(s, i) > 0)
  const cand = arr.filter((i) => i === resolverItem([i], code, mapa, true))
  if (!cand.length) return { sol: s, resultado: { tipo: 'no-esta', code } }
  const it = cand.find((i) => faltaRecibir(s, i) > 0)
  if (!it) return { sol: s, resultado: { tipo: 'ya-completo', item: cand[0] } }
  return recibirUno(s, it, destino, datos)
}

/** «Recibir 1» (lo sin código, o desde «Sin devolver»): lo mismo que escanearlo. */
export function recibirUno(s: SolicitudPos, it: ItemSolicitud, destino: Origen, datos: { por: string; ts: number }): { sol: SolicitudPos; resultado: ResultadoRec } {
  if (faltaRecibir(s, it) <= 0) return { sol: s, resultado: { tipo: 'ya-completo', item: it } }
  const antes = estadoPos(s)
  let sol = sumarRecibido(s, it, 1, destino)
  if (antes === 'cerrada') {
    // «Sin devolver»: la solicitud ya estaba cerrada; queda en el historial qué entró y a dónde.
    sol = registrar(sol, { ts: datos.ts, por: datos.por, accion: 'editó', detalle: `Recibió ${it.nombre} · ${it.variante} → ${NOMBRE_LADO[destino]} (${PALABRAS.sinDevolver.toLowerCase()})` })
  }
  sol = conEstadoPos(sol)
  const cerro = antes !== 'cerrada' && sol.estado === 'cerrada'
  if (cerro) sol = { ...sol, recibio: { por: datos.por, ts: datos.ts } }
  return { sol, resultado: { tipo: 'ok', item: it, hecho: dev(sol, it), tope: enSalida(sol, it), cerro, todoRecibido: porRecibir(sol) === 0 } }
}

// ── Recibir varias solicitudes en un mismo escaneo (Tablero 1090) ─────────────

/** Cuándo salió lo primero de la solicitud (las viejas ⛔ guardaban la hora de la salida: vale cuándo se pidió). */
const salioEl = (s: SolicitudPos): number =>
  Math.min(...(['deposito', 'local'] as Origen[]).flatMap((o) => ladoDe(s, o).salidas.map((t) => t.ts || s.creado || 0)), Number.MAX_SAFE_INTEGER)

/** La que salió primero, primero: es el orden en que se reparte un producto que está en dos. */
export const enOrdenDeSalida = (sols: SolicitudPos[]): SolicitudPos[] => [...sols].sort((a, b) => salioEl(a) - salioEl(b))

export type EnSolicitud = { sol: SolicitudPos; item: ItemSolicitud }
export type ResultadoVarias =
  | { tipo: 'no-esta'; code: string }
  | { tipo: 'ya-completo'; en: EnSolicitud }
  | { tipo: 'ok'; en: EnSolicitud; tambien: SolicitudPos[]; cerro: boolean }

/**
 * Un escaneo contra las solicitudes que se seleccionaron. Cada una conserva su cuenta: el producto va a UNA, la que salió
 * primero y todavía lo espera; el siguiente igual va a la otra (`tambien`). Las que se cerraron en el medio van al final.
 * Cada unidad se recibe con `recibirUno`: mismo tope (lo que salió), mismo Destino y mismo cierre que recibiendo una sola.
 */
export function escanearVarias(sols: SolicitudPos[], code: string, mapa: Record<string, string>, destino: Origen, datos: { por: string; ts: number }): { sols: SolicitudPos[]; resultado: ResultadoVarias } {
  const hits: EnSolicitud[] = enOrdenDeSalida(sols).flatMap((sol) =>
    (sol.items || []).filter((i) => enSalida(sol, i) > 0 && i === resolverItem([i], code, mapa, true)).map((item) => ({ sol, item })),
  )
  if (!hits.length) return { sols, resultado: { tipo: 'no-esta', code } }
  const cerrada = (x: EnSolicitud) => (estadoPos(x.sol) === 'cerrada' ? 1 : 0)
  const libres = hits.filter((x) => faltaRecibir(x.sol, x.item) > 0).sort((a, b) => cerrada(a) - cerrada(b))
  if (!libres.length) return { sols, resultado: { tipo: 'ya-completo', en: hits[0] } }
  const { sol, item } = libres[0]
  const r = recibirUno(sol, item, destino, datos)
  return {
    sols: sols.map((s) => (s.id === sol.id ? r.sol : s)),
    resultado: {
      tipo: 'ok',
      en: { sol: r.sol, item },
      tambien: [...new Set(libres.map((x) => x.sol))].filter((s) => s.id !== sol.id),
      cerro: r.resultado.tipo === 'ok' && r.resultado.cerro,
    },
  }
}

/** «a mano» − en la recepción (deshacer una unidad recibida por error, mientras la solicitud ⛔ cerró). */
export function sacarRecibido(s: SolicitudPos, vid: string): SolicitudPos {
  const it = (s.items || []).find((i) => i.vid === vid)
  if (!it || dev(s, it) <= 0 || estadoPos(s) === 'cerrada') return s
  return sumarRecibido(s, it, -1, it.origen)
}

/** ¿Hay algo recibido? Habilita «Empezar la recepción de nuevo». */
export const hayRecepcion = (s: SolicitudPos): boolean => Object.values(s.devuelto || {}).some((x) => n(x) > 0)

/** «Empezar la recepción de nuevo» (⋯): borra lo recibido mientras ⛔ cerró. Lo ya anotado en Areben Gestión ⛔ se deshace. */
export function reiniciarRecepcion(s: SolicitudPos, datos: { por: string; ts: number }): SolicitudPos {
  if (estadoPos(s) === 'cerrada' || !hayRecepcion(s)) return s
  return conEstadoPos(registrar({ ...s, devuelto: {}, destinos: {} }, { ts: datos.ts, por: datos.por, accion: 'reinició la devolución', detalle: 'Se borró lo recibido para hacerlo de nuevo' }))
}

/**
 * «Cerrar recepción» (sólo Administración): la solicitud se cierra con lo que volvió; lo que falta pasa a «Sin devolver». Sólo
 * con la solicitud Preparada (cerraron todos los lados). La salida de Areben Gestión queda abierta con lo que falta: así,
 * cuando aparece y se recibe desde «Sin devolver», entra al stock.
 */
export function cerrarRecepcion(s: SolicitudPos, datos: { por: string; ts: number }): { sol: SolicitudPos; sinDevolver: number } | { error: string } {
  if (estadoPos(s) !== 'preparada') return { error: 'Falta cerrar la preparación de un lado.' }
  const faltan = porRecibir(s)
  const sol = registrar({ ...s, estado: 'cerrada', recibio: { por: datos.por, ts: datos.ts, aMano: true } }, {
    ts: datos.ts, por: datos.por, accion: 'editó', detalle: `Cerró la recepción · ${faltan} ${PALABRAS.sinDevolver.toLowerCase()}`,
  })
  return { sol, sinDevolver: faltan }
}

/** Lo que no volvió de una solicitud cerrada: la lista «Sin devolver» de Administración. */
export function sinDevolver(s: SolicitudPos): Array<ItemSolicitud & { falta: number }> {
  if (estadoPos(s) !== 'cerrada') return []
  return (s.items || []).map((i) => ({ ...i, falta: faltaRecibir(s, i) })).filter((x) => x.falta > 0)
}

/**
 * Lo «Sin devolver» que todavía se puede recibir: el de las solicitudes que salieron por Areben Gestión (con `lados`).
 * 🔑 Reporte de Bruno #060eadf1 («limpiar vista a devolver de sesiones viejas, así arranca todo limpio»): las de la
 * época de GN (sin `lados`, con la venta de GN en `ventas`) ⛔ tienen salida en el ERP a la que devolver, así que
 * recibirlas ⛔ vuelve nada al stock. Medido 20-dic: eran las ÚNICAS en la pestaña (Zattia 12 u. del 10/7 y del 12/8,
 * BDI 1 u. del 28/7). Siguen en Cerradas, con su «sin devolver» en la fila y en la ficha, como historia.
 */
export function sinDevolverEnErp(s: SolicitudPos): Array<ItemSolicitud & { falta: number }> {
  return s.lados ? sinDevolver(s) : []
}

/** ¿Se puede eliminar? Sólo un admin, y sólo mientras no tenga salida. */
export const puedeEliminar = (s: SolicitudPos, admin: boolean): boolean => admin && !conSalida(s)

// ── Editar un renglón (el ⋯, con motivo) ──────────────────────────────────────

/**
 * ¿Se puede tocar el renglón? Sólo mientras su lado ⛔ cerró y la solicitud ⛔ está cerrada. Lo que ya salió en una tanda
 * anterior ⛔ se saca ni se baja: está en una salida de Areben Gestión (para eso está «Agregar productos» y la recepción).
 */
export function bloqueoRenglon(s: SolicitudPos, it: ItemSolicitud): string | null {
  if (estadoPos(s) === 'cerrada') return 'La solicitud está cerrada.'
  if (ladoDe(s, it.origen).cerrada) return `La preparación de ${NOMBRE_LADO[it.origen]} ya se cerró.`
  return null
}

/** «Cambiar cantidad» (con motivo): nunca por debajo de lo que ya salió. Lo preparado se topea a la nueva cantidad. */
export function cambiarCantidadPos(s: SolicitudPos, vid: string, nueva: number, datos: { por: string; ts: number; motivo: string }): SolicitudPos {
  const it = (s.items || []).find((i) => i.vid === vid)
  if (!it || bloqueoRenglon(s, it)) return s
  const q = Math.max(1, enSalida(s, it), Math.floor(Number(nueva) || 0))
  if (q === it.qty) return s
  const sol: SolicitudPos = { ...s, items: s.items.map((i) => (i.vid === vid ? { ...i, qty: q } : i)) }
  if (prep(s, it) > q) sol.verif = { ...(s.verif || {}), [vid]: q }
  return conEstadoPos(registrar(sol, { ts: datos.ts, por: datos.por, accion: 'cambió cantidad', detalle: `${it.nombre} · ${it.variante}: ${it.qty} → ${q}`, motivo: datos.motivo }))
}

/** «Sacar de la solicitud» (con motivo): sólo lo que ⛔ salió todavía. Queda en `eliminados` y en el historial. */
export function sacarPos(s: SolicitudPos, vid: string, datos: { por: string; ts: number; motivo: string; fecha: string }): SolicitudPos {
  const it = (s.items || []).find((i) => i.vid === vid)
  if (!it || bloqueoRenglon(s, it) || enSalida(s, it) > 0) return s
  const sin = <T extends Record<string, unknown>>(o: T | undefined) => {
    if (!o || !(vid in o)) return o
    const c = { ...o }
    delete c[vid]
    return c
  }
  const sol: SolicitudPos = {
    ...s,
    items: s.items.filter((i) => i.vid !== vid),
    eliminados: [...(s.eliminados || []), { vid: it.vid, pid: it.pid, nombre: it.nombre, variante: it.variante, sku: it.sku || '', qty: it.qty, origen: it.origen, fecha: datos.fecha, por: datos.por, motivo: datos.motivo }],
  }
  const verif = sin(s.verif)
  const noEncontrado = sin(s.noEncontrado)
  if (verif) sol.verif = verif
  if (noEncontrado) sol.noEncontrado = noEncontrado
  return conEstadoPos(registrar(sol, { ts: datos.ts, por: datos.por, accion: 'sacó', detalle: `${it.nombre} · ${it.variante} (${it.qty})`, motivo: datos.motivo }))
}

// ── Quién mira ────────────────────────────────────────────────────────────────

/**
 * Lo que puede cada uno en la pantalla (Bruno 12-dic, probado en el prototipo con los 4 roles):
 *  · **Marketing** mira: ve cada lado y el No encontrado, pide, ⛔ escanea.
 *  · **Local / Depósito** preparan y reciben SU lado (el Local recibe en el Local).
 *  · **Administración** (admin o la función) ve los dos lados, prepara y recibe, elige el Destino, cierra la recepción y
 *    tiene «Sin devolver» y los «Verificar stock» de la Agenda.
 * Quien ⛔ tiene función (las cuentas viejas) trabaja como quien ve todo, sin lo de Administración.
 */
export type QuienPos = {
  vis: Origen[]
  prepara: Origen[]
  recibe: boolean
  administracion: boolean
  pide: boolean
  admin: boolean
}

export function quienPos(f: { admin: boolean; funciones: string[]; puedePedir: boolean }): QuienPos {
  const tiene = (x: string) => f.funciones.includes(x)
  const sector = (['deposito', 'local'] as Origen[]).filter((o) => tiene(o))
  const administracion = f.admin || tiene('administracion')
  const veTodo = administracion || tiene('direccion') || tiene('marketing') || !sector.length
  const vis: Origen[] = veTodo ? ['deposito', 'local'] : sector
  // Marketing (y Dirección) sin sector ni Administración: miran.
  const mira = !administracion && !sector.length && (tiene('marketing') || tiene('direccion'))
  const prepara: Origen[] = mira ? [] : sector.length && !administracion ? sector : vis
  return { vis, prepara, recibe: !mira, administracion, pide: f.puedePedir, admin: f.admin }
}

// ── La lista ──────────────────────────────────────────────────────────────────

export type Pestana = 'abiertas' | 'preparadas' | 'cerradas' | 'sindev'
const PESTANA: Record<EstadoPos, Pestana> = { pendiente: 'abiertas', preparada: 'preparadas', cerrada: 'cerradas' }

/** En qué pestaña va una solicitud para quien mira. */
export const pestanaDe = (s: SolicitudPos, vis: Origen[]): Pestana => PESTANA[estadoPara(s, vis)]

/** Las solicitudes que ve quien mira: el Local sólo las que tienen algo del Local (y el Depósito, del Depósito). */
export function visibles(lista: SolicitudPos[], vis: Origen[]): SolicitudPos[] {
  if (vis.length === 2) return lista
  return (lista || []).filter((s) => (s.items || []).some((i) => vis.includes(i.origen)))
}

/**
 * El botón de la fila para quien trabaja: «Preparar» / «Seguir preparando» en Abiertas (si tiene su lado abierto), y «Recibir»
 * / «Seguir recibiendo» en Preparadas (si queda algo por recibir y puede recibir). Marketing ⛔ tiene botón: mira.
 */
export function botonFila(s: SolicitudPos, quien: { vis: Origen[]; prepara: Origen[]; recibe: boolean }): { texto: string; accion: 'preparar' | 'recibir' } | null {
  const e = estadoPara(s, quien.vis)
  if (e === 'pendiente') {
    const mios = ladosConItems(s).filter((o) => quien.prepara.includes(o) && !ladoDe(s, o).cerrada)
    if (!mios.length) return null
    const empezado = mios.some((o) => estadoLado(s, o).estado === 'a_medias')
    return { texto: empezado ? PALABRAS.seguirPreparando : PALABRAS.preparar, accion: 'preparar' }
  }
  if (e === 'preparada' && quien.recibe && porRecibir(s, quien.vis.length === 2 ? undefined : quien.vis) > 0) {
    return { texto: hayRecepcion(s) ? PALABRAS.seguirRecibiendo : PALABRAS.recibir, accion: 'recibir' }
  }
  return null
}

// ── Guardar sin pisar al otro lado ────────────────────────────────────────────

/**
 * 🔴 El Local y el Depósito preparan la MISMA solicitud a la vez (cada uno su parte): guardar la copia de trabajo entera
 * borraría lo que escaneó el otro. Lo que la pantalla escanea (`verif`, `devuelto`, `destinos`) se guarda como lo que
 * CAMBIÓ desde la última vez que se guardó (`base` → `mia`), aplicado sobre lo que está en la base ahora (`fresca`).
 * Lo demás (cerrar un lado, agregar, cerrar la recepción…) ⛔ pasa por acá: va como una acción sobre la fresca.
 */
export function mezclarConteos(fresca: SolicitudPos, base: SolicitudPos, mia: SolicitudPos, marca?: string): SolicitudPos {
  // 🔴 14-dic-2026: lo recibido ⛔ pasa de lo que salió (si ya estaba de más, ⛔ se le suma). Es el tope de `recibirUno`, que
  // en la mezcla se perdía: dos guardados con el mismo escaneo (un reintento, o escanear y «Cerrar» enseguida) lo sumaban dos veces.
  const topeRec = (vid: string, antes: number) => {
    const it = (fresca.items || []).find((i) => i.vid === vid)
    return it ? Math.max(antes, enSalida(fresca, it)) : Infinity
  }
  const conteo = (k: 'verif' | 'devuelto') => {
    const out: Record<string, number> = { ...(fresca[k] || {}) }
    let cambio = false
    for (const vid of new Set([...Object.keys(base[k] || {}), ...Object.keys(mia[k] || {})])) {
      const d = n((mia[k] || {})[vid]) - n((base[k] || {})[vid])
      if (!d) continue
      const antes = n(out[vid])
      const v = Math.max(0, antes + d)
      out[vid] = k === 'devuelto' && d > 0 ? Math.min(v, topeRec(vid, antes)) : v
      if (out[vid] !== antes) cambio = true
    }
    return cambio ? out : fresca[k]
  }
  let destinos = fresca.destinos
  for (const vid of new Set([...Object.keys(base.destinos || {}), ...Object.keys(mia.destinos || {})])) {
    const b = (base.destinos || {})[vid] || []
    const m = (mia.destinos || {})[vid] || []
    if (b.length === m.length) continue
    const f = (fresca.destinos || {})[vid] || []
    // Lo que se suma ⛔ pasa del tope de lo recibido (mismo tope que `devuelto`).
    const lugar = Math.max(0, topeRec(vid, f.length) - f.length)
    destinos = { ...(destinos || {}), [vid]: m.length > b.length ? [...f, ...m.slice(b.length).slice(0, lugar)] : f.slice(0, Math.max(0, f.length - (b.length - m.length))) }
  }
  const sol: SolicitudPos = { ...fresca }
  const verif = conteo('verif')
  const devuelto = conteo('devuelto')
  if (verif) sol.verif = verif
  if (devuelto) sol.devuelto = devuelto
  if (destinos) sol.destinos = destinos
  const nuevos = (mia.cambios || []).slice((base.cambios || []).length)
  if (nuevos.length) sol.cambios = [...(fresca.cambios || []), ...nuevos]
  if (mia.recibio && !base.recibio && !fresca.recibio) sol.recibio = mia.recibio
  const out = conEstadoPos(sol)
  // Se cerró sola con lo que se recibió ahora (y ⛔ antes): queda quién.
  if (out.estado === 'cerrada' && estadoPos(fresca) !== 'cerrada' && !out.recibio) out.recibio = mia.recibio || { por: '', ts: Date.now() }
  // La marca de este guardado: si la respuesta se pierde, el reintento la encuentra en la base y ⛔ vuelve a sumar.
  if (marca && JSON.stringify(out) !== JSON.stringify(fresca)) out.guardados = [...(fresca.guardados || []), marca].slice(-MARCAS_GUARDADAS)
  return out
}

const MARCAS_GUARDADAS = 30

/** Un guardado mandado del que todavía ⛔ volvió la respuesta: con qué marca fue y qué copia de trabajo llevaba. */
export type GuardadoEnVuelo = { marca: string; mia: SolicitudPos }

/**
 * 🔴 14-dic-2026 (Recepción del Drop 3 de Stunned): el guardado LLEGABA a la base pero la respuesta se perdía («Failed to
 * fetch»). La pantalla lo daba por no guardado y el reintento volvía a sumar lo mismo sobre la base, que ya lo tenía:
 * una remera que salió 1 quedó con 6 recibidas. Ahora cada guardado lleva una marca; antes de mezclar se mira en la base
 * cuál fue el último que llegó, y se mezcla desde ESA copia (lo que llegó ya está sumado) y ⛔ desde la última confirmada.
 */
export function baseConfirmada(fresca: SolicitudPos, base: SolicitudPos, enVuelo: GuardadoEnVuelo[]): SolicitudPos {
  const llegaron = new Set(fresca.guardados || [])
  for (let i = enVuelo.length - 1; i >= 0; i--) if (llegaron.has(enVuelo[i].marca)) return enVuelo[i].mia
  return base
}

/**
 * La solicitud vista como la leen el PDF y el texto de faltantes de siempre (`lib/sesionfotos/pdf.ts`, que cuentan con
 * `faltantes()` del ciclo viejo): lo que «salió» de cada producto es lo que está en sus salidas. Así «Sin devolver» imprime
 * lo mismo que muestra la pantalla.
 */
export function paraFaltantes(s: SolicitudPos): Solicitud {
  const verif: Record<string, number> = {}
  for (const it of s.items || []) verif[it.vid] = enSalida(s, it)
  return { ...s, verif }
}
