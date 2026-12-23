/**
 * COBRAR O DEVOLVER LA DIFERENCIA DE «CAMBIAR PRODUCTO» desde la ficha de la venta (Bruno 14/16-dic-2026, Tablero 2556, maqueta v11
 * https://claude.ai/artifact/GnSR6WsB4oi6w1i2bJzmUS y la carpeta `cobro-diferencia-cambio`). ⛔ Archivo `_`: NO es una ruta; lo monta `api/_erp.js`.
 *
 *   GET  ?recurso=erp&vista=diferencia-pagos&marca=…&id=UUID      los pagos de Mercado Pago para «Registrar cobro» y el «Pago posible»
 *   GET  ?recurso=erp&vista=diferencia-posibles&marca=…           qué ventas de la lista tienen un «Pago posible»
 *   POST { accion: 'diferencia-cobrar', marca, ventaId, forma, monto, pago? | encargada: { persona, pin }, nota?, ref }
 *   POST { accion: 'diferencia-descartar', marca, ventaId, pago, ref }                     «No es este»
 *   POST { accion: 'diferencia-editar', marca, ventaId, bonificacion?, forma?, encargada?, ref }
 *   POST { accion: 'diferencia-motivo', marca, ventaId, motivo, ref }
 *   POST { accion: 'diferencia-devolver' | 'diferencia-saldo', marca, ventaId, ref }       a favor de la clienta
 *   POST { accion: 'diferencia-devuelta', marca, ventaId, cuenta, monto, ref }             Administración ya la devolvió
 *
 * La cuenta y lo que se escribe son del motor (`motor/venta/diferencia.mjs`, sql/105). Acá:
 * 🔑 el pago se vuelve a leer de Mercado Pago y a chequear contra lo que ya tomó CUALQUIER venta de CUALQUIER marca: ⛔ se cree lo que
 *    manda el navegador; 🔑 el PIN de la encargada va al final (un intento fallido ⛔ se gasta en algo que igual ⛔ salía).
 */
import { createClient } from '@supabase/supabase-js'
import { cfgDeMarca } from './_recepciones-base.js'
import { cuentasDe, pagosDelDia, usosDe } from './_pagos-recibidos.js'
import { pagosTomados } from './_pagos-diferencias.js'
import { alertasSinStock } from './_erp-alerta-sin-stock.js'
import { abrirTareaDiferencia, cerrarTareaDiferencia } from './_erp-tarea-devolucion.js'
import { autorizarConPin } from './_erp-pin.js'
import { cambiosEsperandoPago, conectarCambioSolo } from './_erp-cambio-envio-plata.js'
import { MOTIVOS } from '../lib/erp/cambio-tn.core.js'
import { USUARIO_SOLO, conectarSolos, diasDeLaDiferencia, posiblesDe, pagosParaElegir } from '../lib/erp/diferencia.core.js'
import { diaArgentino } from '../lib/envios/portal.core.js'
import { mailAlerta } from '../lib/caja/otra-cuenta.core.js'
import { pedirAvisoInterno } from '../lib/mailer/aviso.core.js'

const motorDif = () => import('../motor/venta/diferencia.mjs')
const MARCAS = ['bdi', 'zattia']
const UUID = /^[0-9a-f-]{36}$/i
const DIA_MS = 86_400_000
const sinCuenta = { status: 409, error: 'Esta tienda no tiene la cuenta de Mercado Pago conectada.' }
const noSeLee = { status: 503, error: 'No se pudieron leer los pagos: volvé a intentar.' }

const base = (marca, deps) => { const c = cfgDeMarca(marca); return (deps?.supabase ?? createClient)(c.url, c.key) }
const deMotor = (r) => ({ status: r.error.codigo === 'NO_ENCONTRADA' ? 404 : r.error.codigo === 'FALTA_PIN' ? 403 : 409, error: `${r.error.mensaje}.`.replace(/\.\.$/, '.'), codigo: r.error.codigo })

/** Los pagos que entraron a la cuenta de la marca desde el día antes del cambio. null = sin cuenta de Mercado Pago. */
export async function pagosDesde(marca, cambioEn, ahora, deps) {
  if (deps?.leerPagos) return deps.leerPagos({ marca, cambioEn, ahora })
  const sb = base(marca, deps)
  const usos = await usosDe(sb, marca)
  if (!usos.length) return null
  const dias = await Promise.all(diasDeLaDiferencia(cambioEn, ahora, diaArgentino).map((d) => pagosDelDia(sb, usos, d)))
  const vistos = new Set()
  return dias.flatMap((x) => x.pagos).filter((p) => !vistos.has(String(p.id)) && vistos.add(String(p.id)))
}
/** Lo tomado por otras ventas: desde dos días antes que el pago más viejo que se ofrece. */
export const tomadosDesde = (marca, cambioEn, deps) => (deps?.leerTomados ?? pagosTomados)({ desde: new Date(Date.parse(cambioEn) - 3 * DIA_MS).toISOString(), marca, supabase: deps?.supabase })

/**
 * La diferencia para la ficha (`venta-extra`): la cuenta del motor + por dónde se puede devolver. null si ⛔ tuvo un cambio.
 * Por dónde (Bruno 15-dic): pagó con tarjeta ⇒ por donde pagó; pagó por transferencia (Pago Nube, con su descuento) ⇒ Transferencia o Pago Nube.
 */
export async function diferenciaParaLaFicha(db, ventaId) {
  const { diferenciaDe } = await motorDif()
  const d = await diferenciaDe(db, { venta_id: ventaId })
  if (!d) return null
  const q = async (sql, p) => (await db.query(sql, p)).rows
  const nombres = new Map((await q(`select p.id::text as id, c.nombre from venta_pago_vigente p join cuenta_cobro c on c.id = p.cuenta_cobro_id where p.venta_id = $1`, [ventaId])).map((r) => [r.id, r.nombre]))
  const devolverPor = d.pendiente < -0.01 ? await porDondeDevolver(db, ventaId, d.favor?.medio_pct > 0) : []
  return { ...d, eventos: d.eventos.map((e) => ({ ...e, cuenta: e.venta_pago_id ? nombres.get(e.venta_pago_id) ?? null : null })), devolverPor }
}
/** Las cuentas por donde puede volver la plata de una venta, la primera es la elegida. `conTransferencia`: la compra tuvo su descuento. */
export async function porDondeDevolver(db, ventaId, conTransferencia) {
  const { cuentaDeForma } = await motorDif()
  const q = async (sql, p) => (await db.query(sql, p)).rows
  const pagadas = await q(`select c.id::text as id, c.nombre, c.medio, v.marca from venta_pago_vigente p join cuenta_cobro c on c.id = p.cuenta_cobro_id join venta v on v.id = p.venta_id
      where p.venta_id = $1 and c.medio not in ('saldo', 'cuenta', 'entrega') group by 1, 2, 3, 4 having sum(p.monto) > 0 order by sum(p.monto) desc, 2`, [ventaId])
  const transf = conTransferencia && pagadas.length
    ? cuentaDeForma(pagadas[0].marca, 'Transferencia', await q(`select id::text as id, nombre, medio, marca, activa from cuenta_cobro where marca = $1`, [pagadas[0].marca])) : null
  return [...(transf ? [{ id: String(transf.id), nombre: 'Transferencia' }] : []), ...pagadas.filter((p) => p.id !== String(transf?.id)).map((p) => ({ id: p.id, nombre: p.nombre }))]
}

const leerDif = (marca, ventaId, deps) => deps.conMotor(marca, 'Diferencia', async (db) => {
  const { diferenciaDe } = await motorDif()
  const d = await diferenciaDe(db, { venta_id: ventaId })
  if (!d) return { status: 404, error: 'La venta no tiene un cambio de producto.' }
  const [v] = (await db.query('select numero::text as numero, marca, deposito from venta where id = $1', [ventaId])).rows
  return { d, venta: v }
})
/** Lo que espera su pago: lo que falta cobrar por transferencia, o un cobro con comprobante que todavía ⛔ tiene el suyo. */
function esperaPago(d) {
  if (d.estado === 'a_cobrar') return { que: 'cobrar', monto: d.pendiente }
  const c = d.cobros.filter((k) => k.forma === 'Transferencia' && !k.mp_pago_id).at(-1)
  return c ? { que: 'comprobante', monto: c.monto, venta_pago_id: c.venta_pago_id, cobro_en: c.en } : null
}

/** Los pagos para elegir y los «Pago posible». `monto`: el que se está por cobrar (con otra forma de pago cambia). */
export async function pagosDeLaDiferencia({ marca, id, monto }, deps) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Marca inválida' }
  if (!UUID.test(String(id || ''))) return { status: 400, error: 'Venta inválida' }
  const l = await leerDif(marca, id, deps)
  if (l.status) return l
  const espera = esperaPago(l.d)
  if (!espera) return { pagos: [], posibles: [] }
  const objetivo = Number(monto) > 0 ? Number(monto) : espera.monto
  try {
    const [pagos, tomados] = await Promise.all([pagosDesde(marca, l.d.cambio.en, Date.now(), deps), tomadosDesde(marca, l.d.cambio.en, deps)])
    if (!pagos) return { pagos: [], posibles: [], sinCuenta: true }
    const lista = pagosParaElegir({ pagos, tomados, monto: objetivo, cambioEn: l.d.cambio.en, descartados: l.d.descartados })
    return { pagos: lista, posibles: l.d.forma === 'Efectivo' && espera.que === 'cobrar' ? [] : posiblesDe(lista) }
  } catch (e) {
    console.error('[erp] diferencia: pagos', e)
    return noSeLee
  }
}

/** Las que esperan una transferencia, de la vista del motor. Sin la tabla (antes de la migración), ninguna. */
async function pendientesDe(marca, deps) {
  return deps.conMotor(marca, 'Diferencias pendientes', async (db) => {
    const { hayDiferencias } = await motorDif()
    if (!await hayDiferencias(db)) return []
    return (await db.query(`select d.venta_id::text as venta_id, d.numero::text as numero, 'cobrar' as que, d.pendiente::float as monto, d.cambio_en, null::timestamptz as cobro_en, null::text as venta_pago_id,
          array(select x.mp_pago_id from venta_diferencia x where x.venta_id = d.venta_id and x.que = 'descarte') as descartados
        from venta_diferencia_vigente d where d.pendiente > 0.01 and not d.prueba and coalesce(d.forma, 'Transferencia') = 'Transferencia'
      union all
      select d.venta_id::text, d.numero::text, 'comprobante', c.monto::float, d.cambio_en, c.en, c.venta_pago_id::text,
          array(select x.mp_pago_id from venta_diferencia x where x.venta_id = d.venta_id and x.que = 'descarte')
        from venta_diferencia_vigente d join venta_diferencia c on c.venta_id = d.venta_id and c.que = 'cobro' and c.mp_pago_id is null and c.detalle->>'forma' = 'Transferencia'
        where not d.prueba and c.en > now() - interval '2 days'
          and not exists (select 1 from venta_diferencia y where y.que = 'pago_conectado' and y.venta_pago_id = c.venta_pago_id)`)).rows
  })
}
const masViejo = (l) => new Date(Math.min(...l.map((d) => new Date(d.cambio_en).getTime()))).toISOString()
const iso = (d) => ({ ...d, cambio_en: new Date(d.cambio_en).toISOString(), cobro_en: d.cobro_en ? new Date(d.cobro_en).toISOString() : undefined })

/** Para la lista de Ventas: las ventas con un «Pago posible». */
export async function ventasConPagoPosible({ marca }, deps) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Marca inválida' }
  const p = await pendientesDe(marca, deps)
  if (!Array.isArray(p)) return p
  const cobrar = p.filter((d) => d.que === 'cobrar').map(iso)
  if (!cobrar.length) return { ventas: [] }
  try {
    const [pagos, tomados] = await Promise.all([pagosDesde(marca, masViejo(cobrar), Date.now(), deps), tomadosDesde(marca, masViejo(cobrar), deps)])
    return { ventas: cobrar.filter((d) => posiblesDe(pagosParaElegir({ pagos: pagos ?? [], tomados, monto: d.monto, cambioEn: d.cambio_en, descartados: d.descartados })).length).map((d) => d.venta_id) }
  } catch (e) {
    console.error('[erp] diferencia: posibles', e)
    return { ventas: [] }
  }
}

/** El mail en el momento de un «Comprobante verificado», el mismo de la Caja y del cambio. El que ⛔ sale ⛔ frena nada. */
export async function mailComprobante({ marca, venta, monto, encargada, usuario, nota }, deps) {
  if (deps.mail) return deps.mail({ marca, venta, monto, encargada, usuario, nota })
  try {
    let configurada = null
    try { configurada = (await cuentasDe(base(marca, deps), marca)).cuentas.find((c) => c.enUso)?.nombre ?? null } catch { /* el nombre es una ayuda */ }
    const m = mailAlerta({ que: 'comprobante', tipo: 'cambio', marca: venta.marca.toUpperCase(), configurada, autoriza: encargada, por: usuario, nota,
      venta: { erp_numero: venta.numero, espera_monto: monto, total: monto, creada_en: new Date().toISOString(), renglones: [] } })
    const para = String(process.env.MAIL_CAJA_A || 'brunoarevalo@arebensrl.com,darioarevalo@arebensrl.com').split(',').map((x) => x.trim()).filter(Boolean)
    const r = await pedirAvisoInterno({ url: process.env.MAILER_URL, key: process.env.MAILER_TICKET_KEY, fetch }, { para, ...m })
    if (!r.ok) console.error('[erp] diferencia: mail del comprobante', r.motivo)
  } catch (e) {
    console.error('[erp] diferencia: mail del comprobante', e)
  }
}

/** El pago que eligió la persona, releído de Mercado Pago y libre. `{ pago }` o `{ status, error }`. */
/** `propia`: cómo nombra `pagosTomados` a la venta que lo pide; su mismo pago ⛔ está tomado por otra. */
export async function pagoLibre({ marca, cambioEn, pagoId, monto, propia = [] }, deps) {
  let pagos, tomados
  try {
    ;[pagos, tomados] = await Promise.all([pagosDesde(marca, cambioEn, Date.now(), deps), tomadosDesde(marca, cambioEn, deps)])
  } catch (e) {
    console.error('[erp] diferencia: pago', e)
    return noSeLee
  }
  if (!pagos) return sinCuenta
  const p = pagosParaElegir({ pagos, tomados, monto, cambioEn, cuantos: Infinity }).find((x) => x.id === String(pagoId))
  if (!p) return { status: 409, error: 'Ese pago ya no está en Mercado Pago.' }
  if (p.tomado && !propia.includes(p.tomadoPor)) return { status: 409, error: `Ese pago ya está en ${p.tomadoPor ? `la venta ${p.tomadoPor}` : 'otra venta'}.`, codigo: 'PAGO_TOMADO' }
  return { pago: { id: p.id, monto: p.monto, cuando: p.cuando, origen: p.origen } }
}

/** La venta o el cambio de una corrección (sql/134): cuándo fue y cómo la nombra `pagosTomados`. */
async function ventaDeCorreccion(db, marca, id) {
  const [v] = (await db.query('select numero::text as numero, marca, ocurrida_en from venta where id = $1', [id])).rows
  return v ? { en: new Date(v.ocurrida_en).toISOString(), propia: [`#${v.numero}`, ...(v.marca === 'stunned' ? [`Stunned #${v.numero}`] : [])] } : null
}

/** Los pagos para «Corregir forma de pago» a Transferencia y «Conectar pago» (Bruno 23-dic, Tablero 2271): los de la diferencia, alrededor de la venta. */
export async function pagosDeCorreccion({ marca, id, monto }, deps) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Marca inválida' }
  if (!UUID.test(String(id || ''))) return { status: 400, error: 'Venta inválida' }
  if (!(Number(monto) > 0)) return { status: 400, error: 'Monto inválido' }
  const v = await deps.conMotor(marca, 'Pagos de la corrección', async (db) => (await ventaDeCorreccion(db, marca, id)) ?? { status: 404, error: 'No está esa venta.' })
  if (v.status) return v
  try {
    const [pagos, tomados] = await Promise.all([pagosDesde(marca, v.en, Date.now(), deps), tomadosDesde(marca, v.en, deps)])
    if (!pagos) return { pagos: [], sinCuenta: true }
    const deOtras = new Map([...tomados].filter(([, por]) => !v.propia.includes(por)))
    return { pagos: pagosParaElegir({ pagos, tomados: deOtras, monto: Number(monto), cambioEn: v.en }) }
  } catch (e) {
    console.error('[erp] corrección: pagos', e)
    return noSeLee
  }
}

/** El pago que eligió la persona para un cobro de esa venta, releído y libre: `{ pago }` o `{ status, error }`. */
export async function pagoDeCorreccion(db, { marca, id, pagoId, monto }, deps) {
  if (!/^\d{5,25}$/.test(String(pagoId ?? ''))) return { status: 400, error: 'Pago inválido' }
  const v = await ventaDeCorreccion(db, marca, id)
  if (!v) return { status: 404, error: 'No está esa venta.' }
  return pagoLibre({ marca, cambioEn: v.en, pagoId, monto, propia: v.propia }, deps)
}

const PEDIDOS = {
  /** Cobrar: con el pago elegido, con «Comprobante verificado», o en efectivo. Si ya se cobró con comprobante, conecta el pago. */
  async 'diferencia-cobrar'({ marca, body, usuario, ref, l }, deps) {
    const { cobrarDiferencia, conectarPago } = await motorDif()
    const { d, venta } = l
    const forma = String(body.forma || d.forma || 'Transferencia')
    const escribir = (fn, x) => deps.conMotor(marca, 'Cobrar la diferencia', (db) => fn(db, { venta_id: body.ventaId, usuario, ref, ...x }))
    if (body.pago != null) {
      const espera = esperaPago(d)
      if (!espera) return { status: 409, error: 'La diferencia ya está cobrada.' }
      const p = await pagoLibre({ marca, cambioEn: d.cambio.en, pagoId: body.pago, monto: espera.monto }, deps)
      if (p.status) return p
      return espera.que === 'cobrar' ? escribir(cobrarDiferencia, { forma, monto: Number(body.monto), pago: p.pago }) : escribir(conectarPago, { pago: p.pago, venta_pago_id: espera.venta_pago_id })
    }
    if (forma === 'Efectivo') return escribir(cobrarDiferencia, { forma, monto: Number(body.monto) })
    if (!body.encargada) return { status: 400, error: 'Falta el pago recibido o el comprobante verificado.' }
    if (d.estado !== 'a_cobrar') return { status: 409, error: 'La diferencia ya está cobrada.' }
    const nota = String(body.nota ?? '').trim().slice(0, 300) || undefined
    const a = await (deps.autorizar ?? autorizarConPin)({ marca, persona: body.encargada.persona, pin: body.encargada.pin }, deps)
    if (a.status) return a
    const r = await escribir(cobrarDiferencia, { forma, monto: Number(body.monto), comprobante: { encargada: a.autoriza.usuario, nota } })
    if (r.ok && !r.ya_existia) await mailComprobante({ marca, venta, monto: r.cobrado, encargada: a.autoriza.usuario, usuario, nota }, deps)
    return r
  },
  async 'diferencia-descartar'({ marca, body, usuario, ref, l }, deps) {
    const espera = esperaPago(l.d)
    const p = await pagoLibre({ marca, cambioEn: l.d.cambio.en, pagoId: body.pago, monto: espera?.monto ?? 0 }, deps)
    if (p.status) return p
    const { descartarPago } = await motorDif()
    return deps.conMotor(marca, 'No es este pago', (db) => descartarPago(db, { venta_id: body.ventaId, pago: p.pago, usuario, ref }))
  },
  async 'diferencia-editar'({ marca, body, usuario, ref, l }, deps) {
    const { editarDiferencia } = await motorDif()
    if (!l.d.editable) return { status: 409, error: 'La diferencia ya está cerrada.' }
    const conBonif = body.bonificacion != null && Math.abs(Number(body.bonificacion) - l.d.bonificacion) > 0.009
    let encargada
    if (conBonif) {
      if (!(Number(body.bonificacion) >= 0 && Number(body.bonificacion) <= l.d.bruto + 0.01)) return { status: 400, error: 'Esa bonificación no va.' }
      if (!body.encargada) return { status: 400, error: 'La bonificación necesita el PIN de la encargada.' }
      const a = await (deps.autorizar ?? autorizarConPin)({ marca, persona: body.encargada.persona, pin: body.encargada.pin }, deps)
      if (a.status) return a
      encargada = a.autoriza.usuario
    }
    return deps.conMotor(marca, 'Editar la diferencia', (db) => editarDiferencia(db, { venta_id: body.ventaId, ...(conBonif ? { bonificacion: Number(body.bonificacion), encargada } : {}), ...(body.forma ? { forma: String(body.forma) } : {}), usuario, ref }))
  },
  async 'diferencia-motivo'({ marca, body, usuario, ref, l }, deps) {
    if (!MOTIVOS.includes(body.motivo)) return { status: 400, error: 'Falta el motivo.' }
    const { editarMotivo } = await motorDif()
    const r = await deps.conMotor(marca, 'Editar el motivo', (db) => editarMotivo(db, { venta_id: body.ventaId, motivo: body.motivo, usuario, ref }))
    if (!r.ok || r.ya_existia) return r
    // A «Sin stock», la misma Alerta de stock que abre el cambio.
    const alertas = body.motivo === 'Sin stock' && r.ajuste && !r.ajuste.deshecho
      ? await alertasSinStock({ marca, linea: l.venta.marca, deposito: r.deposito, items: r.salieron.map((x) => ({ product_id: x.product_id, size_id: x.size_id, nombre: null })), pedido: r.pedido, venta: r.numero, usuario, que: `motivo del cambio ${r.numero}` }, deps)
      : []
    return { ok: true, diferencia: r.diferencia, ajuste: r.ajuste, alertas }
  },
  async 'diferencia-devolver'({ marca, body, usuario, ref, l }, deps) {
    const { pedirDevolucion } = await motorDif()
    let por = []
    const r = await deps.conMotor(marca, 'Devolver la diferencia', async (db) => {
      const x = await pedirDevolucion(db, { venta_id: body.ventaId, usuario, ref })
      if (x.ok) por = ((await diferenciaParaLaFicha(db, body.ventaId))?.devolverPor ?? []).map((c) => c.nombre)
      return x
    })
    if (!r.ok || r.ya_existia) return r
    const t = await abrirTareaDiferencia({ marca, linea: l.venta.marca, ventaId: body.ventaId, numero: r.numero, pedido: r.pedido, monto: r.monto, por, usuario }, deps)
    return 'error' in t ? { ...r, tarea: t } : r
  },
  async 'diferencia-saldo'({ marca, body, usuario, ref }, deps) {
    const { dejarSaldo } = await motorDif()
    return deps.conMotor(marca, 'Saldo a favor de la diferencia', (db) => dejarSaldo(db, { venta_id: body.ventaId, usuario, ref }))
  },
  async 'diferencia-devuelta'({ marca, body, usuario, ref }, deps) {
    const { registrarDevolucion } = await motorDif()
    const r = await deps.conMotor(marca, 'Registrar la devolución de la diferencia', async (db) => {
      const d = await diferenciaParaLaFicha(db, body.ventaId)
      if (d?.estado === 'pendiente_devolucion' && !d.devolverPor.some((c) => c.id === String(body.cuenta))) return { status: 400, error: 'Elegí por dónde se devolvió.' }
      return registrarDevolucion(db, { venta_id: body.ventaId, cuenta: String(body.cuenta), monto: Number(body.monto), usuario, ref })
    })
    if (!r.ok) return r
    const t = await cerrarTareaDiferencia({ ventaId: body.ventaId }, deps)
    return 'error' in t ? { ...r, tarea: t } : r
  },
}
export const ACCIONES_DIFERENCIA = Object.keys(PEDIDOS)

/** Una acción de la ficha. Devuelve `{ ok, diferencia, … }` o `{ status, error, codigo? }`. */
export async function accionDeDiferencia({ accion, body, usuario }, deps) {
  const b = body ?? {}
  const marca = String(b.marca || '')
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Marca inválida' }
  if (!UUID.test(String(b.ventaId || ''))) return { status: 400, error: 'Venta inválida' }
  const ref = typeof b.ref === 'string' && /^[\w:-]{8,80}$/.test(b.ref) ? b.ref : null
  if (!ref) return { status: 400, error: 'Falta la referencia.' }
  if (!PEDIDOS[accion]) return { status: 400, error: 'Acción desconocida' }
  const l = await leerDif(marca, b.ventaId, deps)
  if (l.status) return l
  const r = await PEDIDOS[accion]({ marca, body: b, usuario, ref, l }, deps)
  return r?.ok === false ? deMotor(r) : r
}

/**
 * El cron (cada 5 min, `api/_caja-atar.js`): conecta SOLO el pago del mismo monto que entró hasta 15 minutos después del cambio, y el de un
 * cobro con comprobante. Con cualquier duda ⛔: queda como «Pago posible» en la ficha.
 */
export async function conectarDiferencias({ marca, ahora = Date.now() }, deps) {
  // Los cambios con envío compiten por los mismos pagos: van JUNTOS, o dos del mismo monto se llevarían cada uno el suyo sin duda.
  const [dif, cambios] = [await pendientesDe(marca, deps), await (deps.cambiosPendientes ?? cambiosEsperandoPago)({ marca }, deps)]
  const p = [...(Array.isArray(dif) ? dif : []), ...cambios]
  // El pago tiene que haber entrado en la ventana: pasados dos días ⛔ va a aparecer uno nuevo ahí adentro.
  const pendientes = p.map(iso).filter((d) => d.que === 'comprobante' || Date.parse(d.cambio_en) > ahora - 2 * DIA_MS)
  if (!pendientes.length) return { pendientes: 0, conectadas: 0 }
  const desde = masViejo(pendientes)
  const [pagos, tomados, esperando] = await Promise.all([
    pagosDesde(marca, desde, ahora, deps), tomadosDesde(marca, desde, deps),
    deps.esperandoEnCaja ? deps.esperandoEnCaja(marca) : esperandoEnLaCaja(marca, ahora, deps),
  ])
  if (!pagos) return { pendientes: pendientes.length, conectadas: 0, sinCuenta: true }
  const { cobrarDiferencia, conectarPago } = await motorDif()
  let conectadas = 0
  for (const x of conectarSolos({ pendientes, pagos, tomados, esperando })) {
    const pago = pagosParaElegir({ pagos: [x.pago], tomados, monto: x.monto, cambioEn: x.cambio_en })[0]
    const e = { venta_id: x.venta_id, pago: { id: pago.id, monto: pago.monto, cuando: pago.cuando, origen: pago.origen }, usuario: USUARIO_SOLO, ref: `solo:${pago.id}` }
    const r = x.cambio_id ? await conectarCambioSolo(x, e.pago, deps) : await deps.conMotor(marca, 'Conectar la diferencia', (db) => (x.que === 'cobrar' ? cobrarDiferencia(db, { ...e, forma: 'Transferencia', monto: x.monto }) : conectarPago(db, { ...e, venta_pago_id: x.venta_pago_id })))
    if (r.ok) conectadas++
    else console.warn(`[caja-atar] diferencia de la venta ${x.numero}: ${r.error?.codigo ?? r.error}`)
  }
  return { pendientes: pendientes.length, conectadas }
}

/** Los montos de las ventas de la Caja que todavía esperan su transferencia: compiten por el mismo pago. */
async function esperandoEnLaCaja(marca, ahora, deps) {
  const r = await base(marca, deps).from('caja_venta').select('espera_monto, estado, mp_cruce').eq('store', marca).is('mp_pago_id', null).not('espera_monto', 'is', null)
    .or('estado.eq.esperando_pago,mp_cruce.eq.comprobante').gte('creada_en', new Date(ahora - DIA_MS / 2).toISOString())
  if (r.error) throw new Error(r.error.message)
  return (r.data || []).map((v) => Number(v.espera_monto))
}
