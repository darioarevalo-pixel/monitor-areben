/**
 * El ÚNICO lugar que habla con `/api/crear-venta` (la superficie irreversible de
 * Sesión de fotos). Port de sfCrearVentas (index.html:9684), sfChequearAnulaciones
 * (9976) y _sfVentaAnulada (9972). Un solo choke point para poder auditarlo.
 *
 * El endpoint (api/crear-venta.js) NO se toca: valida `usuarioValido(user,pass)`
 * server-side y ya está probado en prod por el legacy. Lo único que se migra es el
 * LLAMADOR. Por eso la corrección se reduce a una pregunta verificable OFFLINE:
 * ¿el payload es el MISMO que el del legacy? (tests/sesionfotos-ventas.test.ts,
 * fetch mockeado → cero POST, cero ventas de prueba).
 *
 * Diferencias deliberadas con el legacy, todas para reforzar la seguridad:
 * - loop SECUENCIAL por origen (igual que el legacy @9693, NO Promise.all);
 * - contramedida anti-duplicado: el llamador re-lee la solicitud fresca y aborta
 *   si `s.ventas` ya existe (además del `integration_id` determinístico que el
 *   endpoint ya manda, crear-venta.js:74).
 */

import type { Credencial } from '../sesion'
import { apiFetch } from '../api-fetch'
import { faseCompleta, preparado } from './core'
import type { ItemSolicitud, Origen, Solicitud, VentaGN } from './tipos'

const SF_CREAR_VENTA_API = 'https://monitorareben.vercel.app/api/crear-venta'

/**
 * La credencial viaja adentro del pedido, como siempre. Lo que cambió es que puede ser
 * el par usuario/contraseña o un token del proveedor: `crear-venta.js` acepta los dos y
 * resuelve el mismo perfil. Para una sesión de contraseña el payload es idéntico al de
 * antes, que es lo que verifican los tests de este módulo.
 */
export type CtxVenta = { store: string; cred: Credencial }

export type PedidoVenta = {
  store: string
  origen: Origen
  items: { product_id: string | null; size_id: string | null; quantity: number; unit_price?: number | null }[]
  comments: string
  solicitudId: string
  /** Marca la venta como técnica del Monitor → crear-venta usa el cliente propio de GN (Falla/Cambio/Canje). */
  proposito?: 'falla' | 'cambio' | 'canje'
  /**
   * QUÉ es la solicitud, para que Stunned vaya al ERP y ⛔ a GN (`api/crear-venta.js`, erp-stunned §8.3): fotos o retornable ⇒ salida
   * con vuelta, consumo ⇒ ajuste. La LÍNEA la decide el servidor; sin esto, una prenda de Stunned frena.
   */
  salida?: { kind: 'sesionfotos' | 'solicitudesinternas'; tipo?: string; motivo?: string }
  /** 🆕 Sesión de fotos con la forma del POS: la tanda del lado (1, 2…). Con esto el servidor parte por línea (`salidasPorLinea`). */
  tanda?: number
} & Credencial

/**
 * Motor genérico de armado de pedidos, compartido con Solicitudes internas
 * (convergencia Fase A). Difieren solo en el `comments` y en `incluir` (fotos excluye
 * los ítems `nuevo`; internas los incluye a todos). La salida es byte-idéntica a la de
 * antes (lo verifican los tests de ventas de los dos módulos).
 */
export function construirPedidos(s: Solicitud, ctx: CtxVenta, opts: { comments: string; incluir?: (i: ItemSolicitud) => boolean; cantidad?: (i: ItemSolicitud) => number; salida?: PedidoVenta['salida'] }): PedidoVenta[] {
  const incluir = opts.incluir ?? (() => true)
  const cantidad = opts.cantidad ?? ((i) => i.qty)
  const origenes = (['deposito', 'local'] as Origen[]).filter((o) => s.items.some((i) => i.origen === o && incluir(i)))
  return origenes.map((origen) => ({
    store: ctx.store,
    origen,
    items: s.items.filter((i) => i.origen === origen && incluir(i)).map((i) => ({ product_id: i.pid, size_id: i.sid, quantity: cantidad(i) })),
    comments: opts.comments,
    solicitudId: s.id,
    ...(opts.salida ? { salida: opts.salida } : {}),
    ...ctx.cred,
  }))
}

/** Los orígenes con ítems VENDIBLES (no-nuevos). Port del filtro de sfCrearVentas @9690. */
export function origenesVendibles(s: Solicitud): Origen[] {
  return (['deposito', 'local'] as Origen[]).filter((o) => s.items.some((i) => i.origen === o && !i.nuevo))
}

/**
 * Los pedidos de venta, uno por origen. Byte-idéntico al body que arma
 * sfCrearVentas @9694-9697: los ítems `nuevo` NO entran (no existen en GN).
 */
export function construirPedidosVenta(s: Solicitud, ctx: CtxVenta): PedidoVenta[] {
  // Solo lo efectivamente PREPARADO por escaneo (verif): los no encontrados durante la separación NO
  // entran a la venta (ni descuentan stock). Cantidad = lo preparado, no lo pedido. Decisión de Bruno.
  return construirPedidos(s, ctx, {
    comments: `Sesión de fotos — ${s.descripcion || ''} — solicitud ${s.id} (Monitor)`,
    incluir: (i) => !i.nuevo && preparado(s, i) > 0,
    cantidad: (i) => preparado(s, i),
    salida: { kind: 'sesionfotos' },
  })
}

/**
 * `erp`: lo de una línea que ya está en el ERP (`erp_corte`), que ⛔ va a GN sino al ERP (`api/crear-venta.js`): la falla y el consumo como ajuste (A-N), la sesión de fotos y
 * la retornable como salida con vuelta (S-N). En la solicitud, la `venta` que vuelve trae `erp` (ver `VentaGN`).
 */
export type RespuestaEnvio = { ok: boolean; venta?: VentaGN; erp?: { ajuste?: number; salida?: number; linea?: string; ya?: boolean; docs?: Array<{ linea: string; numero: number; ref: string }> }; error?: string }
/** Envía un pedido. Inyectable para testear la orquestación sin POST. */
export type EnviarVenta = (pedido: PedidoVenta) => Promise<RespuestaEnvio>

/** El envío real a `/api/crear-venta`. Formatea el error igual que el legacy @9699. */
export const enviarVentaFetch: EnviarVenta = async (pedido) => {
  try {
    const r = await fetch(SF_CREAR_VENTA_API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(pedido) })
    const d = await r.json()
    if (d.ok) return { ok: true, venta: d.venta, ...(d.erp ? { erp: d.erp } : {}) }
    return { ok: false, error: `${d.error || ''}${d.detalle ? ' — ' + JSON.stringify(d.detalle).slice(0, 200) : ''}` }
  } catch {
    return { ok: false, error: 'error de conexión' }
  }
}

export type ResultadoVentas = { ventas: Partial<Record<Origen, VentaGN>>; errores: string[] }

/**
 * Crea las ventas de una solicitud, SECUENCIALMENTE por origen (dos POST en
 * paralelo pueden descontar stock inconsistente). Port de sfCrearVentas @9693-9701.
 * No persiste ni re-lee: eso lo hace el llamador (que además chequea el duplicado).
 */
export async function crearVentas(s: Solicitud, ctx: CtxVenta, enviar: EnviarVenta = enviarVentaFetch): Promise<ResultadoVentas> {
  return enviarPedidos(construirPedidosVenta(s, ctx), enviar)
}

/**
 * Envía una lista de pedidos SECUENCIALMENTE (dos POST en paralelo pueden descontar
 * stock inconsistente) y arma el resultado. Compartido con Solicitudes internas.
 */
export async function enviarPedidos(pedidos: PedidoVenta[], enviar: EnviarVenta = enviarVentaFetch): Promise<ResultadoVentas> {
  const ventas: Partial<Record<Origen, VentaGN>> = {}
  const errores: string[] = []
  for (const pedido of pedidos) {
    const r = await enviar(pedido)
    if (r.ok && r.venta) ventas[pedido.origen] = r.venta
    else errores.push(`${pedido.origen}: ${r.error || ''}`)
  }
  return { ventas, errores }
}

// ── Anulaciones (read-only en GN) ────────────────────────────────────────────────

export type EstadoVentaGN = { ok?: boolean; existe?: boolean; active?: boolean; archived?: boolean } | null

/**
 * Consulta el estado de una venta en GN (`accion:'estado'`, read-only).
 *
 * 🔑 **Va con `apiFetch` y no con `fetch` pelado, y eso cambió el 13-ago-2026.** Esta rama del
 * handler contestaba arriba del `exigirUsuario`, o sea sin login y con el CORS abierto que tiene
 * `crear-venta.js`: cualquiera podía preguntar por una venta arbitraria usando nuestro token de
 * Gestión Nube, e ir enumerando `ventaId`. Que sea de sólo lectura no la hacía pública — lee de
 * nuestra cuenta. Se corre a esta función porque siempre corrió adentro del Monitor, con sesión
 * abierta: mandar el sobre no le cuesta nada.
 */
export async function consultarEstadoGN(store: string, ventaId: number | string): Promise<EstadoVentaGN> {
  try {
    const r = await apiFetch(SF_CREAR_VENTA_API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accion: 'estado', store, ventaId }) })
    return (await r.json()) as EstadoVentaGN
  } catch {
    return null
  }
}

/**
 * Anota en el registro del monitor (`gn_venta_monitor`) que la venta se anuló. El servidor le vuelve a
 * preguntar a GN antes de anotar. Ventas anteriores al registro contestan 404: no es un error, no hay
 * nada que anotar. Devuelve si quedó anotada.
 */
export async function anotarAnulada(store: string, ventaId: number | string, nota?: string): Promise<boolean> {
  try {
    const r = await apiFetch(SF_CREAR_VENTA_API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accion: 'anulada', store, ventaId, nota }) })
    const d = await r.json()
    return !!d?.ok
  } catch {
    return false
  }
}

/** ¿La venta está anulada en GN? Ante la duda (error/desconocido), NO. Port de _sfVentaAnulada @9972. */
export function ventaAnulada(resp: EstadoVentaGN): boolean {
  if (!resp || !resp.ok) return false
  return resp.existe === false || resp.active === false || resp.archived === true
}

export type Consultar = (store: string, ventaId: number | string) => Promise<EstadoVentaGN>

/**
 * IDs de solicitudes a cerrar: las que tienen ventas y TODAS sus ventas están
 * anuladas en GN, y además ya completaron la devolución (no cierra hasta que
 * volvió todo). Port de sfChequearAnulacionesTodas @9976-9990. `consultar`
 * inyectable para testear sin red.
 */
export async function idsParaCerrar(sols: Solicitud[], store: string, consultar: Consultar = consultarEstadoGN): Promise<string[]> {
  return idsParaCerrarCon(sols, store, { requiereDevolucion: (s) => faseCompleta(s, 'devolucion') }, consultar)
}

/** Forma mínima que necesita `idsParaCerrarCon`. */
type SolCerrable = { id: string; estado: string; ventas?: Partial<Record<Origen, VentaGN>> }

/**
 * Genérico de "qué solicitudes cerrar": las que pasan `incluir`, tienen ventas y TODAS
 * están anuladas en GN, y (si se pide) completaron la devolución. Fotos pide devolución
 * completa; internas filtra `retornable` y NO pide devolución. Compartido (Fase A).
 */
export async function idsParaCerrarCon<T extends SolCerrable>(
  sols: T[],
  store: string,
  opts: { incluir?: (s: T) => boolean; requiereDevolucion?: (s: T) => boolean },
  consultar: Consultar = consultarEstadoGN,
): Promise<string[]> {
  const incluir = opts.incluir ?? (() => true)
  // 🔑 Una solicitud con algo en el ERP (una línea cortada, `venta.erp`) ⛔ se cierra por GN: GN ⛔ tiene esa venta y contestaría «no existe» = anulada.
  const pend = sols.filter((s) => incluir(s) && s.estado !== 'cerrada' && s.ventas && (['deposito', 'local'] as Origen[]).some((o) => s.ventas![o]?.id) && !Object.values(s.ventas).some((v) => v?.erp))
  const cerrar: string[] = []
  await Promise.all(
    pend.map(async (s) => {
      const ventas = (['deposito', 'local'] as Origen[]).map((o) => s.ventas![o]).filter((v): v is VentaGN => !!v && !!v.id)
      const res = await Promise.all(ventas.map((v) => consultar(store, v.id)))
      const okDev = opts.requiereDevolucion ? opts.requiereDevolucion(s) : true
      if (res.length && res.every(ventaAnulada) && okDev) cerrar.push(s.id)
    }),
  )
  return cerrar
}

/**
 * 🆕 «Cerrar preparación» de un lado (Sesión de fotos con la forma del POS): el pedido de su salida en Areben Gestión, sólo con lo
 * escaneado que todavía ⛔ salió (`pedidoDeLado`). `null` si no hay nada con variante: el lado cierra sin salida.
 */
export function pedidoCierreLado(s: Solicitud, origen: Origen, pedido: { tanda: number; items: Array<{ product_id: string; size_id: string; quantity: number }> }, ctx: { store: string; cred?: Credencial }): PedidoVenta | null {
  if (!pedido.items.length) return null
  return {
    store: ctx.store,
    origen,
    items: pedido.items.map((i) => ({ product_id: i.product_id, size_id: i.size_id, quantity: i.quantity })),
    comments: `Sesión de fotos — ${s.descripcion || ''} — solicitud ${s.id} (Monitor)`,
    solicitudId: s.id,
    salida: { kind: 'sesionfotos' },
    tanda: pedido.tanda,
    ...(ctx.cred || {}),
  } as PedidoVenta
}

/** Las salidas que contestó Areben Gestión (una por línea). Una respuesta sin `docs` (un servidor viejo) trae una sola. */
export function docsDeRespuesta(r: RespuestaEnvio, ref: string): Array<{ linea: string; numero?: number; ref: string }> {
  if (r.erp?.docs?.length) return r.erp.docs.map((d) => ({ linea: d.linea, numero: d.numero, ref: d.ref }))
  if (r.erp?.salida && r.erp.linea) return [{ linea: r.erp.linea, numero: r.erp.salida, ref }]
  return []
}

/**
 * 🆕 El envío de «Cerrar preparación»: con la SESIÓN (`apiFetch` manda `x-monitor-auth`, que `crear-venta.js` acepta en
 * `exigirUsuario`), ⛔ con contraseña — la pantalla nueva ⛔ la pide (Bruno 12-dic: «sin contraseña»). Mismo formato de
 * respuesta y de error que `enviarVentaFetch`.
 */
export const enviarConSesion: EnviarVenta = async (pedido) => {
  try {
    const r = await apiFetch(SF_CREAR_VENTA_API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(pedido) })
    const d = await r.json()
    if (d.ok) return { ok: true, venta: d.venta, ...(d.erp ? { erp: d.erp } : {}) }
    return { ok: false, error: `${d.error || ''}${d.detalle ? ' — ' + JSON.stringify(d.detalle).slice(0, 200) : ''}` }
  } catch {
    return { ok: false, error: 'error de conexión' }
  }
}

/**
 * La salida de UN lado al cerrar su preparación: arma el pedido (sólo lo escaneado que ⛔ salió), lo manda y devuelve las
 * salidas que anotó Areben Gestión. `docs: []` = no había nada con variante (cierra sin salida). ⛔ Persiste: lo hace quien
 * llama, con `cerrarPreparacion` sobre la solicitud re-leída.
 *
 * 🔴 Una respuesta OK SIN salida del ERP (la venta de GN de antes del corte) ⛔ se acepta: la forma del POS es sólo para las
 * líneas que ya van por Areben Gestión, y dejar el lado cerrado sin salida sería mover stock sin documento.
 */
export async function salidaDeLado(
  s: Solicitud,
  origen: Origen,
  pedido: { tanda: number; items: Array<{ product_id: string; size_id: string; quantity: number }> },
  ctx: { store: string; refFallback: string },
  enviar: EnviarVenta = enviarConSesion,
): Promise<{ docs: Array<{ linea: string; numero?: number; ref: string }> } | { error: string }> {
  const p = pedidoCierreLado(s, origen, pedido, { store: ctx.store })
  if (!p) return { docs: [] }
  const r = await enviar(p)
  if (!r.ok) return { error: r.error || 'Areben Gestión no contestó.' }
  const docs = docsDeRespuesta(r, ctx.refFallback)
  if (!docs.length) return { error: 'Areben Gestión no anotó la salida: no se cerró la preparación.' }
  return { docs }
}
