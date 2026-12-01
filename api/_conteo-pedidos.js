// Conteos pedidos (Darío 1-dic-2026): un admin elige qué contar y se lo envía al depósito. Tabla `conteo_pedidos` en la base
// de BDI (`sql/migrate-conteo-pedidos.sql`), con `store`. La regla vive en `lib/conteo-pedidos/core.core.js`.
//
//   GET  ?recurso=conteo-pedidos&store=bdi|zattia            → { ok, pedidos }   quien cuenta en esa marca (o admin)
//        Antes de contestar, da por HECHOS los que ya tienen todos sus productos contados (conteos de depósito guardados
//        después de enviarlos, en la base de la marca).
//   POST { recurso:'conteo-pedidos', action:'crear', store, titulo?, productos:[{pid,name}], origen? }  ⚠️ SOLO admin
//   POST { recurso:'conteo-pedidos', action:'cancelar', id }                                          ⚠️ SOLO admin
import { createClient } from '@supabase/supabase-js'
import { exigirUsuario, soloMismoOrigen } from './_auth.js'
import { esAdmin, puedeContar } from '../lib/permisos.core.js'
import { cfgDeMarca } from './_recepciones-base.js'
import { MAX_PRODUCTOS, completo, limpiarProductos, tituloPorDefecto } from '../lib/conteo-pedidos/core.core.js'

const CAMPOS = 'id, store, titulo, productos, origen, estado, creado_por, creado_en, cerrado_en, cerrado_por'
const STORES = ['bdi', 'zattia']
const sinTabla = (e) => e && (e.code === '42P01' || /does not exist|schema cache/i.test(e.message || ''))

const cliente = (store) => {
  const c = cfgDeMarca(store)
  if (!c.url || !c.key) throw new Error(`Faltan credenciales de Supabase (${store}).`)
  return createClient(c.url, c.key)
}

/** Da por hechos los pendientes cuyos productos ya se contaron todos. Si la base de la marca ⛔ contesta, se mira la próxima vez. */
async function cerrarHechos(sb, store, pendientes) {
  if (!pendientes.length) return pendientes
  const desde = pendientes.map((p) => p.creado_en).sort()[0]
  let conteos = []
  try {
    const { data, error } = await cliente(store).from('conteos_deposito').select('fecha_aplicado, resumen').eq('store', store).gte('fecha_aplicado', desde).limit(500)
    if (error) throw error
    conteos = data || []
  } catch (e) {
    console.error('[conteo-pedidos] leer conteos', e)
    return pendientes
  }
  const ahora = new Date().toISOString()
  const siguen = []
  for (const p of pendientes) {
    if (!completo(p, conteos)) { siguen.push(p); continue }
    const { error } = await sb.from('conteo_pedidos').update({ estado: 'hecho', cerrado_en: ahora, cerrado_por: 'Se contó' }).eq('id', p.id).eq('estado', 'pendiente')
    if (error) throw error
  }
  return siguen
}

export default async function handler(req, res) {
  if (soloMismoOrigen(req, res, 'GET, POST, OPTIONS')) return
  const perfil = await exigirUsuario(req, res)
  if (!perfil) return
  const admin = esAdmin(perfil)
  let sb
  try {
    sb = cliente('bdi')
  } catch (e) {
    return res.status(500).json({ error: e.message })
  }
  const falta = () => res.status(409).json({ error: 'Falta correr sql/migrate-conteo-pedidos.sql en la base de BDI.' })

  try {
    if (req.method === 'GET') {
      const store = String(req.query.store || '').toLowerCase()
      if (!STORES.includes(store)) return res.status(400).json({ error: 'store inválido (usá bdi o zattia)' })
      if (!admin && !puedeContar(perfil, store)) return res.status(403).json({ error: 'No tenés acceso a los conteos de esta marca.' })
      const { data, error } = await sb.from('conteo_pedidos').select(CAMPOS).eq('store', store).eq('estado', 'pendiente').order('creado_en', { ascending: true }).limit(50)
      if (sinTabla(error)) return res.status(200).json({ ok: true, pedidos: [], sinTabla: true })
      if (error) throw error
      const pedidos = await cerrarHechos(sb, store, data || [])
      return res.status(200).json({ ok: true, pedidos })
    }

    if (req.method === 'POST') {
      if (!admin) return res.status(403).json({ error: 'Sólo un admin envía conteos.' })
      const b = req.body || {}
      if (b.action === 'crear') {
        const store = String(b.store || '').toLowerCase()
        if (!STORES.includes(store)) return res.status(400).json({ error: 'store inválido (usá bdi o zattia)' })
        const productos = limpiarProductos(b.productos)
        if (!productos.length) return res.status(400).json({ error: 'Elegí al menos un producto.' })
        if (productos.length > MAX_PRODUCTOS) return res.status(400).json({ error: `Son demasiados productos (máximo ${MAX_PRODUCTOS}).` })
        const titulo = (typeof b.titulo === 'string' && b.titulo.trim() ? b.titulo.trim() : tituloPorDefecto(productos)).slice(0, 120)
        const origen = b.origen === 'alertas' ? 'alertas' : 'a-mano'
        const { data, error } = await sb.from('conteo_pedidos').insert({ store, titulo, productos, origen, creado_por: perfil.name || null }).select(CAMPOS).single()
        if (sinTabla(error)) return falta()
        if (error) throw error
        return res.status(200).json({ ok: true, pedido: data })
      }
      if (b.action === 'cancelar') {
        const id = Number(b.id)
        if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'id inválido' })
        const { data, error } = await sb.from('conteo_pedidos').update({ estado: 'cancelado', cerrado_en: new Date().toISOString(), cerrado_por: perfil.name || null }).eq('id', id).eq('estado', 'pendiente').select(CAMPOS)
        if (sinTabla(error)) return falta()
        if (error) throw error
        if (!data || !data.length) return res.status(409).json({ error: 'Ese conteo ya no está pendiente.' })
        return res.status(200).json({ ok: true, pedido: data[0] })
      }
      return res.status(400).json({ error: 'Acción inválida.' })
    }
    return res.status(405).json({ error: 'Método no permitido' })
  } catch (e) {
    console.error('[conteo-pedidos]', e)
    return res.status(500).json({ error: e.message || String(e) })
  }
}
