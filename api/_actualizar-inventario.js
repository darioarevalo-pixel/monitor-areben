/**
 * «Actualizar inventario» (Etiquetas, Productos, Exhibición): deja `productos` e `inventario` iguales a Areben Gestión, ahora.
 *
 *   POST /api/deposito?recurso=actualizar-inventario  { marca: 'bdi'|'zattia' }
 *   ⇒ { ok, productos, stock, leidoEn }   (cuántos productos y filas de stock cambiaron)
 *
 * Reemplaza al workflow `sync-inventario.yml` (1 a 2 minutos, casi todo instalar paquetes). La regla y por qué sólo se
 * escribe lo distinto: `lib/erp/actualizar-inventario.core.js`.
 * 🔴 Sólo con TODAS las líneas de la base en el ERP (`gnSeSaltea`), como Reposición ⇒ si no, 409.
 * 🔴 Si algo falla contesta con error: ⛔ un 200 que la pantalla lea como «actualizado».
 * ⛔ Archivo `_`: NO es una ruta (entra por `api/deposito.js`).
 */
import { createClient } from '@supabase/supabase-js'
import { exigirUsuario, soloMismoOrigen } from './_auth.js'
import { cfgDeMarca } from './_recepciones-base.js'
import { conBase, cortesDe } from './_erp-corte.js'
import { puedeVerAlguna } from '../lib/permisos.core.js'
import { gnSeSaltea, lineasEnErp } from '../lib/erp/corte.core.js'
import { SQL_INVENTARIO_LINEAS } from '../lib/erp/inventario-espejo.core.js'
import { SQL_PRODUCTOS_LINEAS } from '../lib/erp/productos-espejo.core.js'
import { planActualizar, SQL_INVENTARIO_ESPEJO, SQL_PRODUCTOS_ESPEJO } from '../lib/erp/actualizar-inventario.core.js'
import { escribirProductos } from '../scripts/lib/erp-productos-escribir.mjs'
import { escribirInventario } from '../scripts/lib/erp-inventario-escribir.mjs'
import { registrarCambiosDeStock } from '../scripts/lib/stock-cambios.mjs'

const SECCIONES = ['etiquetas', 'productos', 'exhib']
/** Techo de cada consulta (la puerta corta a los 30 s). */
const TECHO_MS = 15000

/** Lo de Areben Gestión y lo copiado, en UNA foto: leídos por separado, una venta en el medio parecería una diferencia. */
async function leer(marca) {
  return conBase(marca, async (db) => {
    const cortes = await cortesDe(db)
    if (!gnSeSaltea(cortes, marca)) return null
    const lineas = lineasEnErp(cortes, marca)
    await db.query('begin isolation level repeatable read read only')
    const productosErp = (await db.query(SQL_PRODUCTOS_LINEAS, [lineas])).rows
    const productosEspejo = (await db.query(SQL_PRODUCTOS_ESPEJO)).rows
    const libro = (await db.query(SQL_INVENTARIO_LINEAS, [lineas])).rows
    const inventarioEspejo = (await db.query(SQL_INVENTARIO_ESPEJO)).rows
    await db.query('commit')
    return { base: marca, lineas, productosErp, productosEspejo, libro, inventarioEspejo }
  }, TECHO_MS)
}

export default async function handler(req, res) {
  if (soloMismoOrigen(req, res, 'POST, OPTIONS')) return
  if (req.method !== 'POST') return res.status(405).json({ error: 'método no permitido' })
  const perfil = await exigirUsuario(req, res)
  if (!perfil) return
  const marca = String(req.body?.marca || '').toLowerCase()
  if (!['bdi', 'zattia'].includes(marca)) return res.status(400).json({ error: 'marca inválida (bdi o zattia)' })
  if (!puedeVerAlguna(perfil, marca, SECCIONES)) return res.status(403).json({ error: 'Pide la sección Etiquetas, Productos o Exhibición en esta marca.' })

  try {
    const datos = await leer(marca)
    if (!datos) return res.status(409).json({ error: 'Esta marca todavía no está entera en Areben Gestión.' })
    const leidoEn = new Date().toISOString()
    const plan = planActualizar(datos)
    if (plan.freno) return res.status(409).json({ error: `${plan.freno}. No se cambió nada.` })

    const cfg = cfgDeMarca(marca)
    const sb = createClient(cfg.url, cfg.key)
    await escribirProductos(sb, plan.productosCambiados, plan.productosNuevos)
    if (plan.stockDistinto.length) {
      // Historia de stock ANTES del upsert, como en la copia de la noche. Si falla se dice y ⛔ frena.
      const historia = await registrarCambiosDeStock(sb, plan.stockDistinto, 'erp')
      if (historia.error) console.error(`[actualizar-inventario] ${marca}: historia de stock: ${historia.error}`)
      await escribirInventario(sb, plan.stockDistinto)
    }
    await escribirInventario(sb, plan.soloDatos)

    const productos = plan.productosCambiados.length + plan.productosNuevos.length
    const stock = plan.stockDistinto.length
    console.log(`[actualizar-inventario] ${marca}: ${plan.productosNuevos.length} nuevos, ${plan.productosCambiados.length} cambiados, ${stock} de stock, ${plan.soloDatos.length} con otro nombre o código`)
    return res.status(200).json({ ok: true, productos, stock, leidoEn })
  } catch (e) {
    console.error(`[actualizar-inventario] ${marca}: ${e instanceof Error ? e.message : String(e)}`)
    return res.status(503).json({ error: `No se pudo leer o copiar de Areben Gestión: ${e instanceof Error ? e.message : String(e)}` })
  }
}
