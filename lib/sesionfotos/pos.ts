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

/** ¿Se puede eliminar? Sólo un admin, y sólo mientras no tenga salida. */
export const puedeEliminar = (s: SolicitudPos, admin: boolean): boolean => admin && !conSalida(s)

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
