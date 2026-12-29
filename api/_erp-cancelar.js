/**
 * «CANCELAR» UNA VENTA CON MOTIVO desde la ficha (Bruno 14-dic-2026; maqueta aprobada https://claude.ai/artifact/BVAmCzCa7AE2EY3yaqmrjv).
 * ⛔ Archivo `_`: NO es una ruta; lo monta `api/_erp.js` (acciones `cancelar` y `registrar-devolucion`). La regla pura vive en
 * `lib/erp/cancelar.core.js`.
 *
 * Orden al cancelar (lo primero que falla frena lo que sigue):
 *   1. Leer la venta y adónde iría lo vendido (`vueltaDe` con el estado del pedido de TN): ya salió ⇒ ⛔; empaquetado con «Sin stock» ⇒ ⛔.
 *   2. Anularla con el motivo: la MISMA anulación de siempre (`anularVentaPropia`: devolución, vuelta, la fila de la Caja).
 *   3. «Sin stock», con todo vuelto al stock: el AJUSTE − de lo que falta en la ubicación de la venta (como «Cambiar producto»).
 *   4. La «Alerta de stock» si al producto le quedan unidades en otra ubicación (`api/_erp-alerta-sin-stock.js`, la misma).
 *   5. Una venta de Tienda Nube con «Devolver la plata» ⇒ «Pendiente de devolución» (motor sql/104), hasta que Administración la
 *      devuelve en Tienda Nube y la registra.
 * 🔴 Tienda Nube ⛔ se toca (Bruno 14-dic: «Si no devuelve la plata, mejor a mano, y lo hace admin con la devolucion, me da miedo que
 * por haber cancelado piensen que esta devuelto»). Cuando Administración cancela en TN, el aviso llega con la venta YA anulada y el
 * motor ⛔ hace nada (`aplicarPlan`: `YA_ANULADA`).
 * Si 3, 4 o 5 fallan, la venta YA está anulada: se dice, ⛔ se deshace.
 */
import { frenoDeCancelar, leerCancelar, quedaPendienteDeDevolucion, renglonesSinStock } from '../lib/erp/cancelar.core.js'
import { alertasSinStock } from './_erp-alerta-sin-stock.js'
import { ajustarNoEncontrado, incidenciaParaStock } from './_erp-no-encontrado.js'
import { separarNoEncontrados } from '../lib/erp/no-encontrado.core.js'
import { tareasDeCambios } from './_erp-cambio-envio-plata.js'
import { abrirTareaDevolucion, cerrarTareaDevolucion, cerrarTareaDiferencia } from './_erp-tarea-devolucion.js'

const UUID = /^[0-9a-f-]{36}$/i

/** Las líneas VIGENTES de la venta (lo sacado por una corrección ⛔ cuenta), como en «Cambiar producto». */
const SQL_LINEAS = `select l.id::text, l.product_id::text, l.size_id::text,
    l.cantidad + coalesce((select sum(d.cantidad) from venta_linea d where d.linea_origen_id = l.id), 0) as quedan
  from venta_linea l where l.venta_id = $1 and l.cantidad > 0 order by l.n`

/**
 * @param {{ marca: string, body: any, usuario: string|null }} x
 * @param {{ conMotor: Function, anular: Function, supabase?: Function }} deps  `anular` = `anularVentaPropia` de `_erp.js`
 */
export async function cancelarVentaPropia({ marca, body, usuario }, deps) {
  const c = leerCancelar(body)
  if ('error' in c) return { status: 400, error: c.error }

  // 1. La venta, el pedido de TN y (con «Sin stock») las líneas marcadas.
  const leido = await deps.conMotor(marca, 'Cancelar', async (db) => {
    const [v] = (await db.query('select id, numero::text as numero, marca, origen, origen_ref, deposito, estado from venta where id = $1', [c.ventaId])).rows
    if (!v) return { status: 404, error: 'La venta no existe.' }
    if (v.estado === 'anulada') return { status: 409, error: 'Ya está anulada.' }
    const { vueltaDe } = await import('../motor/venta/devolucion.core.mjs')
    const [tienda, tnId] = v.origen === 'tn' ? String(v.origen_ref || '').split(':') : []
    const orden = tienda && /^\d+$/.test(tnId || '') ? (await db.query('select numero::text as numero, estado from tn_orden where tienda = $1 and tn_id = $2', [tienda, tnId])).rows[0] ?? null : null
    const estadoMl = v.origen === 'ml' ? await (await import('../motor/ml/envio.mjs')).estadoDelPedidoML(async (s, p) => (await db.query(s, p)).rows, v.origen_ref) : null
    const vuelta = vueltaDe(orden?.estado ?? estadoMl)
    const freno = frenoDeCancelar({ vuelta, motivo: c.motivo })
    if (freno) return { status: 409, error: freno }
    // Sin la tabla (motor sql/104) la plata de TN quedaría «Devuelta» sin haber salido: ⛔ se cancela (Bruno 14-dic: «me da miedo que
    // … piensen que esta devuelto»).
    if (v.origen === 'tn' && c.devolucion.forma === 'plata') {
      const [{ hay }] = (await db.query("select to_regclass('public.venta_devolucion_pendiente') is not null as hay")).rows
      if (!hay) { console.error('[erp] cancelar: falta venta_devolucion_pendiente (motor sql/104)'); return { status: 409, error: 'Todavía no disponible.' } }
    }
    let renglones = []
    if (c.sinStock.length) {
      const r = renglonesSinStock((await db.query(SQL_LINEAS, [c.ventaId])).rows, c.sinStock)
      if ('error' in r) return { status: 400, error: r.error }
      renglones = r.renglones
    }
    return { venta: v, pedido: orden?.numero ?? null, renglones }
  })
  if (leido?.status) return leido
  const { venta, pedido } = leido
  // «Producto no encontrado» (Bruno 29-dic): lo que faltó en la preparación se ajusta en el DEPÓSITO, ⛔ acá. Sólo si la
  // ficha lo dice; si ⛔ se puede confirmar, ⛔ se cancela.
  let renglones = leido.renglones, incidencia = null, noEncontrados = []
  if (renglones.length && body?.noEncontrado === true) {
    try {
      incidencia = await incidenciaParaStock({ marca, id: c.ventaId }, deps)
      const x = separarNoEncontrados(renglones, incidencia)
      renglones = x.conAjuste
      noEncontrados = x.sinAjuste
    } catch (e) {
      console.error(`[erp] cancelar: no encontrado ${c.ventaId}`, e?.message ?? e)
      return { status: 503, error: 'No se pudo: volvé a intentar.' }
    }
  }

  // 2. La anulación de siempre, con el motivo elegido.
  const a = await deps.anular({ marca, usuario, body: { ventaId: c.ventaId, motivo: c.texto, devolucion: c.devolucion, ...(c.cliente ? { cliente: c.cliente } : {}) } })
  if (a?.status) return a
  const que = `cancelar venta ${venta.numero}`
  // Una diferencia de «Cambiar producto» que esperaba devolución ya ⛔ va sola: la plata entera la lleva la cancelación.
  if (venta.origen === 'tn') await cerrarTareaDiferencia({ ventaId: venta.id }, deps)

  // Un cambio con envío cobrado se canceló con la venta: su plata la devuelve Administración.
  if (venta.origen === 'tn') await tareasDeCambios({ marca, venta: { ...venta, pedido }, usuario }, deps)

  // 3. El ajuste «Sin stock»: sólo si lo vendido volvió al stock (con «A desarmar» lo frenó el paso 1).
  let ajuste = null, falto = false
  if (renglones.length && a.vuelta === 'ya') {
    try {
      const r = await deps.conMotor(marca, `${que} · ajuste`, async (db) => {
        const { descontarSinStock } = await import('../motor/stock/sin-stock.mjs')
        const [tienda, tnId] = venta.origen === 'tn' ? String(venta.origen_ref || '').split(':') : []
        return descontarSinStock(db, { linea: venta.marca, deposito: venta.deposito, usuario: usuario || 'monitor', ref: `cancelar-sin-stock:${venta.id}`,
          detalle: `Sin stock: venta #${venta.numero}`, pedido: tienda && /^\d+$/.test(tnId || '') ? { tienda, tn_id: tnId, numero: pedido } : null,
          faltan: renglones.map((x) => ({ ...x, cantidad: Math.abs(x.cantidad) })) })
      })
      falto = r?.ok === true
      // El libro ya estaba en 0 (la última la vendió otra venta): ⛔ hay ajuste, y está bien.
      ajuste = r?.ok ? (r.ajuste ? { numero: Number(r.ajuste.numero) } : null) : { error: r?.error?.mensaje ?? r?.error ?? 'No se pudo hacer el ajuste.' }
    } catch (e) {
      console.error(`[erp] ${que}: ajuste`, e)
      ajuste = { error: 'No se pudo hacer el ajuste.' }
    }
  }

  // 3 bis. Lo que faltó en la preparación, en el Depósito.
  const ajusteDeposito = noEncontrados.length && a.vuelta === 'ya'
    ? await ajustarNoEncontrado({ marca, linea: venta.marca, incidencia, salen: noEncontrados, usuario, ref: `cancelar:${venta.id}`, detalle: `Producto no encontrado: venta #${venta.numero}` }, deps)
    : null

  // 4. La alerta, la misma de «Cambiar producto».
  const alertas = falto
    ? await alertasSinStock({ marca, linea: venta.marca, deposito: venta.deposito, items: renglones.map((x) => ({ product_id: x.product_id, size_id: x.size_id, nombre: null })),
      pedido, venta: venta.numero, usuario, que }, deps)
    : []

  // 5. Pendiente de devolución.
  let pendiente = null
  if (quedaPendienteDeDevolucion({ origen: venta.origen, devolucion: a.devolucion })) {
    const monto = Number(a.devolucion.monto)
    const medio = [...new Set((a.devolucion.pagos || []).map((p) => p.medio).filter(Boolean))].join(', ') || null
    try {
      const n = await deps.conMotor(marca, `${que} · pendiente`, async (db) => {
        const [{ hay }] = (await db.query("select to_regclass('public.venta_devolucion_pendiente') is not null as hay")).rows
        if (!hay) return 0
        return (await db.query(`insert into venta_devolucion_pendiente (venta_id, empresa_id, monto, medio, usuario)
            select id, empresa_id, $2, $3, $4 from venta where id = $1 on conflict (venta_id) do nothing`, [venta.id, monto, medio, usuario || 'monitor'])).rowCount
      })
      if (n) {
        pendiente = { monto }
        // La tarea de Administración (Bruno 14-dic): «le llegue una tarea a administracion … si alguien cancela y devuelve, se le termina».
        const t = await abrirTareaDevolucion({ marca, linea: venta.marca, ventaId: venta.id, numero: venta.numero, pedido, monto, medio, usuario, motivo: c.texto }, deps)
        if ('error' in t) pendiente.tarea = t
      } else console.error(`[erp] ${que}: sin la tabla venta_devolucion_pendiente (motor sql/104)`)
    } catch (e) {
      console.error(`[erp] ${que}: pendiente de devolución`, e)
    }
  }

  return { ok: true, vuelta: a.vuelta, devolucion: a.devolucion, saldo: a.saldo ?? null, ncPendiente: !!a.ncPendiente, ajuste, ajusteDeposito, alertas, pendiente, tiendaNube: venta.origen === 'tn' }
}

/**
 * «Registrar devolución» (Administración): la plata pendiente ya se devolvió de verdad ⇒ el cobro pasa a «Devuelta». Una sola vez.
 * @param {{ marca: string, body: any, usuario: string|null }} x @param {{ conMotor: Function }} deps
 */
export async function registrarDevolucionPropia({ marca, body, usuario }, deps) {
  const ventaId = String(body?.ventaId ?? '')
  if (!UUID.test(ventaId)) return { status: 400, error: 'Venta inválida' }
  const r = await deps.conMotor(marca, 'Registrar devolución', async (db) => {
    const [{ hay }] = (await db.query("select to_regclass('public.venta_devolucion_pendiente') is not null as hay")).rows
    if (!hay) return { status: 409, error: 'Todavía no disponible.' }
    const r = await db.query(`update venta_devolucion_pendiente set registrada_por = $2, registrada_en = now() where venta_id = $1 and registrada_en is null returning monto`, [ventaId, usuario || 'monitor'])
    if (r.rows[0]) return { ok: true, monto: Number(r.rows[0].monto) }
    const [ya] = (await db.query('select registrada_en from venta_devolucion_pendiente where venta_id = $1', [ventaId])).rows
    return ya ? { status: 409, error: 'Ya está registrada.' } : { status: 404, error: 'No tiene devolución pendiente.' }
  })
  // Registrada (ahora o antes) ⇒ la tarea de Administración se termina.
  if (r?.ok || (r?.status === 409 && r.error === 'Ya está registrada.')) {
    const t = await cerrarTareaDevolucion({ ventaId }, deps)
    if (r.ok && 'error' in t) return { ...r, tarea: t }
  }
  return r
}

/**
 * Las devoluciones pendientes (para la lista de Ventas: el cobro «Pendiente de devolución», de cualquier mes). Map venta_id → monto.
 * Sin la tabla (otra base, antes de la sql/104) ⇒ vacío.
 */
export async function devolucionesPendientes(sb) {
  const r = await sb.from('venta_devolucion_pendiente').select('venta_id, monto').is('registrada_en', null)
  return new Map((r.error ? [] : r.data || []).map((x) => [x.venta_id, Number(x.monto)]))
}
