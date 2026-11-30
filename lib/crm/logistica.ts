import { apiFetch } from '../api-fetch'

/**
 * Los pedidos mayoristas de BDI que están en Logística (logistica.arebensrl.com), en el panel de
 * WhatsApp (Darío, 22-oct-2026). Primera tanda: SÓLO mirar — los pedidos en curso del cliente del
 * chat y los pendientes del día en «Hoy».
 *
 * 🔑 **Un pedido entra a Logística recién cuando Darío lo pasa a «Compra pendiente» en GN.** Antes
 * es «Pedido Catálogo» y no está: que el cliente no tenga nada acá no quiere decir que no pidió.
 *
 * 🔑 **Se busca por el cliente de GN, no por la venta**: las ventas llegan al Monitor una vez por
 * día y el pedido de hoy no estaría. El teléfono es el plan B (número nuevo, prospecto).
 *
 * El servidor es `api/_logistica.js`: el navegador nunca ve el token.
 */
const API = '/api/datos?recurso=logistica'

type CodigoTexto = { code: number; label: string }

export type PedidoLogistica = {
  id: number
  gn_number: string | null
  gn_client_id: string | null
  client_name: string
  client_phone: string | null
  sold_at: string | null
  status: CodigoTexto & { since?: string | null }
  dispatch_option: CodigoTexto | null
  label_state: { code: string; label: string }
  missing: string[]
  has_label: boolean
  em: number | string | null
  carrier: { slug: string; label: string } | null
  tracking_number: string | null
  tracking_url: string | null
  tracking_source: string | null
  tracking_needs_manual: boolean
  units: { scanned: number; total: number; complete: boolean }
  dispatched_at: string | null
  url: string
  updated_at: string
  /** Sólo viene si el token puede cargar (`wholesale:write`). */
  shipping?: Envio | null
}

/** Los datos de quien recibe, los mismos de «Datos del cliente» en Logística. Vacío = no cargado. */
export type Envio = Partial<Record<CampoEnvio, string | null>>
export type CampoEnvio =
  | 'first_name'
  | 'last_name'
  | 'dni'
  | 'phone'
  | 'email'
  | 'delivery_type'
  | 'branch_name'
  | 'address'
  | 'locality'
  | 'province'
  | 'zipcode'
  | 'insurance_amount'
  | 'payment_info'
  | 'free_text'

/** Un pedido de la lista de pendientes: lo mismo + el primer paso que falta y la sugerencia. */
export type PendienteLogistica = PedidoLogistica & {
  next_step: { code: string; label: string } | null
  suggestion: {
    dispatch_option: CodigoTexto
    carrier: { slug: string; label: string } | null
    from_gn_number: string | null
    from_date: string | null
  } | null
}

export type Resultado<T> = { t: 'ok'; datos: T } | { t: 'sin-permiso' } | { t: 'error'; motivo: string }

/** Una carga: además del error, el 409 —alguien cambió ese dato en el medio— trae el pedido como quedó. */
export type ResultadoCarga = { t: 'ok'; pedido: PedidoLogistica } | { t: 'cambio'; motivo: string; pedido: PedidoLogistica | null } | { t: 'error'; motivo: string }

export type Catalogos = { dispatch_options: CodigoTexto[]; carriers: { slug: string; label: string }[] }

async function pedir<T>(cuerpo: Record<string, unknown>): Promise<Resultado<T>> {
  try {
    const r = await apiFetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) })
    const d = (await r.json().catch(() => ({}))) as T & { error?: string; detail?: string }
    // El 403 del Monitor (sin acceso a Clientes) esconde el bloque. El de Logística trae `detail`
    // —al token le falta un permiso— y se tiene que ver.
    if (r.status === 403 && !d.detail) return { t: 'sin-permiso' }
    if (!r.ok) return { t: 'error', motivo: d.error || `Error ${r.status} con Logística.` }
    return { t: 'ok', datos: d }
  } catch (e) {
    return { t: 'error', motivo: e instanceof Error ? e.message : String(e) }
  }
}

type Busqueda = { action: 'cliente'; clienteId: number } | { action: 'telefono'; tel: string }

const ADELANTADA_MS = 20_000
const adelantadas = new Map<string, { p: Promise<Resultado<PedidoLogistica[]>>; t: number }>()
// La clave del teléfono son sus dígitos: es lo único que el servidor le pasa a Logística.
const claveDe = (b: Busqueda) => (b.action === 'cliente' ? `c:${b.clienteId}` : `t:${b.tel.replace(/\D/g, '')}`)

function buscar(b: Busqueda): Promise<Resultado<PedidoLogistica[]>> {
  return pedir<{ orders?: PedidoLogistica[] }>(b).then((r) => (r.t === 'ok' ? { t: 'ok', datos: r.datos.orders || [] } : r))
}

/**
 * La búsqueda que `adelantarPedidos` ya largó, si es fresca; si no, una nueva. ⚠️ Se usa UNA vez:
 * después de despachar o cargar la entrega, volver a la ficha tiene que traer el pedido como quedó,
 * no lo que se adelantó antes.
 */
function tomar(b: Busqueda): Promise<Resultado<PedidoLogistica[]>> {
  const k = claveDe(b)
  const e = adelantadas.get(k)
  adelantadas.delete(k)
  return e && Date.now() - e.t < ADELANTADA_MS ? e.p : buscar(b)
}

/**
 * Larga la búsqueda de los pedidos ANTES de que llegue la ficha (Darío, 25-oct-2026: la ficha
 * tardaba ~0,9 s y sus pedidos ~1 s más, porque recién se pedían al dibujarla). La toma
 * `pedidosDelCliente` si le llegan el mismo cliente y el mismo teléfono.
 */
export function adelantarPedidos(clienteId: number | null, tel: string | null): void {
  const bs: Busqueda[] = []
  if (clienteId) bs.push({ action: 'cliente', clienteId })
  if (tel && tel.replace(/\D/g, '').length >= 8) bs.push({ action: 'telefono', tel })
  for (const b of bs) adelantadas.set(claveDe(b), { p: buscar(b), t: Date.now() })
}

/**
 * Los pedidos en curso de un cliente: por su número de GN y, si ahí no hay nada, por teléfono (un
 * pedido de un cliente duplicado en GN cuelga del otro número de cliente).
 *
 * Las dos búsquedas salen JUNTAS y no una detrás de la otra: casi siempre la del número viene vacía,
 * y esperarla para recién ahí preguntar por teléfono costaba ~0,4 s por ficha.
 */
export async function pedidosDelCliente(clienteId: number | null, tel: string | null): Promise<Resultado<PedidoLogistica[]>> {
  const porTel = tel ? tomar({ action: 'telefono', tel }) : null
  if (clienteId) {
    const r = await tomar({ action: 'cliente', clienteId })
    if (r.t !== 'ok') return r
    if (r.datos.length || !porTel) return r
  }
  return porTel || { t: 'ok', datos: [] }
}

/** 4 Despachado y 5 Cancelado: ya no hay nada que hacer con el pedido, aunque a Logística le falte algún dato. */
export const ESTADOS_CERRADOS = [4, 5]

type Pendientes = Resultado<{ count: number; by_step: Record<string, number>; orders: PendienteLogistica[] }>

/** Siempre al servidor: Pedidos (al abrir, cada 2 minutos y con «↻ Actualizar»). Lo que vuelve bien queda para `pendientesRecientes`. */
export function pendientesLogistica(): Promise<Pendientes> {
  const p = (async (): Promise<Pendientes> => {
    const r = await pedir<{ count?: number; by_step?: Record<string, number>; orders?: PendienteLogistica[] }>({ action: 'pendientes' })
    if (r.t !== 'ok') return r
    const orders = (r.datos.orders || []).filter((o) => !ESTADOS_CERRADOS.includes(o.status?.code))
    return { t: 'ok', datos: { count: orders.length, by_step: r.datos.by_step || {}, orders } }
  })()
  const yo = { p, t: Date.now() }
  ultimosPendientes = yo
  p.then((r) => {
    if (r.t !== 'ok' && ultimosPendientes === yo) ultimosPendientes = null
  })
  return p
}

/** ⚡ Cuánto vale una lista de pendientes para la ficha (Darío 18-nov: Logística en la ficha tardaba ~7 s). */
const PENDIENTES_VIGENTES_MS = 60_000
let ultimosPendientes: { p: Promise<Pendientes>; t: number } | null = null

/**
 * La lista de pendientes para LEER (la ficha busca ahí por código y la sugerencia de entrega): la que ya está en camino o
 * llegó hace menos de un minuto —la de Pedidos o la precarga del panel—; si no, una nueva. Lo que se escribe desde la
 * ficha vuelve en el pedido y pisa lo que se ve, así que un minuto de atraso acá no muestra nada viejo.
 */
export function pendientesRecientes(ahora = Date.now()): Promise<Pendientes> {
  if (ultimosPendientes && ahora - ultimosPendientes.t < PENDIENTES_VIGENTES_MS) return ultimosPendientes.p
  return pendientesLogistica()
}

/** Sólo para los tests. */
export function _olvidarPendientes() {
  ultimosPendientes = null
}

let catalogosCache: Promise<Resultado<Catalogos>> | null = null

/** Las formas de entrega y los transportes de Logística. Se piden una vez; un error se vuelve a pedir. */
export function catalogosLogistica(): Promise<Resultado<Catalogos>> {
  if (!catalogosCache) {
    catalogosCache = pedir<Partial<Catalogos>>({ action: 'catalogos' }).then((r) =>
      r.t === 'ok' ? { t: 'ok', datos: { dispatch_options: r.datos.dispatch_options || [], carriers: r.datos.carriers || [] } } : r,
    )
    catalogosCache.then((r) => {
      if (r.t !== 'ok') catalogosCache = null
    })
  }
  return catalogosCache
}

/** El código de la forma «Transporte»: es la única que pide elegir cuál. */
export const TRANSPORTE = 3
/** El estado «Listo»: el pedido está armado y se puede despachar. */
export const LISTO = 3

/**
 * Guardar la forma de entrega de un pedido. Va con lo que el panel VIO (`expected`): si alguien la
 * cambió en el medio, Logística no guarda y devuelve el pedido como quedó. ⛔ No se reintenta solo.
 */
export async function guardarEntrega(p: PedidoLogistica, codigo: number, carrier: string | null): Promise<ResultadoCarga> {
  const cuerpo: Record<string, unknown> = {
    action: 'entrega',
    id: p.id,
    dispatch_option: codigo,
    expected: { dispatch_option: p.dispatch_option?.code ?? null, ...(codigo === TRANSPORTE ? { carrier: p.carrier?.slug ?? null } : {}) },
  }
  if (codigo === TRANSPORTE) cuerpo.carrier = carrier
  try {
    const r = await apiFetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) })
    const d = (await r.json().catch(() => ({}))) as Partial<PedidoLogistica> & { error?: string; order?: PedidoLogistica }
    if (r.status === 409) return { t: 'cambio', motivo: d.error || 'El pedido cambió mientras tanto.', pedido: d.order || null }
    if (!r.ok) return { t: 'error', motivo: d.error || `Error ${r.status} con Logística.` }
    return { t: 'ok', pedido: d as PedidoLogistica }
  } catch (e) {
    return { t: 'error', motivo: e instanceof Error ? e.message : String(e) }
  }
}

async function cargar<T>(cuerpo: Record<string, unknown>): Promise<{ ok: true; d: T } | { ok: false; status: number; motivo: string; pedido: PedidoLogistica | null }> {
  try {
    const r = await apiFetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) })
    const d = (await r.json().catch(() => ({}))) as T & { error?: string; order?: PedidoLogistica }
    if (!r.ok) return { ok: false, status: r.status, motivo: d.error || `Error ${r.status} con Logística.`, pedido: d.order || null }
    return { ok: true, d }
  } catch (e) {
    return { ok: false, status: 0, motivo: e instanceof Error ? e.message : String(e), pedido: null }
  }
}

/** 🏷️ El EM anotado en la hoja del pedido antes de mandarlo a preparar (Darío 30-nov, `api/_logistica-em.js`). */
export type EmAnotado = { numero: string; em: number; por: string | null; en: string; estado: 'anotado' | 'cargado' | 'error'; motivo: string | null }

export async function leerEmAnotado(numero: number): Promise<{ t: 'ok'; nota: EmAnotado | null } | { t: 'error'; motivo: string }> {
  const r = await cargar<{ nota: EmAnotado | null }>({ action: 'em-anotado', numero })
  return r.ok ? { t: 'ok', nota: r.d.nota } : { t: 'error', motivo: r.motivo }
}

/** Anotar el EM (`null` lo saca). Si el pedido ya está en Logística, se carga en el momento. */
export async function anotarEm(numero: number, em: number | null): Promise<{ t: 'ok'; nota: EmAnotado | null } | { t: 'error'; motivo: string }> {
  const r = await cargar<{ nota: EmAnotado | null }>({ action: 'em-anotar', numero, em })
  return r.ok ? { t: 'ok', nota: r.d.nota } : { t: 'error', motivo: r.motivo }
}

export type Traido = { t: 'llego'; pedido: PedidoLogistica } | { t: 'todavia' } | { t: 'ignorado'; motivo: string } | { t: 'error'; motivo: string }

/**
 * «Traelo ya» (Ger 18-nov): Logística relee el pedido del ERP en el momento. `numero` es el del ERP (113 de M-0113).
 * 404 = el ERP todavía no lo tiene en «A preparar» (o Logística no lo leyó): se vuelve a probar. `ignored` = Logística no
 * lo carga y dice por qué (por ejemplo, el ERP lo anuló).
 */
export async function traerPedido(numero: number): Promise<Traido> {
  const r = await cargar<{ result?: string | null; detail?: string | null; pedido?: PedidoLogistica }>({ action: 'traer', numero })
  if (!r.ok) return r.status === 404 || r.status === 502 || r.status === 0 ? { t: 'todavia' } : { t: 'error', motivo: r.motivo }
  if (r.d.result === 'ignored') return { t: 'ignorado', motivo: r.d.detail || 'Logística no lo cargó.' }
  return r.d.pedido ? { t: 'llego', pedido: r.d.pedido } : { t: 'todavia' }
}

/** Las esperas entre intentos de `avisarALogistica` (Ger 19-nov: a los 1, 2 y 4 s, y después dejarlo). */
export const ESPERAS_AVISO_MS = [1000, 2000, 4000]

/**
 * Avisarle a Logística que un pedido YA MANDADO A PREPARAR cambió (Ger 19-nov): lo relee del ERP en ~2 s en vez de esperar su
 * consulta (~14 s). Se llama DESPUÉS de guardar y sin esperarlo: ⛔ frena a quien guardó. Si Logística no contesta o todavía no lo
 * ve, reintenta a los 1, 2 y 4 s y después lo deja: si falla todo, ⛔ se pierde nada, llega igual con su consulta. Un error que no
 * se arregla reintentando (token, límite) corta en el acto. Repetirlo es seguro: Logística lo relee y da lo mismo.
 */
export async function avisarALogistica(numero: number, esperar: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms))): Promise<Traido> {
  let r: Traido = await traerPedido(numero)
  for (const ms of ESPERAS_AVISO_MS) {
    if (r.t !== 'todavia') return r
    await esperar(ms)
    r = await traerPedido(numero)
  }
  return r
}

/** Lee el mensaje del cliente con la IA de Logística. No guarda nada. */
export async function leerMensaje(text: string): Promise<{ t: 'ok'; carrier: string | null; shipping: Envio } | { t: 'error'; motivo: string }> {
  const r = await cargar<{ carrier?: string | null; shipping?: Envio }>({ action: 'interpretar', text })
  return r.ok ? { t: 'ok', carrier: r.d.carrier ?? null, shipping: r.d.shipping || {} } : { t: 'error', motivo: r.motivo }
}

export type DatosEtiqueta = { dispatch_option: number; carrier?: string | null; shipping: Envio }

/** La etiqueta como va a salir, sin guardar nada. Devuelve la imagen lista para un `<img>`. */
export async function vistaPrevia(p: PedidoLogistica, datos: DatosEtiqueta): Promise<{ t: 'ok'; png: string } | { t: 'error'; motivo: string }> {
  const r = await cargar<{ png?: string }>({ action: 'vista-previa', id: p.id, datos })
  return r.ok && r.d.png ? { t: 'ok', png: r.d.png } : { t: 'error', motivo: r.ok ? 'Logística no devolvió la etiqueta.' : r.motivo }
}

/**
 * Guardar los datos y generar la etiqueta, que queda en el pedido para que el depósito la imprima.
 * Va con lo que se VIO de cada dato que cambia: si alguien lo cambió en el medio, no guarda nada.
 */
export async function generarEtiqueta(p: PedidoLogistica, datos: DatosEtiqueta): Promise<ResultadoCarga> {
  const visto = p.shipping || {}
  const expected: Record<string, unknown> = { shipping: {} }
  for (const k of Object.keys(datos.shipping) as CampoEnvio[]) (expected.shipping as Envio)[k] = visto[k] ?? null
  if (datos.dispatch_option !== (p.dispatch_option?.code ?? null)) expected.dispatch_option = p.dispatch_option?.code ?? null
  if ('carrier' in datos && datos.carrier !== (p.carrier?.slug ?? null)) expected.carrier = p.carrier?.slug ?? null
  const r = await cargar<{ order?: PedidoLogistica }>({ action: 'etiqueta', id: p.id, datos, expected })
  if (r.ok) return r.d.order ? { t: 'ok', pedido: r.d.order } : { t: 'error', motivo: 'Logística no devolvió el pedido.' }
  if (r.status === 409) return { t: 'cambio', motivo: r.motivo, pedido: r.pedido }
  return { t: 'error', motivo: r.motivo }
}

/** Cargar el número de EM (Etiqueta Manual de Envío Nube): en EM es lo único que se carga. */
export async function guardarEM(p: PedidoLogistica, em: number): Promise<ResultadoCarga> {
  const visto = p.em == null ? null : Number(p.em)
  const r = await cargar<PedidoLogistica>({ action: 'em', id: p.id, em, expected: { em: visto } })
  if (r.ok) return { t: 'ok', pedido: r.d }
  if (r.status === 409) return { t: 'cambio', motivo: r.motivo, pedido: r.pedido }
  return { t: 'error', motivo: r.motivo }
}

/**
 * Avisar el despacho: el pedido pasa de Listo a Despachado y sale de la lista. En transporte no hace
 * falta cargar el seguimiento antes (Darío, 24-oct-2026: le manda la foto de la guía al cliente).
 */
export async function despachar(p: PedidoLogistica): Promise<ResultadoCarga> {
  const r = await cargar<{ already?: boolean; order?: PedidoLogistica }>({ action: 'despachar', id: p.id })
  if (r.ok) return r.d.order ? { t: 'ok', pedido: r.d.order } : { t: 'error', motivo: 'Logística no devolvió el pedido.' }
  if (r.status === 409) return { t: 'cambio', motivo: r.motivo, pedido: r.pedido }
  return { t: 'error', motivo: r.motivo }
}

/** El paso que falta, en las palabras del panel. En transporte el seguimiento no frena: está listo. */
export function pasoDe(p: PendienteLogistica): string | null {
  if (!p.next_step) return null
  if (p.next_step.code === 'modalidad') return 'Falta elegir la forma de entrega'
  if (esperaSeguimientoDeTransporte(p)) return p.status.code === LISTO ? 'Listo para despachar' : 'Etiqueta lista: falta armar el pedido'
  return p.next_step.label
}

/**
 * ¿Lo que falta lo hacen las chicas del depósito? Un EM con su número cargado y sin el PDF subido
 * espera que lo paguen y suban (Darío, 24-oct-2026: separar lo suyo de lo de ellas). Todo lo demás
 * —forma de entrega, datos, número de EM, despachar— es de quien atiende el chat.
 */
export function esDelDeposito(p: PendienteLogistica): boolean {
  if (!p.next_step || p.next_step.code === 'modalidad' || p.next_step.code === 'datos') return false
  // Transporte con la etiqueta hecha y sin armar: la imprime y lo arma el depósito (24-oct-2026).
  if (esperaSeguimientoDeTransporte(p)) return p.status.code !== LISTO
  return p.dispatch_option?.code === 1 && !!p.em && !p.has_label
}

/**
 * Logística pide el seguimiento como paso siguiente también en transporte, pero ahí no frena nada:
 * Darío despacha con la foto de la guía (24-oct-2026).
 */
function esperaSeguimientoDeTransporte(p: PendienteLogistica): boolean {
  return p.next_step?.code === 'seguimiento' && p.dispatch_option?.code === TRANSPORTE
}

/** Sólo cambia lo que se tocó: un campo igual al que ya tiene el pedido no viaja. */
export function cambiosDeEnvio(antes: Envio | null | undefined, ahora: Envio): Envio {
  const fuera: Envio = {}
  for (const [k, v] of Object.entries(ahora) as [CampoEnvio, string | null][]) {
    const nuevo = (v ?? '').trim() || null
    if (nuevo !== ((antes?.[k] ?? '').trim() || null)) fuera[k] = nuevo
  }
  return fuera
}


/**
 * Lo que hay que hacer con un pedido, en el orden del circuito. Es lo que se pinta en amarillo: lo
 * que está bien no se anuncia.
 */
export function avisosDe(p: PedidoLogistica): string[] {
  const avisos: string[] = []
  if (!p.dispatch_option) avisos.push('Falta elegir la forma de entrega')
  else if (p.dispatch_option.code === 1 && !p.em) avisos.push('Falta cargar el EM')
  if (p.label_state.code === 'falta_datos') avisos.push(p.missing.length ? `Faltan datos: ${p.missing.join(', ')}` : 'Faltan datos para la etiqueta')
  if (p.tracking_needs_manual) avisos.push('No se pudo leer el seguimiento del PDF: cargalo en Logística')
  if (p.status.code === LISTO && !p.units.complete) avisos.push(`Se cerró con ${p.units.scanned} de ${p.units.total} unidades: puede faltar un producto`)
  return avisos
}

/** «Transporte · Via Cargo», «EM 12345», o null si falta elegirla. */
export function entregaDe(p: PedidoLogistica): string | null {
  if (!p.dispatch_option) return null
  const partes = [p.dispatch_option.label]
  if (p.carrier) partes.push(p.carrier.label)
  if (p.dispatch_option.code === 1 && p.em) partes.push(`EM ${p.em}`)
  return partes.join(' · ')
}

/**
 * En qué paso está un pedido, con los cuatro del diseño del 24-oct-2026: lo tuyo es elegir la forma
 * de entrega (en EM, con su número; en transporte y libre, con la etiqueta) y despachar; en el medio
 * trabaja el depósito.
 */
export type PasoPanel = 'forma' | 'em' | 'etiqueta' | 'deposito' | 'despachar'
export function pasoPanel(p: PedidoLogistica): PasoPanel {
  if (!p.dispatch_option) return 'forma'
  const esEM = p.dispatch_option.code === 1
  if (esEM && !p.em) return 'em'
  if (!p.has_label) return esEM ? 'deposito' : 'etiqueta'
  return p.status.code < LISTO ? 'deposito' : 'despachar'
}

/** Lo que dice el renglón gris mientras el pedido está en el depósito. */
export function estadoDeposito(p: PedidoLogistica): string {
  if (p.dispatch_option?.code === 1 && !p.has_label) return 'EM pendiente de pago'
  return p.units.scanned === 0 ? 'Pendiente de preparación' : 'En preparación'
}

/** ¿Va al grupo plegado «En depósito» de Hoy? Lo que pide datos sigue siendo tuyo. */
export function enGrupoDeposito(p: PendienteLogistica): boolean {
  if (esDelDeposito(p)) return true
  return pasoPanel(p) === 'deposito' && p.next_step?.code !== 'datos' && p.next_step?.code !== 'modalidad'
}

/** Cuántas unidades faltan escanear en un pedido que ya cerró (para «· faltan 2»). */
export function faltanUnidades(p: PedidoLogistica): number {
  return p.status.code >= LISTO ? Math.max(0, p.units.total - p.units.scanned) : 0
}

/** La forma de entrega en el renglón de la ficha: «EM 4471203», «Transporte · Via Cargo», o null. */
export function formaCorta(p: PedidoLogistica): string | null {
  if (!p.dispatch_option) return null
  if (p.dispatch_option.code === 1) return p.em ? `EM ${p.em}` : 'EM'
  return [p.dispatch_option.label, p.carrier?.label].filter(Boolean).join(' · ')
}

/**
 * De qué correo es un seguimiento de EM, por cómo es el número (Darío, 24-oct-2026): el de Correo
 * Argentino lleva letras y números; el de Andreani, sólo números. Logística no manda el correo.
 */
export function correoDe(numero: string | null | undefined): 'Correo Argentino' | 'Andreani' | null {
  const n = (numero ?? '').trim()
  if (!n) return null
  return /[A-Za-z]/.test(n) ? 'Correo Argentino' : 'Andreani'
}

/** La página donde se sigue el envío, según el correo (los links que Darío mandaba a mano, 24-oct-2026). */
const LINK_CORREO = {
  'Correo Argentino': (n: string) => `https://www.correoargentino.com.ar/formularios/e-commerce?id=${encodeURIComponent(n)}`,
  Andreani: (n: string) => `https://www.andreani.com/envio/${n}`,
} as const

/**
 * Lo que se le escribe al cliente con el seguimiento de un EM (el panel lo copia; no lo manda). El
 * link depende del correo. Los dos llevan el número adentro (lo confirmó Darío con
 * un envío de cada uno).
 */
export function mensajeSeguimiento(p: PedidoLogistica): string | null {
  const correo = correoDe(p.tracking_number)
  if (!correo) return null
  const nombre = (p.client_name || '').trim().split(/\s+/)[0]
  const saludo = nombre ? `¡Hola ${nombre}!` : '¡Hola!'
  return `${saludo} Te paso el número de seguimiento de tu pedido: ${p.tracking_number}\nLo podés seguir acá: ${LINK_CORREO[correo](p.tracking_number!.trim())}`
}

/** Lo que usó la vez anterior, para la lista de pendientes: «La vez pasada: Transporte · Via Cargo». */
export function sugerenciaDe(p: PendienteLogistica): string | null {
  if (!p.suggestion) return null
  const partes = [p.suggestion.dispatch_option.label]
  if (p.suggestion.carrier) partes.push(p.suggestion.carrier.label)
  return `La vez pasada: ${partes.join(' · ')}`
}
