/**
 * El RELOJ de la reserva mayorista de Stunned: `GET ?recurso=erp-mayorista-vencer&tarea=vencer` (cron de `vercel.json`, cada hora).
 * Con `tarea=avisos` (cada 10 minutos): la tarea del Local y el mail de lo preparado (`api/_mayorista-local.js`).
 * ⛔ Archivo `_`: NO es una ruta, entra por `api/datos.js`. Sin sesión: lo llama el cron de Vercel y se defiende con `CRON_SECRET`.
 * Qué vence y cuándo: `lib/erp/reserva-mayorista.core.js`.
 *
 * 🔑 Anula por la MISMA puerta que la pantalla (`accionMayorista` › `mayorista-anular`), que frena con factura y con el pedido en preparación.
 * 🔑 Lo fijado al avisar queda en `pedido_mayorista.contacto.vencimiento` = `{ avisado, vence }`. Sin mail ⛔ hay `vencimiento` ⇒ ⛔ se anula.
 */
import { fijarVencimiento, mailPorVencer, MOTIVO_VENCIDO, queToca } from '../lib/erp/reserva-mayorista.core.js'
import { pedirAvisoInterno } from '../lib/mailer/aviso.core.js'
import { accionMayorista, facturacionDe } from './_erp-mayorista.js'

const BASE = 'zattia', MARCA = 'stunned'
export const USUARIO_RELOJ = 'Vencimiento automático'

/** Los pedidos vivos del catálogo (o uno solo), con lo que deben. */
async function leer(deps, id = null) {
  const r = await deps.conMotor(BASE, 'La reserva mayorista', async (pg) => {
    const [{ estadoDePago, etapaDe }, { pendienteDeVentas }, { creditosDeClientes }] = await Promise.all([
      import('../motor/pedido/venta.mjs'), import('../motor/cuenta/cuenta.mjs'), import('../motor/cuenta/libro.mjs')])
    const { rows } = await pg.query(`select p.id::text, p.numero, p.origen, p.recibido_en, p.total::float, p.unidades, p.cliente_id::text, p.venta_id::text, p.contacto,
        p.a_preparar_en, p.preparacion_en, p.preparado_en, p.despachado_en, p.anulado_en
      from pedido_mayorista p join venta v on v.id = p.venta_id and v.estado = 'confirmada'
      where p.marca = $1 and p.origen = 'catalogo' and p.anulado_en is null and p.despachado_en is null and ($2::uuid is null or p.id = $2) order by p.numero`, [MARCA, id])
    if (!rows.length) return { pedidos: [] }
    const debe = await pendienteDeVentas(pg, { venta_ids: rows.map((p) => p.venta_id) })
    if (!debe.ok) throw new Error('no se pudo leer lo que deben los pedidos')
    const creditos = await creditosDeClientes(pg, [...new Set(rows.map((p) => p.cliente_id).filter(Boolean))])
    return { pedidos: rows.map((p) => ({ ...p, etapa: etapaDe(p), pago: estadoDePago({ total: p.total, pendiente: debe.pendientes[p.venta_id] ?? 0 }).estado,
      cuenta: creditos.get(p.cliente_id)?.credito === true, vence: p.contacto?.vencimiento?.vence ?? null, quien: [p.contacto?.nombre, p.contacto?.telefono].filter(Boolean).join(', ') })) }
  })
  if (!r?.pedidos) throw new Error(r?.error ?? 'no se pudieron leer los pedidos')
  return r.pedidos
}

const fijar = (deps, id, v) => deps.conMotor(BASE, 'La reserva mayorista · fijar', async (pg) => {
  await pg.query(v ? `update pedido_mayorista set contacto = coalesce(contacto, '{}'::jsonb) || $2::jsonb where id = $1 and anulado_en is null`
    : `update pedido_mayorista set contacto = contacto - 'vencimiento' where id = $1`, v ? [id, JSON.stringify({ vencimiento: v })] : [id])
  return { ok: true }
})

/**
 * Una vuelta: olvida lo que ya ⛔ vence, avisa lo que vence en un día y anula lo vencido. Un pedido que falla ⛔ frena a los otros.
 * @param {{ conMotor: Function, avisar: (mail: { asunto: string, texto: string, html: string }) => Promise<any>, ahora?: () => number, facturacion?: Function, escribir?: boolean }} deps
 */
export async function vencerReservas(deps) {
  const ahora = deps.ahora?.() ?? Date.now()
  const hecho = { avisados: [], anulados: [], errores: [] }
  const error = (p, e) => { console.error(`[mayorista-vencer] ${p ? `pedido ${p.numero}: ` : ''}${e}`); hecho.errores.push(p ? Number(p.numero) : 'mail') }
  /** Con factura ⛔ vence; sin poder saberlo, ⛔ se toca. */
  const conFactura = async (p) => { const f = await facturacionDe(deps, p.venta_id, p.total); return !!f?.entera || f?.partes > 0 }

  const porAvisar = []
  for (const p of await leer(deps)) {
    try {
      const toca = queToca(p, ahora)
      if (toca === 'olvidar') await fijar(deps, p.id, null)
      if (toca === 'avisar' && !(await conFactura(p))) porAvisar.push({ ...p, vence: fijarVencimiento(p.recibido_en, ahora) })
      if (toca === 'anular') {
        // Otra lectura, pegada a la anulación: pudo entrar un pago mientras corría la vuelta.
        const [hoy] = await leer(deps, p.id)
        if (!hoy || queToca(hoy, ahora) !== 'anular' || await conFactura(hoy)) continue
        const r = await accionMayorista({ accion: 'mayorista-anular', body: { pedidoId: p.id, motivo: MOTIVO_VENCIDO }, usuario: USUARIO_RELOJ }, deps)
        if (r.ok) hecho.anulados.push(Number(p.numero)); else error(p, r.error)
      }
    } catch (e) { error(p, String(e?.message).slice(0, 200)) }
  }
  if (porAvisar.length) {
    const r = await deps.avisar(mailPorVencer(porAvisar))
    if (!r?.ok) error(null, r?.motivo ?? 'Mailer no está configurado')
    else for (const p of porAvisar) {
      try { await fijar(deps, p.id, { avisado: new Date(ahora).toISOString(), vence: p.vence.toISOString() }); hecho.avisados.push(Number(p.numero)) } catch (e) { error(p, String(e?.message).slice(0, 200)) }
    }
  }
  return hecho
}

export default async function relojMayorista(req, res) {
  const tarea = String((req.query || {}).tarea || '')
  if (req.method !== 'GET' || !['vencer', 'avisos'].includes(tarea)) return res.status(400).json({ error: 'Sólo GET con tarea=vencer o tarea=avisos (lo llama el cron).' })
  const esperado = process.env.CRON_SECRET || ''
  if (!esperado) return res.status(503).json({ error: 'No está configurado (CRON_SECRET).' })
  if (String(req.headers.authorization || '') !== `Bearer ${esperado}`) return res.status(401).json({ error: 'no autorizado' })
  const { conMotor } = await import('./_caja-atar.js')
  // Sólo a Bruno, «inicialmente» (28-dic). Sumar a otro es `MAIL_MAYORISTA_A` en Vercel, separado por coma.
  const para = String(process.env.MAIL_MAYORISTA_A || 'brunoarevalo@arebensrl.com').split(',').map((x) => x.trim()).filter(Boolean)
  const avisar = (mail) => pedirAvisoInterno({ url: process.env.MAILER_URL, key: process.env.MAILER_TICKET_KEY, fetch }, { para, ...mail })
  if (tarea === 'avisos') {
    // Cada 10 minutos: la tarea del Local y el mail de «preparado» (la etiqueta la hace Bruno, 28-dic).
    const { avisarPreparados, ponerAlDiaAlLocal } = await import('./_mayorista-local.js')
    await ponerAlDiaAlLocal({ conMotor })
    try {
      return res.status(200).json({ ok: true, preparados: await avisarPreparados({ conMotor, avisar }) })
    } catch (e) {
      console.error('[mayorista-avisos]', String(e?.message).slice(0, 200))
      return res.status(502).json({ error: 'No se pudo avisar lo preparado.' })
    }
  }
  try {
    const r = await vencerReservas({ conMotor, avisar })
    // Con algo que falló contesta 502: queda en los logs de Vercel, y la hora que viene se reintenta.
    return res.status(r.errores.length ? 502 : 200).json({ ok: !r.errores.length, ...r })
  } catch (e) {
    console.error('[mayorista-vencer]', String(e?.message).slice(0, 200))
    return res.status(503).json({ error: 'No se pudieron mirar las reservas.' })
  }
}
