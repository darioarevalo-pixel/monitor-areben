/**
 * Lo que el Local le manda al Depósito por los pedidos mayoristas de Stunned: la lectura, la tarea en la Agenda y el mail a Bruno cuando el
 * pedido está preparado. La regla, en `lib/reposicion/mayorista-local.core.js`. ⛔ Archivo `_`: NO es una ruta.
 */
import { hoyAR } from '../lib/agenda/correo-diario.core.js'
import { CAMPO_MAYORISTA_LOCAL, conciliarTareasLocal, LINEA_MAYORISTA, mailPreparados } from '../lib/reposicion/mayorista-local.core.js'

const BASE = 'zattia'

/** @returns {Promise<any[]>} tira si la base ⛔ contesta */
export async function leerDelLocal({ conMotor }) {
  const r = await conMotor(BASE, 'Mayorista › lo del Local', async (pg) => ({ pedidos: await (await import('../motor/pedido/pase.mjs')).loDelLocal(pg, LINEA_MAYORISTA) }))
  if (!r?.pedidos) throw new Error(r?.error ?? 'no se pudo leer lo del Local')
  return r.pedidos
}

/** Crea la tarea que falta y apaga la que ya ⛔ va. `sb` = la base de BDI, donde vive la Agenda. */
export async function avisarAlLocal(sb, pedidos, hoy = hoyAR()) {
  const { data, error } = await sb.from('agenda_items').select('id, activo, datos').not(`datos->${CAMPO_MAYORISTA_LOCAL}`, 'is', null)
  if (error) throw new Error(error.message)
  const { crear, apagar } = conciliarTareasLocal(pedidos, data || [], hoy)
  if (crear.length) {
    const r = await sb.from('agenda_items').insert(crear.map((f) => ({ id: `it${Date.now()}_${Math.random().toString(36).slice(2, 8)}`, ...f })))
    if (r.error) throw new Error(r.error.message)
  }
  if (apagar.length) {
    const r = await sb.from('agenda_items').update({ activo: false }).in('id', apagar)
    if (r.error) throw new Error(r.error.message)
  }
  return { creadas: crear.length, apagadas: apagar.length }
}

/** Leer y avisar, mejor esfuerzo: una Agenda que ⛔ contesta ⛔ frena al que llama (el reloj lo repite). */
export async function ponerAlDiaAlLocal(deps) {
  try {
    const { createClient } = await import('@supabase/supabase-js')
    const { cfgDeMarca } = await import('./_recepciones-base.js')
    const c = cfgDeMarca('bdi')
    if (!c.url || !c.key) return
    await avisarAlLocal(createClient(c.url, c.key), await leerDelLocal(deps))
  } catch (e) {
    console.error('[mayorista-local] la tarea del Local:', String(e?.message).slice(0, 200))
  }
}

/**
 * Los pedidos preparados que todavía ⛔ se avisaron ⇒ UN mail. Queda anotado en `contacto.preparado_avisado` DESPUÉS de mandarlo: si se corta en
 * el medio llega dos veces, ⛔ ninguna.
 */
export async function avisarPreparados({ conMotor, avisar }) {
  const r = await conMotor(BASE, 'Mayorista › preparados', async (pg) => ({ pedidos: (await pg.query(`select p.id::text, p.numero::int, p.unidades::int, coalesce(c.nombre, p.contacto->>'nombre') as cliente, p.contacto->>'entrega' as entrega
    from pedido_mayorista p left join cliente c on c.id = p.cliente_id
    where p.marca = $1 and p.preparado_en is not null and p.despachado_en is null and p.anulado_en is null and not coalesce(p.contacto, '{}'::jsonb) ? 'preparado_avisado' order by p.numero`, [LINEA_MAYORISTA])).rows }))
  if (!r?.pedidos) throw new Error(r?.error ?? 'no se pudieron leer los preparados')
  if (!r.pedidos.length) return []
  const m = await avisar(mailPreparados(r.pedidos))
  if (!m?.ok) throw new Error(m?.motivo ?? 'Mailer no está configurado')
  await conMotor(BASE, 'Mayorista › preparados · anotar', async (pg) => {
    await pg.query(`update pedido_mayorista set contacto = coalesce(contacto, '{}'::jsonb) || jsonb_build_object('preparado_avisado', now()) where id = any($1::uuid[])`, [r.pedidos.map((p) => p.id)])
    return { ok: true }
  })
  return r.pedidos.map((p) => p.numero)
}
