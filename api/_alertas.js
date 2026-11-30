// Alertas — la bandeja de ADMINISTRACIÓN del monitor (Bruno 28-nov y 30-nov-2026). Tabla `alertas` en la base de BDI
// (`sql/migrate-alertas.sql`). La regla vive en `lib/alertas/core.core.js`; la ficha es `docs/secciones/alertas.md`.
//
//   GET  ?recurso=alertas                                   → { ok, alertas }            ⚠️ SOLO admin
//   GET  ?recurso=alertas&vista=contador                    → { ok, abiertas }           ⚠️ SOLO admin (el número del menú)
//   GET  ?recurso=alertas&vista=no-encontrados&store=zattia&linea=stunned → { ok, vivos: { vid: { veces, desde } } }
//                                                             quien ve Reposición: la etiqueta «No encontrado»
//   POST { recurso:'alertas', action:'resolver'|'no-avisar'|'volver-a-avisar', id, nota? }   ⚠️ SOLO admin
//
// 🔑 Las «No encontrado» ⛔ las crea la transferencia del armado (cuatro caminos de cierre que mueven stock): salen de LEER
// los armados transferidos de las dos bases en cada lectura (`alertasDeArmados`, idempotente: cada armado cuenta una vez).
// Y se CIERRAN SOLAS con un ajuste de stock aplicado de esa prenda en el Depósito (`cierresPorAjuste`, Bruno 30-nov).
import { createClient } from '@supabase/supabase-js'
import { exigirUsuario } from './_auth.js'
import { esAdmin, puedeVerAlguna } from '../lib/permisos.core.js'
import { cfgDeMarca } from './_recepciones-base.js'
import { DESDE_NO_ENCONTRADO, VIVAS, accionSobre, alertasDeArmados, cierresPorAjuste, noEncontradosVivos, vivaDesde } from '../lib/alertas/core.core.js'
import { depositosEnMotor } from '../lib/reposicion/armado.core.js'
import { conMotor } from './_motor-pg.js'

const UUID = /^[0-9a-f-]{36}$/i
const CAMPOS = 'id, clave, tipo, store, linea, titulo, datos, estado, abierta_en, actualizada_en, resuelta_en, resuelta_por, como, nota, historial'
const sinTabla = (e) => e && (e.code === '42P01' || /does not exist|schema cache/i.test(e.message || ''))
const STORES = ['zattia', 'bdi']

const cliente = (store) => {
  const c = cfgDeMarca(store)
  if (!c.url || !c.key) throw new Error(`Faltan credenciales de Supabase (${store}).`)
  return createClient(c.url, c.key)
}

/** Lee los armados transferidos desde `DESDE_NO_ENCONTRADO` y guarda lo que cambian en las alertas. */
async function sincronizarNoEncontrados(sb) {
  const armados = []
  for (const store of STORES) {
    const { data, error } = await cliente(store).from('repo_armado').select('id, store, linea, sentido, fecha, persona, pedido, faltantes, cerrado_en').eq('estado', 'transferido').eq('sentido', 'llevar').gte('cerrado_en', DESDE_NO_ENCONTRADO).limit(500)
    if (error) throw new Error(`${store}: ${error.message}`)
    armados.push(...(data || []))
  }
  if (!armados.some((a) => Object.values(a.faltantes || {}).includes('no-estaba'))) return
  const { data: existentes, error } = await sb.from('alertas').select(CAMPOS).eq('tipo', 'no-encontrado')
  if (error) throw error
  const filas = alertasDeArmados(armados, existentes || [], new Date().toISOString())
  if (!filas.length) return
  const { error: e2 } = await sb.from('alertas').upsert(filas.map(({ id: _id, ...f }) => f), { onConflict: 'clave' })
  if (e2) throw e2
}

/**
 * Cierra las «No encontrado» vivas que ya tienen un ajuste de stock aplicado en el Depósito (base del motor de cada marca).
 * Si el motor no contesta, la bandeja se lee igual: se cierra en la próxima lectura.
 */
async function cerrarPorAjustes(sb) {
  const { data: vivas, error } = await sb.from('alertas').select(CAMPOS).eq('tipo', 'no-encontrado').in('estado', VIVAS)
  if (error) throw error
  if (!vivas || !vivas.length) return
  const ajustes = []
  for (const store of STORES) {
    const deStore = vivas.filter((a) => a.store === store && a.datos?.pid && a.datos?.sid)
    if (!deStore.length) continue
    const desde = deStore.map(vivaDesde).sort()[0]
    try {
      const r = await conMotor(store, 'Alertas › cierre por ajuste', async (pg) => (await pg.query(
        `select a.numero, a.motivo, a.resuelto_en, a.resuelto_por, r.product_id, r.size_id
           from stock_ajuste a join stock_ajuste_renglon r on r.ajuste_id = a.id
          where a.estado = 'aplicado' and a.deposito = $1 and a.resuelto_en > $2
            and (r.product_id, r.size_id) in (select * from unnest($3::bigint[], $4::bigint[]))`,
        [depositosEnMotor(store, 'llevar')[0], desde, deStore.map((a) => Number(a.datos.pid)), deStore.map((a) => Number(a.datos.sid))])).rows)
      if (Array.isArray(r)) ajustes.push(...r.map((x) => ({ ...x, store })))
    } catch (e) {
      console.error(`[alertas] cierre por ajuste (${store})`, e)
    }
  }
  for (const c of cierresPorAjuste(vivas, ajustes, new Date().toISOString())) {
    const { error: e2 } = await sb.from('alertas').update(c.cambios).eq('id', c.id).eq('estado', c.estado)
    if (e2) throw e2
  }
}

/** Lo que cambia las alertas antes de leerlas: los armados nuevos las abren, los ajustes las cierran. */
async function sincronizar(sb) {
  await sincronizarNoEncontrados(sb)
  await cerrarPorAjustes(sb)
}

export default async function handler(req, res) {
  const perfil = await exigirUsuario(req, res)
  if (!perfil) return
  const admin = esAdmin(perfil)
  let sb
  try {
    sb = cliente('bdi')
  } catch (e) {
    return res.status(500).json({ error: e.message })
  }
  const falta = () => res.status(409).json({ error: 'Falta correr sql/migrate-alertas.sql en la base de BDI.' })

  try {
    if (req.method === 'GET') {
      const vista = String(req.query.vista || '')
      if (vista === 'no-encontrados') {
        const store = String(req.query.store || '')
        if (!STORES.includes(store)) return res.status(400).json({ error: 'Marca inválida.' })
        if (!puedeVerAlguna(perfil, store, ['reposicion'])) return res.status(403).json({ error: 'No tenés acceso a Reposición.' })
        await sincronizar(sb)
        const { data, error } = await sb.from('alertas').select('tipo, linea, estado, datos').eq('tipo', 'no-encontrado').eq('store', store).in('estado', VIVAS)
        if (error) throw error
        return res.status(200).json({ ok: true, vivos: noEncontradosVivos(data || [], req.query.linea ? String(req.query.linea) : null) })
      }
      if (!admin) return res.status(403).json({ error: 'Las alertas las ve un admin.' })
      await sincronizar(sb)
      if (vista === 'contador') {
        const { count, error } = await sb.from('alertas').select('id', { count: 'exact', head: true }).in('estado', VIVAS)
        if (error) throw error
        return res.status(200).json({ ok: true, abiertas: count || 0 })
      }
      const { data, error } = await sb.from('alertas').select(CAMPOS).order('actualizada_en', { ascending: false }).limit(500)
      if (error) throw error
      return res.status(200).json({ ok: true, alertas: data || [] })
    }

    if (req.method === 'POST') {
      if (!admin) return res.status(403).json({ error: 'Las alertas las resuelve un admin.' })
      const b = req.body || {}
      const id = String(b.id || '')
      if (!UUID.test(id)) return res.status(400).json({ error: 'id inválido.' })
      const { data: alerta, error } = await sb.from('alertas').select(CAMPOS).eq('id', id).maybeSingle()
      if (error) throw error
      if (!alerta) return res.status(404).json({ error: 'No existe esa alerta.' })
      const r = accionSobre(alerta, String(b.action || ''), { quien: perfil.name || null, nota: b.nota, ahora: new Date().toISOString() })
      if ('error' in r) return res.status(409).json({ error: r.error })
      // Sólo si nadie la cambió en el medio (otra compu).
      const { data: hecha, error: e2 } = await sb.from('alertas').update(r.cambios).eq('id', id).eq('estado', alerta.estado).select(CAMPOS)
      if (e2) throw e2
      if (!hecha || !hecha.length) return res.status(409).json({ error: 'La alerta cambió recién: volvé a cargar.' })
      return res.status(200).json({ ok: true, alerta: hecha[0] })
    }
    return res.status(405).json({ error: 'Método no permitido.' })
  } catch (e) {
    if (sinTabla(e)) return falta()
    console.error('[alertas]', e)
    return res.status(500).json({ error: e instanceof Error ? e.message : String(e?.message || e) })
  }
}
