/**
 * Armado de una solicitud (el "borrador"). Port de las funciones sfDraft* del
 * legacy (index.html:9831-10165), sin DOM y con actualizaciones INMUTABLES (cada
 * función devuelve un borrador nuevo, para el estado de React).
 *
 * El inventario de origen es `allVariantes` del ETL, que ya trae el split
 * local/deposito por variante — ES el `repoInv` que el legacy arma aparte. Se usa
 * `v.id` como vid (en el ETL la variante se llama `id`, no `vid`).
 *
 * La lógica que de verdad importa (y va testeada contra el legacy): la asignación
 * de origen en `procesarDraft` (prioridad + fallback por stock, salvo que el
 * escaneo haya fijado el origen a mano) y la resolución del escaneo del borrador.
 */

import type { Producto, Variante } from '../etl/tipos'
import { normalizar } from '../texto'
import { normCodigo, pareceCodigo } from './codigo'
import { origenDe, ubicaSola } from './core'
import { normBc, transicionEstado, vidDeBarcode } from './escaneo'
import type { Disparador } from '../solicitudes/disparador'
import type { ItemSolicitud, Origen, Solicitud, TipoSol } from './tipos'

export type DraftVar = {
  vid: string
  sid: string | null
  size: string
  sku: string
  local: number
  deposito: number
  sel: boolean
  qty: number
  /** Origen fijado por escaneo (el operario sabe de dónde lo sacó). */
  origenManual?: Origen
  /**
   * Unidades que se CONFIRMARON con el escáner del borrador («¿Ya los separaste?»): son las que
   * nacen preparadas. Ausente = ninguna, que es el caso del buscador.
   *
   * 🔴 **⛔ No alcanza con `qty`**: `setVarQty` deja subir la cantidad a mano después de escanear,
   * y entonces `qty` contaría como preparado algo que nadie tuvo en la mano. ⛔ **Tampoco con
   * `origenManual`**, que dice de DÓNDE salió y ⛔ no cuántas.
   */
  escaneado?: number
}
export type DraftProd = { pid: string; name: string; cat: string; variantes: DraftVar[] }
/**
 * Un código escaneado que todavía ⛔ no existe en GN. ⛔ No lleva `escaneado`: su `qty` **sólo**
 * crece por escaneo y la única edición es sacarlo entero (`quitarPendiente`), así que `qty` YA es
 * la cuenta de escaneos.
 */
export type DraftPendiente = { barcode: string; qty: number; origenManual: Origen }
export type DraftManual = { mid: string; desc: string; qty: number }
export type Draft = {
  desc: string
  prods: DraftProd[]
  pendientes: DraftPendiente[]
  manuales: DraftManual[]
  /** Capa de Solicitudes internas (opcional): motivo + tipo (retornable/consumo). Ausente en fotos. */
  motivo?: string
  tipo?: TipoSol
  /**
   * De qué proceso viene (ingreso · campaña · faltante). Lo pone la PUERTA por la que se
   * abrió el borrador, o lo elige quien lo arma cuando la puerta no puede saberlo.
   * `null`/ausente es un estado legítimo: se guarda vacío y la fila lo muestra vacío, en
   * vez de que la pantalla invente un origen. Ver `lib/solicitudes/disparador.ts`.
   */
  disparador?: Disparador | null
}

export function draftVacio(motivo?: string, tipo?: TipoSol, disparador?: Disparador | null): Draft {
  return { desc: '', prods: [], pendientes: [], manuales: [], motivo, tipo, disparador: disparador ?? null }
}

const stockVar = (v: Variante) => (v.local || 0) + (v.deposito || 0)
const ordenarPorTalle = <T extends { size: string }>(a: T, b: T) =>
  String(a.size).localeCompare(String(b.size), 'es', { numeric: true })

/**
 * Agrega al borrador uno o más productos, cada uno con sus variantes CON stock
 * (sin tildar). Port de sfDraftDesdeProductos. No duplica un producto ya presente.
 */
export function expandirProductos(draft: Draft, pids: string[], variantes: Variante[], productos: Producto[]): Draft {
  const prodById: Record<string, Producto> = {}
  productos.forEach((p) => (prodById[String(p.id)] = p))
  let prods = draft.prods
  for (const raw of pids) {
    const pid = String(raw)
    if (prods.some((p) => p.pid === pid)) continue
    const vars: DraftVar[] = variantes
      .filter((v) => String(v.pid) === pid && stockVar(v) > 0)
      .map((v) => ({ vid: v.id, sid: v.sid, size: v.size || '—', sku: v.sku || '', local: v.local || 0, deposito: v.deposito || 0, sel: false, qty: 1 }))
      .sort(ordenarPorTalle)
    if (!vars.length) continue
    const p = prodById[pid]
    const name = (p && p.name) || variantes.find((v) => String(v.pid) === pid)?.name || '—'
    prods = [...prods, { pid, name, cat: (p && p.category) || '', variantes: vars }]
  }
  return { ...draft, prods }
}

/**
 * Tilda las variantes cuyo `vid` viene en la lista, y deja el resto como está.
 *
 * Es lo que hace que la cola de fotos abra el borrador con **lo que hay que fotografiar ya
 * elegido**: la pantalla anterior sabe que al negro le falta la foto y al blanco no, y volver a
 * tildarlo a mano es rehacer una decisión que ya se tomó.
 *
 * 🔴 Un `vid` que no está en el borrador se ignora en silencio A PROPÓSITO, pero eso no puede ser
 * la única red: `expandirProductos` deja afuera las variantes SIN STOCK, así que el que arma la
 * lista tiene que filtrarlas antes (lo hace `cruzarParaSesion`). Si no, el tilde se pierde y la
 * sesión sale con menos de lo que se pidió sin que nadie se entere.
 */
export function tildarVariantes(draft: Draft, vids: string[]): Draft {
  const pedidos = new Set(vids.map(String))
  if (!pedidos.size) return draft
  return {
    ...draft,
    prods: draft.prods.map((p) => ({
      ...p,
      variantes: p.variantes.map((v) => (pedidos.has(String(v.vid)) ? { ...v, sel: true } : v)),
    })),
  }
}

/** Los `vid` pedidos que NO quedaron en el borrador. Vacío = entró todo lo que se pidió. */
export function vidsAusentes(draft: Draft, vids: string[]): string[] {
  const hay = new Set(draft.prods.flatMap((p) => p.variantes.map((v) => String(v.vid))))
  return [...new Set(vids.map(String))].filter((v) => !hay.has(v))
}

/** Resultado agrupado del buscador incremental. Port de la data de sfAddBuscar. */
export type ResultadoBusqueda = {
  pid: string
  name: string
  yaEsta: boolean
  vars: { vid: string; size: string; sku: string; stock: number }[]
}

/** Cuántos productos muestra el buscador del POS. Las bikinis de Zattia con stock son 65 (29-dic-2026): entran todas. */
export const TOPE_BUSCADOR = 80

/**
 * Las formas de una palabra buscada: ella misma y su singular («bombachas» ⇒ BOMBACHA, «pantalones» ⇒ PANTALON).
 * ⛔ Sólo desde 4 letras: «us» ⛔ es el plural de «u».
 */
function formasDe(palabra: string): string[] {
  const f = [palabra]
  if (palabra.length >= 4 && palabra.endsWith('s')) f.push(palabra.slice(0, -1))
  if (palabra.length >= 6 && palabra.endsWith('es')) f.push(palabra.slice(0, -2))
  return f
}

/** 🩱 Las partes se llaman «BOMBACHA …» / «CORPIÑO …» y ⛔ dicen «bikini»: se les suma para que buscar «bikini» las traiga. */
const textoBuscable = (nombre: string): string => {
  const n = normalizar(nombre)
  return /^(bombacha|corpino)\b/.test(n) ? `${n} bikini` : n
}

/**
 * Buscador incremental: agrupa por producto las variantes con stock y devuelve los productos que tienen TODAS las
 * palabras, en cualquier orden, sin tildes ni ñ y en singular o plural, en el nombre o el SKU. < 2 letras → nada.
 * `mas` = los que coinciden y no entraron en `tope`: la pantalla los avisa, ⛔ nunca se cortan callados.
 */
export function buscarConResto(variantes: Variante[], q: string, yaEn: Set<string>, tope = TOPE_BUSCADOR): { lista: ResultadoBusqueda[]; mas: number } {
  const qq = normalizar(q)
  // El «-» suelto de «BOMBACHA TAYRA - VIOLETA» ⛔ es una palabra.
  const palabras = qq.length < 2 ? [] : qq.split(/\s+/).filter((p) => /[a-z0-9]/.test(p)).map(formasDe)
  if (!palabras.length) return { lista: [], mas: 0 }
  const byPid = new Map<string, { pid: string; name: string; texto: string; vars: ResultadoBusqueda['vars'] }>()
  for (const v of variantes) {
    const stock = stockVar(v)
    if (stock <= 0) continue
    const pid = String(v.pid)
    let e = byPid.get(pid)
    if (!e) {
      e = { pid, name: v.name || '—', texto: textoBuscable(v.name || ''), vars: [] }
      byPid.set(pid, e)
    }
    e.vars.push({ vid: v.id, size: v.size || '—', sku: v.sku || '', stock })
  }
  const ok = [...byPid.values()].filter((e) =>
    palabras.every((formas) => formas.some((f) => e.texto.includes(f)) || e.vars.some((v) => v.sku.toLowerCase().includes(formas[0]))),
  )
  return {
    lista: ok.slice(0, tope).map((e) => ({ pid: e.pid, name: e.name, yaEsta: yaEn.has(e.pid), vars: e.vars.slice().sort(ordenarPorTalle) })),
    mas: Math.max(0, ok.length - tope),
  }
}

/** Lo mismo, sólo la lista y hasta 25 (Solicitudes internas y el banco del evento). */
export function buscarProductos(variantes: Variante[], q: string, yaEn: Set<string>): ResultadoBusqueda[] {
  return buscarConResto(variantes, q, yaEn, 25).lista
}

/** "Traer producto" del buscador: agrega el producto entero (variantes sin tildar). Port de sfAddProducto. */
export function traerProducto(draft: Draft, pid: string, variantes: Variante[], productos: Producto[]): Draft {
  return expandirProductos(draft, [pid], variantes, productos)
}

/**
 * "Traer variante" (chip del buscador): agrega el producto y deja UNA variante
 * tildada con cantidad ≥ 1. Port de sfAddProductoVariante.
 */
export function traerVariante(draft: Draft, pid: string, vid: string, variantes: Variante[], productos: Producto[]): Draft {
  const d = expandirProductos(draft, [pid], variantes, productos)
  return {
    ...d,
    prods: d.prods.map((p) =>
      p.pid !== pid ? p : { ...p, variantes: p.variantes.map((v) => (v.vid === vid ? { ...v, sel: true, qty: v.qty > 0 ? v.qty : 1 } : v)) },
    ),
  }
}

export type ResultadoDraftScan =
  | { tipo: 'nuevo'; barcode: string; qty: number; origen: Origen }
  | { tipo: 'variante'; nombre: string; size: string; qty: number; origen: Origen }

/**
 * Escaneo dentro del borrador. Busca la variante en el inventario (por vid, luego
 * por SKU); si no está, la guarda como "nuevo" por código de barras. Cada escaneo
 * suma 1 y fija la ubicación elegida. Port de sfDraftScan.
 *
 * 🔴 **El SKU se prueba exacto y después NORMALIZADO** (10-sep-2026): el SKU de Gestión Nube lleva
 * guiones (`RVE-0047-NG`) y la etiqueta que se escanea es el mismo código sin ellos (`RVE0047NG`).
 * Con la comparación exacta sola, escanear el SKU de un producto que **sí existe** lo mandaba a la
 * caja de "nuevos sin cargar". El orden importa: lo exacto primero, esto como red.
 *
 * 🔴 **El primer escaneo de una variante SIN TILDAR arranca en 1, ⛔ no en 2** (21-sep-2026).
 * `expandirProductos` deja todas las variantes del producto en `qty: 1` **sin tildar**: ese 1 es el
 * valor por defecto de la casilla, ⛔ no una unidad pedida. Sumarle el escaneo daba **2 unidades
 * por una sola prenda escaneada** — pedía el doble, y desde que lo escaneado nace preparado además
 * dejaba el renglón en `1/2`, o sea **sin tilde justo en el camino que existe para tildarlo**. Era
 * fiel al legacy y se replicaba a propósito para el A/B del iframe, que ya no corre.
 */
export function escanearDraft(
  draft: Draft,
  code: string,
  mapaBc: Record<string, string>,
  variantes: Variante[],
  origenSel: Origen,
  productos: Producto[],
): { draft: Draft; resultado: ResultadoDraftScan } {
  const c = String(code || '').trim()
  const vid = vidDeBarcode(c, mapaBc)
  let it = vid ? variantes.find((v) => v.id === vid) ?? null : null
  if (!it && c) it = variantes.find((v) => String(v.sku || '').toLowerCase() === c.toLowerCase()) ?? null
  const cn = normCodigo(c)
  if (!it && cn) it = variantes.find((v) => normCodigo(v.sku) === cn || normCodigo(v.barcode) === cn) ?? null

  if (!it) {
    // Producto NUEVO (aún no en GN): se guarda solo el código de barras.
    const norm = normBc(c)
    const existe = (draft.pendientes || []).some((x) => normBc(x.barcode) === norm)
    const pendientes = existe
      ? draft.pendientes.map((x) => (normBc(x.barcode) === norm ? { ...x, qty: (Number(x.qty) || 0) + 1, origenManual: origenSel } : x))
      : [...(draft.pendientes || []), { barcode: c, qty: 1, origenManual: origenSel }]
    const qty = pendientes.find((x) => normBc(x.barcode) === norm)!.qty
    return { draft: { ...draft, pendientes }, resultado: { tipo: 'nuevo', barcode: c, qty, origen: origenSel } }
  }

  // Variante existente: asegurar el producto (trae las de stock) y la variante.
  const pid = String(it.pid)
  let d = draft
  if (!d.prods.some((p) => p.pid === pid)) d = expandirProductos(d, [pid], variantes, productos)
  let prods = d.prods
  if (!prods.some((p) => p.pid === pid)) {
    // Stock 0 en sistema pero físicamente presente → igual se carga con prod vacío.
    prods = [...prods, { pid, name: it.name || '—', cat: '', variantes: [] }]
  }
  prods = prods.map((p) => {
    if (p.pid !== pid) return p
    const tiene = p.variantes.some((v) => v.vid === it!.id)
    let vs = tiene
      ? p.variantes
      : [...p.variantes, { vid: it!.id, sid: it!.sid, size: it!.size || '—', sku: it!.sku || '', local: it!.local || 0, deposito: it!.deposito || 0, sel: false, qty: 0 }]
    vs = vs.map((v) =>
      v.vid === it!.id
        ? {
            ...v,
            sel: true,
            // Una variante sin tildar todavía ⛔ no tiene cantidad pedida: su `qty` es el default de
            // la casilla. Tildada, se le suma el escaneo a lo que ya se pidió a mano.
            qty: (v.sel ? Number(v.qty) || 0 : 0) + 1,
            escaneado: (Number(v.escaneado) || 0) + 1,
            origenManual: origenSel,
          }
        : v,
    )
    return { ...p, variantes: vs }
  })
  const prod = prods.find((p) => p.pid === pid)!
  const v = prod.variantes.find((x) => x.vid === it!.id)!
  // 🔴 El feedback dice dónde cae DE VERDAD, ⛔ no qué chip estaba elegido: si el stock ubica la
  // prenda de un solo lado, `procesarDraft` la va a mandar ahí. Cantar el chip sería que la
  // pantalla afirme una cosa y la solicitud guarde otra — que es justo lo que nadie vio pasar 63
  // veces el 21-sep.
  return { draft: { ...d, prods }, resultado: { tipo: 'variante', nombre: prod.name, size: v.size, qty: v.qty, origen: ubicaSola(v, v.qty) ?? origenSel } }
}

/**
 * Unidades del borrador que van a nacer PREPARADAS: las que pasaron por el escáner. La cuenta vive
 * acá y ⛔ no en el componente porque es la misma que `procesarDraft` escribe en `verif` — dos
 * cuentas serían dos verdades, y la pantalla estaría prometiendo un número que el núcleo no cumple.
 */
export function escaneadasDraft(draft: Draft): number {
  const enProds = draft.prods.reduce(
    (s, p) => s + p.variantes.filter((v) => v.sel).reduce((a, v) => a + Math.min(Number(v.escaneado) || 0, Math.max(1, Number(v.qty) || 1)), 0),
    0,
  )
  const enPend = (draft.pendientes || []).reduce((a, p) => a + Math.max(1, Number(p.qty) || 1), 0)
  return enProds + enPend
}

/** Total de unidades del borrador (para el botón "Procesar (N u.)"). */
export function totalDraft(draft: Draft): number {
  const enProds = draft.prods.reduce((s, p) => s + p.variantes.filter((v) => v.sel).reduce((a, v) => a + (Number(v.qty) || 1), 0), 0)
  const enPend = (draft.pendientes || []).reduce((a, p) => a + (Number(p.qty) || 1), 0)
  const enMan = (draft.manuales || []).reduce((a, m) => a + (Number(m.qty) || 1), 0)
  return enProds + enPend + enMan
}

export type MetaSolicitud = {
  id: string
  fecha: string
  creado: number
  creadoPor: string
  /**
   * De qué evento es hija (4-sep-2026). Ausente = solicitud suelta, que es el caso de todas las
   * que se crearon hasta hoy y de las que se sigan creando desde el botón «Nueva solicitud».
   */
  eventoId?: string
}

/**
 * Convierte el borrador en una solicitud. Asigna el origen de cada variante:
 * el fijado por escaneo si lo hay; si no, por prioridad con fallback por stock
 * (prioridad='local' → local si alcanza, si no depósito; y al revés). Los "nuevos"
 * y los "a mano" no generan venta. Devuelve null si no hay nada que procesar.
 * Port de sfProcesar.
 *
 * 🔑 **Lo escaneado nace PREPARADO** (21-sep-2026). El panel se llama «¿Ya los separaste?
 * Escaneálos»: quien escanea ahí ya tuvo la prenda en la mano, así que ese escaneo es el mismo
 * hecho físico que el escaneo del detalle y ⛔ no puede dar un resultado distinto. El invariante
 * que manda: **escanear N códigos acá y procesar == procesar sin escanear y después pasar los
 * mismos N por `escanearSol`** — `verif` y `estado` idénticos. Antes el borrador tiraba el dato y
 * la solicitud nacía en `0/N`, sin un solo tilde (reporte de Administración del 21-sep: 140 ítems).
 */
export function procesarDraft(draft: Draft, prioridad: Origen, meta: MetaSolicitud): Solicitud | null {
  const items: ItemSolicitud[] = []
  // Lo confirmado por el escáner, por vid. ⚠️ Se llena SOLO con lo escaneado: un ítem que entró por
  // el buscador ⛔ no lleva clave, y esa ausencia es la que distingue "nadie lo escaneó" de "lo
  // busqué y no está" (un `0` explícito) — ver `salioSinEscanear` en `core.ts`.
  const verif: Record<string, number> = {}
  draft.prods.forEach((p) =>
    p.variantes
      .filter((v) => v.sel)
      .forEach((v) => {
        const qty = Math.max(1, Number(v.qty) || 1)
        // La regla vive en el núcleo (`origenDe`): el stock gana cuando ubica la prenda de un solo
        // lado, y el chip del escáner decide sólo cuando el sistema ⛔ no puede saberlo.
        const origen: Origen = origenDe(v, qty, prioridad, v.origenManual)
        items.push({ vid: v.vid, pid: p.pid, sid: v.sid, nombre: p.name, variante: v.size, sku: v.sku, qty, stockDep: v.deposito, stockLoc: v.local, origen })
        // Topeado a `qty` porque la cantidad se puede bajar a mano DESPUÉS de escanear: preparado
        // nunca puede ser más que lo pedido (es la misma regla que `preparado()` en el núcleo).
        const esc = Math.min(Number(v.escaneado) || 0, qty)
        if (esc > 0) verif[v.vid] = esc
      }),
  )
  ;(draft.pendientes || []).forEach((pn) => {
    const qty = Math.max(1, Number(pn.qty) || 1)
    items.push({ vid: 'bc_' + pn.barcode, pid: null, sid: null, nombre: '(nuevo sin cargar)', variante: '', sku: '', barcode: pn.barcode, qty, origen: pn.origenManual || 'deposito', nuevo: true, pendiente: true })
    // Un pendiente sólo existe porque alguien lo escaneó, y su `qty` ES la cuenta de escaneos.
    verif['bc_' + pn.barcode] = qty
  })
  ;(draft.manuales || []).forEach((mn) => {
    const desc = String(mn.desc || '').trim()
    if (!desc) return
    const qty = Math.max(1, Number(mn.qty) || 1)
    // 🔴 Si la descripción tiene forma de CÓDIGO, viaja también en `barcode`. El campo "Cargalo sin
    // código" dispara con Enter y un lector tipea código + Enter, así que escanear con el foco ahí
    // deja el código guardado como NOMBRE: sin esto, el ítem queda con `sku: ''` y sin `barcode`, y
    // `resolverItem` no lo encuentra nunca — la devolución sólo se podía contar con los −/+.
    // Guardarlo acá además lo hace vinculable (`lib/sesionfotos/vincular.ts`).
    const cod = pareceCodigo(desc) ? { barcode: desc } : {}
    items.push({ vid: 'man_' + mn.mid, pid: null, sid: null, nombre: desc, variante: '', sku: '', qty, origen: 'deposito', nuevo: true, manual: true, ...cod })
  })
  if (!items.length) return null
  // El disparador viaja en la solicitud solo si el borrador lo trae: `null` no se guarda,
  // porque una clave con `null` en el KV se lee igual que una ausente y ensucia el diff del
  // cajón (`diffSolicitudes` compara por JSON).
  const disp = draft.disparador ? { disparador: draft.disparador } : {}
  // Lo mismo con el evento: una clave con `undefined` ⛔ no es igual a una ausente para
  // `diffSolicitudes`, que compara por JSON.
  const ev = meta.eventoId ? { eventoId: meta.eventoId } : {}
  // 🔴 **Por la misma razón que `disp` y `ev`: un `verif: {}` ⛔ no es lo mismo que ausente.**
  // `diffSolicitudes` compara por JSON, así que la clave vacía le cambiaría la huella a TODA
  // solicitud nueva armada con el buscador.
  const vf = Object.keys(verif).length ? { verif } : {}
  const base = { id: meta.id, fecha: meta.fecha, creado: meta.creado, creadoPor: meta.creadoPor, descripcion: draft.desc || '', items, ...disp, ...ev, ...vf }
  // Capa internas: si el borrador trae `tipo`, es una solicitud interna. El consumo nace
  // `pendiente` (necesita aprobación); el retornable nace `aprobada`. Fotos: `pendiente`.
  const sol: Solicitud =
    draft.tipo != null
      ? { ...base, motivo: draft.motivo || 'Otro', tipo: draft.tipo, estado: draft.tipo === 'consumo' ? 'pendiente' : 'aprobada', devuelto: {} }
      : { ...base, estado: 'pendiente' }
  // Si se escaneó TODO, la solicitud nace `preparada` — el mismo salto que da `escanearSol` en el
  // detalle al completar la fase. Con el borrador mixto (parte buscador, parte escáner)
  // `faseCompleta` da false y el estado se queda donde nació, que es lo correcto.
  //
  // 🔴 **El consumo ⛔ NO salta**: `pendiente` ahí ⛔ no significa "falta prepararlo" sino "falta que
  // alguien lo apruebe" (`necesitaAprobacion` mira el destino, y el botón de crear la venta exige
  // ese estado). Escanear la mercadería ⛔ no es aprobar el gasto: sacarlo de `pendiente` acá le
  // abriría la puerta de GN a una baja definitiva que nadie autorizó.
  return draft.tipo === 'consumo' ? sol : transicionEstado(sol, 'retiro')
}

// ── Actualizaciones inmutables pequeñas (para el estado de React) ────────────────

export function toggleVar(draft: Draft, pid: string, vid: string, sel: boolean): Draft {
  return mapVar(draft, pid, vid, (v) => ({ ...v, sel }))
}
export function setVarQty(draft: Draft, pid: string, vid: string, val: string | number): Draft {
  return mapVar(draft, pid, vid, (v) => ({ ...v, qty: Math.max(1, parseInt(String(val)) || 1) }))
}
export function quitarProd(draft: Draft, pid: string): Draft {
  return { ...draft, prods: draft.prods.filter((p) => p.pid !== pid) }
}
export function quitarPendiente(draft: Draft, barcode: string): Draft {
  return { ...draft, pendientes: (draft.pendientes || []).filter((x) => normBc(x.barcode) !== normBc(barcode)) }
}
export function agregarManual(draft: Draft, mid: string, desc: string, qty: number): Draft {
  return { ...draft, manuales: [...(draft.manuales || []), { mid, desc, qty: Math.max(1, qty || 1) }] }
}
export function setManualQty(draft: Draft, mid: string, val: string | number): Draft {
  return { ...draft, manuales: (draft.manuales || []).map((m) => (m.mid === mid ? { ...m, qty: Math.max(1, parseInt(String(val)) || 1) } : m)) }
}
export function quitarManual(draft: Draft, mid: string): Draft {
  return { ...draft, manuales: (draft.manuales || []).filter((m) => m.mid !== mid) }
}

function mapVar(draft: Draft, pid: string, vid: string, fn: (v: DraftVar) => DraftVar): Draft {
  return {
    ...draft,
    prods: draft.prods.map((p) => (p.pid === pid ? { ...p, variantes: p.variantes.map((v) => (v.vid === vid ? fn(v) : v)) } : p)),
  }
}
