/**
 * LA PLATA DEL CAMBIO CON ENVÍO (Bruno 14/17-dic-2026, Tablero 2557, parte 3; maqueta v13). ⛔ Archivo `_`: NO es una ruta; lo monta
 * `api/_erp.js`, que deja pasar sólo a quien lo ve (`veCambioEnvio`).
 *
 *   GET  ?recurso=erp&vista=cambio-envio-pagos&marca=…&ventaId=…&id=<cambio>&monto=…    los pagos para «Registrar cobro» y el «Pago posible»
 *   POST { accion: 'cambio-envio-envio', marca, ventaId, id, envio, precarga?, precarga_vuelta?, ref }   el envío que faltaba, o su nuevo monto; con los números de precarga
 *   POST { accion: 'cambio-envio-forma', …, forma }                                     cómo paga la diferencia
 *   POST { accion: 'cambio-envio-cobrar', …, por, forma?, monto, saldo?, gift?: { codigo, monto }, pago? | encargada: { persona, pin }, nota? }
 *   POST { accion: 'cambio-envio-gift', …, codigo }                                     cuánto tiene esa gift card (⛔ escribe)
 *   POST { accion: 'cambio-envio-descartar', …, pago }                                  «No es este»
 *   POST { accion: 'cambio-envio-devolver' | 'cambio-envio-saldo', … }                  la diferencia a favor
 *   POST { accion: 'cambio-envio-desestimar', …, encargada: { persona, pin } }          la clienta la deja
 *   POST { accion: 'cambio-envio-agregar', …, variantes: [id] } · { accion: 'cambio-envio-sacar', …, n }     productos de más
 *   POST { accion: 'cambio-envio-devuelta', …, cuenta?, monto }                         Administración ya la devolvió
 *   POST { accion: 'cambio-envio-etiqueta', …, transporte, seguimiento?, archivo?, seguimiento_vuelta?, archivo_vuelta? }   la(s) etiqueta(s); lo que ⛔ viene queda igual
 *   POST { accion: 'cambio-envio-recibir', …, deposito, estado: 'vender' | 'falla' } · { accion: 'cambio-envio-no-volvio', … }
 *   POST { accion: 'cambio-envio-enviar', …, seguimiento }                                «Enviar a preparar»: lo ve Logística, ⛔ vuelve atrás
 *
 * La cuenta y lo que se escribe son del motor (`motor/venta/cambio-envio-plata.mjs`, sql/107). Acá, lo mismo que en la diferencia de un
 * pedido (`api/_erp-diferencia.js`): el pago se vuelve a leer de Mercado Pago y a chequear contra lo que tomó CUALQUIER venta de CUALQUIER
 * marca, y el PIN de la encargada va al final.
 * 🔑 El enlace de Mercado Pago ⛔ llega a «Pagos recibidos» (ahí sólo hay transferencias): se registra con «Comprobante verificado».
 */
import { createClient } from '@supabase/supabase-js'
import { autorizarConPin } from './_erp-pin.js'
import { catalogoDe, entranDe } from './_erp-catalogo-tn.js'
import { cfgDeMarca } from './_recepciones-base.js'
import { pathnameDeBlob } from './_blob.js'
import { mailComprobante, pagoLibre, pagosDesde, porDondeDevolver, tomadosDesde } from './_erp-diferencia.js'
import { abrirTareaCambioEnvio, cerrarTareaCambioEnvio } from './_erp-tarea-devolucion.js'
import { CAMBIO_ENVIO_ABIERTO, esperaPagoCambio, plataDe } from '../lib/erp/cambio-envio.core.js'
import { pagosParaElegir, posiblesDe } from '../lib/erp/diferencia.core.js'
import { esCodigo, estadoGift, normalizarCodigo } from '../lib/caja/gift.core.js'
import { hoyAR } from '../lib/agenda/correo-diario.core.js'

const motorPlata = () => import('../motor/venta/cambio-envio-plata.mjs')
const motorCambio = () => import('../motor/venta/cambio-envio.mjs')
const motorCierre = () => import('../motor/venta/cambio-envio-cierre.mjs')
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const mal = (error, status = 400, codigo) => ({ status, error, ...(codigo ? { codigo } : {}) })
const iso = (x) => new Date(x).toISOString()
/** Qué marcas viven en cada base. */
export const LINEAS_DE = { bdi: ['bdi'], zattia: ['zattia', 'stunned'] }

/** Tienda Nube se entera al minuto (el envío puntual del motor); si el aviso falla, lo cubre el de cada hora. */
export async function avisarStock(marca, deps) {
  try {
    await deps.conMotor('bdi', 'Cambio con envío · aviso de stock', async (pg) => {
      const { avisar } = await import('../motor/evento.mjs')
      await avisar(pg, { tipo: 'stock-tn-puntual', clave: marca, origen: 'cambio-envio' })
      return {}
    })
  } catch (e) { console.error(`[erp] cambio-envio: no se pudo avisar el stock de ${marca}: ${e?.message ?? e}`) }
}

/** Los cambios de la venta con lo que la ficha necesita de más: por dónde se devuelve la diferencia a favor y el saldo que puede cubrir la que falta. */
export async function cambiosParaLaFicha(db, ventaId) {
  const { cambiosEnvioDeVenta } = await import('../motor/venta/cambio-envio.mjs')
  const cambios = await cambiosEnvioDeVenta(db, ventaId)
  for (const c of cambios) if (c.estado !== 'cancelado' && c.plata?.favor?.estado === 'pendiente_devolucion') c.devolverPor = await porDondeDevolver(db, ventaId, c.plata.favor.medio_pct > 0)
  // El REDESPACHO lleva su reclamo a terceros (sql/124): va pegado al cambio, así cada acción lo devuelve como lo lee la ficha.
  if (cambios.some((c) => c.motivo === 'Redespacho')) {
    const { reclamosDeVentas } = await import('../motor/venta/reclamo-tercero.mjs')
    const reclamos = await reclamosDeVentas(db, [ventaId])
    for (const c of cambios) if (c.motivo === 'Redespacho') c.reclamo = reclamos.find((r) => r.cambio_id === c.id) ?? null
  }
  const cubre = cambios.filter((c) => c.plata?.por_cubrir > 0)
  if (cubre.length) {
    const { saldoDeCliente } = await motorPlata()
    const v = (await db.query('select cliente_id::text, marca, prueba from venta where id = $1', [ventaId])).rows[0]
    const hay = await saldoDeCliente(db, v)
    for (const c of cubre) c.saldoFavor = Math.max(hay, 0)
  }
  return cambios
}

const leer = async ({ marca, ventaId, id }, deps) => {
  if (!UUID.test(String(ventaId || '')) || !UUID.test(String(id || ''))) return mal('Falta el cambio.')
  return deps.conMotor(marca, 'Cambio con envío', async (db) => {
    const cambios = await cambiosParaLaFicha(db, ventaId)
    const c = cambios.find((x) => x.id === String(id).toLowerCase())
    if (!c) return mal('Ese cambio no existe.', 404)
    const [v] = (await db.query(`select v.numero::text as numero, v.marca, o.numero::text as pedido from venta v left join tn_orden o on v.origen_ref = o.tienda || ':' || o.tn_id where v.id = $1 and v.marca = any($2)`, [ventaId, LINEAS_DE[marca]])).rows
    return v ? { c, venta: v } : mal('Ese cambio no existe.', 404)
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
/** Lo que cambia el disponible se le avisa a la tienda. */
const conStock = async (r, l, deps) => { if (r.ok && !r.ya_existia) await avisarStock(l.venta.marca, deps); return r }
const conTarea = (r, t) => ('error' in t ? { ...r, tarea: t } : r)

const PEDIDOS = {
  async 'cambio-envio-envio'({ body, escribir }) {
    const codigo = (k) => (body[k] === undefined ? {} : { [k]: String(body[k] ?? '') })
    return escribir('ponerEnvio', { envio: Number(body.envio), ...codigo('precarga'), ...codigo('precarga_vuelta') })
  },
  async 'cambio-envio-forma'({ body, escribir }) {
    return escribir('ponerForma', { forma: String(body.forma || '') })
  },
  /** Cobrar, o conectar el pago de una transferencia que se cobró con comprobante. */
  async 'cambio-envio-cobrar'({ marca, body, usuario, l, escribir }, deps) {
    const por = String(body.por || 'Transferencia'), forma = body.forma ? String(body.forma) : undefined, monto = Number(body.monto)
    const saldo = Number(body.saldo) > 0 ? Number(body.saldo) : undefined, conGift = Number(body.gift?.monto) > 0
    const codigo = conGift ? normalizarCodigo(body.gift.codigo) : null
    if (conGift && !esCodigo(codigo)) return mal('Ese número no es de una gift card.', 400, 'GIFT')
    const cubre = { ...(saldo ? { saldo } : {}), ...(conGift ? { gift: { codigo, monto: Number(body.gift.monto) } } : {}) }
    // El saldo y la gift card cubrieron todo: ⛔ hay transferencia que buscar.
    if (monto === 0 && (saldo || conGift)) return escribir('cobrarCambio', { por, forma, monto: 0, ...cubre })
    if (body.pago != null) {
      if (por !== 'Transferencia') return mal('Mercado Pago se cobra con el comprobante verificado.')
      const espera = esperaPagoCambio(l.c), conecta = espera?.que === 'comprobante'
      const p = await pagoLibre({ marca, cambioEn: iso(l.c.creado_en), pagoId: body.pago, monto: conecta ? espera.monto : monto }, deps)
      if (p.status) return p
      return conecta ? escribir('conectarPagoCambio', { pago: p.pago, cobro_id: espera.cobro_id }) : escribir('cobrarCambio', { por, forma, monto, ...cubre, pago: p.pago })
    }
    if (!body.encargada) return mal('Falta el pago recibido o el comprobante verificado.')
    if (l.c.estado !== 'en_curso') return mal('El cambio no está en curso.', 409)
    const nota = String(body.nota ?? '').trim().slice(0, 300) || undefined
    const a = await (deps.autorizar ?? autorizarConPin)({ marca, persona: body.encargada.persona, pin: body.encargada.pin }, deps)
    if (a.status) return a
    const r = await escribir('cobrarCambio', { por, forma, monto, ...cubre, comprobante: { encargada: a.autoriza.usuario, nota } })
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
  async 'cambio-envio-desestimar'({ marca, body, escribir }, deps) {
    if (!body.encargada) return mal('Hace falta el PIN de la encargada.')
    const a = await (deps.autorizar ?? autorizarConPin)({ marca, persona: body.encargada.persona, pin: body.encargada.pin }, deps)
    return a.status ? a : escribir('desestimarCambio', { encargada: a.autoriza.usuario })
  },
  /** Lo que le queda a la gift card, para mostrarlo antes de cobrar. Las reglas las vuelve a mirar la base al usarla. */
  async 'cambio-envio-gift'({ body, l }, deps) {
    const codigo = normalizarCodigo(body.codigo)
    if (l.venta.marca !== 'zattia') return mal('La gift card es sólo de Zattia.', 409)
    if (!esCodigo(codigo)) return mal('Ese número no es de una gift card.', 400, 'GIFT')
    const cfg = cfgDeMarca('zattia')
    const { data, error } = await (deps.supabase ?? createClient)(cfg.url, cfg.key).from('caja_gift_card').select('estado, saldo, vence_en').eq('store', 'zattia').eq('codigo', codigo).maybeSingle()
    if (error) return mal('No se pudo leer la gift card: volvé a intentar.', 503)
    const estado = data ? estadoGift(data, hoyAR()) : null
    if (estado !== 'activa') return mal({ vencida: 'La gift card está vencida.', agotada: 'La gift card no tiene saldo.', anulada: 'La gift card está anulada.' }[estado] ?? (estado ? 'La gift card no está activa.' : 'Esa gift card no existe.'), 409, 'GIFT')
    return { ok: true, saldo: Number(data.saldo) }
  },
  async 'cambio-envio-agregar'({ marca, body, l, escribir }, deps) {
    const variantes = Array.isArray(body.variantes) ? body.variantes.slice(0, 30).map(String) : []
    if (!variantes.length || !variantes.every((x) => /^\d{1,18}$/.test(x))) return mal('Faltan los productos.')
    const items = await deps.conMotor(marca, 'Cambio con envío · catálogo', async (db) => ({ lista: await catalogoDe(db, l.venta.marca) }))
    if (items.status) return items
    const entra = entranDe(items.lista, variantes)
    if (!entra) return mal('Ese producto no está vinculado en Areben Gestión.', 409)
    return conStock(await escribir('agregarAlCambio', { entra }, motorCambio), l, deps)
  },
  async 'cambio-envio-sacar'({ body, l, escribir }, deps) {
    return conStock(await escribir('sacarDelCambio', { n: Number(body.n) }, motorCambio), l, deps)
  },
  async 'cambio-envio-devuelta'({ body, l, escribir }, deps) {
    const favor = l.c.estado !== 'cancelado'
    if (favor && plataDe(l.c).pendiente_devolucion > 0 && !l.c.devolverPor?.some((c) => c.id === String(body.cuenta))) return mal('Elegí por dónde se devolvió.')
    // Lo de un cambio cancelado vuelve por donde entró cada cobro: ⛔ se elige.
    const r = await escribir('registrarDevolucionCambio', { monto: Number(body.monto), ...(favor ? { cuenta: String(body.cuenta) } : {}) })
    return r.ok ? conTarea(r, await cerrarTareaCambioEnvio({ ventaId: body.ventaId }, deps)) : r
  },
  async 'cambio-envio-etiqueta'({ body, escribir }) {
    const x = { transporte: String(body.transporte || '') }
    for (const k of ['seguimiento', 'seguimiento_vuelta']) if (body[k] !== undefined) x[k] = String(body[k] || '')
    for (const k of ['archivo', 'archivo_vuelta']) if (body[k] !== undefined) {
      // Sólo lo que se subió acá: lo lee Logística y lo abre quien prepara.
      if (body[k] !== null && !pathnameDeBlob(body[k])?.startsWith('etiquetas/')) return mal('El archivo de la etiqueta no es válido.')
      x[k] = body[k]
    }
    return escribir('guardarEtiqueta', x, motorCierre)
  },
  async 'cambio-envio-enviar'({ body, escribir }) {
    return escribir('enviarAPreparar', { seguimiento: String(body.seguimiento || '') }, motorCierre)
  },
  async 'cambio-envio-recibir'({ body, l, escribir }, deps) {
    return conStock(await escribir('recibirCambio', { deposito: String(body.deposito || ''), ...(Array.isArray(body.renglones) ? { renglones: body.renglones } : { estado: String(body.estado || '') }) }, motorCierre), l, deps)
  },
  async 'cambio-envio-no-volvio'({ escribir }) {
    return escribir('noVolvioCambio', {}, motorCierre)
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
      const r = await motor[que](db, { id: l.c.id, marca: l.venta.marca, usuario, ref, ...x })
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
        out.push({ cambio_id: c.id, venta_id: c.venta_id, marca, linea: c.marca ?? marca, numero: v.numero, que: e.que, monto: e.monto, cambio_en: iso(e.que === 'comprobante' ? c.creado_en : dicho), cobro_en: e.cobro_en, cobro_id: e.cobro_id, forma: c.forma, descartados: c.plata.descartados })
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
  const e = { id: x.cambio_id, marca: x.linea ?? x.marca, pago, usuario: 'caja-atar', ref: `solo:${pago.id}` }
  return deps.conMotor(x.marca, 'Conectar el pago de un cambio', (db) => (x.que === 'cobrar' ? cobrarCambio(db, { ...e, por: 'Transferencia', monto: x.monto }) : conectarPagoCambio(db, { ...e, cobro_id: x.cobro_id })))
}
