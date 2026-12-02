/**
 * ERP › Ajustes (sólo admin, lo chequea `api/_erp.js`): el AJUSTE DE STOCK CON MOTIVO contra la base del motor (sql/026).
 * Armar, aprobar y descartar van por el contrato del motor (`motor/stock/ajuste.mjs`) por pg, en una transacción; la
 * pantalla se arma en `lib/erp/ajuste.core.js`.
 *
 *   GET  ?recurso=erp&vista=ajustes&linea=bdi|zattia|stunned    los ajustes de la línea + la lista «A contar»
 *   POST {recurso:'erp', accion:'crear-ajuste', linea, deposito, motivo, detalle?, fuente?, renglones}
 *   POST {recurso:'erp', accion:'aprobar-ajuste', linea, ajusteId}
 *   POST {recurso:'erp', accion:'descartar-ajuste', linea, ajusteId, motivo}
 *   POST {recurso:'erp', accion:'eliminar-ajuste', linea, ajusteId}     sólo Admin (`configurar`): el aplicado vuelve atrás (Bruno 18-nov)
 *
 * 🔑 EN SOMBRA (Bruno, 18-oct: todo en paralelo con GN): el ajuste mueve SÓLO el libro del ERP. ⛔ GN ni Tienda Nube: el
 * equipo sigue ajustando en GN como hoy. Sirve para cerrar «El ERP dice otro stock» de la conciliación contando la prenda.
 */
import { LINEAS, armarAContar, baseDe, filaDeAjuste, leerCrearAjuste, textoDeAviso } from '../lib/erp/ajuste.core.js'
import { textoDelMotor } from '../lib/erp/venta.core.js'

const SIN_TABLA = 'Todavía no disponible.'
const STATUS = { ENTRADA_INVALIDA: 400, QUEDA_NEGATIVO: 409, SIN_DIFERENCIAS: 409, YA_RESUELTO: 409, NO_ENCONTRADO: 404, NO_APLICADO: 409, DE_OTRO_FLUJO: 409, ANTES_DEL_CORTE: 409 }
const motor = () => import('../motor/stock/ajuste.mjs')
/** Lo que el motor dice en palabras del motor («libro», «aplicado», `local`), dicho como en la pantalla. */
const MENSAJE = {
  SIN_DIFERENCIAS: 'Lo contado coincide: no hay nada que ajustar.',
  QUEDA_NEGATIVO: 'No hay stock suficiente. Si el producto está, contalo primero.',
  YA_RESUELTO: 'Ese ajuste ya se resolvió: actualizá.',
  NO_ENCONTRADO: 'Ese ajuste no existe.',
}
const errorDe = (r) => ({ status: STATUS[r.error.codigo] ?? 409, error: MENSAJE[r.error.codigo] ?? textoDelMotor(r.error) })
/** Eliminar un aplicado: el porqué en palabras de la pantalla. QUEDA_NEGATIVO trae del motor el producto y los números. */
const AL_ELIMINAR = {
  YA_RESUELTO: 'Ese ajuste ya está eliminado: actualizá.',
  NO_APLICADO: 'Está pendiente: se descarta.',
  DE_OTRO_FLUJO: 'Se deshace desde donde se hizo (canje, reclamo, pedido o salida).',
  ANTES_DEL_CORTE: 'Es anterior al inicio: no se puede eliminar.',
}
const errorAlEliminar = (r) => (r.error.codigo === 'QUEDA_NEGATIVO'
  ? { status: 409, error: 'No se puede eliminar: lo que sumó ya salió.' }
  : AL_ELIMINAR[r.error.codigo] ? { status: STATUS[r.error.codigo] ?? 409, error: AL_ELIMINAR[r.error.codigo] } : errorDe(r))
const conAvisos = (r) => (r.avisos || []).map((a) => ({ ...a, texto: textoDeAviso(a) }))

/** Las ventas del motor que entraron con el PIN de la encargada y piden contar (`detalle.contar`, motor 2/3). */
async function ventasAContar(pg, linea) {
  return (await pg.query(`select id, numero, deposito, ocurrida_en, detalle->'contar' as contar from venta
    where marca = $1 and detalle ? 'contar' and estado <> 'anulada' order by ocurrida_en desc limit 200`, [linea])).rows
}

export async function ajustesDeLinea({ linea }, deps) {
  if (!LINEAS.includes(linea)) return { status: 400, error: 'Todavía no disponible.' }
  const m = await motor()
  // La conciliación sale por supabase-js (⛔ ocupa la conexión pg); va en paralelo con lo del motor.
  const conciliacion = deps.conciliacionDelDia({ tienda: linea, fecha: null }).catch(() => null)
  const r = await deps.conMotor(baseDe(linea), 'Los ajustes', async (pg) => {
    const { sinTablas, ajustes } = await m.ajustesDe(pg, { linea, limite: 200 })
    if (sinTablas) return { status: 409, error: SIN_TABLA }
    // ¿Se puede «Eliminar»? La misma regla que frena en el motor (sin la 063 ⇒ sin corte ⇒ ninguno).
    const [corte] = (await pg.query('select instante from erp_corte where linea = $1', [linea]).catch(() => ({ rows: [] }))).rows
    for (const a of ajustes) a.eliminable = !m.porQueNoSeElimina(a, corte?.instante ?? null)
    return { ajustes, contar: await ventasAContar(pg, linea) }
  })
  if (r.status) return r
  const conc = await conciliacion
  const ids = [...r.ajustes.flatMap((a) => a.renglones.map((x) => Number(x.product_id))), ...r.contar.flatMap((v) => (v.contar || []).map((c) => Number(c.product_id)))]
  const nombres = await deps.nombresDeVariantes(baseDe(linea), ids)
  return {
    ...armarAContar({ linea, conciliacion: conc && !conc.status && !conc.sinTablas ? conc : null, contar: r.contar, ajustes: r.ajustes, nombres }),
    sinConciliacion: !conc || Boolean(conc.status) || Boolean(conc.sinTablas),
    ajustes: r.ajustes.map((a) => filaDeAjuste(a, nombres)),
  }
}

export async function crearAjusteErp({ body, usuario }, deps) {
  const e = leerCrearAjuste(body)
  if (e.error) return { status: 400, error: e.error }
  const m = await motor()
  return deps.conMotor(baseDe(e.linea), 'Los ajustes', async (pg) => {
    const r = await m.crearAjuste(pg, { ...e, usuario })
    if (!r.ok) return errorDe(r)
    return { ok: true, numero: r.ajuste.numero, id: r.ajuste.id, renglones: r.renglones.length, avisos: conAvisos(r) }
  })
}

export async function resolverAjusteErp({ body, usuario, aprobar }, deps) {
  const linea = String(body?.linea || '')
  if (!LINEAS.includes(linea)) return { status: 400, error: 'Todavía no disponible.' }
  const m = await motor()
  return deps.conMotor(baseDe(linea), 'Los ajustes', async (pg) => {
    // El ajuste tiene que ser de ESTA línea: el id viaja del navegador.
    const [a] = (await pg.query('select linea from stock_ajuste where id = $1', [String(body?.ajusteId || '')]).catch(() => ({ rows: [] }))).rows
    if (!a || a.linea !== linea) return { status: 404, error: 'Ese ajuste no existe.' }
    const r = aprobar
      ? await m.aprobarAjuste(pg, { ajuste_id: body.ajusteId, usuario })
      : await m.rechazarAjuste(pg, { ajuste_id: body.ajusteId, usuario, motivo: body.motivo })
    if (!r.ok) return errorDe(r)
    return { ok: true, numero: r.ajuste.numero, estado: r.ajuste.estado, movimientos: r.movimientos ?? 0, avisos: conAvisos(r) }
  })
}

/** «Eliminar» un ajuste aplicado (sólo Admin, lo frena `api/_erp.js`): el motor escribe el movimiento contrario y lo marca eliminado. */
export async function eliminarAjusteErp({ body, usuario }, deps) {
  const linea = String(body?.linea || '')
  if (!LINEAS.includes(linea)) return { status: 400, error: 'Todavía no disponible.' }
  const m = await motor()
  return deps.conMotor(baseDe(linea), 'Los ajustes', async (pg) => {
    // El ajuste tiene que ser de ESTA línea: el id viaja del navegador.
    const [a] = (await pg.query('select linea from stock_ajuste where id = $1', [String(body?.ajusteId || '')]).catch(() => ({ rows: [] }))).rows
    if (!a || a.linea !== linea) return { status: 404, error: 'Ese ajuste no existe.' }
    const r = await m.eliminarAjuste(pg, { ajuste_id: body.ajusteId, usuario })
    if (!r.ok) return errorAlEliminar(r)
    return { ok: true, numero: r.ajuste.numero, estado: r.ajuste.estado, movimientos: r.movimientos }
  })
}

/**
 * AJUSTAR DESDE EL LOCAL (Bruno 2-dic: «que las chicas del local puedan ajustar el stock, eso sería importante»; Tablero 2254,
 * ítem 730). Permiso `ajustar-local` (⛔ `ajustar`, que además transfiere): SÓLO la ubicación Local y UNA prenda, con el
 * usuario y el PIN de quien lo hace (Bruno: «cada chica pone el suyo»; ⛔ una lista de personas, «revela mucha info»). El PIN
 * se prueba ACÁ (`autorizarConPin`); el ajuste queda a nombre de esa persona. Crear + aprobar en el servidor, salvo que la
 * aprobación de conteos esté prendida (`aprobar`: false): ahí queda pendiente para quien aprueba.
 *   POST {recurso:'erp', accion:'ajustar-local', linea, deposito:'local', motivo, detalle?, renglones:[1], persona, pin}
 */
const plano = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '')

/**
 * El usuario del PIN a partir de lo que escribió la chica: el usuario exacto, o el ÚNICO con PIN cuyo usuario empieza con
 * eso («Camila» → `camilaquintana`). Si hay dos o ninguno, va lo escrito y el PIN dice que ⛔ está (⛔ se adivina).
 */
export async function usuarioDePin(base, escrito, conMotor) {
  const q = plano(escrito)
  if (!q) return escrito
  let usuarios = []
  try { usuarios = (await conMotor(base, 'Los PINs', (db) => db.query('select usuario from erp_pin')))?.rows?.map((r) => r.usuario) ?? [] } catch { return escrito }
  const exacto = usuarios.find((u) => plano(u) === q)
  if (exacto) return exacto
  const empiezan = usuarios.filter((u) => plano(u).startsWith(q))
  return empiezan.length === 1 ? empiezan[0] : escrito
}

export async function ajustarLocalErp({ body, aprobar }, deps) {
  const e = leerCrearAjuste({ ...body, fuente: 'mano' })
  if (e.error) return { status: 400, error: e.error }
  if (e.deposito !== 'local') return { status: 400, error: 'Desde el local se ajusta sólo el Local.' }
  if (e.renglones.length !== 1) return { status: 400, error: 'Un producto por vez.' }
  const base = baseDe(e.linea)
  // «Camila» ⛔ es el usuario del PIN (`camilaquintana`): se busca entre los que tienen PIN, ⛔ mostrando la lista (Bruno 2-dic).
  const persona = await usuarioDePin(base, body?.persona, deps.conMotor)
  const pin = await deps.autorizarConPin({ marca: base, persona, pin: body?.pin }, { conMotor: deps.conMotor })
  // El PIN se guarda con el USUARIO del monitor (`camilaquintana`, ⛔ «Camila»): lo dice, ⛔ «no tiene PIN» a secas (2-dic, Camila).
  if (!pin.autoriza) return pin.codigo === 'SIN_PIN' ? { ...pin, error: `No hay PIN para «${String(body?.persona ?? '').trim()}». Escribí tu nombre y apellido, o tu usuario del monitor.` } : pin
  const quien = pin.autoriza.usuario
  const m = await motor()
  return deps.conMotor(base, 'Los ajustes', async (pg) => {
    const c = await m.crearAjuste(pg, { ...e, usuario: quien })
    if (!c.ok) return errorDe(c)
    if (!aprobar) return { ok: true, numero: c.ajuste.numero, id: c.ajuste.id, pendiente: true, responsable: quien }
    const r = await m.aprobarAjuste(pg, { ajuste_id: c.ajuste.id, usuario: quien })
    if (!r.ok) return { ...errorDe(r), numero: c.ajuste.numero }
    return { ok: true, numero: r.ajuste.numero, id: c.ajuste.id, pendiente: false, responsable: quien, avisos: conAvisos(r) }
  })
}
