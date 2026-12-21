/**
 * POSVENTA en Areben Gestión (Bruno 21-dic-2026; maqueta https://claude.ai/artifact/RhE5QPUjgGuvmYgu7tTMyc). ⛔ Archivo `_`: NO es una ruta;
 * lo monta `api/_erp.js`, que ya pidió el permiso (`ver` para leer, `posventa` para cargar y cerrar).
 *
 *   GET  ?recurso=erp&vista=posventa&marca=…[&leer=1]   las incidencias abiertas; con `leer`, antes le pregunta al Correo por las que lo piden
 *   POST { accion: 'posventa-cargar', marca, linea?, ref, envio, tipo?, transporte, codigo?, sin_codigo?, pedido?, cliente?, proveedor?, producto?,
 *          motivo?, nota?, responsable }
 *   POST { accion: 'posventa-codigo', marca, id, ref, codigo }
 *   POST { accion: 'posventa-cerrar', marca, id, ref, cierre, nota? }
 *
 * Guarda el MOTOR (`motor/posventa/incidencia.mjs`, sql/123). El Correo se lee acá (consulta pública, la misma de Seguimiento de envíos) y la
 * lectura se le pasa al motor. ⛔ Mueve stock ni plata: «Recibir» sólo cierra la incidencia.
 */
import { cuerpoCorreo, lecturaDelCorreo, pideLectura } from '../lib/erp/posventa.core.js'
import { enlaceAndreani } from '../motor/posventa/incidencia.core.mjs'

export const ACCIONES_POSVENTA = ['posventa-cargar', 'posventa-codigo', 'posventa-cerrar']
export const MARCAS_POSVENTA = ['bdi', 'zattia']
const CORREO = 'https://www.correoargentino.com.ar/sites/all/modules/custom/ca_forms/api/wsFacade.php'
/** Por pedido, a lo sumo estas lecturas del Correo, de a tantas a la vez: la pantalla ⛔ espera más de ~10 s. */
const LECTURAS_POR_PEDIDO = 24
const A_LA_VEZ = 6

const mal = (error, status = 400, codigo) => ({ status, error, ...(codigo ? { codigo } : {}) })
const delMotor = (r) => mal(`${String(r.error.mensaje).replace(/\.$/, '')}.`, r.error.codigo === 'NO_ENCONTRADA' ? 404 : r.error.codigo === 'ENTRADA_INVALIDA' ? 400 : 409, r.error.codigo)

/** Lo que va a la pantalla: la incidencia y, si es de Andreani, su página. */
const paraPantalla = (i) => ({ ...i, andreani: i.transporte === 'andreani' ? enlaceAndreani(i.codigo) : null })

/** La historia de un código en el Correo, o null (no lo encuentra, no contestó o cambió la página). */
export async function preguntarAlCorreo(codigo, { fetch: f = fetch, ahora = Date.now() } = {}) {
  const body = cuerpoCorreo(codigo)
  if (!body) return null
  try {
    const r = await f(CORREO, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'X-Requested-With': 'XMLHttpRequest', 'User-Agent': 'Mozilla/5.0' },
      body,
      signal: AbortSignal.timeout(8000),
    })
    if (!r.ok) return null
    return lecturaDelCorreo(await r.text(), ahora)
  } catch {
    return null
  }
}

async function enTandas(items, n, fn) {
  const out = []
  for (let i = 0; i < items.length; i += n) out.push(...(await Promise.all(items.slice(i, i + n).map(fn))))
  return out
}

/** Las abiertas de la marca (Zattia trae también Stunned). Con `leer`, antes actualiza las del Correo que hace rato no se leen. */
export async function datosPosventa({ marca, leer = false, prueba = false }, deps) {
  if (!MARCAS_POSVENTA.includes(marca)) return mal('Todavía no disponible.')
  const { hayIncidencias, incidenciasAbiertas, leidaDelCorreo } = await import('../motor/posventa/incidencia.mjs')
  const listar = () => deps.conMotor(marca, 'Posventa · lista', async (pg) => ((await hayIncidencias(pg)) ? { incidencias: await incidenciasAbiertas(pg, marca, { prueba }) } : mal('Todavía no disponible.', 409, 'FALTA_LA_TABLA')))
  let r = await listar()
  if (r.status || !leer) return r.status ? r : { incidencias: r.incidencias.map(paraPantalla) }
  const ahora = deps.ahora ?? Date.now()
  const pendientes = r.incidencias.filter((i) => pideLectura(i, ahora)).slice(0, LECTURAS_POR_PEDIDO)
  if (pendientes.length) {
    const leidas = (await enTandas(pendientes, A_LA_VEZ, async (i) => ({ i, lectura: await preguntarAlCorreo(i.codigo, { fetch: deps.fetch, ahora }) }))).filter((x) => x.lectura)
    const leida_en = new Date(ahora).toISOString()
    if (leidas.length) {
      await deps.conMotor(marca, 'Posventa · Correo', async (pg) => {
        for (const { i, lectura } of leidas) await leidaDelCorreo(pg, { id: i.id, codigo: i.codigo, lectura, leida_en })
      })
      r = await listar()
      if (r.status) return r
    }
  }
  return { incidencias: r.incidencias.map(paraPantalla), leidas: pendientes.length }
}

/** La línea de la incidencia: en Zattia puede ser Stunned; ⛔ otra. */
const lineaDe = (marca, linea) => (marca === 'zattia' && linea === 'stunned' ? 'stunned' : marca)

export async function accionPosventa({ accion, body, usuario }, deps) {
  const marca = String(body.marca || '')
  if (!MARCAS_POSVENTA.includes(marca)) return mal('Todavía no disponible.')
  const m = await import('../motor/posventa/incidencia.mjs')
  const r = await deps.conMotor(marca, `Posventa · ${accion}`, async (pg) => {
    if (accion === 'posventa-cargar') {
      const { accion: _a, linea, marca: _m, recurso: _r, prueba: _p, ...resto } = body
      return m.cargarIncidencia(pg, { ...resto, marca: lineaDe(marca, linea), usuario })
    }
    // Una incidencia de OTRA base ⛔ se toca desde ésta: el motor la busca por id en la base de la marca.
    const ya = await m.unaIncidencia(pg, String(body.id || '')).catch(() => null)
    if (ya && !(marca === 'zattia' ? ['zattia', 'stunned'] : [marca]).includes(ya.marca)) return { ok: false, error: { codigo: 'NO_ENCONTRADA', mensaje: 'Esa incidencia no existe' } }
    if (accion === 'posventa-codigo') return m.codigoDeIncidencia(pg, { id: body.id, ref: body.ref, usuario, codigo: body.codigo })
    return m.cerrarIncidencia(pg, { id: body.id, ref: body.ref, usuario, cierre: body.cierre, nota: body.nota })
  })
  if (r.status) return r
  if (!r.ok) return delMotor(r)
  let inc = r.incidencia
  // Recién cargada o con código nuevo: se lee al Correo ya, así la pantalla dice «El Correo no encuentra ese código» en el momento.
  if (accion !== 'posventa-cerrar' && pideLectura(inc, deps.ahora ?? Date.now())) {
    const lectura = await preguntarAlCorreo(inc.codigo, { fetch: deps.fetch })
    if (lectura) {
      const g = await deps.conMotor(marca, 'Posventa · Correo', async (pg) => {
        await m.leidaDelCorreo(pg, { id: inc.id, codigo: inc.codigo, lectura, leida_en: new Date().toISOString() })
        return { inc: await m.unaIncidencia(pg, inc.id) }
      })
      if (!g.status && g.inc) inc = g.inc
    }
    return { ok: true, ya_existia: r.ya_existia === true, incidencia: paraPantalla(inc), correo: lectura ? 'leido' : 'no-encontrado' }
  }
  return { ok: true, ya_existia: r.ya_existia === true, incidencia: paraPantalla(inc) }
}
