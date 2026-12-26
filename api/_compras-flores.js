// Compras en Flores — lo que se compró en cada viaje, cuánto factura el proveedor y sus fotos (sql/migrate-compras-flores.sql).
//
//   GET  ?recurso=compras-flores&store=zattia&action=compras       → las compras cargadas
//   GET  ?recurso=compras-flores&store=zattia&action=proveedores   → los proveedores, con sus productos, ventas y stock
//   GET  ?recurso=compras-flores&store=zattia&action=sugerida      → Compra sugerida: cuánto vende cada variante, y lo que contestó el proveedor
//   POST ?recurso=compras-flores  { action: 'compra.guardar', compra }        → alta o edición, por id
//   POST ?recurso=compras-flores  { action: 'compra.eliminar', id }
//   POST ?recurso=compras-flores  { action: 'proveedor.crear', proveedor: { id, nombre, whatsapp } }
//   POST ?recurso=compras-flores  { action: 'respuesta.guardar', respuesta }  → «Proveedor sin stock» · «Discontinuado» · volver a sugerir
//   POST ?recurso=compras-flores  { action: 'reglas.guardar', id, proveedor_erp_id, proveedor, reglas }  → las del proveedor. Sólo admin
//
// ⛔ Archivo `_`: NO es una ruta, entra por `api/datos.js`.
//
// 🔑 Dos bases: las compras y la ficha del proveedor (`proveedor_local`) viven en la de BDI, con el PRM; los productos, las
// ventas y el stock salen del ERP de la marca, ⛔ del espejo de Gestión Nube (`tests/espejo-puertas.test.ts`).
// 🔑 Los ids los genera el celular: una compra cargada sin señal se reintenta, y guardarla dos veces es la misma fila.
// 🔴 El costo viaja sólo a quien ve costos en el ERP (`puedeErp(…, 'costos')`): lo corta el servidor.
import { createClient } from '@supabase/supabase-js'
import { exigirUsuario } from './_auth.js'
import { conMotor } from './_motor-pg.js'
import { rolesGuardadosDeMarcas } from './_erp-permisos-rol.js'
import { cfgDelMonitor } from './_recepciones-base.js'
import { leerRitmos } from './_compra-sugerida.js'
import { errorDeReglas, errorDeRespuesta, limpiarReglas } from '../lib/compra-sugerida/core.core.js'
import { esAdmin, puedeErp, puedeVerAlguna } from '../lib/permisos.core.js'
import { leerTodo } from '../lib/supabase/paginar.core.js'
import {
  armarProveedores, contarVendidas, errorDeCompra, hoyEnArgentina, masDias, normal, prepararCompra,
} from '../lib/compras-flores/core.core.js'

const LLAVE = ['compras-flores']
/** Flores es ropa. `marca` ya está en la tabla: sumar BDI es sumarla acá y en `lib/nav.datos.ts`. */
const MARCAS = ['zattia']
const TABLA = 'compra_flores'
const COLUMNAS = 'id, marca, proveedor, proveedor_erp_id, proveedor_local_id, fecha, total, pagos, factura_modo, factura_valor, factura_estado, factura_para, fotos, facturas, capturas, productos'
const RESPUESTAS = 'compra_flores_respuesta'
const REGLAS = 'compra_flores_reglas'
const COLUMNAS_RESPUESTA = 'id, producto_id, variante, respuesta, fecha, compra_id, creado_en'
const TOPE_FOTOS = 40
const TOPE_PRODUCTOS = 300
const TOPE_VARIANTES = 60

function sb() {
  const cfg = cfgDelMonitor()
  if (!cfg.url || !cfg.key) throw new Error('Falta la credencial de la base del monitor')
  return createClient(cfg.url, cfg.key)
}

const texto = (v, max = 200) => String(v ?? '').trim().slice(0, max) || null
/** La tabla todavía no está creada en esta base. */
const sinTabla = (e) => ['42P01', 'PGRST205'].includes(e?.code) || /compra_flores.*(does not exist|schema cache)/i.test(String(e?.message || ''))

/** Las fotos se suben antes al Blob: acá entran sólo sus direcciones, ⛔ la foto entera adentro de la fila. */
function urls(v) {
  if (!Array.isArray(v)) return []
  if (v.length > TOPE_FOTOS) throw Object.assign(new Error(`Hasta ${TOPE_FOTOS} fotos por compra.`), { status: 400 })
  return v.map((u) => {
    if (typeof u !== 'string' || !/^https:\/\/[a-z0-9.-]+\.blob\.vercel-storage\.com\//i.test(u)) throw Object.assign(new Error('Hay una foto sin subir.'), { status: 400 })
    return u
  })
}

const SQL_VENTAS = `select (v.ocurrida_en at time zone 'America/Argentina/Buenos_Aires')::date::text as dia,
    l->>'product_id' as producto, l->>'size_id' as variante, (l->>'cantidad')::int as cantidad, (l->>'precio')::numeric as precio
  from venta_ficha v, jsonb_array_elements(v.lineas) l
  where v.estado = 'confirmada' and not v.prueba and v.tipo = 'venta'
    and v.ocurrida_en >= ($1::date::timestamp at time zone 'America/Argentina/Buenos_Aires')`

/** Lo del ERP para la lista. Una consulta tras otra: un cliente de pg ⛔ corre dos a la vez. */
async function delErp(pg, { desde, costos }) {
  const filas = async (sql, p) => (await pg.query(sql, p)).rows
  const proveedores = await filas('select id::text as id, nombre, prm_id, ingresos_id from proveedor where activo')
  const productos = await filas(`select id::text as id, nombre, proveedor_id::text as proveedor, codigo_proveedor as codigo
    from producto where proveedor_id is not null`)
  const variantes = await filas(`select v.product_id::text as producto, v.size_id::text as variante, v.talle as nombre, v.sku, v.activa
    from variante v join producto p on p.id = v.product_id where p.proveedor_id is not null order by v.product_id, v.size_id`)
  // Lo que hay para vender: el Local y el Depósito, como lo mira la reposición.
  const stock = await filas(`select product_id::text as producto, size_id::text as variante, sum(cantidad)::int as unidades
    from stock_movimiento where deposito in ('local', 'deposito') group by 1, 2 having sum(cantidad) > 0`)
  const ventas = await filas(SQL_VENTAS, [desde])
  const precios = await filas(`select product_id::text as producto, lista, precio,
      (vigente_desde at time zone 'America/Argentina/Buenos_Aires')::date::text as dia
    from producto_precio where lista in ('online', 'local') order by vigente_desde`)
  // 🔴 Sin el permiso, el costo ⛔ se lee: ⛔ viaja.
  const costo = costos ? await filas('select product_id::text as producto, costo from costo_vigente') : null
  return { proveedores, productos, variantes, stock, ventas, precios, costo }
}

async function leerProveedores(marca, perfil) {
  const hoy = hoyEnArgentina()
  const guardados = esAdmin(perfil) ? undefined : await rolesGuardadosDeMarcas([marca], { conMotor })
  const costos = puedeErp(perfil, marca, 'costos', undefined, guardados)
  const [erp, locales] = await Promise.all([
    conMotor(marca, 'Los proveedores de Compras en Flores', (pg) => delErp(pg, { desde: masDias(hoy, -29), costos })),
    leerTodo(sb(), 'proveedor_local', (t) => t.select('id, nombre, telefono, proveedor_id_ingresos, estado').order('id')),
  ])
  if (erp.status) return erp
  return {
    proveedores: armarProveedores({
      proveedores: erp.proveedores,
      locales,
      productos: erp.productos,
      variantes: erp.variantes,
      vendidas: contarVendidas(erp.ventas, erp.precios, hoy),
      stock: new Map(erp.stock.map((s) => [`${s.producto}|${s.variante}`, s.unidades])),
      costos: erp.costo ? new Map(erp.costo.map((c) => [c.producto, Number(c.costo)])) : null,
    }),
  }
}

/** Compra sugerida. El costo, con la misma regla que en la lista: sin el permiso ⛔ se lee. */
async function leerSugerida(marca, perfil) {
  const guardados = esAdmin(perfil) ? undefined : await rolesGuardadosDeMarcas([marca], { conMotor })
  const costos = puedeErp(perfil, marca, 'costos', undefined, guardados)
  const guardadas = leerTodo(sb(), REGLAS, (t) => t.select('proveedor_erp_id, proveedor, reglas, creado_en').eq('marca', marca).order('creado_en').order('id'))
  const [erp, respuestas] = await Promise.all([
    conMotor(marca, 'La compra sugerida', async (pg) => {
      const { ritmos, reglas } = await leerRitmos(pg, hoyEnArgentina(), guardadas)
      if (!costos) return { ritmos, reglas }
      const costo = new Map((await pg.query('select product_id::text as producto, costo from costo_vigente')).rows.map((c) => [c.producto, Number(c.costo)]))
      return { reglas, ritmos: Object.fromEntries(Object.entries(ritmos).map(([p, l]) => [p, l.map((g) => ({ ...g, costo: costo.get(g.id) ?? null }))])) }
    }),
    leerTodo(sb(), RESPUESTAS, (t) => t.select(COLUMNAS_RESPUESTA).eq('marca', marca).order('creado_en').order('id')),
    // Si falla, falla acá: adentro se espera recién al final.
    guardadas,
  ])
  if (erp.status) return erp
  return { ritmos: erp.ritmos, reglas: erp.reglas, respuestas }
}

/** Sólo suma filas: la misma respuesta mandada dos veces (un reintento) es una. */
async function guardarRespuesta(marca, r, quien) {
  const fila = {
    id: texto(r?.id, 60), marca, proveedor: texto(r?.proveedor, 120), proveedor_erp_id: texto(r?.proveedor_erp_id, 40),
    proveedor_local_id: texto(r?.proveedor_local_id, 60), producto_id: texto(r?.producto_id, 40), producto: texto(r?.producto) || '',
    variante: texto(r?.variante, 60), respuesta: r?.respuesta, fecha: r?.fecha, compra_id: texto(r?.compra_id, 60), creado_por: quien,
  }
  if (!fila.id) return { status: 400, error: 'Falta el id de la respuesta.' }
  const motivo = errorDeRespuesta(fila)
  if (motivo) return { status: 400, error: motivo }
  const { error } = await sb().from(RESPUESTAS).insert(fila)
  if (error && error.code !== '23505') throw error
  return { ok: true, id: fila.id }
}

/** Las reglas de un proveedor. Cambian lo que se compra: sólo admin. Suma una fila; manda la última. */
async function guardarReglas(marca, body, perfil) {
  if (!esAdmin(perfil)) return { status: 403, error: 'Sin permiso.' }
  const fila = { id: texto(body.id, 60), marca, proveedor_erp_id: texto(body.proveedor_erp_id, 40), proveedor: texto(body.proveedor, 120), reglas: limpiarReglas(body.reglas), creado_por: perfil.name || null }
  if (!fila.id || !fila.proveedor_erp_id || !fila.proveedor) return { status: 400, error: 'Falta el proveedor.' }
  const motivo = errorDeReglas(fila.reglas)
  if (motivo) return { status: 400, error: motivo }
  const { error } = await sb().from(REGLAS).insert(fila)
  if (error && error.code !== '23505') throw error
  return { ok: true, id: fila.id }
}

/** Cuántas de cada variante. Lo que ⛔ es un número mayor a cero ⛔ entra; sin ninguna, el producto queda sólo marcado. */
function cantidadesDe(x) {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return null
  const l = Object.entries(x).slice(0, TOPE_VARIANTES).map(([n, u]) => [String(n).trim().slice(0, 60), Math.round(Number(u))])
    .filter(([n, u]) => n && u > 0 && u <= 9999)
  return l.length ? Object.fromEntries(l) : null
}

async function guardarCompra(marca, crudo, quien) {
  const c = {
    id: texto(crudo?.id, 60),
    marca,
    proveedor: texto(crudo?.proveedor, 120),
    proveedor_erp_id: texto(crudo?.proveedor_erp_id, 40),
    proveedor_local_id: texto(crudo?.proveedor_local_id, 60),
    fecha: crudo?.fecha,
    total: crudo?.total,
    pagos: Array.isArray(crudo?.pagos) ? crudo.pagos.map((p) => ({ medio: p?.medio, monto: p?.monto })) : [],
    factura_modo: crudo?.factura_modo,
    factura_valor: crudo?.factura_valor,
    factura_estado: crudo?.factura_estado,
    factura_para: crudo?.factura_para || null,
    fotos: urls(crudo?.fotos),
    facturas: urls(crudo?.facturas),
    capturas: urls(crudo?.capturas),
    productos: (Array.isArray(crudo?.productos) ? crudo.productos : []).slice(0, TOPE_PRODUCTOS)
      .map((p) => {
        const cantidades = cantidadesDe(p?.cantidades)
        return { id: texto(p?.id, 40), nombre: texto(p?.nombre) || '', foto: texto(p?.foto, 600), ...(cantidades ? { cantidades } : {}), ...(p?.nuevo ? { nuevo: true } : {}) }
      }).filter((p) => p.id),
  }
  if (!c.id) return { status: 400, error: 'Falta el id de la compra.' }
  const motivo = errorDeCompra(c)
  if (motivo) return { status: 400, error: motivo }

  const fila = { ...prepararCompra(c), actualizado_por: quien, actualizado_en: new Date().toISOString() }
  const base = sb()
  // Primero se edita la que está y, si no hay, se carga: así `creado_por` queda del que la cargó.
  const editar = () => base.from(TABLA).update(fila).eq('id', c.id).eq('marca', marca).select('id')
  let r = await editar()
  if (!r.error && !(r.data || []).length) {
    r = await base.from(TABLA).insert({ ...fila, creado_por: quien }).select('id')
    // Dos reintentos a la vez: el otro ya la cargó.
    if (r.error?.code === '23505') r = await editar()
  }
  if (r.error) throw r.error
  if (!(r.data || []).length) return { status: 409, error: 'No se pudo guardar la compra.' }
  return { ok: true, id: c.id }
}

/**
 * El proveedor nuevo entra al PRM, que es de donde el ERP toma los suyos (`sembrarProveedores`) y donde está su WhatsApp.
 * Uno que ya está con ese nombre ⛔ se repite: se devuelve ése.
 */
async function crearProveedor(p, quien) {
  const id = texto(p?.id, 60)
  const nombre = texto(p?.nombre, 120)
  const telefono = texto(p?.whatsapp, 40)
  if (!id) return { status: 400, error: 'Falta el id del proveedor.' }
  if (!nombre) return { status: 400, error: 'Falta el nombre.' }
  const base = sb()
  const locales = await leerTodo(base, 'proveedor_local', (t) => t.select('id, nombre, telefono').order('id'))
  const ya = locales.find((l) => l.id === id) || locales.find((l) => normal(l.nombre) === normal(nombre))
  if (ya) {
    if (telefono && !ya.telefono) {
      const { error } = await base.from('proveedor_local').update({ telefono, actualizado_en: new Date().toISOString() }).eq('id', ya.id)
      if (error) throw error
    }
    return { ok: true, id: ya.id, yaExistia: ya.id !== id }
  }
  const { error } = await base.from('proveedor_local').insert({ id, nombre, telefono, zona: 'Flores', estado: 'compro', creado_por: quien })
  if (error && error.code !== '23505') throw error
  return { ok: true, id, yaExistia: false }
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  const perfil = await exigirUsuario(req, res)
  if (!perfil) return
  const body = req.body || {}
  const marca = String(req.query?.store || body.store || '').toLowerCase()
  if (!puedeVerAlguna(perfil, marca, LLAVE)) return res.status(403).json({ ok: false, error: 'Sin permiso.' })
  if (!MARCAS.includes(marca)) return res.status(400).json({ ok: false, error: 'Marca inválida.' })

  const contestar = (r) => (r.status ? res.status(r.status).json({ ok: false, error: r.error }) : res.status(200).json({ ok: true, ...r }))
  try {
    if (req.method === 'GET') {
      if (req.query.action === 'sugerida') return contestar(await leerSugerida(marca, perfil))
      if (req.query.action === 'proveedores') return contestar(await leerProveedores(marca, perfil))
      if (req.query.action === 'compras') {
        return contestar({ compras: await leerTodo(sb(), TABLA, (t) => t.select(COLUMNAS).eq('marca', marca).order('fecha', { ascending: false }).order('id', { ascending: false })) })
      }
      return res.status(400).json({ ok: false, error: 'Acción inválida.' })
    }
    if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Método no permitido.' })

    const quien = perfil.name || null
    if (body.action === 'compra.guardar') return contestar(await guardarCompra(marca, body.compra, quien))
    if (body.action === 'compra.eliminar') {
      const id = texto(body.id, 60)
      if (!id) return res.status(400).json({ ok: false, error: 'Falta el id de la compra.' })
      const { error } = await sb().from(TABLA).delete().eq('id', id).eq('marca', marca)
      if (error) throw error
      return contestar({ id })
    }
    if (body.action === 'respuesta.guardar') return contestar(await guardarRespuesta(marca, body.respuesta, quien))
    if (body.action === 'reglas.guardar') return contestar(await guardarReglas(marca, body, perfil))
    if (body.action === 'proveedor.crear') return contestar(await crearProveedor(body.proveedor, quien))
    return res.status(400).json({ ok: false, error: 'Acción inválida.' })
  } catch (e) {
    if (sinTabla(e)) return res.status(409).json({ ok: false, error: 'Todavía no disponible.' })
    if (e?.status) return res.status(e.status).json({ ok: false, error: e.message })
    console.error('[compras-flores]', e)
    return res.status(500).json({ ok: false, error: 'No se pudo: volvé a intentar.' })
  }
}
