/**
 * Exhibición de BDI: la pared de fundas del local (151 lugares), sus cambios y el escaneo de quien retira y exhibe.
 *
 *   GET  ?recurso=exhibicion-bdi                                     la pared, los cambios, las propuestas y las próximas
 *   POST { recurso, accion: 'elegir', cambios: [{ lugar, p, t }] }    elige la funda de uno o varios lugares (pide `editar`)
 *   POST { recurso, accion: 'deshacer', id }                          saca un cambio pendiente (`editar`)
 *   POST { recurso, accion: 'enviar', cambios: [{ lugar, p, t }] }    los manda a Reposición (`editar`)
 *   POST { recurso, accion: 'escanear', codigo }                      retira o exhibe, según lo que siga
 *   POST { recurso, accion: 'transferir', destino }                   las retiradas vuelven al Depósito o pasan al Local
 *   POST { recurso, accion: 'ajuste', lugar, motivo }                 la funda exhibida está fallada o falta (`editar`)
 *   POST { recurso, accion: 'configurar', stockMinimo, coleccion? }   (`editar`)
 *   POST { recurso, accion: 'disenos', disenos: [...] }               color, estilo, colección (`editar`; lo usa el script del armado)
 *
 * ⛔ Archivo `_`: NO es una ruta, entra por `api/datos.js`.
 *
 * 🔑 QUÉ MUEVE STOCK: exhibir y retirar ⛔ (la funda sigue en la ubicación Exhibición). Lo mueven los verbos del motor: la entrada
 *    la hace Reposición al preparar, la vuelta es `transferir` y lo fallado o faltante es `ajuste`.
 * 🔴 Los verbos del motor abren SU transacción ⇒ ⛔ entran en la de acá. El orden es: marcar lo propio (así un segundo pedido ya no lo
 *    encuentra), mover, y si el motor dijo que no, desmarcar.
 */
import { randomUUID } from 'node:crypto'
import { exigirUsuario } from './_auth.js'
import { conMotor } from './_motor-pg.js'
import { puedeSub, puedeVerAlguna } from '../lib/permisos.core.js'
import { SQL_CATALOGO, cambioDe, catalogoDe, esRetiradaEnLocal, lugarDe } from '../lib/exhibicion-bdi/datos.core.js'
import { armarPared, indiceDe, leerCodigo, porQueNoSeElige, reemplazo } from '../lib/exhibicion-bdi/reglas.core.js'

const ABIERTOS = ['pendiente', 'en_reposicion', 'preparada', 'retirada']
const DEPOSITO = 'deposito_minorista'
/** A dónde pueden ir las retiradas. ¿? Bruno todavía ⛔ definió cuál es la de siempre: se elige al transferir. */
export const DESTINOS = { [DEPOSITO]: 'Depósito', local: 'Local' }
const MOTIVO_AJUSTE = { fallado: 'fallado', faltante: 'faltante_robo' }

const q = async (db, sql, p = []) => (await db.query(sql, p)).rows
const no = (status, error) => ({ status, error })
const mismaFunda = (a, b) => !!a && !!b && a.p === b.p && a.t === b.t
const leerFundas = (l) => (Array.isArray(l) && l.length > 0 && l.length <= 151
  && l.every((c) => indiceDe(c?.lugar) >= 0 && Number.isInteger(c.p) && Number.isInteger(c.t))
  && new Set(l.map((c) => c.lugar)).size === l.length ? l.map((c) => ({ lugar: c.lugar, p: c.p, t: c.t })) : null)

/** Todo lo de la pared cambia de a uno: el candado dura lo que la transacción. Un `{ status }` ⇒ rollback. */
async function enTransaccion(db, fn) {
  await db.query('begin')
  try {
    await db.query(`select pg_advisory_xact_lock(hashtextextended('exhibicion-bdi', 0))`)
    const r = await fn()
    await db.query(r?.status ? 'rollback' : 'commit')
    return r
  } catch (e) {
    await db.query('rollback').catch(() => {})
    throw e
  }
}

/** Lo que hay en la base, con las reglas ya corridas. */
async function leer(db) {
  const [config] = await q(db, 'select stock_minimo, coleccion from exhibicion_config where id = 1')
  const lugares = (await q(db, 'select * from exhibicion_lugar')).map(lugarDe)
  const filas = await q(db, `select * from exhibicion_cambio
    where estado = any($1) or (estado = 'exhibida' and (exhibido_en >= now() - interval '7 days' or (sale_product_id is not null and retiro_ref is null)))`, [ABIERTOS])
  const abiertos = filas.filter((r) => ABIERTOS.includes(r.estado)).map(cambioDe)
  const retiradas = filas.filter(esRetiradaEnLocal).map(cambioDe)
  const usadas = [...lugares.map((l) => l.funda), ...filas.map(cambioDe).flatMap((c) => [c.sale, c.entra])].filter(Boolean)
  const catalogo = catalogoDe(await q(db, SQL_CATALOGO, [usadas.map((f) => f.p), usadas.map((f) => f.t)]), await q(db, 'select * from exhibicion_diseno'), usadas)
  const minimo = Number(config?.stock_minimo ?? 50)
  const [dep] = await q(db, `select activo from deposito where marca = 'bdi' and id = 'exhibicion'`)
  return {
    ...armarPared({ lugares, cambios: abiertos, disenos: catalogo, minimo }), lugares, abiertos, retiradas, minimo, coleccion: config?.coleccion ?? '',
    recientes: filas.filter((r) => r.estado === 'exhibida' && Date.now() - new Date(r.exhibido_en).getTime() < 7 * 864e5).map(cambioDe),
    activa: dep?.activo === true,
  }
}

export async function verPared(db) {
  const e = await leer(db)
  return {
    lugares: e.lugares, cambios: e.abiertos, recientes: e.recientes, retiradas: e.retiradas, propuestas: e.propuestas, proximas: e.proximas,
    disenos: [...e.disenos.values()].filter((d) => d.v.length), stockMinimo: e.minimo, coleccion: e.coleccion, activa: e.activa, leidoEn: new Date().toISOString(),
  }
}

const insertar = (db, c, usuario) => q(db, `insert into exhibicion_cambio (lugar, sale_product_id, sale_size_id, entra_product_id, entra_size_id, motivo, creado_por)
  values ($1, $2, $3, $4, $5, $6, $7) returning id`, [c.lugar, c.sale?.p ?? null, c.sale?.t ?? null, c.entra?.p ?? null, c.entra?.t ?? null, c.motivo, usuario])

export function elegir(db, { cambios }, usuario) {
  const lista = leerFundas(cambios)
  if (!lista) return no(400, 'Elegí una funda.')
  return enTransaccion(db, async () => {
    const e = await leer(db)
    for (const { lugar, p, t } of lista) {
      const f = { p, t }
      const actual = e.lugares.find((l) => l.lugar === lugar).funda
      const abierto = e.abiertos.find((c) => c.lugar === lugar)
      if (abierto && abierto.estado !== 'pendiente') return no(409, `${lugar} ya está en Reposición.`)
      if (mismaFunda(actual, f)) return no(409, `En ${lugar} ya está esa funda.`)
      // Lo que este mismo lugar tenía pedido vuelve a contar como libre; y cada una elegida en esta tanda descuenta de la siguiente.
      const libera = abierto?.entra && e.disenos.get(abierto.entra.p)?.v.find((x) => x.t === abierto.entra.t)
      if (libera) libera.libre += 1
      const propuesta = e.propuestas.find((c) => c.lugar === lugar)
      const reservada = propuesta?.entra && e.disenos.get(propuesta.entra.p)?.v.find((x) => x.t === propuesta.entra.t)
      if (reservada) reservada.libre += 1
      const porque = porQueNoSeElige(e.disenos, f)
      if (porque) return no(409, porque)
      e.disenos.get(p).v.find((x) => x.t === t).libre -= 1
      if (abierto) await db.query('update exhibicion_cambio set entra_product_id = $2, entra_size_id = $3 where id = $1', [abierto.id, p, t])
      else await insertar(db, { lugar, sale: actual, entra: f, motivo: propuesta?.motivo ?? (actual ? 'manual' : 'armado') }, usuario)
    }
    return { ok: true, elegidas: lista.length }
  })
}

/** Saca un cambio que todavía ⛔ se mandó. El de un ajuste ⛔: la funda ya no está y el lugar quedaría vacío sin aviso. */
export function deshacer(db, { id }) {
  if (!/^[0-9a-f-]{36}$/i.test(String(id ?? ''))) return no(400, 'Falta el cambio.')
  return enTransaccion(db, async () => {
    const r = await q(db, `update exhibicion_cambio set estado = 'descartada' where id = $1 and estado = 'pendiente' and motivo not in ('fallado', 'faltante') returning id`, [id])
    return r.length ? { ok: true } : no(409, 'Ese cambio ya no se puede deshacer: actualizá.')
  })
}

/**
 * Manda a Reposición los cambios que la persona VIO. Lo propuesto se vuelve a calcular acá: si el stock cambió y ya es otra funda,
 * ⛔ se manda nada y se avisa.
 */
export function enviar(db, { cambios }, usuario) {
  const lista = leerFundas(cambios)
  if (!lista) return no(400, 'No hay cambios para enviar.')
  return enTransaccion(db, async () => {
    const e = await leer(db)
    if (!e.activa) return no(409, 'La ubicación Exhibición no está activa.')
    for (const { lugar, p, t } of lista) {
      const f = { p, t }
      const abierto = e.abiertos.find((c) => c.lugar === lugar)
      const propuesta = e.propuestas.find((c) => c.lugar === lugar)
      const c = abierto ?? propuesta
      if (!c || !mismaFunda(c.entra, f) || (abierto && abierto.estado !== 'pendiente')) return no(409, `${lugar} cambió: actualizá.`)
      const v = e.disenos.get(p)?.v.find((x) => x.t === t)
      if (!v || v.libre < 0) return no(409, `${lugar}: ${e.disenos.get(p)?.nombre ?? 'esa funda'} no tiene stock en Depósito.`)
      const id = abierto ? abierto.id : (await insertar(db, propuesta, usuario))[0].id
      await db.query(`update exhibicion_cambio set estado = 'en_reposicion', enviado_en = now(), enviado_por = $2 where id = $1`, [id, usuario])
    }
    return { ok: true, enviadas: lista.length }
  })
}

/** Un código leído en el Local. Contesta lo que se hizo y en qué lugar; ⛔ mueve stock. */
export function escanear(db, { codigo }, usuario) {
  return enTransaccion(db, async () => {
    const cambios = (await q(db, `select * from exhibicion_cambio where estado in ('preparada', 'retirada')`)).map(cambioDe)
    const fundas = cambios.flatMap((c) => [c.sale, c.entra]).filter(Boolean)
    // Sólo los códigos de esas fundas: el escaneo ⛔ espera la lectura del stock entero.
    const filas = await q(db, `select p.id::text as producto, p.nombre, v.size_id::text as variante, v.talle, v.sku, v.barcode, 0 as dep, 0 as loc, 0 as exh, 0 as v30, 0 as sin_sale
      from producto p join variante v on v.empresa_id = p.empresa_id and v.product_id = p.id
      where p.marca = 'bdi' and (p.id, v.size_id) in (select * from unnest($1::bigint[], $2::bigint[]))`, [fundas.map((f) => f.p), fundas.map((f) => f.t)])
    const disenos = catalogoDe(filas, [], fundas)
    const r = leerCodigo(cambios, disenos, codigo)
    if (r.error) return no(409, r.error)
    const { cambio: c, accion } = r
    if (accion === 'retirar') {
      await db.query(`update exhibicion_cambio set estado = 'retirada', retirado_en = now(), retirado_por = $2 where id = $1`, [c.id, usuario])
      await db.query('update exhibicion_lugar set product_id = null, size_id = null, desde = null, por = $2 where lugar = $1', [c.lugar, usuario])
    } else {
      await db.query(`update exhibicion_cambio set estado = 'exhibida', exhibido_en = now(), exhibido_por = $2 where id = $1`, [c.id, usuario])
      await db.query('update exhibicion_lugar set product_id = $2, size_id = $3, desde = now(), por = $4 where lugar = $1', [c.lugar, c.entra.p, c.entra.t, usuario])
    }
    return { ok: true, accion, id: c.id, lugar: c.lugar, nombre: disenos.get((accion === 'retirar' ? c.sale : c.entra).p).nombre }
  })
}

/** Las retiradas salen de Exhibición en UNA transferencia. Al Depósito queda en camino (la reciben allá); al Local entra ya. */
export async function transferirRetiradas(db, { destino }, usuario) {
  if (!Object.hasOwn(DESTINOS, String(destino))) return no(400, 'Elegí el destino.')
  const m = await import('../motor/stock/transferencia.mjs')
  const ref = randomUUID()
  const tomadas = await enTransaccion(db, () => q(db, `update exhibicion_cambio set retiro_ref = $1
    where sale_product_id is not null and retiro_ref is null and estado in ('retirada', 'exhibida') returning sale_product_id, sale_size_id`, [ref]))
  if (!tomadas.length) return no(409, 'No hay fundas retiradas para transferir.')
  const soltar = () => db.query('update exhibicion_cambio set retiro_ref = null where retiro_ref = $1', [ref])

  const cuenta = new Map()
  for (const r of tomadas) { const k = `${r.sale_product_id}:${r.sale_size_id}`; cuenta.set(k, (cuenta.get(k) ?? 0) + 1) }
  let id = null, salio = false
  try {
    const codigos = await q(db, `select v.product_id::text as p, v.size_id::text as t, v.sku, v.barcode from variante v join producto x on x.empresa_id = v.empresa_id and x.id = v.product_id
      where x.marca = 'bdi' and (v.product_id, v.size_id) in (select * from unnest($1::bigint[], $2::bigint[]))`, [tomadas.map((r) => r.sale_product_id), tomadas.map((r) => r.sale_size_id)])
    const de = new Map(codigos.map((c) => [`${c.p}:${c.t}`, c]))
    const renglones = [...cuenta].map(([k, cantidad]) => ({ product_id: Number(k.split(':')[0]), size_id: Number(k.split(':')[1]), sku: de.get(k)?.sku ?? null, barcode: de.get(k)?.barcode ?? null, cantidad }))
    const c = await m.crearTransferencia(db, { linea: 'bdi', desde: 'exhibicion', hacia: destino, usuario, origen: 'libre', origen_ref: `exhibicion:${ref}`, nota: 'Retiradas de Exhibición', renglones })
    let r = c
    if (c.ok) {
      id = c.transferencia.id
      r = await m.armarTransferencia(db, { transferencia_id: id, usuario, renglones })
      if (r.ok) r = await m.enviarTransferencia(db, { transferencia_id: id, usuario })
      if (r.ok) salio = true
    }
    if (!salio) {
      if (id) await m.cancelarTransferencia(db, { transferencia_id: id, usuario, motivo: 'No se pudo enviar' })
      await soltar()
      console.error(`[exhibicion-bdi] transferir: ${r.error?.codigo} ${r.error?.mensaje}`)
      return no(409, 'No se pudo transferir: volvé a intentar.')
    }
    const rec = destino === 'local' ? await m.recibirTransferencia(db, { transferencia_id: id, usuario, renglones }) : null
    return { ok: true, numero: Number(c.transferencia.numero), unidades: tomadas.length, recibida: rec?.ok === true }
  } catch (e) {
    // 🔴 Si ya salió, ⛔ se sueltan: volver a mandarlas las descontaría dos veces. Queda en camino y se recibe desde Transferencias.
    if (!salio) await soltar().catch(() => {})
    throw e
  }
}

/** La funda exhibida está fallada o falta: sale del stock de Exhibición, el lugar queda vacío y se propone el reemplazo. */
export async function ajuste(db, { lugar, motivo }, usuario) {
  if (indiceDe(lugar) < 0 || !Object.hasOwn(MOTIVO_AJUSTE, String(motivo))) return no(400, 'Elegí el motivo.')
  const m = await import('../motor/stock/ajuste.mjs')
  const tomado = await enTransaccion(db, async () => {
    const e = await leer(db)
    const funda = e.lugares.find((l) => l.lugar === lugar).funda
    if (!funda) return no(409, `${lugar} está vacío.`)
    const abierto = e.abiertos.find((c) => c.lugar === lugar)
    await db.query('update exhibicion_lugar set product_id = null, size_id = null, desde = null, por = $2 where lugar = $1', [lugar, usuario])
    if (abierto) {
      // Ya había un cambio para ese lugar: sigue igual, sin nada que retirar.
      await db.query('update exhibicion_cambio set sale_product_id = null, sale_size_id = null where id = $1', [abierto.id])
      return { funda, abierto }
    }
    const pared = Array(152).fill(null)
    for (const l of e.lugares) pared[indiceDe(l.lugar)] = e.abiertos.find((c) => c.lugar === l.lugar)?.entra ?? l.funda
    const entra = e.propuestas.find((c) => c.lugar === lugar)?.entra ?? reemplazo(e.disenos, pared, indiceDe(lugar), funda, e.minimo)
    const [{ id }] = await insertar(db, { lugar, sale: null, entra, motivo }, usuario)
    return { funda, id }
  })
  if (tomado.status) return tomado
  const { funda, abierto, id } = tomado
  const volver = () => enTransaccion(db, async () => {
    await db.query('update exhibicion_lugar set product_id = $2, size_id = $3, desde = now(), por = $4 where lugar = $1', [lugar, funda.p, funda.t, usuario])
    if (abierto) await db.query('update exhibicion_cambio set sale_product_id = $2, sale_size_id = $3 where id = $1', [abierto.id, funda.p, funda.t])
    else await db.query('delete from exhibicion_cambio where id = $1', [id])
  })
  let r
  try {
    const [v] = await q(db, `select v.sku, v.barcode from variante v join producto x on x.empresa_id = v.empresa_id and x.id = v.product_id where x.marca = 'bdi' and v.product_id = $1 and v.size_id = $2`, [funda.p, funda.t])
    r = await m.crearAjuste(db, { linea: 'bdi', deposito: 'exhibicion', motivo: MOTIVO_AJUSTE[motivo], detalle: `Exhibición ${lugar}`, usuario, renglones: [{ product_id: funda.p, size_id: funda.t, sku: v?.sku ?? null, barcode: v?.barcode ?? null, cantidad: -1 }] })
    if (r.ok && r.ajuste.estado !== 'aplicado') {
      const pendiente = r.ajuste.id
      r = await m.aprobarAjuste(db, { ajuste_id: pendiente, usuario })
      if (!r.ok) await m.rechazarAjuste(db, { ajuste_id: pendiente, usuario, motivo: 'No se pudo aplicar' })
    }
  } catch (e) {
    await volver().catch(() => {})
    throw e
  }
  if (!r.ok) {
    await volver()
    return no(409, r.error.codigo === 'QUEDA_NEGATIVO' ? 'Esa funda no tiene stock en Exhibición.' : 'No se pudo ajustar: volvé a intentar.')
  }
  return { ok: true, numero: Number(r.ajuste.numero) }
}

export async function configurar(db, { stockMinimo, coleccion }) {
  if (!Number.isInteger(stockMinimo) || stockMinimo < 0 || stockMinimo > 999) return no(400, 'El stock mínimo va de 0 a 999.')
  const nombre = String(coleccion ?? '').trim().slice(0, 40)
  await db.query(`update exhibicion_config set stock_minimo = $1, coleccion = coalesce(nullif($2, ''), coleccion) where id = 1`, [stockMinimo, nombre])
  return { ok: true }
}

/** La ficha de cada diseño. Reemplaza las de los productos que vienen; ⛔ toca las demás. */
export async function guardarDisenos(db, { disenos }) {
  const l = Array.isArray(disenos) ? disenos : []
  if (!l.length || l.length > 500 || !l.every((d) => Number.isInteger(d?.p))) return no(400, 'Faltan los diseños.')
  const filas = l.map((d) => ({ product_id: d.p, color: String(d.color ?? '').slice(0, 40) || null, estilo: String(d.estilo ?? '').slice(0, 40) || null, nueva: d.nueva === true, importada: d.importada === true }))
  await db.query(`insert into exhibicion_diseno (product_id, color, estilo, nueva, importada)
    select product_id, color, estilo, nueva, importada from jsonb_to_recordset($1::jsonb) as x(product_id bigint, color text, estilo text, nueva boolean, importada boolean)
    on conflict (product_id) do update set color = excluded.color, estilo = excluded.estilo, nueva = excluded.nueva, importada = excluded.importada`, [JSON.stringify(filas)])
  return { ok: true, disenos: filas.length }
}

/** Verbo → si pide `editar`. Lo del Local (escanear, transferir las retiradas) lo hace quien ve la sección. */
const VERBOS = {
  elegir: [elegir, true], deshacer: [deshacer, true], enviar: [enviar, true], ajuste: [ajuste, true], configurar: [configurar, true], disenos: [guardarDisenos, true],
  escanear: [escanear, false], transferir: [transferirRetiradas, false],
}

export default async function handler(req, res) {
  const perfil = await exigirUsuario(req, res)
  if (!perfil) return
  // 🔴 `puedeVerAlguna` y ⛔ `puedeVer` pelado: respeta la cuenta fija a una marca.
  if (!puedeVerAlguna(perfil, 'bdi', ['exhibicion'])) return res.status(403).json({ error: 'No tenés acceso a Exhibición.' })
  const editar = puedeSub(perfil, 'bdi', 'exhibicion', 'editar')
  let correr
  if (req.method === 'GET') correr = verPared
  else if (req.method === 'POST') {
    const accion = String(req.body?.accion || '')
    if (!Object.hasOwn(VERBOS, accion)) return res.status(400).json({ error: 'Acción inválida.' })
    const [verbo, pideEditar] = VERBOS[accion]
    if (pideEditar && !editar) return res.status(403).json({ error: 'No tenés permiso para editar la exhibición.' })
    correr = (db) => verbo(db, req.body, perfil.name || 'sin nombre')
  } else return res.status(405).json({ error: 'Método no permitido.' })

  try {
    const r = await conMotor('bdi', 'La exhibición', correr)
    if (r.status) return res.status(r.status).json({ error: r.error })
    return res.status(200).json({ ok: true, ...r, puede: { editar } })
  } catch (e) {
    // Sin la migración: la pantalla lo dice, ⛔ una pared vacía.
    if (e?.code === '42P01') return res.status(409).json({ error: 'Todavía no disponible.' })
    console.error(`[exhibicion-bdi] ${e?.message ?? e}`)
    return res.status(503).json({ error: 'No se pudo leer Areben Gestión: volvé a intentar.' })
  }
}
