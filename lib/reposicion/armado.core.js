// El ARMADO de la reposición con el lector: lo que se pidió, lo que se escaneó y qué se transfiere.
// Puro. ⛔ Es `.js` plano porque lo importa `api/_repo-armado.js` (los handlers no pasan por el
// compilador de Next) y también la pantalla, por `armado.ts`.
//
// 🔑 La regla de fondo (Darío, 11-oct-2026): **la transferencia sale al final y sólo con lo
// escaneado.** Si se transfiriera lo pedido al empezar, lo que no aparece en el estante queda movido
// en el sistema y hay que corregirlo a mano.

import { indiceDe } from '../exhibicion-bdi/reglas.core.js'

/** Los dos sentidos. Hoy se arma sólo `llevar` (tanda 1); `devolver` es la de Camila (tanda 2). */
export const SENTIDOS = ['llevar', 'devolver']

/** `mayorista:12` ⇒ 12: lo que el Local manda al Depósito por ese pedido (`mayorista-local.core.js`). Otro sentido ⇒ null. */
export function numeroMayorista(sentido) {
  const m = /^mayorista:(\d{1,9})$/.exec(String(sentido || ''))
  return m ? Number(m[1]) : null
}
/** ¿Va del Local al Depósito? La Devolución y lo de un pedido mayorista. */
export const vaAlDeposito = (sentido) => sentido === 'devolver' || numeroMayorista(sentido) != null

/**
 * La solicitud de devolución todavía sin enviar (Darío, 15-oct-2026): lo que Darío o Bruno van
 * confirmando. Vive en la misma tabla con este estado; ⛔ no es un armado (no entra al historial, al
 * correo ni al índice de «uno abierto por lista»).
 */
export const SIN_ENVIAR = 'sin_enviar'

/**
 * 🔑 **El pedido «Para preparar»** (Bruno 12-dic-2026: «administracion define la reposicion … un espacio intermedio … que la
 * gente aprete el boton preparar desde afuera»). Administración arma la lista y aprieta «Enviar a preparar»: la lista queda
 * fija en una fila con este estado, una por línea y sentido. Quien prepara aprieta Preparar y la MISMA fila pasa a
 * `en_curso` (la preparación de siempre); al transferir queda «Preparado» (`transferido`). Descartar la preparación la
 * devuelve acá, con la lista como se mandó (`enviado.pedido`).
 * - Uno nuevo REEMPLAZA al que no se empezó a preparar (Bruno: «se pide sobre el stock no sobre lo pendiente a transferir»):
 *   el viejo pasa a `cancelado`.
 * - ⛔ Es un armado todavía: ⛔ entra al historial, al correo ni al índice de «uno abierto por lista».
 */
export const PARA_PREPARAR = 'para_preparar'

/**
 * Quién decide qué vuelve al depósito: Darío o Bruno (Darío, 15-oct-2026). La misma regla que
 * `puedeEliminarTn` (Caducados) y que Configurar: admin y uno de los dos nombres.
 */
export function esAprobador(perfil) {
  const n = String((perfil && perfil.name) || '')
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return !!(perfil && perfil.admin) && ['BRUNO AREVALO', 'DARIO AREVALO'].includes(n)
}

/** Qué pasó con lo que no se escaneó. `rechazada` = GN no la dejó transferir (dice que no hay stock). */
export const MOTIVOS_FALTANTE = ['no-estaba', 'despues', 'rechazada']

/** Tope de unidades por renglón: viene del navegador, y un número absurdo no puede llegar a GN. */
const TOPE = 999

const texto = (v) => (v == null ? '' : String(v)).trim()
const entero = (v) => {
  const n = Math.trunc(Number(v))
  return Number.isFinite(n) ? n : 0
}

/** Los números de pedido de las unidades `paraPedido` (o «CB-1001», de un cambio con envío): uno por unidad, o nada. */
function nrosDe(x, cant) {
  const n = Math.min(cant, entero(x.paraPedido))
  const nros = (Array.isArray(x.nros) ? x.nros : []).map((k) => (/^CB-\d{1,9}( · Retira en el local)?$/.test(String(k)) ? k : entero(k))).slice(0, Math.max(0, n))
  return n > 0 && nros.length === n && nros.every((k) => typeof k === 'string' || k > 0) ? { nros } : {}
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const lugarDe = (v) => { const l = texto(v).toUpperCase(); return indiceDe(l) >= 0 ? l : '' }

/**
 * 🔑 **Una funda para la pared de BDI** (grupo Exhibición, Bruno 23-dic-2026): va a la ubicación Exhibición, ⛔ al Local. Un renglón por
 * LUGAR, de a 1 (la misma funda puede ir a varios lugares, y además al Local): por eso su `vid` es `pid_sid_ref`.
 * `ref` = el id del cambio de Exhibición; `etiqueta` = el lugar con el que salió su etiqueta de ubicación.
 */
function exhibDe(x) {
  const e = x && x.exhib
  return e && UUID.test(texto(e.ref)) ? { ref: texto(e.ref).toLowerCase(), lugar: lugarDe(e.lugar), etiqueta: lugarDe(e.etiqueta) } : null
}

/** El lugar y la etiqueta que puso el Depósito (`{ vid: { lugar, etiqueta } }`), sobre los renglones de Exhibición. */
export function conExhib(pedido, cambios) {
  const c = cambios && typeof cambios === 'object' ? cambios : {}
  return pedido.map((l) => (l.exhib && c[l.vid] ? { ...l, exhib: { ...l.exhib, lugar: lugarDe(c[l.vid].lugar), etiqueta: lugarDe(c[l.vid].etiqueta) } } : l))
}

/**
 * Por qué ⛔ se puede finalizar todavía (`null` = se puede). El lugar se define al cargar o en el Depósito, ⛔ en el Local, y la funda
 * sale con su etiqueta (Bruno 23-dic: «tienen que imprimir la etiqueta de ubicacion para saber»). Sólo mira lo escaneado.
 */
export function faltaExhib(pedido, escaneos) {
  const ls = pedido.filter((l) => l.exhib && (escaneos[l.vid] || 0) > 0)
  const nombre = (l) => [l.name, l.size].filter(Boolean).join(' · ')
  const sin = ls.find((l) => !lugarDe(l.exhib.lugar))
  if (sin) return `Falta el lugar de ${nombre(sin)}.`
  const dos = ls.find((l, i) => ls.findIndex((y) => y.exhib.lugar === l.exhib.lugar) < i)
  if (dos) return `El lugar ${dos.exhib.lugar} está en dos fundas.`
  const et = ls.find((l) => l.exhib.etiqueta !== l.exhib.lugar)
  return et ? `Falta la etiqueta de ubicación de ${nombre(et)} · ${et.exhib.lugar}.` : null
}

/** Lo que viaja, según adónde va: al Local o a Exhibición. Son dos transferencias. */
export function porDestino(pedido, unidades) {
  const aExhib = new Set(pedido.filter((l) => l.exhib).map((l) => l.vid))
  const local = {}, exhibicion = {}
  for (const [vid, n] of Object.entries(unidades)) (aExhib.has(vid) ? exhibicion : local)[vid] = n
  return { local, exhibicion }
}

/**
 * El pedido tal como se congela al empezar, saneado: sólo los campos que se usan, cantidades enteras
 * de 1 en adelante y un renglón por variante (si viniera repetida, se suman).
 */
export function sanearPedido(items) {
  const porVid = new Map()
  for (const x of Array.isArray(items) ? items : []) {
    const pid = texto(x && x.pid)
    const sid = texto(x && x.sid)
    const cant = Math.min(TOPE, entero(x && x.cant))
    if (!pid || !sid || cant < 1) continue
    const exhib = exhibDe(x)
    if (exhib) {
      const vid = `${pid}_${sid}_${exhib.ref}`
      porVid.set(vid, { vid, pid, sid, sku: texto(x.sku), barcode: texto(x.barcode), name: texto(x.name) || '—', size: texto(x.size), cant: 1, exhibir: false, soloAlarma: false, ...(texto(x.ubic) ? { ubic: texto(x.ubic).slice(0, 40) } : {}), exhib })
      continue
    }
    const vid = `${pid}_${sid}`
    const prev = porVid.get(vid)
    if (prev) {
      prev.cant = Math.min(TOPE, prev.cant + cant)
      if (entero(x.paraPedido) > 0) prev.paraPedido = Math.min(prev.cant, (prev.paraPedido || 0) + entero(x.paraPedido))
      delete prev.nros
      continue
    }
    porVid.set(vid, {
      vid,
      pid,
      sid,
      sku: texto(x.sku),
      barcode: texto(x.barcode),
      name: texto(x.name) || '—',
      size: texto(x.size),
      cant,
      exhibir: x.exhibir === true,
      soloAlarma: x.soloAlarma === true,
      // Cuántas son de un pedido web y van a la bolsa (Bruno y Darío, 1-nov-2026).
      ...(entero(x.paraPedido) > 0 ? { paraPedido: Math.min(cant, entero(x.paraPedido)) } : {}),
      // De qué pedido es cada una de esas, en el orden en que se escanean (16-dic-2026). Si ⛔ están todas, ninguna.
      ...nrosDe(x, cant),
      // La caja cerrada de vidrios (BDI) se suma con un botón: no tiene etiqueta que escanear.
      ...(entero(x.caja) > 1 ? { caja: Math.min(TOPE, entero(x.caja)) } : {}),
      // Devolución: el producto viaja en su bolsa con la etiqueta de 10 × 15 (Darío, 15-oct-2026).
      ...(x.bolsa === true ? { bolsa: true } : {}),
      // Las que se sumaron DE MÁS con el PIN de la encargada (Bruno 30-nov) y quién las autorizó, en orden.
      ...(entero(x.deMas) > 0 ? { deMas: Math.min(cant, entero(x.deMas)) } : {}),
      ...(Array.isArray(x.autorizo) && x.autorizo.length ? { autorizo: x.autorizo.map(texto).filter(Boolean).slice(0, TOPE) } : {}),
      // Agregado con «Agregar productos» (Bruno 12-dic-2026): queda para el Historial; en la preparación ⛔ se dice.
      ...(x.manual === true ? { manual: true } : {}),
      // La posición en el depósito, congelada al mandar el pedido: el papel de «Para preparar» la imprime por posición
      // aunque se mire desde otra línea (12-dic-2026).
      ...(texto(x.ubic) ? { ubic: texto(x.ubic).slice(0, 40) } : {}),
    })
  }
  return [...porVid.values()]
}

/**
 * Una prenda DE MÁS con el PIN de la encargada (Bruno 30-nov: «si quieren transferirlo igual … que pueda hacerlo y que cargue su
 * pin»). El lector frena lo que sobra o no está pedido; con el PIN, el renglón sube 1 (o entra con 1) y queda quién autorizó.
 * ⛔ No mira el stock: si el sistema dice que no hay y la prenda está en la mano, justamente es lo que hay que llevar.
 *
 * @param {any[]} pedido
 * @param {{ pid: string, sid: string, sku?: string, barcode?: string, name?: string, size?: string }} x la prenda escaneada
 * @param {string} persona quién autorizó (el usuario del PIN)
 * @returns {any[] | null} el pedido nuevo, o null si la prenda no se puede identificar
 */
export function sumarDeMas(pedido, x, persona) {
  const pid = texto(x && x.pid)
  const sid = texto(x && x.sid)
  if (!pid || !sid || !texto(persona)) return null
  const vid = `${pid}_${sid}`
  const lista = sanearPedido(pedido)
  const prev = lista.find((l) => l.vid === vid)
  if (prev) {
    if (prev.cant >= TOPE) return null
    prev.cant += 1
    prev.deMas = (prev.deMas || 0) + 1
    prev.autorizo = [...(prev.autorizo || []), texto(persona)]
    return lista
  }
  const [nueva] = sanearPedido([{ ...x, cant: 1, deMas: 1, autorizo: [texto(persona)], exhibir: false, soloAlarma: false, paraPedido: 0 }])
  return nueva ? [...lista, nueva] : null
}

/**
 * Cambia cantidades de un armado ya empezado (Darío, 17-oct-2026). Antes el cambio quedaba sólo en
 * la pantalla de la compu donde se hizo: en otra compu, con el mismo usuario, no aparecía. Ahora se
 * guarda en el armado y lo ven todas.
 *
 * - `cambios`: renglones con la cantidad nueva (`cant` 0 = sacarlo). Un renglón que no estaba se suma.
 * - 🔴 Nunca por debajo de lo ya escaneado o transferido: esas prendas ya están en la mano o movidas.
 * - Un renglón en 0 sin nada escaneado se va de la lista.
 *
 * @returns {{ pedido: any[], topes: Record<string, number> }} `topes`: los que no se pudieron bajar
 *   tanto (vid → cantidad con la que quedaron).
 */
export function cambiarCantidades(pedido, cambios, escaneos, transferido) {
  const e = escaneos && typeof escaneos === 'object' ? escaneos : {}
  const tr = transferido && typeof transferido === 'object' ? transferido : {}
  const piso = (vid) => Math.max(entero(e[vid]), entero(tr[vid]), 0)
  const porVid = new Map((Array.isArray(pedido) ? pedido : []).map((l) => [l.vid, { ...l }]))
  /** @type {Record<string, number>} */
  const topes = {}
  for (const x of Array.isArray(cambios) ? cambios : []) {
    const pid = texto(x && x.pid)
    const sid = texto(x && x.sid)
    if (!pid || !sid) continue
    const vid = `${pid}_${sid}`
    const pedida = Math.max(0, Math.min(TOPE, entero(x.cant)))
    const cant = Math.max(pedida, piso(vid))
    if (cant !== pedida) topes[vid] = cant
    const prev = porVid.get(vid)
    if (prev) {
      if (cant > 0) prev.cant = cant
      else porVid.delete(vid)
      // Devolución (12-dic-2026): Empaquetado / Libre se cambia con la preparación abierta, como la cantidad.
      if (cant > 0 && typeof x.bolsa === 'boolean') {
        if (x.bolsa) prev.bolsa = true
        else delete prev.bolsa
      }
      continue
    }
    if (cant < 1) continue
    const [nueva] = sanearPedido([{ ...x, cant }])
    if (nueva) porVid.set(vid, nueva)
  }
  return { pedido: [...porVid.values()], topes }
}

/**
 * Lo escaneado, saneado CONTRA el pedido: sólo variantes pedidas y nunca más de lo pedido. Lo que
 * sobra se frena en la pantalla; acá se vuelve a cortar porque esto es lo que viaja a GN.
 */
export function sanearEscaneos(escaneos, pedido) {
  const out = {}
  const e = escaneos && typeof escaneos === 'object' ? escaneos : {}
  for (const l of pedido) {
    const n = Math.max(0, Math.min(l.cant, entero(e[l.vid])))
    if (n > 0) out[l.vid] = n
  }
  return out
}

/** Las respuestas a «¿no estaba, o lo dejás para después?», sólo de variantes pedidas y de la lista. */
export function sanearFaltantes(faltantes, pedido) {
  const out = {}
  const f = faltantes && typeof faltantes === 'object' ? faltantes : {}
  for (const l of pedido) if (MOTIVOS_FALTANTE.includes(f[l.vid])) out[l.vid] = f[l.vid]
  return out
}

/**
 * ¿Se puede cerrar SIN nada escaneado? (Bruno 29-dic-2026: cuatro productos, ninguno apareció, y ⛔ dejaba cerrar). Sí,
 * cuando cada renglón está contestado y al menos uno es «No encontrada»: así se abre su alerta. Todo «Pendiente» ⛔ es un
 * cierre: la lista se descarta. Lo de un pedido mayorista tampoco: sigue apartado en el Local y volvería a pedirse.
 */
export function cierraSinEscanear(sentido, pedido, faltantes) {
  if (numeroMayorista(sentido) != null) return false
  const f = sanearFaltantes(faltantes, pedido)
  return pedido.length > 0 && pedido.every((l) => f[l.vid]) && pedido.some((l) => f[l.vid] !== 'despues')
}

/**
 * Los ítems de la transferencia de GN: por `product_id` + `size_id` (no por código de barras: el
 * barcode de algunas prendas es el SKU, y dos variantes pueden compartir SKU). Mismo orden que el
 * pedido, para poder leer la respuesta de GN renglón por renglón.
 */
export function itemsTransferencia(pedido, escaneos) {
  const out = []
  for (const l of pedido) {
    const n = escaneos[l.vid] || 0
    if (n > 0) out.push({ vid: l.vid, item: { product_id: Number(l.pid), size_id: Number(l.sid), quantity: n } })
  }
  return out
}

/** Cuánto se pidió, cuánto se escaneó y cuántos renglones quedaron completos. */
export function resumenArmado(pedido, escaneos) {
  let pedidas = 0
  let escaneadas = 0
  let completas = 0
  for (const l of pedido) {
    const n = escaneos[l.vid] || 0
    pedidas += l.cant
    escaneadas += n
    if (n >= l.cant) completas++
  }
  return { pedidas, escaneadas, completas, renglones: pedido.length }
}

/** Fecha de hoy en Argentina, `YYYY-MM-DD`. */
export function fechaAR(ahoraMs = Date.now()) {
  return new Date(ahoraMs - 3 * 3600_000).toISOString().slice(0, 10)
}

/**
 * Por qué GN rechazó un renglón, en palabras del depósito. Las razones son las de la documentación
 * de `POST /inventario/transferencia`.
 */
export function motivoRechazo(reason) {
  switch (reason) {
    case 'stock_insuficiente':
      return 'Sin stock suficiente en el depósito'
    case 'variante_no_en_origen':
      return 'No figura en el depósito'
    case 'barcode_no_encontrado':
      return 'Producto no encontrado'
    case 'item_duplicado':
      return 'Repetida'
    case 'cantidad_invalida':
      return 'Cantidad inválida'
    default:
      return reason ? `Rechazada (${reason})` : 'Rechazada'
  }
}

/**
 * Lo ya transferido en tandas anteriores («Transferir y continuar», la limpieza grande: Darío,
 * 12-oct-2026). Vive adentro de `transfer.transferido` ({ vid: unidades }).
 * @param {unknown} transfer
 * @returns {Record<string, number>}
 */
export function transferidoDe(transfer) {
  /** @type {any} */
  const tr = transfer
  const t = tr && typeof tr === 'object' && tr.transferido && typeof tr.transferido === 'object' ? tr.transferido : {}
  /** @type {Record<string, number>} */
  const out = {}
  for (const [vid, n] of Object.entries(t)) {
    const v = entero(n)
    if (v > 0) out[vid] = v
  }
  return out
}

/** Lo escaneado nunca baja de lo ya transferido: eso ya está en el otro depósito. */
export function conTransferido(escaneos, transferido) {
  const out = { ...escaneos }
  for (const [vid, n] of Object.entries(transferido)) out[vid] = Math.max(out[vid] || 0, n)
  return out
}

/** Lo que falta transferir: lo escaneado menos lo que ya pasó en tandas anteriores. */
export function pendienteDeTransferir(escaneos, transferido) {
  const out = {}
  for (const [vid, n] of Object.entries(escaneos)) {
    const d = n - (transferido[vid] || 0)
    if (d > 0) out[vid] = d
  }
  return out
}

/**
 * De qué depósito de GN a cuál va el armado: «llevar» es depósito → local, «devolver» al revés.
 * Lo usan el pedido a GN y la tanda que queda guardada, para que digan lo mismo.
 */
export function depositosDelArmado(sentido, dep) {
  return vaAlDeposito(sentido) ? [dep.local, dep.deposito] : [dep.deposito, dep.local]
}

/**
 * Los depósitos del armado como los nombra el MOTOR, `[desde, hacia]`. 🔴 En BDI el que repone es `deposito_minorista`: el motor ⛔
 * conoce `deposito` en esa línea y frena el documento. El Depósito Mayorista ⛔ entra en la Reposición (sí en Mover).
 * @param {string} store @param {string} sentido
 */
export function depositosEnMotor(store, sentido) {
  const deposito = store === 'bdi' ? 'deposito_minorista' : 'deposito'
  return vaAlDeposito(sentido) ? ['local', deposito] : [deposito, 'local']
}

/** Suma un mapa { vid: n } a otro. */
export function sumar(a, b) {
  const out = { ...a }
  for (const [vid, n] of Object.entries(b)) out[vid] = (out[vid] || 0) + n
  return out
}

/**
 * El código corto de un armado (`ra<epoch>_<azar>` → `K3X9AB`). Va en la descripción de la
 * transferencia en GN y en el cartel de «sin confirmar»: es lo que se busca en GN para saber si salió.
 * @param {string} id
 */
export function codigoArmado(id) {
  const s = String(id || '')
  const azar = s.includes('_') ? s.slice(s.lastIndexOf('_') + 1) : s.slice(-6)
  return azar.toUpperCase()
}

/**
 * Cuánto puede durar de verdad un «transfiriendo»: el servidor se corta a los 30 s (`maxDuration` de
 * `api/datos.js`). Pasado esto, nadie lo está transfiriendo: quedó TRABADO (el servidor se cortó o no
 * pudo anotar la respuesta) y se resuelve igual que un `revisar`, mirando en GN.
 */
export const TRABADO_MS = 90_000

/** ¿Quedó trabado en `transfiriendo`? (ver `TRABADO_MS`) */
export function trabado(armado, ahoraMs = Date.now()) {
  if (!armado || armado.estado !== 'transfiriendo') return false
  const t = Date.parse(armado.actualizado_en || armado.creado_en || '')
  return Number.isFinite(t) && ahoraMs - t > TRABADO_MS
}
