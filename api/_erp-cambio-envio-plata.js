/**
 * LA PLATA DEL CAMBIO CON ENVÍO (Bruno 14/17-dic-2026, Tablero 2557, parte 3; maqueta v13). ⛔ Archivo `_`: NO es una ruta; lo monta
 * `api/_erp.js`, que deja pasar sólo a quien lo ve (`veCambioEnvio`).
 *
 *   GET  ?recurso=erp&vista=cambio-envio-pagos&marca=…&ventaId=…&id=<cambio>&monto=…    los pagos para «Registrar cobro» y el «Pago posible»
 *   POST { accion: 'cambio-envio-envio', marca, ventaId, id, envio, ref }                el envío que faltaba, o su nuevo monto
 *   POST { accion: 'cambio-envio-forma', …, forma }                                     cómo paga la diferencia
 *   POST { accion: 'cambio-envio-cobrar', …, por, forma?, monto, pago? | encargada: { persona, pin }, nota? }
 *   POST { accion: 'cambio-envio-descartar', …, pago }                                  «No es este»
 *   POST { accion: 'cambio-envio-devolver' | 'cambio-envio-saldo', … }                  la diferencia a favor
 *   POST { accion: 'cambio-envio-devuelta', …, cuenta?, monto }                         Administración ya la devolvió
 *   POST { accion: 'cambio-envio-etiqueta', …, transporte, seguimiento }                  la etiqueta (parte 4; se corrige hasta enviar)
 *   POST { accion: 'cambio-envio-enviar', …, seguimiento }                                «Enviar a preparar»: lo ve Logística, ⛔ vuelve atrás
 *
 * La cuenta y lo que se escribe son del motor (`motor/venta/cambio-envio-plata.mjs`, sql/107). Acá, lo mismo que en la diferencia de un
 * pedido (`api/_erp-diferencia.js`): el pago se vuelve a leer de Mercado Pago y a chequear contra lo que tomó CUALQUIER venta de CUALQUIER
 * marca, y el PIN de la encargada va al final.
 * 🔑 El enlace de Mercado Pago ⛔ llega a «Pagos recibidos» (ahí sólo hay transferencias): se registra con «Comprobante verificado».
 */
import { autorizarConPin } from './_erp-pin.js'
import { mailComprobante, pagoLibre, pagosDesde, porDondeDevolver, tomadosDesde } from './_erp-diferencia.js'
import { abrirTareaCambioEnvio, cerrarTareaCambioEnvio } from './_erp-tarea-devolucion.js'
import { CAMBIO_ENVIO_ABIERTO, esperaPagoCambio, plataDe } from '../lib/erp/cambio-envio.core.js'
import { pagosParaElegir, posiblesDe } from '../lib/erp/diferencia.core.js'

const motorPlata = () => import('../motor/venta/cambio-envio-plata.mjs')
const motorCierre = () => import('../motor/venta/cambio-envio-cierre.mjs')
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const mal = (error, status = 400, codigo) => ({ status, error, ...(codigo ? { codigo } : {}) })
const iso = (x) => new Date(x).toISOString()

/** Los cambios de la venta con lo que la ficha necesita de más: por dónde se puede devolver la diferencia a favor. */
export async function cambiosParaLaFicha(db, ventaId) {
  const { cambiosEnvioDeVenta } = await import('../motor/venta/cambio-envio.mjs')
  const cambios = await cambiosEnvioDeVenta(db, ventaId)
  for (const c of cambios) if (c.estado !== 'cancelado' && c.plata?.favor?.estado === 'pendiente_devolucion') c.devolverPor = await porDondeDevolver(db, ventaId, c.plata.favor.medio_pct > 0)
  return cambios
}

const leer = async ({ marca, ventaId, id }, deps) => {
  if (!UUID.test(String(ventaId || '')) || !UUID.test(String(id || ''))) return mal('Falta el cambio.')
  return deps.conMotor(marca, 'Cambio con envío', async (db) => {
    const cambios = await cambiosParaLaFicha(db, ventaId)
    const c = cambios.find((x) => x.id === String(id).toLowerCase())
    if (!c) return mal('Ese cambio no existe.', 404)
    const [v] = (await db.query(`select v.numero::text as numero, v.marca, o.numero::text as pedido from venta v left join tn_orden o on v.origen_ref = o.tienda || ':' || o.tn_id where v.id = $1`, [ventaId])).rows
    return { c, venta: v }
  })
}

/** Los pagos para elegir y los «Pago posible». `monto`: el que se está por cobrar (con otra forma de pago cambia). */
export async function pagosDelCambio({ marca, ventaId, id, monto }, deps) {
  const l = await leer({ marca, ventaId, id }, deps)
  if (l.status) return l
  const espera = esperaPagoCambio(l.c), objetivo = Number(monto) > 0 ? Number(monto) : espera?.monto
  if (!objetivo) return { pagos: [], posibles: [] }
  const en = iso(l.c.creado_en)
  try {
    const [pagos, tomados] = await Promise.all([pagosDesde(marca, en, Date.now(), deps), tomadosDesde(marca, en, deps)])
    if (!pagos) return { pagos: [], posibles: [], sinCuenta: true }
    const lista = pagosParaElegir({ pagos, tomados, monto: objetivo, cambioEn: en, descartados: plataDe(l.c).descartados })
    return { pagos: lista, posibles: espera ? posiblesDe(lista) : [] }
  } catch (e) {
    console.error('[erp] cambio-envio: pagos', e)
    return mal('No se pudieron leer los pagos: volvé a intentar.', 503)
  }
}

/**
 * La tarea de Administración: la diferencia a favor pedida, o todo lo pagado de un cambio cancelado. Mientras lo ve sólo Bruno ⛔ se abre: la
 * tarea manda a una ficha que Administración todavía ⛔ ve.
 */
export async function tareaDelCambio({ marca, venta, ventaId, cambio, por = [], usuario }, deps) {
  if (!(deps.abierto ?? CAMBIO_ENVIO_ABIERTO)) return { ok: true }
  const monto = plataDe(cambio).pendiente_devolucion
  if (!(monto > 0)) return cerrarTareaCambioEnvio({ ventaId }, deps)
  return abrirTareaCambioEnvio({ marca, linea: venta.marca, ventaId, numero: venta.numero, pedido: venta.pedido, monto, por, cancelado: cambio.estado === 'cancelado', usuario }, deps)
}
/** Al cancelar la venta: la tarea de lo que se cobró por sus cambios (el motor ya los canceló). Lo que falle ⛔ frena nada. */
export async function tareasDeCambios({ marca, venta, usuario }, deps) {
  if (!(deps.abierto ?? CAMBIO_ENVIO_ABIERTO)) return
  try {
    const cambios = await deps.conMotor(marca, 'Cambios de la venta cancelada', (db) => cambiosParaLaFicha(db, venta.id))
    const c = Array.isArray(cambios) ? cambios.find((x) => plataDe(x).pendiente_devolucion > 0) : null
    if (c) await tareaDelCambio({ marca, venta, ventaId: venta.id, cambio: c, usuario }, deps)
  } catch (e) {
    console.error('[erp] cancelar: tarea del cambio con envío', e)
  }
}
const conTarea = (r, t) => ('error' in t ? { ...r, tarea: t } : r)

const PEDIDOS = {
  async 'cambio-envio-envio'({ body, escribir }) {
    return escribir('ponerEnvio', { envio: Number(body.envio) })
  },
  async 'cambio-envio-forma'({ body, escribir }) {
    return escribir('ponerForma', { forma: String(body.forma || '') })
  },
  /** Cobrar, o conectar el pago de una transferencia que se cobró con comprobante. */
  async 'cambio-envio-cobrar'({ marca, body, usuario, l, escribir }, deps) {
    const por = String(body.por || 'Transferencia'), forma = body.forma ? String(body.forma) : undefined, monto = Number(body.monto)
    if (body.pago != null) {
      if (por !== 'Transferencia') return mal('Mercado Pago se cobra con el comprobante verificado.')
      const espera = esperaPagoCambio(l.c), conecta = espera?.que === 'comprobante'
      const p = await pagoLibre({ marca, cambioEn: iso(l.c.creado_en), pagoId: body.pago, monto: conecta ? espera.monto : monto }, deps)
      if (p.status) return p
      return conecta ? escribir('conectarPagoCambio', { pago: p.pago, cobro_id: espera.cobro_id }) : escribir('cobrarCambio', { por, forma, monto, pago: p.pago })
    }
    if (!body.encargada) return mal('Falta el pago recibido o el comprobante verificado.')
    if (l.c.estado !== 'en_curso') return mal('El cambio no está en curso.', 409)
    const nota = String(body.nota ?? '').trim().slice(0, 300) || undefined
    const a = await (deps.autorizar ?? autorizarConPin)({ marca, persona: body.encargada.persona, pin: body.encargada.pin }, deps)
    if (a.status) return a
    const r = await escribir('cobrarCambio', { por, forma, monto, comprobante: { encargada: a.autoriza.usuario, nota } })
    if (r.ok && !r.ya_existia) await mailComprobante({ marca, venta: l.venta, monto: r.cobrado, encargada: a.autoriza.usuario, usuario, nota }, deps)
    return r
  },
  async 'cambio-envio-descartar'({ marca, body, l, escribir }, deps) {
    const p = await pagoLibre({ marca, cambioEn: iso(l.c.creado_en), pagoId: body.pago, monto: esperaPagoCambio(l.c)?.monto ?? 0 }, deps)
    return p.status ? p : escribir('descartarPagoCambio', { pago: p.pago })
  },
  async 'cambio-envio-devolver'({ marca, body, usuario, l, escribir }, deps) {
    const r = await escribir('pedirDevolucionCambio')
    if (!r.ok || r.ya_existia) return r
    const por = (r.cambio.devolverPor ?? []).map((c) => c.nombre)
    return conTarea(r, await tareaDelCambio({ marca, venta: l.venta, ventaId: body.ventaId, cambio: r.cambio, por, usuario }, deps))
  },
  async 'cambio-envio-saldo'({ escribir }) {
    return escribir('dejarSaldoCambio')
  },
  async 'cambio-envio-devuelta'({ body, l, escribir }, deps) {
    const favor = l.c.estado !== 'cancelado'
    if (favor && plataDe(l.c).pendiente_devolucion > 0 && !l.c.devolverPor?.some((c) => c.id === String(body.cuenta))) return mal('Elegí por dónde se devolvió.')
    // Lo de un cambio cancelado vuelve por donde entró cada cobro: ⛔ se elige.
    const r = await escribir('registrarDevolucionCambio', { monto: Number(body.monto), ...(favor ? { cuenta: String(body.cuenta) } : {}) })
    return r.ok ? conTarea(r, await cerrarTareaCambioEnvio({ ventaId: body.ventaId }, deps)) : r
  },
  async 'cambio-envio-etiqueta'({ body, escribir }) {
    return escribir('guardarEtiqueta', { transporte: String(body.transporte || ''), seguimiento: String(body.seguimiento || '') }, motorCierre)
  },
  async 'cambio-envio-enviar'({ body, escribir }) {
    return escribir('enviarAPreparar', { seguimiento: String(body.seguimiento || '') }, motorCierre)
  },
}
export const ACCIONES_CAMBIO_PLATA = Object.keys(PEDIDOS)

/** Una acción de la ficha. Devuelve `{ ok, cambio, … }` o `{ status, error, codigo? }`. */
export async function accionDelCambio({ accion, body, usuario }, deps) {
  const b = body ?? {}, marca = String(b.marca || '')
  const ref = typeof b.ref === 'string' && /^[\w:-]{8,80}$/.test(b.ref) ? b.ref : null
  if (!ref) return mal('Falta la referencia.')
  if (!PEDIDOS[accion]) return mal('Acción desconocida')
  const l = await leer({ marca, ventaId: b.ventaId, id: b.id }, deps)
  if (l.status) return l
  const escribir = async (que, x = {}, de = motorPlata) => {
    const motor = await de()
    return deps.conMotor(marca, 'Cambio con envío · guardar', async (db) => {
      const r = await motor[que](db, { id: l.c.id, marca, usuario, ref, ...x })
      // La ficha se actualiza con esto, ⛔ espera a releer todo: va igual que como la lee.
      return r.ok ? { ...r, cambio: (await cambiosParaLaFicha(db, b.ventaId)).find((c) => c.id === l.c.id) ?? r.cambio } : r
    })
  }
  const r = await PEDIDOS[accion]({ marca, body: b, usuario, l, escribir }, deps)
  return r?.ok === false ? mal(`${String(r.error.mensaje).replace(/\.$/, '')}.`, r.error.codigo === 'NO_ENCONTRADA' ? 404 : 409, r.error.codigo) : r
}

/**
 * Para el cron que conecta pagos solos (`conectarDiferencias`): los cambios tocados en los últimos dos días que esperan una transferencia.
 * `cambio_en`: cuando quedó dicho cuánto se paga (el envío o la forma), ⛔ cuando se cargó. Si ⛔ se pueden leer, ninguno.
 */
export async function cambiosEsperandoPago({ marca }, deps) {
  try {
    const r = await deps.conMotor(marca, 'Cambios que esperan un pago', async (db) => {
      const { rows: [{ hay }] } = await db.query(`select to_regclass('cambio_envio_pago') is not null as hay`)
      if (!hay) return []
      const { cambiosEnvioDeVenta } = await import('../motor/venta/cambio-envio.mjs')
      const ventas = (await db.query(`select distinct c.venta_id::text as id, v.numero::text as numero from cambio_envio c join venta v on v.id = c.venta_id where not c.prueba and c.estado in ('en_curso', 'cancelado', 'cerrado')
        and greatest(c.creado_en, (select max(p.en) from cambio_envio_pago p where p.cambio_id = c.id)) > now() - interval '2 days'`)).rows
      const out = []
      for (const v of ventas) for (const c of await cambiosEnvioDeVenta(db, v.id)) {
        const e = esperaPagoCambio(c)
        if (!e) continue
        const dicho = c.eventos.filter((x) => x.que === 'envio' || x.que === 'forma').at(-1)?.en ?? c.creado_en
        out.push({ cambio_id: c.id, venta_id: c.venta_id, marca, numero: v.numero, que: e.que, monto: e.monto, cambio_en: iso(e.que === 'comprobante' ? c.creado_en : dicho), cobro_en: e.cobro_en, cobro_id: e.cobro_id, forma: c.forma, descartados: c.plata.descartados })
      }
      return out
    })
    return Array.isArray(r) ? r : []
  } catch (e) {
    console.error('[erp] cambio-envio: esperando pago', e?.message ?? e)
    return []
  }
}
/** Conecta un pago a su cambio (el cron). */
export async function conectarCambioSolo(x, pago, deps) {
  const { cobrarCambio, conectarPagoCambio } = await motorPlata()
  const e = { id: x.cambio_id, marca: x.marca, pago, usuario: 'caja-atar', ref: `solo:${pago.id}` }
  return deps.conMotor(x.marca, 'Conectar el pago de un cambio', (db) => (x.que === 'cobrar' ? cobrarCambio(db, { ...e, por: 'Transferencia', monto: x.monto }) : conectarPagoCambio(db, { ...e, cobro_id: x.cobro_id })))
}
