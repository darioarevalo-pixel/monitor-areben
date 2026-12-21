/**
 * LAS INCIDENCIAS DE POSVENTA, CARGADAS A MANO (sql/123; Bruno 21-dic-2026). Las reglas: `incidencia.core.mjs`.
 *
 *   cargarIncidencia      un paquete que esperamos (vuelve de un cliente, salió a un cliente, llega de un proveedor) o una gestión.
 *   codigoDeIncidencia    el código de seguimiento que llega después (o se corrige).
 *   leidaDelCorreo        la última lectura de la consulta pública del Correo (la hace el monitor; acá sólo se guarda).
 *   cerrarIncidencia      recibido · entregado · no volvió · cerrada. ⛔ Mueve stock ni plata.
 *   incidenciasAbiertas   las abiertas de una tienda, para la pantalla Posventa.
 */
import { randomUUID } from 'node:crypto'
import { enTransaccion } from '../venta/cambio-envio.mjs'
import { CIERRES_DE, codigoGuardado, entradaIncidencia, frenoCodigo } from './incidencia.core.mjs'

const q = async (db, sql, p = []) => (await db.query(sql, p)).rows
const falla = (codigo, mensaje, campo) => ({ ok: false, error: campo ? { codigo, mensaje, campo } : { codigo, mensaje } })
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const texto = (v, max = 500) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)
/** Las líneas que viven en cada base: Stunned está adentro de la de Zattia. */
const MARCAS_DE = { bdi: ['bdi'], zattia: ['zattia', 'stunned'], stunned: ['stunned'] }

/** ¿Está la 123? El motor se publica antes que la migración: sin ella, «Todavía no disponible.». */
export const hayIncidencias = async (db) => (await q(db, `select to_regclass('incidencia') is not null as hay`))[0].hay

const SQL = `select i.id::text, i.marca, i.tipo, i.envio, i.estado, i.cierre, i.venta_id::text, i.pedido, i.cliente, i.proveedor, i.producto, i.motivo, i.nota,
    i.responsable, i.transporte, i.codigo, i.sin_codigo, i.correo, i.correo_leido_en, i.ultimo_movimiento_en, i.ref, i.prueba, i.usuario, i.creado_en,
    i.actualizado_en, i.cerrado_por, i.cerrado_en
  from incidencia i`

export const unaIncidencia = async (db, id) => (await q(db, `${SQL} where i.id = $1`, [id]))[0] ?? null

/** Las abiertas de una tienda (`marca`: bdi · zattia, que trae Stunned · stunned), la más vieja primero. Sin la 123, ninguna. */
export async function incidenciasAbiertas(db, marca, { prueba = false } = {}) {
  if (!(await hayIncidencias(db))) return []
  return q(db, `${SQL} where i.marca = any($1) and i.estado = 'abierta' and ($2 or not i.prueba) order by i.creado_en`, [MARCAS_DE[marca] ?? [marca], prueba])
}

/** Los eventos de una incidencia, en orden. */
export const eventosDe = async (db, id) => q(db, `select que, detalle, usuario, en from incidencia_evento where incidencia_id = $1 order by en, id`, [id])

async function evento(db, inc, { que, detalle = null, ref, usuario }) {
  await q(db, `insert into incidencia_evento (incidencia_id, que, detalle, ref, usuario, prueba) values ($1, $2, $3::jsonb, $4, $5, $6) on conflict (incidencia_id, ref) do nothing`,
    [inc.id, que, detalle ? JSON.stringify(detalle) : null, ref, usuario, inc.prueba])
}

/**
 * Carga una incidencia. `e`: `{ ref, marca, usuario, envio, tipo, transporte, responsable, codigo?, sin_codigo?, pedido?, cliente?, proveedor?,
 * producto?, motivo?, nota?, venta_id?, prueba? }`. Con la misma `ref` devuelve la que ya existe.
 */
export async function cargarIncidencia(db, e) {
  const ref = texto(e?.ref, 120), usuario = texto(e?.usuario, 100), marca = texto(e?.marca, 20)
  if (!ref) return falla('ENTRADA_INVALIDA', 'Falta la referencia', 'ref')
  if (!usuario) return falla('ENTRADA_INVALIDA', 'Falta quién la carga', 'usuario')
  if (!['bdi', 'zattia', 'stunned'].includes(marca)) return falla('ENTRADA_INVALIDA', 'Falta la marca', 'marca')
  if (e?.venta_id != null && !UUID.test(String(e.venta_id))) return falla('ENTRADA_INVALIDA', 'Venta inválida', 'venta_id')
  const ent = entradaIncidencia(e)
  if (!ent.ok) return falla('ENTRADA_INVALIDA', ent.mensaje, ent.campo)
  if (!(await hayIncidencias(db))) return falla('FALTA_LA_TABLA', 'Todavía no disponible.')

  return enTransaccion(db, async () => {
    const [ya] = await q(db, 'select id::text, marca from incidencia where ref = $1', [ref])
    if (ya) return ya.marca === marca ? { ok: true, ya_existia: true, incidencia: await unaIncidencia(db, ya.id) } : falla('CONFLICTO', 'Esa referencia es de otra marca', 'ref')
    const [m] = await q(db, 'select empresa_id from marca where id = $1', [marca])
    if (!m) return falla('NO_ENCONTRADA', 'Esa marca no está en esta base')
    if (e.venta_id) {
      const [v] = await q(db, 'select marca from venta where id = $1', [e.venta_id])
      if (!v || v.marca !== marca) return falla('NO_ENCONTRADA', 'Esa venta no existe')
    }
    const i = ent.inc, id = randomUUID()
    await q(db, `insert into incidencia (id, empresa_id, marca, tipo, envio, venta_id, pedido, cliente, proveedor, producto, motivo, nota, responsable, transporte, codigo,
        sin_codigo, ref, prueba, usuario)
      values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)`,
    [id, m.empresa_id, marca, i.tipo, i.envio, e.venta_id ?? null, i.pedido, i.cliente, i.proveedor, i.producto, i.motivo, i.nota, i.responsable, i.transporte, i.codigo,
      i.sin_codigo, ref, e.prueba === true, usuario])
    const inc = await unaIncidencia(db, id)
    await evento(db, inc, { que: 'cargada', ref, usuario, detalle: { envio: i.envio, tipo: i.tipo, transporte: i.transporte, codigo: i.codigo } })
    return { ok: true, incidencia: inc }
  })
}

/** El código que llega después, o se corrige. Cambiarlo borra la lectura del Correo (era de otro paquete). */
export async function codigoDeIncidencia(db, { id, ref, usuario, codigo }) {
  if (!UUID.test(String(id ?? ''))) return falla('ENTRADA_INVALIDA', 'Incidencia inválida', 'id')
  if (!texto(ref, 120) || !texto(usuario, 100)) return falla('ENTRADA_INVALIDA', 'Falta la referencia', 'ref')
  if (!(await hayIncidencias(db))) return falla('FALTA_LA_TABLA', 'Todavía no disponible.')
  return enTransaccion(db, async () => {
    const [inc] = await q(db, `${SQL} where i.id = $1 for update`, [id])
    if (!inc) return falla('NO_ENCONTRADA', 'Esa incidencia no existe')
    if (inc.estado !== 'abierta') return falla('CERRADA', 'La incidencia está cerrada')
    const freno = frenoCodigo(inc.transporte, codigo, true)  // vaciarlo vale: con Correo queda «sin código» (en rojo)
    if (freno) return falla('ENTRADA_INVALIDA', freno, 'codigo')
    const nuevo = codigoGuardado(inc.transporte, codigo)
    if (nuevo === inc.codigo) return { ok: true, incidencia: inc }
    await q(db, `update incidencia set codigo = $2, sin_codigo = $3, correo = null, correo_leido_en = null, ultimo_movimiento_en = null, actualizado_en = now() where id = $1`,
      [id, nuevo, nuevo ? false : inc.transporte === 'correo'])
    await evento(db, inc, { que: 'codigo', ref, usuario, detalle: { antes: inc.codigo, despues: nuevo } })
    return { ok: true, incidencia: await unaIncidencia(db, id) }
  })
}

/**
 * Guarda la lectura del Correo: `lectura` = `{ pieza, estado, entregado, historia: [{ fecha (ISO), planta, historia, estado }] }`, del monitor.
 * Sólo si el código ⛔ cambió en el medio (`codigo` tiene que ser el que se leyó). ⛔ Deja evento: es una lectura, ⛔ algo que hizo alguien.
 */
export async function leidaDelCorreo(db, { id, codigo, lectura, leida_en = new Date() }) {
  if (!UUID.test(String(id ?? '')) || !lectura || !Array.isArray(lectura.historia)) return falla('ENTRADA_INVALIDA', 'Lectura inválida')
  if (!(await hayIncidencias(db))) return falla('FALTA_LA_TABLA', 'Todavía no disponible.')
  const ultimo = lectura.historia.map((h) => Date.parse(h?.fecha)).filter(Number.isFinite).sort((a, b) => b - a)[0]
  const r = await q(db, `update incidencia set correo = $3::jsonb, correo_leido_en = $4, ultimo_movimiento_en = $5, actualizado_en = now()
    where id = $1 and codigo = $2 and estado = 'abierta' returning id`, [id, codigo, JSON.stringify(lectura), leida_en, ultimo ? new Date(ultimo) : null])
  return r.length ? { ok: true } : falla('CAMBIO', 'El código cambió o la incidencia se cerró')
}

/** Cierra: `cierre` ∈ CIERRES_DE[envio]. «No volvió» y «Cerrada» piden una nota. */
export async function cerrarIncidencia(db, { id, ref, usuario, cierre, nota }) {
  if (!UUID.test(String(id ?? ''))) return falla('ENTRADA_INVALIDA', 'Incidencia inválida', 'id')
  if (!texto(ref, 120) || !texto(usuario, 100)) return falla('ENTRADA_INVALIDA', 'Falta la referencia', 'ref')
  if (!(await hayIncidencias(db))) return falla('FALTA_LA_TABLA', 'Todavía no disponible.')
  return enTransaccion(db, async () => {
    const [inc] = await q(db, `${SQL} where i.id = $1 for update`, [id])
    if (!inc) return falla('NO_ENCONTRADA', 'Esa incidencia no existe')
    if (inc.estado !== 'abierta') return inc.cierre === cierre ? { ok: true, ya_existia: true, incidencia: inc } : falla('CERRADA', 'La incidencia ya está cerrada')
    if (!CIERRES_DE[inc.envio].includes(cierre)) return falla('ENTRADA_INVALIDA', 'Así ⛔ se cierra esta incidencia', 'cierre')
    const n = texto(nota, 1000)
    if ((cierre === 'no_volvio' || cierre === 'cerrada') && !n) return falla('ENTRADA_INVALIDA', 'Falta el motivo', 'nota')
    await q(db, `update incidencia set estado = 'cerrada', cierre = $2, cerrado_por = $3, cerrado_en = now(), actualizado_en = now() where id = $1`, [id, cierre, texto(usuario, 100)])
    await evento(db, inc, { que: 'cerrada', ref, usuario, detalle: { cierre, nota: n } })
    return { ok: true, incidencia: await unaIncidencia(db, id) }
  })
}
